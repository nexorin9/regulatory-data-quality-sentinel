import {
  DataTable,
  CrossTableRule,
  RuleViolation,
  Severity,
} from '../types';

/**
 * CrossTableEngine - Detects cross-file/cross-sheet consistency violations
 *
 * Checks for:
 * - Cross-file field value inconsistencies (same key records should have same values)
 * - Field type mismatches (numeric vs text, precision differences)
 * - Record alignment via merge keys (department, time period, etc.)
 * - Merge conflict resolution with authoritative source priority
 */
export class CrossTableEngine {
  /**
   * Primary authoritative source ID (if configured in rules)
   */
  private authoritativeSource?: string;

  /**
   * Detect cross-table violations across multiple data tables
   */
  detect(dataMap: Map<string, DataTable>, rules: CrossTableRule[]): RuleViolation[] {
    const violations: RuleViolation[] = [];

    // Determine authoritative source from rules
    this.authoritativeSource = this.findAuthoritativeSource(rules);

    for (const rule of rules) {
      if (!rule.enabled || rule.type !== 'cross-table') {
        continue;
      }

      // Get the two tables involved
      const table1 = dataMap.get(rule.table1Id);
      const table2 = dataMap.get(rule.table2Id);

      if (!table1 || !table2) {
        // Tables not found - report configuration issue
        violations.push(this.createTableNotFoundViolation(rule, table1, table2));
        continue;
      }

      // Detect value inconsistencies between tables
      const valueViolations = this.detectCrossTableValueInconsistencies(
        dataMap, rule
      );
      violations.push(...valueViolations);

      // Detect field type mismatches
      const typeViolations = this.detectFieldTypeMismatches(
        table1, table2, rule
      );
      violations.push(...typeViolations);
    }

    // Detect merge key inconsistencies across all tables
    const mergeKeyViolations = this.detectMergeKeyInconsistencies(dataMap, rules);
    violations.push(...mergeKeyViolations);

    return violations;
  }

  /**
   * Find authoritative source from rules configuration
   */
  private findAuthoritativeSource(rules: CrossTableRule[]): string | undefined {
    for (const rule of rules) {
      if (rule.id.includes('authoritative') || rule.tags?.includes('authoritative')) {
        return rule.table1Id;
      }
    }
    return undefined;
  }

  /**
   * Detect value inconsistencies between two tables
   */
  private detectCrossTableValueInconsistencies(
    dataMap: Map<string, DataTable>,
    rule: CrossTableRule
  ): RuleViolation[] {
    const violations: RuleViolation[] = [];

    const table1 = dataMap.get(rule.table1Id);
    const table2 = dataMap.get(rule.table2Id);

    if (!table1 || !table2) {
      return violations;
    }

    // Build index maps for each table based on merge keys
    const table1Index = this.buildIndexMap(table1, rule.mergeKeys);
    const table2Index = this.buildIndexMap(table2, rule.mergeKeys);

    // Find common keys between tables
    const commonKeys = this.findCommonKeys(table1Index, table2Index);

    const table1HeaderMap = this.buildHeaderIndexMap(table1.headers);
    const table2HeaderMap = this.buildHeaderIndexMap(table2.headers);

    const field1Index = this.findColumnIndex(rule.table1Field, table1.headers, table1HeaderMap);
    const field2Index = this.findColumnIndex(rule.table2Field, table2.headers, table2HeaderMap);

    if (field1Index === -1 || field2Index === -1) {
      return violations;
    }

    // Compare values for each matching record pair
    for (const key of commonKeys) {
      const rows1 = table1Index.get(key) || [];
      const rows2 = table2Index.get(key) || [];

      // Compare each pair of matching rows
      for (let i = 0; i < Math.max(rows1.length, rows2.length); i++) {
        const row1 = rows1[Math.min(i, rows1.length - 1)];
        const row2 = rows2[Math.min(i, rows2.length - 1)];

        const value1 = row1[field1Index] || '';
        const value2 = row2[field2Index] || '';

        const isConsistent = this.checkRelationship(
          value1, value2, rule.relationship, rule.tolerance
        );

        if (!isConsistent) {
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            ruleType: 'cross-table',
            severity: this.determineSeverity(rule, value1, value2),
            fileName: table2.metadata.fileName,
            sheetName: table2.metadata.sheetName,
            row: i + 2,
            field: rule.table2Field,
            expected: this.getExpectedValue(value1, rule.relationship, rule.tolerance),
            actual: value2,
            errorMessage: `跨表字段 "${rule.table1Field}" 与 "${rule.table2Field}" 不满足 "${rule.relationship}" 关系`,
            fixSuggestion: this.generateFixSuggestion(rule, value1, value2),
            detectedAt: new Date().toISOString(),
          });
        }
      }
    }

    // Handle records that only exist in one table
    const table1OnlyKeys = commonKeys.size === 0
      ? new Set(table1Index.keys())
      : new Set([...table1Index.keys()].filter(k => !table2Index.has(k)));

    const table2OnlyKeys = new Set([...table2Index.keys()].filter(k => !table1Index.has(k)));

    // Report missing associations
    if (table1OnlyKeys.size > 0 && table2OnlyKeys.size > 0) {
      violations.push({
        ruleId: rule.id,
        ruleName: rule.name,
        ruleType: 'cross-table',
        severity: 'medium',
        fileName: table2.metadata.fileName,
        sheetName: table2.metadata.sheetName,
        field: rule.mergeKeys?.join(', ') || 'key',
        expected: `${Array.from(table1OnlyKeys).slice(0, 3).join(', ')}...`,
        actual: 'records not found in secondary table',
        errorMessage: `存在仅在主表（${rule.table1Id}）中存在的记录，跨表对照不完整`,
        fixSuggestion: `请核实 ${rule.table1Id} 与 ${rule.table2Id} 中的记录是否完整匹配，或检查 mergeKeys 配置是否正确`,
        detectedAt: new Date().toISOString(),
      });
    }

    return violations;
  }

  /**
   * Build index map for quick lookup by merge keys
   */
  private buildIndexMap(
    table: DataTable,
    mergeKeys?: string[]
  ): Map<string, string[][]> {
    const indexMap = new Map<string, string[][]>();

    if (!mergeKeys || mergeKeys.length === 0) {
      // No merge keys - treat entire table as single group
      indexMap.set('all', table.rows);
      return indexMap;
    }

    const headerMap = this.buildHeaderIndexMap(table.headers);
    const keyIndices = mergeKeys
      .map(k => this.findColumnIndex(k, table.headers, headerMap))
      .filter(i => i !== -1);

    if (keyIndices.length === 0) {
      indexMap.set('all', table.rows);
      return indexMap;
    }

    for (const row of table.rows) {
      const keyParts = keyIndices.map(i => row[i] || '').join('|');
      if (!indexMap.has(keyParts)) {
        indexMap.set(keyParts, []);
      }
      indexMap.get(keyParts)!.push(row);
    }

    return indexMap;
  }

  /**
   * Find common keys between two index maps
   */
  private findCommonKeys(
    map1: Map<string, string[][]>,
    map2: Map<string, string[][]>
  ): Set<string> {
    const common = new Set<string>();
    for (const key of map1.keys()) {
      if (map2.has(key)) {
        common.add(key);
      }
    }
    return common;
  }

  /**
   * Check if two values satisfy the specified relationship
   */
  private checkRelationship(
    value1: string,
    value2: string,
    relationship: string,
    tolerance?: number
  ): boolean {
    // Handle empty values
    if (this.isEmptyValue(value1) || this.isEmptyValue(value2)) {
      return true; // Empty values are not considered violations
    }

    const num1 = this.parseNumericValue(value1);
    const num2 = this.parseNumericValue(value2);

    // If both are numeric, do numeric comparison
    if (num1 !== null && num2 !== null) {
      return this.checkNumericRelationship(num1, num2, relationship, tolerance);
    }

    // If both are non-numeric, do string comparison
    if (num1 === null && num2 === null) {
      return this.checkStringRelationship(value1, value2, relationship);
    }

    // Type mismatch - numeric vs text
    if (relationship === 'equals') {
      return false; // Types don't match
    }

    return true; // For other relationships, type mismatch is not a direct violation
  }

  /**
   * Check numeric relationship with tolerance
   */
  private checkNumericRelationship(
    num1: number,
    num2: number,
    relationship: string,
    tolerance?: number
  ): boolean {
    const tol = tolerance || 0;

    switch (relationship) {
      case 'equals':
        return Math.abs(num1 - num2) <= tol;

      case 'greater':
        return num2 > num1 + tol;

      case 'less':
        return num2 < num1 - tol;

      case 'proportional': {
        if (num1 === 0) return num2 === 0;
        const ratio = num2 / num1;
        // Check if ratio is within tolerance of 1.0
        return Math.abs(ratio - 1) <= tol;
      }

      default:
        return true;
    }
  }

  /**
   * Check string relationship
   */
  private checkStringRelationship(
    str1: string,
    str2: string,
    relationship: string
  ): boolean {
    const normalized1 = str1.trim().toLowerCase();
    const normalized2 = str2.trim().toLowerCase();

    switch (relationship) {
      case 'equals':
        return normalized1 === normalized2;

      case 'greater':
        return normalized2 > normalized1;

      case 'less':
        return normalized2 < normalized1;

      default:
        return true;
    }
  }

  /**
   * Get expected value description
   */
  private getExpectedValue(value: string, relationship: string, tolerance?: number): string {
    const num = this.parseNumericValue(value);

    switch (relationship) {
      case 'equals':
        return num !== null
          ? `= ${value} (±${tolerance || 0})`
          : `= "${value}"`;

      case 'greater':
        return num !== null
          ? `> ${value}`
          : `> "${value}"`;

      case 'less':
        return num !== null
          ? `< ${value}`
          : `< "${value}"`;

      case 'proportional':
        return num !== null
          ? `≈ ${value} (±${(tolerance || 0) * 100}%)`
          : `≈ "${value}"`;

      default:
        return value;
    }
  }

  /**
   * Detect field type mismatches between two tables
   */
  private detectFieldTypeMismatches(
    table1: DataTable,
    table2: DataTable,
    rule: CrossTableRule
  ): RuleViolation[] {
    const violations: RuleViolation[] = [];

    const table1HeaderMap = this.buildHeaderIndexMap(table1.headers);
    const table2HeaderMap = this.buildHeaderIndexMap(table2.headers);

    const field1Index = this.findColumnIndex(rule.table1Field, table1.headers, table1HeaderMap);
    const field2Index = this.findColumnIndex(rule.table2Field, table2.headers, table2HeaderMap);

    if (field1Index === -1 || field2Index === -1) {
      return violations;
    }

    // Sample values from each table to detect type mismatches
    const sampleSize = Math.min(10, Math.max(table1.rows.length, table2.rows.length));

    for (let i = 0; i < sampleSize; i++) {
      const row1 = table1.rows[i];
      const row2 = table2.rows[i];

      if (!row1 || !row2) continue;

      const value1 = row1[field1Index] || '';
      const value2 = row2[field2Index] || '';

      if (this.isEmptyValue(value1) || this.isEmptyValue(value2)) {
        continue;
      }

      const isNumeric1 = this.parseNumericValue(value1) !== null;
      const isNumeric2 = this.parseNumericValue(value2) !== null;

      if (isNumeric1 !== isNumeric2) {
        // Type mismatch detected
        violations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          ruleType: 'cross-table',
          severity: 'high',
          fileName: table2.metadata.fileName,
          sheetName: table2.metadata.sheetName,
          row: i + 2,
          field: rule.table2Field,
          expected: isNumeric1 ? `numeric (like "${value1}")` : `text (like "${value1}")`,
          actual: isNumeric2 ? `numeric` : `text`,
          errorMessage: `字段类型不匹配: "${rule.table1Field}" 为 ${isNumeric1 ? '数值' : '文本'} 类型，但 "${rule.table2Field}" 为 ${isNumeric2 ? '数值' : '文本'} 类型`,
          fixSuggestion: `请检查 "${rule.table2Field}" 的数据格式，确保与 "${rule.table1Field}" 类型一致（如数值字段不应包含文本）`,
          detectedAt: new Date().toISOString(),
        });
        break; // Only report once per rule
      }

      // Check precision differences for numeric values
      if (isNumeric1 && isNumeric2) {
        const decimalPlaces1 = this.countDecimalPlaces(value1);
        const decimalPlaces2 = this.countDecimalPlaces(value2);

        if (Math.abs(decimalPlaces1 - decimalPlaces2) > 1) {
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            ruleType: 'cross-table',
            severity: 'low',
            fileName: table2.metadata.fileName,
            sheetName: table2.metadata.sheetName,
            row: i + 2,
            field: rule.table2Field,
            expected: `precision ~${decimalPlaces1} decimals (like "${value1}")`,
            actual: `${decimalPlaces2} decimals`,
            errorMessage: `数值精度不一致: "${rule.table1Field}" 有 ${decimalPlaces1} 位小数，"${rule.table2Field}" 有 ${decimalPlaces2} 位小数`,
            fixSuggestion: `建议统一小数位数，避免因精度差异导致数据对比不准确`,
            detectedAt: new Date().toISOString(),
          });
        }
      }
    }

    return violations;
  }

  /**
   * Detect merge key inconsistencies across all tables
   */
  private detectMergeKeyInconsistencies(
    dataMap: Map<string, DataTable>,
    rules: CrossTableRule[]
  ): RuleViolation[] {
    const violations: RuleViolation[] = [];

    // Collect all merge keys from rules
    const allMergeKeys = new Set<string>();
    for (const rule of rules) {
      if (rule.mergeKeys) {
        rule.mergeKeys.forEach(k => allMergeKeys.add(k));
      }
    }

    if (allMergeKeys.size === 0) {
      return violations;
    }

    // Check each table for merge key consistency
    for (const [tableId, table] of dataMap.entries()) {
      const headerMap = this.buildHeaderIndexMap(table.headers);

      for (const mergeKey of allMergeKeys) {
        const colIndex = this.findColumnIndex(mergeKey, table.headers, headerMap);

        if (colIndex === -1) {
          // Merge key field missing - this might be intentional or a configuration issue
          continue;
        }

        // Check for duplicate/non-unique key values within the same table
        const keyValues = new Map<string, number>();
        for (let i = 0; i < table.rows.length; i++) {
          const keyValue = table.rows[i][colIndex] || '';
          if (this.isEmptyValue(keyValue)) continue;

          if (keyValues.has(keyValue)) {
            violations.push({
              ruleId: `merge-key-${tableId}`,
              ruleName: `Merge Key 一致性检测`,
              ruleType: 'cross-table',
              severity: 'medium',
              fileName: table.metadata.fileName,
              sheetName: table.metadata.sheetName,
              row: i + 2,
              field: mergeKey,
              expected: 'unique key value',
              actual: `duplicate: "${keyValue}" (appears ${keyValues.get(keyValue)! + 1} times)`,
              errorMessage: `Merge Key "${mergeKey}" 在表 "${tableId}" 中存在重复值 "${keyValue}"`,
              fixSuggestion: `请检查 "${mergeKey}" 字段值是否唯一，或调整 mergeKeys 配置以使用唯一标识字段`,
              detectedAt: new Date().toISOString(),
            });
          }
          keyValues.set(keyValue, (keyValues.get(keyValue) || 0) + 1);
        }
      }
    }

    return violations;
  }

  /**
   * Create violation for table not found
   */
  private createTableNotFoundViolation(
    rule: CrossTableRule,
    table1?: DataTable,
    table2?: DataTable
  ): RuleViolation {
    const missing: string[] = [];
    if (!table1) missing.push(rule.table1Id);
    if (!table2) missing.push(rule.table2Id);

    return {
      ruleId: rule.id,
      ruleName: rule.name,
      ruleType: 'cross-table',
      severity: 'critical' as Severity,
      fileName: 'unknown',
      field: 'table_configuration',
      expected: `tables: ${rule.table1Id}, ${rule.table2Id}`,
      actual: `missing: ${missing.join(', ')}`,
      errorMessage: `跨表规则引用的数据表未找到: ${missing.join(', ')}`,
      fixSuggestion: `请检查规则配置中的 table1Id 和 table2Id 是否与实际数据表 ID 匹配，或确认数据文件是否已正确加载`,
      detectedAt: new Date().toISOString(),
    };
  }

  /**
   * Generate fix suggestion based on authoritative source
   */
  private generateFixSuggestion(
    rule: CrossTableRule,
    primaryValue: string,
    secondaryValue: string
  ): string {
    const isAuthoritative = this.authoritativeSource === rule.table1Id;

    if (isAuthoritative) {
      return `根据规则配置，"${rule.table1Id}" 为权威数据源，建议将 "${rule.table2Field}" 值统一为 "${primaryValue}"`;
    }

    return `建议核实数据来源：主表 "${rule.table1Id}" 值为 "${primaryValue}"，从表 "${rule.table2Id}" 值为 "${secondaryValue}"，请确认正确值并修正`;
  }

  /**
   * Determine severity based on rule and violation magnitude
   */
  private determineSeverity(rule: CrossTableRule, value1: string, value2: string): Severity {
    const num1 = this.parseNumericValue(value1);
    const num2 = this.parseNumericValue(value2);

    if (num1 !== null && num2 !== null && num1 !== 0) {
      const ratio = Math.abs(num2 / num1);
      if (ratio >= 2 || ratio <= 0.5) {
        return 'critical'; // 2x or more difference
      }
      if (ratio >= 1.5 || ratio <= 0.67) {
        return 'high';
      }
    }

    return rule.tags?.includes('critical') ? 'high' : 'medium';
  }

  /**
   * Build a case-insensitive header index map
   */
  private buildHeaderIndexMap(headers: string[]): Map<string, number> {
    const map = new Map<string, number>();
    for (let i = 0; i < headers.length; i++) {
      const normalized = headers[i].toLowerCase().trim();
      map.set(normalized, i);
    }
    return map;
  }

  /**
   * Find column index with fuzzy matching
   */
  private findColumnIndex(
    fieldName: string,
    headers: string[],
    headerIndexMap: Map<string, number>
  ): number {
    // Direct match first
    const directIndex = headers.findIndex(h => h === fieldName);
    if (directIndex !== -1) return directIndex;

    // Case-insensitive match
    const normalized = fieldName.toLowerCase().trim();
    if (headerIndexMap.has(normalized)) {
      return headerIndexMap.get(normalized)!;
    }

    // Fuzzy match (contains)
    for (let i = 0; i < headers.length; i++) {
      const headerLower = headers[i].toLowerCase().trim();
      if (headerLower.includes(normalized) || normalized.includes(headerLower)) {
        return i;
      }
    }

    return -1;
  }

  /**
   * Check if a value is considered empty
   */
  private isEmptyValue(value: string): boolean {
    if (!value || value.trim() === '') return true;
    const nullRepresentations = ['', 'null', 'NULL', 'Null', 'N/A', 'n/a', 'na', 'undefined', '-', '--', '.', '..'];
    return nullRepresentations.includes(value.trim());
  }

  /**
   * Parse a numeric value from a string
   */
  private parseNumericValue(value: string): number | null {
    if (!value) return null;

    // Remove percentage sign and commas
    let cleaned = value.replace(/[%，,]/g, '').trim();

    // Handle Chinese number format (e.g., １２３)
    cleaned = cleaned.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));

    // Handle percentage
    if (cleaned.endsWith('%')) {
      cleaned = cleaned.slice(0, -1);
    }

    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }

  /**
   * Count decimal places in a numeric string
   */
  private countDecimalPlaces(value: string): number {
    const cleaned = value.replace(/[%，,]/g, '').trim();
    const dotIndex = cleaned.indexOf('.');
    if (dotIndex === -1) return 0;
    return cleaned.length - dotIndex - 1;
  }
}

export default CrossTableEngine;