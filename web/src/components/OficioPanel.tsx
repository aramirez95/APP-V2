import { useState, type FormEvent } from 'react';
import { descargarOficio } from '../api/procesos';
import type { Proceso } from '../api/types';
import { mensajeDeCarga } from '../lib/errores';

interface Props {
  token: string;
  proceso: Proceso;
  onCerrar: () => void;
}

/** Pide número, asunto y contenido del oficio antes de generarlo y descargarlo. */
export function OficioPanel({ token, proceso, onCerrar }: Props) {
  const [numero, setNumero] = useState('');
  const [asunto, setAsunto] = useState('');
  const [contenido, setContenido] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intentado, setIntentado] = useState(false);

  const asuntoVacio = asunto.trim() === '';
  const contenidoVacio = contenido.trim() === '';

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (asuntoVacio || contenidoVacio) return;
    setError(null);
    setEnviando(true);
    try {
      await descargarOficio(token, proceso.radicado, { numero: numero.trim(), asunto: asunto.trim(), contenido: contenido.trim() });
      onCerrar();
    } catch (err) {
      setError(`No se pudo generar el oficio: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="panel" role="dialog" aria-label={`Generar oficio ${proceso.radicado}`} onSubmit={enviar} noValidate>
      <h3>Generar oficio · {proceso.radicado}</h3>
      <p className="muted">Escribe el asunto y el contenido que aparecerán en el documento Word.</p>
      <div className="campo">
        <label htmlFor="oficio-numero">Número de oficio (opcional)</label>
        <input id="oficio-numero" value={numero} maxLength={30} onChange={(e) => setNumero(e.target.value)} placeholder="0019" />
      </div>
      <div className="campo">
        <label htmlFor="oficio-asunto">Asunto</label>
        <input
          id="oficio-asunto"
          value={asunto}
          maxLength={300}
          aria-invalid={intentado && asuntoVacio}
          onChange={(e) => setAsunto(e.target.value)}
          placeholder="Comunica terminación proceso por pago total"
        />
        {intentado && asuntoVacio && <p className="error-campo">El asunto es obligatorio.</p>}
      </div>
      <div className="campo">
        <label htmlFor="oficio-contenido">Contenido</label>
        <textarea
          id="oficio-contenido"
          rows={10}
          value={contenido}
          maxLength={10000}
          aria-invalid={intentado && contenidoVacio}
          onChange={(e) => setContenido(e.target.value)}
          placeholder={'Con el debido y acostumbrado respeto, me dirijo ante ustedes con el fin de comunicarles que…\n\nEn consecuencia, ordenó…'}
        />
        <p className="ayuda">Deja una línea en blanco entre párrafos.</p>
        {intentado && contenidoVacio && <p className="error-campo">El contenido es obligatorio.</p>}
      </div>
      {error && (
        <div role="alert" className="error-general">
          {error}
        </div>
      )}
      <div className="acciones-botones">
        <button type="submit" disabled={enviando}>
          {enviando ? 'Generando…' : 'Generar y descargar'}
        </button>
        <button type="button" className="btn-secundario" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
