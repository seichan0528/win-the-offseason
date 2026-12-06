/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.ts'],
    // 12球団の生成を何十回も回す通しテストがあり、他プロセスで CPU が混むと既定の5秒を超えることがあるため
    testTimeout: 60000,
  },
})
