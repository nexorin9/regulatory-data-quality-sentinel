import { DetectionCoordinator } from './DetectionCoordinator';
import {
  DataTable,
  Rule,
  DetectionConfig,
  Severity,
  RuleViolation,
} from '../types';

describe('DetectionCoordinator', () => {
  let coordinator: DetectionCoordinator;

  // Sample data tables for testing
  const sampleData1: DataTable = {
    headers: ['科室', '月份', '出院人数', '死亡人数', '病床使用率'],
    rows: [
      ['内科', '2024-01', '150', '5', '95%'],
      ['内科', '2024-02', '140', '3', '92%'],
      ['内科', '2024-03', '', '2', '88%'], // Missing discharge count
      ['外科', '2024-01', '100', '8', '85%'],
      ['外科', '2024-02', '110', '', '90%'], // Missing death count
    ],
    metadata: {
      fileName: 'sample1.csv',
      totalRows: 5,
      totalCols: 5,
      loadedAt: new Date().toISOString(),
    },
  };

  const sampleData2: DataTable = {
    headers: ['科室', '月份', '总收入', '药品收入'],
    rows: [
      ['内科', '2024-01', '500000', '200000'],
      ['内科', '2024-02', '480000', '210000'],
      ['外科', '2024-01', '300000', '120000'],
      ['外科', '2024-02', '320000', '130000'],
    ],
    metadata: {
      fileName: 'sample2.csv',
      totalRows: 4,
      totalCols: 4,
      loadedAt: new Date().toISOString(),
    },
  };

  beforeEach(() => {
    coordinator = new DetectionCoordinator();
  });

  describe('Basic Detection', () => {
    it('should return valid DetectionResult structure', () => {
      const dataMap = new Map<string, DataTable>([
        ['sample1', sampleData1],
        ['sample2', sampleData2],
      ]);

      const rules: Rule[] = [];
      const config: DetectionConfig = {
        dataFiles: ['sample1.csv', 'sample2.csv'],
        useDefaultRules: false,
        severityThreshold: 'low',
        outputFormat: 'json',
      };

      const result = coordinator.detect(dataMap, rules, config);

      expect(result).toHaveProperty('summary');
      expect(result).toHaveProperty('violations');
      expect(result).toHaveProperty('statistics');
      expect(result).toHaveProperty('config');
      expect(result.summary).toHaveProperty('totalViolations');
      expect(result.summary).toHaveProperty('criticalCount');
      expect(result.summary).toHaveProperty('highCount');
      expect(result.summary).toHaveProperty('mediumCount');
      expect(result.summary).toHaveProperty('lowCount');
    });

    it('should aggregate statistics from all tables', () => {
      const dataMap = new Map<string, DataTable>([
        ['sample1', sampleData1],
        ['sample2', sampleData2],
      ]);

      const config: DetectionConfig = {
        dataFiles: ['sample1.csv', 'sample2.csv'],
        useDefaultRules: false,
        severityThreshold: 'low',
        outputFormat: 'json',
      };

      const result = coordinator.detect(dataMap, [], config);

      expect(result.statistics.totalFiles).toBe(2);
      expect(result.statistics.totalRows).toBe(9); // 5 + 4
      expect(result.statistics.totalFields).toBe(9); // 5 + 4
    });
  });

  describe('Severity Filtering', () => {
    it('should filter violations by severity threshold', () => {
      const violations: RuleViolation[] = [
        {
          ruleId: 'rule1',
          ruleName: 'Critical Rule',
          ruleType: 'completeness',
          severity: 'critical' as Severity,
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule2',
          ruleName: 'Low Rule',
          ruleType: 'logic',
          severity: 'low' as Severity,
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
      ];

      const filtered = coordinator.filterBySeverity(violations, 'high');

      expect(filtered).toHaveLength(1);
      expect(filtered[0].severity).toBe('critical');
    });
  });

  describe('Sorting', () => {
    it('should sort violations by severity (most severe first)', () => {
      const violations: RuleViolation[] = [
        {
          ruleId: 'rule1',
          ruleName: 'Low',
          ruleType: 'logic',
          severity: 'low' as Severity,
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule2',
          ruleName: 'Critical',
          ruleType: 'completeness',
          severity: 'critical' as Severity,
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule3',
          ruleName: 'Medium',
          ruleType: 'cross-table',
          severity: 'medium' as Severity,
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
      ];

      const sorted = coordinator.sortBySeverity(violations);

      expect(sorted[0].severity).toBe('critical');
      expect(sorted[1].severity).toBe('medium');
      expect(sorted[2].severity).toBe('low');
    });
  });

  describe('Grouping', () => {
    it('should group violations by file', () => {
      const violations: RuleViolation[] = [
        {
          ruleId: 'rule1',
          ruleName: 'Test',
          ruleType: 'completeness',
          severity: 'high',
          fileName: 'file1.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule2',
          ruleName: 'Test',
          ruleType: 'logic',
          severity: 'medium',
          fileName: 'file2.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule3',
          ruleName: 'Test',
          ruleType: 'cross-table',
          severity: 'low',
          fileName: 'file1.csv',
          detectedAt: new Date().toISOString(),
        },
      ];

      const grouped = coordinator.groupByFile(violations);

      expect(grouped.get('file1.csv')).toHaveLength(2);
      expect(grouped.get('file2.csv')).toHaveLength(1);
    });

    it('should group violations by severity', () => {
      const violations: RuleViolation[] = [
        {
          ruleId: 'rule1',
          ruleName: 'Critical',
          ruleType: 'completeness',
          severity: 'critical' as Severity,
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule2',
          ruleName: 'Low',
          ruleType: 'logic',
          severity: 'low' as Severity,
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
      ];

      const grouped = coordinator.groupBySeverity(violations);

      expect(grouped.get('critical')).toHaveLength(1);
      expect(grouped.get('low')).toHaveLength(1);
      expect(grouped.get('high')).toHaveLength(0);
    });

    it('should group violations by type', () => {
      const violations: RuleViolation[] = [
        {
          ruleId: 'rule1',
          ruleName: 'Test',
          ruleType: 'completeness',
          severity: 'high',
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule2',
          ruleName: 'Test',
          ruleType: 'logic',
          severity: 'medium',
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
        {
          ruleId: 'rule3',
          ruleName: 'Test',
          ruleType: 'completeness',
          severity: 'low',
          fileName: 'test.csv',
          detectedAt: new Date().toISOString(),
        },
      ];

      const grouped = coordinator.groupByType(violations);

      expect(grouped.get('completeness')).toHaveLength(2);
      expect(grouped.get('logic')).toHaveLength(1);
    });
  });

  describe('Empty Data Handling', () => {
    it('should handle empty data map', () => {
      const dataMap = new Map<string, DataTable>();
      const config: DetectionConfig = {
        dataFiles: [],
        useDefaultRules: false,
        severityThreshold: 'low',
        outputFormat: 'json',
      };

      const result = coordinator.detect(dataMap, [], config);

      expect(result.summary.totalViolations).toBe(0);
      expect(result.violations).toHaveLength(0);
      expect(result.statistics.totalFiles).toBe(0);
      expect(result.statistics.totalRows).toBe(0);
    });

    it('should handle empty rules array', () => {
      const dataMap = new Map<string, DataTable>([['sample1', sampleData1]]);
      const config: DetectionConfig = {
        dataFiles: ['sample1.csv'],
        useDefaultRules: false,
        severityThreshold: 'low',
        outputFormat: 'json',
      };

      const result = coordinator.detect(dataMap, [], config);

      expect(result.summary.totalViolations).toBe(0);
      expect(result.violations).toHaveLength(0);
    });
  });
});
