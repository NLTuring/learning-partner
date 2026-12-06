<script setup lang="ts">
import { onMounted } from 'vue'
import { useRoute } from 'vue-router'
import BuddyBar from './components/BuddyBar.vue'
import PaywallDialog from './components/PaywallDialog.vue'
import { loadMeta } from './prefs'

const route = useRoute()
onMounted(loadMeta)
</script>

<template>
  <!-- 全站同一个顶栏：沉浸式页面自己放，其余页面在这里放 -->
  <BuddyBar v-if="!route.meta.immersive" class="app-bar" />
  <RouterView v-slot="{ Component }">
    <Transition name="page" mode="out-in">
      <component :is="Component" :key="route.path" />
    </Transition>
  </RouterView>
  <PaywallDialog />
</template>

<style>
/* 普通页面顶上的顶栏吸顶 */
.app-bar { position: sticky; top: 0; background: var(--bd-sun); border-bottom: var(--bd-line); }
</style>
