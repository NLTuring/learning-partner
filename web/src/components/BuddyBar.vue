<script setup lang="ts">
import { onMounted } from 'vue'
import { PLANS } from '@shared/billing'
import { billing } from '../billingState'
import { buddy } from '../buddyApi'
import { meta } from '../prefs'
import BrandLogo from './BrandLogo.vue'
import Icon from './Icon.vue'

onMounted(() => {
  if (!billing.value) buddy.billing().then((b) => (billing.value = b)).catch(() => {})
})
</script>

<template>
  <header class="bar">
    <RouterLink to="/" class="logo" aria-label="Learning Partner 首页">
      <span class="mark"><BrandLogo :size="30" /></span>
      <b class="bd-display">Learning Partner</b>
    </RouterLink>
    <slot />
    <nav class="links">
      <RouterLink v-if="meta?.configError" to="/settings#model" class="demo bad" :title="meta.configError">模型配置有误</RouterLink>
      <RouterLink v-else-if="meta?.demo" to="/settings#model" class="demo" title="还没接入大模型，阿博和小问由简单规则扮演。点这里接入">演示模式 · 去接入</RouterLink>
      <RouterLink v-else-if="meta?.provider" to="/settings#model" class="demo live" :title="`${meta.provider} · ${meta.models?.student ?? ''}`">
        <i class="dot" />{{ meta.models?.student }}<template v-if="meta.effort"> · {{ meta.effort }}</template>
      </RouterLink>
      <RouterLink to="/"><Icon name="book" /> 书架</RouterLink>
      <RouterLink to="/memory"><Icon name="cpu" /> 记忆中心</RouterLink>
      <RouterLink to="/pricing" class="plan" :class="billing?.plan">
        <Icon name="star" /> {{ billing && billing.plan !== 'free' ? PLANS[billing.plan].name : '升级' }}
      </RouterLink>
      <RouterLink to="/feynman"><Icon name="chat" /> 费曼练习</RouterLink>
      <RouterLink to="/settings"><Icon name="sliders" /> 设置</RouterLink>
    </nav>
  </header>
</template>

<style scoped>
.bar { display: flex; align-items: center; gap: 1rem; padding: 0.9rem clamp(1rem, 3vw, 2.4rem); position: relative; z-index: 5; }
.logo { display: inline-flex; align-items: center; gap: 0.55rem; text-decoration: none; color: var(--bd-ink); }
.mark { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 12px; background: var(--bd-sun); color: var(--bd-ink); border: var(--bd-line-thin); box-shadow: 2px 2px 0 var(--bd-ink); flex: none; }
.logo b { font-size: 1.45rem; }
.links { margin-left: auto; display: flex; align-items: center; gap: 0.3rem; }
.logo b { white-space: nowrap; }
.links a {
  white-space: nowrap; display: inline-flex; align-items: center; gap: 0.35em; padding: 0.4em 0.85em; border-radius: 999px; font-weight: 700; font-size: 0.9rem;
  color: var(--bd-ink); text-decoration: none; border: 2px solid transparent; transition: border-color 0.15s, background 0.15s;
}
.links a:hover { border-color: var(--bd-ink); background: var(--bd-paper); }
.links a.router-link-exact-active:not(.plan):not(.demo) { border-color: var(--bd-ink); background: var(--bd-paper); box-shadow: 2px 2px 0 var(--bd-ink); }
.links .plan { border: var(--bd-line-thin); background: var(--bd-ink); color: var(--bd-sun); }
.links .plan:hover { background: var(--bd-ink); }
.links .plan.pro, .links .plan.school { background: var(--bd-sun-2); color: var(--bd-ink); }
.links .demo.bad { color: var(--bd-red); }
.links .live { max-width: 22em; overflow: hidden; text-overflow: ellipsis; }
.links .live .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--bd-mint); box-shadow: 0 0 0 3px var(--bd-mint-soft); flex: none; }
.links .demo { border: var(--bd-line-thin); background: var(--bd-paper); box-shadow: 2px 2px 0 var(--bd-ink); font-size: 0.8rem; }
@media (max-width: 640px) {
  .links a:not(.demo):not(.plan) { font-size: 0; padding: 0.5em; gap: 0; }
  .links .demo { display: none; }
  .links .plan { padding: 0.4em 0.7em; font-size: 0.82rem; }
}
@media (max-width: 420px) {
  .bar { gap: 0.5rem; }
  .logo b { font-size: 1.2rem; }
}
</style>
