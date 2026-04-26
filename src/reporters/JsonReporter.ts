import { DetectionResult } from '../types';

/**
 * JsonReporter - Generates JSON format structured output
 */
export class JsonReporter {
  /**
   * Generate full result in JSON format with complete context
   */
  generateFullResult(result: DetectionResult): string {
    const output = {
      metadata: {
        generatedAt: new Date().toISOString(),
        version: '1.0.0',
        tool: 'regulatory-data-quality-sentinel',
      },
      config: result.config,
      summary: result.summary,
      statistics: result.statistics,
      violations: result.violations.map(v => ({
        ruleId: v.ruleId,
        ruleName: v.ruleName,
        ruleType: v.ruleType,
        severity: v.severity,
        fileName: v.fileName,
        sheetName: v.sheetName || null,
        row: v.row || null,
        field: v.field || null,
        expected: v.expected ?? null,
        actual: v.actual ?? null,
        errorMessage: v.errorMessage || null,
        fixSuggestion: v.fixSuggestion || null,
        detectedAt: v.detectedAt,
      })),
      rulesExecuted: {
        total: result.summary.passedRules + result.summary.failedRules,
        passed: result.summary.passedRules,
        failed: result.summary.failedRules,
      },
    };

    return JSON.stringify(output, null, 2);
  }
}

export default JsonReporter;
