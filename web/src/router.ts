import { createRouter, createWebHistory } from 'vue-router'
import ShelfHome from './views/ShelfHome.vue'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', component: ShelfHome, meta: { immersive: true } },
    { path: '/study/:id', component: () => import('./views/StudyView.vue'), meta: { immersive: true } },
    { path: '/memory', component: () => import('./views/MemoryView.vue'), meta: { immersive: true } },
    { path: '/pricing', component: () => import('./views/PricingView.vue'), meta: { immersive: true } },
    // 原费曼陪练的"讲给小问听"单概念模式，保留在 /feynman 下
    { path: '/feynman', component: () => import('./views/HomeView.vue') },
    { path: '/setup', component: () => import('./views/SetupView.vue') },
    { path: '/session/:id', component: () => import('./views/SessionView.vue'), meta: { immersive: true } },
    { path: '/report/:id', component: () => import('./views/ReportView.vue') },
    { path: '/shelf', component: () => import('./views/ShelfView.vue') },
    { path: '/settings', component: () => import('./views/SettingsView.vue') },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
})
