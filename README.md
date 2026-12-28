# Andrei

Andrei is a Next.js app for drafting, reviewing, and exporting regulated quality documents. It replaces the Word-over-email loop with an in-browser editor, AI checks against quality criteria, manager review, attachment evidence, and one-click DOCX export.

The same engine ships as customer packs: **demo** (Andrei branding, investigation reports plus design verification plus a free-form Document), **mj** (M.J. Biopharm SOP/DP/QA/008 overlay), **convergent** (Convergent Dental branding, design verification only), and **3xper** (3xper Innoventure, vendor qualification only). New pack: [Add a customer](docs/whitelabel-vercel-deploy.md#add-a-customer).

**Release notes:** use the project skill **release-notes** (`.agents/skills/release-notes/SKILL.md`) to draft paste-ready markdown for GitHub Releases. Do not paste long release notes here.

---

## What it does

- **In-browser editor** — TipTap sections with 1.5s auto-save and a `sendBeacon` flush on unload.
- **Document types** — investigation reports (DMAIC), design verification, and (demo pack) a free-form Document. Chat, evaluation, suggestions, and editors all go through `src/lib/document-types/`.
- **AI Check** — traffic-light evaluation (`met` / `partially_met` / `not_met`) against type-specific criteria. Gemini via the Vercel AI Gateway or a direct Gemini key.
- **Suggested fixes** — anchored edits and whole-field redrafts. Apply or dismiss from the sidebar, the rich editor, or a plain-text field.
- **Report chat** — per-report assistant that can read sections and search attached PDFs/DOCX.
- **Attachment evidence** — upload, Vertex extract + embed, hybrid retrieval for chat. Production bytes live in GCS.
- **Review workflow** — `draft` → `submitted` → `in_review` → `feedback` (back to the engineer) or `approved`.
- **DOCX export** (and MJ Word import) matching the customer template.
- **Admin** — users, password policy, retention, audit trail, and e-signatures (21 CFR Part 11-style hash chain).

Insights dashboards exist under `/insights` on the **demo** pack (`insightsEnabled`). MJ, Convergent, and 3xper hide the nav item and redirect those routes home. The dashboards are currently backed by mock data.

The workspace **Document vault** is a primary sidebar item under Reports (`/vault`): upload PDFs and Word files once, then attach them to reports.

---

## Document types

| `documentType` | Noun | Sections |
|----------------|------|----------|
| `investigation_report` | deviation | DMAIC + conclusion + attachments / approvals |
| `design_verification` | design verification | demo: cover page + 10 sections; Convergent pack: 9 Solea DV sections |
| `generic_document` | document | one continuous `body` section (demo and LanceSoft; no criteria) |
| `vendor_qualification` | vendor qualification | Cover + A–N + scoring (`vq_*`; 3xper pack only) |

Which types and sections appear is a **customer pack** decision, not a feature flag.

| Pack | Env | What users see |
|------|-----|----------------|
| `demo` (default) | `ANDREI_CUSTOMER=demo` | Andrei branding, investigation + design verification + Document, conclusion visible |
| `mj` | `ANDREI_CUSTOMER=mj` | MJ branding, SOP/DP/QA/008 criteria and Word template, Word import, investigation only (no conclusion, no design verification) |
| `convergent` | `ANDREI_CUSTOMER=convergent` | Convergent Dental branding, design verification only (9-section Solea DV template) |
| `3xper` | `ANDREI_CUSTOMER=3xper` | 3xper Innoventure branding, vendor qualification only (QAD-SOP-MS-001-F04) |
| `ami` | `ANDREI_CUSTOMER=ami` | Ami Lifesciences branding, investigation only (MJ-based DMAIC Word template, no conclusion) |
| `lancesoft` | `ANDREI_CUSTOMER=lancesoft` | LanceSoft branding, demo document types, Templates, and Dossiers |

Set **both** `ANDREI_CUSTOMER` and `NEXT_PUBLIC_ANDREI_CUSTOMER` to the same value. They must agree with `ANDREI_VERCEL_DEPLOY_SCOPE` when that is set. Live projects and the stand-up checklist: [docs/whitelabel-vercel-deploy.md](docs/whitelabel-vercel-deploy.md) (`pnpm standup-customer`). 3xper product notes: [docs/3xper-deployment.md](docs/3xper-deployment.md). Ami pack notes: [docs/ami-standup.md](docs/ami-standup.md). LanceSoft pack notes: [docs/lancesoft-standup.md](docs/lancesoft-standup.md).

---

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript strict · Tailwind CSS v4 · Drizzle ORM + Postgres (`pg` driver, Neon or local Docker) · AI SDK v6 (Gemini via Gateway and/or Vertex) · TipTap v3 · NextAuth v5 · `docx` for Word export · pgvector for attachment chunks.

Package manager is **pnpm**. Path alias `@/*` maps to `src/*`.

---

## Local setup

**Prerequisites:** Node.js 20+, [pnpm](https://pnpm.io/) 10, Docker (for local Postgres). Core flows (login, editor, review, export) work without AI keys.

```bash
# 1. Install
pnpm install

# 2. Environment
cp .env.example .env.local
# Required:
#   DATABASE_URL=postgresql://andrei:andrei@localhost:5432/andrei_dev
#   AUTH_SECRET=          # openssl rand -base64 32
# Optional for AI Check / suggestions / chat:
#   AI_GATEWAY_API_KEY=   # or GOOGLE_GENERATIVE_AI_API_KEY
# Optional for PDF/DOCX/CSV/XLSX ingest + embeddings (Vertex for PDF/DOCX extract and all embeddings — gateway is not a fallback):
#   GOOGLE_VERTEX_PROJECT=
# Local attachment files (never on Vercel production):
#   ATTACHMENT_STORAGE_BACKEND=local
#   ALLOW_LOCAL_ATTACHMENT_STORAGE=true

# 3. Local Postgres (pgvector/pg16) + schema
pnpm db:local:setup

# 4. First user (creates the workspace row if missing)
pnpm set-workspace-password -- you@example.com 'TempPass123!' --role engineer

# 5. Dev server
pnpm dev
# → http://localhost:3000  →  /login
```

On first login the account is flagged `mustChangePassword`. Use a new password, not the temporary one.

App roles: `engineer` · `manager` · `admin` · `qa`. The password script accepts `--role engineer|manager|admin` (default engineer). MJ convention is `@mjbiopharm.com`; the script does not enforce the domain.

`pnpm db:push` is interactive and fails without a TTY. Use `pnpm db:local:push` in scripts and CI. `pnpm db:ensure-workspace-users` uses the Neon HTTP driver — skip it against local Docker; create users with `pnpm set-workspace-password` instead.

More database options (Neon branches, Vercel preview): [docs/database-environments.md](docs/database-environments.md). Full table list: [docs/database-schema.md](docs/database-schema.md).

### Customer pack locally

Default is **demo**. To exercise another overlay, set both in `.env.local`:

```bash
ANDREI_CUSTOMER=mj
NEXT_PUBLIC_ANDREI_CUSTOMER=mj
# or: ANDREI_CUSTOMER=convergent and NEXT_PUBLIC_ANDREI_CUSTOMER=convergent
# or: ANDREI_CUSTOMER=3xper and NEXT_PUBLIC_ANDREI_CUSTOMER=3xper
# or: ANDREI_CUSTOMER=ami and NEXT_PUBLIC_ANDREI_CUSTOMER=ami
```

---

## Workflow

1. **Engineer** signs in → dashboard → new report (deviation or design verification, depending on pack).
2. Edit sections. Auto-save debounces 1.5s; reload to confirm persistence.
3. **Run AI Check** — traffic lights appear in the sidebar. Yellow/red criteria can get suggested fixes; apply or dismiss them.
4. **Submit for review** → status `submitted`.
5. **Manager** opens the queue, comments (first comment → `in_review`), then **Return with Feedback** (`feedback`) or **Approve** (`approved`).
6. Anyone with access can **Export DOCX**. On MJ, Word import is also available.

---

## Environment

Copy `.env.example` and fill `.env.local`. The important ones:

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Postgres. Local Docker: `postgresql://andrei:andrei@localhost:5432/andrei_dev`. Runtime always uses the `pg` driver. |
| `AUTH_SECRET` | NextAuth secret. |
| `AUTH_RESEND_KEY` / `AUTH_EMAIL_FROM` | Magic-link and password-reset email. See [docs/email-deliverability.md](docs/email-deliverability.md). |
| `AUTH_URL` | Public origin users actually open. A leftover `*.vercel.app` value after a custom-domain cutover breaks sessions. |
| `AI_GATEWAY_API_KEY` or `GOOGLE_GENERATIVE_AI_API_KEY` | AI Check, suggestions, chat. |
| `GOOGLE_VERTEX_PROJECT` | **Required** for PDF/DOCX extract and ingest embeddings (CSV/XLSX parse locally). Pair with WIF on Vercel. |
| `GCS_BUCKET` | Production attachment bytes (one bucket per pack on Vercel; see [Add a customer](docs/whitelabel-vercel-deploy.md#add-a-customer)). |
| `ANDREI_CUSTOMER` / `NEXT_PUBLIC_ANDREI_CUSTOMER` | Customer pack (`demo`, `mj`, `convergent`, `3xper`, or `ami`). |
| `SITE_ACCESS_PASSWORD` | Optional site-wide gate at `/unlock`. Unset = disabled. |

**Never set `ALLOW_TEST_*` on Vercel.** Playwright injects those locally (`ALLOW_TEST_LOGIN`, skip-eval/suggest, stub ingest/chat, local attachment storage).

---

## Commands

```bash
pnpm dev                 # http://localhost:3000
pnpm build               # production build (`pnpm vercel:build` on Vercel CI)
pnpm lint
pnpm typecheck           # tsc --noEmit (strict)
pnpm test                # Vitest (no watch)
pnpm test:e2e            # Playwright (chromium/firefox/webkit → 127.0.0.1:3000)
pnpm precommit           # lint + typecheck + Vitest (husky; no E2E)

pnpm db:local:up         # start Docker Postgres
pnpm db:local:push       # non-interactive schema push
pnpm db:local:setup      # up + push
pnpm db:migrate          # SQL migrations (what Vercel runs)
pnpm db:generate         # after src/db/schema changes
pnpm db:studio           # Drizzle Studio

pnpm set-workspace-password -- user@example.com 'TempPass123!' --role engineer
pnpm seed-demo-reports   # demo engineer fixtures
```

Full script list: `package.json`. Architecture map: [CLAUDE.md](CLAUDE.md). Operating caveats for agents: [AGENTS.md](AGENTS.md).

---

## Testing

See **[TESTING.md](TESTING.md)** for Vitest, Playwright, test-only env vars, and the catalog of automated and manual cases.

```bash
pnpm test -- src/lib/ai/evaluate.test.ts
pnpm exec playwright test e2e/auth.spec.ts --project=chromium
```

One-time Playwright browsers:

```bash
pnpm exec playwright install --with-deps chromium firefox webkit
```

Local Playwright sets `reuseExistingServer`. Whatever already owns port 3000 is reused **without** Playwright’s stub env. Stop that server, or point `PLAYWRIGHT_BASE_URL` at a process that already has the flags and a matching `AUTH_URL`.

Release-candidate manual cases: [docs/manual-test-cases.md](docs/manual-test-cases.md).

---

## Docs

| Doc | What it covers |
|-----|----------------|
| [CLAUDE.md](CLAUDE.md) | Architecture handbook (eval, suggestions, chat, import/export, audit) |
| [AGENTS.md](AGENTS.md) | Setup and run caveats (do not treat as a second architecture dump) |
| [TESTING.md](TESTING.md) | How to run and catalog tests |
| [docs/database-environments.md](docs/database-environments.md) | Local Docker vs Neon vs CI |
| [docs/database-schema.md](docs/database-schema.md) | Tables and recovery |
| [docs/whitelabel-vercel-deploy.md](docs/whitelabel-vercel-deploy.md) | Live packs + **Add a customer** (`pnpm standup-customer`) |
| [docs/3xper-deployment.md](docs/3xper-deployment.md) | 3xper VQ product notes (not a second infra plan) |
| [docs/email-deliverability.md](docs/email-deliverability.md) | Resend / magic-link deliverability |
| [docs/pdf-evidence-deployment-checklist.md](docs/pdf-evidence-deployment-checklist.md) | Attachment ingest release gates |
| [docs/neon-vercel-setup.md](docs/neon-vercel-setup.md) | Neon ↔ Vercel integration |

There is **no** `middleware.ts`. Next.js 16 request interception is `src/proxy.ts`.
