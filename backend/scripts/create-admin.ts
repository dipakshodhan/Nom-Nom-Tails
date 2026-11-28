// Creates an admin account, or makes an existing account an admin and resets its password.
// Usage: npm run create-admin -- owner@example.com "Owner Name"   (asks for the password)
//    or: ADMIN_PASSWORD=... npm run create-admin -- owner@example.com "Owner Name"
import { createInterface } from 'node:readline/promises'
import { hashPassword } from '../src/auth.js'
import { one, pool } from '../src/db.js'
import { migrate } from '../src/migrate.js'

const [email, name = 'Admin'] = process.argv.slice(2)
if (!email) {
  console.error('Usage: npm run create-admin -- <email> [name]')
  process.exit(1)
}
let password = process.env.ADMIN_PASSWORD
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  password = await rl.question('Password (8+ characters): ')
  rl.close()
}
if (!password || password.length < 8) {
  console.error('Password must be at least 8 characters')
  process.exit(1)
}
await migrate(() => {})
const row = await one(
  `INSERT INTO users (name, email, password_hash, role) VALUES ($1, lower($2), $3, 'ADMIN')
   ON CONFLICT ((lower(email))) DO UPDATE SET role = 'ADMIN', password_hash = EXCLUDED.password_hash, updated_at = now()
   RETURNING id, email`,
  [name, email, await hashPassword(password)],
)
console.log(`Admin ready: ${row.email}`)
await pool.end()
