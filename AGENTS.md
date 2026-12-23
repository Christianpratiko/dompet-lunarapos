# AGENTS.md

Panduan untuk agen coding yang bekerja di repo ini. Bahasa UI: Indonesia.
Kode dan komentar: Inggris.

> **Baca `DESIGN.md` sebelum mengubah tampilan apa pun.** Itu sumber kebenaran
> untuk warna, tipografi, spacing, radius, elevasi, dan komponen. Aturan visual
> di bawah hanya ringkasannya; jika bertentangan, `DESIGN.md` yang menang.

## What this is

`Dompet Keluarga` — budget PWA for a household: monthly envelopes
(income / fixed / variable), fast transaction entry, and per-category planned
amounts.

- Frontend: SvelteKit + Svelte 5 runes, TypeScript, static adapter (SPA).
- API: Express + `pg` in `server/`, serves the built SPA too.
- DB: external Postgres via `DATABASE_URL` (Aiven, TLS verified with the
  project CA in `server/certs/aiven-ca.pem`). Every user belongs to at most one
  household (create one or join via invite); all budget data is scoped by
  `household_id` and shared with household members.

## Commands

Run from the repo root.

| Command | Purpose |
|---|---|
| `npm run check` | `svelte-kit sync` + `svelte-check` (types, a11y) |
| `npm run build` | static build into `build/` |
| `npm run dev` | Vite dev server |
| `npm run preview` | serve the production build |
|`docker compose up -d --build`|app stack on :3000, connecting to the DB in `.env`|

Run `npm run check` and `npm run build` after any change. There is no test
suite; verify behavior by running the app (or `npm run preview`) and
exercising the page.

Every commit is pushed to `origin` right away: `.githooks/post-commit` runs
`git push origin <branch>` after each commit (enable it once per clone with
`git config core.hooksPath .githooks`). Do not leave commits local.

This machine doubles as development and staging: after every change, rebuild
the running stack so staging matches the code:

```bash
docker compose up -d --build
```

Then smoke-test `http://localhost:3000/`. Do not leave the container running
an older image than the working tree.

## Layout

| Path | Contents |
|---|---|
| `src/app.css` | Design tokens + global primitives. All styling starts here. |
| `src/routes/+layout.svelte` | Auth gate only (login vs app). |
| `src/routes/+page.svelte` | Thin composition root: tab state, open sheets, view wiring. |
| `src/routes/styles/` | Styles for the app shell and components, split by surface (`index.css` imports them; imported by `+page.svelte`). |
| `src/routes/login/` | Google / dummy sign-in page. |
| `src/routes/invite/[token]/` | Accept a one-time household invite link. |
| `src/lib/types.ts` | Domain types. |
| `src/lib/budget.ts` | Pure money math: plan summary, category actuals, category progress, account stats. |
| `src/lib/image.ts` | Downscales a picked receipt image to a JPEG data URL for the AI scan. |
| `src/lib/amountInput.ts` | Amount input formatter/parser action. |
| `src/lib/money.ts` | IDR formatting/parsing, dates, month math. |
| `src/lib/stores/budget.svelte.ts` | Client state (runes) + API actions. |
| `src/lib/stores/{toast,confirm,auth,network,pwa}.svelte.ts` | Cross-cutting UI state (toast, delete confirm, session, pending requests, install prompt). |
| `src/lib/api.ts` | Typed wrapper over the HTTP API. |
| `src/lib/components/AppHeader.svelte`, `TabBar.svelte`, `Toast.svelte`, `BottomSheet.svelte`, `ConfirmSheet.svelte` | Shell and shared UI. |
| `src/lib/components/views/` | HomeView, AccountsView, PlanView, OnboardingView. |
| `src/lib/components/sheets/` | One component per bottom sheet (add tx + AI scan, detail, plan item, account, account edit, fixed actual, month picker, family/invite, install). |
| `server/index.mjs` | Bootstrap only: mount routers, static, fallback, start. |
| `server/db.mjs`, `server/auth.mjs` | Pool/queries helpers (incl. `ensureBudgetMonth`, `upsertBudgetLine`) and auth/session helpers. |
| `server/households.mjs` | Household membership helpers, `requireHousehold`, household/invite routes. |
| `server/routes/` | `auth.mjs`, `state.mjs`, `plan.mjs`, `accounts.mjs`, `ai.mjs`. |
| `server/schema.sql` | Live schema, applied on every boot (idempotent). |
| `server/seed.mjs` | Ensures each household has a default `Tunai` account. |
| `ocr/` | PaddleOCR HTTP service (`POST /ocr`, `GET /health`) used by the AI receipt scan. |

## Money invariants (do not break)

- Every transaction is an **expense**. Income is a plan category (`group_kind
  = 'income'`) carrying a planned amount, never a transaction. Transfers and
  savings are not modelled; retired rows are soft-deleted by the migration.
- Actuals are always aggregated from transactions, never typed in by hand.
  Fixed-line "terbayar" is stored as a single expense transaction replaced via
  `PATCH /api/categories/:id/actual`; account actuals are aggregated from
  transaction amounts on that account.
- Delete is a soft delete (`deleted_at`); other devices must be able to observe it.
- `client_id` is unique per household transaction: an offline retry can
  never double-count money. POST is idempotent on `(household_id, client_id)`.
- Account balance is month-scoped: negative sum of that month's expenses on
  the account. There is no opening balance or carry-over.

## Conventions

- Money math lives in `src/lib/budget.ts` as pure functions; components only
  render. Don't recompute totals inside markup.
- Never hardcode colors, spacing, or radii in components: use the tokens from
  `src/app.css` (`--fg`, `--surface-warm`, `--radius-lg`, `--space-4`, …).
  Every visual decision must follow `DESIGN.md` (Apple-inspired system:
  neutral triad, one blue accent, capsule geometry, restrained depth).
- Status colors (`--success`, `--warning`, `--danger`) are scoped to budget
  state only and always paired with text, never used as decoration or accents.
- Mobile-first. The revamp uses a centered 393px device shell; on
  `@media (min-width: 640px)` it becomes a rounded phone frame on the stage
  background. Tabs live in the floating bottom bar (Ringkasan / Kantong /
  Rencana) plus the blue + button for transactions.
- Keep the app generic. Do not reintroduce a specific person, household, or
  child's name into routes, labels, or seed data.
- Use semantic HTML and keep a11y: labels for inputs, `aria-current` on the
  active nav link, `role="progressbar"` with values on budget bars.
- Use tabular numerals (`.money` class) for any aligned amount.

## Gotchas

- `server/seed.mjs` only ensures each household has a default account (`Tunai`);
  it does not seed demo categories or plan lines, so a fresh household starts
  empty.
- Household data isolation: every data route uses `requireHousehold(pool)` and
  filters/writes by `req.household.id`. Never query `accounts`, `categories`,
  `transactions`, or `budget_months` without the household scope. Child rows
  (`budget_lines`, `account_budgets`) are scoped through their parent and
  validated explicitly on write.
- Single-family rule: `household_members` has a unique index on `user_id`, so a
  user is either owner (created) or member (joined) of exactly one household at
  a time, never multiple. New logins get no household automatically:
  `GET /api/state` returns `{ household: null, ... }`, the UI shows onboarding,
  and data writes return 409 `no_household` until the user creates or joins.
  `POST /api/households` creates + `Tunai` account and is blocked with 409
  `already_in_household` if the user already belongs somewhere.
  `GET /api/households` returns the single household (or empty list);
  `PATCH /api/households/:id` renames; there is no household switching.
  Invites are one-time links valid 7 days; `GET /api/invites/:token` is public
  preview; `POST /api/invites/:token/accept` joins as member only when the user
  has no household (409 `already_in_household` otherwise, invite not consumed).
  Owners remove members via `DELETE /api/households/:id/members/:userId`;
  members leave via `POST /api/households/:id/leave` and return to onboarding.
  An owner leaving promotes the earliest other member; a sole owner cannot
  leave (409). Owners can permanently delete the household and all scoped data
  via `DELETE /api/households/:id` (cascades; every member's active household
  becomes null, sending them back to onboarding to create or join another).
- `server/schema.sql` migrates old databases: unscoped single-household rows
  move into one legacy household, extra memberships are deduped to the active
  household, and empty orphan households are removed. Do not drop that
  migration path while old deployments may exist.
- Plan lines and account envelopes are per month: `budget_lines` (per category,
  `planned`) and `account_budgets` (per account, `allocation`) join through
  `budget_months`. `GET /api/state?month=YYYY-MM` returns month-scoped
  transactions, planned lines, and account allocations.
- Retired tables and columns (`kantongs`, `kantong_logs`, `kantong_budgets`,
  `item_templates`, `budget_lines.rollover`, `transactions.item_template_id`,
  `transactions.qty`, `transactions.unit_price`, `budget_months.status`,
  `v_month_spend`, `transactions.kind`, `transactions.counter_account_id`,
  `transactions.created_by`, `households.currency`, `households.created_by`,
  `accounts.opening_balance`) are dropped by the cleanup block at the end of
  `server/schema.sql`. They are no longer written or read.
- `POST /api/ai/receipt` is rate limited per user in memory
  (`AI_RATE_LIMIT_MAX` default 10 per `AI_RATE_LIMIT_WINDOW_MS` default 60000
  ms; 429 `rate_limited`). The OCR service is `OCR_URL` (default
  `http://ocr:8000`); AI provider is OpenAI-compatible via `AI_API_KEY`,
  `AI_MODEL`, `AI_BASE_URL`.
- The app is fully client-rendered (`ssr = false`, `prerender = true`); `express`
  serves `public/index.html` as the SPA fallback for non-API routes.
- `DATABASE_URL` is required by the server and docker compose; `PORT` defaults
  to 3000. Remote Postgres uses `sslmode=verify-full` plus
  `sslrootcert=server/certs/aiven-ca.pem`.
- Sign-in is Google-only via server-side OAuth authorization-code redirect
  flow with PKCE: `/api/auth/google/start` redirects to Google and Google
  returns to `/auth/google/callback`. Set `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET` in `.env` (see `.env.example`); the redirect URI is
  derived from the request origin (or `GOOGLE_REDIRECT_URI`) and must exactly
  match an Authorized redirect URI in the Google Cloud console (staging:
  `https://dompet-staging.lunara-pos.web.id/auth/google/callback`). Without
  Google credentials the login page falls back to dummy sign-in; with only one
  credential set it shows a configuration hint. Set `COOKIE_SECURE=1` behind
  HTTPS (already automatic when `x-forwarded-proto: https`).
- `docker compose` reads the repo `.env`; the staging origin must be listed in
  the OAuth client's authorized JavaScript origins if browser-side Google APIs
  are used.
- Every `/api/*` data route requires a session cookie and household membership
  (`requireUser` / `requireHousehold`); only `/api/health`, `/api/auth/*`,
  `/auth/google/callback`, and `GET /api/invites/:token` are open.
- `docker-compose.yml` binds port 3000 on the host and has no bundled Postgres.
