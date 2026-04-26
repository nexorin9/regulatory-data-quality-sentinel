import { DetectionResult, Severity, RuleViolation, FixTrackingState, FixTrackedViolation } from '../types';

/**
 * HtmlReporter - Generates HTML visualization reports with charts, sorting, and filtering
 */
export class HtmlReporter {
  /**
   * Generate SVG pie chart for severity distribution
   */
  private generateSeverityPieChart(summary: DetectionResult['summary']): string {
    const data = [
      { label: '严重', value: summary.criticalCount, color: '#dc3545' },
      { label: '高危', value: summary.highCount, color: '#fd7e14' },
      { label: '中危', value: summary.mediumCount, color: '#ffc107' },
      { label: '低危', value: summary.lowCount, color: '#0d6efd' },
    ].filter(d => d.value > 0);

    if (data.length === 0) {
      return '<div class="no-data">无问题数据</div>';
    }

    const total = summary.totalViolations;
    let startAngle = 0;
    const paths = data.map(item => {
      const angle = (item.value / total) * 360;
      const endAngle = startAngle + angle;
      const x1 = 50 + 40 * Math.cos((startAngle * Math.PI) / 180);
      const y1 = 50 + 40 * Math.sin((startAngle * Math.PI) / 180);
      const x2 = 50 + 40 * Math.cos((endAngle * Math.PI) / 180);
      const y2 = 50 + 40 * Math.sin((endAngle * Math.PI) / 180);
      const largeArc = angle > 180 ? 1 : 0;
      const path = `M 50 50 L ${x1} ${y1} A 40 40 0 ${largeArc} 1 ${x2} ${y2} Z`;
      startAngle = endAngle;
      return `<path d="${path}" fill="${item.color}" stroke="#fff" stroke-width="2">
        <title>${item.label}: ${item.value} (${((item.value / total) * 100).toFixed(1)}%)</title>
      </path>`;
    }).join('');

    const legend = data.map(item => `
      <div class="legend-item">
        <span class="legend-color" style="background: ${item.color}"></span>
        <span class="legend-label">${item.label}: ${item.value}</span>
      </div>
    `).join('');

    return `
      <div class="chart-container">
        <svg viewBox="0 0 100 100" class="pie-chart">${paths}</svg>
        <div class="chart-legend">${legend}</div>
      </div>
    `;
  }

  /**
   * Generate SVG bar chart for violations by type
   */
  private generateTypeBarChart(statistics: DetectionResult['statistics']): string {
    const byType = statistics.violationsByType;
    const types = [
      { key: 'completeness', label: '完整性', color: '#17a2b8' },
      { key: 'logic', label: '逻辑', color: '#6610f2' },
      { key: 'cross-table', label: '跨表', color: '#e83e8c' },
    ].filter(t => (byType as any)[t.key] > 0);

    if (types.length === 0) {
      return '<div class="no-data">无问题数据</div>';
    }

    const maxValue = Math.max(...types.map(t => (byType as any)[t.key]), 1);
    const barHeight = 24;
    const barGap = 12;
    const labelWidth = 60;
    const chartWidth = 200;
    const chartHeight = types.length * (barHeight + barGap);

    const bars = types.map((t, i) => {
      const value = (byType as any)[t.key];
      const barWidth = (value / maxValue) * chartWidth;
      const y = i * (barHeight + barGap);
      return `
        <g class="bar-group">
          <text x="${labelWidth - 5}" y="${y + barHeight / 2 + 4}" text-anchor="end" class="bar-label">${t.label}</text>
          <rect x="${labelWidth}" y="${y}" width="${barWidth}" height="${barHeight}" fill="${t.color}" rx="3">
            <title>${t.label}: ${value}</title>
          </rect>
          <text x="${labelWidth + barWidth + 5}" y="${y + barHeight / 2 + 4}" class="bar-value">${value}</text>
        </g>
      `;
    }).join('');

    return `
      <div class="chart-container">
        <svg viewBox="0 0 ${labelWidth + chartWidth + 30} ${chartHeight}" class="bar-chart">
          ${bars}
        </svg>
      </div>
    `;
  }

  /**
   * Generate violations table with sorting and filtering
   */
  private generateViolationsTable(violations: RuleViolation[]): string {
    if (violations.length === 0) {
      return '<div class="no-violations">🎉 未发现问题，数据质量良好！</div>';
    }

    const rows = violations.map((v, idx) => `
      <tr class="violation-row" data-severity="${v.severity}" data-type="${v.ruleType}">
        <td><span class="severity severity-${v.severity}">${v.severity.toUpperCase()}</span></td>
        <td class="type-cell">${this.getRuleTypeLabel(v.ruleType)}</td>
        <td class="rule-name-cell">${v.ruleName}</td>
        <td class="file-cell">
          <div class="file-info">
            <span class="file-name">${v.fileName}</span>
            ${v.sheetName ? `<span class="sheet-name">${v.sheetName}</span>` : ''}
          </div>
        </td>
        <td class="location-cell">${v.row ? `行 ${v.row}` : '-'}${v.field ? ` / ${v.field}` : ''}</td>
        <td class="expected-cell">${v.expected ?? '-'}</td>
        <td class="actual-cell">${v.actual ?? '-'}</td>
        <td class="suggestion-cell">
          <div class="suggestion-wrapper">
            <span class="suggestion-text">${v.fixSuggestion ?? '-'}</span>
            <button class="expand-btn" onclick="toggleDetails(${idx})" title="查看详情">▼</button>
          </div>
        </td>
      </tr>
      <tr class="detail-row" id="detail-${idx}">
        <td colspan="8">
          <div class="detail-content">
            <div class="detail-section">
              <h4>错误信息</h4>
              <p>${v.errorMessage || '无详细错误信息'}</p>
            </div>
            <div class="detail-section">
              <h4>检测时间</h4>
              <p>${v.detectedAt}</p>
            </div>
            <div class="detail-section">
              <h4>规则ID</h4>
              <p>${v.ruleId}</p>
            </div>
          </div>
        </td>
      </tr>
    `).join('');

    return `
      <div class="table-controls">
        <input type="text" id="searchInput" class="search-input" placeholder="搜索问题..." onkeyup="filterTable()">
        <select id="severityFilter" class="filter-select" onchange="filterTable()">
          <option value="">全部严重度</option>
          <option value="critical">严重</option>
          <option value="high">高危</option>
          <option value="medium">中危</option>
          <option value="low">低危</option>
        </select>
        <select id="typeFilter" class="filter-select" onchange="filterTable()">
          <option value="">全部类型</option>
          <option value="completeness">完整性</option>
          <option value="logic">逻辑</option>
          <option value="cross-table">跨表</option>
        </select>
        <span class="filter-count" id="filterCount"></span>
      </div>
      <table id="violationsTable">
        <thead>
          <tr>
            <th class="sortable" onclick="sortTable(0)">严重度 ↕</th>
            <th class="sortable" onclick="sortTable(1)">类型 ↕</th>
            <th class="sortable" onclick="sortTable(2)">规则名称 ↕</th>
            <th class="sortable" onclick="sortTable(3)">文件 ↕</th>
            <th class="sortable" onclick="sortTable(4)">位置 ↕</th>
            <th class="sortable" onclick="sortTable(5)">期望值 ↕</th>
            <th class="sortable" onclick="sortTable(6)">实际值 ↕</th>
            <th>整改建议</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  /**
   * Get Chinese label for rule type
   */
  private getRuleTypeLabel(type: string): string {
    const labels: Record<string, string> = {
      'completeness': '完整性',
      'logic': '逻辑',
      'cross-table': '跨表',
    };
    return labels[type] || type;
  }

  /**
   * Generate HTML report from detection result
   */
  async generate(result: DetectionResult): Promise<string> {
    const { summary, violations, statistics, config } = result;

    const fileListHtml = config.dataFileList.length > 0
      ? config.dataFileList.map(f => `<span class="file-tag">${f}</span>`).join('')
      : '<span class="no-data">未提供</span>';

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>监管数据质量检测报告</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; background: #f5f5f5; padding: 20px; }
    .container { max-width: 1400px; margin: 0 auto; }
    h1 { color: #1a1a2e; margin-bottom: 10px; }
    h2 { color: #1a1a2e; margin-bottom: 15px; font-size: 18px; }
    .meta { color: #666; font-size: 14px; margin-bottom: 20px; }
    .file-list { margin-top: 8px; }
    .file-tag { display: inline-block; background: #e9ecef; padding: 2px 8px; border-radius: 4px; font-size: 12px; margin-right: 6px; margin-bottom: 4px; }
    .summary { background: white; border-radius: 8px; padding: 20px; margin-bottom: 20px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 15px; margin-top: 15px; }
    .stat-card { background: #f8f9fa; padding: 15px; border-radius: 6px; text-align: center; }
    .stat-value { font-size: 2em; font-weight: bold; color: #1a1a2e; }
    .stat-label { color: #666; font-size: 14px; }
    .critical .stat-value { color: #dc3545; }
    .high .stat-value { color: #fd7e14; }
    .medium .stat-value { color: #e8a000; }
    .low .stat-value { color: #0d6efd; }
    .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 20px; margin-top: 20px; }
    .chart-card { background: #f8f9fa; padding: 15px; border-radius: 6px; }
    .chart-card h3 { font-size: 14px; color: #1a1a2e; margin-bottom: 12px; }
    .chart-container { display: flex; align-items: center; justify-content: center; gap: 20px; flex-wrap: wrap; }
    .pie-chart { width: 120px; height: 120px; }
    .bar-chart { width: 100%; max-width: 300px; height: auto; }
    .legend-item { display: flex; align-items: center; gap: 6px; margin: 4px 0; }
    .legend-color { width: 14px; height: 14px; border-radius: 3px; }
    .legend-label { font-size: 13px; }
    .no-data { color: #999; font-size: 14px; text-align: center; padding: 20px; }
    .violations { background: white; border-radius: 8px; padding: 20px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    .table-controls { display: flex; gap: 10px; margin-bottom: 15px; flex-wrap: wrap; align-items: center; }
    .search-input { padding: 8px 12px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; min-width: 200px; }
    .filter-select { padding: 8px 12px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; background: white; }
    .filter-count { font-size: 13px; color: #666; margin-left: auto; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid #eee; }
    th { background: #f8f9fa; font-weight: 600; color: #1a1a2e; position: sticky; top: 0; }
    th.sortable { cursor: pointer; user-select: none; }
    th.sortable:hover { background: #e9ecef; }
    tr:hover { background: #f8f9fa; }
    tr.violation-row.hidden { display: none; }
    tr.detail-row { display: none; }
    tr.detail-row.visible { display: table-row; }
    tr.detail-row td { background: #f8f9fa; padding: 15px; }
    .detail-content { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; }
    .detail-section h4 { font-size: 13px; color: #666; margin-bottom: 5px; }
    .detail-section p { font-size: 14px; color: #333; }
    .severity { padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: 600; display: inline-block; }
    .severity-critical { background: #dc3545; color: white; }
    .severity-high { background: #fd7e14; color: white; }
    .severity-medium { background: #ffc107; color: #333; }
    .severity-low { background: #0d6efd; color: white; }
    .no-violations { text-align: center; padding: 40px; color: #28a745; font-size: 18px; }
    .file-info { display: flex; flex-direction: column; gap: 2px; }
    .file-name { font-weight: 500; }
    .sheet-name { font-size: 12px; color: #666; }
    .suggestion-wrapper { display: flex; align-items: flex-start; gap: 8px; }
    .suggestion-text { flex: 1; }
    .expand-btn { background: #e9ecef; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 10px; transition: background 0.2s; }
    .expand-btn:hover { background: #dee2e6; }
    .download-section { margin-top: 20px; text-align: center; }
    .download-btn { background: #0d6efd; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; margin: 5px; transition: background 0.2s; }
    .download-btn:hover { background: #0b5ed7; }

    /* Print styles */
    @media print {
      body { background: white; padding: 0; }
      .container { max-width: 100%; }
      .summary, .violations { box-shadow: none; border: 1px solid #ddd; page-break-inside: avoid; }
      .table-controls { display: none; }
      .expand-btn { display: none; }
      tr.detail-row { display: none !important; }
      .chart-container { justify-content: flex-start; }
      .download-section { display: none; }
      h1 { font-size: 20px; }
      h2 { font-size: 16px; }
      @page { margin: 1cm; }
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>🛡️ 监管数据质量检测报告</h1>
    <p class="meta">
      检测时间: ${config.executedAt} | 处理耗时: ${statistics.processingTimeMs}ms | 数据行: ${statistics.totalRows}
    </p>
    <p class="file-list"><strong>数据文件：</strong>${fileListHtml}</p>

    <div class="summary">
      <h2>检测结果摘要</h2>
      <div class="summary-grid">
        <div class="stat-card ${summary.totalViolations > 0 ? 'critical' : ''}">
          <div class="stat-value">${summary.totalViolations}</div>
          <div class="stat-label">总问题数</div>
        </div>
        <div class="stat-card critical">
          <div class="stat-value">${summary.criticalCount}</div>
          <div class="stat-label">严重</div>
        </div>
        <div class="stat-card high">
          <div class="stat-value">${summary.highCount}</div>
          <div class="stat-label">高危</div>
        </div>
        <div class="stat-card medium">
          <div class="stat-value">${summary.mediumCount}</div>
          <div class="stat-label">中危</div>
        </div>
        <div class="stat-card low">
          <div class="stat-value">${summary.lowCount}</div>
          <div class="stat-label">低危</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${summary.passedRules}</div>
          <div class="stat-label">通过规则</div>
        </div>
      </div>
      <div class="charts-grid">
        <div class="chart-card">
          <h3>严重度分布</h3>
          ${this.generateSeverityPieChart(summary)}
        </div>
        <div class="chart-card">
          <h3>问题类型分布</h3>
          ${this.generateTypeBarChart(statistics)}
        </div>
      </div>
    </div>

    <div class="violations">
      <h2>问题清单</h2>
      ${this.generateViolationsTable(violations)}
      <div class="download-section">
        <button class="download-btn" onclick="window.print()">🖨️ 打印报告</button>
      </div>
    </div>
  </div>

  <script>
    let sortColumn = -1;
    let sortAsc = true;

    function sortTable(colIndex) {
      const table = document.getElementById('violationsTable');
      const tbody = table.querySelector('tbody');
      const rows = Array.from(tbody.querySelectorAll('tr.violation-row'));

      if (sortColumn === colIndex) {
        sortAsc = !sortAsc;
      } else {
        sortAsc = true;
        sortColumn = colIndex;
      }

      const ths = table.querySelectorAll('th');
      ths.forEach((th, i) => {
        th.style.color = i === colIndex ? '#0d6efd' : '#1a1a2e';
      });

      rows.sort((a, b) => {
        let aVal = a.cells[colIndex]?.textContent?.trim() || '';
        let bVal = b.cells[colIndex]?.textContent?.trim() || '';
        if (colIndex === 0) {
          const order = { critical: 0, high: 1, medium: 2, low: 3 };
          aVal = order[aVal.toLowerCase()] ?? 5;
          bVal = order[bVal.toLowerCase()] ?? 5;
        } else if (!isNaN(aVal) && !isNaN(bVal)) {
          aVal = Number(aVal);
          bVal = Number(bVal);
        }
        if (aVal < bVal) return sortAsc ? -1 : 1;
        if (aVal > bVal) return sortAsc ? 1 : -1;
        return 0;
      });

      rows.forEach(row => {
        const detailRow = document.getElementById('detail-' + row.dataset.index);
        tbody.appendChild(row);
        if (detailRow) tbody.appendChild(detailRow);
      });

      filterTable();
    }

    function filterTable() {
      const search = document.getElementById('searchInput').value.toLowerCase();
      const severityFilter = document.getElementById('severityFilter').value;
      const typeFilter = document.getElementById('typeFilter').value;
      const table = document.getElementById('violationsTable');
      const rows = table.querySelectorAll('tr.violation-row');
      let visibleCount = 0;

      rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        const severity = row.dataset.severity;
        const type = row.dataset.type;
        const matchesSearch = text.includes(search);
        const matchesSeverity = !severityFilter || severity === severityFilter;
        const matchesType = !typeFilter || type === typeFilter;
        const visible = matchesSearch && matchesSeverity && matchesType;

        row.classList.toggle('hidden', !visible);
        const detailRow = document.getElementById('detail-' + row.dataset.index);
        if (detailRow) detailRow.classList.toggle('visible', visible && detailRow.classList.contains('visible'));

        if (visible) visibleCount++;
      });

      document.getElementById('filterCount').textContent = '显示 ' + visibleCount + ' / ' + rows.length + ' 条';
    }

    function toggleDetails(idx) {
      const detailRow = document.getElementById('detail-' + idx);
      if (detailRow) {
        const isVisible = detailRow.classList.toggle('visible');
        detailRow.querySelector('.expand-btn') && (detailRow.querySelector('.expand-btn').textContent = isVisible ? '▲' : '▼');
      }
    }

    // Initialize filter count
    filterTable();
  </script>
</body>
</html>`;

    return html;
  }

  /**
   * Generate a fix tracking report HTML
   */
  async generateFixReport(state: FixTrackingState, currentViolations: RuleViolation[]): Promise<string> {
    const fixed = state.violations.filter(v => v.status === 'fixed');
    const pending = state.violations.filter(v => v.status === 'pending');
    const currentResultMap = new Map(
      currentViolations.map(v => [`${v.ruleId}-${v.field}-${v.row}`, v])
    );
    const newIssues = currentViolations.filter(v => {
      const key = `${v.ruleId}-${v.field}-${v.row}`;
      return !state.violations.some(sv => sv.status !== 'new' &&
        sv.ruleId === v.ruleId && sv.field === v.field && sv.row === v.row);
    });

    const generateRows = (violations: FixTrackedViolation[]) => {
      if (violations.length === 0) {
        return '<tr><td colspan="7" class="no-data-cell">无</td></tr>';
      }
      return violations.map((v, idx) => `
        <tr class="violation-row" data-severity="${v.severity}">
          <td><span class="severity severity-${v.severity}">${v.severity.toUpperCase()}</span></td>
          <td class="rule-name-cell">${v.ruleName}</td>
          <td class="file-cell">${v.fileName}${v.sheetName ? ` (${v.sheetName})` : ''}</td>
          <td class="location-cell">${v.row ? `行 ${v.row}` : '-'}${v.field ? ` / ${v.field}` : ''}</td>
          <td class="suggestion-cell">${v.fixSuggestion ?? '-'}</td>
          <td>${v.fixedAt ? new Date(v.fixedAt).toLocaleString('zh-CN') : '-'}</td>
          <td>${v.status === 'fixed' ? '✓ 已整改' : v.status === 'pending' ? '⏳ 待整改' : '🆕 新增'}</td>
        </tr>
      `).join('');
    };

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>整改进度报告</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; background: #f5f5f5; padding: 20px; }
    .container { max-width: 1400px; margin: 0 auto; }
    h1 { color: #1a1a2e; margin-bottom: 10px; }
    h2 { color: #1a1a2e; margin-bottom: 15px; font-size: 18px; }
    .meta { color: #666; font-size: 14px; margin-bottom: 20px; }
    .summary { background: white; border-radius: 8px; padding: 20px; margin-bottom: 20px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    .summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-top: 15px; }
    .stat-card { background: #f8f9fa; padding: 15px; border-radius: 6px; text-align: center; }
    .stat-value { font-size: 2em; font-weight: bold; }
    .stat-label { color: #666; font-size: 14px; }
    .fixed-card .stat-value { color: #28a745; }
    .pending-card .stat-value { color: #ffc107; }
    .new-card .stat-value { color: #dc3545; }
    .section { background: white; border-radius: 8px; padding: 20px; margin-bottom: 20px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid #eee; }
    th { background: #f8f9fa; font-weight: 600; color: #1a1a2e; }
    tr:hover { background: #f8f9fa; }
    .severity { padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: 600; display: inline-block; }
    .severity-critical { background: #dc3545; color: white; }
    .severity-high { background: #fd7e14; color: white; }
    .severity-medium { background: #ffc107; color: #333; }
    .severity-low { background: #0d6efd; color: white; }
    .no-data-cell { color: #999; text-align: center; }
    .fixed-section { border-left: 4px solid #28a745; }
    .pending-section { border-left: 4px solid #ffc107; }
    .new-section { border-left: 4px solid #dc3545; }
    .progress-bar { background: #e9ecef; border-radius: 6px; height: 20px; margin-top: 10px; overflow: hidden; }
    .progress-fill { height: 100%; background: #28a745; transition: width 0.3s; display: flex; align-items: center; justify-content: center; color: white; font-size: 12px; font-weight: 600; }
    .meta-info { margin-top: 15px; padding: 10px; background: #f8f9fa; border-radius: 4px; font-size: 13px; color: #666; }
    @media print { body { background: white; padding: 0; } .container { max-width: 100%; } }
  </style>
</head>
<body>
  <div class="container">
    <h1>📋 整改进度跟踪报告</h1>
    <p class="meta">
      追踪时间: ${state.trackedAt} | 基于上一轮结果: ${state.previousResultPath}
    </p>

    <div class="summary">
      <h2>整改概览</h2>
      <div class="summary-grid">
        <div class="stat-card fixed-card">
          <div class="stat-value">${fixed.length}</div>
          <div class="stat-label">已整改</div>
        </div>
        <div class="stat-card pending-card">
          <div class="stat-value">${pending.length}</div>
          <div class="stat-label">待整改</div>
        </div>
        <div class="stat-card new-card">
          <div class="stat-value">${newIssues.length}</div>
          <div class="stat-label">新发现问题</div>
        </div>
      </div>
      ${state.violations.length > 0 ? `
      <div class="progress-bar">
        <div class="progress-fill" style="width: ${(fixed.length / state.violations.length * 100).toFixed(1)}%">
          ${(fixed.length / state.violations.length * 100).toFixed(1)}%
        </div>
      </div>
      ` : ''}
    </div>

    <div class="section fixed-section">
      <h2>✓ 已整改问题 (${fixed.length})</h2>
      <table>
        <thead>
          <tr>
            <th>严重度</th>
            <th>规则名称</th>
            <th>文件</th>
            <th>位置</th>
            <th>整改建议</th>
            <th>整改时间</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>${generateRows(fixed)}</tbody>
      </table>
    </div>

    <div class="section pending-section">
      <h2>⏳ 待整改问题 (${pending.length})</h2>
      <table>
        <thead>
          <tr>
            <th>严重度</th>
            <th>规则名称</th>
            <th>文件</th>
            <th>位置</th>
            <th>整改建议</th>
            <th>期望值</th>
            <th>实际值</th>
          </tr>
        </thead>
        <tbody>${generateRows(pending)}</tbody>
      </table>
    </div>

    <div class="section new-section">
      <h2>🆕 新发现问题 (${newIssues.length})</h2>
      <table>
        <thead>
          <tr>
            <th>严重度</th>
            <th>规则名称</th>
            <th>文件</th>
            <th>位置</th>
            <th>整改建议</th>
            <th>期望值</th>
            <th>实际值</th>
          </tr>
        </thead>
        <tbody>${newIssues.map((v, idx) => `
          <tr class="violation-row" data-severity="${v.severity}">
            <td><span class="severity severity-${v.severity}">${v.severity.toUpperCase()}</span></td>
            <td class="rule-name-cell">${v.ruleName}</td>
            <td class="file-cell">${v.fileName}${v.sheetName ? ` (${v.sheetName})` : ''}</td>
            <td class="location-cell">${v.row ? `行 ${v.row}` : '-'}${v.field ? ` / ${v.field}` : ''}</td>
            <td class="suggestion-cell">${v.fixSuggestion ?? '-'}</td>
            <td>${v.expected ?? '-'}</td>
            <td>${v.actual ?? '-'}</td>
          </tr>
        `).join('')}</tbody>
      </table>
    </div>

    <div class="meta-info">
      <strong>操作说明：</strong>使用 <code>--load-previous &lt;path&gt; --mark-fixed &lt;ids&gt;</code> 标记已整改的问题。
      整改状态文件会保存到 <code>fix-tracking.json</code>，整改进度报告会保存到 <code>fix-report.html</code>。
    </div>
  </div>
</body>
</html>`;

    return html;
  }
}

export default HtmlReporter;
