import * as fs from 'fs-extra';
import * as path from 'path';
import {
  Rule,
  CompletenessRule,
  LogicRule,
  CrossTableRule,
  ValidationResult,
  ValidationError,
  FileFormat,
  Severity,
} from '../types';

/**
 * RuleConfigLoader - Loads and validates rule configuration files
 */
export class RuleConfigLoader {
  private defaultRulesPath: string;

  constructor(defaultRulesPath?: string) {
    this.defaultRulesPath = defaultRulesPath || path.join('data', 'default-rules.json');
  }

  /**
   * Load rules from a configuration file
   */
  async loadConfig(configPath: string): Promise<Rule[]> {
    const absolutePath = path.resolve(configPath);

    if (!(await fs.pathExists(absolutePath))) {
      throw new Error(`Rule configuration file not found: ${absolutePath}`);
    }

    const rawContent = await fs.readFile(absolutePath, 'utf-8');
    let parsed: unknown;

    try {
      parsed = JSON.parse(rawContent);
    } catch {
      throw new Error(`Invalid JSON in rule configuration file: ${absolutePath}`);
    }

    if (!Array.isArray(parsed)) {
      throw new Error(`Rule configuration must be an array, got: ${typeof parsed}`);
    }

    const validationResult = this.validateConfig(parsed);
    if (!validationResult.valid) {
      const errorMessages = validationResult.errors.map(e => `${e.field}: ${e.message}`).join('; ');
      throw new Error(`Rule configuration validation failed: ${errorMessages}`);
    }

    return parsed as Rule[];
  }

  /**
   * Load default rules from data/default-rules.json
   */
  async loadDefaultRules(): Promise<Rule[]> {
    const defaultPath = path.resolve(this.defaultRulesPath);

    if (!(await fs.pathExists(defaultPath))) {
      console.warn(`Default rules file not found at ${defaultPath}, returning empty rules`);
      return [];
    }

    return this.loadConfig(defaultPath);
  }

  /**
   * Merge user rules with default rules (user rules override defaults)
   */
  async loadWithDefaults(userConfigPath?: string): Promise<Rule[]> {
    const defaultRules = await this.loadDefaultRules();
    const defaultRuleIds = new Set(defaultRules.map(r => r.id));

    let userRules: Rule[] = [];
    if (userConfigPath) {
      userRules = await this.loadConfig(userConfigPath);
    }

    // Separate user rules into those that override defaults and new ones
    const overrides = userRules.filter(r => defaultRuleIds.has(r.id));
    const newRules = userRules.filter(r => !defaultRuleIds.has(r.id));

    // Apply overrides to default rules
    const mergedRules = defaultRules.map(defaultRule => {
      const override = overrides.find(r => r.id === defaultRule.id);
      return override !== undefined ? override : defaultRule;
    });

    // Add new rules that don't exist in defaults
    return [...mergedRules, ...newRules];
  }

  /**
   * Validate rule configuration array
   */
  validateConfig(rules: unknown[]): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: string[] = [];
    const ruleIds = new Set<string>();

    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i] as Record<string, unknown>;
      const index = i + 1;

      // Check required base fields
      if (typeof rule.id !== 'string' || !rule.id.trim()) {
        errors.push({
          field: `[${index}].id`,
          message: 'id is required and must be a non-empty string',
          value: rule.id,
        });
      } else if (ruleIds.has(rule.id)) {
        errors.push({
          field: `[${index}].id`,
          message: `Duplicate rule id: ${rule.id}`,
          value: rule.id,
        });
      } else {
        ruleIds.add(rule.id);
      }

      if (typeof rule.name !== 'string' || !rule.name.trim()) {
        errors.push({
          field: `[${index}].name`,
          message: 'name is required and must be a non-empty string',
          value: rule.name,
        });
      }

      if (typeof rule.category !== 'string' || !rule.category.trim()) {
        errors.push({
          field: `[${index}].category`,
          message: 'category is required and must be a non-empty string',
          value: rule.category,
        });
      }

      const validFormats: FileFormat[] = ['csv', 'xlsx', 'xls', 'json'];
      if (rule.fileFormat && !validFormats.includes(rule.fileFormat as FileFormat)) {
        errors.push({
          field: `[${index}].fileFormat`,
          message: `fileFormat must be one of: ${validFormats.join(', ')}`,
          value: rule.fileFormat,
        });
      }

      if (typeof rule.enabled !== 'boolean') {
        warnings.push(`[${index}].enabled defaults to true if not specified`);
      }

      // Type-specific validation
      const ruleType = rule.type as string;
      if (!['completeness', 'logic', 'cross-table'].includes(ruleType)) {
        errors.push({
          field: `[${index}].type`,
          message: 'type must be "completeness", "logic", or "cross-table"',
          value: ruleType,
        });
      } else if (ruleType === 'completeness') {
        this.validateCompletenessRule(rule, index, errors, warnings);
      } else if (ruleType === 'logic') {
        this.validateLogicRule(rule, index, errors, warnings);
      } else if (ruleType === 'cross-table') {
        this.validateCrossTableRule(rule, index, errors, warnings);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  private validateCompletenessRule(
    rule: Record<string, unknown>,
    index: number,
    errors: ValidationError[],
    warnings: string[]
  ): void {
    const completeness = rule as Partial<CompletenessRule>;

    if (!Array.isArray(completeness.requiredFields)) {
      errors.push({
        field: `[${index}].requiredFields`,
        message: 'requiredFields must be an array for completeness rules',
        value: completeness.requiredFields,
      });
    }

    if (completeness.allowNullFields && !Array.isArray(completeness.allowNullFields)) {
      errors.push({
        field: `[${index}].allowNullFields`,
        message: 'allowNullFields must be an array if specified',
        value: completeness.allowNullFields,
      });
    }

    if (completeness.valueRanges && typeof completeness.valueRanges !== 'object') {
      errors.push({
        field: `[${index}].valueRanges`,
        message: 'valueRanges must be an object with field constraints',
        value: completeness.valueRanges,
      });
    }
  }

  private validateLogicRule(
    rule: Record<string, unknown>,
    index: number,
    errors: ValidationError[],
    warnings: string[]
  ): void {
    const logic = rule as Partial<LogicRule>;
    const validOperators = ['>', '<', '>=', '<=', '==', '!='];

    if (!logic.operator || !validOperators.includes(logic.operator)) {
      errors.push({
        field: `[${index}].operator`,
        message: `operator must be one of: ${validOperators.join(', ')}`,
        value: logic.operator,
      });
    }

    if (logic.leftOperand === undefined || logic.leftOperand === null) {
      errors.push({
        field: `[${index}].leftOperand`,
        message: 'leftOperand is required for logic rules',
        value: logic.leftOperand,
      });
    }

    if (logic.rightOperand === undefined || logic.rightOperand === null) {
      errors.push({
        field: `[${index}].rightOperand`,
        message: 'rightOperand is required for logic rules',
        value: logic.rightOperand,
      });
    }
  }

  private validateCrossTableRule(
    rule: Record<string, unknown>,
    index: number,
    errors: ValidationError[],
    warnings: string[]
  ): void {
    const crossTable = rule as Partial<CrossTableRule>;
    const validRelationships = ['equals', 'greater', 'less', 'proportional'];

    if (!crossTable.table1Id || typeof crossTable.table1Id !== 'string') {
      errors.push({
        field: `[${index}].table1Id`,
        message: 'table1Id is required for cross-table rules',
        value: crossTable.table1Id,
      });
    }

    if (!crossTable.table1Field || typeof crossTable.table1Field !== 'string') {
      errors.push({
        field: `[${index}].table1Field`,
        message: 'table1Field is required for cross-table rules',
        value: crossTable.table1Field,
      });
    }

    if (!crossTable.table2Id || typeof crossTable.table2Id !== 'string') {
      errors.push({
        field: `[${index}].table2Id`,
        message: 'table2Id is required for cross-table rules',
        value: crossTable.table2Id,
      });
    }

    if (!crossTable.table2Field || typeof crossTable.table2Field !== 'string') {
      errors.push({
        field: `[${index}].table2Field`,
        message: 'table2Field is required for cross-table rules',
        value: crossTable.table2Field,
      });
    }

    if (crossTable.relationship && !validRelationships.includes(crossTable.relationship)) {
      errors.push({
        field: `[${index}].relationship`,
        message: `relationship must be one of: ${validRelationships.join(', ')}`,
        value: crossTable.relationship,
      });
    }
  }
}

export default RuleConfigLoader;