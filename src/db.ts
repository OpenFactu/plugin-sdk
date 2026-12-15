/**
 * Ayudantes para consultar la base desde un plugin, con el `sql` de `db.ops` y un cliente de
 * empresa (`req.tenantClient`, `await db.forTenant(id)` o el `tx` de una transacción).
 *
 * Solo envuelven `cliente.execute(consulta)`: no abren conexiones ni transacciones, no cambian
 * de esquema y no saben de HTTP. Sirven igual en una ruta, un enganche o una tarea. Sin
 * dependencias, así que se pueden usar desde código de servidor y de navegador.
 */
import type { PluginDrizzleClient } from './index';

/** Lo que devuelve `cliente.execute(...)`: nos basta con sus filas. */
interface ExecuteResult<T> {
  rows: T[];
}

function rowsOf<T>(result: unknown): T[] {
  const rows = (result as ExecuteResult<T> | null | undefined)?.rows;
  if (!Array.isArray(rows)) {
    throw new TypeError('rows(): el cliente no devolvió filas; ¿es un cliente de empresa de Keirost?');
  }
  return rows;
}

/**
 * Ejecuta una consulta y devuelve sus filas.
 *
 * ```ts
 * const visitas = await rows<Visita>(req.tenantClient, sql`SELECT * FROM ${tabla}`);
 * ```
 */
export async function rows<T = Record<string, unknown>>(
  client: PluginDrizzleClient,
  query: unknown,
): Promise<T[]> {
  return rowsOf<T>(await client.execute(query));
}

/**
 * Ejecuta una consulta y devuelve la primera fila, o `null` si no hay ninguna. Para un
 * `INSERT … RETURNING *` o una búsqueda por id.
 */
export async function firstRow<T = Record<string, unknown>>(
  client: PluginDrizzleClient,
  query: unknown,
): Promise<T | null> {
  return rowsOf<T>(await client.execute(query))[0] ?? null;
}
