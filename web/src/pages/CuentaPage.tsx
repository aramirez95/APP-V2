import { useState, type FormEvent } from 'react';
import { cambiarContrasena } from '../api/auth';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';

/** Datos de la cuenta propia y cambio de contraseña. */
export function CuentaPage() {
  const { user } = useAuth();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setAviso(null);
    if (nueva.length < 8) return setError('La contraseña nueva debe tener al menos 8 caracteres.');
    if (nueva.length > 72) return setError('La contraseña nueva no puede superar 72 caracteres.');
    if (nueva !== repetida) return setError('Las contraseñas nuevas no coinciden.');
    if (nueva === actual) return setError('La contraseña nueva debe ser distinta de la actual.');
    if (!user) return;
    setError(null);
    setEnviando(true);
    try {
      await cambiarContrasena(user.email, actual, nueva);
      setActual('');
      setNueva('');
      setRepetida('');
      setAviso('Contraseña actualizada. Úsala la próxima vez que ingreses.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="contenido">
      <h1>Mi cuenta</h1>
      <p className="muted intro">
        {user?.nombre} · {user?.email}
      </p>
      <h2>Cambiar contraseña</h2>
      {error && (
        <div role="alert" className="error-general">
          {error}
        </div>
      )}
      {aviso && (
        <div role="status" className="aviso">
          {aviso}
        </div>
      )}
      <form className="form-cuenta" onSubmit={enviar}>
        <label>
          Contraseña actual
          <input type="password" value={actual} onChange={(e) => setActual(e.target.value)} autoComplete="current-password" required />
        </label>
        <label>
          Contraseña nueva
          <input type="password" value={nueva} onChange={(e) => setNueva(e.target.value)} autoComplete="new-password" minLength={8} maxLength={72} required />
        </label>
        <label>
          Repite la contraseña nueva
          <input type="password" value={repetida} onChange={(e) => setRepetida(e.target.value)} autoComplete="new-password" required />
        </label>
        <p className="ayuda">Mínimo 8 caracteres.</p>
        <div>
          <button type="submit" disabled={enviando}>
            {enviando ? 'Guardando…' : 'Cambiar contraseña'}
          </button>
        </div>
      </form>
    </main>
  );
}
