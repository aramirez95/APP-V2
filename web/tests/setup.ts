import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { USUARIO, usarPerfil } from './mockApi';

afterEach(() => {
  cleanup();
  if (typeof localStorage !== 'undefined') localStorage.clear(); // los tests de entorno node no lo tienen
  vi.unstubAllEnvs();
  usarPerfil(USUARIO);
});
