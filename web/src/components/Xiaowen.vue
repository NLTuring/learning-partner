<script setup lang="ts">
import { computed } from 'vue'
import { PERSONAS, type Mood, type Persona } from '@shared/types'

const props = withDefaults(defineProps<{
  persona?: Persona; mood?: Mood; talking?: boolean; level?: number; size?: number
  /** 视线方向，x、y 各在 -1～1 之间。不传时按表情决定眼睛看哪儿。 */
  look?: { x: number; y: number } | null
}>(), { persona: 'layman', mood: 'idle', talking: false, level: 0, size: 160, look: null })
const GLYPH: Record<Mood, string> = { idle: '?', listening: '?', thinking: '…', curious: '?', confused: '?', aha: '!', happy: '★', reciting: '♪' }
const LABEL: Record<Mood, string> = {
  idle: '发呆', listening: '在听', thinking: '在想', curious: '好奇', confused: '没听懂', aha: '恍然大悟', happy: '开心', reciting: '在复述',
}
const MOUTH: Partial<Record<Mood, string>> = {
  happy: 'M84 136 Q100 158 116 136 Z', confused: 'M86 142 Q93 136 100 142 T114 142',
  thinking: 'M91 142 L109 139', listening: 'M90 140 Q100 147 110 140',
}
const color = computed(() => PERSONAS[props.persona].color)
const eyeShift = computed(() => {
  if (props.look && ['idle', 'listening', 'curious'].includes(props.mood)) {
    const c = (v: number) => Math.max(-1, Math.min(1, v))
    return `translate(${(c(props.look.x) * 4.5).toFixed(2)}px,${(c(props.look.y) * 3.5).toFixed(2)}px)`
  }
  return ({ thinking: 'translate(3px,-4px)', reciting: 'translate(0,3px)', confused: 'translate(-2px,1px)' } as Record<string, string>)[props.mood] ?? 'none'
})
const spark = (x: number, y: number, s: number) =>
  `M${x} ${y - s}L${x + s * 0.3} ${y - s * 0.3}L${x + s} ${y}L${x + s * 0.3} ${y + s * 0.3}L${x} ${y + s}L${x - s * 0.3} ${y + s * 0.3}L${x - s} ${y}L${x - s * 0.3} ${y - s * 0.3}Z`
</script>

<template>
  <svg class="xw" :class="[`m-${mood}`, { talking }]" :width="size" :height="size" viewBox="0 0 200 200"
    role="img" :aria-label="`${PERSONAS[persona].name}：${LABEL[mood]}`">
    <ellipse class="shadow" cx="100" cy="190" rx="52" ry="7" />
    <g class="bob">
      <g class="lean">
        <path class="arm arm-l" d="M42 134 Q22 128 22 110" />
        <path class="arm arm-r" d="M158 134 Q178 128 178 110" />
        <path class="body" :fill="color" d="M100 64 C 148 64, 166 96, 164 128 C 162 162, 136 180, 100 180 C 64 180, 38 162, 36 128 C 34 96, 52 64, 100 64 Z" />
        <ellipse class="shine" cx="70" cy="90" rx="14" ry="8" transform="rotate(-25 70 90)" />
        <ellipse class="cheek" cx="60" cy="136" rx="10" ry="6" />
        <ellipse class="cheek" cx="140" cy="136" rx="10" ry="6" />
        <g class="eyes">
          <template v-if="mood === 'happy'">
            <path class="arc" d="M66 118 Q78 102 90 118" />
            <path class="arc" d="M110 118 Q122 102 134 118" />
          </template>
          <template v-else>
            <g v-for="x in [78, 122]" :key="x">
              <ellipse class="white" :cx="x" cy="114" :rx="mood === 'aha' ? 14 : 12" :ry="mood === 'aha' ? 16 : 14" />
              <g class="pupil" :style="{ transform: eyeShift }">
                <circle :cx="x + 1" cy="116" r="6.5" />
                <circle class="glint" :cx="x + 3.5" cy="112.5" r="2" />
              </g>
            </g>
          </template>
          <path v-if="mood === 'confused'" class="brow" d="M108 93 Q121 86 135 95" />
        </g>
        <g class="mouth">
          <ellipse v-if="talking" class="talk ink" cx="100" cy="143" rx="8" ry="6" />
          <ellipse v-else-if="mood === 'aha'" class="ink" cx="100" cy="144" rx="7" ry="9" />
          <path v-else :class="{ ink: mood === 'happy' }" :d="MOUTH[mood] ?? 'M88 138 Q100 150 112 138'" />
        </g>
        <g v-if="persona === 'kid'" class="acc">
          <path d="M56 88 Q100 38 144 88 Z" fill="#ff6b6b" />
          <path d="M118 84 Q150 78 172 90 Q150 96 120 92 Z" fill="#ff6b6b" />
          <circle cx="100" cy="64" r="4.5" fill="#fff" />
        </g>
        <g v-else-if="persona === 'layman'" class="acc glasses">
          <circle cx="78" cy="114" r="18" />
          <circle cx="122" cy="114" r="18" />
          <path d="M96 111 Q100 105 104 111" />
        </g>
        <g v-else class="acc">
          <path d="M60 86 Q62 56 100 54 Q138 56 140 86 Z" fill="#9a7657" />
          <path d="M60 78 L140 78" class="band" />
          <path d="M38 88 Q100 74 162 88 Q100 100 38 88 Z" fill="#7a5c43" />
          <g class="magnifier"><circle cx="184" cy="96" r="12" /><path d="M176 106 L166 120" /></g>
        </g>
        <g v-if="mood === 'reciting'" class="book">
          <path d="M70 150 L100 156 L130 150 L130 176 L100 182 L70 176 Z" />
          <path d="M100 156 L100 182 M78 160 L94 163 M106 163 L122 160" />
        </g>
        <g class="antenna" :style="{ '--lv': String(1 + level * 1.8) }">
          <path class="stalk" d="M100 68 C 95 52, 111 46, 106 34" />
          <circle class="bulb" cx="108" cy="24" r="16" />
          <text class="glyph" x="108" y="31.5" text-anchor="middle">{{ GLYPH[mood] }}</text>
        </g>
      </g>
      <path v-if="mood === 'confused'" class="sweat" d="M156 80 C 150 90, 150 96, 156 98 C 162 96, 162 90, 156 80 Z" />
      <g v-if="mood === 'thinking'" class="bubble">
        <circle cx="146" cy="44" r="4" /><circle cx="156" cy="32" r="6" />
        <ellipse cx="178" cy="14" rx="20" ry="13" />
        <g class="dots"><circle cx="170" cy="14" r="2.5" /><circle cx="178" cy="14" r="2.5" /><circle cx="186" cy="14" r="2.5" /></g>
      </g>
      <g v-if="mood === 'aha' || mood === 'happy'" class="sparks">
        <path :d="spark(48, 58, 9)" /><path :d="spark(160, 54, 7)" /><path :d="spark(182, 120, 6)" /><path :d="spark(20, 96, 6)" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.xw { overflow: visible; display: block; }
.body, .arm, .stalk, .bulb, .white, .arc, .brow, .mouth path, .acc path, .acc circle, .book path, .bubble circle, .bubble ellipse {
  stroke: var(--ink); stroke-linejoin: round; stroke-linecap: round;
}
.shadow { fill: rgba(43, 42, 51, 0.12); }
.body { stroke-width: 5; }
.arm { fill: none; stroke-width: 5; }
.shine { fill: rgba(255, 255, 255, 0.55); }
.cheek { fill: var(--pink); opacity: 0.65; }
.white { fill: #fff; stroke-width: 3; transition: rx 0.2s, ry 0.2s; }
.pupil circle { fill: var(--ink); }
.pupil .glint { fill: #fff; }
.pupil { transition: transform 0.18s var(--ease, ease-out); }
.arc, .brow { fill: none; stroke-width: 4.5; }
.eyes { animation: blink 4.2s infinite; transform-origin: 100px 114px; }
.mouth path { fill: none; stroke-width: 4.5; }
.mouth .ink { fill: var(--ink); stroke: var(--ink); stroke-width: 2; }
.talk { animation: talk 0.2s infinite alternate; transform-origin: 100px 143px; }
.acc path, .acc circle { stroke-width: 3.5; }
.glasses circle { fill: rgba(255, 255, 255, 0.18); }
.glasses path { fill: none; }
.band { stroke-width: 5 !important; stroke: #3d2c1f !important; }
.magnifier circle { fill: rgba(170, 215, 255, 0.55); }
.magnifier path { stroke-width: 6 !important; }
.book path { fill: #fff; stroke-width: 3; }
.stalk { fill: none; stroke-width: 5; }
.bulb { fill: #fff; stroke-width: 4; transition: fill 0.25s; }
.glyph { font: 900 22px "Arial Black", Arial, sans-serif; fill: var(--ink); user-select: none; }
.antenna { transform-origin: 100px 68px; animation: sway 3s ease-in-out infinite; }
.bob { transform-origin: 100px 180px; animation: bob 3.2s ease-in-out infinite; }
.lean { transform-origin: 100px 180px; transition: transform 0.35s cubic-bezier(0.3, 1.4, 0.5, 1); }
.m-listening .lean { transform: rotate(3deg) scale(1.02); }
.m-listening .antenna { animation: perk 0.5s ease-in-out infinite; }
.m-confused .lean { transform: rotate(-8deg); }
.m-confused .bulb { fill: #d6f0ff; }
.m-thinking .antenna { animation: sway 1.2s ease-in-out infinite; }
.m-curious .lean { transform: rotate(-3deg); }
.m-aha .bulb, .m-happy .bulb { fill: var(--sun); }
.m-aha .antenna { animation: aha-pop 0.6s cubic-bezier(0.2, 1.6, 0.4, 1); }
.m-aha .bob { animation: hop 0.42s ease-out 2; }
.m-happy .bob { animation: hop 0.8s ease-in-out infinite; }
.m-happy .arm-r, .m-aha .arm-r { animation: wave 0.35s ease-in-out infinite alternate; transform-origin: 158px 134px; }
.m-reciting .lean { transform: rotate(1deg); }
.sweat { fill: #9fdcff; stroke: var(--ink); stroke-width: 2.5; animation: drip 1.6s ease-in infinite; }
.bubble circle, .bubble ellipse { fill: #fff; stroke-width: 2.5; }
.dots circle { fill: var(--ink); stroke: none; animation: dot 1.2s infinite; }
.dots circle:nth-child(2) { animation-delay: 0.2s; }
.dots circle:nth-child(3) { animation-delay: 0.4s; }
.sparks path { fill: var(--sun); stroke: var(--ink); stroke-width: 2; transform-box: fill-box; transform-origin: center; animation: spark 0.9s ease-out infinite; }
.sparks path:nth-child(2) { animation-delay: 0.2s; }
.sparks path:nth-child(3) { animation-delay: 0.45s; }
.sparks path:nth-child(4) { animation-delay: 0.3s; }
@keyframes blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.1); } }
@keyframes talk { from { transform: scaleY(0.3); } to { transform: scaleY(1.15); } }
@keyframes sway { 0%, 100% { transform: rotate(-4deg); } 50% { transform: rotate(5deg); } }
@keyframes perk { 0%, 100% { transform: rotate(calc(-5deg * var(--lv))); } 50% { transform: rotate(calc(5deg * var(--lv))); } }
@keyframes aha-pop { 0% { transform: scale(0.6) rotate(-20deg); } 60% { transform: scale(1.35) rotate(8deg); } 100% { transform: scale(1); } }
@keyframes bob { 0%, 100% { transform: translateY(0) scale(1, 1); } 50% { transform: translateY(-4px) scale(1.01, 0.99); } }
@keyframes hop { 0%, 100% { transform: translateY(0); } 45%, 55% { transform: translateY(-14px); } }
@keyframes wave { from { transform: rotate(0); } to { transform: rotate(-38deg); } }
@keyframes drip { 0% { transform: translateY(-4px); opacity: 0; } 30% { opacity: 1; } 100% { transform: translateY(10px); opacity: 0; } }
@keyframes dot { 0%, 60%, 100% { opacity: 0.2; } 30% { opacity: 1; } }
@keyframes spark { 0% { transform: scale(0) rotate(0); } 50% { transform: scale(1.1) rotate(20deg); } 100% { transform: scale(0) rotate(40deg); } }
</style>
