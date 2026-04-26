import { DataTable, CompletenessRule } from '../types';
import { CompletenessEngine } from './CompletenessEngine';

const TEST_DATA_DIR = 'test-data/completeness';

describe('CompletenessEngine', () => {
  let engine: CompletenessEngine;

  beforeEach(() => {
    engine = new CompletenessEngine();
  });

  describe('detect - required field violations', () => {
    it('should detect empty values in required fields', () => {
      const data: DataTable = {
        headers: ['科室名称', '床位数', '在岗人数'],
        rows: [
          ['内科', '50', '20'],
          ['', '30', '15'], // Row 3: 科室名称 empty
          ['外科', '', '25'], // Row 4: 床位数 empty
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 3,
          totalCols: 3,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-1',
          name: '必填字段检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: ['科室名称', '床位数', '在岗人数'],
        },
      ];

      const violations = engine.detect(data, rules);

      expect(violations.length).toBe(2);

      // Check first violation (row 3, 科室名称 empty - rowIndex=1 + header=2)
      const v1 = violations.find(v => v.row === 3 && v.field === '科室名称');
      expect(v1).toBeDefined();
      expect(v1?.expected).toBe('non-empty value');
      expect(v1?.actual).toBe('empty/null');
      expect(v1?.severity).toBe('high');

      // Check second violation (row 4, 床位数 empty - rowIndex=2 + header=2)
      const v2 = violations.find(v => v.row === 4 && v.field === '床位数');
      expect(v2).toBeDefined();
    });

    it('should handle case-insensitive field matching', () => {
      const data: DataTable = {
        headers: ['department_name', 'bed_count', 'staff_count'],
        rows: [
          ['内科', '', '20'],
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 3,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-1',
          name: '必填字段检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: ['department_name', 'bed_count'],
        },
      ];

      const violations = engine.detect(data, rules);

      // Should find bed_count empty despite different case in rule
      const bedViolation = violations.find(v => v.field === 'bed_count');
      expect(bedViolation).toBeDefined();
      expect(bedViolation?.row).toBe(2);
    });

    it('should report when required field is missing from data', () => {
      const data: DataTable = {
        headers: ['科室名称', '床位数'],
        rows: [
          ['内科', '50'],
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-1',
          name: '必填字段检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: ['科室名称', '床位数', '在岗人数'], // 在岗人数 not in data
        },
      ];

      const violations = engine.detect(data, rules);

      const missingFieldViolation = violations.find(v => v.field === '在岗人数');
      expect(missingFieldViolation).toBeDefined();
      expect(missingFieldViolation?.expected).toBe('field present in data');
      expect(missingFieldViolation?.actual).toBe('field not found');
    });

    it('should ignore disabled rules', () => {
      const data: DataTable = {
        headers: ['科室名称'],
        rows: [
          [''], // Empty but rule is disabled
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 1,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-1',
          name: '必填字段检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: false, // Disabled
          requiredFields: ['科室名称'],
        },
      ];

      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(0);
    });
  });

  describe('detect - value range violations', () => {
    it('should detect values exceeding maximum range', () => {
      const data: DataTable = {
        headers: ['科室名称', '死亡率'],
        rows: [
          ['内科', '2.5%'],
          ['外科', '150%'], // Invalid: mortality rate > 100%
          ['儿科', '0.5%'],
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 3,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-2',
          name: '死亡率范围检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          valueRanges: {
            '死亡率': { min: 0, max: 100 }, // Mortality rate should be 0-100%
          },
        },
      ];

      const violations = engine.detect(data, rules);

      expect(violations.length).toBe(1);
      const v = violations[0];
      expect(v.row).toBe(3); // Row 3 (1-indexed + header)
      expect(v.field).toBe('死亡率');
      expect(v.actual).toBe('150%');
      expect(v.expected).toBe('<= 100');
      expect(v.severity).toBe('medium');
    });

    it('should detect values below minimum range', () => {
      const data: DataTable = {
        headers: ['科室名称', '床位占用率'],
        rows: [
          ['内科', '85%'],
          ['外科', '-5%'], // Invalid: negative occupancy
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 2,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-3',
          name: '床位占用率检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          valueRanges: {
            '床位占用率': { min: 0, max: 100 },
          },
        },
      ];

      const violations = engine.detect(data, rules);

      expect(violations.length).toBe(1);
      const v = violations[0];
      expect(v.row).toBe(3);
      expect(v.actual).toBe('-5%');
      expect(v.expected).toBe('>= 0');
    });

    it('should skip empty values in range checking (handled by required field check)', () => {
      const data: DataTable = {
        headers: ['科室名称', '床位占用率'],
        rows: [
          ['内科', ''], // Empty - should be caught by required field, not range
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-3',
          name: '床位占用率检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: ['科室名称'], // Only 科室名称 is required
          valueRanges: {
            '床位占用率': { min: 0, max: 100 },
          },
        },
      ];

      const violations = engine.detect(data, rules);

      // Empty value should NOT trigger range violation
      const rangeViolations = violations.filter(v => v.ruleType === 'completeness');
      expect(rangeViolations.length).toBe(0);
    });

    it('should handle Chinese number format', () => {
      const data: DataTable = {
        headers: ['科室名称', '床位数'],
        rows: [
          ['内科', '１２３'], // Chinese numerals
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-4',
          name: '床位数检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          valueRanges: {
            '床位数': { min: 0, max: 1000 },
          },
        },
      ];

      const violations = engine.detect(data, rules);

      // Should parse Chinese numerals correctly
      expect(violations.length).toBe(0);
    });
  });

  describe('detect - time series gap detection', () => {
    it('should detect missing months in monthly data', () => {
      const data: DataTable = {
        headers: ['月份', '门诊量'],
        rows: [
          ['2024-01', '1000'],
          ['2024-02', '1100'],
          ['2024-04', '1200'], // Missing 2024-03
          ['2024-05', '1300'],
        ],
        metadata: {
          fileName: 'monthly.csv',
          totalRows: 4,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-5',
          name: '月度时间序列检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          timeSeriesKey: '月份',
          periodFormat: 'YYYY-MM',
          expectedPeriodCount: 12,
        },
      ];

      const violations = engine.detect(data, rules);

      // Should detect gap between 02 and 04
      const gapViolation = violations.find(v =>
        v.errorMessage?.includes('2024-02') && v.errorMessage?.includes('2024-04')
      );
      expect(gapViolation).toBeDefined();
      expect(gapViolation?.severity).toBe('high');
      expect(gapViolation?.errorMessage).toContain('缺少 1 个周期');
    });

    it('should detect missing quarters in quarterly data', () => {
      const data: DataTable = {
        headers: ['季度', '住院人数'],
        rows: [
          ['2024-Q1', '500'],
          ['2024-Q2', '550'],
          ['2024-Q4', '600'], // Missing Q3
        ],
        metadata: {
          fileName: 'quarterly.csv',
          totalRows: 3,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-6',
          name: '季度时间序列检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          timeSeriesKey: '季度',
          periodFormat: 'YYYY-Q',
        },
      ];

      const violations = engine.detect(data, rules);

      const gapViolation = violations.find(v => v.errorMessage?.includes('2024-Q3'));
      expect(gapViolation).toBeDefined();
      expect(gapViolation?.errorMessage).toContain('缺少 1 个周期');
    });

    it('should report when time series key field is missing', () => {
      const data: DataTable = {
        headers: ['科室名称', '床位数'],
        rows: [
          ['内科', '50'],
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-7',
          name: '月度时间序列检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          timeSeriesKey: '月份', // Not in data
          periodFormat: 'YYYY-MM',
        },
      ];

      const violations = engine.detect(data, rules);

      const missingFieldViolation = violations.find(v => v.field === '月份');
      expect(missingFieldViolation).toBeDefined();
      expect(missingFieldViolation?.errorMessage).toContain('未在数据中找到');
    });
  });

  describe('detectCrossFileConsistency', () => {
    it('should detect inconsistent values for same field across files', () => {
      const dataA: DataTable = {
        headers: ['科室名称', '医院等级'],
        rows: [
          ['内科', '三甲'],
        ],
        metadata: {
          fileName: 'fileA.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const dataB: DataTable = {
        headers: ['科室名称', '医院等级'],
        rows: [
          ['内科', '三乙'], // Inconsistent with fileA
        ],
        metadata: {
          fileName: 'fileB.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const dataMap = new Map<string, DataTable>();
      dataMap.set('fileA', dataA);
      dataMap.set('fileB', dataB);

      const rules: CompletenessRule[] = [
        {
          id: 'rule-8',
          name: '跨文件一致性检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          crossFileFields: ['医院等级'],
        },
      ];

      const violations = engine.detectCrossFileConsistency(dataMap, rules);

      expect(violations.length).toBe(1);
      const v = violations[0];
      expect(v.field).toBe('医院等级');
      expect(v.expected).toBe('三甲'); // Value from fileA
      expect(v.actual).toBe('三乙'); // Value from fileB
      expect(v.severity).toBe('critical');
      expect(v.fileName).toBe('fileB.csv');
    });

    it('should not report when values are consistent', () => {
      const dataA: DataTable = {
        headers: ['科室名称', '床位数'],
        rows: [
          ['内科', '50'],
        ],
        metadata: {
          fileName: 'fileA.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const dataB: DataTable = {
        headers: ['科室名称', '床位数'],
        rows: [
          ['内科', '50'], // Same value
        ],
        metadata: {
          fileName: 'fileB.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const dataMap = new Map<string, DataTable>();
      dataMap.set('fileA', dataA);
      dataMap.set('fileB', dataB);

      const rules: CompletenessRule[] = [
        {
          id: 'rule-9',
          name: '跨文件一致性检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          crossFileFields: ['床位数'],
        },
      ];

      const violations = engine.detectCrossFileConsistency(dataMap, rules);

      expect(violations.length).toBe(0);
    });

    it('should ignore disabled rules in cross-file detection', () => {
      const dataA: DataTable = {
        headers: ['科室名称', '医院等级'],
        rows: [
          ['内科', '三甲'],
        ],
        metadata: {
          fileName: 'fileA.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const dataB: DataTable = {
        headers: ['科室名称', '医院等级'],
        rows: [
          ['内科', '三乙'],
        ],
        metadata: {
          fileName: 'fileB.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const dataMap = new Map<string, DataTable>();
      dataMap.set('fileA', dataA);
      dataMap.set('fileB', dataB);

      const rules: CompletenessRule[] = [
        {
          id: 'rule-10',
          name: '跨文件一致性检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: false, // Disabled
          requiredFields: [],
          crossFileFields: ['医院等级'],
        },
      ];

      const violations = engine.detectCrossFileConsistency(dataMap, rules);

      expect(violations.length).toBe(0);
    });
  });

  describe('fix suggestion generation', () => {
    it('should generate appropriate fix suggestions for range violations', () => {
      const data: DataTable = {
        headers: ['科室名称', '死亡率'],
        rows: [
          ['外科', '150%'],
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-11',
          name: '死亡率检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: [],
          valueRanges: {
            '死亡率': { min: 0, max: 100 },
          },
        },
      ];

      const violations = engine.detect(data, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].fixSuggestion).toContain('死亡率');
      expect(violations[0].fixSuggestion).toContain('150');
      expect(violations[0].fixSuggestion).toContain('100');
    });

    it('should generate appropriate fix suggestions for empty required fields', () => {
      const data: DataTable = {
        headers: ['科室名称', '床位数'],
        rows: [
          ['内科', ''],
        ],
        metadata: {
          fileName: 'test.csv',
          totalRows: 1,
          totalCols: 2,
          loadedAt: new Date().toISOString(),
        },
      };

      const rules: CompletenessRule[] = [
        {
          id: 'rule-12',
          name: '必填字段检测',
          category: 'completeness',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
          requiredFields: ['床位数'],
        },
      ];

      const violations = engine.detect(data, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].fixSuggestion).toContain('床位数');
      expect(violations[0].fixSuggestion).toContain('2'); // row number
    });
  });
});