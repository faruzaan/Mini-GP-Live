import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: '/',
  plugins: [
    {
      name: 'play-html-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (!req.url) return next();
          const [path, query] = req.url.split('?');
          if (path === '/play' || path === '/play/') {
            req.url = `/play.html${query ? `?${query}` : ''}`;
          }
          next();
        });
      },
    },
  ],
  build: {
    target: 'es2020',
    outDir: 'dist',
    rollupOptions: {
      input: {
        host: resolve(import.meta.dirname, 'index.html'),
        play: resolve(import.meta.dirname, 'play.html'),
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3300', changeOrigin: false },
      '/socket.io': { target: 'http://127.0.0.1:3300', ws: true, changeOrigin: false },
    },
  },
});
