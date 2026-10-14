import { createApp } from './app.js';
import { config } from './config/env.js';
import { openDb } from './db/connection.js';

createApp({ db: openDb(config.dbPath) }).listen(config.port, () => {
  console.log(`LBS escuchando en http://localhost:${config.port}`);
});
