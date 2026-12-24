import { useMemo, useState, type FormEvent } from 'react';
import { listarBancos } from '../api/bancos';
import { descargarOficioBancos } from '../api/procesos';
import type { Proceso } from '../api/types';
import { useApi } from '../hooks/useApi';
import { partesFecha } from '../lib/documentos/texto-pertenencia';
import { mensajeDeCarga } from '../lib/errores';

interface Props {
  proceso: Proceso;
  onCerrar: () => void;
}

interface Fila {
  /** Clave estable: id del directorio o "otra-N" para las que se agregan a mano. */
  clave: string;
  nombre: string;
  /** Correo propuesto por el directorio (judicial o de embargos); la persona lo puede cambiar. */
  correo: string;
}
const CORREO = /^\S+@\S+\.\S+$/;
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Elige los bancos (y su correo) a los que se comunica el embargo, y genera el oficio en Word. */
export function OficioBancosPanel({ proceso, onCerrar }: Props) {
  const directorio = useApi((signal) => listarBancos(signal), []);
  const [numero, setNumero] = useState('');
  const [fechaAuto, setFechaAuto] = useState('');
  const [limite, setLimite] = useState('');
  const [archivo, setArchivo] = useState('004');
  const [busqueda, setBusqueda] = useState('');
  const [elegidas, setElegidas] = useState<Record<string, string>>({}); // clave → correo editado
  const [otras, setOtras] = useState<Fila[]>([]);
  const [otraNombre, setOtraNombre] = useState('');
  const [otraCorreo, setOtraCorreo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intentado, setIntentado] = useState(false);

  const filas: Fila[] = useMemo(
    () => [
      ...(directorio.data ?? [])
        .filter((b) => b.activo)
        .map((b) => ({ clave: String(b.id), nombre: b.nombre, correo: b.correo_embargos ?? b.correo_judicial ?? '' })),
      ...otras,
    ],
    [directorio.data, otras],
  );
  const visibles = filas.filter((f) => sinTildes(f.nombre).includes(sinTildes(busqueda.trim())));
  const correoDe = (f: Fila) => elegidas[f.clave] ?? f.correo;
  const marcadas = filas.filter((f) => f.clave in elegidas);

  const n = Number(numero);
  const lim = Number(limite.replace(/[.\s$]/g, '').replace(',', '.'));
  const numeroMal = !Number.isInteger(n) || n < 1 || n > 99_999;
  const fechaMal = !partesFecha(fechaAuto);
  const limiteMal = !Number.isFinite(lim) || lim <= 0;
  const archivoMal = archivo.trim() === '';
  const sinEntidades = marcadas.length === 0;
  const correoMalo = (f: Fila) => !CORREO.test(correoDe(f).trim());

  const alternar = (f: Fila) =>
    setElegidas((x) => {
      const y = { ...x };
      if (f.clave in y) delete y[f.clave];
      else y[f.clave] = f.correo;
      return y;
    });
  const cambiarCorreo = (f: Fila, v: string) => setElegidas((x) => ({ ...x, [f.clave]: v }));
  const elegirConCorreo = () =>
    setElegidas((x) => ({ ...x, ...Object.fromEntries(filas.filter((f) => f.correo !== '').map((f) => [f.clave, x[f.clave] ?? f.correo])) }));

  function agregarOtra() {
    if (otraNombre.trim() === '') return;
    const clave = `otra-${otras.length + 1}`;
    setOtras((o) => [...o, { clave, nombre: otraNombre.trim(), correo: otraCorreo.trim() }]);
    setElegidas((x) => ({ ...x, [clave]: otraCorreo.trim() }));
    setOtraNombre('');
    setOtraCorreo('');
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (numeroMal || fechaMal || limiteMal || archivoMal || sinEntidades || marcadas.some(correoMalo)) return;
    setError(null);
    setEnviando(true);
    try {
      await descargarOficioBancos(proceso.radicado, {
        numero: n,
        fechaAuto,
        limite: lim,
        archivoMemorial: archivo,
        entidades: marcadas.map((f) => ({ nombre: f.nombre, correo: correoDe(f).trim() })),
      });
      onCerrar();
    } catch (err) {
      setError(`No se pudo generar el oficio: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="panel" role="dialog" aria-label={`Oficio Bancos ${proceso.radicado}`} onSubmit={enviar} noValidate>
      <h3>Oficio a bancos · {proceso.radicado}</h3>
      <p className="muted">
        Comunica el embargo y retención de dineros del ejecutado. Elige los bancos a los que se notifica; el correo sale del
        directorio de Bancos y lo puedes corregir aquí.
      </p>
      <div className="rejilla">
        <div className="campo">
          <label htmlFor="ob-numero">Número del oficio</label>
          <input id="ob-numero" inputMode="numeric" value={numero} aria-invalid={intentado && numeroMal} onChange={(e) => setNumero(e.target.value)} placeholder="379" />
          {intentado && numeroMal && <p className="error-campo">Escribe el número del oficio.</p>}
        </div>
        <div className="campo">
          <label htmlFor="ob-fecha">Fecha del auto que decreta la medida</label>
          <input id="ob-fecha" type="date" value={fechaAuto} aria-invalid={intentado && fechaMal} onChange={(e) => setFechaAuto(e.target.value)} />
          {intentado && fechaMal && <p className="error-campo">Indica la fecha del auto.</p>}
        </div>
        <div className="campo">
          <label htmlFor="ob-limite">Límite de la medida (pesos)</label>
          <input id="ob-limite" inputMode="numeric" value={limite} aria-invalid={intentado && limiteMal} onChange={(e) => setLimite(e.target.value)} placeholder="14500000" />
          {intentado && limiteMal && <p className="error-campo">Indica el límite de la medida.</p>}
        </div>
        <div className="campo">
          <label htmlFor="ob-archivo">Archivo digital del memorial</label>
          <input id="ob-archivo" value={archivo} maxLength={20} aria-invalid={intentado && archivoMal} onChange={(e) => setArchivo(e.target.value)} />
        </div>
      </div>

      <h4>Bancos a notificar ({marcadas.length})</h4>
      <div className="filtros">
        <div className="campo">
          <label htmlFor="ob-buscar">Buscar banco</label>
          <input id="ob-buscar" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
        <div className="filtros-acciones">
          <button type="button" className="btn-secundario" onClick={elegirConCorreo}>Elegir todos los que tienen correo</button>
          <button type="button" className="btn-secundario" onClick={() => setElegidas({})}>Quitar selección</button>
        </div>
      </div>
      {directorio.error && (
        <div role="alert" className="error-general">No se pudo cargar el directorio de bancos: {mensajeDeCarga(directorio.error)}</div>
      )}
      <div className="tabla-scroll" aria-busy={directorio.cargando}>
        <table>
          <thead>
            <tr>
              <th>Notificar</th>
              <th>Entidad</th>
              <th>Correo</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => {
              const marcada = f.clave in elegidas;
              return (
                <tr key={f.clave}>
                  <td>
                    <input type="checkbox" aria-label={`Notificar a ${f.nombre}`} checked={marcada} onChange={() => alternar(f)} />
                  </td>
                  <td>{f.nombre}</td>
                  <td>
                    {marcada ? (
                      <input
                        type="email"
                        aria-label={`Correo de ${f.nombre}`}
                        value={correoDe(f)}
                        aria-invalid={intentado && correoMalo(f)}
                        onChange={(e) => cambiarCorreo(f, e.target.value)}
                      />
                    ) : (
                      <span className="muted">{f.correo || 'Sin correo registrado'}</span>
                    )}
                    {marcada && intentado && correoMalo(f) && <p className="error-campo">Escribe un correo válido.</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {intentado && sinEntidades && <p className="error-campo">Elige al menos un banco.</p>}

      <div className="rejilla">
        <div className="campo">
          <label htmlFor="ob-otra-nombre">Otra entidad (nombre)</label>
          <input id="ob-otra-nombre" value={otraNombre} maxLength={150} onChange={(e) => setOtraNombre(e.target.value)} />
        </div>
        <div className="campo">
          <label htmlFor="ob-otra-correo">Otra entidad (correo)</label>
          <input id="ob-otra-correo" type="email" value={otraCorreo} maxLength={200} onChange={(e) => setOtraCorreo(e.target.value)} />
        </div>
        <div className="filtros-acciones">
          <button type="button" className="btn-secundario" onClick={agregarOtra}>Agregar entidad</button>
        </div>
      </div>

      {error && (
        <div role="alert" className="error-general">{error}</div>
      )}
      <div className="acciones-botones">
        <button type="submit" disabled={enviando}>{enviando ? 'Generando…' : 'Generar y descargar (Word)'}</button>
        <button type="button" className="btn-secundario" onClick={onCerrar} disabled={enviando}>Cancelar</button>
      </div>
    </form>
  );
}
