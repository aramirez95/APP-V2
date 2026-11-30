import { createClient } from '@supabase/supabase-js';

// Credenciales públicas del proyecto (Project Settings → API): la URL y la clave anon/publishable.
// Van en web/.env (ver web/.env.example), nunca en el código. La seguridad la dan las políticas RLS,
// no el secreto de esta clave: está pensada para viajar en el navegador.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
if (!url || !anonKey) {
  throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver web/.env.example).');
}

export const supabase = createClient(url, anonKey, {
  // fetch se resuelve en cada llamada (no al crear el cliente), así las pruebas pueden sustituirlo.
  global: { fetch: (...args) => fetch(...args) },
  // supabase-js reintenta las lecturas ante fallos de red (1 s, 2 s, 4 s); en las pruebas, no.
  db: { retry: import.meta.env.MODE !== 'test' },
});
