import {
  DataTable,
  CompletenessRule,
  RuleViolation,
  Severity,
} from '../types';

/**
 * CompletenessEngine - Detects completeness violations in regulatory data
 *
 * Checks for:
 * - Required field null/empty values
 * - Time series gaps (missing months/quarters)
 * - Value range violations (e.g., mortality rate > 100%)
 * - Cross-file consistency (same indicator must have same value)
 */
export class CompletenessEngine {
  /**
   * Detect completeness violations in a data table
   */
  detect(data: DataTable, rules: CompletenessRule[]): RuleViolation[] {
    const violations: RuleViolation[] = [];

    for (const rule of rules) {
      if (!rule.enabled || rule.type !== 'completeness') {
        continue;
      }

      // Required field detection
      const requiredViolations = this.detectRequiredFields(data, rule);
      violations.push(...requiredViolations);

      // Value range detection
      const rangeViolations = this.detectValueRanges(data, rule);
      violations.push(...rangeViolations);

      // Time series gap detection
      if (rule.timeSeriesKey && rule.periodFormat) {
        const gapViolations = this.detectTimeSeriesGaps(data, rule);
        violations.push(...gapViolations);
      }
    }

    return violations;
  }

  /**
   * Detect required field violations (null or empty)
   */
  private detectRequiredFields(data: DataTable, rule: CompletenessRule): RuleViolation[] {
    const violations: RuleViolation[] = [];

    // Build header index map (case-insensitive matching)
    const headerIndexMap = this.buildHeaderIndexMap(data.headers);

    for (const fieldName of rule.requiredFields) {
      const columnIndex = this.findColumnIndex(fieldName, data.headers, headerIndexMap);

      if (columnIndex === -1) {
        // Field not found in data - this could be a configuration issue
        violations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          ruleType: 'completeness',
          severity: 'medium' as Severity,
          fileName: data.metadata.fileName,
          sheetName: data.metadata.sheetName,
          field: fieldName,
          expected: 'field present in data',
          actual: 'field not found',
          errorMessage: `Required field "${fieldName}" not found in data file`,
          fixSuggestion: `请检查数据文件是否包含字段 "${fieldName}"，或调整规则配置中的字段名称`,
          detectedAt: new Date().toISOString(),
        });
        continue;
      }

      // Check each row for null/empty values
      for (let rowIndex = 0; rowIndex < data.rows.length; rowIndex++) {
        const row = data.rows[rowIndex];
        const cellValue = row[columnIndex] || '';

        if (this.isEmptyValue(cellValue)) {
          const rowNum = rowIndex + 2; // +2 for 1-based indexing and header row
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            ruleType: 'completeness',
            severity: this.determineSeverity(rule, 'required_field'),
            fileName: data.metadata.fileName,
            sheetName: data.metadata.sheetName,
            row: rowNum,
            field: fieldName,
            expected: 'non-empty value',
            actual: 'empty/null',
            errorMessage: `必填字段 "${fieldName}" 在第 ${rowNum} 行为空`,
            fixSuggestion: `请补充第 ${rowNum} 行 "${fieldName}" 字段的值`,
            detectedAt: new Date().toISOString(),
          });
        }
      }
    }

    return violations;
  }

  /**
   * Detect value range violations
   */
  private detectValueRanges(data: DataTable, rule: CompletenessRule): RuleViolation[] {
    const violations: RuleViolation[] = [];

    if (!rule.valueRanges) {
      return violations;
    }

    const headerIndexMap = this.buildHeaderIndexMap(data.headers);

    for (const [fieldName, range] of Object.entries(rule.valueRanges)) {
      const columnIndex = this.findColumnIndex(fieldName, data.headers, headerIndexMap);

      if (columnIndex === -1) {
        continue; // Field not present, skip
      }

      for (let rowIndex = 0; rowIndex < data.rows.length; rowIndex++) {
        const row = data.rows[rowIndex];
        const cellValue = row[columnIndex] || '';

        if (this.isEmptyValue(cellValue)) {
          continue; // Skip empty values (handled by required field check)
        }

        const numericValue = this.parseNumericValue(cellValue);
        if (numericValue === null) {
          continue; // Not a numeric value
        }

        const rowNum = rowIndex + 2;
        let isViolated = false;
        let expected = '';
        let actual = cellValue;

        if (range.min !== undefined && numericValue < range.min) {
          isViolated = true;
          expected = `>= ${range.min}`;
        } else if (range.max !== undefined && numericValue > range.max) {
          isViolated = true;
          expected = `<= ${range.max}`;
        }

        if (isViolated) {
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            ruleType: 'completeness',
            severity: this.determineSeverity(rule, 'value_range'),
            fileName: data.metadata.fileName,
            sheetName: data.metadata.sheetName,
            row: rowNum,
            field: fieldName,
            expected,
            actual,
            errorMessage: `字段 "${fieldName}" 第 ${rowNum} 行值 ${actual} 超出合理范围 [${range.min ?? '-∞'}, ${range.max ?? '+∞'}]`,
            fixSuggestion: this.generateRangeFixSuggestion(fieldName, numericValue, range),
            detectedAt: new Date().toISOString(),
          });
        }
      }
    }

    return violations;
  }

  /**
   * Detect time series gaps (missing periods in monthly/quarterly data)
   */
  private detectTimeSeriesGaps(data: DataTable, rule: CompletenessRule): RuleViolation[] {
    const violations: RuleViolation[] = [];

    if (!rule.timeSeriesKey || !rule.periodFormat) {
      return violations;
    }

    const headerIndexMap = this.buildHeaderIndexMap(data.headers);
    const columnIndex = this.findColumnIndex(rule.timeSeriesKey, data.headers, headerIndexMap);

    if (columnIndex === -1) {
      violations.push({
        ruleId: rule.id,
        ruleName: rule.name,
        ruleType: 'completeness',
        severity: 'medium' as Severity,
        fileName: data.metadata.fileName,
        sheetName: data.metadata.sheetName,
        field: rule.timeSeriesKey,
        expected: 'time series field present',
        actual: 'field not found',
        errorMessage: `时间序列字段 "${rule.timeSeriesKey}" 未在数据中找到`,
        fixSuggestion: `请检查规则配置中的 timeSeriesKey 是否与数据文件列名匹配`,
        detectedAt: new Date().toISOString(),
      });
      return violations;
    }

    // Extract all periods from the data
    const periods = new Set<string>();
    for (const row of data.rows) {
      const periodValue = (row[columnIndex] || '').trim();
      if (periodValue) {
        periods.add(periodValue);
      }
    }

    if (periods.size === 0) {
      return violations;
    }

    // Parse periods and detect gaps
    const parsedPeriods = this.parsePeriods(Array.from(periods), rule.periodFormat);

    if (parsedPeriods.length > 1) {
      const sortedPeriods = parsedPeriods.sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        return a.period - b.period;
      });

      const expectedCount = rule.expectedPeriodCount;
      if (expectedCount && sortedPeriods.length < expectedCount) {
        // There might be missing periods
        const missingGaps = this.findMissingPeriods(sortedPeriods, rule.periodFormat);
        for (const missing of missingGaps) {
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            ruleType: 'completeness',
            severity: this.determineSeverity(rule, 'time_series_gap'),
            fileName: data.metadata.fileName,
            sheetName: data.metadata.sheetName,
            field: rule.timeSeriesKey,
            expected: `period ${missing.formatted} present`,
            actual: 'period missing',
            errorMessage: `时间序列缺少周期: ${missing.formatted}`,
            fixSuggestion: `请补充 ${missing.formatted} 的数据后重新上报`,
            detectedAt: new Date().toISOString(),
          });
        }
      }

      // Check for gaps between consecutive periods
      const gaps = this.findConsecutiveGaps(sortedPeriods, rule.periodFormat);
      for (const gap of gaps) {
        const missingPeriodsStr = gap.missingPeriods.map(p => p.formatted).join(', ');
        violations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          ruleType: 'completeness',
          severity: this.determineSeverity(rule, 'time_series_gap'),
          fileName: data.metadata.fileName,
          sheetName: data.metadata.sheetName,
          field: rule.timeSeriesKey,
          expected: `continuous periods`,
          actual: `gap between ${gap.before.formatted} and ${gap.after.formatted}`,
          errorMessage: `时间序列不连续: ${gap.before.formatted} 到 ${gap.after.formatted} 之间缺少 ${gap.missingCount} 个周期 (${missingPeriodsStr})`,
          fixSuggestion: `请补充 ${missingPeriodsStr} 的数据后重新上报`,
          detectedAt: new Date().toISOString(),
        });
      }
    }

    return violations;
  }

  /**
   * Detect cross-file consistency violations
   * This method is called with data from multiple files
   */
  detectCrossFileConsistency(
    dataMap: Map<string, DataTable>,
    rules: CompletenessRule[]
  ): RuleViolation[] {
    const violations: RuleViolation[] = [];

    // Find rules with crossFileFields
    const crossFileRules = rules.filter(r => r.enabled && r.type === 'completeness' && r.crossFileFields);

    for (const rule of crossFileRules) {
      if (!rule.crossFileFields || rule.crossFileFields.length === 0) {
        continue;
      }

      // Collect values for each cross-file field across all files
      const fieldValuesMap = new Map<string, Map<string, { value: string; fileName: string; row: number }>>();

      for (const [fileKey, dataTable] of dataMap.entries()) {
        const headerIndexMap = this.buildHeaderIndexMap(dataTable.headers);

        for (const fieldName of rule.crossFileFields) {
          const columnIndex = this.findColumnIndex(fieldName, dataTable.headers, headerIndexMap);
          if (columnIndex === -1) continue;

          for (let rowIndex = 0; rowIndex < dataTable.rows.length; rowIndex++) {
            const row = dataTable.rows[rowIndex];
            const cellValue = row[columnIndex] || '';

            if (this.isEmptyValue(cellValue)) continue;

            if (!fieldValuesMap.has(fieldName)) {
              fieldValuesMap.set(fieldName, new Map());
            }

            const rowNum = rowIndex + 2;
            fieldValuesMap.get(fieldName)!.set(`${fileKey}:${rowNum}`, {
              value: cellValue,
              fileName: dataTable.metadata.fileName,
              row: rowNum,
            });
          }
        }
      }

      // Check for inconsistencies within each field
      for (const [fieldName, valuesMap] of fieldValuesMap.entries()) {
        if (valuesMap.size <= 1) continue;

        const uniqueValues = new Set<string>();
        const valueSources: { value: string; fileName: string; row: number }[] = [];

        for (const entry of valuesMap.values()) {
          uniqueValues.add(entry.value);
          valueSources.push(entry);
        }

        if (uniqueValues.size > 1) {
          // Inconsistency found - all values should be the same for cross-file fields
          const primarySource = valueSources[0];
          for (let i = 1; i < valueSources.length; i++) {
            const source = valueSources[i];
            violations.push({
              ruleId: rule.id,
              ruleName: rule.name,
              ruleType: 'completeness',
              severity: this.determineSeverity(rule, 'cross_file'),
              fileName: source.fileName,
              sheetName: undefined,
              row: source.row,
              field: fieldName,
              expected: primarySource.value,
              actual: source.value,
              errorMessage: `跨文件字段 "${fieldName}" 在不同文件中值不一致`,
              fixSuggestion: `字段 "${fieldName}" 在 ${primarySource.fileName} 中为 "${primarySource.value}"，但在 ${source.fileName} 中为 "${source.value}"，请核实并统一`,
              detectedAt: new Date().toISOString(),
            });
          }
        }
      }
    }

    return violations;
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
    let cleaned = value.replace(/[%,，]/g, '').trim();

    // Handle Chinese number format (e.g., １234.56)
    cleaned = cleaned.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));

    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }

  /**
   * Parse periods into structured objects
   */
  private parsePeriods(periods: string[], format: string): { year: number; period: number; formatted: string }[] {
    const parsed: { year: number; period: number; formatted: string }[] = [];

    for (const period of periods) {
      try {
        if (format === 'YYYY-MM' || format === 'monthly') {
          // Format: 2024-01 or 2024/01
          const match = period.match(/^(\d{4})[-\/](\d{1,2})$/);
          if (match) {
            parsed.push({
              year: parseInt(match[1], 10),
              period: parseInt(match[2], 10),
              formatted: `${match[1]}-${match[2].padStart(2, '0')}`,
            });
          }
        } else if (format === 'YYYY-Q' || format === 'quarterly') {
          // Format: 2024-Q1 or 2024-1
          const match = period.match(/^(\d{4})[-\s]?[Qq]?(\d)$/);
          if (match) {
            parsed.push({
              year: parseInt(match[1], 10),
              period: parseInt(match[2], 10),
              formatted: `${match[1]}-Q${match[2]}`,
            });
          }
        } else if (format === 'YYYY' || format === 'yearly') {
          // Format: 2024
          if (/^\d{4}$/.test(period)) {
            parsed.push({
              year: parseInt(period, 10),
              period: 1,
              formatted: period,
            });
          }
        }
      } catch {
        // Skip invalid periods
      }
    }

    return parsed;
  }

  /**
   * Find missing periods in a sorted period list
   */
  private findMissingPeriods(
    sortedPeriods: { year: number; period: number; formatted: string }[],
    format: string
  ): { formatted: string }[] {
    const missing: { formatted: string }[] = [];

    for (let i = 0; i < sortedPeriods.length - 1; i++) {
      const current = sortedPeriods[i];
      const next = sortedPeriods[i + 1];

      if (format === 'YYYY-MM' || format === 'monthly') {
        // Check months
        const currentMonth = current.year * 12 + current.period;
        const nextMonth = next.year * 12 + next.period;
        const diff = nextMonth - currentMonth;

        if (diff > 1) {
          for (let m = currentMonth + 1; m < nextMonth; m++) {
            const year = Math.floor((m - 1) / 12);
            const month = (m - 1) % 12 + 1;
            missing.push({
              formatted: `${year}-${String(month).padStart(2, '0')}`,
            });
          }
        }
      } else if (format === 'YYYY-Q' || format === 'quarterly') {
        // Check quarters
        const currentQuarter = current.year * 4 + current.period;
        const nextQuarter = next.year * 4 + next.period;

        if (nextQuarter - currentQuarter > 1) {
          for (let q = currentQuarter + 1; q < nextQuarter; q++) {
            const year = Math.floor((q - 1) / 4);
            const quarter = (q - 1) % 4 + 1;
            missing.push({
              formatted: `${year}-Q${quarter}`,
            });
          }
        }
      }
    }

    return missing;
  }

  /**
   * Find gaps between consecutive periods
   */
  private findConsecutiveGaps(
    sortedPeriods: { year: number; period: number; formatted: string }[],
    format: string
  ): { before: { formatted: string }; after: { formatted: string }; missingCount: number; missingPeriods: { formatted: string }[] }[] {
    const gaps: { before: { formatted: string }; after: { formatted: string }; missingCount: number; missingPeriods: { formatted: string }[] }[] = [];

    for (let i = 0; i < sortedPeriods.length - 1; i++) {
      const current = sortedPeriods[i];
      const next = sortedPeriods[i + 1];

      let diff = 0;
      let missingPeriods: { formatted: string }[] = [];

      if (format === 'YYYY-MM' || format === 'monthly') {
        const currentMonth = current.year * 12 + current.period;
        const nextMonth = next.year * 12 + next.period;
        diff = nextMonth - currentMonth;

        if (diff > 1) {
          for (let m = currentMonth + 1; m < nextMonth; m++) {
            const year = Math.floor((m - 1) / 12);
            const month = (m - 1) % 12 + 1;
            missingPeriods.push({ formatted: `${year}-${String(month).padStart(2, '0')}` });
          }
        }
      } else if (format === 'YYYY-Q' || format === 'quarterly') {
        const currentQuarter = current.year * 4 + current.period;
        const nextQuarter = next.year * 4 + next.period;
        diff = nextQuarter - currentQuarter;

        if (diff > 1) {
          for (let q = currentQuarter + 1; q < nextQuarter; q++) {
            const year = Math.floor((q - 1) / 4);
            const quarter = (q - 1) % 4 + 1;
            missingPeriods.push({ formatted: `${year}-Q${quarter}` });
          }
        }
      }

      if (diff > 1) {
        gaps.push({
          before: { formatted: current.formatted },
          after: { formatted: next.formatted },
          missingCount: diff - 1,
          missingPeriods,
        });
      }
    }

    return gaps;
  }

  /**
   * Determine severity based on rule and violation type
   */
  private determineSeverity(rule: CompletenessRule, violationType: string): Severity {
    // Use rule's defined severity if available, otherwise use defaults
    const severityMap: Record<string, Severity> = {
      required_field: 'high',
      value_range: 'medium',
      time_series_gap: 'high',
      cross_file: 'critical',
    };

    return severityMap[violationType] || 'medium';
  }

  /**
   * Generate a fix suggestion for range violations
   */
  private generateRangeFixSuggestion(
    fieldName: string,
    actualValue: number,
    range: { min?: number; max?: number }
  ): string {
    if (range.max !== undefined && actualValue > range.max) {
      return `字段 "${fieldName}" 的值 ${actualValue} 超过上限 ${range.max}，请核实数据或调整至合理范围`;
    }
    if (range.min !== undefined && actualValue < range.min) {
      return `字段 "${fieldName}" 的值 ${actualValue} 低于下限 ${range.min}，请核实数据或调整至合理范围`;
    }
    return `字段 "${fieldName}" 的值 ${actualValue} 不在合理范围内 [${range.min ?? '-∞'}, ${range.max ?? '+∞'}]`;
  }
}

export default CompletenessEngine;