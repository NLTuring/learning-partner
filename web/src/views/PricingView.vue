<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { PLANS, type BillingView, type Cycle, type Order, type PlanId } from '@shared/billing'
import { buddy } from '../buddyApi'
import { billing } from '../billingState'
import BuddyBar from '../components/BuddyBar.vue'
import Icon from '../components/Icon.vue'

const cycle = ref<Cycle>('year')
const order = ref<Order | null>(null)
const busy = ref(false)
const error = ref('')
const done = ref('')
const lead = ref({ school: '', contact: '', phone: '', classes: 1, note: '' })
const leadSent = ref(false)

const cur = computed<BillingView | null>(() => billing.value)
const plans = [PLANS.free, PLANS.pro, PLANS.school]
const yearSave = Math.round((1 - PLANS.pro.price!.year / (PLANS.pro.price!.month * 12)) * 100)
const perMonth = computed(() => (cycle.value === 'year' ? (PLANS.pro.price!.year / 12).toFixed(1) : String(PLANS.pro.price!.month)))
const fmt = (t: number | null) => (t ? new Date(t).toLocaleDateString('zh-CN') : '')
const usagePct = (used: number, lim: number | null) => (lim ? Math.min(100, Math.round((used / lim) * 100)) : 0)

async function load() {
  try {
    billing.value = await buddy.billing()
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function buy(plan: PlanId) {
  if (plan !== 'pro') return
  error.value = ''
  busy.value = true
  try {
    order.value = await buddy.checkout('pro', cycle.value)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
async function pay() {
  if (!order.value) return
  busy.value = true
  try {
    billing.value = await buddy.payDemo(order.value.id)
    done.value = `已开通学习版，有效期到 ${fmt(billing.value.expiresAt)}`
    order.value = null
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
async function cancelRenew() {
  if (!confirm('取消自动续费？到期前照常使用，到期后回到免费体验版。')) return
  billing.value = await buddy.cancelRenew()
}
async function sendLead() {
  error.value = ''
  try {
    await buddy.lead({ ...lead.value, classes: Number(lead.value.classes) || undefined, note: lead.value.note || undefined })
    leadSent.value = true
  } catch (e) {
    error.value = (e as Error).message
  }
}
onMounted(load)
</script>

<template>
  <div class="bd price">
    <BuddyBar />
    <main class="wrap">
      <header class="head">
        <h1 class="bd-display">选一个套餐</h1>
        <p>免费版够你教会小问一本书的前三课。整套教材、拍照导入和每周学习周报在学习版里。</p>
        <div class="cyc" role="radiogroup" aria-label="付费周期">
          <button role="radio" :aria-checked="cycle === 'month'" :class="{ on: cycle === 'month' }" @click="cycle = 'month'">按月</button>
          <button role="radio" :aria-checked="cycle === 'year'" :class="{ on: cycle === 'year' }" @click="cycle = 'year'">按年<em>省 {{ yearSave }}%</em></button>
        </div>
      </header>

      <p v-if="done" class="ok" role="status"><Icon name="check" :stroke="2.6" /> {{ done }}</p>
      <p v-if="error" class="err" role="alert">{{ error }}</p>

      <section class="plans">
        <article v-for="p in plans" :key="p.id" class="plan" :class="[p.id, { now: cur?.plan === p.id }]">
          <span v-if="p.id === 'pro'" class="ribbon">家长最常选</span>
          <h2 class="bd-display">{{ p.name }}</h2>
          <p class="tl">{{ p.tagline }}</p>
          <p class="pr">
            <template v-if="p.id === 'free'"><b class="bd-display">0</b> 元</template>
            <template v-else-if="p.price"><b class="bd-display">{{ perMonth }}</b> 元/月<small v-if="cycle === 'year'">按年付 {{ p.price.year }} 元</small></template>
            <template v-else><b class="bd-display">按班级</b><small>报价，含部署和培训</small></template>
          </p>
          <ul>
            <li v-for="f in p.features" :key="f"><Icon name="check" :size="16" :stroke="2.8" />{{ f }}</li>
          </ul>
          <div class="cta">
            <span v-if="cur?.plan === p.id" class="cur">当前套餐</span>
            <button v-else-if="p.id === 'pro'" class="bd-btn ink big" :disabled="busy" @click="buy('pro')">开通学习版</button>
            <a v-else-if="p.id === 'school'" class="bd-btn big" href="#school">联系我们</a>
          </div>
        </article>
      </section>

      <!-- 当前套餐与用量 -->
      <section v-if="cur" class="bd-card usage">
        <h2 class="bd-display">我的套餐：{{ PLANS[cur.plan].name }}</h2>
        <p v-if="cur.expiresAt" class="exp">有效期到 {{ fmt(cur.expiresAt) }}<template v-if="cur.autoRenew">，到期自动续费 · <button class="link" @click="cancelRenew">取消自动续费</button></template><template v-else>，到期后回到免费体验版</template></p>
        <ul class="meters">
          <li>
            <span>今天说了</span><b>{{ cur.usage.turnsToday }}<small> / {{ cur.limits.turnsPerDay ?? '不限' }} 句</small></b>
            <span class="bd-meter"><i :style="{ width: `${usagePct(cur.usage.turnsToday, cur.limits.turnsPerDay)}%` }" /></span>
          </li>
          <li>
            <span>课本</span><b>{{ cur.usage.books }}<small> / {{ cur.limits.books ?? '不限' }} 本</small></b>
            <span class="bd-meter"><i :style="{ width: `${usagePct(cur.usage.books, cur.limits.books)}%` }" /></span>
          </li>
          <li>
            <span>已备课</span><b>{{ cur.usage.lessons }}<small> / {{ cur.limits.lessons ?? '不限' }} 课</small></b>
            <span class="bd-meter"><i :style="{ width: `${usagePct(cur.usage.lessons, cur.limits.lessons)}%` }" /></span>
          </li>
          <li>
            <span>本月拍照识别</span><b>{{ cur.usage.ocrThisMonth }}<small> / {{ cur.limits.ocrPerMonth }} 页</small></b>
            <span class="bd-meter"><i :style="{ width: `${usagePct(cur.usage.ocrThisMonth, cur.limits.ocrPerMonth || 1)}%` }" /></span>
          </li>
        </ul>
        <details v-if="cur.orders.length" class="orders">
          <summary>订单记录（{{ cur.orders.length }}）</summary>
          <table>
            <thead><tr><th>时间</th><th>套餐</th><th>金额</th><th>状态</th></tr></thead>
            <tbody>
              <tr v-for="o in cur.orders" :key="o.id">
                <td>{{ fmt(o.createdAt) }}</td><td>{{ PLANS[o.plan].name }}（{{ o.cycle === 'year' ? '年' : '月' }}）</td>
                <td>¥{{ o.amount }}</td><td>{{ { pending: '待支付', paid: '已支付', cancelled: '已取消' }[o.status] }}</td>
              </tr>
            </tbody>
          </table>
        </details>
      </section>

      <!-- 学校版线索 -->
      <section id="school" class="bd-card lead">
        <div>
          <h2 class="bd-display">学校、培训机构</h2>
          <p>按班级开通，支持在学校的服务器上本地部署，学生的学习记录不出校。留下联系方式，我们按班级数报价。</p>
        </div>
        <form v-if="!leadSent" @submit.prevent="sendLead">
          <label>学校或机构<input v-model="lead.school" class="bd-field" required maxlength="60" /></label>
          <label>联系人<input v-model="lead.contact" class="bd-field" required maxlength="30" /></label>
          <label>电话<input v-model="lead.phone" class="bd-field" required maxlength="30" inputmode="tel" /></label>
          <label>班级数<input v-model.number="lead.classes" class="bd-field" type="number" min="1" max="500" /></label>
          <label class="wide">想了解什么（选填）<input v-model="lead.note" class="bd-field" maxlength="300" /></label>
          <button class="bd-btn abo" type="submit">提交</button>
        </form>
        <p v-else class="ok"><Icon name="check" :stroke="2.6" /> 收到了，我们会尽快联系你。</p>
      </section>
    </main>

    <!-- 演示支付 -->
    <div v-if="order" class="overlay bd-ov" role="dialog" aria-modal="true" aria-labelledby="pay-title" @click.self="order = null">
      <div class="paybox bd-card">
        <h2 id="pay-title" class="bd-display">确认订单</h2>
        <dl>
          <dt>套餐</dt><dd>{{ PLANS[order.plan].name }}（{{ order.cycle === 'year' ? '一年' : '一个月' }}）</dd>
          <dt>金额</dt><dd><b class="bd-display">¥{{ order.amount }}</b></dd>
        </dl>
        <p class="demo">比赛演示版：点"模拟支付"直接开通，<b>不会扣款</b>。正式版会接入微信支付和支付宝。</p>
        <div class="row">
          <button class="bd-btn" @click="order = null">取消</button>
          <button class="bd-btn xw big" :disabled="busy || !cur?.demoPay" @click="pay">{{ busy ? '处理中…' : '模拟支付' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.price { padding-bottom: 4rem; }
.wrap { max-width: 1180px; margin: 0 auto; padding: 0 clamp(1rem, 3vw, 2.4rem); }
.head { text-align: center; margin: 0.6rem 0 1.6rem; }
.head h1 { margin: 0; font-size: clamp(2.4rem, 5vw, 3.6rem); }
.head p { margin: 0.4rem auto 1rem; max-width: 36em; font-weight: 500; }
.cyc { display: inline-flex; border: var(--bd-line); border-radius: 999px; overflow: hidden; background: #fff; box-shadow: var(--bd-shadow-sm); }
.cyc button { border: 0; background: none; padding: 0.5em 1.3em; font: 800 0.95rem var(--font); cursor: pointer; color: var(--bd-ink); display: inline-flex; gap: 0.4em; align-items: center; }
.cyc button.on { background: var(--bd-ink); color: var(--bd-sun); }
.cyc em { font-style: normal; font-size: 0.72rem; background: var(--bd-red); color: #fff; border-radius: 999px; padding: 0.05em 0.5em; }
.ok { display: flex; align-items: center; gap: 0.4rem; justify-content: center; font-weight: 800; color: #0f7f52; }
.err { text-align: center; color: #c42a1f; font-weight: 800; }

.plans { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1.2rem; align-items: stretch; margin-bottom: 1.6rem; }
.plan { position: relative; display: flex; flex-direction: column; background: var(--bd-paper); border: var(--bd-line); border-radius: 22px; box-shadow: var(--bd-shadow); padding: 1.3rem 1.3rem 1.2rem; }
.plan.pro { background: #fff; transform: translateY(-10px); box-shadow: 8px 8px 0 var(--bd-xw); }
.plan.now { outline: 4px solid var(--bd-mint); outline-offset: 3px; }
.ribbon { position: absolute; top: -14px; right: 18px; font: 800 0.8rem var(--font); background: var(--bd-xw); color: #fff; border: var(--bd-line-thin); border-radius: 999px; padding: 0.25em 0.8em; rotate: 3deg; }
.plan h2 { margin: 0; font-size: 1.8rem; }
.tl { margin: 0.2rem 0 0.8rem; font-size: 0.88rem; color: var(--bd-ink-2); font-weight: 600; min-height: 2.8em; }
.pr { margin: 0 0 0.9rem; font-weight: 800; }
.pr b { font-size: 2.8rem; line-height: 1; }
.pr small { display: block; font-size: 0.78rem; color: var(--bd-ink-2); font-weight: 700; margin-top: 0.2rem; }
.plan ul { list-style: none; margin: 0 0 1.2rem; padding: 0; display: grid; gap: 0.45rem; font-size: 0.9rem; font-weight: 600; }
.plan li { display: flex; gap: 0.45rem; align-items: flex-start; }
.plan li :deep(svg) { color: #0f7f52; margin-top: 0.15em; }
.cta { margin-top: auto; }
.cta .bd-btn { width: 100%; }
.cur { display: block; text-align: center; font-weight: 800; padding: 0.7em; border: 3px dashed var(--bd-mint); border-radius: 999px; color: #0f7f52; }

.usage { padding: 1.1rem 1.3rem 1.2rem; margin-bottom: 1.4rem; }
.usage h2 { margin: 0 0 0.2rem; font-size: 1.6rem; }
.exp { margin: 0.3rem 0 0.8rem; font-weight: 600; font-size: 0.9rem; }
.link { border: 0; background: none; color: #1f45c2; font: inherit; font-weight: 700; text-decoration: underline; cursor: pointer; padding: 0; }
.meters { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.8rem; }
.meters li { display: grid; gap: 0.25rem; background: #fff; border: var(--bd-line-thin); border-radius: 14px; padding: 0.6rem 0.8rem; }
.meters span:first-child { font-size: 0.78rem; font-weight: 700; color: var(--bd-ink-2); }
.meters b { font-size: 1.5rem; font-family: var(--bd-display); }
.meters small { font-size: 0.75rem; font-family: var(--font); color: var(--bd-ink-2); }
.meters .bd-meter { width: 100%; height: 9px; }
.orders { margin-top: 0.9rem; font-size: 0.85rem; }
.orders summary { cursor: pointer; font-weight: 800; }
.orders table { width: 100%; border-collapse: collapse; margin-top: 0.5rem; }
.orders th, .orders td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px dashed rgba(29, 26, 43, 0.2); }

.lead { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 1.4rem; padding: 1.2rem 1.3rem; background: var(--bd-abo-soft); }
.lead h2 { margin: 0 0 0.3rem; font-size: 1.6rem; }
.lead p { margin: 0; font-weight: 500; }
.lead form { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; align-items: end; }
.lead label { display: grid; gap: 0.25rem; font-size: 0.82rem; font-weight: 800; }
.lead .wide { grid-column: 1 / -1; }

.bd-ov { background: rgba(29, 26, 43, 0.55); backdrop-filter: blur(3px); }
.paybox { width: min(420px, 100%); padding: 1.2rem 1.3rem; animation: bd-in 0.24s var(--bd-ease); }
.paybox h2 { margin: 0 0 0.6rem; font-size: 1.7rem; }
.paybox dl { display: grid; grid-template-columns: auto 1fr; gap: 0.3rem 1rem; margin: 0 0 0.8rem; font-weight: 700; }
.paybox dd { margin: 0; }
.paybox dd b { font-size: 1.8rem; }
.demo { margin: 0 0 1rem; font-size: 0.85rem; background: var(--bd-sun-2); border: 2px dashed var(--bd-ink); border-radius: 12px; padding: 0.5rem 0.7rem; }
.row { display: flex; justify-content: flex-end; gap: 0.6rem; }

@media (max-width: 900px) {
  .plans, .lead { grid-template-columns: 1fr; }
  .plan.pro { transform: none; }
  .meters { grid-template-columns: repeat(2, 1fr); }
}
</style>
