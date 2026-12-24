import { useMemo, useState, type FormEvent } from 'react';
import { TIPOS_ENTIDAD, actualizarBanco, crearBanco, eliminarBanco, listarBancos, type Banco, type DatosBanco } from '../api/bancos';
import { useAuth } from '../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';
import { puedeModificar } from '../lib/permisos';

const VACIO: DatosBanco = { nombre: '', tipo: 'Banco', correo_judicial: '', correo_embargos: '', activo: true, observaciones: '' };
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Directorio de bancos con los correos de notificaciones judiciales y de embargos. Todos consultan; quien modifica, edita. */
export function BancosPage() {
  const { user } = useAuth();
  const modifica = puedeModificar(user?.rol);
  const bancos = useApi((signal) => listarBancos(signal), []);
  const [busqueda, setBusqueda] = useState('');
  const [soloActivos, setSoloActivos] = useState(true);
  const [tipoFiltro, setTipoFiltro] = useState('');
  const [editando, setEditando] = useState<{ id: number | null; datos: DatosBanco } | null>(null);
  const [eliminando, setEliminando] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const visibles = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    return (bancos.data ?? []).filter(
      (b) =>
        (!soloActivos || b.activo) &&
        (tipoFiltro === '' || b.tipo === tipoFiltro) &&
        (q === '' || sinTildes(`${b.nombre} ${b.correo_judicial ?? ''} ${b.correo_embargos ?? ''}`).includes(q)),
    );
  }, [bancos.data, busqueda, soloActivos, tipoFiltro]);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setError(null);
    setOcupado(true);
    try {
      if (editando.id === null) await crearBanco(editando.datos);
      else await actualizarBanco(editando.id, editando.datos);
      setEditando(null);
      bancos.recargar();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function borrar(b: Banco) {
    setError(null);
    setOcupado(true);
    try {
      await eliminarBanco(b.id);
      setEliminando(null);
      bancos.recargar();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const cambiar = (campo: keyof DatosBanco) => (e: { target: { value: string } }) =>
    setEditando((x) => (x ? { ...x, datos: { ...x.datos, [campo]: e.target.value } } : x));
  const correo = (c: string | null) =>
    c ? <a href={`mailto:${c}`}>{c}</a> : <span className="muted">Sin registrar</span>;

  return (
    <section>
      <h2>Bancos y entidades financieras</h2>
      <p className="muted">Correos para notificaciones judiciales y embargos de bancos, entidades digitales, compañías de financiamiento y cooperativas financieras.</p>
      <div className="filtros" role="search">
        <div className="campo">
          <label htmlFor="b-buscar">Buscar banco o correo</label>
          <input id="b-buscar" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Nombre o correo" />
        </div>
        <div className="campo">
          <label htmlFor="b-tipo-filtro">Tipo de entidad</label>
          <select id="b-tipo-filtro" value={tipoFiltro} onChange={(e) => setTipoFiltro(e.target.value)}>
            <option value="">Todas</option>
            {TIPOS_ENTIDAD.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div className="campo campo-check">
          <label>
            <input type="checkbox" checked={soloActivos} onChange={(e) => setSoloActivos(e.target.checked)} />
            Solo bancos activos
          </label>
        </div>
        {modifica && (
          <div className="filtros-acciones">
            <button type="button" onClick={() => { setError(null); setEditando({ id: null, datos: VACIO }); }}>
              Agregar banco
            </button>
          </div>
        )}
      </div>

      {(error || bancos.error) && (
        <div role="alert" className="error-general">
          {error ?? `No se pudieron cargar los bancos: ${mensajeDeCarga(bancos.error!)}`}
        </div>
      )}

      {editando && (
        <form className="panel" role="dialog" aria-label={editando.id === null ? 'Agregar banco' : 'Editar banco'} onSubmit={guardar} noValidate>
          <h3>{editando.id === null ? 'Agregar banco' : 'Editar banco'}</h3>
          <div className="rejilla">
            <div className="campo">
              <label htmlFor="b-nombre">Nombre del banco</label>
              <input id="b-nombre" value={editando.datos.nombre} maxLength={150} onChange={cambiar('nombre')} />
            </div>
            <div className="campo">
              <label htmlFor="b-tipo">Tipo de entidad</label>
              <select id="b-tipo" value={editando.datos.tipo} onChange={cambiar('tipo')}>
                {TIPOS_ENTIDAD.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label htmlFor="b-judicial">Correo de notificaciones judiciales</label>
              <input id="b-judicial" type="email" value={editando.datos.correo_judicial ?? ''} maxLength={200} onChange={cambiar('correo_judicial')} />
            </div>
            <div className="campo">
              <label htmlFor="b-embargos">Correo de embargos</label>
              <input id="b-embargos" type="email" value={editando.datos.correo_embargos ?? ''} maxLength={200} onChange={cambiar('correo_embargos')} />
            </div>
          </div>
          <div className="campo">
            <label htmlFor="b-obs">Observaciones</label>
            <textarea id="b-obs" rows={2} value={editando.datos.observaciones ?? ''} maxLength={1000} onChange={cambiar('observaciones')} />
          </div>
          <div className="campo campo-check">
            <label>
              <input
                type="checkbox"
                checked={editando.datos.activo}
                onChange={(e) => setEditando((x) => (x ? { ...x, datos: { ...x.datos, activo: e.target.checked } } : x))}
              />
              Banco activo
            </label>
          </div>
          <div className="acciones-botones">
            <button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
            <button type="button" className="btn-secundario" onClick={() => setEditando(null)} disabled={ocupado}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="tabla-scroll" aria-busy={bancos.cargando}>
        <table>
          <thead>
            <tr>
              <th>Entidad</th>
              <th>Tipo</th>
              <th>Notificaciones judiciales</th>
              <th>Embargos</th>
              <th>Estado</th>
              {modifica && <th>Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {visibles.map((b) => (
              <tr key={b.id}>
                <td>
                  {b.nombre}
                  {b.observaciones && <div className="muted">{b.observaciones}</div>}
                </td>
                <td>{b.tipo}</td>
                <td>{correo(b.correo_judicial)}</td>
                <td>{correo(b.correo_embargos)}</td>
                <td>{b.activo ? 'Activo' : 'Inactivo'}</td>
                {modifica && (
                  <td>
                    {eliminando === b.id ? (
                      <div role="group" aria-label={`Confirmar eliminación de ${b.nombre}`}>
                        <button type="button" className="btn-peligro" disabled={ocupado} onClick={() => borrar(b)}>Confirmar</button>{' '}
                        <button type="button" className="btn-secundario" onClick={() => setEliminando(null)}>Cancelar</button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="accion"
                          aria-label={`Editar ${b.nombre}`}
                          onClick={() => { setError(null); setEditando({ id: b.id, datos: { ...b, correo_judicial: b.correo_judicial ?? '', correo_embargos: b.correo_embargos ?? '', observaciones: b.observaciones ?? '' } }); }}
                        >
                          Editar
                        </button>{' '}
                        <button type="button" className="accion btn-peligro" aria-label={`Eliminar ${b.nombre}`} onClick={() => setEliminando(b.id)}>
                          Eliminar
                        </button>
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {!bancos.cargando && visibles.length === 0 && (
              <tr>
                <td colSpan={modifica ? 6 : 5} className="muted">No hay bancos que coincidan.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {visibles.length} de {bancos.data?.length ?? 0} entidades. Confirma siempre el correo con la entidad antes de enviar una orden.
      </p>
    </section>
  );
}
