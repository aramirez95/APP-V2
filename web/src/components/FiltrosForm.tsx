import { useEffect, useState, type FormEvent } from 'react';
import type { Catalogos, Filtros } from '../api/types';

interface Props {
  filtros: Filtros;
  catalogos: Catalogos | null;
  onAplicar: (f: Filtros) => void;
  onLimpiar: () => void;
}

export function FiltrosForm({ filtros, catalogos, onAplicar, onLimpiar }: Props) {
  const [borrador, setBorrador] = useState<Filtros>(filtros);
  // Si los filtros cambian desde fuera (limpiar, URL), el formulario los refleja.
  useEffect(() => setBorrador(filtros), [filtros]);

  const texto = (campo: 'radicado' | 'nombre' | 'identificacion') => (e: React.ChangeEvent<HTMLInputElement>) =>
    setBorrador((b) => ({ ...b, [campo]: e.target.value }));
  const lista = (campo: 'jurisdiccion' | 'clasificacion' | 'subclasificacion' | 'auto_seguir_adelante' | 'estado') => (e: React.ChangeEvent<HTMLSelectElement>) =>
    setBorrador((b) => ajustar({ ...b, [campo]: e.target.value }, campo));

  // Cascada jurisdicción → clasificación → subclasificación: cada lista solo ofrece lo que existe dentro de lo ya elegido.
  const combos = catalogos?.combinaciones ?? [];
  const igual = (a: string, b: string) => a.toLocaleLowerCase('es') === b.trim().toLocaleLowerCase('es');
  const dentro = (
    campo: 'clasificacion' | 'subclasificacion',
    f: Pick<Filtros, 'jurisdiccion' | 'clasificacion'>,
  ): string[] | null => {
    if (combos.length === 0) return null;
    return combos
      .filter((c) => (f.jurisdiccion === '' || igual(c.jurisdiccion, f.jurisdiccion)) && (campo === 'clasificacion' || f.clasificacion === '' || igual(c.clasificacion, f.clasificacion)))
      .map((c) => c[campo]);
  };
  const ofrecidas = (campo: 'clasificacion' | 'subclasificacion', todas: string[] | undefined, f: Filtros) => {
    const validas = dentro(campo, f);
    return validas ? (todas ?? []).filter((o) => validas.some((v) => igual(v, o))) : todas;
  };
  // Al cambiar un nivel se descarta lo elegido más abajo que ya no pertenezca.
  function ajustar(f: Filtros, cambio: string): Filtros {
    let r = f;
    if (cambio === 'jurisdiccion' && r.clasificacion !== '' && !ofrecidas('clasificacion', catalogos?.clasificaciones, r)?.some((o) => igual(o, r.clasificacion))) {
      r = { ...r, clasificacion: '' };
    }
    if ((cambio === 'jurisdiccion' || cambio === 'clasificacion') && r.subclasificacion !== '' && !ofrecidas('subclasificacion', catalogos?.subclasificaciones, r)?.some((o) => igual(o, r.subclasificacion))) {
      r = { ...r, subclasificacion: '' };
    }
    return r;
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    onAplicar(borrador);
  }

  const select = (
    campo: 'jurisdiccion' | 'clasificacion' | 'subclasificacion' | 'auto_seguir_adelante' | 'estado',
    etiqueta: string,
    opciones: string[] | undefined,
  ) => (
    <div className="campo">
      <label htmlFor={`f-${campo}`}>{etiqueta}</label>
      <select id={`f-${campo}`} value={borrador[campo]} onChange={lista(campo)}>
        <option value="">Todas</option>
        {(opciones ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <form className="filtros" onSubmit={onSubmit} aria-label="Filtros de búsqueda">
      <div className="campo">
        <label htmlFor="f-radicado">Número de proceso</label>
        <input id="f-radicado" value={borrador.radicado} onChange={texto('radicado')} placeholder="Radicado o parte" />
      </div>
      <div className="campo">
        <label htmlFor="f-nombre">Nombre</label>
        <input id="f-nombre" value={borrador.nombre} onChange={texto('nombre')} placeholder="Demandante, víctima…" />
      </div>
      <div className="campo">
        <label htmlFor="f-identificacion">Número de identificación</label>
        <input
          id="f-identificacion"
          value={borrador.identificacion}
          onChange={texto('identificacion')}
          placeholder="Cédula o NIT"
          inputMode="numeric"
        />
      </div>
      {select('jurisdiccion', 'Jurisdicción', catalogos?.jurisdicciones)}
      {select('clasificacion', 'Clasificación', ofrecidas('clasificacion', catalogos?.clasificaciones, borrador))}
      {select('subclasificacion', 'Subclasificación', ofrecidas('subclasificacion', catalogos?.subclasificaciones, borrador))}
      {select('auto_seguir_adelante', 'Auto de seguir adelante con la ejecución', catalogos?.autosSeguirAdelante)}
      {select('estado', 'Estado', catalogos?.estados)}
      <div className="campo campo-check">
        <label>
          <input
            type="checkbox"
            checked={borrador.mios}
            onChange={(e) => setBorrador((b) => ({ ...b, mios: e.target.checked }))}
          />
          Solo mis procesos
        </label>
      </div>
      <div className="filtros-acciones">
        <button type="submit">Buscar</button>
        <button type="button" className="btn-secundario" onClick={onLimpiar}>
          Limpiar
        </button>
      </div>
    </form>
  );
}
