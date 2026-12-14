import type { IssueConfig } from './model.ts';
import { normalizeStatus, normalizeText } from './pivot.ts';
import type { RecordItem } from './records.ts';

export interface IssueCell {
  closed: number;
  open: number;
  total: number;
  rate: number | null;
}

export interface IssueStageStat extends IssueCell {
  name: string;
}

export interface IssueCompanyStat {
  company: string;
  cells: IssueCell[];
}

export interface IssuePivotResult {
  recordCount: number;
  stages: IssueStageStat[];
  companies: IssueCompanyStat[];
  totals: IssueCell[];
  /** 问题没有关联到产品公司的条数。 */
  noCompany: number;
  /** 问题没有阶段取值的条数。 */
  noStage: number;
}

const STAGE_RANKS: [RegExp, number][] = [
  [/产品定义/, 0],
  [/设计策划/, 1],
  [/首板|首样|手板/, 2],
  [/终样/, 3],
];

export function stageRank(name: string): number {
  for (const [pattern, rank] of STAGE_RANKS) {
    if (pattern.test(name)) return rank;
  }
  return 99;
}

function emptyCell(): IssueCell {
  return { closed: 0, open: 0, total: 0, rate: null };
}

function keyOf(value: unknown): string {
  return normalizeText(value).trim().toUpperCase();
}

function isClosed(value: unknown, closedValues: string[]): boolean {
  const text = normalizeStatus(value);
  if (!text) return false;
  return closedValues.some(item => item.trim().toLowerCase() === text.toLowerCase());
}

export function companyOfIssue(
  record: RecordItem,
  config: IssueConfig,
  lookup: Map<string, string>,
): string {
  if (config.companyFieldId) {
    return normalizeStatus(record.fields[config.companyFieldId]) || '（未填写公司）';
  }
  const key = keyOf(record.fields[config.keyFieldId]);
  if (!key) return '（未关联公司）';
  return lookup.get(key) ?? '（未匹配到公司）';
}

/** 货号 → 产品公司，用于问题表没有公司字段时的关联。 */
export function buildCompanyLookup(
  records: RecordItem[],
  keyFieldId: string,
  companyFieldId: string,
): Map<string, string> {
  const map = new Map<string, string>();
  if (!keyFieldId || !companyFieldId) return map;
  for (const record of records) {
    const key = keyOf(record.fields[keyFieldId]);
    const company = normalizeStatus(record.fields[companyFieldId]);
    if (key && company && !map.has(key)) map.set(key, company);
  }
  return map;
}

const COMPANY_SUFFIX = /(产品公司|公司)$/;

function baseName(name: string): string {
  return name.replace(COMPANY_SUFFIX, '').trim();
}

/**
 * 问题表里的公司名往往不带「公司」后缀（如「活动铅笔」），
 * 这里按后缀/包含关系归一到主表的规范公司名，避免出现两行同名不同写的公司。
 */
export function resolveCompanyName(name: string, canonical: string[]): string {
  if (!name) return name;
  if (canonical.includes(name)) return name;
  const base = baseName(name);
  if (!base) return name;
  let best: string | null = null;
  for (const candidate of canonical) {
    const candidateBase = baseName(candidate);
    if (!candidateBase) continue;
    const hit =
      candidateBase === base || candidateBase.includes(base) || base.includes(candidateBase);
    if (!hit) continue;
    if (!best || candidateBase.length > baseName(best).length) best = candidate;
  }
  return best ?? name;
}

export function pivotIssues(
  records: RecordItem[],
  config: IssueConfig,
  companyOrder: string[],
  lookup: Map<string, string>,
): IssuePivotResult {
  const stageNames: string[] = [];
  const stageSet = new Set<string>();
  for (const record of records) {
    const name = normalizeStatus(record.fields[config.stageFieldId]);
    if (!name || stageSet.has(name)) continue;
    stageSet.add(name);
    stageNames.push(name);
  }
  stageNames.sort((a, b) => stageRank(a) - stageRank(b) || a.localeCompare(b, 'zh-Hans-CN'));

  const indexOf = new Map(stageNames.map((name, index) => [name, index]));
  const totals = stageNames.map(() => emptyCell());
  const buckets = new Map<string, IssueCell[]>();
  const ensure = (company: string): IssueCell[] => {
    let cells = buckets.get(company);
    if (!cells) {
      cells = stageNames.map(() => emptyCell());
      buckets.set(company, cells);
    }
    return cells;
  };
  let noCompany = 0;
  let noStage = 0;
  for (const record of records) {
    const stage = normalizeStatus(record.fields[config.stageFieldId]);
    if (!stage) {
      noStage += 1;
      continue;
    }
    const index = indexOf.get(stage);
    if (index === undefined) continue;
    const company = resolveCompanyName(companyOfIssue(record, config, lookup), companyOrder);
    if (!company || company.startsWith('（')) {
      noCompany += 1;
      continue;
    }
    const cells = ensure(company);
    const cell = cells[index]!;
    if (isClosed(record.fields[config.closedFieldId], config.closedValues)) cell.closed += 1;
    else cell.open += 1;
    cell.total = cell.closed + cell.open;
    cell.rate = cell.total ? cell.closed / cell.total : null;
  }

  // 合计在桶统计完后统一累加，避免逐条重复计算。
  for (const cells of buckets.values()) {
    cells.forEach((cell, index) => {
      const total = totals[index]!;
      total.closed += cell.closed;
      total.open += cell.open;
      total.total += cell.total;
    });
  }
  totals.forEach(total => {
    total.rate = total.total ? total.closed / total.total : null;
  });

  const order = new Map(companyOrder.map((company, index) => [company, index]));
  const companies: IssueCompanyStat[] = [...buckets.entries()]
    .map(([company, cells]) => ({ company, cells }))
    .sort((a, b) => {
      const left = order.get(a.company);
      const right = order.get(b.company);
      if (left !== undefined && right !== undefined) return left - right;
      if (left !== undefined) return -1;
      if (right !== undefined) return 1;
      return a.company.localeCompare(b.company, 'zh-Hans-CN');
    });

  return {
    recordCount: records.length,
    stages: stageNames.map((name, index) => ({ name, ...totals[index]! })),
    companies,
    totals,
    noCompany,
    noStage,
  };
}
