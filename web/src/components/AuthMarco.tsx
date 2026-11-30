import type { ReactNode } from 'react';
import { Sello } from './Sello';

/** Página de acceso: el formulario a la derecha y la identidad de LBS a la izquierda. */
export function AuthMarco({ children }: { children: ReactNode }) {
  return (
    <main className="auth-pagina">
      <aside className="auth-marco">
        <Sello tamano={88} />
        <p className="auth-marca">LBS</p>
        <p className="auth-lema">
          Los procesos civiles, penales y de tutela del despacho en un solo lugar. Busca por radicado o por parte, y
          genera el informe secretarial o el oficio en Word.
        </p>
      </aside>
      {children}
    </main>
  );
}
