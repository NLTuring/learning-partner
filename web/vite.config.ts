import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '')
  return {
    // 部署在子路径下时设 BASE_PATH，例如 /learn/；本地默认在根路径
    base: process.env.BASE_PATH || '/',
    plugins: [vue()],
    resolve: {
      alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) },
    },
    server: {
      port: Number(process.env.PORT || 5181),
      strictPort: true,
      proxy: { '/api': { target: `http://127.0.0.1:${env.API_PORT || '8787'}` } },
      fs: { allow: [root] },
    },
  }
})
