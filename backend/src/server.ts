import { createApp } from './app.js'
import { config } from './config.js'
import { pool } from './db.js'
import { migrate } from './migrate.js'
import { startOrderEmails } from './notifyEmail.js'

await migrate()
const server = createApp().listen(config.port, () => {
  console.log(`Nom Nom Tails API listening on port ${config.port}`)
})
startOrderEmails()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => pool.end().then(() => process.exit(0)))
  })
}
