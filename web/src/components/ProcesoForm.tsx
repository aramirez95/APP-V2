import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, NetworkError } from '../api/client';
import type { Catalogos } from '../api/types';
import {
  CAMPOS_PARTE,
  ESPEC,
  TIPOS_IDENTIFICACION,
  claveParte,
  validarProceso,
  type ValoresProceso,
} from '../lib/formulario';
import type { Tipo } from '../lib/tipos';

interface Props {
  tipo: Tipo;
  modo: 'crear' | 'editar';
  inicial: ValoresProceso;
  catalogos: Catalogos | null;
  onEnviar: (v: ValoresProceso) => Promise<void>;
}

/** Traduce un fallo de la API al mensaje que se muestra sobre el formulario. */
export function mensajeDeGuardado(err: unknown): string {
  if (err instanceof NetworkError) return 'No se pudo conectar con el servidor. Inténtalo de nuevo.';
  if (err instanceof ApiError) {
    if (err.status === 409) return 'Ya existe un proceso con ese radicado.';
    if (err.status === 403) return 'No puedes modificar este proceso: pertenece a otro usuario.';
    if (err.status === 404) return 'El proceso ya no existe.';
    if (err.status >= 500) return 'El servidor tuvo un problema. Inténtalo de nuevo más tarde.';
    return err.message;
  }
  return 'No se pudo guardar el proceso.';
}

const ETIQUETA_PARTE: Record<(typeof CAMPOS_PARTE)[number], string> = {
  tipo_identificacion: 'Tipo de identificación',
  identificacion: 'Número de identificación',
  tarjeta_profesional: 'Tarjeta profesional',
  nombre: 'Nombre completo',
  telefono: 'Teléfono',
  email: 'Email',
};

/** Formulario compartido por la creación y la modificación de cualquier tipo de proceso. */
export function ProcesoForm({ tipo, modo, inicial, catalogos, onEnviar }: Props) {
  const esp = ESPEC[tipo];
  const [valores, setValores] = useState<ValoresProceso>(inicial);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // En la creación todo arranca abierto; al modificar, solo las partes que ya tienen datos.
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      esp.partes.map((g) => [claveParte(g), modo === 'crear' || CAMPOS_PARTE.some((c) => inicial.partes[claveParte(g)]?.[c] !== '')]),
    ),
  );
  const alternar = (clave: string) => setAbiertas((a) => ({ ...a, [clave]: !a[clave] }));
  const todasAbiertas = esp.partes.every((g) => abiertas[claveParte(g)]);
  const alternarTodas = () =>
    setAbiertas(Object.fromEntries(esp.partes.map((g) => [claveParte(g), !todasAbiertas])));

  const simple = (campo: 'radicado' | 'estado' | 'jurisdiccion' | 'clasificacion' | 'subclasificacion' | 'observaciones') =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValores((v) => ({ ...v, [campo]: e.target.value }));
      setErrores((er) => ({ ...er, [campo]: '' }));
    };
  const detalle = (nombre: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValores((v) => ({ ...v, detalle: { ...v.detalle, [nombre]: e.target.value } }));
  const parte = (clave: string, campo: (typeof CAMPOS_PARTE)[number]) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValores((v) => ({ ...v, partes: { ...v.partes, [clave]: { ...v.partes[clave]!, [campo]: e.target.value } } }));
    setErrores((er) => ({ ...er, [`${campo}:${clave}`]: '' }));
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validarProceso(tipo, valores);
    setErrores(errs);
    setErrorGeneral(null);
    // Una sección colapsada con un error se abre para que se vea.
    const conError = esp.partes.filter((g) => errs[`email:${claveParte(g)}`]).map((g) => [claveParte(g), true]);
    if (conError.length > 0) setAbiertas((a) => ({ ...a, ...Object.fromEntries(conError) }));
    if (Object.keys(errs).length > 0) return;
    setEnviando(true);
    try {
      await onEnviar(valores);
    } catch (err) {
      setErrorGeneral(mensajeDeGuardado(err));
      setEnviando(false);
    }
  }

  const lista = (id: string, opciones: string[] | undefined) => (
    <datalist id={id}>
      {(opciones ?? []).map((o) => (
        <option key={o} value={o} />
      ))}
    </datalist>
  );

  return (
    <form className="proceso-form" onSubmit={onSubmit} noValidate aria-label={modo === 'crear' ? 'Nuevo registro' : 'Modificar registro'}>
      {errorGeneral && (
        <div role="alert" className="error-general">
          {errorGeneral}
        </div>
      )}

      <fieldset className="grupo">
        <legend>Datos del proceso</legend>
        <div className="rejilla">
          <div className="campo">
            <label htmlFor="p-radicado">Radicado</label>
            <input
              id="p-radicado"
              value={valores.radicado}
              onChange={simple('radicado')}
              readOnly={modo === 'editar'}
              aria-invalid={errores.radicado ? true : undefined}
              aria-describedby={errores.radicado ? 'p-radicado-error' : undefined}
            />
            {errores.radicado && (
              <p id="p-radicado-error" className="error-campo">
                {errores.radicado}
              </p>
            )}
            {modo === 'editar' && <p className="ayuda">El radicado identifica el proceso y no se puede cambiar.</p>}
          </div>
          <div className="campo">
            <label htmlFor="p-estado">Estado</label>
            <input id="p-estado" list="l-estados" value={valores.estado} onChange={simple('estado')} />
            {lista('l-estados', catalogos?.estados)}
          </div>
          <div className="campo">
            <label htmlFor="p-jurisdiccion">Jurisdicción</label>
            <input id="p-jurisdiccion" list="l-jurisdicciones" value={valores.jurisdiccion} onChange={simple('jurisdiccion')} />
            {lista('l-jurisdicciones', catalogos?.jurisdicciones)}
          </div>
          <div className="campo">
            <label htmlFor="p-clasificacion">Clasificación</label>
            <input id="p-clasificacion" list="l-clasificaciones" value={valores.clasificacion} onChange={simple('clasificacion')} />
            {lista('l-clasificaciones', catalogos?.clasificaciones)}
          </div>
          <div className="campo">
            <label htmlFor="p-subclasificacion">{tipo === 'tutela' ? 'Subclasificación / derechos' : 'Subclasificación'}</label>
            <input id="p-subclasificacion" value={valores.subclasificacion} onChange={simple('subclasificacion')} />
          </div>
          {esp.detalle.map((d) => (
            <div className="campo" key={d.nombre}>
              <label htmlFor={`d-${d.nombre}`}>{d.etiqueta}</label>
              <input id={`d-${d.nombre}`} value={valores.detalle[d.nombre] ?? ''} onChange={detalle(d.nombre)} />
            </div>
          ))}
        </div>
      </fieldset>

      <div className="partes-barra">
        <h2>Partes</h2>
        <button type="button" className="btn-secundario" onClick={alternarTodas}>
          {todasAbiertas ? 'Contraer todas' : 'Expandir todas'}
        </button>
      </div>

      {esp.partes.map((g) => {
        const clave = claveParte(g);
        const idCuerpo = `cuerpo-${clave}`.replace(':', '-');
        const abierta = abiertas[clave] ?? true;
        const campos = CAMPOS_PARTE.filter((c) => c !== 'tarjeta_profesional' || g.tarjeta);
        const nombre = valores.partes[clave]!.nombre.trim();
        return (
          <fieldset className={`grupo grupo-parte${abierta ? '' : ' grupo-cerrado'}`} key={clave} aria-labelledby={`titulo-${idCuerpo}`}>
            <button
              type="button"
              className="grupo-toggle"
              aria-expanded={abierta}
              aria-controls={idCuerpo}
              onClick={() => alternar(clave)}
            >
              <span className="grupo-flecha" aria-hidden="true">
                {abierta ? '▾' : '▸'}
              </span>
              <span id={`titulo-${idCuerpo}`} className="grupo-titulo">
                {g.etiqueta}
              </span>
              {!abierta && <span className="grupo-resumen">{nombre !== '' ? nombre : 'Sin datos'}</span>}
            </button>
            <div id={idCuerpo} className="rejilla" hidden={!abierta}>
              {campos.map((c) => {
                const id = `${clave}-${c}`.replace(':', '-');
                const error = errores[`${c}:${clave}`];
                return (
                  <div className="campo" key={c}>
                    <label htmlFor={id}>
                      {ETIQUETA_PARTE[c]} <span className="solo-lector">{g.etiqueta}</span>
                    </label>
                    <input
                      id={id}
                      type={c === 'email' ? 'email' : 'text'}
                      list={c === 'tipo_identificacion' ? 'l-tipos-id' : undefined}
                      value={valores.partes[clave]![c]}
                      onChange={parte(clave, c)}
                      aria-invalid={error ? true : undefined}
                    />
                    {error && <p className="error-campo">{error}</p>}
                  </div>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      {lista('l-tipos-id', TIPOS_IDENTIFICACION)}

      <fieldset className="grupo">
        <legend>Observaciones</legend>
        <div className="campo">
          <label htmlFor="p-observaciones">Observaciones / número de archivos PDF y de qué se trata el último auto</label>
          <textarea id="p-observaciones" rows={4} value={valores.observaciones} onChange={simple('observaciones')} />
        </div>
      </fieldset>

      <div className="form-acciones">
        <button type="submit" disabled={enviando}>
          {enviando ? 'Guardando…' : modo === 'crear' ? 'Crear registro' : 'Guardar cambios'}
        </button>
        <Link className="btn-enlace" to="/tablero">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
