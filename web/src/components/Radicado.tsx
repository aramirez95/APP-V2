/**
 * Radicado de un proceso. El número completo (23 dígitos en la Rama Judicial) es largo; lo que se lee
 * en el día a día es el año y el consecutivo, así que se destacan y el código del despacho va atenuado.
 * El texto completo queda intacto para lectores de pantalla, búsquedas y copiar/pegar.
 */
const PARTES = /^(\d{8,})(\d{4})\s*-?\s*(\d{5})(\d{2})?$/;

export function Radicado({ valor }: { valor: string }) {
  const m = PARTES.exec(valor.trim());
  if (!m) return <span className="radicado">{valor}</span>;
  const [, despacho, anio, consecutivo, recurso] = m;
  return (
    <span className="radicado" title={valor}>
      <span className="solo-lector">{valor}</span>
      <span className="radicado-visual" aria-hidden="true">
        <span className="rad-despacho">{despacho}</span>
        <span className="rad-anio">{anio}</span>
        <span className="rad-consecutivo">{consecutivo}</span>
        {recurso && <span className="rad-despacho">{recurso}</span>}
      </span>
    </span>
  );
}
