import { LogicEngine } from './LogicEngine';
import { DataTable, LogicRule } from '../types';

describe('LogicEngine', () => {
  let engine: LogicEngine;

  beforeEach(() => {
    engine = new LogicEngine();
  });

  const createDataTable = (headers: string[], rows: string[][], fileName = 'test.csv'): DataTable => ({
    headers,
    rows,
    metadata: {
      fileName,
      totalRows: rows.length,
      totalCols: headers.length,
      loadedAt: new Date().toISOString(),
    },
  });

  describe('detect', () => {
    it('should return empty array when no rules provided', () => {
      const data = createDataTable(['门诊人次', '挂号收入'], [['1000', '5000']]);
      const violations = engine.detect(data, []);
      expect(violations).toEqual([]);
    });

    it('should return empty array when rules are disabled', () => {
      const data = createDataTable(['住院死亡率'], [['150']]);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '住院死亡率逻辑校验',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '住院死亡率',
        rightOperand: 100,
        enabled: false,
      }];
      const violations = engine.detect(data, rules);
      expect(violations).toEqual([]);
    });

    it('should detect when field exceeds threshold (<=)', () => {
      const data = createDataTable(['住院死亡率'], [['150']]);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '住院死亡率逻辑校验',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '住院死亡率',
        rightOperand: 100,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
      // severity is 'high' because 150/100 = 1.5 ratio exceeds 1.5x threshold but not 2x
      expect(violations[0].severity).toBe('high');
      expect(violations[0].field).toBe('住院死亡率');
      expect(violations[0].actual).toBe('150');
    });

    it('should not flag values within threshold', () => {
      const data = createDataTable(['住院死亡率'], [['50']]);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '住院死亡率逻辑校验',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '住院死亡率',
        rightOperand: 100,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations).toEqual([]);
    });

    it('should detect values below threshold (>=)', () => {
      const data = createDataTable(['病床使用率'], [['-5']]);
      const rules: LogicRule[] = [{
        id: 'logic-002',
        name: '病床使用率非负',
        type: 'logic',
        category: '运营指标',
        fileFormat: 'csv',
        operator: '>=',
        leftOperand: '病床使用率',
        rightOperand: 0,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
      expect(violations[0].actual).toBe('-5');
    });

    it('should detect inequality violations (!=) when values are equal', () => {
      // For !=, a violation occurs when values ARE equal (they shouldn't be)
      const data = createDataTable(['科室代码', '科室名称'], [['100', '100']]);
      const rules: LogicRule[] = [{
        id: 'logic-003',
        name: '科室代码与名称应不同',
        type: 'logic',
        category: '基础数据',
        fileFormat: 'csv',
        operator: '!=',
        leftOperand: '科室代码',
        rightOperand: '科室名称',
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
    });

    it('should skip rows with empty values', () => {
      const data = createDataTable(['住院死亡率'], [[''], ['50']]);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '住院死亡率逻辑校验',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '住院死亡率',
        rightOperand: 100,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations).toEqual([]);
    });

    it('should handle percentage format values', () => {
      const data = createDataTable(['药占比'], [['65%']]);
      const rules: LogicRule[] = [{
        id: 'logic-004',
        name: '药占比合理性',
        type: 'logic',
        category: '药品管理',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '药占比',
        rightOperand: 60,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
      expect(violations[0].actual).toBe('65%');
    });

    it('should handle Chinese number format', () => {
      const data = createDataTable(['门诊次均费用'], [['１２５０']]);
      const rules: LogicRule[] = [{
        id: 'logic-005',
        name: '门诊次均费用合理性',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '门诊次均费用',
        rightOperand: 2000,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations).toEqual([]);
    });

    it('should determine severity based on thresholds', () => {
      const data = createDataTable(['住院死亡率'], [['60']]);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '住院死亡率逻辑校验',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '住院死亡率',
        rightOperand: 50,
        thresholds: {
          warning: 20,
          critical: 50,
        },
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
      // 60 > 50 (critical threshold), so severity is 'critical'
      expect(violations[0].severity).toBe('critical');
    });

    it('should handle field-to-field comparison', () => {
      const data = createDataTable(['实际床位数', '编制床位数'], [['100', '80']]);
      const rules: LogicRule[] = [{
        id: 'logic-006',
        name: '实际床位不超过编制',
        type: 'logic',
        category: '运营指标',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '实际床位数',
        rightOperand: '编制床位数',
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
    });

    it('should generate meaningful fix suggestions', () => {
      const data = createDataTable(['平均住院日'], [['35']]);
      const rules: LogicRule[] = [{
        id: 'logic-007',
        name: '平均住院日合理性',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '平均住院日',
        rightOperand: 30,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
      expect(violations[0].fixSuggestion).toContain('35');
      expect(violations[0].fixSuggestion).toContain('30');
    });

    it('should detect multiple violations across rows', () => {
      const data = createDataTable(['手术并发症发生率'], [['15'], ['35']]);
      const rules: LogicRule[] = [{
        id: 'logic-008',
        name: '手术并发症发生率逻辑',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '手术并发症发生率',
        rightOperand: 30,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
      expect(violations[0].row).toBe(3); // 2nd data row (35%)
    });
  });

  describe('edge cases', () => {
    it('should handle empty data table', () => {
      const data = createDataTable(['字段'], []);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '测试规则',
        type: 'logic',
        category: '测试',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '字段',
        rightOperand: 100,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations).toEqual([]);
    });

    it('should handle non-numeric values gracefully', () => {
      const data = createDataTable(['科室名称'], [['内科']]);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '测试规则',
        type: 'logic',
        category: '测试',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '科室名称',
        rightOperand: 100,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations).toEqual([]);
    });

    it('should handle various null representations', () => {
      const nullValues = ['', 'null', 'NULL', 'Null', 'N/A', 'n/a', '-', '--', '.'];
      for (const nullValue of nullValues) {
        const data = createDataTable(['死亡率'], [[nullValue]]);
        const rules: LogicRule[] = [{
          id: 'logic-001',
          name: '测试',
          type: 'logic',
          category: '测试',
          fileFormat: 'csv',
          operator: '<=',
          leftOperand: '死亡率',
          rightOperand: 100,
          enabled: true,
        }];
        const violations = engine.detect(data, rules);
        expect(violations).toEqual([]);
      }
    });

    it('should handle field name fuzzy matching', () => {
      const data = createDataTable(['住院死亡率(%)'], [['150']]);
      const rules: LogicRule[] = [{
        id: 'logic-001',
        name: '住院死亡率',
        type: 'logic',
        category: '医疗质量',
        fileFormat: 'csv',
        operator: '<=',
        leftOperand: '住院死亡率',
        rightOperand: 100,
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
    });

    it('should detect == operator violations for numeric values', () => {
      const data = createDataTable(['状态'], [['0']]);
      const rules: LogicRule[] = [{
        id: 'logic-009',
        name: '状态应为有效',
        type: 'logic',
        category: '基础数据',
        fileFormat: 'csv',
        operator: '==',
        leftOperand: '状态',
        rightOperand: '1',
        enabled: true,
      }];
      const violations = engine.detect(data, rules);
      expect(violations.length).toBe(1);
    });
  });
});