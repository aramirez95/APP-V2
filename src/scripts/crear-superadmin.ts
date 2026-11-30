// Uso: SUPERADMIN_EMAIL=... DATABASE_URL=... npm run superadmin   (o node dist/scripts/crear-superadmin.js)
// Convierte en superadmin (aprobado) una cuenta ya registrada en la app con Supabase Auth.
// Es la única forma de asignar ese rol: las políticas RLS no permiten que nadie lo cambie desde el navegador.
import { abrirAdmin } from '../db/connection.js';

const email = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
if (!email) {
  console.error('Define SUPERADMIN_EMAIL con el email de una cuenta ya registrada en la app.');
  process.exit(1);
}

const db = abrirAdmin();
try {
  const { rowCount } = await db.query(
    "UPDATE public.profiles SET rol = 'superadmin', estado = 'aprobado' WHERE email = $1",
    [email],
  );
  if (rowCount === 0) {
    console.error(`No hay ninguna cuenta con el email ${email}: regístrate primero en la app y vuelve a ejecutarlo.`);
    process.exitCode = 1;
  } else {
    console.log(`Superadmin: ${email}`);
  }
} finally {
  await db.close();
}
