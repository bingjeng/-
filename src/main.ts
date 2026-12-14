import './style.css';
import * as host from './host.ts';
import {
  autoFill,
  autoFillIssue,
  defaultConfig,
  suggestClosedValues,
  suggestDoneValues,
  validateConfig,
  validateIssueFields,
  type Config,
  type Field,
  type TableMeta,
} from './model.ts';
import { pivot, type PivotResult } from './pivot.ts';
import { buildCompanyLookup, pivotIssues, type IssuePivotResult } from './issue.ts';
import {
  buildCSV,
  escapeHTML,
  renderCockpit,
  renderConfigForm,
  type IssueView,
  type Metric,
} from './render.ts';
import type { DemoData } from './demo.ts';

type Phase = 'boot' | 'form' | 'cockpit' | 'fatal';

interface State {
  phase: Phase;
  config: Config;
  tables: TableMeta[];
  fields: Field[];
  tableName: string;
  creating: boolean;
  saved: boolean;
  editing: boolean;
  errors: string[];
  message: string;
  busy: boolean;
  result: PivotResult | null;
  progress: string;
  error: string;
  viewing: boolean;
  demo: boolean;
  demoData: DemoData | null;
  metric: Metric;
  issueFields: Field[];
  issueResult: IssuePivotResult | null;
  issueTableName: string;
  issueError: string;
}

const state: State = {
  phase: 'boot',
  config: defaultConfig(),
  tables: [],
  fields: [],
  tableName: '',
  creating: false,
  saved: false,
  editing: false,
  errors: [],
  message: '',
  busy: false,
  result: null,
  progress: '',
  error: '',
  viewing: false,
  demo: false,
  demoData: null,
  metric: 'completion',
  issueFields: [],
  issueResult: null,
  issueTableName: '',
  issueError: '',
};

const app = document.querySelector<HTMLDivElement>('#app');

let sequence = 0;
let controller: AbortController | null = null;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function render(): void {
  if (!app) return;
  switch (state.phase) {
    case 'boot':
      app.innerHTML =
        `<div class="boot"><span class="spinner"></span><p>正在连接飞书多维表格…</p>` +
        `${state.progress ? `<p class="hint">${escapeHTML(state.progress)}</p>` : ''}</div>`;
      return;
    case 'fatal':
      app.innerHTML =
        `<div class="panel"><h1>无法加载</h1><p class="fatal">${escapeHTML(state.error)}</p>` +
        `<div class="actions"><button type="button" data-action="retry">重试</button></div></div>`;
      return;
    case 'form':
      app.innerHTML = renderConfigForm(
        state.config,
        state.tables,
        state.fields,
        state.errors,
        state.message,
        state.busy,
        state.issueFields,
        state.issueTableName,
      );
      return;
    case 'cockpit':
      if (!state.result) {
        app.innerHTML =
          `<div class="boot"><span class="spinner"></span><p>正在统计四个阶段的完成率…</p>` +
          `${state.progress ? `<p class="hint">${escapeHTML(state.progress)}</p>` : ''}</div>`;
        return;
      }
      app.innerHTML = renderCockpit(
        state.config,
        state.result,
        state.fields,
        state.tableName,
        !state.viewing,
        state.metric,
        issueView(),
        state.issueError,
      );
      return;
    default:
      return;
  }
}

function issueView(): IssueView | null {
  if (!state.issueResult) return null;
  return { tableName: state.issueTableName, result: state.issueResult };
}

async function refreshFields(): Promise<void> {
  if (!state.config.tableId) {
    state.fields = [];
    return;
  }
  state.fields = await host.readFieldList(state.config.tableId);
  state.config = autoFill(state.config, state.fields);
}

async function refreshIssueFields(): Promise<void> {
  if (!state.config.issue.tableId) {
    state.issueFields = [];
    return;
  }
  state.issueFields = await host.readFieldList(state.config.issue.tableId);
  state.config.issue = autoFillIssue(state.config.issue, state.issueFields);
  state.issueTableName = state.tables.find(table => table.id === state.config.issue.tableId)?.name ?? '';
}

async function load(): Promise<void> {
  if (state.demo && state.demoData) {
    // 演示模式不连飞书，直接用内存里的合成数据重算。
    state.tableName = state.demoData.tableName;
    state.fields = state.demoData.fields;
    state.result = pivot(state.demoData.records, state.config);
    render();
    return;
  }
  if (!state.config.tableId) {
    state.phase = 'form';
    render();
    return;
  }
  const id = ++sequence;
  controller?.abort();
  const current = new AbortController();
  controller = current;

  state.phase = 'cockpit';
  state.result = null;
  state.progress = '正在读取记录…';
  render();

  try {
    const { fields, records } = await host.readTable(state.config.tableId, current.signal, count => {
      state.progress = `已读取 ${count} 条记录…`;
      if (!state.result) render();
    });
    if (id !== sequence) return;

    state.fields = fields;
    state.tableName = state.tables.find(table => table.id === state.config.tableId)?.name ?? '';
    const errors = validateConfig(state.config, fields);
    if (errors.length) {
      state.errors = errors;
      state.message = '字段有变化，请重新确认配置。';
      state.editing = true;
      state.phase = 'form';
      render();
      return;
    }
    const mainResult = pivot(records, state.config);
    state.result = mainResult;
    state.issueResult = null;
    state.issueError = '';
    render();

    if (state.config.issue.enabled) {
      const issueConfig = state.config.issue;
      if (!issueConfig.tableId) {
        state.issueError = '请选择问题汇总表';
      } else {
        try {
          if (!state.issueFields.length) await refreshIssueFields();
          const issueErrors = validateIssueFields(state.config.issue, state.issueFields);
          if (issueErrors.length) {
            state.issueError = issueErrors[0]!;
          } else {
            state.progress = '正在读取问题表…';
            const { records: issueRecords } = await host.readTable(
              state.config.issue.tableId,
              current.signal,
              count => {
                state.progress = `已读取 ${count} 条问题…`;
              },
            );
            const lookup = buildCompanyLookup(
              records,
              state.config.issue.productKeyFieldId,
              state.config.companyFieldId,
            );
            state.issueResult = pivotIssues(
              issueRecords,
              state.config.issue,
              mainResult.companies.map(company => company.company),
              lookup,
            );
            state.issueTableName =
              state.tables.find(table => table.id === state.config.issue.tableId)?.name ?? '问题表';
          }
        } catch (error) {
          if (current.signal.aborted) return;
          state.issueError = message(error);
        }
      }
    }
    render();
    await host.rendered();
  } catch (error) {
    if (current.signal.aborted) return;
    state.phase = 'fatal';
    state.error = message(error);
    render();
  }
}

async function saveForm(): Promise<void> {
  if (state.demo) {
    state.message = '演示模式只用于本地预览样式，配置不会保存到飞书。';
    render();
    return;
  }
  const errors = validateConfig(state.config, state.fields);
  if (state.config.issue.enabled && state.config.issue.tableId && !state.issueFields.length) {
    try {
      await refreshIssueFields();
    } catch (error) {
      errors.push(message(error));
    }
  }
  errors.push(...validateIssueFields(state.config.issue, state.issueFields));
  state.errors = errors;
  if (errors.length) {
    render();
    return;
  }
  state.busy = true;
  state.message = '';
  render();
  try {
    await host.saveConfig(state.config);
    state.saved = true;
    state.creating = false;
    state.editing = false;
    state.busy = false;
    document.title = state.config.title;
    await host.watchTable(state.config.tableId, () => {
      void load();
    });
    if (state.config.issue.enabled && state.config.issue.tableId) {
      await host.watchTable(state.config.issue.tableId, () => {
        void load();
      });
    }
    await load();
  } catch (error) {
    state.busy = false;
    state.errors = [message(error)];
    render();
  }
}

async function openForm(): Promise<void> {
  state.editing = true;
  state.phase = 'form';
  state.errors = [];
  state.message = '';
  try {
    if (!state.fields.length) await refreshFields();
    if (state.config.issue.enabled && state.config.issue.tableId && !state.issueFields.length) {
      await refreshIssueFields();
    }
  } catch (error) {
    state.message = message(error);
  }
  render();
}

function cancel(): void {
  if (!state.saved) {
    state.message = '还没有保存过配置，请先选择字段并保存。';
    render();
    return;
  }
  state.editing = false;
  state.phase = 'cockpit';
  state.errors = [];
  render();
}

function exportCSV(): void {
  if (!state.result) return;
  const csv = buildCSV(state.config, state.result, state.metric, issueView());
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${state.config.title}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function boot(): Promise<void> {
  state.phase = 'boot';
  state.progress = '';
  render();
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('demo') === '1') {
    // 本地预览：pnpm dev 后打开 /?demo=1，生产构建不含这段数据。
    const { demoData } = await import('./demo.ts');
    const demo = demoData();
    state.demo = true;
    state.demoData = demo;
    state.config = demo.config;
    state.tables = demo.tables;
    state.fields = demo.fields;
    state.tableName = demo.tableName;
    state.saved = true;
    document.title = demo.config.title;
    state.result = pivot(demo.records, demo.config);
    state.issueFields = demo.issue.fields;
    state.issueTableName = demo.issue.tableName;
    state.issueResult = pivotIssues(
      demo.issue.records,
      demo.issue.config,
      state.result.companies.map(company => company.company),
      new Map(),
    );
    state.phase = 'cockpit';
    render();
    return;
  }
  if (!host.isFeishu) {
    state.phase = 'fatal';
    state.error = '请在飞书多维表格的仪表盘中打开本插件：独立浏览器页面无法连接飞书数据。';
    render();
    return;
  }
  try {
    const info = await host.connect();
    state.config = info.config;
    state.tables = info.tables;
    state.creating = info.creating;
    state.saved = info.saved;
    state.viewing = info.viewing;
    document.title = info.config.title;
    await refreshFields();
    if (info.creating || !info.saved) {
      state.editing = true;
      state.phase = 'form';
      render();
      return;
    }
    await load();
    // 查看态没有配置面板，也要跟随表的增删改实时刷新。
    await host.watchTable(state.config.tableId, () => {
      void load();
    });
    if (state.config.issue.enabled && state.config.issue.tableId) {
      await host.watchTable(state.config.issue.tableId, () => {
        void load();
      });
    }
    host.subscribe(
      () => {
        void load();
      },
      config => {
        state.config = config;
        void load();
      },
    );
    await host.syncTheme();
  } catch (error) {
    state.phase = 'fatal';
    state.error = message(error);
    render();
  }
}

function onClick(event: Event): void {
  const element = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!element) return;
  switch (element.dataset.action) {
    case 'save':
      void saveForm();
      break;
    case 'cancel':
      cancel();
      break;
    case 'refresh':
      void load();
      break;
    case 'export':
      exportCSV();
      break;
    case 'edit':
      void openForm();
      break;
    case 'metric': {
      const metric = element.dataset.metric;
      if (metric === 'closure' && !state.issueResult) return;
      state.metric = metric === 'closure' ? 'closure' : 'completion';
      render();
      break;
    }
    case 'retry':
      void boot();
      break;
    default:
      break;
  }
}

async function onChange(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement;
  const role = target.dataset.role;
  if (!role) return;
  const value = target.value;

  switch (role) {
    case 'table': {
      if (state.config.tableId === value) return;
      state.config = {
        ...state.config,
        tableId: value,
        companyFieldId: '',
        issue: { ...state.config.issue, productKeyFieldId: '' },
      };
      state.config.stages = state.config.stages.map(stage => ({ ...stage, statusFieldId: '' }));
      state.message = '正在读取字段…';
      render();
      await refreshFields();
      state.message = '';
      render();
      return;
    }
    case 'company':
      state.config.companyFieldId = value;
      break;
    case 'issue-enabled': {
      state.config.issue.enabled = target.checked;
      if (target.checked) {
        if (!state.config.issue.tableId) {
          const preferred = state.tables.find(table => /问题/.test(table.name));
          if (preferred) state.config.issue.tableId = preferred.id;
        }
        if (state.config.issue.tableId) {
          state.message = '正在读取问题表字段…';
          render();
          try {
            await refreshIssueFields();
          } catch (error) {
            state.errors = [message(error)];
          }
          state.message = '';
        }
      } else {
        state.issueResult = null;
        state.issueError = '';
        if (state.metric === 'closure') state.metric = 'completion';
      }
      break;
    }
    case 'issue-table': {
      if (state.config.issue.tableId === value) return;
      state.config.issue = {
        ...state.config.issue,
        tableId: value,
        stageFieldId: '',
        companyFieldId: '',
        closedFieldId: '',
        keyFieldId: '',
      };
      state.issueFields = [];
      state.issueTableName = state.tables.find(table => table.id === value)?.name ?? '';
      if (value) {
        state.message = '正在读取问题表字段…';
        render();
        try {
          await refreshIssueFields();
        } catch (error) {
          state.errors = [message(error)];
        }
        state.message = '';
      }
      break;
    }
    case 'issue-stage':
      state.config.issue.stageFieldId = value;
      break;
    case 'issue-company':
      state.config.issue.companyFieldId = value;
      break;
    case 'issue-closed':
      state.config.issue.closedFieldId = value;
      state.config.issue.closedValues = suggestClosedValues(
        state.issueFields.find(field => field.id === value),
      );
      break;
    case 'issue-key':
      state.config.issue.keyFieldId = value;
      break;
    case 'product-key':
      state.config.issue.productKeyFieldId = value;
      break;
    case 'stage-field': {
      const index = Number(target.dataset.index);
      const stage = state.config.stages[index];
      if (!stage) return;
      stage.statusFieldId = value;
      stage.doneValues = suggestDoneValues(state.fields.find(field => field.id === value));
      // 重绘，让「已完成状态值」输入框显示自动推导出的选项。
      render();
      return;
    }
    case 'basis':
      state.config.basis = value === 'statusOnly' ? 'statusOnly' : 'all';
      break;
    case 'sort':
      state.config.sortBy = value === 'name' || value === 'rate' ? value : 'total';
      break;
    case 'decimals':
      state.config.decimals = value === '0' ? 0 : value === '2' ? 2 : 1;
      break;
    case 'showNotDone':
      state.config.showNotDone = target.checked;
      break;
    case 'showTotal':
      state.config.showTotalRow = target.checked;
      break;
    case 'lowRate':
      state.config.lowRateEnabled = target.checked;
      break;
    default:
      break;
  }
  render();
}

function onInput(event: Event): void {
  const target = event.target as HTMLInputElement;
  const role = target.dataset.role;
  if (!role) return;
  const value = target.value;
  switch (role) {
    case 'title':
      state.config.title = value;
      break;
    case 'stage-name': {
      const stage = state.config.stages[Number(target.dataset.index)];
      if (stage) stage.name = value;
      break;
    }
    case 'stage-done': {
      const stage = state.config.stages[Number(target.dataset.index)];
      if (stage) {
        stage.doneValues = value
          .split(/[,，;；]/)
          .map(item => item.trim())
          .filter(Boolean);
      }
      break;
    }
    case 'threshold': {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) state.config.lowRateThreshold = Math.min(100, Math.max(0, Math.round(parsed)));
      break;
    }
    case 'issue-closed-values': {
      state.config.issue.closedValues = value
        .split(/[,，;；]/)
        .map(item => item.trim())
        .filter(Boolean);
      break;
    }
    case 'issue-stage-name': {
      const rule = state.config.issue.stages[Number(target.dataset.index)];
      if (rule) rule.name = value;
      break;
    }
    case 'issue-stage-match': {
      const rule = state.config.issue.stages[Number(target.dataset.index)];
      if (rule) {
        rule.match = value
          .split(/[,，;；]/)
          .map(item => item.trim())
          .filter(Boolean);
      }
      break;
    }
    default:
      break;
  }
}

app?.addEventListener('click', onClick);
app?.addEventListener('change', event => {
  void onChange(event);
});
app?.addEventListener('input', onInput);

void boot();
