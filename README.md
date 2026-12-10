# Zebra Label Designer

A web-based visual designer for Zebra printer labels (ZPL). Draw a label by placing elements on a canvas, or edit the
ZPL code directly: both views stay in sync. Labels are saved as versioned designs that belong to a **company**, and an
SAP system can read them (read-only) with an integration token, replace the `{{VARIABLES}}` with real data and print.

The interface is in Portuguese (default) and English.

---

## Table of Contents

- [Quick Start](#quick-start)
- [Features](#features)
- [Companies, users and roles](#companies-users-and-roles)
- [Integration with SAP](#integration-with-sap)
- [Architecture](#architecture)
- [Element types](#element-types)
- [Bidirectional sync](#bidirectional-sync)
- [Preview, export and the Labelary quota](#preview-export-and-the-labelary-quota)
- [Authentication and security](#authentication-and-security)
- [Environment variables](#environment-variables)
- [API reference](#api-reference)
- [Database](#database)
- [Deployment](#deployment)
- [Running tests](#running-tests)
- [Project structure](#project-structure)

---

## Quick Start

**Requirements:** Node.js 20 (the Docker image uses `node:20-alpine`) and PostgreSQL 16.

```bash
# 1. Install the workspace dependencies from the repo root, exactly as locked
#    (npm ci, not npm install: install rewrites package-lock.json)
npm ci

# 2. Create a local database
createdb etiqueta_dev

# 3. Required environment variables for the backend (or a backend/.env file, which is git-ignored)
export DATABASE_URL=postgresql://postgres@localhost/etiqueta_dev
export JWT_SECRET=any-random-secret-string

# 4. Start the backend (terminal 1): http://localhost:3001
npm run dev:backend

# 5. Start the frontend (terminal 2): http://localhost:5173
npm run dev:frontend
```

The backend applies the database migrations on start; no manual SQL is needed. Open
[http://localhost:5173](http://localhost:5173) and use **Cadastrar minha empresa** (*Register my company*) to create a
company and its first administrator.

### With Docker Compose (development)

```bash
docker compose up          # PostgreSQL + backend + frontend, with hot reload
docker compose down        # stop (add -v to also delete the database volume)
```

---

## Features

### Editor

- **Elements:** Text, Code 128, Interleaved 2 of 5, QR Code, Data Matrix, Box, Line, Table and Image/logo (any picture
  becomes a black and white `^GFA` graphic).
- **Move and resize** (8 handles), multi-select (Shift/Ctrl), align and distribute, duplicate, layer order,
  **undo/redo** (100 steps; opening a design or template starts a new history).
- **Magnet:** edges and centres snap to other elements and to the label, with equal-spacing guides; optional
  **snap to grid** (0.5, 1, 2 or 5 mm) and a separate **Show grid** switch. Hold **Alt** to place freely; arrow keys
  move 1 dot, Shift + arrow one grid step. The position (X/Y) is shown while dragging.
- **Units:** values are typed in **mm** (comma or dot) or **dots**, switchable in the toolbar. The app works at
  **8 dots/mm (203 dpi)**; internally everything is in whole dots.
- **Zoom:** 100% = 0.7 screen pixels per dot; from 10% to about 857%, in steps of 25%.
- **Text is drawn where the printer prints it** (font 0 widths measured from real renders), Code 128 at its printed
  size, QR Code and Data Matrix at their printed size (module count × magnification / module size).
- **Panels:** properties of the selected element, **variables of the design** (with nothing selected) and **layers**.
- **Warnings:** element outside the label, barcode with a `{{VARIABLE}}` that may overlap others, a variable with the
  name of a table cell, and **SAP compatibility** when saving (lines over 255 characters, malformed `{{` `}}`).
- **New label** starts a blank label of the same size without touching the design that was open.
- **Tabs:** Design, Side by side and Code (the Monaco editor, loaded from the app itself only when the tab is opened).

### Dynamic variables

Any text or code value may contain `{{NAME}}` placeholders (`[A-Za-z0-9_]`), alone or mixed with fixed text
(`QTY: {{QTD}} {{UN}}`). The ZPL keeps the placeholders; the SAP replaces them when printing. **Show sample values**
draws the test values on the canvas instead.

### Multiple labels: pages and tables

- **+ Page break** adds a second page: page 1 prints once (**only first**), page 2 **repeats** for the remaining
  records. Elements can be moved or copied between pages.
- A **Table** element has columns bound to fields; its cells become `{{FIELD}}` (one record per label) or
  `{{FIELD_1}}…{{FIELD_n}}` (n records per label).
- **Test data** (panel under the canvas): values of the variables, records of the tables (typed or pasted from a
  spreadsheet), columns that change per label, and named **test variants** saved per design. The preview shows every
  label that would print and exports them all to one PDF.

### Designs, templates and help

- **My designs:** server-side search over all designs of the company, who created each one, versions, rename,
  **Duplicate**, delete (only the creator or an administrator), open a version.
- **Templates:** ready-made labels shared by all companies (by category, with thumbnails); a Sinosbyte administrator
  edits them in the platform console.
- **How it works?** page and a 5-step tutorial on the first sign-in.
- Each screen has its own address (`/`, `/designs`, `/templates`, `/integration`, `/admin`, `/account`, `/help`,
  `/plataforma`, `/cadastro`): back/forward and reload work. Three more are only for the e-mail features and need no
  session: `/esqueci-senha` (asks for the recovery link), `/redefinir-senha` and `/confirmar-email` (opened from the
  e-mail; the link's secret is in the `#fragment`). The sign-in page shows "Forgot my password" only when the server
  has e-mail sending set up.

---

## Companies, users and roles

One system serves every client. Each client is a **company**; designs belong to the company (every user of the company
sees and edits them) and nothing is visible to other companies.

| Role | Can |
|---|---|
| `member` (*Usuário*) | Create and edit the company's designs; delete only the designs they created |
| `company_admin` (*Administrador da empresa*) | All of the above, delete any design of the company, manage the users of the company, generate the SAP integration token |
| `platform_admin` (*Administrador Sinosbyte*) | Works in a hidden platform company and the console `/plataforma`: companies, the administrators of each company, the other Sinosbyte administrators and the templates. Has no designs and no tokens |

- A company is created by **self-service sign-up** (`/cadastro`: company, user, e-mail, password; the person becomes
  its administrator) or by a Sinosbyte administrator. Sign-in is by **user name or e-mail**; an e-mail belongs to one
  account only.
- New users get a **temporary password**, shown once, which must be changed at the first sign-in.
- Nobody changes their own role or status; a company always keeps an active administrator, and the platform an active
  Sinosbyte administrator.
- Deactivating takes access away at once (also from sessions in use) and can be undone. A **deactivated** user can then
  be **deleted for good**: the designs they created stay in the company ("by removed user"). A deactivated company can
  be deleted for good by a Sinosbyte administrator, typing its exact name: its users, designs and tokens go with it.

### Access validity of a company

`companies.access_expires_on` (a date, optional) is the **last day** a company may use the application. It is set,
changed or removed only by a Sinosbyte administrator (console, or `PATCH /api/companies/:id` with
`{ "accessExpiresOn": "YYYY-MM-DD" | null }`); nothing sets it automatically, and a company without a date is never
blocked.

- The whole last day counts; the company is blocked from **00:00 of the following day in `America/Sao_Paulo`**, whatever
  the time zone of the server (the rule is in `backend/src/auth/companyAccess.ts`).
- The server checks it on every request, for sessions and integration tokens, using the company of the user or token in
  the database. A blocked call answers **403** `{ "error": "Company access period has expired", "code": "company-access-expired" }`.
- Sign-in, refresh, sign-out, the change of the own password and `GET /api/me` (which says `company.accessExpired`)
  keep answering, so the screen can explain; everything else is refused.
- Nothing is deleted, deactivated or revoked: extending or removing the date gives the access back at once.
- Every change is written to the audit log (`company.access_expiry_changed`, previous and new date).

---

## Integration with SAP

The SAP side (ABAP) is not in this repository. What the web side offers:

- An administrator of the company generates an **integration token** (`zpd_…`) on the *Integração SAP* screen. It is
  shown only once; only a keyed hash (HMAC-SHA256 with a key derived from `JWT_SECRET`) is stored, so changing
  `JWT_SECRET` invalidates every token.
- The token belongs to the **company** (it keeps working if the person who generated it leaves) and is **read-only**:
  it may only `GET /api/designs*` and `GET /api/templates*`; anything else answers 403.
- It is sent as `Authorization: Bearer zpd_…` or as the **password of an HTTP Basic header**, which is how an SAP HTTP
  destination (SM59, type G) sends it. The user name of the Basic header is ignored.
- When the access period of the company is over, the token is kept but its calls answer 403 (see above), so nothing new
  can be captured until the date is extended. What the SAP already captured keeps printing.
- The SAP captures the ZPL of each design version (lines of at most 255 characters; logos are wrapped at 200) and
  prints it later from its own tables, without calling the web.

---

## Architecture

```
Browser (React)  ──HTTP──►  Backend (Node/Express)  ──►  PostgreSQL
                               │   ZPL generation/parsing, auth, designs, templates, users, quota
                               └──HTTPS──►  Labelary (public rendering service, preview and export)

SAP (ABAP)  ──HTTP──►  Backend   (GET /api/designs… with the integration token, at capture time only)
```

- **The backend owns all ZPL logic** (`backend/src/zpl/generator.ts`, `parser.ts`): the frontend sends the design state
  and receives ZPL back, and the other way round.
- **Monorepo** with npm workspaces (`frontend`, `backend`). In production the Express server also serves the built
  frontend: one Docker image.

| Layer | Libraries |
|---|---|
| Frontend | React 18, Vite 5, TypeScript, Tailwind CSS 3, Zustand (+ zundo for undo), `@dnd-kit`, Monaco Editor, `jsbarcode`, `qrcode`, `bwip-js` (Data Matrix, loaded on demand); own i18n (`frontend/src/i18n`) |
| Backend | Express 4, TypeScript, Drizzle ORM + `pg`, Zod, `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, helmet, pino |
| Database | PostgreSQL 16, hand-written SQL migrations in `backend/drizzle/` |
| Tests | Jest + ts-jest (backend and frontend) |

---

## Element types

All positions and sizes are stored in **dots** (8 dots/mm).

| Type | ZPL |
|---|---|
| `text` | `^FO`/`^FT` + `^A` (font, orientation, height, width), optional `^FB` block, `^FR`; text written by ZebraDesigner as `^FH\^CI28 … ^FS^CI27` is read as editable text |
| `barcode128` | `^BY` + `^BC` (orientation, height, interpretation line; "Automatic" mode `^BC…,A`) |
| `barcodeI2of5` | `^BY` + `^B2` |
| `qrcode` | `^BQN,2,<magnification 1–10>` + `^FD<error correction L/M/Q/H>A,…` |
| `datamatrix` | `^BXN,<module 1–20>,200[,cols,rows]` (ECC 200, square) |
| `rect` / `line` | `^GB` (border, rounding, solid fill) |
| `image` | `^GFA` (wrapped at 200 characters per line) |
| `table` | `^GB` borders + one `^FB` field per cell |
| `raw` | Any ZPL the editor does not represent: kept and emitted exactly as it was, not drawn |

Any element may add `^FR` (reverse print).

---

## Bidirectional sync

- **Canvas → code:** every change calls `POST /api/generate-zpl` (200 ms debounce; the previous request is cancelled).
- **Code → canvas:** 600 ms after the last key, `POST /api/parse-zpl`; unknown commands become `raw` elements. A design
  with two pages or a table is generated only from the canvas (the Code tab is read-only for it).
- A sentinel (`lastCanvasZpl`) stops the two directions from triggering each other.

---

## Preview, export and the Labelary quota

The preview and the PNG/PDF/EPL exports are rendered by the public [Labelary](http://labelary.com/service.html)
service, called **from the backend** (`POST /api/preview`, `POST /api/export`). The ZPL leaves the server to do it, and
the screens say so. Downloading the ZPL itself does not use the service.

Every user shares the server's address at Labelary, whose free plan allows 3 requests a second and 5,000 a day, so the
server keeps its own limits:

- a global queue (2 requests a second, 2 at a time), previews before mass exports, and users served in turn;
- a **daily quota** counted in the database over any 24 hours (4,000 by default), so a restart does not reset it;
- a mass export (PDF of all labels) first **reserves** the renders it needs, so it either has room to finish or does
  not start;
- a `429` from Labelary pauses everyone for its `Retry-After`; a long one blocks until then.

`GET /api/labelary/status` says whether the preview is available, low or blocked, and until when.

---

## Authentication and security

- **Access token:** JWT, 60 minutes, in `localStorage`, sent as `Authorization: Bearer`.
- **Refresh token:** opaque, 30 days, single use (rotated on every refresh), stored as a SHA-256 hash, in the
  `httpOnly` cookie `zpl_refresh` (path `/api/auth`, `SameSite=lax`). A request with a cookie that changes something
  must come from the app's own origin (CSRF check).
- The user's role, company and status are read from the database **on every request** (the JWT carries only the id):
  deactivating someone or their company takes effect at once.
- Passwords: bcrypt (cost 10), 8 to 72 characters.
- Rate limits (per IP unless said otherwise): sign-in 10 failures / 15 min per IP and user (100 per IP), self-service
  sign-up 10 / hour, refresh 60 / 15 min, password change 20 / 15 min, ZPL and preview routes 60 / min, designs and
  templates 300 / min, users, companies and tokens 60 / min, e-mail requests 10 / hour (and 5 / hour per address for
  a reset), e-mail links 30 / 15 min.
- **E-mail (optional):** with the `MAIL_*` settings the server sends a link to confirm the e-mail (at sign-up, at a
  change of e-mail, or when asked) and, for a **confirmed** e-mail only, a link to reset a forgotten password. The
  links are single use, valid for 48 hours (confirmation) or 60 minutes (reset) and only while the e-mail stays the
  same; only their SHA-256 is stored, and the token travels after the `#` of the link. Asking for a reset answers the
  same whether the e-mail exists or not. A reset ends every session of the user. Without `MAIL_SMTP_HOST` none of
  this is offered and nothing is sent.
- Logs (pino) redact the `authorization`, `cookie` and `set-cookie` headers.
- The server does not start without `DATABASE_URL` and `JWT_SECRET`.

---

## Environment variables

### Backend

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection string |
| `JWT_SECRET` | **Yes** | — | Signs the JWTs and keys the integration token hashes. Generate with `openssl rand -hex 32`; never commit it |
| `PORT` | No | `3001` | Port of the Express server |
| `FRONTEND_URL` | No | `http://localhost:5173` | Allowed origin (CORS and the CSRF check). In production, the address users open |
| `NODE_ENV` | No | `development` | `production` in the Docker image (serves the built frontend) |
| `LABELARY_BASE_URL` | No | the public API (8 dpmm) | Labelary endpoint. Paid plan or own server: the same path on that host |
| `LABELARY_PLAN_DAILY_LIMIT` | No | `5000` | What the plan allows in a day. Above 5,000 needs a `LABELARY_BASE_URL` that is not the public one |
| `LABELARY_API_KEY` | No | — | Key of a paid plan; needs the HTTPS host of the plan. Never commit it |
| `LABELARY_API_KEY_HEADER` | No | `X-API-Key` | Header that carries the key: check it against the instructions sent with the plan |
| `LABELARY_TIMEOUT_MS` | No | `10000` | Timeout of a request to Labelary |
| `LABELARY_RATE_PER_SECOND` / `LABELARY_CONCURRENCY` | No | `2` / `2` | Pace of the global queue |
| `LABELARY_QUEUE_MAX_WAIT_MS` | No | `30000` | Longest wait in the queue before "busy" |
| `LABELARY_MAX_QUEUED_PER_USER` / `LABELARY_MAX_QUEUED` | No | `100` / `1000` | Queue size per user and in total |
| `LABELARY_DAILY_LIMIT` | No | 80% of the plan (`4000`) | Requests in any 24 hours, all users (1 to the limit of the plan; a wrong value stops the server with a message) |
| `LABELARY_LOW_THRESHOLD` | No | 10% of the limit | At or below this the state is "low" |
| `MAIL_SMTP_HOST` | No | — | SMTP server. Without it no e-mail is sent: no confirmation, no password recovery by e-mail |
| `MAIL_SMTP_PORT` | No | `587` (`465` with `MAIL_SMTP_SECURE`) | SMTP port |
| `MAIL_SMTP_SECURE` | No | `false` | `true`: TLS from the start (465). Otherwise STARTTLS is **required** |
| `MAIL_SMTP_ALLOW_PLAIN` | No | `false` | `true` only for a relay inside the network without TLS (e-mails and password go in the clear) |
| `MAIL_SMTP_USER` / `MAIL_SMTP_PASSWORD` | No | — | SMTP login (both or neither). Never commit the password |
| `MAIL_FROM` | With the host | — | Sender, e.g. `ZPL Designer <nao-responda@example.com>` |
| `APP_PUBLIC_URL` | With the host | — | Address the links open, e.g. `https://zpl.example.com` (never taken from a request) |

---

## API reference

All routes answer JSON; errors are `{ "error": "<message in English>" }` (the frontend translates the known ones).

### Public

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | `{ ok: true, db: "up" }` or 503 |
| `POST` | `/api/auth/signup` | Self-service sign-up: `{ companyName, username, email, password }` → 201 with a session. 409 if the company name, user name or e-mail is taken |
| `POST` | `/api/auth/login` | `{ username, password }` (user name **or** e-mail) → `{ token, mustChangePassword }` + refresh cookie. 403 `Account disabled` |
| `POST` | `/api/auth/refresh` | Rotates the refresh cookie → `{ token }` |
| `POST` | `/api/auth/logout` | Revokes the refresh token → 204 |
| `POST` | `/api/auth/register` | Closed: 403 `Sign-up is closed` (use `/signup`) |
| `GET` | `/api/auth/email-features` | `{ enabled }`: whether this server sends e-mails |
| `POST` | `/api/auth/forgot-password` | `{ email, lang? }` → 202 always (the link goes only to a confirmed e-mail); 503 without e-mail settings |
| `POST` | `/api/auth/reset-password` | `{ token, newPassword }` → 204; 400 `Invalid or expired link` |
| `POST` | `/api/auth/confirm-email` | `{ token }` → 204; 400 `Invalid or expired link` |

### Signed in (`Authorization: Bearer <JWT>`)

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/auth/change-password` | `{ currentPassword, newPassword }` |
| `GET` / `PATCH` | `/api/me` | Who am I (role, company, password to change, `emailVerified`) / change the own e-mail with the current password (it is no longer confirmed) |
| `POST` | `/api/me/email-verification` | Sends the link that confirms the own e-mail → 202; 409 already confirmed, 502 not sent, 503 without e-mail settings |
| `POST` | `/api/generate-zpl` | Elements → `{ zpl }` |
| `POST` | `/api/parse-zpl` | ZPL → elements and label size |
| `POST` | `/api/expand-zpl` | Design + values + records → every label that would print (≤ 500 records) |
| `POST` | `/api/preview` | PNG render (Labelary) |
| `POST` | `/api/export` | `format: png \| pdf \| epl \| zpl` |
| `GET` | `/api/labelary/status` | Quota state: `ok \| low \| blocked` |
| `POST` / `DELETE` | `/api/labelary/holds[/:id]` | Reserve / give back renders for a mass export |
| `GET` | `/api/designs` | Designs of the company. Query `limit`, `offset`, `search` (name, any case); each item says `createdBy` |
| `POST` | `/api/designs` | New design + version 1 |
| `GET` / `PATCH` / `DELETE` | `/api/designs/:id` | Get (optionally `?version=N`) / rename / delete (creator or administrator) |
| `GET` / `POST` | `/api/designs/:id/versions` | List / add a version |
| `GET` / `PUT` | `/api/designs/:id/versions/:vn` | Get / overwrite a version |
| `GET` / `POST` | `/api/designs/:id/variants` | Test variants of a design (≤ 50) |
| `GET` / `PATCH` / `DELETE` | `/api/designs/:id/variants/:variantId` | One test variant |
| `GET` | `/api/templates[/:id]` | Templates (any signed-in user) |
| `POST` / `PATCH` / `DELETE` | `/api/templates[/:id]` | Sinosbyte administrators only |
| `GET` / `POST` / `PATCH` | `/api/users[/:id]` | Users of a company: company administrators (own company) and Sinosbyte administrators (only the administrators of a company) |
| `DELETE` | `/api/users/:id` | Delete a **deactivated** user for good |
| `POST` | `/api/users/:id/reset-password` | New temporary password, shown once |
| `GET` / `POST` / `PATCH` | `/api/companies[/:id]` | Companies (`PATCH`: `name`, `active`, `accessExpiresOn`): Sinosbyte administrators only |
| `DELETE` | `/api/companies/:id` | Delete a **deactivated** company for good; body `{ "confirmName": "<exact name>" }` |
| `GET` / `POST` | `/api/tokens` | Integration tokens of the company (company administrators); the token itself is returned only on creation |
| `DELETE` | `/api/tokens/:id` | Revoke (it stays in the list) |
| `DELETE` | `/api/tokens/:id/permanent` | Delete |

With an **integration token** only `GET /api/designs*` and `GET /api/templates*` work.

---

## Database

Tables (Drizzle schema in `backend/src/db/schema.ts`):

| Table | Holds |
|---|---|
| `companies` | Companies (`is_platform` marks the hidden platform company) |
| `users` | Users: company, role, e-mail (unique, any case) and when it was confirmed, active, password to change |
| `email_tokens` | Links sent by e-mail (hash only): confirmation and password reset |
| `designs` | Designs of a company (name unique in the company); `user_id` = creator, NULL once deleted |
| `design_versions` | Versions: ZPL, elements (jsonb), size, sample values, pages and test records |
| `design_test_variants` | Named sets of test data per design |
| `templates` | Ready-made templates (shared), with category |
| `api_tokens` | Integration tokens (hash only), of a company |
| `refresh_tokens` | Sessions (hash only) |
| `labelary_requests`, `labelary_block`, `labelary_holds` | The Labelary quota: requests sent, a block asked by Labelary, export reservations |

**Migrations** are hand-written SQL files in `backend/drizzle/` (`0000` to `0018`), listed in
`backend/drizzle/meta/_journal.json` and applied when the server starts. Each one that changes existing data says how
to undo it in its header. To add one: write `00NN_<name>.sql`, add it to the journal, and test it against a copy of
real data (see the `*.migration.test.ts` files).

---

## Deployment

One Docker image: the Express server serves the API and the built frontend.

- **CI** (`.github/workflows/`): `test.yml` runs the backend tests against PostgreSQL 16 on every push, to any branch;
  `codeql.yml` scans the code; `docker-publish.yml` builds the image on every merge to `master` and pushes `:latest`
  (and the version of `package.json`) to Docker Hub. Secrets: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`.
- **Server:** `docker-compose.prod.yml` with a `.env` (`DB_PASSWORD`, `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_URL`)
  starts `db` (PostgreSQL), `backend` and **Watchtower**, which pulls a new `:latest` within ~5 minutes and restarts the
  backend. A merge to `master` is therefore a deploy.
- **Before merging a pull request with a migration**, back up the database
  (`docker exec <db container> pg_dump -U postgres -Fc <database> > backup.dump`). A daily backup with rotation and a
  tested restore procedure is kept outside this repository.
- The server answers the app's addresses (`/designs`, `/templates`, …) with `index.html`; a proxy in front must pass
  them through.

---

## Running tests

```bash
# Backend: needs PostgreSQL and a test database (one-time: createdb etiqueta_test)
cd backend
DATABASE_URL=postgresql://postgres@localhost/etiqueta_test JWT_SECRET=test npm test

# Only the ZPL tests (no database needed)
npx jest src/zpl

# Frontend: no browser or database needed (network modules are mocked)
cd ../frontend
npm test
npx tsc --noEmit -p tsconfig.test.json   # types of the tests
```

- **Backend** (`backend/src/**/*.test.ts`): ZPL generation and parsing (including round trips and the formats that
  must stay `raw`), pages and pagination, auth, sign-up, users and companies (roles, deletion), designs and variants by
  company, integration tokens, the Labelary gate and quota (including separate processes), CSRF, and each migration
  that changes data.
- **Frontend** (`frontend/tests/*.test.ts`): the stores and the logic behind the screens (session, undo, pages,
  tables, test data, preview queue, PDF, variables, accessibility rules and more).
- CI runs the backend tests; run the frontend tests locally. If `backend/dist` exists, delete it before running the
  backend tests (Jest would also run the compiled copies).

---

## Project structure

```
etiqueta_zpl/
├── package.json                 # npm workspaces root (npm ci)
├── Dockerfile                   # deps → build → production image (+ dev stages)
├── docker-compose.yml           # development stack
├── docker-compose.prod.yml      # production: image from Docker Hub + Watchtower
├── .github/workflows/           # test.yml, codeql.yml, docker-publish.yml
├── frontend/
│   ├── src/
│   │   ├── App.tsx              # session gate and screen routing (History API, utils/navigation.ts)
│   │   ├── components/          # Canvas, Toolbar, Sidebar, PropertiesPanel, CodeEditor, TestDataPanel, …
│   │   │   └── elements/        # one renderer per element type
│   │   ├── pages/               # Login, SignUp, MyDesigns, Templates, Tokens, Admin, Account, Help, Platform
│   │   ├── store/               # Zustand stores (designer, designs, auth, account, simulation, …)
│   │   ├── utils/               # API clients and the logic of the screens (units, snap, zplText, code128, …)
│   │   └── i18n/                # pt-BR and en texts
│   └── tests/                   # Jest tests of the frontend
└── backend/
    ├── drizzle/                 # SQL migrations + meta/_journal.json
    └── src/
        ├── index.ts, app.ts, config.ts, labelaryConfig.ts, logger.ts
        ├── zpl/                 # generator, parser, schema (Zod), pagination, tables, barcodes, graphics
        ├── auth/                # login, sessions, the account check of every request
        ├── users/               # users and companies (administration, sign-up)
        ├── designs/             # designs, versions, variants, company scope
        ├── templates/           # templates and categories
        ├── tokens/              # integration tokens
        ├── labelary/            # Labelary gate, quota and Retry-After handling
        ├── middleware/          # authenticate, rate limits, CSRF, error handler
        ├── routes/              # Express routers
        └── db/                  # schema, database client, migrations runner
```
