import type { LessonGraph } from '../../../shared/buddy'
import type { ModelCtx, OutlineCtx } from './roles'

/**
 * 演示模式（没接大模型）下阿博的两样工具：
 * - 大纲：按知识图的关系分组，核心在前、补充在后，页码和错误理解都从知识图里取。
 * - 解题模型：按课题和题目里的关键词，从几个中学常用模型里挑一个；挑不到就用第一个。
 */

export function demoOutline(ctx: OutlineCtx): unknown {
  const g = ctx.lesson
  const mis = new Map(g.misconceptions.map((m) => [m.edge, m.wrong]))
  const item = (e: LessonGraph['edges'][number]) => {
    const n = g.nodes.find((x) => x.id === e.to)
    return { title: (n?.label ?? e.text).slice(0, 16), note: e.text, page: e.source.page, edges: [e.id], pitfall: mis.has(e.id) ? `别想成"${mis.get(e.id)}"` : '', children: [] }
  }
  const core = g.edges.filter((e) => e.level === 'core')
  const minor = g.edges.filter((e) => e.level !== 'core')
  const nodes = [{ title: '要掌握的', note: '这一课的核心知识点，讲给小问听的就是这些。', page: core[0]?.source.page ?? null, edges: core.map((e) => e.id), pitfall: '', children: core.map(item) }]
  if (minor.length) nodes.push({ title: '补充了解', note: '知道就好，考试一般不单独考。', page: minor[0].source.page, edges: minor.map((e) => e.id), pitfall: '', children: minor.map(item) })
  return {
    title: g.title, gist: g.summary || `这一课讲${g.title.replace(/^第\S+?[课节]\s*/, '')}。`, nodes,
    links: [], check: g.quiz.slice(0, 4).map((q) => q.q.replace(/[。]$/, '') + '？'),
  }
}

interface Tpl { match: RegExp; model: Record<string, unknown> }

const TPLS: Tpl[] = [
  {
    match: /速度|运动|路程|快慢/,
    model: {
      title: '小明 10 秒跑了 60 米，他的平均速度是多少？', idea: '匀速直线运动：速度 = 路程 ÷ 时间',
      params: [
        { key: 's', label: '路程', unit: 'm', value: 60, min: 0, max: 200, step: 1, note: '跑过的距离' },
        { key: 't', label: '时间', unit: 's', value: 10, min: 1, max: 60, step: 0.5, note: '用了多长时间' },
      ],
      steps: [
        { key: 'v', label: '速度', unit: 'm/s', expr: 's / t', why: '速度等于路程除以时间' },
        { key: 'vk', label: '换算成千米每时', unit: 'km/h', expr: 'v * 3.6', why: '1 米每秒等于 3.6 千米每时' },
      ],
      target: 'v', plots: [{ x: 't', y: 'v', note: '路程不变时，用的时间越长，速度越慢' }], checks: [],
      variants: ['速度和时间已知，求路程：s = v × t', '要在 8 秒内跑完 60 米，速度至少多少？'],
    },
  },
  {
    match: /密度|质量/,
    model: {
      title: '质量 54 克、体积 20 立方厘米的金属块，密度是多少？', idea: '密度 = 质量 ÷ 体积，同种物质密度不变',
      params: [
        { key: 'm', label: '质量', unit: 'g', value: 54, min: 1, max: 200, step: 1, note: '' },
        { key: 'V', label: '体积', unit: 'cm³', value: 20, min: 1, max: 100, step: 1, note: '' },
      ],
      steps: [
        { key: 'rho', label: '密度', unit: 'g/cm³', expr: 'm / V', why: '密度等于质量除以体积' },
        { key: 'rhoSI', label: '换算成国际单位', unit: 'kg/m³', expr: 'rho * 1000', why: '1 克每立方厘米等于 1000 千克每立方米' },
      ],
      target: 'rho', plots: [{ x: 'V', y: 'rho', note: '质量不变时，体积越大密度越小；但同一种物质切开，质量和体积一起变，密度不变' }],
      checks: [], variants: ['已知密度和体积，求质量：m = ρ × V', '这块金属可能是铝（2.7 克每立方厘米）吗？'],
    },
  },
  {
    match: /声|回声/,
    model: {
      title: '对着山崖喊一声，2 秒后听到回声，人离山崖多远？', idea: '回声：声音走了一个来回，距离是总路程的一半',
      params: [
        { key: 't', label: '听到回声的时间', unit: 's', value: 2, min: 0.2, max: 10, step: 0.1, note: '' },
        { key: 'v', label: '声速', unit: 'm/s', value: 340, min: 300, max: 360, step: 1, note: '15 ℃ 空气中约 340 米每秒' },
      ],
      steps: [
        { key: 's2', label: '声音走的总路程', unit: 'm', expr: 'v * t', why: '路程等于速度乘时间' },
        { key: 'd', label: '人到山崖的距离', unit: 'm', expr: 's2 / 2', why: '声音去了又回来，走了两倍的距离' },
      ],
      target: 'd', plots: [{ x: 't', y: 'd', note: '距离和回声时间成正比' }], checks: [],
      variants: ['人以 10 米每秒向山崖跑，边跑边喊，结果会怎样？', '在水里（声速约 1500 米每秒）测海底深度'],
    },
  },
  {
    match: /反射|入射|平面镜|折射/,
    model: {
      title: '入射角是 30° 时，反射光线和入射光线的夹角是多少？', idea: '光的反射定律：反射角等于入射角',
      params: [{ key: 'i', label: '入射角', unit: '°', value: 30, min: 0, max: 90, step: 1, note: '入射光线和法线的夹角' }],
      steps: [
        { key: 'r', label: '反射角', unit: '°', expr: 'i', why: '光反射时，反射角等于入射角' },
        { key: 'a', label: '反射光线和入射光线的夹角', unit: '°', expr: 'i + r', why: '两条光线分居法线两侧，夹角是两个角相加' },
        { key: 'm', label: '反射光线和镜面的夹角', unit: '°', expr: '90 - r', why: '法线和镜面垂直' },
      ],
      target: 'a', plots: [{ x: 'i', y: 'a', note: '入射角每增大 1°，两条光线的夹角增大 2°' }],
      checks: [{ expr: 'i', op: '<=', value: 90, message: '入射角不会超过 90°' }],
      variants: ['光线垂直照到镜面（入射角 0°）会怎样？', '要让反射光线水平射出，镜子应该怎么放？'],
    },
  },
  {
    match: /电流|电压|电阻|欧姆|串联|并联/,
    model: {
      title: '两个电阻串联接在 6 V 电源上，电路中的电流是多少？', idea: '串联电路：总电阻等于各电阻之和，电流处处相等',
      params: [
        { key: 'U', label: '电源电压', unit: 'V', value: 6, min: 1, max: 24, step: 0.5, note: '' },
        { key: 'R1', label: '电阻 R1', unit: 'Ω', value: 10, min: 1, max: 100, step: 1, note: '' },
        { key: 'R2', label: '电阻 R2', unit: 'Ω', value: 20, min: 1, max: 100, step: 1, note: '' },
      ],
      steps: [
        { key: 'R', label: '总电阻', unit: 'Ω', expr: 'R1 + R2', why: '串联电路的总电阻等于各电阻之和' },
        { key: 'I', label: '电流', unit: 'A', expr: 'U / R', why: '欧姆定律：电流等于电压除以电阻' },
        { key: 'U1', label: 'R1 两端电压', unit: 'V', expr: 'I * R1', why: '串联电路电流处处相等' },
      ],
      target: 'I', plots: [{ x: 'R2', y: 'I', note: 'R2 越大，总电阻越大，电流越小' }], checks: [],
      variants: ['把两个电阻改成并联，电流变成多少？', '想让 R1 两端电压是 4 V，R2 应该多大？'],
    },
  },
  {
    match: /方程|一元一次|移项/,
    model: {
      title: '解方程 a·x + b = c', idea: '一元一次方程：移项、系数化为 1',
      params: [
        { key: 'a', label: '系数 a', unit: '', value: 3, min: -10, max: 10, step: 1, note: '不能为 0' },
        { key: 'b', label: '常数 b', unit: '', value: 5, min: -20, max: 20, step: 1, note: '' },
        { key: 'c', label: '右边 c', unit: '', value: 20, min: -20, max: 40, step: 1, note: '' },
      ],
      steps: [
        { key: 'rhs', label: '移项后右边', unit: '', expr: 'c - b', why: '把 b 移到右边要变号' },
        { key: 'x', label: '解 x', unit: '', expr: 'rhs / a', why: '两边同时除以系数 a' },
      ],
      target: 'x', plots: [{ x: 'c', y: 'x', note: 'c 每增加 a，解就增加 1' }],
      checks: [{ expr: 'abs(a)', op: '>', value: 0, message: '系数 a 是 0 时就不是一元一次方程了' }],
      variants: ['a 换成负数，解会怎样变？', '列方程：一个数的 3 倍加 5 等于 20'],
    },
  },
  {
    match: /守恒|化学|反应|质量分数/,
    model: {
      title: '把 a 克食盐溶进 b 克水里，溶液的溶质质量分数是多少？', idea: '溶质质量分数 = 溶质质量 ÷ 溶液质量',
      params: [
        { key: 'a', label: '食盐', unit: 'g', value: 10, min: 0, max: 50, step: 1, note: '' },
        { key: 'b', label: '水', unit: 'g', value: 90, min: 10, max: 200, step: 1, note: '' },
      ],
      steps: [
        { key: 'total', label: '溶液质量', unit: 'g', expr: 'a + b', why: '溶解前后总质量不变（质量守恒）' },
        { key: 'w', label: '溶质质量分数', unit: '%', expr: 'a / total * 100', why: '溶质质量除以溶液质量' },
      ],
      target: 'w', plots: [{ x: 'a', y: 'w', note: '加的盐越多，浓度越高，但不是正比' }], checks: [],
      variants: ['再加 100 克水稀释，浓度变成多少？', '要配 200 克 5% 的盐水，要多少盐？'],
    },
  },
]

export function demoModel(ctx: ModelCtx): unknown {
  const text = `${ctx.problem} ${ctx.lesson.title} ${ctx.lesson.edges.map((e) => e.text).join(' ')}`
  const t = TPLS.find((x) => x.match.test(`${ctx.problem} ${ctx.lesson.title}`)) ?? TPLS.find((x) => x.match.test(text)) ?? TPLS[0]
  return t.model
}
