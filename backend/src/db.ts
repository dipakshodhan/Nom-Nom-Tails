import pg from 'pg'
import { config } from './config.js'

// Return DATE columns as plain 'YYYY-MM-DD' strings, not JS Dates shifted by time zone.
pg.types.setTypeParser(1082, (v) => v)
// DATE[] as an array of the same strings ('{2026-12-07,2026-12-14}'; dates never contain commas or quotes).
pg.types.setTypeParser(1182 as never, (v: string) => (v === '{}' ? [] : v.slice(1, -1).split(',')))
// BIGINT counts and sums come back as numbers (amounts are paise, well within range).
pg.types.setTypeParser(20, (v) => Number(v))

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 })

export type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient

export async function query<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = [], db: Queryable = pool) {
  const res = await db.query<T>(text, params)
  return res.rows
}

export async function one<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = [], db: Queryable = pool) {
  const rows = await query<T>(text, params, db)
  return rows[0] as T | undefined
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}
