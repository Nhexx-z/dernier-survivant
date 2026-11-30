import { defineConfig } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const server = process.env.DEV_SERVER || 'http://localhost:8080';

export default defineConfig({
  root,
  // Chemins relatifs : le site fonctionne à la racine d'un domaine comme dans un sous-dossier (GitHub Pages)
  base: process.env.VITE_BASE || './',
  publicDir: resolve(root, 'public'),
  server: {
    port: 5173,
    fs: { allow: [resolve(root, '..')] },
    proxy: { '/api': server, '/ws': { target: server.replace('http', 'ws'), ws: true } },
  },
  build: {
    outDir: resolve(root, 'dist'),
    emptyOutDir: true,
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
        play: resolve(root, 'play.html'),
        leaderboard: resolve(root, 'leaderboard.html'),
      },
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
