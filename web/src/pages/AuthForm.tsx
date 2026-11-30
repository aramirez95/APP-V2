import { useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, NetworkError } from '../api/client';
import type { ResultadoRegistro, Sesion } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import { MINUTOS_LIMITE, cerradaPorInactividad } from '../auth/inactividad';
import { AuthMarco } from '../components/AuthMarco';

export type Campo = 'nombre' | 'email' | 'password';
export type Valores = Record<Campo, string>;
export type Errores = Partial<Record<Campo, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validar(v: Valores, incluirNombre: boolean): Errores {
  const e: Errores = {};
  if (incluirNombre && v.nombre.trim() === '') e.nombre = 'Escribe tu nombre';
  if (!EMAIL_RE.test(v.email.trim())) e.email = 'Escribe un email válido, por ejemplo nombre@dominio.com';
  if (incluirNombre) {
    if (v.password.length < 8) e.password = 'La contraseña debe tener al menos 8 caracteres';
  } else if (v.password === '') {
    e.password = 'Escribe tu contraseña';
  }
  return e;
}

/** Traduce un fallo de la API a un mensaje claro para la persona usuaria. */
export function mensajeDeError(err: unknown, modo: 'login' | 'registro'): string {
  if (err instanceof NetworkError) {
    return 'No se pudo conectar con el servidor. Revisa tu conexión o inténtalo de nuevo en unos minutos.';
  }
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Email o contraseña incorrectos.';
    if (err.status === 409) return 'Ya existe una cuenta con ese email. Prueba a iniciar sesión.';
    if (err.status === 400 || err.status === 403 || err.status === 429) return err.message;
    if (err.status >= 500) return 'El servidor tuvo un problema. Inténtalo de nuevo más tarde.';
  }
  return modo === 'login' ? 'No se pudo iniciar sesión.' : 'No se pudo crear la cuenta.';
}

interface Props {
  modo: 'login' | 'registro';
  enviar: (v: Valores) => Promise<Sesion | ResultadoRegistro>;
  /** Solo en registro: la cuenta queda pendiente de autorización, así que no se inicia sesión. */
  alRegistrar?: (r: ResultadoRegistro) => void;
  pie: ReactNode;
}

export function AuthForm({ modo, enviar, alRegistrar, pie }: Props) {
  const esRegistro = modo === 'registro';
  const { iniciarSesion } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [valores, setValores] = useState<Valores>({ nombre: '', email: '', password: '' });
  const [errores, setErrores] = useState<Errores>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  // Se lee una vez al montar: tras un cierre por inactividad la pantalla de ingreso lo explica.
  const [porInactividad] = useState(() => !esRegistro && cerradaPorInactividad());
  const [enviando, setEnviando] = useState(false);

  const cambiar = (campo: Campo) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValores((v) => ({ ...v, [campo]: e.target.value }));
    setErrores((er) => ({ ...er, [campo]: undefined }));
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorGeneral(null);
    const errs = validar(valores, esRegistro);
    setErrores(errs);
    if (Object.keys(errs).length > 0) return;

    setEnviando(true);
    try {
      const resultado = await enviar({ ...valores, email: valores.email.trim(), nombre: valores.nombre.trim() });
      if (esRegistro) {
        alRegistrar?.(resultado as ResultadoRegistro);
        return;
      }
      iniciarSesion(resultado as Sesion);
      const destino = (location.state as { from?: string } | null)?.from ?? '/tablero';
      navigate(destino, { replace: true });
    } catch (err) {
      setErrorGeneral(mensajeDeError(err, modo));
      setEnviando(false);
    }
  }

  const campo = (id: Campo, etiqueta: string, tipo: string, autoComplete: string) => (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input
        id={id}
        name={id}
        type={tipo}
        autoComplete={autoComplete}
        value={valores[id]}
        onChange={cambiar(id)}
        aria-invalid={errores[id] ? true : undefined}
        aria-describedby={errores[id] ? `${id}-error` : undefined}
        disabled={enviando}
      />
      {errores[id] && (
        <p id={`${id}-error`} className="error-campo">
          {errores[id]}
        </p>
      )}
    </div>
  );

  return (
    <AuthMarco>
      <form className="auth-tarjeta" onSubmit={onSubmit} noValidate>
        <h1>{esRegistro ? 'Crea tu cuenta' : 'Inicia sesión'}</h1>
        <p className="subtitulo">
          {esRegistro
            ? 'Un administrador del despacho autorizará tu acceso.'
            : 'Entra con el email y la contraseña de tu cuenta.'}
        </p>

        {porInactividad && !errorGeneral && (
          <div role="status" className="aviso">
            Tu sesión se cerró tras {MINUTOS_LIMITE} minutos sin actividad. Vuelve a entrar para continuar.
          </div>
        )}
        {errorGeneral && (
          <div role="alert" className="error-general">
            {errorGeneral}
          </div>
        )}

        {esRegistro && campo('nombre', 'Nombre', 'text', 'name')}
        {campo('email', 'Email', 'email', 'email')}
        {campo('password', 'Contraseña', 'password', esRegistro ? 'new-password' : 'current-password')}
        {esRegistro && <p className="ayuda">Mínimo 8 caracteres.</p>}

        <button type="submit" disabled={enviando}>
          {enviando ? 'Enviando…' : esRegistro ? 'Crear cuenta' : 'Entrar'}
        </button>
        <p className="pie">{pie}</p>
      </form>
    </AuthMarco>
  );
}
