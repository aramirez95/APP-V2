import { Fragment, useState, type FormEvent } from 'react';
import {
  actualizarPerfil,
  cambiarEstadoUsuario,
  eliminarUsuario,
  listarUsuarios,
  procesosPorPropietario,
  reasignarProcesosDeUsuario,
  restablecerContrasena,
  type AccionCuenta,
  type Rol,
  type UsuarioAdmin,
} from '../api/admin';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ClaveNueva } from '../components/ClaveNueva';
import { Reasignar } from '../components/Reasignar';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';
import { ETIQUETA_ROL } from '../lib/permisos';

const ETIQUETA = {
  pendiente: 'Pendiente',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  bloqueado: 'Bloqueado',
} as const;
const plural = (n: number) => `${n} proceso${n === 1 ? '' : 's'}`;
const ROL: Record<Rol, string> = ETIQUETA_ROL;

export function UsuariosPage() {
  const { user, token, iniciarSesion } = useAuth();
  const usuarios = useApi((signal) => listarUsuarios(signal), []);
  const conteos = useApi((signal) => procesosPorPropietario(signal), []);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [editando, setEditando] = useState<{
    id: string;
    nombre: string;
    rol: Rol;
  } | null>(null);
  const [eliminando, setEliminando] = useState<string | null>(null);
  const [bloqueando, setBloqueando] = useState<string | null>(null);
  const [reasignandoDe, setReasignandoDe] = useState<string | null>(null);
  const [restableciendo, setRestableciendo] = useState<string | null>(null);

  async function cambiar(u: UsuarioAdmin, accion: AccionCuenta) {
    setError(null);
    setAviso(null);
    setOcupado(u.id);
    try {
      await cambiarEstadoUsuario(u.id, accion);
      setBloqueando(null);
      if (accion === 'bloquear') {
        const n = conteos.data?.get(u.id) ?? 0;
        setAviso(
          `${u.nombre} quedó bloqueado y ya no puede ingresar.` +
            (n > 0 ? ` Sus ${plural(n)} siguen a su nombre: puedes reasignarlos.` : ''),
        );
      } else if (accion === 'desbloquear') setAviso(`${u.nombre} puede volver a ingresar.`);
      usuarios.recargar();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar el usuario.');
    } finally {
      setOcupado(null);
    }
  }

  async function reasignarTodo(origen: UsuarioAdmin, destino: UsuarioAdmin) {
    setError(null);
    setAviso(null);
    try {
      const n = await reasignarProcesosDeUsuario(origen.id, destino.id);
      setReasignandoDe(null);
      setAviso(`${plural(n)} de ${origen.nombre} ${n === 1 ? 'pasó' : 'pasaron'} a ${destino.nombre}.`);
      conteos.recargar();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudieron reasignar los procesos.');
    }
  }

  async function eliminar(u: UsuarioAdmin) {
    setError(null);
    setAviso(null);
    setOcupado(u.id);
    try {
      const n = await eliminarUsuario(u.id);
      setEliminando(null);
      setRestableciendo(null);
      setReasignandoDe(null);
      setAviso(
        `${u.nombre} fue eliminado.` + (n > 0 ? ` Sus ${plural(n)} ${n === 1 ? 'pasó' : 'pasaron'} a tu cuenta.` : ''),
      );
      usuarios.recargar();
      conteos.recargar();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo eliminar el usuario.');
    } finally {
      setOcupado(null);
    }
  }

  async function nuevaClave(u: UsuarioAdmin, clave: string) {
    setError(null);
    setAviso(null);
    try {
      await restablecerContrasena(u.id, clave);
      setRestableciendo(null);
      setAviso(`Contraseña de ${u.nombre} restablecida; sus sesiones abiertas se cerraron.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo restablecer la contraseña.');
    }
  }

  function editar(u: UsuarioAdmin) {
    setError(null);
    setAviso(null);
    setEditando({ id: u.id, nombre: u.nombre, rol: u.rol });
  }

  async function guardar(e: FormEvent, original: UsuarioAdmin) {
    e.preventDefault();
    if (!editando) return;
    const nombre = editando.nombre.trim();
    if (nombre === '') {
      setError('El nombre no puede quedar vacío.');
      return;
    }
    const cambios = {
      ...(nombre !== original.nombre ? { nombre } : {}),
      ...(editando.rol !== original.rol ? { rol: editando.rol } : {}),
    };
    if (Object.keys(cambios).length === 0) {
      setEditando(null);
      return;
    }
    setError(null);
    setOcupado(original.id);
    try {
      const actualizado = await actualizarPerfil(original.id, cambios);
      setEditando(null);
      setAviso(`Perfil de ${actualizado.nombre} actualizado.`);
      // Si cambió su propio nombre, la barra superior lo muestra al instante.
      if (user && token && actualizado.id === user.id)
        iniciarSesion({ user: { ...user, nombre: actualizado.nombre }, token });
      usuarios.recargar();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar el perfil.');
    } finally {
      setOcupado(null);
    }
  }

  const items = [...(usuarios.data?.items ?? [])].sort(
    (a, b) => Number(b.estado === 'pendiente') - Number(a.estado === 'pendiente'),
  );

  return (
    <main className="contenido">
      <h1>Usuarios</h1>
      <p className="muted intro">
        Aprueba las cuentas nuevas, bloquea o desbloquea el acceso, restablece contraseñas y edita el nombre o el rol de cada persona. Si
        alguien deja el despacho, bloquea su cuenta y reasigna sus procesos, o elimínala: sus procesos pasan a ti.
      </p>
      {error && (
        <div role="alert" className="error-general">
          {error}
        </div>
      )}
      {aviso && (
        <div role="status" className="aviso">
          {aviso}
        </div>
      )}
      {usuarios.error && (
        <div role="alert" className="error-general">
          {mensajeDeCarga(usuarios.error)}
        </div>
      )}
      {usuarios.cargando && !usuarios.data && <p className="muted">Cargando…</p>}
      {usuarios.data && (
        <div className="tabla-scroll">
          <table className="tabla-usuarios">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Email</th>
                <th>Rol</th>
                <th>Estado</th>
                <th className="celda-num">Procesos</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((u) => {
                const yo = u.id === user?.id;
                const enEdicion = editando?.id === u.id;
                const formId = `editar-${u.id}`;
                const n = conteos.data?.get(u.id) ?? 0;
                const gestionable = u.rol !== 'superadmin';
                return (
                  <Fragment key={u.id}>
                    <tr className={enEdicion ? 'fila-edicion' : undefined}>
                      <td>
                        {enEdicion ? (
                          <>
                            <label className="solo-lector" htmlFor={`${formId}-nombre`}>
                              Nombre de {u.email}
                            </label>
                            <input
                              id={`${formId}-nombre`}
                              form={formId}
                              className="entrada-tabla"
                              value={editando.nombre}
                              maxLength={200}
                              autoFocus
                              onChange={(e) =>
                                setEditando({
                                  ...editando,
                                  nombre: e.target.value,
                                })
                              }
                            />
                          </>
                        ) : (
                          <>
                            {u.nombre}
                            {yo && <span className="muted"> (tú)</span>}
                          </>
                        )}
                      </td>
                      <td className="celda-email">{u.email}</td>
                      <td>
                        {enEdicion && !yo ? (
                          <>
                            <label className="solo-lector" htmlFor={`${formId}-rol`}>
                              Rol de {u.email}
                            </label>
                            <select
                              id={`${formId}-rol`}
                              form={formId}
                              className="entrada-tabla"
                              value={editando.rol}
                              onChange={(e) =>
                                setEditando({
                                  ...editando,
                                  rol: e.target.value as Rol,
                                })
                              }
                            >
                              <option value="usuario">Usuario (solo consulta lo que busca)</option>
                              <option value="funcionario">Funcionario (modifica todos los procesos)</option>
                              <option value="superadmin">Administrador (control total)</option>
                            </select>
                            {editando.rol === 'superadmin' && u.rol !== 'superadmin' && (
                              <p className="ayuda">Podrá aprobar cuentas y cambiar perfiles.</p>
                            )}
                          </>
                        ) : (
                          <span className={u.rol === 'superadmin' ? 'rol rol-admin' : 'rol'}>{ROL[u.rol]}</span>
                        )}
                        {enEdicion && yo && <p className="ayuda">No puedes cambiar tu propio rol.</p>}
                      </td>
                      <td>
                        <span className={`estado estado-cuenta-${u.estado}`}>{ETIQUETA[u.estado]}</span>
                      </td>
                      <td className="celda-num">{conteos.data ? n : '—'}</td>
                      <td className="celda-acciones">
                        {enEdicion ? (
                          <form id={formId} className="acciones-fila" onSubmit={(e) => guardar(e, u)}>
                            <button type="submit" className="btn-compacto" disabled={ocupado === u.id}>
                              {ocupado === u.id ? 'Guardando…' : 'Guardar'}
                            </button>
                            <button type="button" className="btn-secundario" onClick={() => setEditando(null)}>
                              Cancelar
                            </button>
                          </form>
                        ) : (
                          <span className="acciones-fila">
                            {eliminando === u.id ? (
                              <span
                                role="group"
                                aria-label={`Confirmar eliminación de ${u.email}`}
                                className="acciones-fila"
                              >
                                ¿Eliminar a {u.nombre}? No se puede deshacer
                                {n > 0 ? `; sus ${plural(n)} pasarán a tu cuenta.` : '.'}
                                <button
                                  type="button"
                                  className="btn-peligro"
                                  disabled={ocupado === u.id}
                                  onClick={() => eliminar(u)}
                                >
                                  Sí, eliminar
                                </button>
                                <button type="button" className="btn-secundario" onClick={() => setEliminando(null)}>
                                  No
                                </button>
                              </span>
                            ) : bloqueando === u.id ? (
                              <span
                                role="group"
                                aria-label={`Confirmar bloqueo de ${u.email}`}
                                className="acciones-fila"
                              >
                                ¿Bloquear a {u.nombre}?
                                <button
                                  type="button"
                                  className="btn-peligro"
                                  disabled={ocupado === u.id}
                                  onClick={() => cambiar(u, 'bloquear')}
                                >
                                  Sí, bloquear
                                </button>
                                <button type="button" className="btn-secundario" onClick={() => setBloqueando(null)}>
                                  No
                                </button>
                              </span>
                            ) : (
                              <>
                                {gestionable && (u.estado === 'pendiente' || u.estado === 'rechazado') && (
                                  <button
                                    type="button"
                                    className="btn-compacto"
                                    disabled={ocupado === u.id}
                                    onClick={() => cambiar(u, 'aprobar')}
                                  >
                                    Aprobar
                                  </button>
                                )}
                                {gestionable && u.estado === 'pendiente' && (
                                  <button
                                    type="button"
                                    className="btn-secundario"
                                    disabled={ocupado === u.id}
                                    onClick={() => cambiar(u, 'rechazar')}
                                  >
                                    Rechazar
                                  </button>
                                )}
                                {gestionable && u.estado === 'aprobado' && (
                                  <button
                                    type="button"
                                    className="btn-secundario"
                                    aria-label={`Bloquear a ${u.email}`}
                                    onClick={() => {
                                      setError(null);
                                      setAviso(null);
                                      setBloqueando(u.id);
                                    }}
                                  >
                                    Bloquear
                                  </button>
                                )}
                                {gestionable && u.estado === 'bloqueado' && (
                                  <button
                                    type="button"
                                    className="btn-compacto"
                                    aria-label={`Desbloquear a ${u.email}`}
                                    disabled={ocupado === u.id}
                                    onClick={() => cambiar(u, 'desbloquear')}
                                  >
                                    Desbloquear
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-secundario"
                                  aria-label={`Editar perfil de ${u.email}`}
                                  disabled={editando !== null}
                                  onClick={() => editar(u)}
                                >
                                  Editar
                                </button>
                                {gestionable && (
                                  <button
                                    type="button"
                                    className="btn-secundario"
                                    aria-label={`Restablecer contraseña de ${u.email}`}
                                    aria-expanded={restableciendo === u.id}
                                    onClick={() => {
                                      setError(null);
                                      setAviso(null);
                                      setRestableciendo(restableciendo === u.id ? null : u.id);
                                    }}
                                  >
                                    Restablecer contraseña
                                  </button>
                                )}
                                {gestionable && (
                                  <button
                                    type="button"
                                    className="btn-secundario"
                                    aria-label={`Eliminar a ${u.email}`}
                                    onClick={() => {
                                      setError(null);
                                      setAviso(null);
                                      setEliminando(u.id);
                                    }}
                                  >
                                    Eliminar
                                  </button>
                                )}
                                {n > 0 && (
                                  <button
                                    type="button"
                                    className="btn-secundario"
                                    aria-label={`Reasignar procesos de ${u.email}`}
                                    aria-expanded={reasignandoDe === u.id}
                                    onClick={() => {
                                      setError(null);
                                      setAviso(null);
                                      setReasignandoDe(reasignandoDe === u.id ? null : u.id);
                                    }}
                                  >
                                    Reasignar procesos
                                  </button>
                                )}
                              </>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                    {restableciendo === u.id && (
                      <tr className="fila-panel">
                        <td colSpan={6}>
                          <ClaveNueva
                            nombre={u.nombre}
                            onGuardar={(c) => nuevaClave(u, c)}
                            onCancelar={() => setRestableciendo(null)}
                          />
                        </td>
                      </tr>
                    )}
                    {reasignandoDe === u.id && (
                      <tr className="fila-panel">
                        <td colSpan={6}>
                          <Reasignar
                            descripcion={`los ${plural(n)} de ${u.nombre}`}
                            destinos={(usuarios.data?.items ?? []).filter(
                              (d) => d.estado === 'aprobado' && d.id !== u.id,
                            )}
                            onReasignar={(d) => reasignarTodo(u, d)}
                            onCancelar={() => setReasignandoDe(null)}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
