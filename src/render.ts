import { BASIS_TEXT, type Config, type Field } from './model.ts';
import { formatRate, type CellStat, type PivotResult, type StageStat } from './pivot.ts';
import type { IssueCell, IssuePivotResult, IssueStageStat } from './issue.ts';

export type Metric = 'completion' | 'closure';

export interface IssueView {
  tableName: string;
  result: IssuePivotResult;
}

export function escapeHTML(value: string): string {
  return value.replace(/[&<>"']/g, ch => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function fieldName(fields: Field[], id: string): string {
  return fields.find(field => field.id === id)?.name ?? '（字段已删除）';
}

function percent(rate: number | null): number {
  return rate === null ? 0 : Math.max(0, Math.min(100, rate * 100));
}

function bar(cell: CellStat | IssueCell, config: Config, label: string, noun = '完成率'): string {
  const width = percent(cell.rate).toFixed(2);
  const low = config.lowRateEnabled && cell.rate !== null && cell.rate * 100 < config.lowRateThreshold;
  const text = formatRate(cell.rate, config.decimals);
  return (
    `<div class="rate">` +
    `<span class="track${low ? ' is-low' : ''}" role="img" aria-label="${escapeHTML(label)}${noun} ${text}">` +
    `<i style="width:${width}%"></i></span>` +
    `<span class="pct${low ? ' is-low' : ''}">${text}</span>` +
    `</div>`
  );
}

function columns(config: Config): string {
  return (
    `<colgroup><col class="col-company" /><col />` +
    `<col class="col-num" /><col class="col-num" />` +
    `${config.showNotDone ? '<col class="col-num" />' : ''}</colgroup>`
  );
}

function head(config: Config): string {
  return (
    `<thead><tr>` +
    `<th scope="col">产品公司</th>` +
    `<th scope="col">完成率（已完成 / 总数）</th>` +
    `<th scope="col" class="num">已完成</th>` +
    `<th scope="col" class="num">总数</th>` +
    `${config.showNotDone ? '<th scope="col" class="num">未完成</th>' : ''}` +
    `</tr></thead>`
  );
}

function stageTable(config: Config, result: PivotResult, stageIndex: number, fields: Field[]): string {
  const stat = result.totals[stageIndex]!;
  const title = escapeHTML(stat.stage.name);
  const subtitle = escapeHTML(fieldName(fields, stat.stage.statusFieldId));
  const others = stat.others.length
    ? `未完成明细：${stat.others.map(([name, count]) => `${escapeHTML(name)} ${count}`).join(' · ')}`
    : '';

  const body = result.companies
    .map(company => {
      const cell = company.cells[stageIndex]!;
      const low = config.lowRateEnabled && cell.rate !== null && cell.rate * 100 < config.lowRateThreshold;
      return (
        `<tr${low ? ' class="low"' : ''}>` +
        `<th scope="row" title="${escapeHTML(company.company)}">${escapeHTML(company.company)}</th>` +
        `<td class="rate-cell">${bar(cell, config, company.company)}</td>` +
        `<td class="num">${cell.done}</td>` +
        `<td class="num">${cell.total}</td>` +
        `${config.showNotDone ? `<td class="num">${cell.notDone}</td>` : ''}` +
        `</tr>`
      );
    })
    .join('');

  const totalRow = config.showTotalRow
    ? `<tfoot><tr class="total">` +
      `<th scope="row">合计</th>` +
      `<td class="rate-cell">${bar(stat, config, '合计')}</td>` +
      `<td class="num">${stat.done}</td>` +
      `<td class="num">${stat.total}</td>` +
      `${config.showNotDone ? `<td class="num">${stat.notDone}</td>` : ''}` +
      `</tr></tfoot>`
    : '';

  return (
    `<section class="stage" data-stage="${stat.stage.id}">` +
    `<header class="stage-head"><h2>${title}</h2>` +
    `<span class="stage-sub">状态字段：${subtitle} · 状态为空 ${stat.empty} 条</span></header>` +
    `${others ? `<p class="others">${others}</p>` : ''}` +
    `<div class="scroll"><table class="grid">${columns(config)}${head(config)}` +
    `<tbody>${body || `<tr><td class="empty" colspan="${config.showNotDone ? 5 : 4}">暂无数据</td></tr>`}</tbody>` +
    `${totalRow}</table></div>` +
    `</section>`
  );
}

function kpi(stat: StageStat, config: Config): string {
  const low = config.lowRateEnabled && stat.rate !== null && stat.rate * 100 < config.lowRateThreshold;
  return (
    `<div class="kpi${low ? ' is-low' : ''}">` +
    `<span class="kpi-name">${escapeHTML(stat.stage.name)}</span>` +
    `<strong class="kpi-rate">${formatRate(stat.rate, config.decimals)}</strong>` +
    `<span class="kpi-frac">${stat.done} / ${stat.total} 已完成</span>` +
    `<span class="track${low ? ' is-low' : ''}"><i style="width:${percent(stat.rate).toFixed(2)}%"></i></span>` +
    `</div>`
  );
}

function issueKpi(stat: IssueStageStat, config: Config): string {
  const low = config.lowRateEnabled && stat.rate !== null && stat.rate * 100 < config.lowRateThreshold;
  return (
    `<div class="kpi${low ? ' is-low' : ''}">` +
    `<span class="kpi-name">${escapeHTML(stat.name)}</span>` +
    `<strong class="kpi-rate">${formatRate(stat.rate, config.decimals)}</strong>` +
    `<span class="kpi-frac">${stat.total ? `${stat.closed} / ${stat.total} 已关闭` : '暂无问题'}</span>` +
    `<span class="track${low ? ' is-low' : ''}"><i style="width:${percent(stat.rate).toFixed(2)}%"></i></span>` +
    `</div>`
  );
}

function issueStageTable(
  config: Config,
  view: IssueView,
  stageIndex: number,
): string {
  const stat = view.result.stages[stageIndex]!;
  const body = view.result.companies
    .map(company => {
      const cell = company.cells[stageIndex]!;
      const low = config.lowRateEnabled && cell.rate !== null && cell.rate * 100 < config.lowRateThreshold;
      return (
        `<tr${low ? ' class="low"' : ''}>` +
        `<th scope="row" title="${escapeHTML(company.company)}">${escapeHTML(company.company)}</th>` +
        `<td class="rate-cell">${bar(cell, config, company.company, '关闭率')}</td>` +
        `<td class="num">${cell.closed}</td>` +
        `<td class="num">${cell.total}</td>` +
        `${config.showNotDone ? `<td class="num">${cell.open}</td>` : ''}` +
        `</tr>`
      );
    })
    .join('');

  const totalRow = config.showTotalRow
    ? `<tfoot><tr class="total">` +
      `<th scope="row">合计</th>` +
      `<td class="rate-cell">${bar(view.result.totals[stageIndex]!, config, '合计', '关闭率')}</td>` +
      `<td class="num">${stat.closed}</td>` +
      `<td class="num">${stat.total}</td>` +
      `${config.showNotDone ? `<td class="num">${stat.open}</td>` : ''}` +
      `</tr></tfoot>`
    : '';

  return (
    `<section class="stage" data-stage="${escapeHTML(stat.name)}">` +
    `<header class="stage-head"><h2>${escapeHTML(stat.name)}</h2>` +
    `<span class="stage-sub">问题 ${stat.total} 条 · 已关闭 ${stat.closed} 条</span></header>` +
    `<div class="scroll"><table class="grid">` +
    `<colgroup><col class="col-company" /><col /><col class="col-num" /><col class="col-num" />` +
    `${config.showNotDone ? '<col class="col-num" />' : ''}</colgroup>` +
    `<thead><tr>` +
    `<th scope="col">产品公司</th>` +
    `<th scope="col">关闭率（已关闭 / 问题数）</th>` +
    `<th scope="col" class="num">已关闭</th>` +
    `<th scope="col" class="num">问题数</th>` +
    `${config.showNotDone ? '<th scope="col" class="num">未关闭</th>' : ''}` +
    `</tr></thead>` +
    `<tbody>${body || `<tr><td class="empty" colspan="${config.showNotDone ? 5 : 4}">暂无问题数据</td></tr>`}</tbody>` +
    `${totalRow}</table></div>` +
    `</section>`
  );
}

function issueMeta(view: IssueView): string {
  const notes: string[] = [];
  if (view.result.noCompany) notes.push(`未关联公司 ${view.result.noCompany} 条`);
  if (view.result.noStage) notes.push(`未匹配阶段 ${view.result.noStage} 条`);
  return (
    `问题表：${escapeHTML(view.tableName)} · ${view.result.recordCount} 条问题` +
    (notes.length ? ` · ${escapeHTML(notes.join(' · '))}` : '')
  );
}

export function renderCockpit(
  config: Config,
  result: PivotResult,
  fields: Field[],
  tableName: string,
  editable = true,
  metric: Metric = 'completion',
  issue: IssueView | null = null,
  issueError = '',
): string {
  const seg = issue
    ? `<div class="seg" role="tablist" aria-label="统计口径">` +
      `<button type="button" role="tab" aria-selected="${metric === 'completion'}" ` +
      `class="${metric === 'completion' ? 'on' : ''}" data-action="metric" data-metric="completion">完成率</button>` +
      `<button type="button" role="tab" aria-selected="${metric === 'closure'}" ` +
      `class="${metric === 'closure' ? 'on' : ''}" data-action="metric" data-metric="closure">问题关闭率</button>` +
      `</div>`
    : '';
  const tools =
    `<div class="tools">` +
    seg +
    `<button type="button" class="ghost" data-action="refresh">刷新</button>` +
    `<button type="button" class="ghost" data-action="export">导出 CSV</button>` +
    `${editable ? '<button type="button" class="ghost" data-action="edit">配置</button>' : ''}` +
    `</div>`;
  const issueWarn = issueError
    ? `<p class="warn">问题关闭率暂不可用：${escapeHTML(issueError)}</p>`
    : '';

  if (metric === 'closure' && issue) {
    return (
      `<div class="cockpit">` +
      `<header class="cockpit-head"><div class="titles">` +
      `<h1>${escapeHTML(config.title)}</h1>` +
      `<p class="meta">${issueMeta(issue)}</p>` +
      `</div>${tools}</header>` +
      issueWarn +
      `<section class="kpis">${issue.result.stages.map(stat => issueKpi(stat, config)).join('')}</section>` +
      `<div class="stages">${issue.result.stages
        .map((_, index) => issueStageTable(config, issue, index))
        .join('')}</div>` +
      `<footer class="foot"><span>口径：关闭率 = 已关闭 / 问题总数；已关闭 = 关闭状态命中「${escapeHTML(
        config.issue.closedValues.join(' / '),
      )}」。插件直接读问题表全量数据，不跟随仪表盘外层筛选。</span>` +
      `<span>数据更新于 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}</span></footer>` +
      `</div>`
    );
  }

  const doneValues = [...new Set(config.stages.flatMap(stage => stage.doneValues))];

  return (
    `<div class="cockpit">` +
    `<header class="cockpit-head"><div class="titles">` +
    `<h1>${escapeHTML(config.title)}</h1>` +
    `<p class="meta">${escapeHTML(tableName)} · ${result.recordCount} 条记录 · ${escapeHTML(BASIS_TEXT[config.basis])}</p>` +
    `</div>${tools}</header>` +
    issueWarn +
    `<section class="kpis">${result.totals.map(stat => kpi(stat, config)).join('')}</section>` +
    `<div class="stages">` +
    result.stages.map((_, index) => stageTable(config, result, index, fields)).join('') +
    `</div>` +
    `<footer class="foot"><span>口径：已完成 = 状态值命中「${escapeHTML(doneValues.join(' / '))}」；其余非空状态算未完成。` +
    `插件直接读全表，不跟随仪表盘外层筛选。</span>` +
    `<span>数据更新于 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}</span></footer>` +
    `</div>`
  );
}

export function renderConfigForm(
  config: Config,
  tables: { id: string; name: string }[],
  fields: Field[],
  errors: string[],
  message: string,
  busy: boolean,
  issueFields: Field[] = [],
  issueTableName = '',
): string {
  const tableOptions = tables
    .map(
      table =>
        `<option value="${escapeHTML(table.id)}"${table.id === config.tableId ? ' selected' : ''}>${escapeHTML(table.name)}</option>`,
    )
    .join('');

  const fieldOptions = (list: Field[], selected: string, filter?: (field: Field) => boolean) =>
    `<option value="">请选择…</option>` +
    list
      .filter(field => (filter ? filter(field) : true))
      .map(
        field =>
          `<option value="${escapeHTML(field.id)}"${field.id === selected ? ' selected' : ''}>${escapeHTML(field.name)}</option>`,
      )
      .join('');

  const stageRows = config.stages
    .map(
      (stage, index) =>
        `<div class="stage-row">` +
        `<label class="lbl">阶段 ${index + 1}` +
        `<input type="text" data-role="stage-name" data-index="${index}" value="${escapeHTML(stage.name)}" maxlength="24" />` +
        `</label>` +
        `<label class="lbl wide">完成状态字段` +
        `<select data-role="stage-field" data-index="${index}">${fieldOptions(fields, stage.statusFieldId, field => !field.numeric)}</select>` +
        `</label>` +
        `<label class="lbl">已完成状态值（逗号分隔）` +
        `<input type="text" data-role="stage-done" data-index="${index}" value="${escapeHTML(stage.doneValues.join(','))}" />` +
        `</label>` +
      `</div>`,
    )
    .join('');

  const issueTables = tables
    .map(
      table =>
        `<option value="${escapeHTML(table.id)}"${table.id === config.issue.tableId ? ' selected' : ''}>${escapeHTML(table.name)}</option>`,
    )
    .join('');

  const issueStageRows = config.issue.stages
    .map(
      (rule, index) =>
        `<div class="stage-row">` +
        `<label class="lbl">阶段 ${index + 1}` +
        `<input type="text" data-role="issue-stage-name" data-index="${index}" value="${escapeHTML(rule.name)}" maxlength="24" />` +
        `</label>` +
        `<label class="lbl wide">问题表阶段取值（逗号分隔）` +
        `<input type="text" data-role="issue-stage-match" data-index="${index}" value="${escapeHTML(rule.match.join(','))}" />` +
        `</label>` +
        `</div>`,
    )
    .join('');

  const issueSection =
    `<label class="check"><input type="checkbox" data-role="issue-enabled"${config.issue.enabled ? ' checked' : ''} />启用问题关闭率视图（按阶段统计问题已关闭 / 问题总数）</label>` +
    (config.issue.enabled
      ? `<div class="grid-form">` +
      `<label class="lbl wide">问题汇总表<select data-role="issue-table"><option value="">请选择…</option>${issueTables}</select>` +
      `${issueTableName ? `<span class="sub">${escapeHTML(issueTableName)}</span>` : ''}</label>` +
      `<label class="lbl wide">阶段字段<select data-role="issue-stage">${fieldOptions(issueFields, config.issue.stageFieldId, field => !field.numeric)}</select></label>` +
      `<label class="lbl wide">产品公司字段（留空则按货号关联）<select data-role="issue-company">${fieldOptions(issueFields, config.issue.companyFieldId)}</select></label>` +
      `<label class="lbl">关闭状态字段<select data-role="issue-closed">${fieldOptions(issueFields, config.issue.closedFieldId)}</select></label>` +
      `<label class="lbl wide">已关闭状态值（逗号分隔）` +
      `<input type="text" data-role="issue-closed-values" value="${escapeHTML(config.issue.closedValues.join(','))}" />` +
      `</label>` +
      (!config.issue.companyFieldId
        ? `<label class="lbl">问题表货号<select data-role="issue-key">${fieldOptions(issueFields, config.issue.keyFieldId)}</select></label>` +
          `<label class="lbl">产品表货号<select data-role="product-key">${fieldOptions(fields, config.issue.productKeyFieldId)}</select></label>`
        : '') +
      `</div>` +
      `<h3>阶段映射（固定四个阶段）</h3>` +
      issueStageRows +
      `<p class="hint">左边是展示名，右边填问题表「评审阶段」里对应的取值（可多个别名，逗号分隔）。没有匹配到的问题会提示在标题下方。</p>`
      : '');

  return (
    `<div class="panel">` +
    `<h1>驾驶舱配置</h1>` +
    `<p class="hint">透视「内销新品规划」类数据表的四个阶段完成率，按产品公司拆表展示。飞书仪表盘插件读全表数据，不受外层筛选影响。</p>` +
    `${errors.length ? `<ul class="errors">${errors.map(error => `<li>${escapeHTML(error)}</li>`).join('')}</ul>` : ''}` +
    `${message ? `<p class="message">${escapeHTML(message)}</p>` : ''}` +
    `<div class="grid-form">` +
    `<label class="lbl wide">数据表<select data-role="table">${tableOptions || '<option value="">（没有可选表）</option>'}</select></label>` +
    `<label class="lbl wide">产品公司字段<select data-role="company">${fieldOptions(fields, config.companyFieldId, field => !field.numeric)}</select></label>` +
    `<label class="lbl wide">标题<input type="text" data-role="title" value="${escapeHTML(config.title)}" maxlength="40" /></label>` +
    `</div>` +
    `<h2>四个阶段</h2>` +
    stageRows +
    `<h2>统计口径</h2>` +
    `<div class="grid-form">` +
    `<label class="lbl wide">分母` +
    `<select data-role="basis">` +
    `<option value="all"${config.basis === 'all' ? ' selected' : ''}>全部项目（状态为空算未完成）</option>` +
    `<option value="statusOnly"${config.basis === 'statusOnly' ? ' selected' : ''}>仅状态非空的项目</option>` +
    `</select></label>` +
    `<label class="lbl">公司排序` +
    `<select data-role="sort">` +
    `<option value="total"${config.sortBy === 'total' ? ' selected' : ''}>按项目数</option>` +
    `<option value="name"${config.sortBy === 'name' ? ' selected' : ''}>按名称</option>` +
    `<option value="rate"${config.sortBy === 'rate' ? ' selected' : ''}>按完成率</option>` +
    `</select></label>` +
    `<label class="lbl">百分比小数位` +
    `<select data-role="decimals">` +
    `<option value="0"${config.decimals === 0 ? ' selected' : ''}>0</option>` +
    `<option value="1"${config.decimals === 1 ? ' selected' : ''}>1</option>` +
    `<option value="2"${config.decimals === 2 ? ' selected' : ''}>2</option>` +
    `</select></label>` +
    `<label class="lbl">低完成率标红阈值(%)` +
    `<input type="number" data-role="threshold" min="0" max="100" step="1" value="${config.lowRateThreshold}" />` +
    `</label>` +
    `<label class="check"><input type="checkbox" data-role="showNotDone"${config.showNotDone ? ' checked' : ''} />显示「未完成」列</label>` +
    `<label class="check"><input type="checkbox" data-role="showTotal"${config.showTotalRow ? ' checked' : ''} />显示合计行</label>` +
    `<label class="check"><input type="checkbox" data-role="lowRate"${config.lowRateEnabled ? ' checked' : ''} />启用低完成率标红</label>` +
    `</div>` +
    `<h2>问题关闭率</h2>` +
    issueSection +
    `<div class="actions">` +
    `<button type="button" data-action="save"${busy ? ' disabled' : ''}>${busy ? '保存中…' : '保存并预览'}</button>` +
    `<button type="button" class="ghost" data-action="cancel">取消</button>` +
    `</div></div>`
  );
}

export function buildCSV(
  config: Config,
  result: PivotResult,
  metric: Metric = 'completion',
  issue: IssueView | null = null,
): string {
  if (metric === 'closure' && issue) {
    const header = ['阶段', '产品公司', '已关闭', '问题数', '关闭率', '未关闭'];
    const lines: string[] = [header.join(',')];
    issue.result.stages.forEach((stat, index) => {
      lines.push(
        [
          csvCell(stat.name),
          '合计',
          String(stat.closed),
          String(stat.total),
          formatRate(stat.rate, config.decimals),
          String(stat.open),
        ].join(','),
      );
      for (const company of issue.result.companies) {
        const cell = company.cells[index]!;
        lines.push(
          [
            csvCell(stat.name),
            csvCell(company.company),
            String(cell.closed),
            String(cell.total),
            formatRate(cell.rate, config.decimals),
            String(cell.open),
          ].join(','),
        );
      }
    });
    return lines.join('\r\n');
  }
  const header = ['阶段', '产品公司', '已完成', '总数', '完成率', '未完成', '状态为空'];
  const lines: string[] = [header.join(',')];
  result.stages.forEach((_, index) => {
    const stat = result.totals[index]!;
    lines.push(
      [
        csvCell(stat.stage.name),
        '合计',
        String(stat.done),
        String(stat.total),
        formatRate(stat.rate, config.decimals),
        String(stat.notDone),
        String(stat.empty),
      ].join(','),
    );
    for (const company of result.companies) {
      const cell = company.cells[index]!;
      lines.push(
        [
          csvCell(stat.stage.name),
          csvCell(company.company),
          String(cell.done),
          String(cell.total),
          formatRate(cell.rate, config.decimals),
          String(cell.notDone),
          String(cell.empty),
        ].join(','),
      );
    }
  });
  return lines.join('\r\n');
}

function csvCell(value: string): string {
  // 以 = + - @ 开头的文本会被 Excel 当公式执行，前置单引号。
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
