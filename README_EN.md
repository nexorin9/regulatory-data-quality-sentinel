# Regulatory Data Reporting Completeness Self-Check and Logic Conflict Early Warning System

## Project Overview

Before submitting data to the Health Commission, automatically scan the completeness of reported indicator files (longitudinal missing data, horizontal logic conflicts, unsynchronized related indicators), generate self-check lists and rectification suggestions, transforming passive feedback waiting into proactive self-inspection.

## Core Features

- **Longitudinal Completeness Check**: Time series missing (monthly/quarterly gaps), required field missing, data type anomalies
- **Horizontal Logic Conflict Check**: Ratio exceeding limits between indicators, summary ≠ detail, related indicator deviations
- **Cross-Table Consistency Check**: Related field consistency across files/sheets
- **Multi-Format Support**: CSV, Excel (xlsx/xls), JSON
- **Visual Report**: HTML issue list (sortable/filterable), CSV issue list export, JSON structured output

## Tech Stack

- Node.js / TypeScript
- xlsx (Excel parsing)
- csv-parse (CSV parsing)
- commander (CLI framework)
- chalk (colored output)

## Quick Start

### Install Dependencies

```bash
npm install
```

### Build Project

```bash
npm run build
```

### Run Detection

```bash
# Basic usage
npm run detect -- --data <data file path> --rules <rule file path>

# Specify output format
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json --format html

# Use sample data
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json --format html --output ./report.html
```

### View Help

```bash
npm run detect -- --help
```

## Directory Structure

```
regulatory-data-quality-sentinel/
├── data/                    # Sample data and rule configuration
│   ├── sample-department-monthly.csv
│   ├── sample-quality-report.xlsx
│   ├── sample-regional-data.json
│   └── default-rules.json
├── templates/               # Report templates
│   └── report.html
├── src/
│   ├── types/             # TypeScript type definitions
│   ├── loaders/           # Data loaders (CSV/Excel/JSON)
│   ├── engines/            # Detection engines (completeness/logic/cross-table)
│   ├── reporters/          # Report generators (HTML/CSV/JSON)
│   └── cli/                # Command line tool
├── .gitignore
├── README.md
├── package.json
└── tsconfig.json
```

## Usage Examples

### 1. Prepare Data File and Rule File

Refer to the sample data format in the `data/` directory.

### 2. Run Detection

```bash
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json
```

### 3. View Report

After detection completes, an HTML report will be generated at the specified path, containing:
- Total issue count and severity distribution
- Issue list table (sortable, filterable)
- Rectification suggestions

## Sample Data Description

The `data/` directory provides three sets of sample data, intentionally containing common data quality issues to verify the system's detection capabilities:

### sample-department-monthly.csv (Department Monthly Indicator Data)

**Purpose**: Verify longitudinal completeness check and horizontal logic conflict detection.

**Intentionally Contained Errors**:
| Error Type | Specific Manifestation | Detection Rule |
|-----------|----------------------|----------------|
| Time series missing | Internal Medicine missing 2024-04 | comp-002 Monthly report time series completeness |
| Value exceeds limit | Internal Medicine 2024-09 bed utilization rate 101.2% > 100% | logic-004 Bed utilization rate reasonableness |
| Value exceeds limit | Surgery 2024-12 bed utilization rate 105.3% > 100% | logic-004 Bed utilization rate reasonableness |
| Value exceeds limit | Internal Medicine 2024-09 inpatient mortality rate 1.72% is high (exceeds warning threshold 5%) | logic-001 Inpatient mortality rate logic check |
| Summary inequality | Obstetrics & Gynecology data only has 2024-04 to 2024-12, missing Q1 | comp-002 Time series completeness |

**Expected Output**: At least 5 violations detected, involving completeness missing and logic exceeding limits.

### sample-quality-report.xlsx (Multi-Sheet Quality Report)

**Purpose**: Verify cross-sheet consistency detection capability.

**Intentionally Contained Errors**:
| Error Type | Specific Manifestation | Detection Rule |
|-----------|----------------------|----------------|
| Cross-sheet conflict | Surgery Q2 (2024-06) infection rate 8.6% in "Quality Monthly Report" sheet, summarized as 7.4% in "Department Summary" sheet | cross-table Cross-table consistency |
| Value exceeds limit | Surgery 2024-06 surgical complication rate 10.7% > 30% upper limit | logic-005 Surgical complication rate logic |
| Value exceeds limit | Bed utilization rate exceeds 100% in multiple places (Internal Medicine Sep/Dec, Surgery Dec) | logic-004 Bed utilization rate reasonableness |

**Expected Output**: Cross-sheet data inconsistency detected, at least 3 logic exceedances.

### sample-regional-data.json (Regional Reporting Data)

**Purpose**: Verify JSON format parsing and nested structure flattening capability.

**Intentionally Contained Errors**:
| Error Type | Specific Manifestation | Detection Rule |
|-----------|----------------------|----------------|
| Summary inequality | `totalSurgeries: 28000`, but `departmentIndicators` sum to 23000 | Summary-detail conflict detection |
| Value exceeds limit | Internal Medicine `bedUtilizationRate: 102.3%` > 100% | logic-004 Bed utilization rate reasonableness |
| Value exceeds limit | Internal Medicine `infectionRate: 12.5%` is high | Nosocomial infection rate reasonableness check |
| Field inconsistency | Some fields contain leading/trailing spaces (e.g., `" annual "`) | Data cleaning/normalization issues |

**Expected Output**: Surgery volume summary inconsistency detected, multiple department indicators exceeding limits.

### Run Detection with Sample Data

```bash
# Detect CSV sample data
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json --format html --output ./report-csv.html

# Detect Excel sample data
npm run detect -- --data ./data/sample-quality-report.xlsx --rules ./data/default-rules.json --format html --output ./report-excel.html

# Detect JSON sample data
npm run detect -- --data ./data/sample-regional-data.json --rules ./data/default-rules.json --format html --output ./report-json.html

# Batch detect all sample data
npm run detect -- --data ./data --rules ./data/default-rules.json --format html --output ./report-all.html
```

## Rule Configuration

Rules use JSON format, supporting three types:

1. **completeness (Completeness Rules)**: Required fields, time series continuity
2. **logic (Logic Rules)**: Logical relationships between indicators (e.g., mortality rate = deaths / discharges)
3. **cross-table (Cross-Table Rules)**: Cross-file field consistency

See `data/default-rules.json` for details.

## Applicable Scenarios

- Hospital IT Department: Reported data self-check
- Quality Control Office: Indicator data completeness verification
- Medical Insurance Office: Settlement data and business data consistency check
- Grade Review/Flying Inspection Preparation: Material self-inspection

---

## Support the Author

If you find this project helpful, feel free to buy me a coffee! ☕

![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| Chain | Address |
|-------|---------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
