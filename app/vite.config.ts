import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // BOLO_API_TARGET: where `vite` / `vite preview` send /api (QA runs a built snapshot against its own API instance). Not part of the app bundle.
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (!id.includes('node_modules')) return undefined;
          if (/[\/]node_modules[\/](react|react-dom|react-router|react-router-dom|scheduler|@remix-run)[\/]/.test(id)) return 'vendor';
          if (/[\/]node_modules[\/]framer-motion[\/]/.test(id)) return 'framer';
          return undefined;
        },
      },
    },
  },
  server: { host: '127.0.0.1', proxy: { '/api': { target: process.env.BOLO_API_TARGET || 'http://127.0.0.1:8787', ws: true } } },
});
