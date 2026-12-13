# Environment Setup (Local vs Production)

## Prerequisites
- **Node.js:** `>= 22.12.0` (matches CI and `server/package.json` `engines`)
- **PostgreSQL:** Local PostgreSQL or SSH tunnel on port `5433`

## Backend env files (`server/`)
- `.env.local` -> local dev setup
- `.env.production` -> production setup
- `server/index.js` loads env in this order:
  - `.env.production` when `APP_ENV=production`
  - `.env.local` otherwise
  - then fallback `.env` (missing keys only)

## Frontend env files (`client/` & `client-partner/`)
- `client/.env.development` -> local Vite dev (`http://localhost:5173`)
- `client/.env.production` -> production build/preview
- `client/.env` -> optional overrides (for example `VITE_API_URL`)
- `client-partner/` -> Partner Portal Vite app (`npm run dev` / `npm run build`), served in production by `server/` when hostname starts with `partner.`

## Additional Services
- `whatsapp-worker/` -> Standalone WhatsApp worker (`PORT=4010` in production via PM2)
- `technician-app/` -> Expo React Native app (`npx expo start`); see [`technician-app/README.md`](../technician-app/README.md)

## Call Recordings bulk import

Apply `20261213_call_recording_imports.sql` before releasing the frontend. Run `npm run recordings:imports` from the server package as a supervised process on the storage host with private PostgreSQL and Call Recordings S3 access.

Set `CALL_RECORDINGS_IMPORT_SCRATCH` to a private directory on the storage volume. Keep at least 14 GiB free for the source archive, one audio entry, and the worker's free-space reserve. The initial limits are 10 GiB per ZIP, 10,000 archive entries, 32 GiB expanded per ZIP, and 2 GiB per audio file.

PostgreSQL records acknowledged upload parts and completed entries. If the browser loses access to a ZIP after refresh, reselect the same file to resume. The worker resumes unfinished jobs after a restart and releases staging space after a successful import.

## Local run
1. Double-click `run-local.bat` (project root)
2. Open `http://localhost:5173` (Office UI) — Backend runs on `http://localhost:5000`

The local backend starts with Node.js watch mode (`node --watch index.js`) and automatically restarts when server source files change. If port `5000` was already occupied by a backend started without watch mode, stop that backend once and run `run-local.bat` again; the launcher keeps an existing port-`5000` process rather than replacing it.

## Notes
- Before production deploy, ensure `.env.production` has real secrets (never commit `.env*` or `secrets/`).
- For local tests, keep secrets in `.env.local` or pass `ATTENDANCE_TEST_DATABASE_URL` when running `npm test` in `server/`.
- Local DB tunnel uses PuTTY `plink` by default. To use an SSH key:
  - `USE_SSH_KEY=1`
  - `SSH_KEY_FILE=<repo-root>\secrets\ssh_key` (optional; default path)
- Keep office credentials only in `secrets/` (gitignored).
- Never point another project to `${DB_NAME}` or reuse `${DB_USER}`.
