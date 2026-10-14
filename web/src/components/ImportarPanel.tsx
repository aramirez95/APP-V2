import { useState, type FormEvent } from 'react';
import { ApiError, NetworkError } from '../api/client';
import { importarExcel } from '../api/procesos';
import type { ModoImportacion, ResultadoImportacion } from '../api/types';
import { useAuth } from '../auth/AuthContext';

const MODOS: { valor: ModoImportacion; titulo: string; ayuda: string; destructivo: boolean }[] = [
  {
    valor: 'upsert',
    titulo: 'Agregar y actualizar',
    ayuda: 'Crea los radicados nuevos y actualiza los existentes. No elimina nada.',
    destructivo: false,
  },
  {
    valor: 'sync',
    titulo: 'Sincronizar',
    ayuda: 'Como agregar y actualizar, y además elimina tus procesos de las hojas del archivo que ya no aparecen en él.',
    destructivo: true,
  },
  {
    valor: 'eliminar',
    titulo: 'Eliminar los del archivo',
    ayuda: 'Elimina de forma definitiva todos los radicados que aparecen en el archivo.',
    destructivo: true,
  },
];

function mensajeError(err: unknown): string {
  if (err instanceof NetworkError) return 'No se pudo conectar con el servidor.';
  if (err instanceof ApiError) {
    if (err.status === 403) return `${err.message}. No se aplicó ningún cambio.`;
    if (err.status === 413) return 'El archivo es demasiado grande (máximo 20 MB).';
    return err.message;
  }
  return 'No se pudo importar el archivo.';
}

export function ImportarPanel({ onImportado }: { onImportado: () => void }) {
  const { token, cerrarSesion } = useAuth();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [modo, setModo] = useState<ModoImportacion>('upsert');
  const [confirmado, setConfirmado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);

  const actual = MODOS.find((m) => m.valor === modo)!;
  const puedeEnviar = archivo !== null && (!actual.destructivo || confirmado) && !enviando;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!archivo || !token) return;
    setEnviando(true);
    setError(null);
    setResultado(null);
    try {
      const r = await importarExcel(token, archivo, modo);
      setResultado(r);
      onImportado();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        cerrarSesion();
        return;
      }
      setError(mensajeError(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="panel" aria-label="Carga masiva desde Excel">
      <h2>Carga masiva desde Excel</h2>
      <p className="muted">
        Sube el archivo .xlsx con las hojas <strong>CIVIL</strong>, <strong>GARANTIAS Y CONOCIMIENTO</strong> y{' '}
        <strong>TUTELAS</strong>. Se reconocen por su nombre.
      </p>

      <form onSubmit={onSubmit}>
        <div className="campo">
          <label htmlFor="archivo">Archivo Excel (.xlsx)</label>
          <input
            id="archivo"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setArchivo(e.target.files?.[0] ?? null);
              setResultado(null);
              setError(null);
            }}
          />
        </div>

        <fieldset className="modos">
          <legend>¿Qué hacer con los datos?</legend>
          {MODOS.map((m) => (
            <label key={m.valor} className="modo">
              <input
                type="radio"
                name="modo"
                value={m.valor}
                checked={modo === m.valor}
                onChange={() => {
                  setModo(m.valor);
                  setConfirmado(false);
                }}
              />
              <span>
                <strong>{m.titulo}</strong>
                <small>{m.ayuda}</small>
              </span>
            </label>
          ))}
        </fieldset>

        {actual.destructivo && (
          <label className="confirmar">
            <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
            Entiendo que esta operación elimina procesos y no se puede deshacer.
          </label>
        )}

        <button type="submit" disabled={!puedeEnviar}>
          {enviando ? 'Importando…' : 'Importar archivo'}
        </button>
      </form>

      {error && (
        <div role="alert" className="error-general">
          {error}
        </div>
      )}

      {resultado && (
        <div className="resultado" role="status">
          <h3>Importación completada</h3>
          <ul className="resumen">
            <li>
              <strong>{resultado.creados}</strong> creados
            </li>
            <li>
              <strong>{resultado.actualizados}</strong> actualizados
            </li>
            <li>
              <strong>{resultado.eliminados}</strong> eliminados
            </li>
          </ul>
          {resultado.errores.length > 0 && (
            <>
              <p className="muted">
                {resultado.errores.length} fila{resultado.errores.length === 1 ? '' : 's'} no se pudieron procesar:
              </p>
              <div className="tabla-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Hoja</th>
                      <th>Fila</th>
                      <th>Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.errores.map((er, i) => (
                      <tr key={i}>
                        <td>{er.hoja}</td>
                        <td>{er.fila}</td>
                        <td>{er.mensaje}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
