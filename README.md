# 监管数据上报完整性自检与逻辑矛盾预警系统

## 项目简介

在医院向卫健委提交数据前，自动扫描上报指标文件的完整性（纵向缺失、横向逻辑矛盾、关联指标不同步），生成自检清单和整改建议，变被动等反馈为主动自查。

## 核心功能

- **纵向完整性检测**：时间序列缺失（月份/季度缺失）、必填字段缺失、数据类型异常
- **横向逻辑矛盾检测**：指标间比值超限、汇总≠明细、相关指标背离
- **跨表一致性检测**：跨文件/跨Sheet的关联字段一致性检测
- **多格式支持**：CSV、Excel（xlsx/xls）、JSON
- **可视化报告**：HTML问题清单（可排序/筛选）、CSV问题清单导出、JSON结构化输出

## 技术栈

- Node.js / TypeScript
- xlsx（Excel解析）
- csv-parse（CSV解析）
- commander（CLI框架）
- chalk（彩色输出）

## 快速开始

### 安装依赖

```bash
npm install
```

### 构建项目

```bash
npm run build
```

### 运行检测

```bash
# 基本用法
npm run detect -- --data <数据文件路径> --rules <规则文件路径>

# 指定输出格式
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json --format html

# 使用示例数据
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json --format html --output ./report.html
```

### 查看帮助

```bash
npm run detect -- --help
```

## 目录结构

```
regulatory-data-quality-sentinel/
├── data/                    # 示例数据和规则配置
│   ├── sample-department-monthly.csv
│   ├── sample-quality-report.xlsx
│   ├── sample-regional-data.json
│   └── default-rules.json
├── templates/               # 报告模板
│   └── report.html
├── src/
│   ├── types/             # TypeScript 类型定义
│   ├── loaders/           # 数据加载器（CSV/Excel/JSON）
│   ├── engines/            # 检测引擎（完整性/逻辑/跨表）
│   ├── reporters/          # 报告生成器（HTML/CSV/JSON）
│   └── cli/                # 命令行工具
├── .gitignore
├── README.md
├── package.json
└── tsconfig.json
```

## 使用示例

### 1. 准备数据文件和规则文件

参考 `data/` 目录下的示例数据格式。

### 2. 运行检测

```bash
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json
```

### 3. 查看报告

检测完成后，会在指定路径生成HTML报告，包含：
- 问题总数和严重度分布
- 问题清单表格（可排序、筛选）
- 整改建议

## 示例数据说明

`data/` 目录下提供三套示例数据，故意包含常见的数据质量问题，用于验证系统检测能力：

### sample-department-monthly.csv（科室月度指标数据）

**用途**：验证纵向完整性检测和横向逻辑矛盾检测。

**故意包含的错误**：
| 错误类型 | 具体表现 | 检测规则 |
|---------|---------|---------|
| 时间序列缺失 | 内科缺失 2024-04 | comp-002 月度报表时间序列完整性 |
| 数值超限 | 内科 2024-09 病床使用率 101.2% > 100% | logic-004 病床使用率合理性 |
| 数值超限 | 外科 2024-12 病床使用率 105.3% > 100% | logic-004 病床使用率合理性 |
| 数值超限 | 内科 2024-09 住院死亡率 1.72% 偏高（超过 warning 阈值 5%） | logic-001 住院死亡率逻辑校验 |
| 汇总不等 | 妇产科数据仅有 2024-04 至 2024-12，缺失 Q1 | comp-002 时间序列完整性 |

**预期输出**：检测到至少 5 条违规，涉及完整性缺失和逻辑超限。

### sample-quality-report.xlsx（多 Sheet 质量报告）

**用途**：验证跨 Sheet 一致性检测能力。

**故意包含的错误**：
| 错误类型 | 具体表现 | 检测规则 |
|---------|---------|---------|
| 跨 Sheet 矛盾 | 外科 Q2（2024-06）在"质量月报" Sheet 感染率 8.6%，在"科室汇总" Sheet 汇总为 7.4% | cross-table 跨表一致性 |
| 数值超限 | 外科 2024-06 手术并发症率 10.7% > 30% 上限 | logic-005 手术并发症发生率逻辑 |
| 数值超限 | 病床使用率多处超过 100%（内科 9 月/12 月，外科 12 月） | logic-004 病床使用率合理性 |

**预期输出**：检测到跨 Sheet 数据不一致，至少 3 条逻辑超限。

### sample-regional-data.json（区域上报数据）

**用途**：验证 JSON 格式解析和嵌套结构展平能力。

**故意包含的错误**：
| 错误类型 | 具体表现 | 检测规则 |
|---------|---------|---------|
| 汇总不等 | `totalSurgeries: 28000`，但 `departmentIndicators` 各科求和为 23000 | 汇总-明细矛盾检测 |
| 数值超限 | 内科 `bedUtilizationRate: 102.3%` > 100% | logic-004 病床使用率合理性 |
| 数值超限 | 内科 `infectionRate: 12.5%` 偏高 | 院内感染率合理性检测 |
| 字段不一致 | 部分字段含前后空格（如 `" annual "`） | 数据清洗/规范化问题 |

**预期输出**：检测到手术量汇总不一致、多个科室指标超限。

### 使用示例数据运行检测

```bash
# 检测 CSV 示例数据
npm run detect -- --data ./data/sample-department-monthly.csv --rules ./data/default-rules.json --format html --output ./report-csv.html

# 检测 Excel 示例数据
npm run detect -- --data ./data/sample-quality-report.xlsx --rules ./data/default-rules.json --format html --output ./report-excel.html

# 检测 JSON 示例数据
npm run detect -- --data ./data/sample-regional-data.json --rules ./data/default-rules.json --format html --output ./report-json.html

# 批量检测所有示例数据
npm run detect -- --data ./data --rules ./data/default-rules.json --format html --output ./report-all.html
```

## 规则配置

规则采用JSON格式，支持三种类型：

1. **completeness（完整性规则）**：必填字段、时间序列连续性
2. **logic（逻辑规则）**：指标间逻辑关系（如 死亡率 = 死亡人数 / 出院人数）
3. **cross-table（跨表规则）**：跨文件字段一致性

详见 `data/default-rules.json`。

## 适用场景

- 医院信息科：上报数据自检
- 质控办：指标数据完整性核查
- 医保办：结算数据与业务数据一致性检查
- 等级评审/飞检准备：材料自查

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
