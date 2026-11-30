import { useId, useState, type FormEvent } from 'react';
import type { UsuarioAdmin } from '../api/admin';

interface Props {
  /** Qué se reasigna, para el texto del botón y la etiqueta: "3 procesos", "los 12 procesos de Ana"… */
  descripcion: string;
  /** Cuentas a las que se puede reasignar (aprobadas). */
  destinos: UsuarioAdmin[];
  onReasignar: (destino: UsuarioAdmin) => Promise<void>;
  onCancelar: () => void;
}

/** Elige la cuenta destino y confirma. Solo lo ven los administradores. */
export function Reasignar({ descripcion, destinos, onReasignar, onCancelar }: Props) {
  const id = useId();
  const [destino, setDestino] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const u = destinos.find((d) => d.id === destino);
    if (!u) return;
    setEnviando(true);
    try {
      await onReasignar(u);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="reasignar" onSubmit={enviar}>
      <label htmlFor={id}>Reasignar {descripcion} a</label>
      <select id={id} value={destino} onChange={(e) => setDestino(e.target.value)} required>
        <option value="">Elige una cuenta…</option>
        {destinos.map((d) => (
          <option key={d.id} value={d.id}>
            {d.nombre} ({d.email})
          </option>
        ))}
      </select>
      <button type="submit" className="btn-compacto" disabled={!destino || enviando}>
        {enviando ? 'Reasignando…' : 'Reasignar'}
      </button>
      <button type="button" className="btn-secundario" onClick={onCancelar}>
        Cancelar
      </button>
    </form>
  );
}
