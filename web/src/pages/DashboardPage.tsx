import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listarUsuarios } from '../api/admin';
import { obtenerCatalogos, obtenerFilasResumen, obtenerPorAnio } from '../api/dashboard';
import { exportarExcel } from '../api/procesos';
import type { Filtros } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { FiltrosForm } from '../components/FiltrosForm';
import { GraficoBarras, GraficoLineas, type Punto } from '../components/Graficos';
import { Icono, type NombreIcono } from '../components/Icono';
import { ImportarPanel } from '../components/ImportarPanel';
import { TipoSeccion } from '../components/TipoSeccion';
import { useApi } from '../hooks/useApi';
import { puedeModificar } from '../lib/permisos';
import { mensajeDeCarga } from '../lib/errores';
import { construirResumen } from '../lib/resumen';
import { ETIQUETA_TIPO, TIPOS, esTipo, type Tipo } from '../lib/tipos';

const SIN_FILTROS: Filtros = {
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
      subclasificacion: p.get('subclasificacion') ?? '',
      auto_seguir_adelante: p.get('auto_seguir_adelante') ?? '',
      estado: p.get('estado') ?? '',
      mios: p.get('mios') === '1',
    },
  };
}

function escribirUrl(tipos: Tipo[], f: Filtros): URLSearchParams {
  const p = new URLSearchParams();
  if (tipos.length !== TIPOS.length) p.set('tipos', tipos.join(','));
  for (const campo of ['radicado', 'nombre', 'identificacion', 'jurisdiccion', 'clasificacion', 'subclasificacion', 'auto_seguir_adelante', 'estado'] as const) {
    if (f[campo].trim() !== '') p.set(campo, f[campo].trim());
  }
  if (f.mios) p.set('mios', '1');
  return p;
}

/** Porcentaje entero; una parte pequeña pero no nula se muestra "<1%" para no confundirla con cero. */
const porcentaje = (parte: number, total: number) => {
  if (total <= 0 || parte <= 0) return '0%';
  const p = Math.round((parte / total) * 100);
  return p === 0 ? '<1%' : `${p}%`;
};

interface Kpi {
  titulo: string;
  valor: number | undefined;
  detalle: React.ReactNode;
  icono: NombreIcono;
  tono: string;
  /** Tipo con la pestaña desactivada: su tarjeta queda atenuada. */
  inactivo?: boolean;
}

function TarjetaKpi({ titulo, valor, detalle, icono, tono, inactivo }: Kpi) {
  return (
    <article className={`kpi${inactivo ? ' kpi-inactivo' : ''}`}>
      <p className="kpi-titulo">{titulo}</p>
      <div className="kpi-cuerpo">
        <span className="tarjeta-valor">{valor ?? '—'}</span>
        <span className={`kpi-icono ${tono}`}>
          <Icono nombre={icono} />
        </span>
      </div>
      <p className="kpi-detalle">{detalle}</p>
    </article>
  );
}

const MAX_BARRAS = 8;

export function DashboardPage() {
  const { token, user } = useAuth();
  const esAdmin = user?.rol === 'superadmin';
  const modifica = puedeModificar(user?.rol);
  const [params, setParams] = useSearchParams();
  const { tipos, filtros } = useMemo(() => leerUrl(params), [params]);
  const [recarga, setRecarga] = useState(0);
  const [verImportar, setVerImportar] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorExportar, setErrorExportar] = useState<string | null>(null);

  // Indicadores y gráficos siguen las pestañas y los filtros, igual que los listados.
  const claveFiltros = JSON.stringify(filtros);
  const claveTipos = tipos.join(',');
  const resumen = useApi((signal) => obtenerFilasResumen(filtros, signal), [recarga, claveFiltros]);
  const catalogos = useApi((signal) => obtenerCatalogos(signal), [recarga]);
  const anios = useApi((signal) => obtenerPorAnio(tipos, filtros, signal), [recarga, claveFiltros, claveTipos]);
  const hayFiltros = tipos.length !== TIPOS.length || escribirUrl([...TIPOS], filtros).toString() !== '';
  // Solo administradores: responsables de cada proceso y cuentas a las que se puede reasignar.
  const equipo = useApi((signal) => (esAdmin ? listarUsuarios(signal) : Promise.resolve(null)), [esAdmin]);

  /** Todos los tipos con los filtros (para las pestañas) y solo los tipos activos (para el tablero). */
  const todos = useMemo(() => (resumen.data ? construirResumen(resumen.data, 'todos') : undefined), [resumen.data]);
  const r = useMemo(
    () =>
      resumen.data
        ? construirResumen(
            resumen.data.filter((f) => tipos.includes(f.tipo)),
            'todos',
          )
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resumen.data, claveTipos],
  );
  const estados = r?.porEstado ?? [];
  const contar = (patron: string) =>
    estados.filter((e) => e.estado.toLocaleLowerCase('es').includes(patron)).reduce((a, e) => a + e.total, 0);
  const alDespacho = contar('despacho');
  const enSecretaria = contar('secretar');

  const barras: Punto[] = useMemo(() => {
    const lista = estados.map((e) => ({ etiqueta: e.estado, valor: e.total }));
    if (lista.length <= MAX_BARRAS) return lista;
    const otros = lista.slice(MAX_BARRAS - 1).reduce((a, e) => a + e.valor, 0);
    return [...lista.slice(0, MAX_BARRAS - 1), { etiqueta: 'Otros', valor: otros }];
  }, [estados]);
  const lineas: Punto[] = (anios.data ?? []).map((a) => ({ etiqueta: String(a.anio), valor: a.total }));

  const alternarTipo = (t: Tipo) => {
    const nuevos = tipos.includes(t) ? tipos.filter((x) => x !== t) : TIPOS.filter((x) => x === t || tipos.includes(x));
    setParams(escribirUrl(nuevos, filtros), { replace: true });
  };

  async function exportar() {
    if (!token) return;
    setErrorExportar(null);
    setExportando(true);
    try {
      await exportarExcel(token, filtros, tipos.length === 1 ? tipos[0] : undefined);
    } catch (err) {
      setErrorExportar(`No se pudo exportar: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setExportando(false);
    }
  }

  const kpis: Kpi[] = [
    {
      titulo: 'Total procesos',
      valor: r?.total,
      detalle: (
        <>
          <strong className="kpi-cifra">{r?.mios ?? '—'}</strong> a tu cargo
        </>
      ),
      icono: 'tendencia',
      tono: 'tono-oscuro',
    },
    ...TIPOS.map((t): Kpi => ({
      titulo: ETIQUETA_TIPO[t],
      valor: todos?.porTipo[t],
      detalle: !tipos.includes(t) ? (
        'Pestaña desactivada'
      ) : (
        <>
          <strong className="kpi-cifra">{r ? porcentaje(r.porTipo[t], r.total) : '—'}</strong> del total
        </>
      ),
      icono: t,
      tono: `tono-${t}`,
      inactivo: !tipos.includes(t),
    })),
  ];

  return (
    <main className="contenido">
      <div className="titulo-pagina">
        <h1>Tablero</h1>
        <nav className="migas" aria-label="Ruta">
          <Icono nombre="inicio" tamano={16} />
          <span>Inicio</span>
          <span aria-hidden="true">&gt;</span>
          <span aria-current="page">Tablero</span>
        </nav>
      </div>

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

      {hayFiltros && (
        <div className="filtro-activo" role="status">
          <span>
            <strong>Tablero filtrado:</strong>{' '}
            {r ? `${r.total} proceso${r.total === 1 ? '' : 's'} coinciden` : 'actualizando…'} con las pestañas y los
            filtros de búsqueda.
          </span>
          <button
            type="button"
            className="btn-enlace-inline"
            onClick={() => setParams(new URLSearchParams(), { replace: true })}
          >
            Quitar filtros
          </button>
        </div>
      )}

      <section className="kpis" aria-label="Resumen" aria-busy={resumen.cargando}>
        {kpis.map((k) => (
          <TarjetaKpi key={k.titulo} {...k} />
        ))}
      </section>

      <section className="paneles" aria-label="Indicadores" aria-busy={resumen.cargando || anios.cargando}>
        <div className="columna-mini">
          <article className="mini">
            <p className="mini-titulo">Al despacho</p>
            <span className="mini-valor">{r ? alDespacho : '—'}</span>
            <span className="mini-icono tono-penal">
              <Icono nombre="juez" />
            </span>
          </article>
          <article className="mini">
            <p className="mini-titulo">En secretaría</p>
            <span className="mini-valor">{r ? enSecretaria : '—'}</span>
            <span className="mini-icono tono-civil">
              <Icono nombre="documento" />
            </span>
          </article>
        </div>

        <article className="panel-grafico">
          <h2 className="panel-titulo">Procesos por año de radicación</h2>
          {lineas.length > 0 ? (
            <GraficoLineas titulo="Procesos por año de radicación" datos={lineas} columna="Año" />
          ) : (
            <p className="grafico-vacio">{anios.cargando ? 'Cargando…' : 'Sin radicados con año reconocible.'}</p>
          )}
        </article>

        <article className="exportar">
          <div className="exportar-franja" />
          <button
            type="button"
            className="exportar-boton"
            onClick={exportar}
            disabled={exportando}
            aria-describedby="exportar-ayuda"
          >
            <span className="exportar-circulo">
              <Icono nombre="bajar" tamano={44} />
            </span>
            <span className="exportar-texto">{exportando ? 'Exportando…' : 'Exportar Excel'}</span>
          </button>
          <p id="exportar-ayuda" className="exportar-ayuda">
            {tipos.length === 1 ? `Solo ${ETIQUETA_TIPO[tipos[0]!].toLowerCase()}` : 'Todos los tipos'}, con los filtros
            actuales.
          </p>
          {errorExportar && (
            <p role="alert" className="error-campo">
              {errorExportar}
            </p>
          )}
        </article>

        <article className="panel-grafico panel-barras">
          <h2 className="panel-titulo">Procesos por estado</h2>
          {barras.length > 0 ? (
            <GraficoBarras titulo="Procesos por estado" datos={barras} columna="Estado" />
          ) : (
            <p className="grafico-vacio">{resumen.cargando ? 'Cargando…' : 'Todavía no hay procesos.'}</p>
          )}
        </article>
      </section>

      <section className="registros" aria-labelledby="titulo-registros">
        <div className="registros-cabecera">
          <h2 id="titulo-registros" className="seccion-titulo">
            Registros
          </h2>
          {modifica && (
          <div className="registros-acciones">
            <button
              type="button"
              className="btn-secundario"
              aria-expanded={verImportar}
              onClick={() => setVerImportar((v) => !v)}
            >
              <Icono nombre="subir" tamano={18} />
              {verImportar ? 'Ocultar carga masiva' : 'Carga masiva (Excel)'}
            </button>
          </div>
          )}
        </div>

        {!modifica && !filtros.radicado.trim() && !filtros.nombre.trim() && !filtros.identificacion.trim() && (
          <p role="status" className="aviso">
            Con tu perfil solo ves los procesos que buscas: escribe un radicado, un nombre o una identificación en los filtros.
          </p>
        )}

        {modifica && verImportar && <ImportarPanel onImportado={() => setRecarga((n) => n + 1)} />}

        <fieldset className="pestanas">
          <legend className="solo-lector">Tipos de proceso a mostrar</legend>
          {TIPOS.map((t) => (
            <label key={t} className={`pestana tipo-${t}${tipos.includes(t) ? ' pestana-activa' : ''}`}>
              <input type="checkbox" checked={tipos.includes(t)} onChange={() => alternarTipo(t)} />
              <span className="pestana-nombre">{ETIQUETA_TIPO[t]}</span>
              {todos && <span className="pestana-n">{todos.porTipo[t]}</span>}
            </label>
          ))}
        </fieldset>

        <FiltrosForm
          filtros={filtros}
          catalogos={catalogos.data}
          onAplicar={(f) => setParams(escribirUrl(tipos, f), { replace: true })}
          onLimpiar={() => setParams(escribirUrl(tipos, SIN_FILTROS), { replace: true })}
        />

        {tipos.length === 0 ? (
          <p className="vacio-general">Selecciona al menos un tipo de proceso para ver resultados.</p>
        ) : (
          tipos.map((t) => (
            <TipoSeccion
              key={`${t}|${JSON.stringify(filtros)}`}
              tipo={t}
              filtros={filtros}
              recarga={recarga}
              equipo={equipo.data?.items}
              onReasignado={() => setRecarga((n) => n + 1)}
            />
          ))
        )}
      </section>
    </main>
  );
}
