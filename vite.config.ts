import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * - `vite` / `vite build`: app normal; /api apunta al servidor del Cronista.
 * - `vite build --mode web`: versión web autocontenida (rutas relativas y
 *   nombres estables) para publicarla como página, p. ej. en claude.ai.
 */
export default defineConfig(({ mode }) => {
  const web = mode === 'web';
  const names = web
    ? { entryFileNames: 'assets/[name].js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' }
    : {};
  return {
    base: web ? './' : '/',
    plugins: [react()],
    worker: { format: 'es', rollupOptions: { output: names } },
    server: {
      port: 5173,
      proxy: {
        '/api': { target: 'http://localhost:8787', changeOrigin: true },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      outDir: web ? 'dist-web' : 'dist',
      rollupOptions: { output: names },
    },
  };
});
