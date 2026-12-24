import { useState, type FormEvent } from 'react';
import { descargarOficiosPertenencia } from '../api/procesos';
import type { Proceso } from '../api/types';
import {
  IDENTIFICADA,
  OFICIOS_PERTENENCIA,
  partesFecha,
  textosPartes,
  type Identificada,
} from '../lib/documentos/texto-pertenencia';
import { mensajeDeCarga } from '../lib/errores';

interface Props {
  proceso: Proceso;
  onCerrar: () => void;
}

/** Pide los datos que cambian entre procesos y genera, en un solo .zip, los seis oficios de pertenencia. */
export function PertenenciaPanel({ proceso, onCerrar }: Props) {
  const [primero, setPrimero] = useState('');
  const [fechaAuto, setFechaAuto] = useState('');
  const [fmi, setFmi] = useState('');
  const [expedicion, setExpedicion] = useState('');
  const [identificada, setIdentificada] = useState<Identificada | ''>('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intentado, setIntentado] = useState(false);

  const { conDocumentos, nDemandantes } = textosPartes(proceso, { expedicion: '', identificada: '' });
  const numero = Number(primero);
  const primeroMal = !Number.isInteger(numero) || numero < 1 || numero > 99_990;
  const fechaMal = !partesFecha(fechaAuto);
  const fmiVacio = fmi.trim() === '';
  const identificadaFalta = conDocumentos && identificada === '';
  const hasta = primeroMal ? null : numero + OFICIOS_PERTENENCIA.length - 1;
  const cinco = (n: number) => String(n).padStart(5, '0');

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (primeroMal || fechaMal || fmiVacio || identificadaFalta) return;
    setError(null);
    setEnviando(true);
    try {
      await descargarOficiosPertenencia(proceso.radicado, {
        primerOficio: numero,
        fechaAuto,
        fmi: fmi.trim(),
        expedicion: expedicion.trim(),
        identificada,
      });
      onCerrar();
    } catch (err) {
      setError(`No se pudieron generar los oficios: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="panel" role="dialog" aria-label={`Oficios de pertenencia ${proceso.radicado}`} onSubmit={enviar} noValidate>
      <h3>Oficios de pertenencia · {proceso.radicado}</h3>
      <p className="muted">
        Genera los {OFICIOS_PERTENENCIA.length} oficios de comunicación en un solo archivo .zip:{' '}
        {OFICIOS_PERTENENCIA.map((o) => o.nombre).join(', ')}. Los datos del proceso y de las partes salen del registro.
      </p>
      <div className="rejilla">
        <div className="campo">
          <label htmlFor="pert-primero">Número del primer oficio</label>
          <input
            id="pert-primero"
            inputMode="numeric"
            value={primero}
            aria-invalid={intentado && primeroMal}
            onChange={(e) => setPrimero(e.target.value)}
            placeholder="387"
          />
          {hasta !== null ? (
            <p className="ayuda">
              Se numerarán del {cinco(numero)} al {cinco(hasta)}.
            </p>
          ) : (
            intentado && <p className="error-campo">Escribe el número del primer oficio.</p>
          )}
        </div>
        <div className="campo">
          <label htmlFor="pert-fecha">Fecha del auto admisorio</label>
          <input
            id="pert-fecha"
            type="date"
            value={fechaAuto}
            aria-invalid={intentado && fechaMal}
            onChange={(e) => setFechaAuto(e.target.value)}
          />
          {intentado && fechaMal && <p className="error-campo">Indica la fecha del auto.</p>}
        </div>
        <div className="campo">
          <label htmlFor="pert-fmi">Folio de matrícula inmobiliaria (FMI)</label>
          <input
            id="pert-fmi"
            value={fmi}
            maxLength={50}
            aria-invalid={intentado && fmiVacio}
            onChange={(e) => setFmi(e.target.value)}
            placeholder="156-118914"
          />
          {intentado && fmiVacio && <p className="error-campo">El folio de matrícula es obligatorio.</p>}
        </div>
        {conDocumentos && (
          <>
            <div className="campo">
              <label htmlFor="pert-ident">Redacción de la identificación</label>
              <select
                id="pert-ident"
                value={identificada}
                aria-invalid={intentado && identificadaFalta}
                onChange={(e) => setIdentificada(e.target.value as Identificada | '')}
              >
                <option value="">Elige…</option>
                {IDENTIFICADA.map((o) => (
                  <option key={o} value={o}>
                    {o} con…
                  </option>
                ))}
              </select>
              <p className="ayuda">
                {nDemandantes > 1 ? 'Hay varios demandantes.' : 'Hay un demandante.'} Elige la forma que corresponde.
              </p>
              {intentado && identificadaFalta && <p className="error-campo">Elige cómo se redacta.</p>}
            </div>
            <div className="campo">
              <label htmlFor="pert-expedicion">Cédula expedida en (opcional)</label>
              <input
                id="pert-expedicion"
                value={expedicion}
                maxLength={100}
                onChange={(e) => setExpedicion(e.target.value)}
                placeholder="Bogotá"
              />
            </div>
          </>
        )}
      </div>
      {error && (
        <div role="alert" className="error-general">
          {error}
        </div>
      )}
      <div className="acciones-botones">
        <button type="submit" disabled={enviando}>
          {enviando ? 'Generando…' : 'Generar y descargar (.zip)'}
        </button>
        <button type="button" className="btn-secundario" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
