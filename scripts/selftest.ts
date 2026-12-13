import assert from 'node:assert/strict';
import { demoData } from '../src/demo.ts';
import { defaultConfig, type Config } from '../src/model.ts';
import { pivot } from '../src/pivot.ts';
import { buildCSV } from '../src/render.ts';
import type { RecordItem } from '../src/records.ts';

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

console.log('selftest: all assertions passed');
