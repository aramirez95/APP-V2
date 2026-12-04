export const MIME_WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MIME_EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Nombre de archivo sin caracteres problemáticos (igual que hacía la API). */
export const nombreSeguro = (s: string) => s.replace(/[^\w-]+/g, '_');

/** Entrega un archivo generado en el navegador a la persona (descarga con el nombre indicado). */
export function guardarArchivo(bytes: Uint8Array, nombre: string, tipo: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
