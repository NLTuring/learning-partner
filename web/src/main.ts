import { createApp } from 'vue'
import '@fontsource/noto-serif-sc/700.css'
import 'lxgw-wenkai-webfont/lxgwwenkai-regular.css'
import 'lxgw-wenkai-webfont/lxgwwenkai-bold.css'
import App from './App.vue'
import { reveal } from './directives/reveal'
import { router } from './router'
import './styles/base.css'
import './styles/buddy.css'

createApp(App).use(router).directive('reveal', reveal).mount('#app')
