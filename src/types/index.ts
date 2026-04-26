// ============================================================
// Core Data Structures
// ============================================================

/**
 * Raw data table loaded from CSV/Excel/JSON files
 */
export interface DataTable {
  headers: string[];
  rows: string[][];
  metadata: {
    fileName: string;
    sheetName?: string;
    totalRows: number;
    totalCols: number;
    loadedAt: string;
  };
}

// ============================================================
// Rule Configuration Types
// ============================================================

export type RuleType = 'completeness' | 'logic' | 'cross-table';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

/**
 * Supported data file formats
 */
export type FileFormat = 'csv' | 'xlsx' | 'xls' | 'json';

/**
 * Indicator rule configuration (base type)
 */
export interface IndicatorRule {
  id: string;
  name: string;
  category: string;
  description?: string;
  fileFormat: FileFormat;
  sheetName?: string;
  /** Fields in the data file that this rule applies to (column names or indices) */
  applicableFields?: string[];
  enabled: boolean;
  version?: string;
  tags?: string[];
}

/**
 * Completeness rule: checks for missing required fields or time series gaps
 */
export interface CompletenessRule extends IndicatorRule {
  type: 'completeness';
  /** Fields that must not be null or empty */
  requiredFields: string[];
  /** Fields that are allowed to be null */
  allowNullFields?: string[];
  /** Time period field name (e.g., '月份', 'report_period') */
  timeSeriesKey?: string;
  /** Expected period format: 'YYYY-MM', 'YYYY-Q', 'YYYY', etc. */
  periodFormat?: string;
  /** Expected number of consecutive periods (for gap detection) */
  expectedPeriodCount?: number;
  /** Value constraints: field -> { min?, max? } */
  valueRanges?: Record<string, { min?: number; max?: number }>;
  /** Cross-file consistency: same indicator must have same value across files */
  crossFileFields?: string[];
}

/**
 * Logic rule: checks logical relationships between fields
 */
export interface LogicRule extends IndicatorRule {
  type: 'logic';
  /** JSONata-style expression for evaluation */
  expression?: string;
  /** Comparison operator */
  operator: '>' | '<' | '>=' | '<=' | '==' | '!=';
  /** Left side of comparison (field name or expression) */
  leftOperand: string;
  /** Right side of comparison (field name or expression, or constant) */
  rightOperand: string | number;
  /** Error message when rule is violated */
  errorMessage?: string;
  /** Threshold values for ratio checks */
  thresholds?: {
    warning?: number;
    critical?: number;
  };
}

/**
 * Cross-table rule: checks consistency across multiple files/sheets
 */
export interface CrossTableRule extends IndicatorRule {
  type: 'cross-table';
  /** Primary table identifier (file path or alias) */
  table1Id: string;
  /** Primary table field name */
  table1Field: string;
  /** Secondary table identifier */
  table2Id: string;
  /** Secondary table field name */
  table2Field: string;
  /** Relationship type */
  relationship: 'equals' | 'greater' | 'less' | 'proportional';
  /** Tolerance for numeric comparisons (e.g., 0.01 for 1% difference) */
  tolerance?: number;
  /** Merge key fields for record alignment */
  mergeKeys?: string[];
}

export type Rule = CompletenessRule | LogicRule | CrossTableRule;

// ============================================================
// Detection Result Types
// ============================================================

/**
 * Severity levels with ordering
 */
export const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/**
 * Violation record for a single rule failure
 */
export interface RuleViolation {
  ruleId: string;
  ruleName: string;
  ruleType: RuleType;
  severity: Severity;
  fileName: string;
  sheetName?: string;
  row?: number;
  field?: string;
  expected?: string | number;
  actual?: string | number;
  errorMessage?: string;
  fixSuggestion?: string;
  detectedAt: string;
  /** Whether this violation has been marked as fixed */
  fixed?: boolean;
  /** ISO timestamp when marked as fixed */
  fixedAt?: string;
}

/**
 * Statistics summary for a detection run
 */
export interface DetectionStatistics {
  totalFiles: number;
  totalRows: number;
  totalFields: number;
  violationsByType: Record<RuleType, number>;
  violationsBySeverity: Record<Severity, number>;
  violationsByFile: Record<string, number>;
  processingTimeMs: number;
}

/**
 * Complete detection result
 */
export interface DetectionResult {
  summary: {
    totalViolations: number;
    criticalCount: number;
    highCount: number;
    mediumCount: number;
    lowCount: number;
    passedRules: number;
    failedRules: number;
  };
  violations: RuleViolation[];
  statistics: DetectionStatistics;
  config: {
    rulesVersion?: string;
    dataFileList: string[];
    executedAt: string;
  };
}

// ============================================================
// Rule Validation Types
// ============================================================

export interface ValidationError {
  field: string;
  message: string;
  value?: unknown;
  ruleId?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: string[];
}

// ============================================================
// Detection Configuration
// ============================================================

export interface DetectionConfig {
  dataFiles: string[];
  rulesFile?: string;
  useDefaultRules: boolean;
  severityThreshold: Severity;
  outputFormat: 'html' | 'csv' | 'json';
  outputPath?: string;
  verbose?: boolean;
  loadPreviousResult?: string;
}

// ============================================================
// Data Loader Options
// ============================================================

export interface CsvOptions {
  encoding?: 'utf-8' | 'gbk' | 'gb2312' | 'auto';
  delimiter?: string;
  skipEmptyRows?: boolean;
  trimFields?: boolean;
  columnNames?: string[];
}

export interface ExcelOptions {
  sheetIndex?: number;
  sheetName?: string;
  skipEmptyRows?: boolean;
  dateFormat?: string;
  columnMapping?: Record<string, string>;
}

export interface JsonOptions {
  dataPath?: string;
  flatten?: boolean;
  arrayPaths?: string[];
  columnNames?: string[];
}

// ============================================================
// Fix Tracking Types
// ============================================================

export interface FixTrackingState {
  previousResultPath: string;
  currentResultPath: string;
  markedFixedIds: string[];
  trackedAt: string;
  violations: FixTrackedViolation[];
}

export interface FixTrackedViolation {
  ruleId: string;
  ruleName: string;
  severity: Severity;
  fileName: string;
  sheetName?: string;
  row?: number;
  field?: string;
  expected?: string | number;
  actual?: string | number;
  fixSuggestion?: string;
  status: 'fixed' | 'pending' | 'new';
  fixedAt?: string;
}
