import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { USUARIO, args, conSesion, errorPg, esRpc, instalarApi } from './mockApi';

const ADMIN = { ...USUARIO, rol: 'superadmin' };
const ADMIN_FILA = { ...ADMIN, created_at: '' };
const pendiente = {
  id: '55555555-5555-4555-8555-555555555555',
  email: 'luis@example.com',
  nombre: 'Luis',
  rol: 'usuario',
  estado: 'pendiente',
  created_at: '',
};

async function montar(ruta: string) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument());
}

describe('usuarios (superadmin)', () => {
  it('el superadmin ve los pendientes y puede aprobarlos', async () => {
    conSesion(ADMIN);
    const { llamadas } = instalarApi((l) => {
      // Listado de perfiles (sin filtro por id): RLS devuelve todos al superadmin.
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [pendiente] };
      if (esRpc(l, 'cambiar_estado_usuario')) return { status: 200, body: { ...pendiente, estado: 'aprobado' } };
    });
    await montar('/usuarios');
    expect(await screen.findByText('luis@example.com')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    await screen.findByText('luis@example.com');
    const cambio = llamadas.find((l) => esRpc(l, 'cambiar_estado_usuario'));
    expect(cambio && args(cambio)).toEqual({ p_id: pendiente.id, p_estado: 'aprobado' });
  });

  it('edita el nombre y el rol de otra persona y avisa del resultado', async () => {
    conSesion(ADMIN);
    const aprobado = { ...pendiente, estado: 'aprobado' };
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [ADMIN_FILA, aprobado] };
      if (esRpc(l, 'actualizar_perfil_usuario')) {
        return { status: 200, body: { ...aprobado, nombre: 'Luis Pérez', rol: 'superadmin' } };
      }
    });
    await montar('/usuarios');
    fireEvent.click(await screen.findByRole('button', { name: 'Editar perfil de luis@example.com' }));
    fireEvent.change(screen.getByLabelText('Nombre de luis@example.com'), { target: { value: ' Luis Pérez ' } });
    fireEvent.change(screen.getByLabelText('Rol de luis@example.com'), { target: { value: 'superadmin' } });
    expect(screen.getByText('Podrá aprobar cuentas y cambiar perfiles.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Perfil de Luis Pérez actualizado.');
    const cambio = llamadas.find((l) => esRpc(l, 'actualizar_perfil_usuario'))!;
    expect(args(cambio)).toEqual({ p_id: pendiente.id, p_nombre: 'Luis Pérez', p_rol: 'superadmin' });
  });

  it('en su propia fila solo puede cambiar el nombre, y la barra superior lo refleja', async () => {
    conSesion(ADMIN);
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [ADMIN_FILA] };
      if (esRpc(l, 'actualizar_perfil_usuario')) return { status: 200, body: { ...ADMIN_FILA, nombre: 'Ana María' } };
    });
    await montar('/usuarios');
    fireEvent.click(await screen.findByRole('button', { name: `Editar perfil de ${USUARIO.email}` }));
    expect(screen.queryByLabelText(`Rol de ${USUARIO.email}`)).not.toBeInTheDocument();
    expect(screen.getByText('No puedes cambiar tu propio rol.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(`Nombre de ${USUARIO.email}`), { target: { value: 'Ana María' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await screen.findByRole('status');
    expect(args(llamadas.find((l) => esRpc(l, 'actualizar_perfil_usuario'))!)).toEqual({
      p_id: USUARIO.id,
      p_nombre: 'Ana María',
      p_rol: null,
    });
    expect(within(screen.getByRole('banner')).getByText('Ana María')).toBeInTheDocument();
  });

  it('no envía nada si no hay cambios ni con el nombre vacío, y muestra los errores de la base', async () => {
    conSesion(ADMIN);
    const aprobado = { ...pendiente, estado: 'aprobado' };
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [ADMIN_FILA, aprobado] };
      if (esRpc(l, 'actualizar_perfil_usuario')) return errorPg(403, 'Requiere permisos de superadministrador');
    });
    await montar('/usuarios');
    const editar = () => fireEvent.click(screen.getByRole('button', { name: 'Editar perfil de luis@example.com' }));
    const cambios = () => llamadas.filter((l) => esRpc(l, 'actualizar_perfil_usuario'));
    await screen.findByText('luis@example.com');

    editar();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(cambios()).toHaveLength(0);

    editar();
    fireEvent.change(screen.getByLabelText('Nombre de luis@example.com'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El nombre no puede quedar vacío.');
    expect(cambios()).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Nombre de luis@example.com'), { target: { value: 'Luis' } });
    fireEvent.change(screen.getByLabelText('Rol de luis@example.com'), { target: { value: 'superadmin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Requiere permisos de superadministrador');
  });

  it('bloquea con confirmación, avisa de sus procesos y desbloquea', async () => {
    conSesion(ADMIN);
    let luis = { ...pendiente, estado: 'aprobado' };
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [ADMIN_FILA, luis] };
      if (esRpc(l, 'procesos_por_propietario')) return { status: 200, body: [{ user_id: luis.id, total: 12 }] };
      if (esRpc(l, 'cambiar_estado_usuario')) {
        luis = { ...luis, estado: args(l).p_estado as string };
        return { status: 200, body: luis };
      }
    });
    await montar('/usuarios');
    fireEvent.click(await screen.findByRole('button', { name: 'Bloquear a luis@example.com' }));
    const confirmar = screen.getByRole('group', { name: 'Confirmar bloqueo de luis@example.com' });
    expect(llamadas.some((l) => esRpc(l, 'cambiar_estado_usuario'))).toBe(false);
    fireEvent.click(within(confirmar).getByRole('button', { name: 'Sí, bloquear' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Luis quedó bloqueado y ya no puede ingresar. Sus 12 procesos siguen a su nombre: puedes reasignarlos.',
    );
    expect(await screen.findByText('Bloqueado')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Desbloquear a luis@example.com' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Luis puede volver a ingresar.');
    expect(
      llamadas.filter((l) => esRpc(l, 'cambiar_estado_usuario')).map((l) => args(l).p_estado),
    ).toEqual(['bloqueado', 'aprobado']);
    // A un administrador no se le puede bloquear.
    expect(screen.queryByRole('button', { name: `Bloquear a ${ADMIN.email}` })).not.toBeInTheDocument();
  });

  it('restablece la contraseña de una cuenta: valida el largo, genera una clave y la envía', async () => {
    conSesion(ADMIN);
    const aprobado = { ...pendiente, estado: 'aprobado' };
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [ADMIN_FILA, aprobado] };
      if (esRpc(l, 'restablecer_contrasena')) return { status: 200, body: null };
    });
    await montar('/usuarios');
    // Nunca se ofrece sobre una cuenta administradora (ni la propia).
    await screen.findByText('luis@example.com');
    expect(screen.queryByRole('button', { name: 'Restablecer contraseña de ana@example.com' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restablecer contraseña de luis@example.com' }));
    const campo = screen.getByLabelText('Nueva contraseña de Luis');
    const enviar = screen.getByRole('button', { name: 'Restablecer' });
    fireEvent.change(campo, { target: { value: 'corta' } });
    expect(enviar).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    const generada = (campo as HTMLInputElement).value;
    expect(generada).toMatch(/^[A-Za-z2-9]{12}$/);
    expect(campo).toHaveAttribute('type', 'text');
    fireEvent.click(enviar);
    expect(await screen.findByText(/Contraseña de Luis restablecida/)).toBeInTheDocument();
    const llamada = llamadas.find((l) => esRpc(l, 'restablecer_contrasena'));
    expect(llamada && args(llamada)).toEqual({ p_id: pendiente.id, p_clave: generada });
    expect(screen.queryByLabelText('Nueva contraseña de Luis')).not.toBeInTheDocument();
  });

  it('elimina una cuenta con confirmación y avisa de los procesos que pasan al administrador', async () => {
    conSesion(ADMIN);
    const aprobado = { ...pendiente, estado: 'aprobado' };
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [ADMIN_FILA, aprobado] };
      if (esRpc(l, 'procesos_por_propietario')) return { status: 200, body: [{ user_id: aprobado.id, total: 3 }] };
      if (esRpc(l, 'eliminar_usuario')) return { status: 200, body: 3 };
    });
    await montar('/usuarios');
    expect(screen.queryByRole('button', { name: 'Eliminar a ana@example.com' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar a luis@example.com' }));
    expect(screen.getByText(/No se puede deshacer; sus 3 procesos pasarán a tu cuenta/)).toBeInTheDocument();
    expect(llamadas.some((l) => esRpc(l, 'eliminar_usuario'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    expect(await screen.findByText('Luis fue eliminado. Sus 3 procesos pasaron a tu cuenta.')).toBeInTheDocument();
    const c = llamadas.find((l) => esRpc(l, 'eliminar_usuario'));
    expect(c && args(c)).toEqual({ p_id: aprobado.id });
  });

  it('reasigna todos los procesos de una cuenta a otra aprobada', async () => {
    conSesion(ADMIN);
    const bloqueado = { ...pendiente, estado: 'bloqueado' };
    const marta = { ...pendiente, id: '66666666-6666-4666-8666-666666666666', email: 'marta@example.com', nombre: 'Marta', estado: 'aprobado' };
    let conteo = [{ user_id: bloqueado.id, total: 12 }];
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [ADMIN_FILA, bloqueado, marta] };
      if (esRpc(l, 'procesos_por_propietario')) return { status: 200, body: conteo };
      if (esRpc(l, 'reasignar_procesos_de_usuario')) {
        conteo = [{ user_id: marta.id, total: 12 }];
        return { status: 200, body: 12 };
      }
    });
    await montar('/usuarios');
    fireEvent.click(await screen.findByRole('button', { name: 'Reasignar procesos de luis@example.com' }));
    const destino = screen.getByLabelText('Reasignar los 12 procesos de Luis a');
    // Solo cuentas aprobadas y distintas del origen.
    expect(within(destino).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Elige una cuenta…',
      `${ADMIN.nombre} (${ADMIN.email})`,
      'Marta (marta@example.com)',
    ]);
    fireEvent.change(destino, { target: { value: marta.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Reasignar' }));
    expect(await screen.findByRole('status')).toHaveTextContent('12 procesos de Luis pasaron a Marta.');
    const r = llamadas.find((l) => esRpc(l, 'reasignar_procesos_de_usuario'));
    expect(r && args(r)).toEqual({ p_origen: bloqueado.id, p_destino: marta.id });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reasignar procesos de luis@example.com' })).not.toBeInTheDocument());
  });

  it('un usuario normal no accede a /usuarios ni ve el enlace', async () => {
    conSesion();
    instalarApi();
    await montar('/usuarios');
    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Usuarios' })).toBeNull();
  });
});
