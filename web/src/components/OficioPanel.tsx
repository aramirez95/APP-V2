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
  const [cargo, setCargo] = useState('');
  const [entidad, setEntidad] = useState('');
  const [dependencia, setDependencia] = useState('');
  const [correo, setCorreo] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [asunto, setAsunto] = useState('');
  const [contenido, setContenido] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intentado, setIntentado] = useState(false);

  const cargoVacio = cargo.trim() === '';
  const entidadVacia = entidad.trim() === '';
  const ciudadVacia = ciudad.trim() === '';
  const correoInvalido = correo.trim() !== '' && !/^\S+@\S+\.\S+$/.test(correo.trim());
  const asuntoVacio = asunto.trim() === '';
  const contenidoVacio = contenido.trim() === '';

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (cargoVacio || entidadVacia || ciudadVacia || correoInvalido || asuntoVacio || contenidoVacio) return;
    setError(null);
    setEnviando(true);
    try {
      await descargarOficio(token, proceso.radicado, {
        numero: numero.trim(),
        asunto: asunto.trim(),
        contenido: contenido.trim(),
        cargo: cargo.trim(),
        entidad: entidad.trim(),
        dependencia: dependencia.trim(),
        correo: correo.trim(),
        ciudad: ciudad.trim(),
      });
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
      <p className="muted">Indica a quién va dirigido y escribe el asunto y el contenido que aparecerán en el documento Word.</p>
      <div className="campo">
        <label htmlFor="oficio-numero">Número de oficio (opcional)</label>
        <input id="oficio-numero" value={numero} maxLength={30} onChange={(e) => setNumero(e.target.value)} placeholder="0019" />
      </div>
      <fieldset className="grupo">
        <legend>Destinatario</legend>
        <div className="rejilla">
          <div className="campo">
            <label htmlFor="oficio-cargo">Cargo del destinatario</label>
            <input
              id="oficio-cargo"
              value={cargo}
              maxLength={150}
              aria-invalid={intentado && cargoVacio}
              onChange={(e) => setCargo(e.target.value)}
              placeholder="Gerente"
            />
            {intentado && cargoVacio && <p className="error-campo">El cargo es obligatorio.</p>}
          </div>
          <div className="campo">
            <label htmlFor="oficio-entidad">Entidad</label>
            <input
              id="oficio-entidad"
              value={entidad}
              maxLength={150}
              aria-invalid={intentado && entidadVacia}
              onChange={(e) => setEntidad(e.target.value)}
              placeholder="Policía Nacional de Colombia"
            />
            {intentado && entidadVacia && <p className="error-campo">La entidad es obligatoria.</p>}
          </div>
          <div className="campo">
            <label htmlFor="oficio-dependencia">Dependencia (opcional)</label>
            <input
              id="oficio-dependencia"
              value={dependencia}
              maxLength={150}
              onChange={(e) => setDependencia(e.target.value)}
              placeholder="Sección Automotores"
            />
          </div>
          <div className="campo">
            <label htmlFor="oficio-correo">Correo (opcional)</label>
            <input
              id="oficio-correo"
              type="email"
              value={correo}
              maxLength={150}
              aria-invalid={intentado && correoInvalido}
              onChange={(e) => setCorreo(e.target.value)}
              placeholder="dependencia@entidad.gov.co"
            />
            {intentado && correoInvalido && <p className="error-campo">Escribe un correo válido.</p>}
          </div>
          <div className="campo">
            <label htmlFor="oficio-ciudad">Ciudad</label>
            <input
              id="oficio-ciudad"
              value={ciudad}
              maxLength={150}
              aria-invalid={intentado && ciudadVacia}
              onChange={(e) => setCiudad(e.target.value)}
              placeholder="Bogotá D.C."
            />
            {intentado && ciudadVacia && <p className="error-campo">La ciudad es obligatoria.</p>}
          </div>
        </div>
      </fieldset>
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
