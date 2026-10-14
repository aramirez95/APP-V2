import { Link } from 'react-router-dom';
import { login } from '../api/auth';
import { AuthForm } from './AuthForm';

export function LoginPage() {
  return (
    <AuthForm
      modo="login"
      enviar={(v) => login(v.email, v.password)}
      pie={
        <>
          ¿No tienes cuenta? <Link to="/registro">Regístrate</Link>
        </>
      }
    />
  );
}
