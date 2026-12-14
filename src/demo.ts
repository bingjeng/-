import { defaultConfig, type Config, type Field, type IssueConfig, type TableMeta } from './model.ts';
import type { RecordItem } from './records.ts';
import { DEMO_ISSUE_RECORDS } from './demo-issues.ts';

export interface DemoData {
  config: Config;
  tables: TableMeta[];
  fields: Field[];
  tableName: string;
  records: RecordItem[];
  issue: {
    config: IssueConfig;
    fields: Field[];
    tableName: string;
    records: RecordItem[];
  };
}

interface DemoCompany {
  name: string;
  /** [总项目数, 产品定义已完成, 设计策划已完成, 首板体验已完成, 终样体验已完成] */
  counts: [number, number, number, number, number];
}

const COMPANIES: DemoCompany[] = [
  { name: '考试&套装公司', counts: [19, 16, 12, 8, 4] },
  { name: '个人型中性笔公司', counts: [29, 24, 18, 10, 5] },
  { name: '活动铅笔产品公司', counts: [21, 15, 10, 6, 2] },
  { name: '潮玩中性笔公司', counts: [14, 11, 7, 5, 2] },
  { name: '中高端中性笔公司', counts: [14, 9, 5, 3, 1] },
  { name: '学生钢笔产品公司', counts: [13, 8, 4, 2, 1] },
  { name: '礼盒产品公司', counts: [10, 6, 3, 1, 0] },
];

const STAGE_FIELDS = [
  { id: 'fldDefine', name: '产品定义完成状态' },
  { id: 'fldPlan', name: '设计策划完成状态' },
  { id: 'fldFirst', name: '手板完成状态' },
  { id: 'fldFinal', name: '终样完成状态' },
] as const;

const STAGE_IDS = ['define', 'plan', 'first', 'final'] as const;
const STAGE_NAMES = ['产品定义', '设计策划', '首板体验', '终样体验'] as const;
const STATUS_OPTIONS = ['已完成', '已延期完成', '进行中', '未开始', '已延期'];

/** 用户新增的「产品定义 / 设计评审」示例问题，用于演示固定四阶段。 */
const EXTRA_ISSUE_RECORDS: RecordItem[] = [
  {
    recordId: 'rec-issue-def-1',
    fields: { fldIssueStage: '产品定义', fldIssueCompany: '马卡笔产品公司', fldIssueClosed: '未闭环' },
  },
  {
    recordId: 'rec-issue-def-2',
    fields: { fldIssueStage: '产品定义', fldIssueCompany: '马卡笔产品公司', fldIssueClosed: '未闭环' },
  },
  {
    recordId: 'rec-issue-plan-1',
    fields: { fldIssueStage: '设计评审', fldIssueCompany: '马卡笔产品公司', fldIssueClosed: '未闭环' },
  },
  {
    recordId: 'rec-issue-plan-2',
    fields: { fldIssueStage: '设计评审', fldIssueCompany: '马卡笔产品公司', fldIssueClosed: '未闭环' },
  },
];

const ISSUE_RECORDS: RecordItem[] = [...DEMO_ISSUE_RECORDS, ...EXTRA_ISSUE_RECORDS];

/**
 * 本地演示数据：仅用于 `pnpm dev` 下预览样式和交互，生产构建会被
 * `import.meta.env.DEV` 分支摇树掉，不会包含在 dist 里。
 * 数据是合成的，不代表任何真实项目进度。
 */
export function demoData(): DemoData {
  const fields: Field[] = [
    {
      id: 'fldCompany',
      name: '产品公司',
      numeric: false,
      singleSelect: true,
      options: COMPANIES.map(company => company.name),
    },
    ...STAGE_FIELDS.map(field => ({
      id: field.id,
      name: field.name,
      numeric: false,
      singleSelect: true,
      options: [...STATUS_OPTIONS],
    })),
  ];

  const config: Config = {
    ...defaultConfig(),
    title: '新品开发阶段完成率驾驶舱（演示）',
    tableId: 'tblDemo',
    companyFieldId: 'fldCompany',
    stages: STAGE_IDS.map((id, index) => ({
      id,
      name: STAGE_NAMES[index]!,
      statusFieldId: STAGE_FIELDS[index]!.id,
      doneValues: ['已完成', '已延期完成'],
    })),
    issue: {
      ...defaultConfig().issue,
      enabled: true,
      tableId: 'tblIssues',
      stageFieldId: 'fldIssueStage',
      companyFieldId: 'fldIssueCompany',
      closedFieldId: 'fldIssueClosed',
      closedValues: ['已闭环'],
      keyFieldId: '',
      productKeyFieldId: '',
    },
  };

  const issueFields: Field[] = [
    {
      id: 'fldIssueStage',
      name: '评审阶段',
      numeric: false,
      singleSelect: true,
      options: ['产品定义', '设计评审', '首样评审', '终样评审'],
    },
    {
      id: 'fldIssueCompany',
      name: '产品公司',
      numeric: false,
      singleSelect: true,
      options: [...new Set(ISSUE_RECORDS.map(record => String(record.fields.fldIssueCompany)).filter(Boolean))],
    },
    {
      id: 'fldIssueClosed',
      name: '问题点-状态',
      numeric: false,
      singleSelect: true,
      options: ['已闭环', '未闭环'],
    },
  ];

  const records: RecordItem[] = [];
  COMPANIES.forEach((company, companyIndex) => {
    const [total, ...done] = company.counts;
    for (let index = 0; index < total; index += 1) {
      const values: Record<string, unknown> = { fldCompany: company.name };
      done.forEach((doneCount, stageIndex) => {
        const fieldId = STAGE_FIELDS[stageIndex]!.id;
        if (index < doneCount) {
          values[fieldId] = index % 6 === 5 ? '已延期完成' : '已完成';
          return;
        }
        const rest = (index - doneCount) % 3;
        values[fieldId] = rest === 0 ? '进行中' : rest === 1 ? '未开始' : '已延期';
      });
      // 前两家公司末阶段留几条空状态，演示「状态为空按未完成计」的口径。
      if (companyIndex < 2 && index >= total - 3) delete values.fldFinal;
      records.push({ recordId: `rec-${companyIndex}-${index}`, fields: values });
    }
  });

  return {
    config,
    tables: [
      { id: 'tblDemo', name: '内销新品规划（演示数据）' },
      { id: 'tblIssues', name: '体验问题汇总表（演示数据）' },
    ],
    fields,
    tableName: '内销新品规划（演示数据）',
    records,
    issue: {
      config: config.issue,
      fields: issueFields,
      tableName: '体验问题汇总表（演示数据）',
      records: ISSUE_RECORDS,
    },
  };
}
