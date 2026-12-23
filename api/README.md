# Dental API (Hono on Cloudflare Workers)

TypeScript port of the original FastAPI backend, which has since been removed from the repo. It
keeps the same `/api/v1` contract, so the Flutter app only needs a different `BASE_URL`.

| Piece | Choice |
|---|---|
| Runtime | Cloudflare Workers (Free plan is enough for one clinic) |
| Framework | Hono, validation with Zod |
| Database | Postgres (Neon recommended), Drizzle ORM, SQL migrations in `drizzle/` |
| Files | Cloudflare R2 (private bucket, served through the Worker with signed URLs) |
| Reminders | Cron Trigger every 30 minutes, WhatsApp via WATI |
| Tests | Vitest against a real Postgres |

## Local development

```bash
cd api
npm install
cp .dev.vars.example .dev.vars        # then edit DATABASE_URL etc.
npm run db:migrate                    # needs DATABASE_URL in your shell
PIN_PEPPER=... npm run db:seed        # dev users: Dr. Admin / 1234, Front Desk / 5678
npm run dev                           # http://127.0.0.1:8787/api/v1
```

`wrangler dev` simulates the R2 bucket locally, so photo and PDF flows work without Cloudflare
credentials. Point Flutter at it with `--dart-define=BASE_URL=http://10.0.2.2:8787/api/v1`
(Android emulator).

### Tests

```bash
export TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/dental_test
npm test            # rebuilds the schema from drizzle/ and runs 66 tests
npm run typecheck
```

### Checking a running server (local or deployed)

`scripts/e2e.mjs` drives every route over HTTP, as the Flutter app does. It creates its own data (names
start with `E2E`) and uses the seeded accounts:

```bash
BASE=https://dental-api.<subdomain>.workers.dev ADMIN_PIN=... STAFF_PIN=... node scripts/e2e.mjs
```

`scripts/e2e-whatsapp.mjs` checks booking confirmations and the reminder cron against a mock WATI server
(`WATI_API_URL` pointing at it, see the header of the script). Run both only against a database you can
afford to leave test rows in.

### Changing the schema

Edit `src/db/schema.ts`, then `npm run db:generate` and commit the new SQL file. CI fails if the
schema and migrations disagree.

## Deploying

One-time setup:

1. **Neon**: create a project (Postgres 18) and copy the **pooled** connection string.
2. **R2**: create buckets `dental-files` (app files) and `dental-backups` (nightly dumps). Keep both private.
3. `npx wrangler login`, then set the secrets:
   ```bash
   npx wrangler secret put DATABASE_URL     # Neon pooled connection string
   npx wrangler secret put JWT_SECRET_KEY   # openssl rand -hex 32
   npx wrangler secret put PIN_PEPPER       # openssl rand -hex 32. Back this up: losing it locks everyone out
   npx wrangler secret put WATI_API_URL     # optional, reminders are skipped without it
   npx wrangler secret put WATI_API_TOKEN
   ```
4. Migrate and seed production (use real PINs, the seed script refuses the defaults):
   ```bash
   DATABASE_URL=... npm run db:migrate
   DATABASE_URL=... PIN_PEPPER=... ENVIRONMENT=production ADMIN_PIN=... STAFF_PIN=... npm run db:seed
   ```
5. `npm run deploy`. The URL is `https://dental-api.<your-subdomain>.workers.dev`.

GitHub Actions (`.github/workflows`):

| Workflow | Needs these repository secrets |
|---|---|
| `api-ci.yml` runs on every PR | none |
| `api-deploy.yml` manual: migrate, then deploy | `DATABASE_URL`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| `db-backup.yml` nightly encrypted `pg_dump` to R2 | `DATABASE_URL`, `BACKUP_PASSPHRASE`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BACKUP_BUCKET`, `CLOUDFLARE_ACCOUNT_ID` |

To restore a backup:

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in dental-2026-10-28.dump.enc -out dental.dump
pg_restore --clean --if-exists --no-owner --no-privileges -f - dental.dump \
  | sed '/ SET (pg_attver=[0-9]*);$/d' \
  | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction
```

Use the Postgres 18 client tools. The `sed` and `--no-privileges` drop Neon-only column settings and
role grants, which a plain Postgres server rejects.

Set an R2 lifecycle rule on `dental-backups` to expire objects after 30 days.

## Configuration

| Name | Kind | Purpose |
|---|---|---|
| `DATABASE_URL`, `JWT_SECRET_KEY`, `PIN_PEPPER` | secret, required | |
| `WATI_API_URL`, `WATI_API_TOKEN` | secret, optional | WhatsApp reminders |
| `ASSET_SIGNING_SECRET` | secret, optional | defaults to `JWT_SECRET_KEY` |
| `INVENTORY_ADDON_ENABLED` | var | `true` enables `/inventory` |
| `CORS_ORIGINS` | var | comma-separated, empty disables CORS |
| `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS` | var | defaults 60 and 7 |
| `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES` | var | defaults 5 and 15 |
| `ASSET_URL_TTL_SECONDS` | var | signed URL bucket, default 3600 |

## Differences from the FastAPI backend

The API contract is unchanged unless listed here.

- **PINs** are hashed with PBKDF2-SHA256 (100k iterations) over `HMAC(PIN_PEPPER, pin)`. bcrypt is
  about 60 ms per check, far over the Free plan's 10 ms CPU limit. Existing bcrypt hashes cannot be
  carried over, so re-seed or reset PINs. A 4-digit PIN can't be made safe by hash cost alone: the
  pepper (kept outside the database) and the new lockout are what protect it.
- **Lockout**: 5 wrong PINs lock that account for 15 minutes (HTTP 429, `ACCOUNT_LOCKED`). An admin
  PIN reset clears it. This replaces slowapi's per-IP rate limits.
- **Missing token** returns 401 (FastAPI's `HTTPBearer` returned 403), which the app handles as session expiry.
- **Files** live in R2 and are served by the Worker at `/api/v1/assets/<key>?exp=&sig=` (HMAC-signed,
  stable for about an hour so Flutter's image cache works). No R2 API keys are needed.
- **Photos** are stored as uploaded. The app already compresses them, and the Worker does no image
  processing. Accepted: JPEG, PNG, WebP up to 10 MB, 10 per request.
- **Prescription PDFs** are drawn with pdf-lib and the built-in Helvetica font, about 1 ms of CPU.
  An embedded font measured about 16 ms, over the Free limit. The catch: only Latin text prints, other
  scripts (for example Tamil names) show as `?`. If regional scripts matter, either move to the $5
  Workers Paid plan and embed a font, or generate the PDF in the Flutter app.
- **Patient IDs** come from a Postgres sequence (the Python version counted rows, which could
  duplicate under concurrency). **Reminders** are de-duplicated by a unique index.
- No Swagger UI. The routes are small enough to read in `src/routes`.

## Cloudflare Free plan limits that matter

- 10 ms CPU per request (waiting on the database or R2 does not count). Measured locally: login about
  6 ms of hashing, PDF about 1 ms, everything else far below. Confirm on a real deploy with
  `npx wrangler tail` or the dashboard's CPU time before relying on the margin.
- 100,000 requests per day, 5 cron triggers per account.
- If CPU limits bite, Workers Paid is $5/month and removes the problem.
