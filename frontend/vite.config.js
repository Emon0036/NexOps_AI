import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev-only proxy target. This is build tooling config, not exposed to the browser bundle.
const apiProxyTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: apiProxyTarget, changeOrigin: false },
      '/socket.io': { target: apiProxyTarget, changeOrigin: false, ws: true },
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  build: {
    sourcemap: false,
    rolldownOptions: {
      output: {
        // A slow phone waits for every request, so the icons are one file instead of one each, and
        // so are the small modules that every store page needs.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
              priority: 3,
            },
            { name: 'icons', test: /node_modules[\\/]lucide-react/, priority: 2 },
            { name: 'shared', test: /src[\\/]shared[\\/]/, minShareCount: 4, priority: 2 },
            {
              name: 'store',
              test: /src[\\/]features[\\/]store[\\/]/,
              minShareCount: 4,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    restoreMocks: true,
    css: false,
  },
});
