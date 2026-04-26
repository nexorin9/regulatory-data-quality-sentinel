import { DetectionResult, RuleViolation, SEVERITY_ORDER, Severity } from '../types';

/**
 * CsvReporter - Generates CSV problem list exports
 */
export class CsvReporter {
  /**
   * Generate CSV problem list from detection result
   * Uses UTF-8 BOM to ensure proper encoding in Excel
   */
  generateProblemList(result: DetectionResult): string {
    const headers = [
      '序号',
      '严重度',
      '问题类型',
      '规则ID',
      '规则名称',
      '文件名',
      '工作表名',
      '行号',
      '字段名',
      '期望值',
      '实际值',
      '错误信息',
      '整改建议',
    ];

    const rows: string[][] = [];

    // Sort violations by severity (most severe first)
    const sortedViolations = [...result.violations].sort((a, b) => {
      return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    });

    for (let i = 0; i < sortedViolations.length; i++) {
      const v = sortedViolations[i];
      rows.push([
        String(i + 1),
        v.severity,
        v.ruleType,
        v.ruleId,
        v.ruleName,
        v.fileName,
        v.sheetName || '',
        v.row ? String(v.row) : '',
        v.field || '',
        v.expected !== undefined ? String(v.expected) : '',
        v.actual !== undefined ? String(v.actual) : '',
        v.errorMessage || '',
        v.fixSuggestion || '',
      ]);
    }

    // Convert to CSV
    const csvContent = this.arrayToCsv([headers, ...rows]);

    // Add UTF-8 BOM for Excel compatibility
    const BOM = '\uFEFF';
    return BOM + csvContent;
  }

  /**
   * Convert array of arrays to CSV string
   */
  private arrayToCsv(data: string[][]): string {
    return data.map(row =>
      row.map(cell => this.escapeCsvCell(cell)).join(',')
    ).join('\n');
  }

  /**
   * Escape a CSV cell value
   */
  private escapeCsvCell(value: string): string {
    // If value contains comma, newline, or quote, wrap in quotes
    if (value.includes(',') || value.includes('\n') || value.includes('"')) {
      // Escape quotes by doubling them
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }
}

export default CsvReporter;
