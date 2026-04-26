import { RuleConfigLoader } from '../src/engines/RuleConfigLoader';
import * as fs from 'fs-extra';
import * as path from 'path';

describe('RuleConfigLoader', () => {
  const loader = new RuleConfigLoader();
  const testRulesPath = path.join(__dirname, 'test-rules.json');

  afterEach(async () => {
    if (await fs.pathExists(testRulesPath)) {
      await fs.remove(testRulesPath);
    }
  });

  describe('validateConfig', () => {
    it('should validate correct completeness rule', () => {
      const rules = [
        {
          id: 'test-001',
          name: '测试规则',
          category: '测试',
          type: 'completeness',
          fileFormat: 'csv',
          requiredFields: ['字段1', '字段2'],
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should validate correct logic rule', () => {
      const rules = [
        {
          id: 'test-002',
          name: '测试逻辑规则',
          category: '测试',
          type: 'logic',
          fileFormat: 'csv',
          operator: '<=',
          leftOperand: '字段1',
          rightOperand: 100,
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should validate correct cross-table rule', () => {
      const rules = [
        {
          id: 'test-003',
          name: '测试跨表规则',
          category: '测试',
          type: 'cross-table',
          fileFormat: 'xlsx',
          table1Id: 'file1',
          table1Field: '科室',
          table2Id: 'file2',
          table2Field: '科室名称',
          relationship: 'equals',
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject rule with missing id', () => {
      const rules = [
        {
          name: '测试规则',
          category: '测试',
          type: 'completeness',
          fileFormat: 'csv',
          requiredFields: [],
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.field.includes('.id'))).toBe(true);
    });

    it('should reject rule with duplicate id', () => {
      const rules = [
        {
          id: 'dup-id',
          name: '规则1',
          category: '测试',
          type: 'completeness',
          fileFormat: 'csv',
          requiredFields: [],
          enabled: true,
        },
        {
          id: 'dup-id',
          name: '规则2',
          category: '测试',
          type: 'logic',
          operator: '>',
          leftOperand: 'a',
          rightOperand: 1,
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.message.includes('Duplicate'))).toBe(true);
    });

    it('should reject rule with invalid type', () => {
      const rules = [
        {
          id: 'test-invalid',
          name: '测试规则',
          category: '测试',
          type: 'invalid-type',
          fileFormat: 'csv',
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.field.includes('.type'))).toBe(true);
    });

    it('should reject logic rule without operator', () => {
      const rules = [
        {
          id: 'test-no-op',
          name: '测试规则',
          category: '测试',
          type: 'logic',
          fileFormat: 'csv',
          leftOperand: 'a',
          rightOperand: 1,
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.field.includes('.operator'))).toBe(true);
    });

    it('should reject cross-table rule without table1Id', () => {
      const rules = [
        {
          id: 'test-no-table1',
          name: '测试规则',
          category: '测试',
          type: 'cross-table',
          fileFormat: 'xlsx',
          table1Field: '科室',
          table2Id: 'file2',
          table2Field: '科室名称',
          relationship: 'equals',
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.field.includes('.table1Id'))).toBe(true);
    });

    it('should reject completeness rule without requiredFields', () => {
      const rules = [
        {
          id: 'test-no-req',
          name: '测试规则',
          category: '测试',
          type: 'completeness',
          fileFormat: 'csv',
          enabled: true,
        },
      ];

      const result = loader.validateConfig(rules);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.field.includes('.requiredFields'))).toBe(true);
    });

    it('should accept empty array', () => {
      const result = loader.validateConfig([]);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('loadConfig', () => {
    it('should load and validate rules from file', async () => {
      const testRules = [
        {
          id: 'load-test',
          name: '加载测试规则',
          category: '测试',
          type: 'completeness',
          fileFormat: 'csv',
          requiredFields: ['field1'],
          enabled: true,
        },
      ];

      await fs.writeJSON(testRulesPath, testRules);
      const rules = await loader.loadConfig(testRulesPath);

      expect(rules).toHaveLength(1);
      expect(rules[0].id).toBe('load-test');
    });

    it('should throw error for non-existent file', async () => {
      await expect(loader.loadConfig('/non/existent/path.json')).rejects.toThrow(
        'Rule configuration file not found'
      );
    });

    it('should throw error for invalid JSON', async () => {
      await fs.writeFile(testRulesPath, '{ invalid json }');
      await expect(loader.loadConfig(testRulesPath)).rejects.toThrow('Invalid JSON');
    });

    it('should throw error if config is not an array', async () => {
      await fs.writeJSON(testRulesPath, { id: 'test' });
      await expect(loader.loadConfig(testRulesPath)).rejects.toThrow('must be an array');
    });
  });

  describe('loadDefaultRules', () => {
    it('should load default rules from default path', async () => {
      const defaultPath = path.join(__dirname, '..', 'data', 'default-rules.json');

      if (await fs.pathExists(defaultPath)) {
        const rules = await loader.loadDefaultRules();
        expect(rules.length).toBeGreaterThan(0);
      } else {
        const rules = await loader.loadDefaultRules();
        expect(rules).toEqual([]);
      }
    });
  });

  describe('loadWithDefaults', () => {
    it('should merge user rules with defaults', async () => {
      const userRules = [
        {
          id: 'user-override',
          name: '用户覆盖规则',
          category: '测试',
          type: 'logic',
          fileFormat: 'csv',
          operator: '<',
          leftOperand: 'a',
          rightOperand: 10,
          enabled: true,
        },
      ];

      await fs.writeJSON(testRulesPath, userRules);
      const rules = await loader.loadWithDefaults(testRulesPath);

      // Should contain default rules plus user rules
      expect(rules.length).toBeGreaterThan(0);

      // User rule should exist
      const userRule = rules.find(r => r.id === 'user-override');
      expect(userRule).toBeDefined();
    });
  });
});