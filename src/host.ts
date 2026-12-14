import { defaultConfig, hydrateConfig, type Config, type TableMeta } from './model.ts';
import { readFields, readRecords, type RecordItem, type ReadableTable } from './records.ts';

type SDK = typeof import('@lark-base-open/js-sdk');

let sdk: SDK;
const tables = new Map<string, Promise<ReadableTable & Record<string, unknown>>>();

export const isFeishu =
  window.parent !== window || new URLSearchParams(location.search).get('mode') === 'feishu';

function tableById(id: string) {
  let promise = tables.get(id);
  if (!promise) {
    const created = sdk.bitable.base.getTableById(id).catch((error: unknown) => {
      tables.delete(id);
      throw error;
    });
    promise = created as unknown as Promise<ReadableTable & Record<string, unknown>>;
    tables.set(id, promise);
  }
  return promise;
}

export interface Connected {
  config: Config;
  tables: TableMeta[];
  creating: boolean;
  saved: boolean;
  viewing: boolean;
}

export async function connect(): Promise<Connected> {
  sdk = await import('@lark-base-open/js-sdk');
  const { dashboard, base } = sdk.bitable;
  const creating = dashboard.state === 'Create';
  // 查看态没有建表权限，getTableMetaList 可能被拒绝；配置里已有表 id，直接读表。
  const viewing = dashboard.state === 'View' || dashboard.state === 'FullScreen';
  // 创建阶段还没有组件配置，此时调用 getConfig 会报错。
  const raw = creating ? undefined : (await dashboard.getConfig()).customConfig?.stageCockpit;
  const config = raw ? hydrateConfig(raw) : defaultConfig();
  const metas = viewing ? [] : (((await base.getTableMetaList()) ?? []) as TableMeta[]);
  if (!config.tableId && metas.length) {
    // 这张表就是插件的主场景，默认替用户选好，少一步手工配置。
    const preferred = metas.find(table => table.name.includes('内销新品规划')) ?? metas[0]!;
    config.tableId = preferred.id;
  }
  return { config, tables: metas, creating, saved: !!raw, viewing };
}

export async function readFieldList(tableId: string): Promise<Awaited<ReturnType<typeof readFields>>> {
  const table = await tableById(tableId);
  return readFields(table);
}

export async function readTable(
  tableId: string,
  signal: AbortSignal,
  progress: (count: number) => void,
): Promise<{ fields: Awaited<ReturnType<typeof readFields>>; records: RecordItem[] }> {
  const table = await tableById(tableId);
  signal.throwIfAborted();
  const fields = await readFields(table);
  const records = await readRecords(table, signal, progress);
  return { fields, records };
}

export async function saveConfig(config: Config): Promise<void> {
  const success = await sdk.bitable.dashboard.saveConfig({
    // 只声明一个「产品公司」分组作为数据依赖，四个阶段都在完整记录上各自统计。
    dataConditions: [
      {
        tableId: config.tableId,
        dataRange: { type: sdk.SourceType.ALL },
        groups: [
          {
            fieldId: config.companyFieldId,
            mode: sdk.GroupMode.INTEGRATED,
            sort: { sortType: sdk.DATA_SOURCE_SORT_TYPE.VIEW },
          },
        ],
        series: 'COUNTA',
      },
    ],
    customConfig: { stageCockpit: structuredClone(config) },
  });
  if (!success) throw new Error('飞书未确认保存成功，请重试');
}

const stops = new Map<string, (() => void)[]>();

export async function watchTable(tableId: string, refresh: () => void): Promise<void> {
  if (!tableId) return;
  stops.get(tableId)?.forEach(stop => stop());
  stops.set(tableId, []);
  const table = await tableById(tableId);
  const bucket: (() => void)[] = [];
  for (const method of [
    'onRecordAdd',
    'onRecordDelete',
    'onRecordModify',
    'onFieldAdd',
    'onFieldDelete',
    'onFieldModify',
  ] as const) {
    try {
      const stop = (table as unknown as Record<string, (handler: () => void) => () => void>)[method]?.(refresh);
      if (stop) bucket.push(stop);
    } catch {
      // 单个事件订阅失败不影响手动刷新与 5 分钟定时刷新。
    }
  }
  stops.set(tableId, bucket);
}

export function subscribe(onData: () => void, onConfig: (config: Config) => void): () => void {
  const { dashboard } = sdk.bitable;
  const subs = [
    dashboard.onDataChange(onData),
    dashboard.onConfigChange(event => onConfig(hydrateConfig(event.data.customConfig?.stageCockpit))),
  ];
  const periodic = setInterval(
    () => {
      if (document.visibilityState !== 'hidden') onData();
    },
    5 * 60 * 1000,
  );
  return () => {
    subs.forEach(stop => stop());
    stops.forEach(list => list.forEach(stop => stop()));
    stops.clear();
    clearInterval(periodic);
  };
}

export async function syncTheme(): Promise<() => void> {
  const { dashboard } = sdk.bitable;
  const apply = (theme: Awaited<ReturnType<typeof dashboard.getTheme>>) => {
    document.documentElement.dataset.theme = theme.theme === 'DARK' ? 'dark' : 'light';
  };
  apply(await dashboard.getTheme());
  return dashboard.onThemeChange(event => apply(event.data));
}

export async function rendered(): Promise<void> {
  await sdk.bitable.dashboard.setRendered();
}
