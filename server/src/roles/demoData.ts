import type { IssueType, Severity, Skeleton } from '../../../shared/types'

/** 演示模式的规则：只认识少数几个概念，用正则粗略模拟助教和评审。仅用于体验流程，不代表真实判断。 */
export interface DemoRule {
  type: IssueType; severity: Severity; points: string[]
  match: RegExp; unless?: RegExp; resolve: RegExp
  note: string; correction?: string; probe?: string; from?: string; to?: string; missing?: string
}
export interface DemoConcept { aliases: RegExp; skeleton: Skeleton; rules: DemoRule[]; coverage: Record<string, RegExp>; terms: string[] }

const base = { prerequisites: [], misconceptions: [], confusables: [], boundaries: [], examples: [], conflicts: [], split_suggestion: [] }

const photosynthesis: DemoConcept = {
  aliases: /光合作用|photosynthesis/i,
  skeleton: {
    ...base, concept: '光合作用', type: 'mechanism', depth: '入门',
    definition: '植物利用光的能量，把二氧化碳和水变成糖，同时放出氧气。',
    points: [
      { id: 'P1', level: 'core', text: '需要光提供能量', source: '通用知识' },
      { id: 'P2', level: 'core', text: '原料是空气中的二氧化碳和根吸收的水', source: '通用知识' },
      { id: 'P3', level: 'core', text: '产物是糖和氧气，能量储存在糖里', source: '通用知识' },
      { id: 'P4', level: 'core', text: '在叶片里进行，叶绿素负责吸收光', source: '通用知识' },
      { id: 'P5', level: 'minor', text: '糖供植物生长，或储存起来（如淀粉）', source: '通用知识' },
    ],
    steps: [
      { id: 'S1', text: '叶绿素吸收光能' },
      { id: 'S2', text: '植物用这份能量，把二氧化碳和水合成糖，能量储存在糖里' },
      { id: 'S3', text: '合成过程中放出氧气' },
      { id: 'S4', text: '糖供植物生长或储存' },
    ],
    prerequisites: ['叶绿素：叶子里吸收光的绿色物质'],
    misconceptions: [
      { id: 'M1', wrong: '植物的身体主要来自土壤', fact: '主要来自空气中的二氧化碳；土壤主要提供水和矿物质' },
      { id: 'M2', wrong: '放出的氧气来自二氧化碳', fact: '来自水的分解' },
    ],
    confusables: [{ concept: '呼吸作用', difference: '光合作用合成糖、储存能量；呼吸作用分解糖、释放能量' }],
    transfer_questions: [{ q: '把一盆植物放进完全黑暗的柜子里一周，会怎样？', answer_points: ['没有光，不能进行光合作用', '呼吸作用还在消耗储存的糖', '植物会逐渐变弱'] }],
  },
  rules: [
    {
      type: 'skipped_step', severity: 'high', points: ['S1', 'S2'], match: /(太阳|阳光|晒).{0,16}(糖|养分|食物|饭)/,
      unless: /能量|叶绿素|吸收|光能/, resolve: /能量|叶绿素|吸收|光能/,
      note: '从晒太阳直接跳到长出糖，没讲光能被吸收、用来合成糖', from: '晒太阳', to: '长出糖',
      missing: '叶绿素吸收光能，再用这份能量把二氧化碳和水合成糖',
    },
    {
      type: 'factual_error', severity: 'high', points: ['M2'], match: /氧气?.{0,10}(来自|从|是)二氧化碳/, unless: /不是|并非/,
      resolve: /水.{0,8}(分解|分开|拆开|产生|变成|放出|释放).{0,4}氧|氧.{0,8}(来自|来源于|从)水/,
      note: '把氧气的来源说成了二氧化碳', correction: '氧气来自水的分解；二氧化碳提供的是合成糖用的碳',
      probe: '你说氧气是从二氧化碳里来的，那植物喝的水在这里面干什么用呢？',
    },
    {
      type: 'factual_error', severity: 'high', points: ['M1'], match: /(身体|重量|长大|长胖).{0,10}(来自|靠|吃)土/, unless: /二氧化碳|空气/,
      resolve: /二氧化碳|空气/, note: '把植物身体的来源说成了土壤', correction: '植物身体主要来自空气中的二氧化碳，土壤主要提供水和矿物质',
      probe: '你说植物的身体是从土里来的，那花盆里的土会越来越少吗？',
    },
  ],
  coverage: { P1: /光|太阳/, P2: /二氧化碳|水/, P3: /糖|氧气?|养分/, P4: /叶绿素|叶子|叶片/, P5: /生长|长大|储存|淀粉/ },
  terms: ['叶绿素', '光能', '有机物', '叶绿体'],
}

const gradientDescent: DemoConcept = {
  aliases: /梯度下降|gradient descent/i,
  skeleton: {
    ...base, concept: '梯度下降', type: 'method', depth: '入门',
    definition: '一种找函数最低点的方法：每次沿着下降最快的方向走一小步，反复走，直到走不动为止。',
    points: [
      { id: 'P1', level: 'core', text: '目标是让损失函数（衡量模型错多少的数）变小', source: '通用知识' },
      { id: 'P2', level: 'core', text: '梯度指向上升最快的方向，所以要往梯度的反方向走', source: '通用知识' },
      { id: 'P3', level: 'core', text: '学习率决定每一步走多大', source: '通用知识' },
      { id: 'P4', level: 'core', text: '一步一步反复更新，直到损失几乎不再下降', source: '通用知识' },
      { id: 'P5', level: 'minor', text: '可能停在局部最低点，不一定是全局最低', source: '通用知识' },
    ],
    steps: [
      { id: 'S1', text: '从一组初始参数出发' },
      { id: 'S2', text: '算出当前位置损失函数的梯度' },
      { id: 'S3', text: '沿梯度反方向，按学习率走一小步，更新参数' },
      { id: 'S4', text: '重复，直到损失几乎不再下降' },
    ],
    prerequisites: ['损失函数：衡量模型预测错多少的数', '梯度：函数在某点上升最快的方向', '学习率：每一步走多大'],
    misconceptions: [
      { id: 'M1', wrong: '学习率越大收敛越快', fact: '学习率太大会来回震荡甚至发散' },
      { id: 'M2', wrong: '梯度指向下降最快的方向', fact: '梯度指向上升最快的方向，要沿反方向走' },
    ],
    examples: [{ text: '大雾里下山：看不见山脚，只能用脚感受哪边最陡，往下迈一小步', limits: '可能走进一个小山谷就出不来' }],
    transfer_questions: [{ q: '如果把学习率调得特别大，会发生什么？', answer_points: ['步子太大会跨过最低点', '损失来回震荡，甚至越来越大'] }],
  },
  rules: [
    {
      type: 'factual_error', severity: 'high', points: ['M1'], match: /(学习率|步长|步子).{0,6}(越大|大一点|大些).{0,8}(越快|更快|快)/,
      unless: /不是|太大|震荡|发散/, resolve: /太大|震荡|发散|跨过|错过/, note: '认为学习率越大越快',
      correction: '学习率太大，会跨过最低点、来回震荡，甚至越走越高', probe: '你说步子越大越快，那如果一步大到直接跨过了山谷，会怎样呢？',
    },
    {
      type: 'factual_error', severity: 'high', points: ['M2'], match: /梯度.{0,6}(指向|方向).{0,6}(最低|最小|下降)/,
      unless: /负梯度|反方向|相反/, resolve: /反方向|相反|负梯度|上升/, note: '把梯度的方向说成了下降方向',
      correction: '梯度指向上升最快的方向，所以要往反方向走才是下降', probe: '你说梯度指向下降最快的方向，那为什么还要在前面加个负号呀？',
    },
    {
      type: 'skipped_step', severity: 'high', points: ['S2', 'S3'], match: /(找到|到达|走到|得到).{0,6}(最低|最小|最优|最好)/,
      unless: /梯度|方向|斜|陡|坡/, resolve: /梯度|方向|斜|陡|坡/, note: '直接说找到最低点，没讲每一步怎么知道往哪走',
      from: '开始找', to: '找到最低点', missing: '先算出梯度判断哪边上坡最陡，再往反方向走一小步，反复进行',
    },
  ],
  coverage: { P1: /损失|误差|错/, P2: /梯度|方向|陡|坡/, P3: /学习率|步长|步子/, P4: /反复|重复|一步一步|迭代|直到/, P5: /局部|全局|山谷/ },
  terms: ['梯度', '损失函数', '学习率', '参数', '导数'],
}

export const DEMO_CONCEPTS = [photosynthesis, gradientDescent]
export const findDemoConcept = (concept: string) => DEMO_CONCEPTS.find((c) => c.aliases.test(concept)) ?? null

export const DEMO_SPLITS: [RegExp, string[]][] = [
  [/^(机器学习|人工智能|AI|深度学习)$/i, ['梯度下降', '过拟合', '决策树', '神经网络']],
  [/^(经济学|微观经济学|宏观经济学)$/, ['供求关系', '边际效用递减', '机会成本']],
  [/^(物理|物理学|量子力学)$/, ['牛顿第二定律', '能量守恒', '波粒二象性']],
  [/^(计算机网络|网络)$/, ['TCP 三次握手', 'DNS 解析', 'HTTP 和 HTTPS 的区别']],
  [/^(生物|生物学)$/, ['光合作用', '细胞呼吸', 'DNA 复制']],
]

export const GENERIC_COVERAGE: Record<string, RegExp> = {
  P1: /是|指|就是|叫做/, P2: /首先|然后|接着|步骤|过程|会/, P3: /为了|因为|所以|作用|目的|用来/,
  P4: /比如|例如|举个例子|好比|就像|像是/, P5: /但是|不过|除非|只有|不适用|例外|局限/,
}

export function genericSkeleton(concept: string, depth: string): Skeleton {
  return {
    ...base, concept, type: 'mechanism', depth, definition: `（演示模式没有"${concept}"的标准答案，这里只检查讲解的结构。）`,
    points: [
      { id: 'P1', level: 'core', text: `说清"${concept}"是什么`, source: '演示规则' },
      { id: 'P2', level: 'core', text: '说清它是怎么一步步起作用的', source: '演示规则' },
      { id: 'P3', level: 'core', text: '说清为什么需要它、它解决什么问题', source: '演示规则' },
      { id: 'P4', level: 'minor', text: '举一个具体的例子', source: '演示规则' },
      { id: 'P5', level: 'minor', text: '说清什么情况下不适用', source: '演示规则' },
    ],
    steps: [{ id: 'S1', text: '起因' }, { id: 'S2', text: '过程' }, { id: 'S3', text: '结果' }],
    transfer_questions: [{ q: `如果世界上没有"${concept}"，会怎么样？`, answer_points: [] }],
  }
}
