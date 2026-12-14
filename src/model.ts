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

export interface IssueConfig {
  /** 是否展示问题关闭率视图。 */
  enabled: boolean;
  /** 问题表（问题汇总 / 问题收集）的 tableId。 */
  tableId: string;
  /** 问题表里的阶段字段。 */
  stageFieldId: string;
  /** 问题表里的产品公司字段；为空时用货号关联产品表取公司。 */
  companyFieldId: string;
  /** 问题表里表示「已关闭」的字段。 */
  closedFieldId: string;
  /** 视为「已关闭」的取值。 */
  closedValues: string[];
  /** 关联时问题表的货号字段。 */
  keyFieldId: string;
  /** 关联时产品表（主表）的货号字段。 */
  productKeyFieldId: string;
  /** 关闭率视图固定展示的阶段；每个阶段可映射多个问题表阶段取值。 */
  stages: IssueStageRule[];
}

export interface IssueStageRule {
  /** 展示名，可在配置面板里改。 */
  name: string;
  /** 问题表「评审阶段」里映射到该阶段的取值，可多个别名。 */
  match: string[];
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
  /** 问题关闭率视图配置。 */
  issue: IssueConfig;
}

export const STAGE_NAMES: Record<StageId, string> = {
  define: '产品定义',
  plan: '设计策划',
  first: '首板体验',
  final: '终样体验',
};

export const DEFAULT_DONE_VALUES = ['已完成', '已延期完成'];

export const DEFAULT_CLOSED_VALUES = ['已闭环', '已关闭'];

export const DEFAULT_ISSUE_STAGES: IssueStageRule[] = [
  { name: '产品定义', match: ['产品定义'] },
  { name: '收集评审', match: ['收集评审', '设计评审'] },
  { name: '首样评审', match: ['首样评审', '首板体验', '手板'] },
  { name: '终样评审', match: ['终样评审'] },
];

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
    issue: {
      enabled: false,
      tableId: '',
      stageFieldId: '',
      companyFieldId: '',
      closedFieldId: '',
      closedValues: [...DEFAULT_CLOSED_VALUES],
      keyFieldId: '',
      productKeyFieldId: '',
      stages: DEFAULT_ISSUE_STAGES.map(rule => ({ name: rule.name, match: [...rule.match] })),
    },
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

  const rawIssue =
    data.issue && typeof data.issue === 'object' && !Array.isArray(data.issue)
      ? (data.issue as Record<string, unknown>)
      : {};
  const issue: IssueConfig = {
    enabled: bool(rawIssue.enabled, base.issue.enabled),
    tableId: typeof rawIssue.tableId === 'string' ? rawIssue.tableId : '',
    stageFieldId: typeof rawIssue.stageFieldId === 'string' ? rawIssue.stageFieldId : '',
    companyFieldId: typeof rawIssue.companyFieldId === 'string' ? rawIssue.companyFieldId : '',
    closedFieldId: typeof rawIssue.closedFieldId === 'string' ? rawIssue.closedFieldId : '',
    closedValues: stringList(rawIssue.closedValues, base.issue.closedValues),
    keyFieldId: typeof rawIssue.keyFieldId === 'string' ? rawIssue.keyFieldId : '',
    productKeyFieldId:
      typeof rawIssue.productKeyFieldId === 'string' ? rawIssue.productKeyFieldId : '',
    stages: base.issue.stages.map(rule => ({ ...rule, match: [...rule.match] })),
  };
  const rawIssueStages = Array.isArray(rawIssue.stages) ? rawIssue.stages : [];
  if (rawIssueStages.length) {
    const parsed = rawIssueStages
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .slice(0, 8)
      .map((item, index) => {
        const fallback =
          base.issue.stages[index] ?? base.issue.stages[base.issue.stages.length - 1]!;
        return {
          name: text(item.name, fallback.name).slice(0, 24),
          match: stringList(item.match, fallback.match),
        };
      });
    if (parsed.length) issue.stages = parsed;
  }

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
    issue,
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

  if (config.issue.enabled) {
    const issue = config.issue;
    if (!issue.tableId) errors.push('请选择问题汇总表');
    if (!issue.stageFieldId) errors.push('请选择问题表的「阶段」字段');
    if (!issue.closedFieldId) errors.push('请选择问题表的「关闭状态」字段');
    if (!issue.closedValues.length) errors.push('请填写问题「已关闭」状态值');
    if (!issue.companyFieldId && (!issue.keyFieldId || !issue.productKeyFieldId)) {
      errors.push('请选择问题表的公司字段，或选择货号关联字段');
    }
    if (!issue.stages.length) errors.push('请配置问题关闭率的阶段');
    const stageNames = new Set<string>();
    for (const rule of issue.stages) {
      if (!rule.name) errors.push('问题关闭率的阶段名不能为空');
      if (!rule.match.length) errors.push(`请为「${rule.name || '未命名阶段'}」填写问题表的阶段取值`);
      if (stageNames.has(rule.name)) errors.push(`问题关闭率的阶段「${rule.name}」重复`);
      stageNames.add(rule.name);
    }
  }
  return [...new Set(errors)];
}

/** 问题表字段存在性校验；问题表字段在选中表后才有。 */
export function validateIssueFields(issue: IssueConfig, fields: Field[]): string[] {
  if (!issue.enabled || !fields.length) return [];
  const known = new Set(fields.map(field => field.id));
  const errors: string[] = [];
  if (issue.stageFieldId && !known.has(issue.stageFieldId)) errors.push('问题表的阶段字段已不存在，请重新选择');
  if (issue.closedFieldId && !known.has(issue.closedFieldId)) errors.push('问题表的关闭状态字段已不存在，请重新选择');
  if (issue.companyFieldId && !known.has(issue.companyFieldId)) errors.push('问题表的公司字段已不存在，请重新选择');
  if (issue.keyFieldId && !known.has(issue.keyFieldId)) errors.push('问题表的货号关联字段已不存在，请重新选择');
  return errors;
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

export function pickIssueStageField(fields: Field[]): string {
  const scoped = fields.find(field => /阶段|评审/.test(field.name) && !field.numeric);
  return scoped ? scoped.id : '';
}

export function pickIssueCompanyField(fields: Field[]): string {
  const exact = fields.find(field => field.name === '产品公司');
  return exact ? exact.id : '';
}

export function pickIssueClosedField(fields: Field[]): string {
  const byOptions = fields.find(
    field =>
      field.singleSelect &&
      /闭环|关闭|解决/.test(field.name) &&
      field.options.some(option => /已闭环|已关闭|已解决|未闭环|未关闭|未解决/.test(option)),
  );
  if (byOptions) return byOptions.id;
  const byName = fields.find(field => /是否.*(闭环|关闭)|(闭环|关闭)状态|问题点-状态/.test(field.name));
  return byName ? byName.id : '';
}

export function suggestClosedValues(field: Field | undefined): string[] {
  if (!field) return [...DEFAULT_CLOSED_VALUES];
  if (field.numeric) return ['1'];
  const hits = field.options.filter(option => /已闭环|已关闭|已解决|^是$/.test(option));
  return hits.length ? hits : [...DEFAULT_CLOSED_VALUES];
}

export function pickKeyField(fields: Field[]): string {
  const exact = fields.find(field => /^(货号|SKU|产品编号)$/i.test(field.name));
  if (exact) return exact.id;
  return fields.find(field => /货号|SKU|产品编号/i.test(field.name))?.id ?? '';
}

/** 选中问题表后，只补空缺地推导问题表字段。 */
export function autoFillIssue(issue: IssueConfig, fields: Field[]): IssueConfig {
  const next: IssueConfig = {
    ...issue,
    closedValues: [...issue.closedValues],
    stages: issue.stages.map(rule => ({ ...rule, match: [...rule.match] })),
  };
  if (!next.stageFieldId) next.stageFieldId = pickIssueStageField(fields);
  if (!next.companyFieldId) next.companyFieldId = pickIssueCompanyField(fields);
  if (!next.closedFieldId) next.closedFieldId = pickIssueClosedField(fields);
  if (next.closedFieldId && (!next.closedValues.length || next.closedValues === DEFAULT_CLOSED_VALUES)) {
    next.closedValues = suggestClosedValues(fields.find(field => field.id === next.closedFieldId));
  }
  if (!next.keyFieldId) next.keyFieldId = pickKeyField(fields);
  return next;
}

/** 只补空缺，不覆盖用户已经选好的字段。 */
export function autoFill(config: Config, fields: Field[]): Config {
  const next: Config = {
    ...config,
    stages: config.stages.map(stage => ({ ...stage, doneValues: [...stage.doneValues] })),
    issue: {
      ...config.issue,
      closedValues: [...config.issue.closedValues],
      stages: config.issue.stages.map(rule => ({ ...rule, match: [...rule.match] })),
    },
  };
  if (!next.companyFieldId) next.companyFieldId = pickCompanyField(fields);
  if (!next.issue.productKeyFieldId) next.issue.productKeyFieldId = pickKeyField(fields);
  next.stages = next.stages.map(stage => {
    if (stage.statusFieldId) return stage;
    const fieldId = pickStatusField(stage, fields);
    if (!fieldId) return stage;
    const field = fields.find(item => item.id === fieldId);
    return { ...stage, statusFieldId: fieldId, doneValues: suggestDoneValues(field) };
  });
  return next;
}
