import "server-only";

import { Pool, type QueryResultRow } from "pg";
import { quoteIdentifier, type DbParam } from "@/lib/sql";

export { quoteIdentifier };
export type { DbParam };
export type DbRow = QueryResultRow & Record<string, unknown>;

const databaseUrl = process.env.DATABASE_URL;
let pool: Pool | null = null;

export function hasDatabaseConnection() {
  return Boolean(databaseUrl);
}

function getPool() {
  if (!databaseUrl) {
    throw new Error("Database connection string is not configured.");
  }
  pool ??= new Pool({
    connectionString: databaseUrl,
    max: 5,
  });
  return pool;
}

function postgresSql(sql: string) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

export async function queryRows<TRow extends DbRow>(
  sql: string,
  params: DbParam[] = [],
): Promise<TRow[]> {
  const result = await getPool().query<TRow>(postgresSql(sql), params);
  return result.rows;
}

export async function executeQuery(sql: string, params: DbParam[] = []): Promise<void> {
  await getPool().query(postgresSql(sql), params);
}

export interface Tx { queryRows: typeof queryRows; executeQuery: typeof executeQuery }

/** All of it or none of it. Inside, use only the queries passed in, never the ones above. */
export async function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await run({
      queryRows: async <TRow extends DbRow>(sql: string, params: DbParam[] = []) => (await client.query<TRow>(postgresSql(sql), params)).rows,
      executeQuery: async (sql, params = []) => void (await client.query(postgresSql(sql), params)),
    });
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (error) {
    // A connection that can't roll back is closed, not reused.
    await client.query("ROLLBACK").then(() => client.release(), (e: Error) => client.release(e));
    throw error;
  }
}
