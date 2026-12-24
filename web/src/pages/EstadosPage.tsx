import { useState, type FormEvent } from 'react';
import { generarEstado } from '../api/estados';
import { listarProcesos } from '../api/procesos';
import type { Filtros, Proceso } from '../api/types';
import { partesFecha } from '../lib/documentos/texto-pertenencia';
import { radicadoEstado } from '../lib/documentos/texto-estados';
import { mensajeDeCarga } from '../lib/errores';

const FILTROS: Filtros = {
  radicado: '',
  nombre: '',
  identificacion: '',
  jurisdiccion: '',
  clasificacion: '',
  subclasificacion: '',
  auto_seguir_adelante: '',
  estado: '',
  mios: false,
};

interface Item {
  proceso: Proceso;
  fechaProvidencia: string;
  descripcion: string;
}

const nombres = (p: Proceso, rol: string) =>
  p.partes.filter((x) => x.rol === rol && x.nombre).map((x) => x.nombre!).join(', ') || '—';

/** Genera el estado civil: elige los procesos, anota la providencia de cada uno (queda en sus observaciones) y descarga el Word. */
export function EstadosPage() {
  const [numero, setNumero] = useState('');
  const [fechaEstado, setFechaEstado] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [resultados, setResultados] = useState<Proceso[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallidos, setFallidos] = useState<{ radicado: string; motivo: string }[]>([]);
  const [listo, setListo] = useState(false);
  const [intentado, setIntentado] = useState(false);

  const n = Number(numero);
  const numeroMal = !Number.isInteger(n) || n < 1 || n > 9999;
  const fechaMal = !partesFecha(fechaEstado);
  const itemMal = (it: Item) => !partesFecha(it.fechaProvidencia) || it.descripcion.trim() === '';

  async function buscar(e: FormEvent) {
    e.preventDefault();
    const q = busqueda.trim();
    if (q === '') return;
    setBuscando(true);
    setError(null);
    try {
      const filtros = /\d/.test(q) ? { ...FILTROS, radicado: q } : { ...FILTROS, nombre: q };
      setResultados((await listarProcesos('civil', filtros, { limit: 20, offset: 0 })).items);
    } catch (err) {
      setError(`No se pudo buscar: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setBuscando(false);
    }
  }

  const agregar = (p: Proceso) =>
    setItems((x) => (x.some((i) => i.proceso.radicado === p.radicado) ? x : [...x, { proceso: p, fechaProvidencia: fechaEstado, descripcion: '' }]));
  const cambiar = (radicado: string, campo: 'fechaProvidencia' | 'descripcion', v: string) =>
    setItems((x) => x.map((i) => (i.proceso.radicado === radicado ? { ...i, [campo]: v } : i)));
  const quitar = (radicado: string) => setItems((x) => x.filter((i) => i.proceso.radicado !== radicado));

  async function generar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    setListo(false);
    if (numeroMal || fechaMal || items.length === 0 || items.some(itemMal)) return;
    setError(null);
    setFallidos([]);
    setEnviando(true);
    try {
      const r = await generarEstado({
        numero: n,
        fechaEstado,
        items: items.map((i) => ({ radicado: i.proceso.radicado, fechaProvidencia: i.fechaProvidencia, descripcion: i.descripcion })),
      });
      if (r.fallidos.length > 0) setFallidos(r.fallidos);
      else {
        setListo(true);
        setItems([]);
        setIntentado(false);
      }
    } catch (err) {
      setError(`No se pudo generar el estado: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section>
      <h2>Estados civiles</h2>
      <p className="muted">
        Elige los procesos del estado y anota la providencia de cada uno. La fecha y la descripción se agregan a las
        observaciones del proceso y se genera el estado en Word.
      </p>
      <form className="panel" onSubmit={generar} noValidate aria-label="Estado civil">
        <div className="rejilla">
          <div className="campo">
            <label htmlFor="es-numero">Número del estado</label>
            <input id="es-numero" inputMode="numeric" value={numero} aria-invalid={intentado && numeroMal} onChange={(e) => setNumero(e.target.value)} placeholder="24" />
            {intentado && numeroMal && <p className="error-campo">Escribe el número del estado.</p>}
          </div>
          <div className="campo">
            <label htmlFor="es-fecha">Fecha del estado</label>
            <input id="es-fecha" type="date" value={fechaEstado} aria-invalid={intentado && fechaMal} onChange={(e) => setFechaEstado(e.target.value)} />
            {intentado && fechaMal && <p className="error-campo">Indica la fecha del estado.</p>}
          </div>
        </div>

        <h3>Procesos del estado ({items.length})</h3>
        {items.length === 0 ? (
          <p className="muted">Todavía no has agregado procesos.{intentado && ' Agrega al menos uno.'}</p>
        ) : (
          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Proceso</th>
                  <th>Partes</th>
                  <th>Fecha de la providencia</th>
                  <th>Descripción de la providencia</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const r = it.proceso.radicado;
                  return (
                    <tr key={r}>
                      <td>
                        {radicadoEstado(r)}
                        <div className="muted">{it.proceso.subclasificacion ?? it.proceso.clasificacion ?? ''}</div>
                      </td>
                      <td>
                        <div>{nombres(it.proceso, 'demandante')}</div>
                        <div className="muted">{nombres(it.proceso, 'demandado')}</div>
                      </td>
                      <td>
                        <input
                          type="date"
                          aria-label={`Fecha de la providencia ${r}`}
                          value={it.fechaProvidencia}
                          aria-invalid={intentado && !partesFecha(it.fechaProvidencia)}
                          onChange={(e) => cambiar(r, 'fechaProvidencia', e.target.value)}
                        />
                      </td>
                      <td>
                        <textarea
                          rows={2}
                          maxLength={500}
                          aria-label={`Descripción de la providencia ${r}`}
                          value={it.descripcion}
                          aria-invalid={intentado && it.descripcion.trim() === ''}
                          onChange={(e) => cambiar(r, 'descripcion', e.target.value)}
                        />
                        {intentado && it.descripcion.trim() === '' && <p className="error-campo">Describe la providencia.</p>}
                      </td>
                      <td>
                        <button type="button" className="btn-secundario" aria-label={`Quitar ${r}`} onClick={() => quitar(r)}>
                          Quitar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {fallidos.length > 0 && (
          <div role="alert" className="error-general">
            No se actualizaron las observaciones de estos procesos y el estado no se generó. Corrige y vuelve a intentar
            (lo que ya se guardó no se duplica):
            <ul>
              {fallidos.map((f) => (
                <li key={f.radicado}>
                  {f.radicado}: {f.motivo}
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && (
          <div role="alert" className="error-general">
            {error}
          </div>
        )}
        {listo && <div role="status" className="aviso">Estado generado y observaciones actualizadas.</div>}
        <div className="acciones-botones">
          <button type="submit" disabled={enviando}>
            {enviando ? 'Generando…' : 'Guardar observaciones y generar estado (Word)'}
          </button>
        </div>
      </form>

      <form className="panel" onSubmit={buscar} role="search" aria-label="Buscar procesos civiles">
        <h3>Agregar procesos</h3>
        <div className="campo">
          <label htmlFor="es-buscar">Buscar por radicado o por nombre de una parte</label>
          <input id="es-buscar" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="2021 00212 o Pérez" />
        </div>
        <div className="acciones-botones">
          <button type="submit" disabled={buscando}>{buscando ? 'Buscando…' : 'Buscar'}</button>
        </div>
        {resultados && (
          <div className="tabla-scroll">
            <table>
              <tbody>
                {resultados.length === 0 && (
                  <tr>
                    <td className="muted">No hay procesos civiles que coincidan.</td>
                  </tr>
                )}
                {resultados.map((p) => (
                  <tr key={p.radicado}>
                    <td>{radicadoEstado(p.radicado)}</td>
                    <td>{nombres(p, 'demandante')}</td>
                    <td>{nombres(p, 'demandado')}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-secundario"
                        aria-label={`Agregar ${p.radicado}`}
                        disabled={items.some((i) => i.proceso.radicado === p.radicado)}
                        onClick={() => agregar(p)}
                      >
                        {items.some((i) => i.proceso.radicado === p.radicado) ? 'Agregado' : 'Agregar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </form>
    </section>
  );
}
