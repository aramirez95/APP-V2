import { createApp } from './app.js';
import { config } from './config/env.js';
import { fabricaSupabase } from './lib/supabase.js';

if (!config.supabaseUrl || !config.supabaseAnonKey) {
  console.error('Define SUPABASE_URL y SUPABASE_ANON_KEY (ver .env.example).');
  process.exit(1);
}

const server = createApp({
  datos: fabricaSupabase(config.supabaseUrl, config.supabaseAnonKey),
  corsOrigins: config.corsOrigins,
  supabaseUrl: config.supabaseUrl,
  webDist: config.webDist,
}).listen(config.port, () => {
  console.log(`LBS escuchando en http://localhost:${config.port}`);
});

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(senal, () => server.close(() => process.exit(0)));
}
