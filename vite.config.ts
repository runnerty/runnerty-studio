import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The web app. In development the Studio server runs apart (scripts/dev.ts) and /api is proxied to it.
export default defineConfig({
  root: 'src/web',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../../dist/web', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.STUDIO_WEB_PORT ?? 5173),
    strictPort: true,
    proxy: { '/api': { target: process.env.STUDIO_API ?? 'http://127.0.0.1:4400', changeOrigin: false } }
  }
});
