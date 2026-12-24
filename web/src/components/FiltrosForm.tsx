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
    setBorrador((b) => ({ ...b, [campo]: e.target.value }));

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
      {select('clasificacion', 'Clasificación', catalogos?.clasificaciones)}
      {select('subclasificacion', 'Subclasificación', catalogos?.subclasificaciones)}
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
