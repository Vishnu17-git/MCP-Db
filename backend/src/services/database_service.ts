import { Pool } from "pg";
import { env } from "../config/env.js";

const pool = new Pool({
  connectionString: env.databaseUrl,
});
const secondPool = new Pool({
  connectionString: env.secondDatabaseUrl,
});

export async function runReadOnlyQuery(sql: string) {
  return runQuery(pool, sql);
}

export async function runSecondDatabaseReadOnlyQuery(sql: string) {
  return runQuery(secondPool, sql);
}

async function runQuery(
  pool: Pool,
  sql: string,
  values: unknown[] = [],
) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5s'");

    const result = await client.query(sql, values);

    await client.query("COMMIT");
    return result.rows;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
