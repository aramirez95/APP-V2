import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { obtenerCatalogos, obtenerResumen } from '../api/dashboard';
import type { Filtros } from '../api/types';
import { FiltrosForm } from '../components/FiltrosForm';
import { ImportarPanel } from '../components/ImportarPanel';
import { TipoSeccion } from '../components/TipoSeccion';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';
import { ETIQUETA_TIPO, TIPOS, esTipo, type Tipo } from '../lib/tipos';

const SIN_FILTROS: Filtros = {
  radicado: '',
  nombre: '',
  identificacion: '',
  jurisdiccion: '',
  clasificacion: '',
  estado: '',
  mios: false,
};

/** El estado de la búsqueda vive en la URL, para poder compartirla y recargar sin perderla. */
function leerUrl(p: URLSearchParams): { tipos: Tipo[]; filtros: Filtros } {
  const crudos = p.get('tipos');
  const tipos = crudos === null ? [...TIPOS] : crudos.split(',').filter(esTipo);
  return {
    tipos: TIPOS.filter((t) => tipos.includes(t)),
    filtros: {
      radicado: p.get('radicado') ?? '',
      nombre: p.get('nombre') ?? '',
      identificacion: p.get('identificacion') ?? '',
      jurisdiccion: p.get('jurisdiccion') ?? '',
      clasificacion: p.get('clasificacion') ?? '',
      estado: p.get('estado') ?? '',
      mios: p.get('mios') === '1',
    },
  };
}

function escribirUrl(tipos: Tipo[], f: Filtros): URLSearchParams {
  const p = new URLSearchParams();
  if (tipos.length !== TIPOS.length) p.set('tipos', tipos.join(','));
  for (const campo of ['radicado', 'nombre', 'identificacion', 'jurisdiccion', 'clasificacion', 'estado'] as const) {
    if (f[campo].trim() !== '') p.set(campo, f[campo].trim());
  }
  if (f.mios) p.set('mios', '1');
  return p;
}

export function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const { tipos, filtros } = useMemo(() => leerUrl(params), [params]);
  const [recarga, setRecarga] = useState(0);
  const [verImportar, setVerImportar] = useState(false);

  const resumen = useApi((token, signal) => obtenerResumen(token, signal), [recarga]);
  const catalogos = useApi((token, signal) => obtenerCatalogos(token, signal), [recarga]);

  const alternarTipo = (t: Tipo) => {
    const nuevos = tipos.includes(t) ? tipos.filter((x) => x !== t) : TIPOS.filter((x) => x === t || tipos.includes(x));
    setParams(escribirUrl(nuevos, filtros), { replace: true });
  };

  return (
    <main className="contenido">
      <h1>Tablero</h1>

      {(resumen.error || catalogos.error) && (
        <div role="alert" className="error-general">
          {resumen.error
            ? `No se pudo cargar el resumen: ${mensajeDeCarga(resumen.error)}`
            : `No se pudieron cargar las opciones de los filtros: ${mensajeDeCarga(catalogos.error!)}`}{' '}
          <button
            type="button"
            className="btn-enlace-inline"
            onClick={() => {
              resumen.recargar();
              catalogos.recargar();
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      <section className="tarjetas" aria-label="Resumen">
        <div className="tarjeta">
          <span className="tarjeta-valor">{resumen.data?.total ?? '—'}</span>
          <span className="tarjeta-etiqueta">Procesos en total</span>
        </div>
        <div className="tarjeta">
          <span className="tarjeta-valor">{resumen.data?.mios ?? '—'}</span>
          <span className="tarjeta-etiqueta">Mis procesos</span>
        </div>
      </section>

      <section className="panel" aria-label="Tipos de proceso">
        <div className="panel-fila">
          <fieldset className="tipos">
            <legend>Tipos de proceso a mostrar</legend>
            {TIPOS.map((t) => (
              <label key={t} className={`chip${tipos.includes(t) ? ' chip-activo' : ''}`}>
                <input type="checkbox" checked={tipos.includes(t)} onChange={() => alternarTipo(t)} />
                {ETIQUETA_TIPO[t]}
                {resumen.data && <span className="chip-n">{resumen.data.porTipo[t]}</span>}
              </label>
            ))}
          </fieldset>

          <div className="acciones">
            <span className="acciones-titulo">Crear registro</span>
            <div className="acciones-botones">
              {TIPOS.map((t) => (
                <Link key={t} className="btn-enlace" to={`/registros/${t}/nuevo`}>
                  Nuevo {ETIQUETA_TIPO[t].toLowerCase()}
                </Link>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="btn-secundario"
            aria-expanded={verImportar}
            onClick={() => setVerImportar((v) => !v)}
          >
            {verImportar ? 'Ocultar carga masiva' : 'Carga masiva (Excel)'}
          </button>
        </div>
      </section>

      {verImportar && <ImportarPanel onImportado={() => setRecarga((n) => n + 1)} />}

      <FiltrosForm
        filtros={filtros}
        catalogos={catalogos.data}
        onAplicar={(f) => setParams(escribirUrl(tipos, f), { replace: true })}
        onLimpiar={() => setParams(escribirUrl(tipos, SIN_FILTROS), { replace: true })}
      />

      {tipos.length === 0 ? (
        <p className="vacio-general">Selecciona al menos un tipo de proceso para ver resultados.</p>
      ) : (
        tipos.map((t) => <TipoSeccion key={`${t}|${JSON.stringify(filtros)}`} tipo={t} filtros={filtros} recarga={recarga} />)
      )}
    </main>
  );
}
