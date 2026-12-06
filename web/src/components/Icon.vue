<script setup lang="ts">
import { P, type IconName } from './icons'

withDefaults(defineProps<{ name: IconName; size?: number | string; stroke?: number; fill?: boolean }>(), { size: 18, stroke: 1.9, fill: false })
</script>

<template>
  <svg class="ico" :width="size" :height="size" viewBox="0 0 24 24" :fill="fill ? 'currentColor' : 'none'" stroke="currentColor"
    :stroke-width="stroke" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path :d="P[name]" />
  </svg>
</template>

<style scoped>
.ico { display: inline-block; flex: none; vertical-align: -0.18em; overflow: visible; }
</style>
