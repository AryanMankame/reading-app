/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { offline } from './offline/plugin';

export default defineConfig({
  // Relative base so the static build works from any folder or host
  // (and later from inside the Tauri webview).
  base: './',
  plugins: [react(), offline()],
  worker: { format: 'es' },
  // sqlite-wasm loads its .wasm file relative to its own module; Vite's
  // dependency pre-bundling would break that path.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { target: 'es2022' },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
