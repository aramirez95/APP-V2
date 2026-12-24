import { useState, type FormEvent } from 'react';
import { descargarOficiosSentencia } from '../api/procesos';
import type { Proceso } from '../api/types';
import { partesFecha } from '../lib/documentos/texto-pertenencia';
import { OFICIOS_SENTENCIA } from '../lib/documentos/texto-sentencia';
import { mensajeDeCarga } from '../lib/errores';

interface Props {
  proceso: Proceso;
  onCerrar: () => void;
}

const ACTA_BASE = `Se instaló la audiencia de instrucción y juzgamiento con la presencia de las partes y sus apoderados. Se practicaron las pruebas decretadas, se escucharon los alegatos de conclusión y se dictó sentencia en los términos que constan en la grabación de la diligencia.`;

/** Pide los datos propios de la sentencia y genera, en un .zip, los cinco oficios de registro y (opcional) el acta. */
export function SentenciaPanel({ proceso, onCerrar }: Props) {
  const [v, setV] = useState({
    primero: '',
    fechaSentencia: '',
    sentenciaTexto: '',
    expedicion: '',
    fmiMayor: '',
    predioMayor: '',
    linderosMayor: '',
    linderosMenor: '',
    inscripcionOficio: '',
    fechaInscripcion: '',
    foliosDemanda: '',
    foliosCertificado: '',
    catastroOficina: 'Guaduas-Cundinamarca',
    horaInicio: '',
    horaFin: '',
    actaTexto: ACTA_BASE,
    juez: '',
    secretarioCargo: 'La secretaria,',
    secretario: 'Luisa Alejandra Bravo Sainea',
  });
  const [acta, setActa] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intentado, setIntentado] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  const numero = Number(v.primero);
  const primeroMal = !Number.isInteger(numero) || numero < 1 || numero > 99_990;
  const vacio = (k: keyof typeof v) => v[k].trim() === '';
  const faltan: (keyof typeof v)[] = [
    'sentenciaTexto', 'fmiMayor', 'predioMayor', 'linderosMayor', 'linderosMenor',
    'inscripcionOficio', 'foliosDemanda', 'foliosCertificado', 'catastroOficina',
    ...(acta ? (['horaInicio', 'horaFin', 'actaTexto', 'juez', 'secretarioCargo', 'secretario'] as const) : []),
  ];
  const mal = (k: keyof typeof v) => intentado && vacio(k);
  const fechaMal = (k: 'fechaSentencia' | 'fechaInscripcion') => intentado && !partesFecha(v[k]);
  const cinco = (n: number) => String(n).padStart(5, '0');

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (primeroMal || !partesFecha(v.fechaSentencia) || !partesFecha(v.fechaInscripcion) || faltan.some(vacio)) return;
    setError(null);
    setEnviando(true);
    try {
      await descargarOficiosSentencia(proceso.radicado, {
        primerOficio: numero,
        fechaSentencia: v.fechaSentencia,
        fechaInscripcion: v.fechaInscripcion,
        sentenciaTexto: v.sentenciaTexto,
        expedicion: v.expedicion,
        fmiMayor: v.fmiMayor,
        predioMayor: v.predioMayor,
        linderosMayor: v.linderosMayor,
        linderosMenor: v.linderosMenor,
        inscripcionOficio: v.inscripcionOficio,
        foliosDemanda: v.foliosDemanda,
        foliosCertificado: v.foliosCertificado,
        catastroOficina: v.catastroOficina,
        incluirActa: acta,
        actaTexto: v.actaTexto,
        horaInicio: v.horaInicio,
        horaFin: v.horaFin,
        juez: v.juez,
        secretarioCargo: v.secretarioCargo,
        secretario: v.secretario,
      });
      onCerrar();
    } catch (err) {
      setError(`No se pudieron generar los documentos: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setEnviando(false);
    }
  }

  const texto = (k: keyof typeof v, id: string, etiqueta: string, ph = '', max = 200) => (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input id={id} value={v[k]} maxLength={max} aria-invalid={mal(k)} onChange={set(k)} placeholder={ph} />
      {mal(k) && <p className="error-campo">Este dato es obligatorio.</p>}
    </div>
  );
  const area = (k: keyof typeof v, id: string, etiqueta: string, filas = 3) => (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <textarea id={id} rows={filas} value={v[k]} aria-invalid={mal(k)} onChange={set(k)} />
      {mal(k) && <p className="error-campo">Este dato es obligatorio.</p>}
    </div>
  );

  return (
    <form className="panel" role="dialog" aria-label={`Registro de sentencia ${proceso.radicado}`} onSubmit={enviar} noValidate>
      <h3>Registro de sentencia · {proceso.radicado}</h3>
      <p className="muted">
        Genera en un .zip los {OFICIOS_SENTENCIA.length} oficios ({OFICIOS_SENTENCIA.map((o) => o.nombre).join('; ')}) y,
        si lo marcas, el acta de la audiencia. Las partes salen del registro.
      </p>
      <div className="rejilla">
        <div className="campo">
          <label htmlFor="sen-primero">Número del primer oficio</label>
          <input id="sen-primero" inputMode="numeric" value={v.primero} aria-invalid={intentado && primeroMal} onChange={set('primero')} placeholder="205" />
          {!primeroMal ? (
            <p className="ayuda">
              Se numerarán del {cinco(numero)} al {cinco(numero + OFICIOS_SENTENCIA.length - 1)}.
            </p>
          ) : (
            intentado && <p className="error-campo">Escribe el número del primer oficio.</p>
          )}
        </div>
        <div className="campo">
          <label htmlFor="sen-fecha">Fecha de la sentencia</label>
          <input id="sen-fecha" type="date" value={v.fechaSentencia} aria-invalid={fechaMal('fechaSentencia')} onChange={set('fechaSentencia')} />
          {fechaMal('fechaSentencia') && <p className="error-campo">Indica la fecha de la sentencia.</p>}
        </div>
        {texto('expedicion', 'sen-exp', 'Cédula expedida en (opcional)', 'Bogotá', 100)}
        {texto('fmiMayor', 'sen-fmi', 'FMI del predio de mayor extensión', '156-1234', 50)}
        {texto('catastroOficina', 'sen-cat', 'Oficina de Catastro', 'Guaduas-Cundinamarca', 100)}
        {texto('inscripcionOficio', 'sen-insc', 'Oficio de inscripción de la demanda (número)', '0123', 50)}
        <div className="campo">
          <label htmlFor="sen-finsc">Fecha del oficio de inscripción de la demanda</label>
          <input id="sen-finsc" type="date" value={v.fechaInscripcion} aria-invalid={fechaMal('fechaInscripcion')} onChange={set('fechaInscripcion')} />
          {fechaMal('fechaInscripcion') && <p className="error-campo">Indica la fecha del oficio.</p>}
        </div>
        {texto('foliosDemanda', 'sen-fdem', 'Folios de la demanda', '1 al 40', 50)}
        {texto('foliosCertificado', 'sen-fcert', 'Folios del certificado de tradición', '41 al 45', 50)}
      </div>
      {area('sentenciaTexto', 'sen-texto', 'Parte resolutiva de la sentencia (se transcribe en los oficios)', 5)}
      {area('predioMayor', 'sen-predio', 'Descripción del predio de mayor extensión (denominado …, ubicado en …)', 2)}
      {area('linderosMayor', 'sen-lmay', 'Linderos del predio de mayor extensión', 4)}
      {area('linderosMenor', 'sen-lmen', 'Linderos del predio de menor extensión (el que se usucapió)', 4)}
      <label className="check">
        <input type="checkbox" checked={acta} onChange={(e) => setActa(e.target.checked)} /> Incluir el acta de la audiencia
      </label>
      {acta && (
        <>
          <div className="rejilla">
            {texto('horaInicio', 'sen-hi', 'Hora de inicio (24 h)', '09:00', 20)}
            {texto('horaFin', 'sen-hf', 'Hora de finalización (24 h)', '10:30', 20)}
            {texto('juez', 'sen-juez', 'Nombre del juez', '', 100)}
            {texto('secretarioCargo', 'sen-scargo', 'Cargo del secretario', '', 100)}
            {texto('secretario', 'sen-sec', 'Nombre del secretario', '', 100)}
          </div>
          {area('actaTexto', 'sen-acta', 'Desarrollo de la audiencia', 6)}
        </>
      )}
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
