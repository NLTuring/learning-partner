import { PLANS, type BillingView, type Cycle, type LeadBody, type Meter, type Order, type Paywall, type PlanId } from '../../../shared/billing'
import { HttpError, newId, str } from '../core/util'
import type { DocStore } from './store'

const DAY = 86400000

export interface Account {
  id: string; plan: PlanId; cycle: Cycle | null; expiresAt: number | null; autoRenew: boolean
  /** 计量：按"YYYY-MM-DD"记每天的对话句数，按"YYYY-MM"记每月的识图页数。只保留最近的。 */
  turns: Record<string, number>; ocr: Record<string, number>
  orders: Order[]
}
export interface Lead extends LeadBody { id: string; userId: string; at: number }

/** 额度用完时抛出，路由层转成 402。 */
export class PaywallError extends HttpError {
  paywall: Paywall
  constructor(p: Paywall, message: string) {
    super(402, message)
    this.paywall = p
  }
}

const dayKey = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 10) // 按北京时间切天
const monthKey = (t: number) => dayKey(t).slice(0, 7)

export interface BillingOptions {
  /** 是否开放演示支付（点一下就开通，不扣款）。正式上线接入支付渠道后关掉。 */
  demoPay: boolean
}

export function createBilling(st: { accounts: DocStore<Account>; leads: DocStore<Lead> }, clock: () => number, opts: BillingOptions) {
  async function account(u: string): Promise<Account> {
    const a = (await st.accounts.get(u)) ?? { id: u, plan: 'free', cycle: null, expiresAt: null, autoRenew: false, turns: {}, ocr: {}, orders: [] }
    // 到期自动回到免费版
    if (a.plan !== 'free' && a.expiresAt && a.expiresAt < clock()) return { ...a, plan: 'free', cycle: null, expiresAt: null, autoRenew: false }
    return a
  }
  const limitsOf = (a: Account) => PLANS[a.plan].limits

  /** 检查并记一次用量。超额就抛 PaywallError，不记数。 */
  async function meter(u: string, m: Meter, n = 1) {
    const a = await account(u)
    const now = clock()
    const L = limitsOf(a)
    if (m === 'turns') {
      const k = dayKey(now)
      const used = a.turns[k] ?? 0
      if (L.turnsPerDay !== null && used + n > L.turnsPerDay) {
        throw new PaywallError({ code: 'paywall', feature: 'turns', limit: L.turnsPerDay }, `今天的 ${L.turnsPerDay} 句已经用完了，明天再来，或者升级学习版`)
      }
      a.turns = { [k]: used + n }
    } else {
      const k = monthKey(now)
      const used = a.ocr[k] ?? 0
      if (used + n > L.ocrPerMonth) {
        throw new PaywallError({ code: 'paywall', feature: 'ocr', limit: L.ocrPerMonth },
          L.ocrPerMonth ? `这个月的 ${L.ocrPerMonth} 页拍照识别已经用完了` : '拍照导入是学习版的功能，免费版可以导入 PDF 或粘贴文字')
      }
      a.ocr = { [k]: used + n }
    }
    await st.accounts.put(a)
  }

  /** 数量上限（课本数、课数）检查，由引擎在创建前调用。 */
  async function checkCount(u: string, what: 'books' | 'lessons', current: number) {
    const L = limitsOf(await account(u))
    const lim = L[what]
    if (lim !== null && current >= lim) {
      throw new PaywallError({ code: 'paywall', feature: what, limit: lim },
        what === 'books' ? `免费版只能放 ${lim} 本课本，升级学习版可以放整套教材` : `免费版可以学 ${lim} 课，升级学习版解锁全部课程`)
    }
  }
  async function can(u: string, feature: 'weeklyReport') {
    return limitsOf(await account(u))[feature]
  }

  async function view(u: string, counts: { books: number; lessons: number }): Promise<BillingView> {
    const a = await account(u)
    const now = clock()
    return {
      plan: a.plan, cycle: a.cycle, expiresAt: a.expiresAt, autoRenew: a.autoRenew, limits: limitsOf(a),
      usage: { turnsToday: a.turns[dayKey(now)] ?? 0, ocrThisMonth: a.ocr[monthKey(now)] ?? 0, ...counts },
      orders: [...a.orders].reverse().slice(0, 20), demoPay: opts.demoPay,
    }
  }

  async function checkout(u: string, plan: PlanId, cycle: Cycle): Promise<Order> {
    const p = PLANS[plan]
    if (!p.price) throw new HttpError(400, plan === 'school' ? '学校版请留下联系方式，我们按班级报价' : '这个套餐不用付费')
    const a = await account(u)
    const o: Order = { id: newId(), plan, cycle, amount: p.price[cycle], status: 'pending', createdAt: clock(), paidAt: null, channel: 'demo' }
    a.orders = [...a.orders, o].slice(-50)
    await st.accounts.put(a)
    return o
  }

  /** 演示支付：直接把订单标成已支付并开通。续费时从原到期日往后顺延。 */
  async function payDemo(u: string, orderId: string): Promise<BillingView> {
    if (!opts.demoPay) throw new HttpError(403, '演示支付已关闭')
    const a = await account(u)
    const o = a.orders.find((x) => x.id === orderId)
    if (!o) throw new HttpError(404, '找不到这个订单')
    if (o.status !== 'pending') throw new HttpError(409, '这个订单已经处理过了')
    const now = clock()
    o.status = 'paid'
    o.paidAt = now
    const base = a.plan === o.plan && a.expiresAt && a.expiresAt > now ? a.expiresAt : now
    a.plan = o.plan
    a.cycle = o.cycle
    a.expiresAt = base + (o.cycle === 'year' ? 365 : 30) * DAY
    a.autoRenew = true
    await st.accounts.put(a)
    return view(u, { books: 0, lessons: 0 })
  }

  async function cancel(u: string) {
    const a = await account(u)
    // 取消自动续费：到期前照常使用，到期后回到免费版
    await st.accounts.put({ ...a, autoRenew: false })
  }

  async function lead(u: string, b: LeadBody) {
    const l: Lead = {
      id: newId(), userId: u, at: clock(), school: str(b.school, 60), contact: str(b.contact, 30), phone: str(b.phone, 30),
      classes: Number.isFinite(b.classes) ? Math.max(1, Math.min(500, Math.round(b.classes!))) : undefined, note: str(b.note, 300) || undefined,
    }
    if (!l.school || !l.contact || !/^[\d\s+-]{6,20}$/.test(l.phone)) throw new HttpError(400, '请填写学校、联系人和正确的电话')
    await st.leads.put(l)
    return { ok: true }
  }

  return {
    account, meter, checkCount, can, view, checkout, payDemo, cancel, lead,
    async deleteUser(u: string) {
      await st.accounts.remove(u)
      for (const l of await st.leads.list((x) => x.userId === u)) await st.leads.remove(l.id)
    },
  }
}
export type Billing = ReturnType<typeof createBilling>
