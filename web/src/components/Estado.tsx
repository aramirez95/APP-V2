/**
 * Estado del proceso. En un juzgado el expediente está "al despacho" (con el juez) o "en secretaría";
 * esos dos se distinguen por color para leer de un vistazo dónde está cada proceso.
 */
export function Estado({ valor }: { valor: string | null }) {
  if (!valor || valor.trim() === '') return <span className="estado estado-vacio">Sin estado</span>;
  const v = valor.toLocaleLowerCase('es');
  const clase = v.includes('despacho') ? 'estado-despacho' : v.includes('secretar') ? 'estado-secretaria' : '';
  return <span className={`estado ${clase}`}>{valor}</span>;
}
