/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * De dónde salen el Excel y los Word: 'navegador' (por defecto, se generan en el propio navegador) o 'api'
   * (API Express; solo para volver atrás, ver docs/MIGRACION-API.md).
   */
  readonly VITE_DOCUMENTOS?: 'navegador' | 'api';
}
