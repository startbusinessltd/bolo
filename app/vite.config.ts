import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8')) as { version?: string };

// FEAT-022 Part 3: the voice detector's runtime (onnxruntime-web, WASM only) is served as plain files at /vad/, next to the
// Silero model in public/vad/, so it works offline inside the APK. Not bundled: the app fetches them only when a call starts.
const ORT_DIST = fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/', import.meta.url));
const VAD_RUNTIME: Record<string, string> = { 'ort.wasm.bundle.min.mjs': 'text/javascript', 'ort-wasm-simd-threaded.wasm': 'application/wasm' };
function vadRuntime(): Plugin {
  return {
    name: 'bolo-vad-runtime',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url || '').split('?')[0].replace(/^.*\/vad\//, '');
        if (!(req.url || '').includes('/vad/') || !VAD_RUNTIME[name]) return next();
        res.setHeader('Content-Type', VAD_RUNTIME[name]); res.end(readFileSync(ORT_DIST + name));
      });
    },
    generateBundle() {
      for (const name of Object.keys(VAD_RUNTIME)) this.emitFile({ type: 'asset', fileName: `vad/${name}`, source: readFileSync(ORT_DIST + name) });
    },
  };
}

export default defineConfig({
  plugins: [react(), vadRuntime()],
  // App version comes from package.json (same source as the Android versionName).
  define: { __APP_VERSION__: JSON.stringify(pkg.version || '0.0.0') },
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
