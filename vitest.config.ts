import { defineConfig } from 'vitest/config';

// Solo los tests de la API; el frontend (web/) tiene su propia configuración.
export default defineConfig({
  // Cada archivo arranca un Postgres embebido (PGlite) con el esquema de Supabase: la primera prueba tarda unos segundos.
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Con TEST_DATABASE_URL todos los archivos comparten una base: deben ejecutarse de uno en uno.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
