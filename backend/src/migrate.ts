import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from './db.js'

// Works from src/ (tsx) and dist/src/ (compiled): look for migrations/ next to the package root.
const here = path.dirname(fileURLToPath(import.meta.url))
const candidates = [path.resolve(here, '../migrations'), path.resolve(here, '../../migrations')]

async function migrationsDir() {
  for (const dir of candidates) {
    try {
      await readdir(dir)
      return dir
    } catch {
      /* try next */
    }
  }
  throw new Error('migrations folder not found')
}

/** Applies every migrations/*.sql file that has not run yet, in name order, each in its own transaction. */
export async function migrate(log = console.log) {
  const dir = await migrationsDir()
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())')
  // Only one instance migrates at a time.
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock(727274)')
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name))
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
    for (const file of files) {
      if (done.has(file)) continue
      const sql = await readFile(path.join(dir, file), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
        await client.query('COMMIT')
        log(`migration applied: ${file}`)
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => {})
    client.release()
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate()
    .then(() => pool.end())
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
