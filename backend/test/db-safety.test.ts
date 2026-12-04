// Database safety rules (migration 021): amounts that can't be negative are refused by PostgreSQL,
// and old rows that break a rule never stop the update (or the API) from starting.
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, describe, test } from 'node:test'

const { pool } = await import('../src/db.js')
const { migrate } = await import('../src/migrate.js')

const RULES = [
  'orders_total_amount_nonneg',
  'order_items_price_nonneg',
  'subscriptions_price_nonneg',
  'campaign_contributions_amount_nonneg',
  'purchases_amounts_nonneg',
  'purchase_lines_amounts_nonneg',
  'stock_moves_unit_cost_nonneg',
]

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(() => {})
})

after(() => pool.end())

describe('database safety rules', () => {
  test('every money rule is in place and checked', async () => {
    const { rows } = await pool.query('SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1)', [RULES])
    assert.equal(rows.length, RULES.length)
    for (const r of rows) assert.equal(r.convalidated, true, r.conname)
  })

  test('a negative amount is refused', async () => {
    const { rows } = await pool.query(`INSERT INTO campaigns (name, cost_amount) VALUES ('Test', 5000) RETURNING id`)
    await assert.rejects(pool.query('INSERT INTO campaign_contributions (campaign_id, amount) VALUES ($1, -100)', [rows[0].id]), /campaign_contributions_amount_nonneg/)
    await pool.query('INSERT INTO campaign_contributions (campaign_id, amount) VALUES ($1, 100)', [rows[0].id])
  })

  test('an old row that breaks a rule does not stop the update', async () => {
    const c = await pool.connect()
    try {
      await c.query('BEGIN')
      // Back to how the database was before migration 021, with a bad row saved back then.
      for (const name of RULES) await c.query(`DO $$ BEGIN EXECUTE (SELECT format('ALTER TABLE %s DROP CONSTRAINT %I', conrelid::regclass, conname) FROM pg_constraint WHERE conname = '${name}'); END $$`)
      const { rows } = await c.query(`SELECT id FROM campaigns LIMIT 1`)
      await c.query('INSERT INTO campaign_contributions (campaign_id, amount) VALUES ($1, -5)', [rows[0].id])
      await c.query(await readFile(new URL('../migrations/021_money_checks_and_indexes.sql', import.meta.url), 'utf8'))
      const state = await c.query('SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1) ORDER BY conname', [RULES])
      assert.equal(state.rows.length, RULES.length)
      assert.equal(state.rows.find((r) => r.conname === 'campaign_contributions_amount_nonneg').convalidated, false)
      assert.equal(state.rows.find((r) => r.conname === 'orders_total_amount_nonneg').convalidated, true)
      // Still refuses new bad rows.
      await assert.rejects(c.query('INSERT INTO campaign_contributions (campaign_id, amount) VALUES ($1, -1)', [rows[0].id]), /amount_nonneg/)
    } finally {
      await c.query('ROLLBACK').catch(() => {})
      c.release()
    }
  })
})
