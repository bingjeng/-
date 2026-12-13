export interface TableMeta {
  id: string;
  name: string;
}

export interface Field {
  id: string;
  name: string;
  numeric: boolean;
  singleSelect: boolean;
  options: string[];
}

export type StageId = 'define' | 'plan' | 'first' | 'final';

export const STAGE_IDS = ['define', 'plan', 'first', 'final'] as const;

export interface Stage {
  id: StageId;
  /** 展示名，可在配置面板里改。 */
  name: string;
  /** 该阶段对应的「…完成状态」字段 id。 */
  statusFieldId: string;
  /** 视为「已完成」的状态值；其余非空状态算未完成。 */
  doneValues: string[];
}

export type Basis = 'all' | 'statusOnly';
export type SortBy = 'total' | 'name' | 'rate';

export interface Config {
  schemaVersion: 1;
  title: string;
  tableId: string;
  companyFieldId: string;
  stages: Stage[];
  /** 分母口径：全部记录 / 仅状态非空记录。 */
  basis: Basis;
  sortBy: SortBy;
  decimals: 0 | 1 | 2;
  showNotDone: boolean;
  showTotalRow: boolean;
  lowRateEnabled: boolean;
  /** 低于该百分比的条形标红，0–100。 */
  lowRateThreshold: number;
}

export const STAGE_NAMES: Record<StageId, string> = {
  define: '产品定义',
  plan: '设计策划',
  first: '首板体验',
  final: '终样体验',
};

export const DEFAULT_DONE_VALUES = ['已完成', '已延期完成'];

export const BASIS_TEXT: Record<Basis, string> = {
  all: '全部项目为分母，状态为空按未完成计',
  statusOnly: '仅状态非空的项目计入分母',
};

const STAGE_PATTERN: Record<StageId, RegExp> = {
  define: /^产品定义/,
  plan: /^设计策划/,
  first: /^(首板|手板)/,
  final: /^终样/,
};

const STATUS_SUFFIX = /(完成状态|节点状态|状态)$/;

export function defaultConfig(): Config {
  return {
    schemaVersion: 1,
    title: '新品开发阶段完成率驾驶舱',
    tableId: '',
    companyFieldId: '',
    stages: STAGE_IDS.map(id => ({
      id,
      name: STAGE_NAMES[id],
      statusFieldId: '',
      doneValues: [...DEFAULT_DONE_VALUES],
    })),
    basis: 'all',
    sortBy: 'total',
    decimals: 1,
    showNotDone: true,
    showTotalRow: true,
    lowRateEnabled: true,
    lowRateThreshold: 30,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function stringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const list = value
    .filter((item): item is string => typeof item === 'string' && !!item.trim())
    .map(item => item.trim());
  return list.length ? [...new Set(list)] : [...fallback];
}

/** 从飞书回传的任意 JSON 里重建配置，逐字段白名单，绝不直接信任远端对象。 */
export function hydrateConfig(raw: unknown): Config {
  const base = defaultConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const data = raw as Record<string, unknown>;
  const rawStages = Array.isArray(data.stages) ? data.stages : [];

  const stages = STAGE_IDS.map((id, index) => {
    const fallback = base.stages[index]!;
    const hit =
      rawStages.find(item => !!item && typeof item === 'object' && (item as { id?: unknown }).id === id) ??
      rawStages[index];
    if (!hit || typeof hit !== 'object') return fallback;
    const item = hit as Record<string, unknown>;
    return {
      id,
      name: text(item.name, fallback.name).slice(0, 24),
      statusFieldId: typeof item.statusFieldId === 'string' ? item.statusFieldId : '',
      doneValues: stringList(item.doneValues, fallback.doneValues),
    };
  });

  const decimals =
    data.decimals === 0 || data.decimals === 1 || data.decimals === 2 ? data.decimals : base.decimals;
  const threshold =
    typeof data.lowRateThreshold === 'number' && Number.isFinite(data.lowRateThreshold)
      ? clamp(data.lowRateThreshold, 0, 100)
      : base.lowRateThreshold;

  return {
    schemaVersion: 1,
    title: text(data.title, base.title).slice(0, 40),
    tableId: typeof data.tableId === 'string' ? data.tableId : '',
    companyFieldId: typeof data.companyFieldId === 'string' ? data.companyFieldId : '',
    stages,
    basis: data.basis === 'statusOnly' ? 'statusOnly' : 'all',
    sortBy: data.sortBy === 'name' || data.sortBy === 'rate' ? data.sortBy : 'total',
    decimals,
    showNotDone: bool(data.showNotDone, base.showNotDone),
    showTotalRow: bool(data.showTotalRow, base.showTotalRow),
    lowRateEnabled: bool(data.lowRateEnabled, base.lowRateEnabled),
    lowRateThreshold: threshold,
  };
}

export function validateConfig(config: Config, fields?: Field[]): string[] {
  const errors: string[] = [];
  if (!config.tableId) errors.push('请选择数据表');
  if (!config.companyFieldId) errors.push('请选择「产品公司」字段');

  const seen = new Set<string>();
  for (const stage of config.stages) {
    if (!stage.statusFieldId) {
      errors.push(`请为「${stage.name}」选择完成状态字段`);
      continue;
    }
    if (seen.has(stage.statusFieldId)) errors.push(`「${stage.name}」的状态字段与其他阶段重复`);
    seen.add(stage.statusFieldId);
    if (!stage.doneValues.length) errors.push(`请为「${stage.name}」至少填写一个「已完成」状态值`);
  }

  if (fields && fields.length) {
    const known = new Set(fields.map(field => field.id));
    if (config.companyFieldId && !known.has(config.companyFieldId)) {
      errors.push('「产品公司」字段已不存在，请重新选择');
    }
    for (const stage of config.stages) {
      if (stage.statusFieldId && !known.has(stage.statusFieldId)) {
        errors.push(`「${stage.name}」的完成状态字段已不存在，请重新选择`);
      }
    }
  }
  return [...new Set(errors)];
}

export function pickCompanyField(fields: Field[]): string {
  const exact = fields.find(field => field.name === '产品公司');
  if (exact) return exact.id;
  const loose = fields.find(field => /产品公司|公司|事业部/.test(field.name) && !/二级|三级/.test(field.name));
  return loose ? loose.id : '';
}

export function pickStatusField(stage: Stage, fields: Field[]): string {
  const pattern = STAGE_PATTERN[stage.id];
  const scoped = fields
    .filter(field => pattern.test(field.name) && STATUS_SUFFIX.test(field.name))
    .sort(
      (a, b) => Number(b.singleSelect) - Number(a.singleSelect) || a.name.length - b.name.length,
    );
  return scoped.length ? scoped[0]!.id : '';
}

export function suggestDoneValues(field: Field | undefined): string[] {
  if (!field) return [...DEFAULT_DONE_VALUES];
  const hits = field.options.filter(name => /已完成|已延期完成/.test(name));
  return hits.length ? hits : [...DEFAULT_DONE_VALUES];
}

/** 只补空缺，不覆盖用户已经选好的字段。 */
export function autoFill(config: Config, fields: Field[]): Config {
  const next: Config = {
    ...config,
    stages: config.stages.map(stage => ({ ...stage, doneValues: [...stage.doneValues] })),
  };
  if (!next.companyFieldId) next.companyFieldId = pickCompanyField(fields);
  next.stages = next.stages.map(stage => {
    if (stage.statusFieldId) return stage;
    const fieldId = pickStatusField(stage, fields);
    if (!fieldId) return stage;
    const field = fields.find(item => item.id === fieldId);
    return { ...stage, statusFieldId: fieldId, doneValues: suggestDoneValues(field) };
  });
  return next;
}
