import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import os from 'node:os';
import path from 'node:path';

const backendTarget = (
  process.env.VITE_PROXY_TARGET ||
  process.env.VITE_API_BASE_URL ||
  'http://127.0.0.1:8001'
).replace(/\/+$/, '');
const wsTarget = backendTarget.replace(/^http/i, 'ws');
const localHostName = os.hostname().toLowerCase();
const extraAllowedHosts = (process.env.VITE_ALLOWED_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

const sharedNetworkConfig = {
  host: process.env.VITE_HOST || '0.0.0.0',
  port: Number(process.env.VITE_PORT || 5174),
  strictPort: process.env.VITE_STRICT_PORT !== 'false',
  allowedHosts: [
    '.ts.net',
    '.trycloudflare.com',
    '.cfargotunnel.com',
    '.lhr.life',
    '.localhost.run',
    '.pinggy.link',
    '.pinggy-free.link',
    '.pinggy.net',
    '.pinggy.io',
    '.hf.space',
    '.onrender.com',
    '.local',
    localHostName,
    'localhost',
    '127.0.0.1',
    ...extraAllowedHosts,
  ].filter(Boolean),
  ...(process.env.VITE_HMR_CLIENT_PORT
    ? { hmr: { clientPort: Number(process.env.VITE_HMR_CLIENT_PORT) } }
    : {}),
  proxy: {
    '/api': {
      target: backendTarget,
      changeOrigin: true,
      xfwd: true,
    },
    '/ws': {
      target: wsTarget,
      changeOrigin: true,
      ws: true,
      xfwd: true,
    },
  },
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: sharedNetworkConfig,
  preview: sharedNetworkConfig,
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/monaco-editor') || id.includes('node_modules/@monaco-editor')) {
            return 'monaco';
          }
          if (id.includes('node_modules/@xyflow')) {
            return 'xyflow';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'icons';
          }
          if (id.includes('node_modules/react')) {
            return 'react-vendor';
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: ['tests/e2e/**'],
  },
});
