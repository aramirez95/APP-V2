import { useState } from 'react';
import { Link } from 'react-router-dom';
import { register, type ResultadoRegistro } from '../api/auth';
import { AuthMarco } from '../components/AuthMarco';
import { AuthForm } from './AuthForm';

export function RegisterPage() {
  const [registrado, setRegistrado] = useState<ResultadoRegistro | null>(null);

  if (registrado) {
    return (
      <AuthMarco>
        <div className="auth-tarjeta">
          <h1>Cuenta creada</h1>
          <p className="subtitulo">Falta un paso antes de entrar.</p>
          <div role="status" className="aviso">
            {registrado.requiereConfirmacion && 'Te enviamos un email: abre el enlace para confirmar tu dirección. '}
            Tu cuenta quedó pendiente de autorización. Podrás iniciar sesión cuando un administrador la apruebe.
          </div>
          <p className="pie">
            <Link to="/ingresar">Volver a iniciar sesión</Link>
          </p>
        </div>
      </AuthMarco>
    );
  }

  return (
    <AuthForm
      modo="registro"
      enviar={(v) => register(v.nombre, v.email, v.password)}
      alRegistrar={setRegistrado}
      pie={
        <>
          ¿Ya tienes cuenta? <Link to="/ingresar">Inicia sesión</Link>
        </>
      }
    />
  );
}
