import { useState } from 'react';
import { Link } from 'react-router-dom';
import { register } from '../api/auth';
import { AuthForm } from './AuthForm';

export function RegisterPage() {
  const [registrado, setRegistrado] = useState(false);

  if (registrado) {
    return (
      <main className="auth-pagina">
        <div className="auth-tarjeta">
          <h1>LBS</h1>
          <p className="subtitulo">Cuenta creada</p>
          <div role="status" className="aviso">
            Tu cuenta quedó pendiente de autorización. Podrás iniciar sesión cuando un administrador la apruebe.
          </div>
          <p className="pie">
            <Link to="/ingresar">Volver a iniciar sesión</Link>
          </p>
        </div>
      </main>
    );
  }

  return (
    <AuthForm
      modo="registro"
      enviar={(v) => register(v.nombre, v.email, v.password)}
      alRegistrar={() => setRegistrado(true)}
      pie={
        <>
          ¿Ya tienes cuenta? <Link to="/ingresar">Inicia sesión</Link>
        </>
      }
    />
  );
}
