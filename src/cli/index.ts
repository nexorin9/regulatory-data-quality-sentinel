#!/usr/bin/env node

import { Command, Option } from 'commander';
import chalk from 'chalk';
import * as path from 'path';
import * as fs from 'fs-extra';
import { DataLoaderFactory } from '../loaders/DataLoaderFactory';
import { RuleConfigLoader } from '../engines/RuleConfigLoader';
import { DetectionCoordinator } from '../engines/DetectionCoordinator';
import { HtmlReporter } from '../reporters/HtmlReporter';
import { CsvReporter } from '../reporters/CsvReporter';
import { JsonReporter } from '../reporters/JsonReporter';
import { InteractivePrompt } from './InteractivePrompt';
import {
  DetectionConfig,
  Severity,
  DetectionResult,
  SEVERITY_ORDER,
  FixTrackingState,
  FixTrackedViolation,
} from '../types';

/**
 * Sentinel CLI - 监管数据上报完整性自检工具
 *
 * Usage:
 *   sentinel detect --data <path> --rules <path>
 *   sentinel validate-config --rules <path>
 */
const VERSION = '1.0.0';

// Color helpers
const colors = {
  success: chalk.green,
  error: chalk.red,
  warning: chalk.yellow,
  info: chalk.cyan,
  muted: chalk.gray,
  bold: chalk.bold,
};

/**
 * Create the main CLI command
 */
function createCommand(): Command {
  const program = new Command();

  program
    .name('sentinel')
    .description('监管数据上报完整性自检与逻辑矛盾预警系统')
    .version(VERSION);

  // detect command - scan data files for issues
  const detectCmd = program
    .command('detect')
    .description('检测数据文件中的完整性和逻辑矛盾问题')
    .addOption(
      new Option('--data <path>', '数据文件路径或目录').makeOptionMandatory(false)
    )
    .addOption(
      new Option('--rules <path>', '规则配置文件路径').makeOptionMandatory(false)
    )
    .addOption(
      new Option('-o, --output <path>', '输出报告路径').default('')
    )
    .addOption(
      new Option('-f, --format <type>', '输出格式').choices(['html', 'csv', 'json']).default('html')
    )
    .addOption(
      new Option('-s, --severity <level>', '严重度阈值')
        .choices(['critical', 'high', 'medium', 'low'])
        .default('low')
    )
    .addOption(
      new Option('--verbose', '详细输出模式').default(false)
    )
    .addOption(
      new Option('--glob <pattern>', '文件匹配模式（如 *.xlsx）')
    )
    .addOption(
      new Option('--load-previous <path>', '加载上一轮检测结果')
    )
    .addOption(
      new Option('--mark-fixed <ids>', '标记已整改的问题 ID（逗号分隔）')
    )
    .addOption(
      new Option('--use-default-rules', '使用默认规则').default(true)
    )
    .action(async (options) => {
      await runDetect(options);
    });

  // validate-config command - validate rule configuration
  const validateCmd = program
    .command('validate-config')
    .description('验证规则配置文件的合法性')
    .addOption(
      new Option('--rules <path>', '规则配置文件路径').makeOptionMandatory(true)
    )
    .addOption(
      new Option('--show-defaults', '显示默认规则配置').default(false)
    )
    .action(async (options) => {
      await runValidateConfig(options);
    });

  // serve command - interactive mode (placeholder for future web server)
  const serveCmd = program
    .command('serve')
    .description('启动交互式服务（暂未实现）')
    .addOption(
      new Option('-p, --port <port>', '服务端口').default('3000')
    )
    .action(async (options) => {
      await runServe(options);
    });

  return program;
}

/**
 * Run detection with given options
 */
async function runDetect(options: Record<string, unknown>): Promise<void> {
  const verbose = options.verbose as boolean;
  const dataPath = options.data as string | undefined;
  const rulesPath = options.rules as string | undefined;
  const outputPath = options.output as string;
  const outputFormat = options.format as 'html' | 'csv' | 'json';
  const severityThreshold = options.severity as Severity;
  const globPattern = options.glob as string | undefined;
  const useDefaultRules = options.useDefaultRules as boolean;
  const loadPreviousPath = options.loadPrevious as string | undefined;
  const markFixedIds = options.markFixed as string | undefined;

  if (verbose) {
    console.log(colors.info('[VERBOSE] 开始检测流程...'));
  }

  // Step 1: Collect data files
  let dataFiles: string[] = [];
  const factory = new DataLoaderFactory();
  const prompt = new InteractivePrompt();

  if (dataPath) {
    const absoluteDataPath = path.resolve(dataPath);
    const stats = await fs.stat(absoluteDataPath);

    if (stats.isDirectory()) {
      const extensions = ['.csv', '.xlsx', '.xls', '.json'];
      if (globPattern) {
        dataFiles = await prompt.findFilesByPattern(absoluteDataPath, globPattern);
      } else {
        const allFiles = await prompt.listFilesRecursive(absoluteDataPath, extensions);
        dataFiles = allFiles;
      }

      if (verbose) {
        console.log(colors.info(`[VERBOSE] 在目录 ${dataPath} 中发现 ${dataFiles.length} 个数据文件`));
      }
    } else if (stats.isFile()) {
      dataFiles = [absoluteDataPath];
    }
  } else {
    // Interactive mode: scan current directory
    const cwd = process.cwd();
    const extensions = ['.csv', '.xlsx', '.xls', '.json'];
    const allFiles = await prompt.listFilesRecursive(cwd, extensions);

    if (allFiles.length === 0) {
      console.log(colors.warning('未在当前目录中发现数据文件，请使用 --data 指定路径'));
      return;
    }

    // Filter to likely data directories
    dataFiles = allFiles.filter(f => {
      const rel = path.relative(cwd, f);
      return rel.startsWith('data') || rel.includes('report') || rel.includes('regulatory');
    });

    if (dataFiles.length === 0) {
      dataFiles = allFiles.slice(0, 10); // Default to first 10 if no obvious data dir
    }

    prompt.displayFileList(dataFiles);
    console.log(colors.muted('使用 --data 参数指定数据文件或目录以覆盖自动发现'));
  }

  if (dataFiles.length === 0) {
    console.log(colors.error('错误: 未找到任何数据文件'));
    process.exit(2);
  }

  console.log(colors.success(`\n✓ 已加载 ${dataFiles.length} 个数据文件`));

  // Step 2: Load rules
  const ruleLoader = new RuleConfigLoader(path.join(process.cwd(), 'data', 'default-rules.json'));
  let rules;

  try {
    if (rulesPath) {
      rules = await ruleLoader.loadWithDefaults(path.resolve(rulesPath));
    } else if (useDefaultRules) {
      rules = await ruleLoader.loadDefaultRules();
      console.log(colors.success('✓ 已加载默认规则'));
    } else {
      console.log(colors.error('错误: 请指定规则配置文件（--rules）或使用默认规则（--use-default-rules）'));
      process.exit(2);
    }

    if (verbose) {
      console.log(colors.info(`[VERBOSE] 已加载 ${rules.length} 条规则`));
    }
  } catch (error) {
    const err = error as Error;
    console.log(colors.error(`加载规则失败: ${err.message}`));
    process.exit(2);
  }

  // Step 3: Load data concurrently with progress bar
  console.log(colors.info('\n正在并发加载数据文件...'));

  const dataMap = new Map<string, import('../types').DataTable>();
  let loadErrors: string[] = [];

  // Progress bar state
  let lastProgressLine = '';

  const onProgress = (loaded: number, total: number, fileName: string) => {
    if (verbose) {
      // In verbose mode, show each file as it completes
      process.stdout.write(`\r${colors.muted(`[${loaded}/${total}]`)} ${colors.success('✓')} ${fileName}`);
      if (loaded < total) {
        process.stdout.write('\n');
      } else {
        process.stdout.write('\n');
      }
    } else {
      // Progress bar for non-verbose mode
      const barLength = 30;
      const filledLength = Math.round((loaded / total) * barLength);
      const bar = '█'.repeat(filledLength) + '░'.repeat(barLength - filledLength);
      const percentage = Math.round((loaded / total) * 100);
      const progressLine = `\r${colors.info('[')} ${bar} ${colors.info(']')} ${percentage}% (${loaded}/${total}) ${fileName}`;
      process.stdout.write(progressLine);
      lastProgressLine = progressLine;
    }
  };

  try {
    const results = await factory.loadMultipleConcurrent(dataFiles, undefined, onProgress);

    // Flatten results into dataMap
    for (const [filePath, tables] of results) {
      for (const table of tables) {
        const tableId = table.metadata.sheetName
          ? `${path.basename(filePath)}::${table.metadata.sheetName}`
          : path.basename(filePath);
        dataMap.set(tableId, table);
      }
    }

    // Clear progress line
    if (!verbose) {
      process.stdout.write('\r' + ' '.repeat(lastProgressLine.length) + '\r');
    }
  } catch (error) {
    if (!verbose) {
      process.stdout.write('\n');
    }
    const err = error as Error;
    console.log(colors.error(`\n加载失败: ${err.message}`));
    process.exit(2);
  }

  if (dataMap.size === 0) {
    console.log(colors.error('错误: 无法加载任何数据文件'));
    process.exit(2);
  }

  console.log(colors.success(`✓ 成功并发加载 ${dataMap.size} 个数据表（含 Excel 多 Sheet）`));

  // Step 4: Run detection
  console.log(colors.info('\n正在执行检测...'));

  const config: DetectionConfig = {
    dataFiles,
    rulesFile: rulesPath,
    useDefaultRules,
    severityThreshold,
    outputFormat,
    outputPath: outputPath || undefined,
    verbose,
    loadPreviousResult: loadPreviousPath,
  };

  const coordinator = new DetectionCoordinator();

  try {
    const result = coordinator.detect(dataMap, rules, config);

    // Apply previous result tracking if specified
    if (loadPreviousPath && markFixedIds) {
      await applyFixTracking(result, loadPreviousPath, markFixedIds);
    }

    // Step 5: Output results
    await outputResult(result, outputFormat, outputPath);

    // Step 6: Exit with appropriate code
    if (result.summary.totalViolations > 0) {
      console.log(colors.warning(`\n检测完成: 发现 ${result.summary.totalViolations} 个问题`));
      process.exit(1);
    } else {
      console.log(colors.success('\n检测完成: 未发现问题'));
      process.exit(0);
    }
  } catch (error) {
    const err = error as Error;
    console.log(colors.error(`\n检测过程出错: ${err.message}`));
    if (verbose) {
      console.log(err.stack);
    }
    process.exit(2);
  }
}

/**
 * Apply fix tracking from previous result
 */
async function applyFixTracking(
  currentResult: DetectionResult,
  previousPath: string,
  markFixedIds: string
): Promise<FixTrackingState | null> {
  try {
    const previousData = await fs.readJson(path.resolve(previousPath));
    const fixedIds = new Set(markFixedIds.split(',').map(id => id.trim()));
    const now = new Date().toISOString();

    // Track previous violations for the state
    const trackedViolations: FixTrackedViolation[] = [];

    // Mark violations as fixed if they appear in previous result
    for (const violation of currentResult.violations) {
      const matchingViolation = previousData.violations?.find(
        (v: { ruleId: string; field?: string; row?: number }) =>
          v.ruleId === violation.ruleId &&
          v.field === violation.field &&
          v.row === violation.row
      );
      if (matchingViolation) {
        const isFixed = fixedIds.has(violation.ruleId);
        if (isFixed) {
          (violation as unknown as Record<string, unknown>).fixed = true;
          (violation as unknown as Record<string, unknown>).fixedAt = now;
        }
        trackedViolations.push({
          ruleId: violation.ruleId,
          ruleName: violation.ruleName,
          severity: violation.severity,
          fileName: violation.fileName,
          sheetName: violation.sheetName,
          row: violation.row,
          field: violation.field,
          expected: violation.expected,
          actual: violation.actual,
          fixSuggestion: violation.fixSuggestion,
          status: isFixed ? 'fixed' : 'pending',
          fixedAt: isFixed ? now : undefined,
        });
      }
    }

    // Identify new issues (in current but not in previous)
    const previousKeys = new Set(
      (previousData.violations || []).map((v: { ruleId: string; field?: string; row?: number }) =>
        `${v.ruleId}-${v.field || ''}-${v.row || ''}`
      )
    );
    for (const violation of currentResult.violations) {
      const key = `${violation.ruleId}-${violation.field || ''}-${violation.row || ''}`;
      if (!previousKeys.has(key)) {
        trackedViolations.push({
          ruleId: violation.ruleId,
          ruleName: violation.ruleName,
          severity: violation.severity,
          fileName: violation.fileName,
          sheetName: violation.sheetName,
          row: violation.row,
          field: violation.field,
          expected: violation.expected,
          actual: violation.actual,
          fixSuggestion: violation.fixSuggestion,
          status: 'new',
        });
      }
    }

    // Build the tracking state
    const state: FixTrackingState = {
      previousResultPath: previousPath,
      currentResultPath: '',
      markedFixedIds: Array.from(fixedIds),
      trackedAt: now,
      violations: trackedViolations,
    };

    // Save fix tracking state to JSON file
    const trackingFilePath = path.resolve('fix-tracking.json');
    await fs.writeJson(trackingFilePath, state, { spaces: 2 });
    console.log(colors.success(`✓ 整改跟踪状态已保存: ${trackingFilePath}`));

    // Generate fix report HTML
    const htmlReporter = new HtmlReporter();
    const fixReportHtml = await htmlReporter.generateFixReport(state, currentResult.violations);
    const fixReportPath = path.resolve('fix-report.html');
    await fs.writeFile(fixReportPath, fixReportHtml, 'utf-8');
    console.log(colors.success(`✓ 整改进度报告已生成: ${fixReportPath}`));

    return state;
  } catch (error) {
    const err = error as Error;
    console.log(colors.warning(`无法加载上一轮结果: ${err.message}`));
    return null;
  }
}

/**
 * Output detection result in specified format
 */
async function outputResult(
  result: DetectionResult,
  format: 'html' | 'csv' | 'json',
  outputPath: string
): Promise<void> {
  let output: string;
  let outputFile: string | undefined;

  switch (format) {
    case 'html':
      const htmlReporter = new HtmlReporter();
      output = await htmlReporter.generate(result);
      outputFile = outputPath || 'detection-report.html';
      break;
    case 'csv':
      const csvReporter = new CsvReporter();
      output = csvReporter.generateProblemList(result);
      outputFile = outputPath || 'detection-problems.csv';
      break;
    case 'json':
      const jsonReporter = new JsonReporter();
      output = jsonReporter.generateFullResult(result);
      outputFile = outputPath || 'detection-result.json';
      break;
  }

  // Display summary to console
  displaySummary(result);

  // Write to file
  if (outputFile) {
    const absolutePath = path.resolve(outputFile);
    await fs.writeFile(absolutePath, output, 'utf-8');
    console.log(colors.success(`\n✓ 报告已保存: ${absolutePath}`));
  }
}

/**
 * Display detection summary to console
 */
function displaySummary(result: DetectionResult): void {
  const { summary, statistics } = result;

  console.log('\n' + chalk.bold('═══════════════════════════════════════'));
  console.log(chalk.bold('            检测结果摘要'));
  console.log(chalk.bold('═══════════════════════════════════════'));

  // Severity summary with colors
  console.log(`\n总问题数: ${chalk.bold(String(summary.totalViolations))}`);

  if (summary.criticalCount > 0) {
    console.log(`  ${chalk.bgRed.white(' CRITICAL ')} ${summary.criticalCount} 个`);
  }
  if (summary.highCount > 0) {
    console.log(`  ${chalk.red(' HIGH ')}     ${summary.highCount} 个`);
  }
  if (summary.mediumCount > 0) {
    console.log(`  ${chalk.yellow(' MEDIUM ')}   ${summary.mediumCount} 个`);
  }
  if (summary.lowCount > 0) {
    console.log(`  ${chalk.blue(' LOW ')}     ${summary.lowCount} 个`);
  }

  console.log(`\n按类型分布:`);
  console.log(`  完整性问题: ${summary.totalViolations > 0 ? statistics.violationsByType.completeness : 0}`);
  console.log(`  逻辑矛盾:   ${summary.totalViolations > 0 ? statistics.violationsByType.logic : 0}`);
  console.log(`  跨表不一致: ${summary.totalViolations > 0 ? statistics.violationsByType['cross-table'] : 0}`);

  console.log(`\n处理统计:`);
  console.log(`  文件数:     ${statistics.totalFiles}`);
  console.log(`  数据行数:   ${statistics.totalRows}`);
  console.log(`  处理耗时:   ${statistics.processingTimeMs}ms`);

  // Top violations if any
  if (result.violations.length > 0) {
    console.log(`\n${chalk.bold('前 5 个最严重问题:')}`);
    const topViolations = result.violations.slice(0, 5);
    for (let i = 0; i < topViolations.length; i++) {
      const v = topViolations[i];
      const severityColor = getSeverityColor(v.severity);
      console.log(
        `  ${i + 1}. [${severityColor(v.severity.toUpperCase())}] ${v.ruleName}`
      );
      console.log(`     文件: ${v.fileName}${v.sheetName ? ` (${v.sheetName})` : ''}`);
      if (v.fixSuggestion) {
        console.log(`     建议: ${v.fixSuggestion}`);
      }
    }
  }

  console.log(chalk.bold('═══════════════════════════════════════\n'));
}

/**
 * Get chalk color for severity level
 */
function getSeverityColor(severity: Severity): typeof chalk.red {
  switch (severity) {
    case 'critical':
      return chalk.bgRed.white;
    case 'high':
      return chalk.red;
    case 'medium':
      return chalk.yellow;
    case 'low':
      return chalk.blue;
  }
}

/**
 * Run config validation
 */
async function runValidateConfig(options: Record<string, unknown>): Promise<void> {
  const rulesPath = options.rules as string;
  const showDefaults = options.showDefaults as boolean;

  const absoluteRulesPath = path.resolve(rulesPath);
  const loader = new RuleConfigLoader(path.join(process.cwd(), 'data', 'default-rules.json'));

  console.log(colors.info(`正在验证规则配置文件: ${absoluteRulesPath}\n`));

  try {
    const rules = await loader.loadConfig(absoluteRulesPath);
    const validationResult = loader.validateConfig(rules);

    if (validationResult.valid) {
      console.log(colors.success('✓ 规则配置文件验证通过'));
      console.log(`  共 ${rules.length} 条规则\n`);
    } else {
      console.log(colors.error('✗ 规则配置文件验证失败:\n'));

      for (const error of validationResult.errors) {
        console.log(colors.error(`  字段 ${error.field}: ${error.message}`));
        if (error.value !== undefined) {
          console.log(colors.muted(`    当前值: ${JSON.stringify(error.value)}`));
        }
      }

      process.exit(1);
    }

    // Show warnings if any
    if (validationResult.warnings.length > 0) {
      console.log(colors.warning('\n警告:'));
      for (const warning of validationResult.warnings) {
        console.log(colors.warning(`  - ${warning}`));
      }
    }

    // Show defaults if requested
    if (showDefaults) {
      console.log(colors.info('\n默认规则模板:'));
      const defaultRules = await loader.loadDefaultRules();
      console.log(JSON.stringify(defaultRules, null, 2));
    }
  } catch (error) {
    const err = error as Error;
    console.log(colors.error(`验证失败: ${err.message}`));
    process.exit(1);
  }
}

/**
 * Run serve command (placeholder)
 */
async function runServe(_options: Record<string, unknown>): Promise<void> {
  console.log(colors.warning('Web 服务模式暂未实现，请使用 CLI 模式进行检测。'));
  console.log(colors.muted('示例: sentinel detect --data ./data --rules ./data/default-rules.json'));
  process.exit(1);
}

/**
 * Main entry point
 */
async function main(): Promise<void> {
  const program = createCommand();

  // Handle Ctrl+C gracefully
  process.on('SIGINT', () => {
    console.log(colors.warning('\n\n操作已取消'));
    process.exit(130);
  });

  try {
    await program.parseAsync(process.argv);
  } catch (error) {
    const err = error as Error;
    console.log(colors.error(`错误: ${err.message}`));
    process.exit(1);
  }
}

// Run if executed directly
main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

export { createCommand, runDetect, runValidateConfig };
