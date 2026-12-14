import assert from 'node:assert/strict';
import { demoData } from '../src/demo.ts';
import { defaultConfig, type Config } from '../src/model.ts';
import { pivot } from '../src/pivot.ts';
import { pivotIssues, type IssuePivotResult } from '../src/issue.ts';
import { buildCSV } from '../src/render.ts';
import type { RecordItem } from '../src/records.ts';
import type { IssueConfig } from '../src/model.ts';

const demo = demoData();
const result = pivot(demo.records, demo.config);

assert.equal(result.recordCount, 120, '演示数据应为 120 条记录');
assert.equal(result.companies.length, 7, '演示数据应有 7 个产品公司');
assert.deepEqual(
  result.totals.map(stat => [stat.done, stat.total]),
  [
    [89, 120],
    [59, 120],
    [35, 120],
    [15, 120],
  ],
  '四个阶段合计的已完成/总数应与合成矩阵一致',
);
assert.equal(result.companies[0]!.company, '个人型中性笔公司', '默认按项目数降序');
assert.equal(result.companies[0]!.cells[0]!.total, 29);

const blankFinal = result.companies.find(company => company.company === '考试&套装公司')!;
assert.equal(blankFinal.cells[3]!.empty, 3, '末阶段应识别出 3 条空状态');
assert.equal(blankFinal.cells[3]!.total, 19, '空状态仍计入全部项目分母');

const statusOnly: Config = { ...demo.config, basis: 'statusOnly' };
const statusOnlyResult = pivot(demo.records, statusOnly);
assert.equal(statusOnlyResult.totals[3]!.total, 114, '仅状态非空口径会排除 6 条空状态');

// 「已延期完成」必须算已完成，且不同阶段可以使用不同的完成值集合。
const records: RecordItem[] = [
  { recordId: 'a', fields: { fldCompany: '甲公司', fldDefine: '已延期完成', fldPlan: '已完成', fldFirst: '', fldFinal: '未开始' } },
  { recordId: 'b', fields: { fldCompany: '甲公司', fldDefine: '进行中', fldPlan: '已完成', fldFirst: '已完成', fldFinal: '' } },
];
const custom: Config = { ...defaultConfig(), companyFieldId: 'fldCompany', tableId: 't' };
custom.stages = custom.stages.map((stage, index) => ({
  ...stage,
  statusFieldId: ['fldDefine', 'fldPlan', 'fldFirst', 'fldFinal'][index]!,
  doneValues: index === 0 ? ['已完成', '已延期完成'] : ['已完成'],
}));
const customResult = pivot(records, custom);
assert.deepEqual(customResult.totals.map(stat => stat.done), [1, 2, 1, 0]);
assert.equal(customResult.totals[3]!.empty, 1);
assert.equal(customResult.totals[0]!.rate, 0.5);

// CSV 必须防公式注入。
const injection = pivot([{ recordId: 'x', fields: { fldCompany: '=HYPERLINK("http://x")', fldDefine: '已完成' } }], custom);
const csv = buildCSV(custom, injection);
assert.ok(csv.includes(`'=HYPERLINK`), 'CSV 应对公式开头的文本加单引号');

// 问题关闭率：固定四阶段、别名映射、按公司分组、未关联公司/未匹配阶段单独计数。
const issueConfig: IssueConfig = {
  enabled: true,
  tableId: 'tblIssue',
  stageFieldId: 'st',
  companyFieldId: 'co',
  closedFieldId: 'cl',
  closedValues: ['已关闭'],
  keyFieldId: '',
  productKeyFieldId: '',
  stages: [
    { name: '产品定义', match: ['产品定义'] },
    { name: '收集评审', match: ['收集评审', '设计评审'] },
    { name: '首样评审', match: ['首样评审'] },
    { name: '终样评审', match: ['终样评审'] },
  ],
};
const issues: RecordItem[] = [
  { recordId: '1', fields: { st: '首样评审', co: '甲公司', cl: '已关闭' } },
  { recordId: '2', fields: { st: '首样评审', co: '甲公司', cl: '处理中' } },
  { recordId: '3', fields: { st: '终样评审', co: '甲公司', cl: '已关闭' } },
  { recordId: '4', fields: { st: '首样评审', co: '乙公司', cl: '已关闭' } },
  { recordId: '5', fields: { st: '', co: '乙公司', cl: '已关闭' } },
  { recordId: '6', fields: { st: '首样评审', co: '', cl: '已关闭' } },
  { recordId: '7', fields: { st: '产品定义', co: '甲公司', cl: '已关闭' } },
  { recordId: '8', fields: { st: '设计评审', co: '乙公司', cl: '处理中' } },
  { recordId: '9', fields: { st: '未知阶段', co: '乙公司', cl: '已关闭' } },
];
const issuePivot: IssuePivotResult = pivotIssues(issues, issueConfig, ['甲公司', '乙公司'], new Map());
assert.deepEqual(issuePivot.stages.map(stage => stage.name), ['产品定义', '收集评审', '首样评审', '终样评审']);
assert.deepEqual(
  issuePivot.totals.map(cell => [cell.closed, cell.total]),
  [
    [1, 1],
    [0, 1],
    [2, 3],
    [1, 1],
  ],
  '设计评审应归入「收集评审」，未知阶段不落入任何阶段',
);
assert.equal(issuePivot.noCompany, 1, '未关联公司的问题单独计数');
assert.equal(issuePivot.noStage, 2, '未填阶段与未匹配阶段的问题单独计数');
assert.equal(issuePivot.companies[0]!.cells[2]!.rate, 1 / 2, '甲公司首样评审 1/2');

const issueCsv = buildCSV(custom, customResult, 'closure', {
  tableName: '问题表',
  result: issuePivot,
});
assert.ok(issueCsv.includes('关闭率'), '关闭率导出应带关闭率列');
assert.ok(issueCsv.includes('甲公司'), '关闭率导出应包含公司行');

const demoIssues = pivotIssues(
  demo.issue.records,
  demo.issue.config,
  result.companies.map(company => company.company),
  new Map(),
);
assert.equal(demoIssues.stages.length, 4, '关闭率视图固定展示四个阶段');
assert.deepEqual(
  demoIssues.stages.map(stage => [stage.name, stage.total]),
  [
    ['产品定义', 2],
    ['收集评审', 2],
    ['首样评审', 21],
    ['终样评审', 33],
  ],
  '产品定义/设计评审示例应分别落入前两个阶段',
);
assert.equal(demoIssues.noCompany, 18, '演示数据有 18 条未关联公司的问题');
const demoPencil = demoIssues.companies.find(company => company.company === '活动铅笔产品公司');
assert.ok(demoPencil, '演示数据应覆盖活动铅笔产品公司');
assert.equal(
  demoPencil!.cells.reduce((sum, cell) => sum + cell.total, 0),
  18,
  '问题表的「活动铅笔」应归一到「活动铅笔产品公司」并保留 18 条问题',
);
assert.equal(
  demoIssues.companies.some(company => company.company === '活动铅笔'),
  false,
  '不应出现「活动铅笔」这种未归一的重复公司行',
);

console.log('selftest: all assertions passed');
