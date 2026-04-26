import {
  DataTable,
  LogicRule,
  RuleViolation,
  Severity,
} from '../types';

/**
 * LogicEngine - Detects horizontal logical contradictions in regulatory data
 *
 * Checks for:
 * - Comparison operator violations (>, <, >=, <=, ==, !=)
 * - Ratio logic violations (calculated indicators like mortality rate)
 * - Summary-detail contradictions (totals != sum of parts)
 * - Related indicator deviations (correlated indicators moving in opposite directions)
 */
export class LogicEngine {
  /**
   * Detect logic violations in a data table
   */
  detect(data: DataTable, rules: LogicRule[]): RuleViolation[] {
    const violations: RuleViolation[] = [];

    for (const rule of rules) {
      if (!rule.enabled || rule.type !== 'logic') {
        continue;
      }

      // Direct comparison detection (field vs constant or field vs field)
      const comparisonViolations = this.detectComparison(data, rule);
      violations.push(...comparisonViolations);

      // Ratio logic detection (calculated expressions)
      if (rule.expression) {
        const ratioViolations = this.detectRatioLogic(data, rule);
        violations.push(...ratioViolations);
      }
    }

    // Detect summary-detail contradictions
    const summaryViolations = this.detectSummaryDetailContradictions(data, rules);
    violations.push(...summaryViolations);

    // Detect related indicator deviations
    const deviationViolations = this.detectRelatedIndicatorDeviations(data, rules);
    violations.push(...deviationViolations);

    return violations;
  }

  /**
   * Detect comparison operator violations
   * Supports: field vs constant, field vs field
   */
  private detectComparison(data: DataTable, rule: LogicRule): RuleViolation[] {
    const violations: RuleViolation[] = [];
    const headerIndexMap = this.buildHeaderIndexMap(data.headers);

    // Find the left operand column
    const leftColIndex = this.findColumnIndex(rule.leftOperand, data.headers, headerIndexMap);
    if (leftColIndex === -1) {
      return violations; // Field not present, skip
    }

    // Determine if rightOperand is a field name or constant
    const rightColIndex = this.findColumnIndex(
      String(rule.rightOperand),
      data.headers,
      headerIndexMap
    );

    for (let rowIndex = 0; rowIndex < data.rows.length; rowIndex++) {
      const row = data.rows[rowIndex];
      const leftValue = row[leftColIndex] || '';

      if (this.isEmptyValue(leftValue)) {
        continue; // Skip empty values
      }

      const leftNumeric = this.parseNumericValue(leftValue);
      if (leftNumeric === null) {
        continue; // Not a numeric value for comparison
      }

      const rowNum = rowIndex + 2; // +2 for 1-based indexing and header row
      let rightNumeric: number | null = null;

      if (rightColIndex !== -1) {
        // Field vs field comparison
        const rightValue = row[rightColIndex] || '';
        rightNumeric = this.parseNumericValue(rightValue);
      } else {
        // Field vs constant comparison
        rightNumeric = typeof rule.rightOperand === 'number'
          ? rule.rightOperand
          : this.parseNumericValue(String(rule.rightOperand));
      }

      if (rightNumeric === null) {
        continue;
      }

      const isViolated = this.evaluateComparison(leftNumeric, rule.operator, rightNumeric);

      if (isViolated) {
        const severity = this.determineSeverity(rule, leftNumeric, rightNumeric);
        violations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          ruleType: 'logic',
          severity,
          fileName: data.metadata.fileName,
          sheetName: data.metadata.sheetName,
          row: rowNum,
          field: rule.leftOperand,
          expected: this.getExpectedDescription(rule.operator, rule.rightOperand),
          actual: leftValue,
          errorMessage: rule.errorMessage || this.generateErrorMessage(rule, leftValue, String(rule.rightOperand)),
          fixSuggestion: this.generateFixSuggestion(rule, leftNumeric, rightNumeric),
          detectedAt: new Date().toISOString(),
        });
      }
    }

    return violations;
  }

  /**
   * Detect ratio logic violations using expressions
   * Example: mortality_rate = deaths / discharges
   */
  private detectRatioLogic(data: DataTable, rule: LogicRule): RuleViolation[] {
    const violations: RuleViolation[] = [];
    const headerIndexMap = this.buildHeaderIndexMap(data.headers);

    if (!rule.expression) {
      return violations;
    }

    // Parse expression like "死亡率 = 死亡人数 / 出院人数 * 100"
    const expressionMatch = rule.expression.match(/^(.+?)\s*=\s*(.+)$/);
    if (!expressionMatch) {
      return violations;
    }

    const [, resultFieldName, formula] = expressionMatch;
    const resultColIndex = this.findColumnIndex(resultFieldName.trim(), data.headers, headerIndexMap);

    // Parse formula components
    const formulaComponents = this.parseFormula(formula.trim(), data.headers, headerIndexMap);

    for (let rowIndex = 0; rowIndex < data.rows.length; rowIndex++) {
      const row = data.rows[rowIndex];
      const rowNum = rowIndex + 2;

      // Calculate ratio from formula
      const calculatedValue = this.calculateFormula(formulaComponents, row);

      if (calculatedValue === null) {
        continue;
      }

      // Compare with threshold
      const threshold = typeof rule.rightOperand === 'number' ? rule.rightOperand : null;
      if (threshold === null) {
        continue;
      }

      const isViolated = this.evaluateComparison(calculatedValue, rule.operator, threshold);

      if (isViolated) {
        const severity = this.determineSeverity(rule, calculatedValue, threshold);
        violations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          ruleType: 'logic',
          severity,
          fileName: data.metadata.fileName,
          sheetName: data.metadata.sheetName,
          row: rowNum,
          field: resultFieldName.trim(),
          expected: `${rule.operator} ${threshold}`,
          actual: calculatedValue.toFixed(2),
          errorMessage: rule.errorMessage || `计算指标 "${resultFieldName.trim()}" 违反逻辑规则`,
          fixSuggestion: this.generateRatioFixSuggestion(rule, calculatedValue, threshold),
          detectedAt: new Date().toISOString(),
        });
      }
    }

    return violations;
  }

  /**
   * Detect summary-detail contradictions
   * Example: 科室合计(!=) 各病区之和
   */
  private detectSummaryDetailContradictions(data: DataTable, rules: LogicRule[]): RuleViolation[] {
    const violations: RuleViolation[] = [];
    const headerIndexMap = this.buildHeaderIndexMap(data.headers);

    // Find rules that describe summary-detail relationships
    const summaryRules = rules.filter(r =>
      r.enabled &&
      r.type === 'logic' &&
      r.operator === '==' &&
      typeof r.rightOperand === 'string' &&
      ((r.rightOperand as string).includes('合计') ||
        (r.rightOperand as string).toLowerCase().includes('sum'))
    );

    for (const rule of summaryRules) {
      const summaryColIndex = this.findColumnIndex(rule.leftOperand, data.headers, headerIndexMap);
      const detailColIndex = this.findColumnIndex(String(rule.rightOperand), data.headers, headerIndexMap);

      if (summaryColIndex === -1 || detailColIndex === -1) {
        continue;
      }

      // For each row, check if summary equals detail sum
      for (let rowIndex = 0; rowIndex < data.rows.length; rowIndex++) {
        const row = data.rows[rowIndex];
        const summaryValue = this.parseNumericValue(row[summaryColIndex] || '');
        const detailValue = this.parseNumericValue(row[detailColIndex] || '');

        if (summaryValue === null || detailValue === null) {
          continue;
        }

        const rowNum = rowIndex + 2;

        // Allow small tolerance for floating point
        if (Math.abs(summaryValue - detailValue) > 0.01) {
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            ruleType: 'logic',
            severity: this.determineSeverity(rule, summaryValue, detailValue),
            fileName: data.metadata.fileName,
            sheetName: data.metadata.sheetName,
            row: rowNum,
            field: rule.leftOperand,
            expected: detailValue.toFixed(2),
            actual: summaryValue.toFixed(2),
            errorMessage: `"${rule.leftOperand}" (${summaryValue}) 与 "${rule.rightOperand}" (${detailValue}) 不相等`,
            fixSuggestion: `请核实数据："${rule.leftOperand}" 与 "${rule.rightOperand}" 应该相等，当前存在 ${Math.abs(summaryValue - detailValue).toFixed(2)} 的差异`,
            detectedAt: new Date().toISOString(),
          });
        }
      }
    }

    return violations;
  }

  /**
   * Detect related indicator deviations
   * Example: 当门诊量上升时，挂号收入也应该上升
   */
  private detectRelatedIndicatorDeviations(data: DataTable, rules: LogicRule[]): RuleViolation[] {
    const violations: RuleViolation[] = [];
    const headerIndexMap = this.buildHeaderIndexMap(data.headers);

    // Find correlation rules
    const correlationRules = rules.filter(r =>
      r.enabled &&
      r.type === 'logic' &&
      (r.name.includes('一致性') || r.name.includes('相关性') || r.description?.includes('应该'))
    );

    for (const rule of correlationRules) {
      const indicator1ColIndex = this.findColumnIndex(rule.leftOperand, data.headers, headerIndexMap);
      const indicator2ColIndex = this.findColumnIndex(String(rule.rightOperand), data.headers, headerIndexMap);

      if (indicator1ColIndex === -1 || indicator2ColIndex === -1) {
        continue;
      }

      if (data.rows.length < 2) {
        continue; // Need at least 2 periods for correlation check
      }

      // Extract values across periods
      const values1: number[] = [];
      const values2: number[] = [];

      for (const row of data.rows) {
        const v1 = this.parseNumericValue(row[indicator1ColIndex] || '');
        const v2 = this.parseNumericValue(row[indicator2ColIndex] || '');
        if (v1 !== null) values1.push(v1);
        if (v2 !== null) values2.push(v2);
      }

      if (values1.length < 2 || values2.length < 2) {
        continue;
      }

      // Check if indicators are moving in expected direction
      const trend1 = this.calculateTrend(values1);
      const trend2 = this.calculateTrend(values2);

      // If one is increasing and other is decreasing, it's a deviation
      if ((trend1 > 0 && trend2 < 0) || (trend1 < 0 && trend2 > 0)) {
        // Find specific rows with largest deviation
        for (let i = 0; i < Math.min(values1.length, values2.length); i++) {
          const ratio = values1[i] > 0 ? values2[i] / values1[i] : 0;
          const expectedRatio = values1[0] > 0 ? values2[0] / values1[0] : 1;

          if (Math.abs(ratio - expectedRatio) > 0.2) { // 20% deviation threshold
            violations.push({
              ruleId: rule.id,
              ruleName: rule.name,
              ruleType: 'logic',
              severity: 'medium',
              fileName: data.metadata.fileName,
              sheetName: data.metadata.sheetName,
              row: i + 2,
              field: `${rule.leftOperand} vs ${rule.rightOperand}`,
              expected: `相关指标 "${rule.rightOperand}" 应与 "${rule.leftOperand}" 同向变化`,
              actual: `"${rule.leftOperand}" 趋势: ${trend1 > 0 ? '上升' : '下降'}, "${rule.rightOperand}" 趋势: ${trend2 > 0 ? '上升' : '下降'}`,
              errorMessage: `"${rule.leftOperand}" 与 "${rule.rightOperand}" 变化趋势不一致`,
              fixSuggestion: `请核实数据逻辑：相关指标 "${rule.leftOperand}" 和 "${rule.rightOperand}" 应该同向变化`,
              detectedAt: new Date().toISOString(),
            });
            break; // Only report once per rule
          }
        }
      }
    }

    return violations;
  }

  /**
   * Evaluate a comparison expression
   * Returns true if the comparison is VIOLATED (i.e., condition is FALSE)
   */
  private evaluateComparison(left: number, operator: string, right: number): boolean {
    switch (operator) {
      case '>': return left <= right;  // Violated if left is NOT greater than right
      case '<': return left >= right;  // Violated if left is NOT less than right
      case '>=': return left < right;  // Violated if left is less than right (below minimum)
      case '<=': return left > right;  // Violated if left is greater than right (above maximum)
      case '==': return Math.abs(left - right) >= 0.001;  // Violated if NOT equal
      case '!=': return Math.abs(left - right) < 0.001;  // Violated if values ARE equal (too similar)
      default: return false;
    }
  }

  /**
   * Get expected description for error message
   */
  private getExpectedDescription(operator: string, rightOperand: string | number): string {
    const opMap: Record<string, string> = {
      '>': '大于',
      '<': '小于',
      '>=': '大于等于',
      '<=': '小于等于',
      '==': '等于',
      '!=': '不等于',
    };
    return `${opMap[operator] || operator} ${rightOperand}`;
  }

  /**
   * Generate error message for violation
   */
  private generateErrorMessage(rule: LogicRule, actualValue: string, threshold: string): string {
    const fieldName = rule.leftOperand;
    return `字段 "${fieldName}" 的值 ${actualValue} 不满足条件: ${this.getExpectedDescription(rule.operator, threshold)}`;
  }

  /**
   * Generate fix suggestion for comparison violation
   */
  private generateFixSuggestion(rule: LogicRule, actual: number, threshold: number): string {
    const suggestions: Record<string, (actual: number, threshold: number) => string> = {
      '>': (a, t) => `值 ${a} 超过了上限 ${t}，请核实数据或调整至合理范围`,
      '<': (a, t) => `值 ${a} 低于下限 ${t}，请核实数据或调整至合理范围`,
      '>=': (a, t) => `值 ${a} 不满足大于等于 ${t} 的条件，请核实`,
      '<=': (a, t) => `值 ${a} 超过了上限 ${t}，请核实数据或调整至合理范围`,
      '==': (a, t) => `值 ${a} 不等于期望值 ${t}，请核实并修正`,
      '!=': (a, t) => `值 ${a} 不应该等于 ${t}，请核实`,
    };

    const generator = suggestions[rule.operator] || ((a, t) => `值 ${a} 不满足条件，请核实`);
    return generator(actual, threshold);
  }

  /**
   * Generate fix suggestion for ratio logic violation
   */
  private generateRatioFixSuggestion(rule: LogicRule, actual: number, threshold: number): string {
    const percentage = ((actual - threshold) / threshold * 100).toFixed(1);
    const direction = actual > threshold ? '超过' : '低于';

    return `计算指标 "${rule.leftOperand}" ${direction}阈值 ${threshold}，当前值 ${actual.toFixed(2)} (偏差 ${percentage}%)，` +
      `请核实分子分母数据是否准确，或检查是否有异常业务情况`;
  }

  /**
   * Determine severity based on rule thresholds and violation magnitude
   */
  private determineSeverity(rule: LogicRule, actual: number, threshold: number): Severity {
    if (!rule.thresholds) {
      // Default severity based on how much the value exceeds threshold
      const ratio = Math.abs(actual) / Math.abs(threshold);
      if (ratio >= 2) return 'critical';
      if (ratio >= 1.5) return 'high';
      return 'medium';
    }

    const absActual = Math.abs(actual);

    if (rule.thresholds.critical !== undefined && absActual > rule.thresholds.critical) {
      return 'critical';
    }
    if (rule.thresholds.warning !== undefined && absActual > rule.thresholds.warning) {
      return 'high';
    }
    return 'medium';
  }

  /**
   * Parse formula components (e.g., "死亡人数 / 出院人数 * 100")
   */
  private parseFormula(
    formula: string,
    headers: string[],
    headerIndexMap: Map<string, number>
  ): { type: 'field' | 'operator' | 'number'; value: string; colIndex?: number }[] {
    const components: { type: 'field' | 'operator' | 'number'; value: string; colIndex?: number }[] = [];
    const tokens = formula.split(/\s+/);

    const operators = ['+', '-', '*', '/', '(', ')'];

    for (const token of tokens) {
      if (operators.includes(token)) {
        components.push({ type: 'operator', value: token });
      } else if (!isNaN(Number(token))) {
        components.push({ type: 'number', value: token });
      } else {
        // It's a field name
        const colIndex = this.findColumnIndex(token, headers, headerIndexMap);
        components.push({ type: 'field', value: token, colIndex });
      }
    }

    return components;
  }

  /**
   * Calculate formula value for a given row
   */
  private calculateFormula(
    components: { type: 'field' | 'operator' | 'number'; value: string; colIndex?: number }[],
    row: string[]
  ): number | null {
    // Extract values
    const values: (number | null)[] = components.map(c => {
      if (c.type === 'number') {
        return parseFloat(c.value);
      }
      if (c.type === 'field' && c.colIndex !== undefined) {
        return this.parseNumericValue(row[c.colIndex] || '');
      }
      return null;
    });

    // Check if all required values are available
    if (values.some(v => v === null)) {
      return null;
    }

    // Simple expression evaluation (supports: +, -, *, /)
    try {
      const expr = components.map((c, i) => {
        if (c.type === 'operator') return ` ${c.value} `;
        if (c.type === 'number') return c.value;
        return values[i] !== null ? String(values[i]) : '0';
      }).join('');

      // eslint-disable-next-line no-eval
      const result = eval(expr); // Safe here since we control the expression format
      return typeof result === 'number' && !isNaN(result) ? result : null;
    } catch {
      return null;
    }
  }

  /**
   * Calculate trend direction (positive = increasing, negative = decreasing)
   */
  private calculateTrend(values: number[]): number {
    if (values.length < 2) return 0;

    // Simple linear regression slope
    const n = values.length;
    let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;

    for (let i = 0; i < n; i++) {
      sumX += i;
      sumY += values[i];
      sumXY += i * values[i];
      sumX2 += i * i;
    }

    const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
    return isNaN(slope) ? 0 : slope;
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

    // Handle Chinese number format (e.g., １234.56)
    cleaned = cleaned.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));

    // Handle percentage
    if (cleaned.endsWith('%')) {
      cleaned = cleaned.slice(0, -1);
    }

    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }
}

export default LogicEngine;