import {
  DataTable,
  DetectionResult,
  DetectionStatistics,
  RuleViolation,
  Severity,
  SEVERITY_ORDER,
  Rule,
  CompletenessRule,
  LogicRule,
  CrossTableRule,
  DetectionConfig,
} from '../types';
import CompletenessEngine from './CompletenessEngine';
import LogicEngine from './LogicEngine';
import CrossTableEngine from './CrossTableEngine';

/**
 * DetectionCoordinator - Unifies three detection engines
 *
 * Coordinates:
 * - CompletenessEngine (longitudinal completeness)
 * - LogicEngine (horizontal logic contradictions)
 * - CrossTableEngine (cross-file consistency)
 *
 * Provides:
 * - Unified DetectionResult output
 * - Violation deduplication
 * - Severity scoring
 * - Statistics aggregation
 */
export class DetectionCoordinator {
  private completenessEngine: CompletenessEngine;
  private logicEngine: LogicEngine;
  private crossTableEngine: CrossTableEngine;

  constructor() {
    this.completenessEngine = new CompletenessEngine();
    this.logicEngine = new LogicEngine();
    this.crossTableEngine = new CrossTableEngine();
  }

  /**
   * Run detection across all engines and aggregate results
   */
  detect(
    dataMap: Map<string, DataTable>,
    rules: Rule[],
    config: DetectionConfig
  ): DetectionResult {
    const startTime = Date.now();
    const allViolations: RuleViolation[] = [];

    // Separate rules by type
    const completenessRules = rules.filter(
      (r): r is CompletenessRule => r.enabled && r.type === 'completeness'
    );
    const logicRules = rules.filter(
      (r): r is LogicRule => r.enabled && r.type === 'logic'
    );
    const crossTableRules = rules.filter(
      (r): r is CrossTableRule => r.enabled && r.type === 'cross-table'
    );

    // Run CompletenessEngine on each table
    for (const [tableId, dataTable] of dataMap.entries()) {
      const completenessViolations = this.completenessEngine.detect(dataTable, completenessRules);
      allViolations.push(...completenessViolations);
    }

    // Run cross-file completeness checks
    const crossFileViolations = this.completenessEngine.detectCrossFileConsistency(
      dataMap,
      completenessRules
    );
    allViolations.push(...crossFileViolations);

    // Run LogicEngine on each table
    for (const [tableId, dataTable] of dataMap.entries()) {
      const logicViolations = this.logicEngine.detect(dataTable, logicRules);
      allViolations.push(...logicViolations);
    }

    // Run CrossTableEngine across all tables
    const crossTableViolations = this.crossTableEngine.detect(dataMap, crossTableRules);
    allViolations.push(...crossTableViolations);

    // Apply severity threshold filter
    const thresholdSeverity = SEVERITY_ORDER[config.severityThreshold];
    const filteredViolations = allViolations.filter(
      v => SEVERITY_ORDER[v.severity] <= thresholdSeverity
    );

    // Deduplicate violations
    const deduplicatedViolations = this.deduplicateViolations(filteredViolations);

    // Calculate statistics
    const statistics = this.calculateStatistics(dataMap, deduplicatedViolations, startTime);

    // Build summary
    const summary = this.buildSummary(deduplicatedViolations);

    return {
      summary,
      violations: deduplicatedViolations,
      statistics,
      config: {
        rulesVersion: rules.find(r => r.version)?.version,
        dataFileList: config.dataFiles,
        executedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Deduplicate violations based on same indicator + same type + same file location
   */
  private deduplicateViolations(violations: RuleViolation[]): RuleViolation[] {
    const seen = new Set<string>();
    const deduplicated: RuleViolation[] = [];

    // Sort by severity (most severe first) before deduplication
    const sorted = [...violations].sort((a, b) => {
      const severityDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      if (severityDiff !== 0) return severityDiff;
      return a.ruleId.localeCompare(b.ruleId);
    });

    for (const violation of sorted) {
      // Create a unique key based on: ruleId + fileName + row + field
      // This identifies the same violation across engines
      const key = this.createViolationKey(violation);

      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(violation);
      }
    }

    return deduplicated;
  }

  /**
   * Create a unique key for violation deduplication
   */
  private createViolationKey(violation: RuleViolation): string {
    const parts = [
      violation.ruleId,
      violation.ruleType,
      violation.fileName,
      violation.sheetName || '',
      String(violation.row || 0),
      violation.field || '',
      violation.expected || '',
      violation.actual || '',
    ];
    return parts.join('|');
  }

  /**
   * Calculate comprehensive statistics
   */
  private calculateStatistics(
    dataMap: Map<string, DataTable>,
    violations: RuleViolation[],
    startTime: number
  ): DetectionStatistics {
    let totalRows = 0;
    let totalFields = 0;
    const violationsByFile: Record<string, number> = {};
    const violationsByType: Record<string, number> = {
      completeness: 0,
      logic: 0,
      'cross-table': 0,
    };
    const violationsBySeverity: Record<Severity, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
    };

    // Aggregate data stats
    for (const dataTable of dataMap.values()) {
      totalRows += dataTable.metadata.totalRows;
      totalFields += dataTable.metadata.totalCols;
      violationsByFile[dataTable.metadata.fileName] = 0;
    }

    // Aggregate violation stats
    for (const violation of violations) {
      violationsByType[violation.ruleType]++;
      violationsBySeverity[violation.severity]++;
      if (violationsByFile[violation.fileName] !== undefined) {
        violationsByFile[violation.fileName]++;
      }
    }

    return {
      totalFiles: dataMap.size,
      totalRows,
      totalFields,
      violationsByType: violationsByType as Record<'completeness' | 'logic' | 'cross-table', number>,
      violationsBySeverity,
      violationsByFile,
      processingTimeMs: Date.now() - startTime,
    };
  }

  /**
   * Build summary from violations
   */
  private buildSummary(violations: RuleViolation[]): DetectionResult['summary'] {
    const summary: DetectionResult['summary'] = {
      totalViolations: violations.length,
      criticalCount: 0,
      highCount: 0,
      mediumCount: 0,
      lowCount: 0,
      passedRules: 0,
      failedRules: 0,
    };

    // Count by severity
    for (const violation of violations) {
      switch (violation.severity) {
        case 'critical':
          summary.criticalCount++;
          break;
        case 'high':
          summary.highCount++;
          break;
        case 'medium':
          summary.mediumCount++;
          break;
        case 'low':
          summary.lowCount++;
          break;
      }
    }

    // Count unique failed rules
    const failedRuleIds = new Set<string>();
    for (const violation of violations) {
      failedRuleIds.add(violation.ruleId);
    }
    summary.failedRules = failedRuleIds.size;

    // Estimate passed rules (total unique rules - failed rules)
    // This is an approximation since we may not have all rules in scope
    summary.passedRules = Math.max(0, violations.length > 0 ? violations.length - summary.failedRules : 0);

    return summary;
  }

  /**
   * Filter violations by severity threshold
   */
  filterBySeverity(violations: RuleViolation[], threshold: Severity): RuleViolation[] {
    const thresholdOrder = SEVERITY_ORDER[threshold];
    return violations.filter(v => SEVERITY_ORDER[v.severity] <= thresholdOrder);
  }

  /**
   * Sort violations by severity (most severe first)
   */
  sortBySeverity(violations: RuleViolation[]): RuleViolation[] {
    return [...violations].sort(
      (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    );
  }

  /**
   * Group violations by various dimensions for reporting
   */
  groupByFile(violations: RuleViolation[]): Map<string, RuleViolation[]> {
    const grouped = new Map<string, RuleViolation[]>();
    for (const violation of violations) {
      const fileName = violation.fileName;
      if (!grouped.has(fileName)) {
        grouped.set(fileName, []);
      }
      grouped.get(fileName)!.push(violation);
    }
    return grouped;
  }

  groupBySeverity(violations: RuleViolation[]): Map<Severity, RuleViolation[]> {
    const grouped = new Map<Severity, RuleViolation[]>();
    for (const severity of ['critical', 'high', 'medium', 'low'] as Severity[]) {
      grouped.set(severity, []);
    }
    for (const violation of violations) {
      grouped.get(violation.severity)!.push(violation);
    }
    return grouped;
  }

  groupByType(violations: RuleViolation[]): Map<string, RuleViolation[]> {
    const grouped = new Map<string, RuleViolation[]>();
    for (const violation of violations) {
      const type = violation.ruleType;
      if (!grouped.has(type)) {
        grouped.set(type, []);
      }
      grouped.get(type)!.push(violation);
    }
    return grouped;
  }
}

export default DetectionCoordinator;
