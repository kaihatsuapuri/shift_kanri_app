import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // 相対パスでビルド：サブドメイン（komeda.example.com）でもサブパス（example.com/komeda/）でも同じビルドで動く
  base: './',
  server: {
    // 開発中は API を Node サーバー（npm run dev:server）へ転送
    proxy: { '/api': 'http://localhost:3000' },
  },
})
