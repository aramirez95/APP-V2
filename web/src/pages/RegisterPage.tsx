import { Link } from 'react-router-dom';
import { register } from '../api/auth';
import { AuthForm } from './AuthForm';

export function RegisterPage() {
  return (
    <AuthForm
      modo="registro"
      enviar={(v) => register(v.nombre, v.email, v.password)}
      pie={
        <>
          ¿Ya tienes cuenta? <Link to="/ingresar">Inicia sesión</Link>
        </>
      }
    />
  );
}
