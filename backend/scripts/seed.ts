// Adds starter delivery slots (Mon–Sat, 7–9 AM and 5–7 PM) if there are none yet.
// Only for a fresh database; the import of old data brings its own slots.
import { one, pool, query } from '../src/db.js'
import { migrate } from '../src/migrate.js'

await migrate(() => {})
const existing = await one('SELECT COUNT(*)::int AS n FROM time_slots')
if (existing.n === 0) {
  for (const day of ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']) {
    await query('INSERT INTO time_slots (day, start_time, end_time) VALUES ($1, $2, $3), ($1, $4, $5)', [day, '07:00', '09:00', '17:00', '19:00'])
  }
  console.log('Added 12 delivery slots')
} else {
  console.log('Delivery slots already exist, nothing added')
}
await pool.end()
