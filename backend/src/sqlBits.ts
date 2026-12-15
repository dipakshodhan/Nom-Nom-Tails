/**
 * Small SQL pieces shared by the admin reports, so every screen uses the same rules.
 */

/**
 * The customer's phone for the admin app: the account's phone, else the phone on their latest address.
 * Customers who sign up with Google (or skip the phone) only give one on their delivery address.
 * `u` is the alias of the users table in the query.
 */
export const customerPhoneSql = (u = 'u') =>
  `COALESCE(NULLIF(${u}.phone, ''), (SELECT a.phone FROM addresses a WHERE a.user_id = ${u}.id ORDER BY a.updated_at DESC LIMIT 1))`

/**
 * An order or meal plan counts as a sale once it is confirmed (or started), once some money for it came
 * in, or when nothing is left to pay (a free order). A new booking nobody has paid for yet is not a
 * sale: many are never paid. Cancelled ones never count. `t` is the orders or subscriptions alias.
 */
/**
 * A shop order is cooked and delivered only once it's paid: pet food is always paid in advance.
 * New orders still waiting for payment (PENDING and not paid in full) stay off Kitchen, Deliveries
 * and the stock used. Cancelled ones never show. `o` is the orders alias.
 */
export const readyToCookSql = (o: string) => `(${o}.status <> 'CANCELLED' AND (${o}.status <> 'PENDING' OR ${o}.payment_status = 'SETTLED'))`

export const countsAsSaleSql = (t: string) =>
  `(${t}.status <> 'CANCELLED' AND (${t}.status <> 'PENDING' OR ${t}.paid_amount > 0 OR ${t}.payment_status = 'SETTLED'))`
