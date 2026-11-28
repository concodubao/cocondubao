import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { sentryVitePlugin } from "@sentry/vite-plugin"

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon-64.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Cò Con Dự báo',
        short_name: 'CòCon',
        description: 'Trợ lý nông nghiệp thông minh',
        theme_color: '#4B230A',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          // Sinh từ /cocon-icon-bg.png (đúng kích thước khai báo). Bản maskable có
          // nền + lề để mũ/mỏ không bị launcher Android cắt (vùng an toàn 80%).
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,ico,png}'],
        // Nạp push/notificationclick handlers vào SW production (workbox generateSW
        // không tự có). Trước đây handler chỉ nằm ở public/sw.js → bị ghi đè khi
        // build → production không hiện thông báo đẩy.
        importScripts: ['push-sw.js'],
        runtimeCaching: [
          {
            // Responses containing private photo links and handoff status must be fresh.
            urlPattern: /^https?:\/\/[^/]+\/api\/v1\/(?:chat\/(?:messages|handoffs)|(?:engineer|knowledge)\/(?:queue|history))(?:[/?]|$)/i,
            handler: 'NetworkOnly',
          },
          {
            // API: NetworkFirst — online lấy mới; offline/sóng yếu rơi về bản cache
            // gần nhất sau 4s thay vì treo. Giữ 1 ngày để nông dân đọc lại offline.
            // Khớp host backend: Render (hiện tại) + Railway (máy dự phòng). Trước đây
            // chỉ khớp *.railway.app → từ khi chuyển sang Render cache này không còn chạy.
            urlPattern: /^https:\/\/[^/]+\.(onrender\.com|railway\.app)\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            }
          },
          {
            // Ảnh trên Supabase Storage (sâu bệnh, cộng đồng, thông báo) — bất biến
            // theo tên file nên CacheFirst, giữ 30 ngày để xem offline.
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/images\/(?!pest-images\/)/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'image-cache',
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            }
          },
          {
            // Google Fonts (Material Symbols + Noto Sans) để icon/chữ không vỡ offline
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            }
          }
        ]
      }
    }),
    sentryVitePlugin({
      org: process.env.SENTRY_ORG || "cocon-du-bao",
      project: process.env.SENTRY_PROJECT || "frontend",
      authToken: process.env.SENTRY_AUTH_TOKEN,
      disable: !process.env.SENTRY_AUTH_TOKEN, // Disable nếu không có token để khỏi lỗi build ở máy dev
    })
  ],
  build: {
    sourcemap: true, // Sentry cần sourcemap để giải mã lỗi
    rollupOptions: {
      output: {
        // Tách vendor nặng & ít đổi (react/supabase/sentry/query) thành chunk riêng để
        // trình duyệt cache lâu dài — mỗi lần sửa code app KHÔNG bắt tải lại cả đống lib.
        // Trước đây gộp hết vào 1 chunk ~653KB. (Trang nông dân được lazy-load ở App.jsx.)
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (/[\\/]react(-dom|-router-dom)?[\\/]|[\\/]scheduler[\\/]/.test(id)) return 'react-vendor'
          if (id.includes('@sentry'))   return 'sentry'
          if (id.includes('@tanstack')) return 'query'
        },
      },
    },
  },
  server: {
    port: 5173,
    // Proxy để tránh CORS khi dev
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  }
})
