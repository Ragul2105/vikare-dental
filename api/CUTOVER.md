# Cutover checklist: FastAPI to the Worker

Nothing here has been run against Cloudflare or Neon yet: the code was tested locally (66 tests, plus a
`wrangler dev` smoke run in workerd). Work through this in order.

1. [ ] Create Neon project and R2 buckets; set secrets (`api/README.md`, Deploying).
2. [ ] Run migrations, then seed with real PINs.
3. [ ] `npm run deploy`, then `curl https://<worker>/api/v1/health` returns `{"status":"ok"}`.
4. [ ] Measure CPU on the real deploy (`npx wrangler tail`, or Workers dashboard > Metrics). Login must stay
       under 10 ms of CPU. If it doesn't, move to Workers Paid or lower the PBKDF2 iterations.
5. [ ] Build the app against it:
       `flutter run --dart-define=BASE_URL=https://<worker>/api/v1` and walk through: login, patient,
       appointment (try a clash), visit with treatments and medications, photo upload and delete,
       prescription PDF view, admin panel, logout.
6. [ ] Check the cold-start experience: leave it idle 10 minutes (Neon suspends after 5), then open the
       app. The first request is slower, and it should still succeed.
7. [ ] If there is real data in the old database: `pg_dump` the old data, load it into Neon, and reset
       every PIN (old bcrypt hashes are not accepted). `patient_uid_seq` must be set past the highest
       existing id: `select setval('patient_uid_seq', (select max(substr(patient_uid, 5)::int) from patients))`.
       Old photo and PDF files must be copied into R2 under the same `s3_key` paths.
8. [ ] Run the `db-backup` workflow manually once and test a restore into a scratch database.
9. [ ] Configure WATI secrets (or decide on another WhatsApp provider) and confirm one reminder arrives.
10. [ ] Ship the app with the new `BASE_URL`; keep the FastAPI backend available until a week of use is clean.
11. [ ] Review the Cloudflare and Neon terms for commercial use of the free plans.

Rollback: point the app back at the old `BASE_URL`. Data written to Neon in the meantime would need to be
copied back by hand, so avoid running both side by side with real data.
