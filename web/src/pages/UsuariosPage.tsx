import { useState } from 'react';
import { cambiarEstadoUsuario, listarUsuarios } from '../api/admin';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';

const ETIQUETA = { pendiente: 'Pendiente', aprobado: 'Aprobado', rechazado: 'Rechazado' } as const;

export function UsuariosPage() {
  const { token } = useAuth();
  const usuarios = useApi((t, signal) => listarUsuarios(t, signal), []);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);

  async function cambiar(id: number, accion: 'aprobar' | 'rechazar') {
    if (!token) return;
    setError(null);
    setOcupado(id);
    try {
      await cambiarEstadoUsuario(token, id, accion);
      usuarios.recargar();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar el usuario.');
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
      {error && (
        <div role="alert" className="error-general">
          {error}
        </div>
      )}
      {usuarios.error && <div role="alert" className="error-general">{mensajeDeCarga(usuarios.error)}</div>}
      {usuarios.cargando && !usuarios.data && <p>Cargando…</p>}
      {usuarios.data && (
        <div className="tabla-scroll">
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Email</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((u) => (
                <tr key={u.id}>
                  <td>{u.nombre}</td>
                  <td>{u.email}</td>
                  <td>{u.rol === 'superadmin' ? 'Superadmin' : ETIQUETA[u.estado]}</td>
                  <td>
                    {u.rol !== 'superadmin' && (
                      <>
                        {u.estado !== 'aprobado' && (
                          <button type="button" disabled={ocupado === u.id} onClick={() => cambiar(u.id, 'aprobar')}>
                            Aprobar
                          </button>
                        )}{' '}
                        {u.estado !== 'rechazado' && (
                          <button
                            type="button"
                            className="btn-secundario"
                            disabled={ocupado === u.id}
                            onClick={() => cambiar(u.id, 'rechazar')}
                          >
                            Rechazar
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
