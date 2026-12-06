<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { PLANS } from '@shared/billing'
import { paywall } from '../billingState'
import Icon from './Icon.vue'

/** 任何接口返回 402 时弹出：说明哪个额度用完了，学习版能多给什么。 */
const router = useRouter()
const p = computed(() => paywall.value)
const WHAT = {
  turns: { t: '今天的对话次数用完了', more: `学习版每天 ${PLANS.pro.limits.turnsPerDay} 句` },
  ocr: { t: '拍照导入是学习版的功能', more: `学习版每月可以拍 ${PLANS.pro.limits.ocrPerMonth} 页` },
  books: { t: '书架放满了', more: '学习版不限课本数量' },
  lessons: { t: '免费版的课学完了', more: '学习版解锁全部课程' },
  weeklyReport: { t: '学习周报是学习版的功能', more: '每周告诉你学会了什么、忘了什么、下周先复习什么' },
} as const
function go() {
  paywall.value = null
  router.push('/pricing')
}
</script>

<template>
  <div v-if="p" class="ov" role="dialog" aria-modal="true" aria-labelledby="pw-title" @click.self="paywall = null">
    <div class="box">
      <h2 id="pw-title" class="bd-display">{{ WHAT[p.feature].t }}</h2>
      <p>{{ p.message }}</p>
      <p class="more"><Icon name="star" :stroke="2.4" /> {{ WHAT[p.feature].more }}，按年付每月 {{ (PLANS.pro.price!.year / 12).toFixed(1) }} 元。</p>
      <div class="row">
        <button class="bd-btn" @click="paywall = null">先不用</button>
        <button class="bd-btn ink" @click="go">看看学习版</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ov { position: fixed; inset: 0; z-index: 95; display: grid; place-items: center; padding: 1rem; background: rgba(29, 26, 43, 0.55); backdrop-filter: blur(3px); color: var(--bd-ink); }
.box { width: min(440px, 100%); background: var(--bd-paper); border: var(--bd-line); border-radius: 22px; box-shadow: 8px 8px 0 var(--bd-xw); padding: 1.2rem 1.3rem; animation: bd-in 0.24s var(--bd-ease); font-family: var(--font); }
h2 { margin: 0 0 0.4rem; font-size: 1.6rem; }
p { margin: 0 0 0.6rem; font-weight: 600; }
.more { display: flex; gap: 0.4rem; align-items: center; background: var(--bd-sun-2); border: 2px solid var(--bd-ink); border-radius: 12px; padding: 0.5rem 0.7rem; }
.row { display: flex; justify-content: flex-end; gap: 0.6rem; margin-top: 0.9rem; }
</style>
