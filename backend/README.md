# Nom Nom Tails API (nomnomtails.in)

Your own backend for the nomnomtails.in app: products, meal plans, sign-in, cart, addresses,
orders, subscriptions, kindness campaigns, notifications, plus an admin page at `/admin`.

It answers the same requests, in the same shape, as the old API at api.nomnomtails.com, so the
app only needs its `VITE_API_URL` changed to point here.

- Node 22, Express 5, TypeScript, PostgreSQL 16
- Money is stored in paise (₹1 = 100). Dates are calendar days in India time.
- Database changes live in `migrations/*.sql` and run automatically when the API starts.

## Run it on your computer

```sh
cd backend
npm install
# needs a local PostgreSQL with a database called nomnom
DATABASE_URL=postgres://postgres:postgres@localhost:5432/nomnom npm run dev
```

Then open http://localhost:4000/admin. On a phone, the admin page can be installed as an app ("Install app" in the More menu, or Add to Home Screen on iPhone). Create your admin login first:

```sh
DATABASE_URL=... npx tsx scripts/create-admin.ts you@example.com "Your Name"
```

Tests (wipe and use a database called `nomnom_test`):

```sh
npm test
```

### Checks on every pull request

GitHub Actions (`.github/workflows/checks.yml`) runs on every pull request and push to `main`: the API type check, build and tests against a real PostgreSQL, the website type check and build, and the migration check below. Don't merge a pull request while a check is red.

### Database updates (migrations)

The server runs every `migrations/*.sql` file it hasn't run before, and remembers each one by its full file name. So:

- Name a new file with the next number after the highest one: `021_what_it_does.sql`.
- Never edit, rename or delete a file that is already on `main`: an edit would never reach the live database, and a renamed file would run a second time. Fix things with a new file.
- `npm run check:migrations` checks both rules (CI runs it too). The two `017_*` files predate the check and stay as they are.

## API

All responses are `{ "data": ... }`, errors are `{ "error": { "message", "fields"? } }`.
Signed-in requests send `Authorization: Bearer <token>`.

| Area | Endpoints |
| --- | --- |
| Sign in | `POST /api/auth/register`, `POST /api/auth/login` |
| Profile | `GET/PATCH /api/me` |
| Catalogue (public) | `GET /api/products`, `GET /api/products/:id`, `GET /api/meal-plans` |
| Delivery coverage (public) | `GET /api/serviceable-areas`, `GET /api/check-pincode?pincode=560092` |
| Cart | `GET/DELETE /api/me/cart`, `POST /api/me/cart/items`, `DELETE /api/me/cart/items/:id`, `PUT /api/me/cart/sync` |
| Addresses | `GET/POST /api/me/addresses`, `PATCH/DELETE /api/me/addresses/:id`, `GET/PUT /api/me/addresses/current-location` |
| Ordering | `GET/POST /api/customer/orders` (date only, no time slot), `GET/POST /api/customer/subscriptions` (`deliveryDay`). `GET /api/customer/timeslots` is kept read-only for older app builds only. |
| Kindness | `GET /api/customer/campaigns`, `POST /api/customer/campaigns/:id/contributions` |
| Notifications | `GET /api/notifications`, `GET /api/notifications/unread-count`, `PATCH /api/notifications/mark-read` |
| Admin | `/api/admin/stats`, `products`, `meal-plans`, `orders`, `subscriptions`, `campaigns`, `users`, `notifications`, `uploads`, `pincodes` |
| Running the business (admin) | `GET /api/admin/kitchen?date=`, `deliveries?date=`, `PUT subscription-deliveries/:id/:date`, `payments`, `POST payments/remind`, `subscription-calendar`, `users/:id`, `sales?days=`, `export/orders.csv`, `export/payments.csv`, `export/customers.csv` |
| Offers | Admin: `coupons`, `referrals`, `PUT referrals/settings`. Customer: `POST /api/customer/coupons/check`, `GET /api/me/rewards`, `GET /api/availability` (public). Orders accept `couponCode` and `useCredit`; register accepts `referralCode`. |
| Stock (owner) | `GET /api/admin/stock`, `stock/alerts`, `POST/PATCH/DELETE stock/items`, `POST/DELETE stock/moves`, `GET/PUT/DELETE stock/cooking/:date`, `GET/PUT stock/dish-usage` |
| Purchasing (owner) | `suppliers`, `purchases` (ORDERED → RECEIVED adds stock), `purchases/:id/cancel`, `supplier-payments`, `payables` |
| Accounts (owner) | `money` (expenses, other income, cash↔bank), `accounts/summary`, `accounts/book?account=CASH\|BANK`, `accounts/settings`, `export/daybook.csv`, `expenses.csv`, `purchases.csv`, `profit-and-loss.csv`, `stock.csv` |
| Community dog food (owner; staff only where noted) | Under `/api/admin/community/`: `production` + `.pdf` and `production/lock` (staff: cf_production), `packing` + `.pdf` and `POST deliveries/:spotId/:date` (staff: cf_packing all routes, cf_delivery only their own drops), `PUT deliveries/runner`, `routes`, `PUT routes-order`, `feeders`, `accounts`, `spots`, `PUT spots/:id/schedule`, `calendar`, `bills`, `payments`, `months/:month/close`, `recipes`, `items/:id`, `ingredients`, `settings`, `purchasing`, `purchases`, `stock-counts`, `payroll`, `staff`, `attendance`, `staff-payments`, `dashboard`, `POST import` (month tab, balances and payment log from the Google Sheet, safe to repeat). Community bills keep paise (no whole-rupee rounding). |
| Health | `GET /health` |

Orders are only accepted when the delivery address's pincode is active in `serviceable_pincodes`; otherwise `POST /api/customer/orders` returns 400 with `error.code = "OUT_OF_DELIVERY_ZONE"`. Admins manage the list in the admin page under **Delivery areas**. The first 26 Bengaluru pincodes are added by migration `004` (safe to re-run; it never overwrites admin edits).

## Deploy on the VPS (next to the old backend)

The new backend runs as its own Docker Compose project (`nomnomtails-in`) with its own database.
It does not touch `/root/nom-nom-tails`. It listens only on `127.0.0.1:4100`; nginx forwards
`api.nomnomtails.in` to it.

1. DNS: add an `A` record `api.nomnomtails.in → 187.127.163.144`.
2. On the VPS:
   ```sh
   git clone https://github.com/dipakshodhan/Nom-Nom-Tails.git /root/nomnomtails-in
   cd /root/nomnomtails-in/backend
   cp .env.example .env    # fill in POSTGRES_PASSWORD and JWT_SECRET (openssl rand -hex 32)
   docker compose up -d --build
   docker compose exec api node dist/scripts/create-admin.js you@example.com "Your Name"
   ```
3. nginx + HTTPS:
   ```sh
   cp deploy/nginx-api.nomnomtails.in.conf /etc/nginx/sites-available/api.nomnomtails.in
   ln -s /etc/nginx/sites-available/api.nomnomtails.in /etc/nginx/sites-enabled/
   nginx -t && systemctl reload nginx
   certbot --nginx -d api.nomnomtails.in
   ```
4. Daily backups (database + uploaded photos, kept 14 days in `/root/backups/nomnomtails-in`): `sh deploy/install-backup-cron.sh`. It runs at 21:30 UTC (3 AM India), logs to `/var/log/nomnomtails-backup.log`, and checks each dump is readable. Restore a database dump with `docker compose exec -T db pg_restore -U nomnom -d nomnom --clean --if-exists < /root/backups/nomnomtails-in/nomnom-<date>.dump`.

### Copy the data from the old backend

The import only reads the old database. Run it once, before customers start using the new API:

```sh
cd /root/nomnomtails-in/backend
# let the new API container reach the old database for a moment
docker network connect nom-nom-tails_internal nomnomtails-in-api-1
docker compose exec -e DRY_RUN=1 -e LEGACY_DATABASE_URL='postgresql://dogdash:<password>@postgres:5432/dogdash' \
  api node dist/scripts/import-legacy.js      # shows the counts, saves nothing
docker compose exec -e LEGACY_DATABASE_URL='postgresql://dogdash:<password>@postgres:5432/dogdash' \
  api node dist/scripts/import-legacy.js      # the real copy
docker network disconnect nom-nom-tails_internal nomnomtails-in-api-1
```

Then copy the images
from the old MinIO bucket into the new uploads volume so links like `/storage/dog-dash/...` work:

```sh
docker run --rm -v nom-nom-tails_minio_data:/old:ro -v nomnomtails-in_uploads:/new alpine \
  sh -c 'cp -r /old/dog-dash /new/ && chown -R 1000:1000 /new'
```

Customers keep their passwords: the old system used bcrypt, which this API reads.

### Update to a new version

```sh
cd /root/nomnomtails-in && git pull && cd backend && docker compose up -d --build api
```

## Point the app at it

Build the frontend with `VITE_API_URL=https://api.nomnomtails.in` and redeploy nomnomtails.in.
