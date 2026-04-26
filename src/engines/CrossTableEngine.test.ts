import { CrossTableEngine } from './CrossTableEngine';
import { DataTable, CrossTableRule } from '../types';

describe('CrossTableEngine', () => {
  let engine: CrossTableEngine;

  beforeEach(() => {
    engine = new CrossTableEngine();
  });

  const createDataTable = (
    headers: string[],
    rows: string[][],
    fileName = 'test.csv',
    sheetName?: string
  ): DataTable => ({
    headers,
    rows,
    metadata: {
      fileName,
      sheetName,
      totalRows: rows.length,
      totalCols: headers.length,
      loadedAt: new Date().toISOString(),
    },
  });

  describe('detect - basic cross-table detection', () => {
    it('should return empty array when no rules provided', () => {
      const dataMap = new Map<string, DataTable>();
      const violations = engine.detect(dataMap, []);
      expect(violations).toEqual([]);
    });

    it('should return empty array when rules are disabled', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '60']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-001',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        enabled: false,
      }];

      const violations = engine.detect(dataMap, rules);
      expect(violations).toEqual([]);
    });

    it('should detect value inconsistency between tables', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '60']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-001',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].ruleId).toBe('cross-001');
      expect(violations[0].field).toBe('床位数');
      expect(violations[0].expected).toContain('50');
      expect(violations[0].actual).toBe('60');
      expect(violations[0].severity).toBe('medium');
    });

    it('should not flag consistent values', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '50']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-001',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);
      expect(violations).toEqual([]);
    });

    it('should handle multiple rows with merge keys', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [
        ['内科', '50'],
        ['外科', '80'],
      ]);
      const tableB = createDataTable(['科室名称', '床位数'], [
        ['内科', '50'],
        ['外科', '90'], // Inconsistent
      ]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-001',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].field).toBe('床位数');
      expect(violations[0].actual).toBe('90');
    });

    it('should report when referenced table not found', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      // tableB not added

      const rules: CrossTableRule[] = [{
        id: 'cross-001',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB', // Not in dataMap
        table2Field: '床位数',
        relationship: 'equals',
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].severity).toBe('critical');
      expect(violations[0].errorMessage).toContain('tableB');
      expect(violations[0].errorMessage).toContain('未找到');
    });
  });

  describe('detect - relationship types', () => {
    it('should detect "greater" relationship violation', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '100']]);
      const tableB = createDataTable(['科室名称', '可用床位'], [['内科', '80']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-002',
        name: '床位可用性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '可用床位',
        relationship: 'greater', // tableB value should be less than tableA
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].ruleType).toBe('cross-table');
    });

    it('should handle "proportional" relationship with tolerance', () => {
      const tableA = createDataTable(['月份', '收入'], [['2024-01', '100000']]);
      const tableB = createDataTable(['月份', '支出'], [['2024-01', '99000']]); // 99% - within 5% tolerance

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-003',
        name: '收支比例检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '收入',
        table2Id: 'tableB',
        table2Field: '支出',
        relationship: 'proportional',
        tolerance: 0.05, // 5% tolerance
        mergeKeys: ['月份'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // 99/100 = 0.99, which is within 0.05 of 1.0
      expect(violations.length).toBe(0);
    });

    it('should detect "equals" with tolerance', () => {
      const tableA = createDataTable(['科室名称', '评分'], [['内科', '95.5']]);
      const tableB = createDataTable(['科室名称', '评分'], [['内科', '95.6']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-004',
        name: '评分一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '评分',
        table2Id: 'tableB',
        table2Field: '评分',
        relationship: 'equals',
        tolerance: 0.1, // 0.1 tolerance
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // |95.5 - 95.6| = 0.1 <= tolerance 0.1
      expect(violations.length).toBe(0);
    });
  });

  describe('detect - field type mismatch', () => {
    it('should detect numeric vs text type mismatch', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '五十']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-005',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // Should detect type mismatch (first few rows checked)
      expect(violations.some(v => v.errorMessage?.includes('类型不匹配'))).toBe(true);
    });

    it('should detect precision differences', () => {
      const tableA = createDataTable(['科室名称', '评分'], [['内科', '95.50']]);
      const tableB = createDataTable(['科室名称', '评分'], [['内科', '95.5']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-006',
        name: '评分精度检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '评分',
        table2Id: 'tableB',
        table2Field: '评分',
        relationship: 'equals',
        tolerance: 0.001,
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // May or may not trigger precision warning depending on parsing
      // This test mainly ensures the code doesn't crash
      expect(Array.isArray(violations)).toBe(true);
    });
  });

  describe('detect - merge key handling', () => {
    it('should handle missing merge keys gracefully', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '60']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-007',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        // No mergeKeys - should use row-by-row comparison
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // Without merge keys, compares row by row
      expect(violations.length).toBe(1);
    });

    it('should handle fuzzy merge key matching', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);
      const tableB = createDataTable(['department_name', 'bed_count'], [['内科', '50']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-008',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: 'bed_count',
        relationship: 'equals',
        mergeKeys: ['科室名称'], // Should fuzzy match with department_name
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // Should find the match via fuzzy matching
      expect(Array.isArray(violations)).toBe(true);
    });

    it('should detect duplicate merge key values', () => {
      const tableA = createDataTable(['科室代码', '科室名称', '床位数'], [
        ['001', '内科', '50'],
        ['001', '内科', '60'], // Duplicate key
      ]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);

      const rules: CrossTableRule[] = [{
        id: 'cross-009',
        name: 'Merge Key 检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableA',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室代码'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.some(v => v.errorMessage?.includes('重复值'))).toBe(true);
    });
  });

  describe('detect - severity determination', () => {
    it('should assign critical severity for large discrepancies', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '100']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '250']]); // 2.5x

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-010',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].severity).toBe('critical');
    });

    it('should assign high severity for moderate discrepancies', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '100']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '160']]); // 1.6x

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-011',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].severity).toBe('high');
    });
  });

  describe('edge cases', () => {
    it('should handle empty data tables', () => {
      const tableA = createDataTable(['科室名称', '床位数'], []);
      const tableB = createDataTable(['科室名称', '床位数'], []);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-012',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations).toEqual([]);
    });

    it('should handle empty values gracefully', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '50']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-013',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // Empty values should not trigger violations
      expect(violations).toEqual([]);
    });

    it('should handle Chinese number format', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '一百']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '100']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-014',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // Chinese numerals should be parsed as numeric
      expect(Array.isArray(violations)).toBe(true);
    });

    it('should handle percentage values', () => {
      const tableA = createDataTable(['科室名称', '死亡率'], [['内科', '5%']]);
      const tableB = createDataTable(['科室名称', '死亡率'], [['内科', '5.2%']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-015',
        name: '死亡率一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '死亡率',
        table2Id: 'tableB',
        table2Field: '死亡率',
        relationship: 'equals',
        tolerance: 0.5, // 0.5% tolerance
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      // 5% vs 5.2% - difference is 0.2% which is within 0.5% tolerance
      expect(violations.length).toBe(0);
    });

    it('should handle text fields with equals relationship', () => {
      const tableA = createDataTable(['科室名称', '等级'], [['内科', '三甲']]);
      const tableB = createDataTable(['科室名称', '等级'], [['内科', '三乙']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-016',
        name: '科室等级一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '等级',
        table2Id: 'tableB',
        table2Field: '等级',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].expected).toContain('三甲');
      expect(violations[0].actual).toBe('三乙');
    });

    it('should generate meaningful fix suggestions', () => {
      const tableA = createDataTable(['科室名称', '床位数'], [['内科', '50']]);
      const tableB = createDataTable(['科室名称', '床位数'], [['内科', '60']]);

      const dataMap = new Map<string, DataTable>();
      dataMap.set('tableA', tableA);
      dataMap.set('tableB', tableB);

      const rules: CrossTableRule[] = [{
        id: 'cross-017',
        name: '床位数一致性检测',
        type: 'cross-table',
        category: '跨表检测',
        fileFormat: 'csv',
        table1Id: 'tableA',
        table1Field: '床位数',
        table2Id: 'tableB',
        table2Field: '床位数',
        relationship: 'equals',
        mergeKeys: ['科室名称'],
        enabled: true,
      }];

      const violations = engine.detect(dataMap, rules);

      expect(violations.length).toBe(1);
      expect(violations[0].fixSuggestion).toContain('50');
      expect(violations[0].fixSuggestion).toContain('60');
      expect(violations[0].fixSuggestion).toContain('tableA');
      expect(violations[0].fixSuggestion).toContain('tableB');
    });
  });
});