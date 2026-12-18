import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: './',
  plugins: [vue()],
  define: { __APP_BUILD__: JSON.stringify(Date.now().toString(36)) },
})
