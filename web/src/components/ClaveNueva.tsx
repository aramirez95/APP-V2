import { useId, useState, type FormEvent } from 'react';

interface Props {
  /** De quién es la cuenta, para el texto de la etiqueta. */
  nombre: string;
  onGuardar: (clave: string) => Promise<void>;
  onCancelar: () => void;
}

// Sin 0/O, 1/l/I: la clave se comunica de palabra o por mensaje y no debe prestarse a confusión.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** Clave aleatoria de 12 caracteres (generador criptográfico del navegador). */
export function generarClave(largo = 12): string {
  const valores = new Uint32Array(largo);
  crypto.getRandomValues(valores);
  return Array.from(valores, (v) => ALFABETO[v % ALFABETO.length]).join('');
}

/** Panel para fijar una contraseña nueva a una cuenta. Solo lo ven los administradores. */
export function ClaveNueva({ nombre, onGuardar, onCancelar }: Props) {
  const id = useId();
  const [clave, setClave] = useState('');
  const [visible, setVisible] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const valida = clave.length >= 8 && clave.length <= 72;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!valida) return;
    setEnviando(true);
    try {
      await onGuardar(clave);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="clave-nueva" onSubmit={enviar}>
      <label htmlFor={id}>Nueva contraseña de {nombre}</label>
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={clave}
        onChange={(e) => setClave(e.target.value)}
        minLength={8}
        maxLength={72}
        autoComplete="new-password"
        autoFocus
        required
      />
      <button type="button" className="btn-secundario" onClick={() => setVisible(!visible)}>
        {visible ? 'Ocultar' : 'Mostrar'}
      </button>
      <button
        type="button"
        className="btn-secundario"
        onClick={() => {
          setClave(generarClave());
          setVisible(true);
        }}
      >
        Generar
      </button>
      <button type="submit" className="btn-compacto" disabled={!valida || enviando}>
        {enviando ? 'Guardando…' : 'Restablecer'}
      </button>
      <button type="button" className="btn-secundario" onClick={onCancelar}>
        Cancelar
      </button>
      <p className="ayuda">
        Mínimo 8 caracteres. Se cerrarán todas sus sesiones abiertas. Entrégale la contraseña por un medio seguro.
      </p>
    </form>
  );
}
