# Dental Clinic Workspace

This workspace is split into:

- `api/`: Hono + Cloudflare Workers + Drizzle backend, running on free tiers (Workers, Neon, R2). See [api/README.md](api/README.md).
- `frontend/`: Flutter Android tablet app for doctors and staff

The detailed reference guides remain at the repo root:

- `backend-development-guide.md` (describes the original FastAPI backend, which has been removed)
- `frontend-development-guide.md`

## Quick Start

### API

```bash
cd api
npm install
cp .dev.vars.example .dev.vars   # then edit DATABASE_URL etc.
npm run db:migrate
npm run dev                      # http://127.0.0.1:8787/api/v1
```

Full setup, tests, deployment and backups are in [api/README.md](api/README.md).

Default seeded users (local development only):

- `Dr. Admin` / `1234`
- `Front Desk` / `5678`

### Frontend

```bash
cd frontend
flutter pub get
flutter run --dart-define=BASE_URL=http://10.0.2.2:8787/api/v1
```

Use `10.0.2.2` for the Android emulator. If you run the app on a physical device, replace it with your machine's LAN IP.

## Verification

- API: `cd api && npm run typecheck && npm test`
- Frontend: `cd frontend && flutter analyze && flutter test`
