import { useState, type FormEvent } from 'react';
import { descargarInformeSecretarial } from '../api/procesos';
import { MAX_CUERPO_INFORME } from '../api/documentos';
import type { Proceso } from '../api/types';
import { cuerpoInforme } from '../lib/documentos/texto-informe';
import { mensajeDeCarga } from '../lib/errores';

interface Props {
  token: string;
  proceso: Proceso;
  onCerrar: () => void;
}

/** Muestra el texto propuesto del informe secretarial para revisarlo o editarlo antes de generar el Word. */
export function InformePanel({ token, proceso, onCerrar }: Props) {
  const propuesto = cuerpoInforme(proceso);
  const [cuerpo, setCuerpo] = useState(propuesto);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intentado, setIntentado] = useState(false);

  const vacio = cuerpo.trim() === '';
  const modificado = cuerpo !== propuesto;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (vacio) return;
    setError(null);
    setEnviando(true);
    try {
      // Sin cambios se genera con el texto propuesto; con cambios, con el editado.
      await descargarInformeSecretarial(token, proceso.tipo, proceso.radicado, modificado ? cuerpo.trim() : undefined);
      onCerrar();
    } catch (err) {
      setError(`No se pudo generar el informe de ${proceso.radicado}: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="panel" role="dialog" aria-label={`Informe secretarial ${proceso.radicado}`} onSubmit={enviar} noValidate>
      <h3>Informe secretarial · {proceso.radicado}</h3>
      <p className="muted">Revisa el texto propuesto y edítalo si hace falta. Se insertará después de «Informe secretarial:» en el documento Word.</p>
      <div className="campo">
        <label htmlFor="informe-cuerpo">Texto del informe</label>
        <textarea
          id="informe-cuerpo"
          rows={8}
          value={cuerpo}
          maxLength={MAX_CUERPO_INFORME}
          aria-invalid={intentado && vacio}
          onChange={(e) => setCuerpo(e.target.value)}
        />
        {intentado && vacio && <p className="error-campo">El texto del informe es obligatorio.</p>}
        <p className="ayuda">
          {modificado ? 'Editaste el texto propuesto. ' : ''}
          {modificado && (
            <button type="button" className="btn-enlace-inline" onClick={() => setCuerpo(propuesto)} disabled={enviando}>
              Restaurar el texto propuesto
            </button>
          )}
        </p>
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
