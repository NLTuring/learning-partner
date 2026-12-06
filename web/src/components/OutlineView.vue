<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Outline, OutlineNode } from '@shared/abo'
import type { BeliefView } from '@shared/buddy'

/**
 * 阿博整理的知识大纲。每一条旁边标出小问现在对它的掌握（懂了 / 想错了 / 模糊 / 还没教），
 * 一眼看出哪几块还没讲给小问；点"折叠"只看第一层。
 */
const props = defineProps<{ outline: Outline; brain: BeliefView[] }>()
const open = ref<Set<number>>(new Set(props.outline.nodes.map((_, i) => i)))
const state = computed(() => new Map(props.brain.map((b) => [b.edge, b.fading ? 'fading' : b.state])))

const LABEL: Record<string, string> = { right: '小问懂了', wrong: '小问想错了', vague: '小问只知道个大概', fading: '小问快忘了', none: '还没教给小问' }
/** 一条要点的掌握：所有关系都懂了才算懂了；有一条想错就算想错。 */
function mastery(n: OutlineNode): string | null {
  if (!n.edges.length) return null
  const ss = n.edges.map((e) => state.value.get(e) ?? 'none')
  if (ss.includes('wrong')) return 'wrong'
  if (ss.every((s) => s === 'right')) return 'right'
  if (ss.includes('fading')) return 'fading'
  if (ss.some((s) => s === 'right' || s === 'vague')) return 'vague'
  return 'none'
}
const toggle = (i: number) => {
  const s = new Set(open.value)
  if (s.has(i)) s.delete(i)
  else s.add(i)
  open.value = s
}
const allOpen = computed(() => open.value.size === props.outline.nodes.length)
const toggleAll = () => (open.value = allOpen.value ? new Set() : new Set(props.outline.nodes.map((_, i) => i)))
</script>

<template>
  <article class="ol">
    <header>
      <h3 class="bd-display">{{ outline.title }}</h3>
      <p class="gist">{{ outline.gist }}</p>
      <div class="legend">
        <span v-for="k in ['right', 'vague', 'wrong', 'none']" :key="k" :class="['m', k]">{{ LABEL[k] }}</span>
        <button type="button" class="fold" @click="toggleAll">{{ allOpen ? '只看大块' : '全部展开' }}</button>
      </div>
    </header>
    <ol class="lv1">
      <li v-for="(n, i) in outline.nodes" :key="i">
        <button type="button" class="h1" :aria-expanded="open.has(i)" @click="toggle(i)">
          <span class="no bd-display">{{ i + 1 }}</span>
          <span class="t">{{ n.title }}</span>
          <span v-if="mastery(n)" :class="['m', mastery(n)]" :title="LABEL[mastery(n)!]" />
          <span v-if="n.page" class="pg">第 {{ n.page }} 页</span>
        </button>
        <div v-show="open.has(i)" class="body">
          <p v-if="n.note" class="desc">{{ n.note }}</p>
          <p v-if="n.pitfall" class="pit">容易错：{{ n.pitfall }}</p>
          <ul v-if="n.children.length" class="lv2">
            <li v-for="(c, j) in n.children" :key="j">
              <p class="t2">
                <span v-if="mastery(c)" :class="['m', mastery(c)]" :title="LABEL[mastery(c)!]" />
                <b>{{ c.title }}</b><small v-if="c.page"> · 第 {{ c.page }} 页</small>
              </p>
              <p v-if="c.note && c.note !== c.title" class="desc">{{ c.note }}</p>
              <p v-if="c.pitfall" class="pit">容易错：{{ c.pitfall }}</p>
              <ul v-if="c.children.length" class="lv3">
                <li v-for="(d, k) in c.children" :key="k"><b>{{ d.title }}</b><template v-if="d.note"> — {{ d.note }}</template></li>
              </ul>
            </li>
          </ul>
        </div>
      </li>
    </ol>
    <section v-if="outline.links.length" class="links">
      <h4>和前后知识的联系</h4>
      <ul><li v-for="(l, i) in outline.links" :key="i">{{ l }}</li></ul>
    </section>
    <section v-if="outline.check.length" class="check">
      <h4>看完问问自己</h4>
      <ol><li v-for="(q, i) in outline.check" :key="i">{{ q }}</li></ol>
    </section>
  </article>
</template>

<style scoped>
.ol { display: grid; gap: 0.7rem; }
h3 { margin: 0; font-size: 1.35rem; }
.gist { margin: 0.2rem 0 0.4rem; font-weight: 600; font-size: 0.9rem; }
.legend { display: flex; flex-wrap: wrap; gap: 0.3rem 0.7rem; align-items: center; font-size: 0.72rem; font-weight: 700; color: var(--bd-ink-2); }
.legend .m { display: inline-flex; align-items: center; gap: 0.3em; width: auto; height: auto; border: 0; background: none; }
.legend .m::before { content: ""; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--bd-ink); background: var(--c); }
.fold { margin-left: auto; border: 2px solid var(--bd-ink); background: var(--bd-paper); border-radius: 999px; padding: 0.1em 0.7em; font: 800 0.72rem var(--font); cursor: pointer; }
.m { --c: #fff; flex: none; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--bd-ink); background: var(--c); display: inline-block; }
.m.right { --c: var(--bd-mint); }
.m.vague { --c: var(--bd-sun); }
.m.wrong { --c: var(--bd-red); }
.m.fading { --c: #c9c4d6; }
.m.none { --c: #fff; }
ol, ul { margin: 0; padding: 0; list-style: none; }
.lv1 { display: grid; gap: 0.55rem; }
.lv1 > li { border: var(--bd-line-thin); border-radius: 14px; background: #fff; overflow: hidden; }
.h1 { width: 100%; display: flex; align-items: center; gap: 0.5rem; padding: 0.55rem 0.75rem; border: 0; background: var(--bd-sun-2); cursor: pointer; font: inherit; color: var(--bd-ink); text-align: left; }
.h1[aria-expanded="true"] { border-bottom: 2px solid var(--bd-ink); }
.no { font-size: 1.25rem; line-height: 1; min-width: 1.2em; }
.t { font-weight: 800; flex: 1; min-width: 0; }
.pg { font-size: 0.72rem; font-weight: 800; background: var(--bd-ink); color: var(--bd-sun); border-radius: 999px; padding: 0.05em 0.55em; flex: none; }
.body { padding: 0.5rem 0.75rem 0.7rem; display: grid; gap: 0.35rem; }
.desc { margin: 0; font-size: 0.86rem; color: var(--bd-ink-2); font-weight: 500; }
.pit { margin: 0; font-size: 0.8rem; font-weight: 700; color: #b02a20; background: #ffe9e6; border-radius: 8px; padding: 0.2em 0.55em; }
.lv2 { display: grid; gap: 0.45rem; margin-top: 0.2rem; }
.lv2 > li { border-left: 3px solid var(--bd-ink); padding-left: 0.6rem; }
.t2 { margin: 0; display: flex; align-items: center; gap: 0.4rem; font-size: 0.92rem; }
.t2 small { color: var(--bd-ink-3); font-weight: 700; }
.lv3 { margin-top: 0.2rem; display: grid; gap: 0.15rem; font-size: 0.82rem; }
.lv3 li::before { content: "· "; }
h4 { margin: 0 0 0.25rem; font-size: 0.9rem; }
.links ul, .check ol { display: grid; gap: 0.2rem; font-size: 0.86rem; }
.links li::before { content: "↔ "; font-weight: 800; }
.check ol { counter-reset: q; }
.check li { counter-increment: q; }
.check li::before { content: counter(q) ". "; font-weight: 800; }
.check { background: var(--bd-abo-soft); border: var(--bd-line-thin); border-radius: 12px; padding: 0.55rem 0.75rem; }
</style>
