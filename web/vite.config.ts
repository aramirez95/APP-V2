/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // 5173 es el origen que la API permite por defecto en CORS_ORIGIN.
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['tests/setup.ts'],
    // Proyecto ficticio: las pruebas interceptan fetch y responden como Supabase.
    env: { VITE_SUPABASE_URL: 'http://supabase.test', VITE_SUPABASE_ANON_KEY: 'anon-de-prueba', VITE_API_URL: 'http://localhost:3000' },
  },
});
