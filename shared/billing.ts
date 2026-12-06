/**
 * 订阅套餐。价格是暂定的，改这里一处就行，前后端共用。
 * 没有账号体系前，订阅绑定在本机的匿名用户标识上。
 */
export type PlanId = 'free' | 'pro' | 'school'
export type Cycle = 'month' | 'year'

export interface PlanLimits {
  /** null 表示不限。 */
  books: number | null
  /** 能备课（打开学习）的课数。 */
  lessons: number | null
  /** 每天给小问讲、问阿博的次数合计。 */
  turnsPerDay: number | null
  /** 每月拍照识别的页数。 */
  ocrPerMonth: number
  weeklyReport: boolean
}
export interface PlanInfo {
  id: PlanId; name: string; tagline: string
  /** 单位：元。学校版按班级报价，没有固定价格。 */
  price: Record<Cycle, number> | null
  limits: PlanLimits
  features: string[]
}

export const PLANS: Record<PlanId, PlanInfo> = {
  free: {
    id: 'free', name: '免费体验', tagline: '先试一本书，看看小问能不能被你教会',
    price: null,
    limits: { books: 1, lessons: 3, turnsPerDay: 40, ocrPerMonth: 0, weeklyReport: false },
    features: ['1 本课本，3 课', '每天和小问、阿博说 40 句', 'PDF 和粘贴文字导入', '记忆中心、遗忘曲线、复习提醒', '飞行棋'],
  },
  pro: {
    id: 'pro', name: '学习版', tagline: '整套教材都放进来，小问陪你学一学期',
    price: { month: 29, year: 238 },
    limits: { books: null, lessons: null, turnsPerDay: 400, ocrPerMonth: 300, weeklyReport: true },
    features: ['不限课本和课数', '每天 400 句（合理使用）', '拍照导入，每月 300 页', '每周学习周报：学会、讲通、遗忘、下周复习计划', '免费版的全部功能'],
  },
  school: {
    id: 'school', name: '学校版', tagline: '按班级开通，老师能看到全班的薄弱点',
    price: null,
    limits: { books: null, lessons: null, turnsPerDay: 400, ocrPerMonth: 1000, weeklyReport: true },
    features: ['按班级开通，统一导入校本教材', '本地部署，学生数据不出校', '老师看板：全班共同的薄弱点（规划中）', '学习版的全部功能'],
  },
}

export type Meter = 'turns' | 'ocr'
export interface Order {
  id: string; plan: PlanId; cycle: Cycle; amount: number; status: 'pending' | 'paid' | 'cancelled'
  createdAt: number; paidAt: number | null
  /** 支付渠道。正式上线前只有演示支付，不会真的扣款。 */
  channel: 'demo'
}
export interface BillingView {
  plan: PlanId; cycle: Cycle | null; expiresAt: number | null
  /** 到期后是否自动续费。演示支付不会真的续费，只是记录用户的选择。 */
  autoRenew: boolean
  limits: PlanLimits
  usage: { turnsToday: number; ocrThisMonth: number; books: number; lessons: number }
  orders: Order[]
  /** 是否开放演示支付。 */
  demoPay: boolean
}
/** 额度用完时接口返回 402，带上这些字段，网页据此弹出升级提示。 */
export interface Paywall { code: 'paywall'; feature: Meter | 'books' | 'lessons' | 'weeklyReport'; limit: number | null }

export interface LeadBody { school: string; contact: string; phone: string; classes?: number; note?: string }
