import type { Directive } from 'vue'

const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
let io: IntersectionObserver | null = null
function observer() {
  return (io ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue
      const el = e.target as HTMLElement
      el.classList.add('in')
      io!.unobserve(el)
      // 动画结束后撤掉标记，免得错开的延迟拖慢之后的悬停效果
      const done = (ev: TransitionEvent) => {
        if (ev.target !== el) return
        el.removeEventListener('transitionend', done)
        delete el.dataset.reveal
        el.classList.remove('in')
        el.style.removeProperty('--rd')
      }
      el.addEventListener('transitionend', done)
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }))
}

/** 元素进入视口时淡入上浮。值是错开的序号，每级晚 70ms。 */
export const reveal: Directive<HTMLElement, number | undefined> = {
  mounted(el, { value }) {
    if (typeof IntersectionObserver === 'undefined' || reduce()) return
    el.dataset.reveal = ''
    if (value) el.style.setProperty('--rd', `${Math.min(value, 10) * 70}ms`)
    observer().observe(el)
  },
  unmounted(el) {
    io?.unobserve(el)
  },
}

declare module 'vue' {
  interface GlobalDirectives {
    vReveal: typeof reveal
  }
}
