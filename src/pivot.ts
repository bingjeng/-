import type { Config, Stage } from './model.ts';
import type { RecordItem } from './records.ts';

export interface CellStat {
  done: number;
  notDone: number;
  empty: number;
  total: number;
  rate: number | null;
}

export interface CompanyStat {
  company: string;
  cells: CellStat[];
}

export interface StageStat extends CellStat {
  stage: Stage;
  /** 既不是已完成、也不是空值的状态分布，用于 tooltip。 */
  others: [string, number][];
}

export interface PivotResult {
  recordCount: number;
  companies: CompanyStat[];
  stages: Stage[];
  totals: StageStat[];
}

const EMPTY_MARKS = new Set(['', '/', '／', '-', '—', '无', 'N/A', 'NULL', 'NONE']);

/** 飞书 stringValue 会给出字符串，但多选/数组字段仍可能是数组或对象，这里统一成文本。 */
export function normalizeText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (Array.isArray(raw)) {
    return raw.map(item => normalizeText(item)).filter(Boolean).join(' / ');
  }
  if (typeof raw === 'object') {
    const record = raw as { text?: unknown; name?: unknown; value?: unknown };
    return normalizeText(record.text ?? record.name ?? record.value ?? '');
  }
  return String(raw).trim();
}

export function normalizeStatus(raw: unknown): string {
  const value = normalizeText(raw);
  return EMPTY_MARKS.has(value.toUpperCase()) || EMPTY_MARKS.has(value) ? '' : value;
}

export function companyOf(record: RecordItem, config: Config): string {
  return normalizeStatus(record.fields[config.companyFieldId]) || '（未填写公司）';
}

function emptyCell(): CellStat {
  return { done: 0, notDone: 0, empty: 0, total: 0, rate: null };
}

function accumulate(cell: CellStat, status: string, done: Set<string>, basis: Config['basis']): void {
  if (!status) cell.empty += 1;
  else if (done.has(status)) cell.done += 1;
  else cell.notDone += 1;
  cell.total = basis === 'all' ? cell.done + cell.notDone + cell.empty : cell.done + cell.notDone;
  cell.rate = cell.total ? cell.done / cell.total : null;
}

export function pivot(records: RecordItem[], config: Config): PivotResult {
  const stages = config.stages;
  const doneSets = stages.map(stage => new Set(stage.doneValues.map(value => value.trim()).filter(Boolean)));
  const buckets = new Map<string, CellStat[]>();
  const totalsCells = stages.map(() => emptyCell());
  const totalOthers = stages.map(() => new Map<string, number>());

  for (const record of records) {
    const company = companyOf(record, config);
    let cells = buckets.get(company);
    if (!cells) {
      cells = stages.map(() => emptyCell());
      buckets.set(company, cells);
    }
    stages.forEach((stage, index) => {
      const status = normalizeStatus(record.fields[stage.statusFieldId]);
      const done = doneSets[index]!;
      accumulate(cells![index]!, status, done, config.basis);
      accumulate(totalsCells[index]!, status, done, config.basis);
      if (status && !done.has(status) && config.basis === 'all') {
        const others = totalOthers[index]!;
        others.set(status, (others.get(status) ?? 0) + 1);
      }
    });
  }

  const companies: CompanyStat[] = [...buckets.entries()].map(([company, cells]) => ({ company, cells }));
  const sum = (cells: CellStat[], key: 'done' | 'total'): number =>
    cells.reduce((total, cell) => total + cell[key], 0);
  const overallRate = (cells: CellStat[]): number => {
    const total = sum(cells, 'total');
    return total ? sum(cells, 'done') / total : -1;
  };

  companies.sort((a, b) => {
    if (config.sortBy === 'name') return a.company.localeCompare(b.company, 'zh-Hans-CN');
    if (config.sortBy === 'rate') {
      return overallRate(b.cells) - overallRate(a.cells) || a.company.localeCompare(b.company, 'zh-Hans-CN');
    }
    return sum(b.cells, 'total') - sum(a.cells, 'total') || a.company.localeCompare(b.company, 'zh-Hans-CN');
  });

  const totals: StageStat[] = stages.map((stage, index) => ({
    stage,
    ...totalsCells[index]!,
    others: [...totalOthers[index]!.entries()].sort((a, b) => b[1] - a[1]),
  }));

  return { recordCount: records.length, companies, stages, totals };
}

export function formatRate(rate: number | null, decimals: 0 | 1 | 2): string {
  if (rate === null) return '—';
  return `${(rate * 100).toFixed(decimals)}%`;
}

export function formatCount(value: number): string {
  return String(value);
}
