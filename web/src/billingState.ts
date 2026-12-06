import { ref } from 'vue'
import type { BillingView, Paywall } from '@shared/billing'

/**
 * 全局的付费墙状态：任何接口返回 402，都把原因放到这里，App 里的升级弹窗看到就弹出来。
 */
export const paywall = ref<(Paywall & { message: string }) | null>(null)
export const billing = ref<BillingView | null>(null)

export function showPaywall(p: Paywall, message: string) {
  paywall.value = { ...p, message }
}
