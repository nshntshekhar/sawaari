import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * @sawaari/shared is resolved to its TypeScript source rather than to the
 * built `dist`, so a change to a shared type shows up in the console without
 * a build step — the same arrangement the backend's and the app's Jest
 * configs use.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@sawaari/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['test/**/*.spec.ts'],
  },
});
