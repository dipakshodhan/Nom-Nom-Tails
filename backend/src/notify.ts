import { query, type Queryable } from './db.js'

export async function notify(userId: string, type: string, title: string, body: string, db?: Queryable) {
  await query('INSERT INTO notifications (user_id, type, title, body) VALUES ($1, $2, $3, $4)', [userId, type, title, body], db)
}
