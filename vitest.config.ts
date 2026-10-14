import { defineConfig } from 'vitest/config';

// Solo los tests de la API; el frontend (web/) tiene su propia configuración.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'] },
});
