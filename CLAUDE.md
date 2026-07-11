# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

SOMA is a savings-group / small-loan cooperative management app ("caja de ahorro comunitaria"): groups, members, monthly fees (aportes), loans, extra activities, payment vouchers, and WhatsApp-based notifications.

Monorepo with two independent apps that deploy separately:
- `backend/` — NestJS (TypeScript), raw SQL via `pg` (no ORM), PostgreSQL.
- `frontend/` — Next.js 16 App Router (TypeScript), Tailwind CSS v4.

## Commands

Run from repo root:
```bash
npm run install:all   # installs root + frontend + backend
npm run dev           # runs frontend (next dev) and backend (nest start --watch) concurrently
```

Backend (`cd backend`):
```bash
npm run start:dev       # nest start --watch
npm run build            # nest build
npm run lint             # eslint --fix
npm test                 # jest (all tests)
npx jest path/to/file.spec.ts        # single test file
npx jest -t "test name"              # single test by name
npm run test:e2e         # jest -c test/jest-e2e.json
npm run migrate:create -- some-name  # new migration in backend/migrations (-j ts)
npm run migrate:up        # apply pending migrations
npm run migrate:down      # revert last migration
```

Frontend (`cd frontend`):
```bash
npm run dev    # next dev
npm run build  # next build (runs scripts/clear-next-cache.js first via `prebuild`)
npm run lint   # eslint
```

There is no frontend test runner configured.

## Deployment

No manual deploy scripts, no PM2, no custom webhook. Dokploy (self-hosted PaaS on Docker Swarm) watches the `dev` branch via its own GitHub App integration and rebuilds `backend` and `frontend` as separate services automatically on push:
```bash
git push origin dev
```
Migrations are **not** run automatically on deploy — after adding a migration, apply it manually (`npm run migrate:up` against the production DB, or equivalent raw SQL) once the new code is live. Several existing migrations in `backend/migrations/` were applied by hand via `psql` rather than through `node-pg-migrate`, so the `pgmigrations` tracking table is not a complete record of schema history — check the actual table/column state in the DB when in doubt, not just the migrations folder.

**In practice, the production backend container cannot run `npm run migrate:up` directly** — it has no `ts-node` registered for loading `.ts` migration files (`node-pg-migrate` fails with `ERR_UNKNOWN_FILE_EXTENSION` on `.ts`). The working pattern used for every migration so far: apply the migration's SQL by hand via `psql` inside the `postgres-copy-online-program-arl6f2` container (wrapped in a transaction), then manually `INSERT INTO pgmigrations (name, run_on) VALUES ('<migration-filename-without-extension>', NOW())` so the tracking table stays consistent with what node-pg-migrate would have recorded.

## Backend architecture

**Modules** (`backend/src/*/`, one NestJS module each): `auth`, `groups`, `charges` (fees, payments, vouchers), `loans`, `extra-activities`, `notifications` (WhatsApp automation), `humanization` (WhatsApp auto-reply text generation + a send queue, see below), `receipts` (WhatsApp receipt-intake pipeline: webhook → shadow-mode → auto-apply → admin review, see below), `events` (read-only monthly activity feed for a group, merges vouchers/notification_logs/voucher_deletions — doesn't recompute anything itself), `time` (simulated clock).

**No ORM.** `DatabaseService` (`backend/src/database.service.ts`) wraps a `pg.Pool`; every service writes raw SQL via `this.db.query(...)`. There's no schema-file source of truth beyond the migrations directory plus whatever was patched in by hand — read the actual DB schema (`\d tablename`) when you need ground truth.

**Global `ValidationPipe`** in `main.ts` is `{ whitelist: true, forbidNonWhitelisted: true, transform: true }`. Any DTO class used as a controller `@Body()` type **must** have every property decorated with a `class-validator` decorator (even just `@IsOptional()`), or the whole request gets silently rejected with "property X should not exist" — this has been the root cause of more than one "the button doesn't work" bug in this codebase. Plain object/`any` body types skip validation entirely and are a common workaround, but prefer a properly decorated DTO for anything non-trivial.

**Never reuse a bound SQL parameter both as a `SET column = $n` value and inside a `CASE WHEN $n = 'literal'` comparison in the same query.** Postgres infers a type for `$n` from the column assignment (e.g. `varchar`) and separately from the literal comparison (`text`), and when they don't reconcile it throws `"inconsistent types deduced for parameter $n"` at query time — the query fails, but if it's inside a fire-and-forget callback (like a notification-queue completion handler) the error gets caught and logged silently, not surfaced. This exact bug shipped in five places at once (`notification_logs` UPDATEs in `notification-queue.service.ts`, `shadow-mode.service.ts` ×2, `auto-apply.service.ts`, `charges.service.ts`) and left WhatsApp sends stuck showing `status='queued'` forever even though the message had actually sent — see PRs #36-38. Give the comparison value its own parameter instead (e.g. bind a boolean/flag separately rather than re-comparing the same string parameter).

**Auth**: JWT (`@nestjs/jwt`), global guards `JwtAuthGuard` then `RolesGuard` (registered as `APP_GUARD` in `app.module.ts`, JwtAuthGuard runs first). Routes are protected by default; use `@Public()` (see `common/decorators/public.decorator.ts`) to opt out, `@Roles('admin')` / `@Roles('admin', 'user')` to restrict by role. There is one special-cased admin login in `auth.service.ts`: if the login identifier matches `process.env.ADMIN_USERNAME`, the password is checked with `bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH)` and, on match, issues a JWT with `{ sub: 'admin', role: 'admin' }` — this admin is **not** a row in `users`, so anything that looks up the acting user by ID from the JWT `sub` needs to handle the literal string `'admin'` as a non-UUID special case.

**Simulated clock (`TimeService`, `backend/src/time/`)**: the app supports admin-configurable time travel ("Reloj Global") for testing billing cycles, persisted in `system_config`. **Real-world side effects (WhatsApp sends, cron gating) must never read from `TimeService`** — they compute "now" independently via real `Date.now()` / `Intl.DateTimeFormat` in `America/Guayaquil` (see `ecuadorParts()` in `notification-automation.service.ts`), specifically so that simulating time for one admin's testing can't accidentally trigger real notifications. Pure audit/log timestamps (e.g. `voucher_deletions.deleted_at`, `member_settlements.settled_at`, `member_action_log.performed_at`) also always use real `NOW()`, never the simulated clock — they record when the action truly happened, not the simulated business date. When adding a new time-sensitive feature, decide explicitly which clock it should use and follow that existing split.

**Notifications module** (`backend/src/notifications/`) is the most involved piece:
- `notification-automation.service.ts` runs a daily `@Cron` (9am `America/Guayaquil`) plus on-demand runs ("Ejecutar ahora" / test mode from the UI). `resolveMessages()` is the pure computation (candidates → per-recipient message, no DB writes) shared by the real send path (`evaluateGroup`, which persists to `notification_logs` and enqueues) and the dry-run preview path (`previewGroup`, read-only). A member with `group_members.status = 'suspended'` (see Suspension panel below) is excluded from candidates entirely — suspended members generate no notifications.
- Fine calculation (`fine-utils.ts`) is intentionally duplicated in the frontend (`frontend/src/utils/financialUtils.ts`) so the admin UI can show a live-computed fine preview without a round-trip. Keep both in sync when changing fine formulas — `fine_amount` stored on a charge is only populated once a charge is actually paid, so pending charges' fines must always be computed live from `due_date` + config, never read from the column. A charge with `charges.interest_waived = true` (Suspension panel) should be treated as having no fine base on its waived portion — new fine computations should check this flag.
- Members can have a `family_head_id` (in `group_members`) redirecting a dependent's notifications to another member's phone, gated by a separate `notification_mode` (`own`/`head_only`/`both`) — the head relationship existing does **not** by itself imply redirection (it's also used independently for loan grouping).
- `notification-queue.service.ts` is a single in-process FIFO queue with randomized delays (20–90s) and a daily send cap, meant to look human to WhatsApp's anti-spam detection. It has no persistence: a redeploy while messages are queued drops them (their `notification_logs` rows stay stuck at `queued` forever). Check the queue is empty before deploying if you've just triggered sends.
- `message-builder.ts` generates the actual WhatsApp text (phrase pools + seeded variant selection so repeated messages to the same person don't read identically).

**Receipts module** (`backend/src/receipts/`, ~3100 lines incl. specs) is the WhatsApp payment-receipt autonomy pipeline — separate from `notifications` (which sends reminders) and from `humanization` (which replies to cédula-verification texts). The flow: n8n forwards an incoming WhatsApp receipt photo to `POST /webhooks/whatsapp-receipt` (`@Public()`, `receipts-webhook.controller.ts`, guarded by a shared secret header checked against `process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET`, not JWT — same reasoning as `humanization`'s public endpoints, but with a secret because this path writes real data); a sibling webhook `POST /webhooks/whatsapp-text` (`receipts-text-webhook.controller.ts`) captures WhatsApp *text* messages sent separately from the receipt image, used as hints for which dependent/charge the payment belongs to (`context-text.ts`, `dependent-mention.ts`, `payment-text-hints.ts`).
- `phone-resolution.service.ts` matches the sender's WhatsApp number against `users.telefono` (including `family_head_id` dependents). **Two accounts in the same group sharing one phone number (e.g. a family with a single cell phone) must be collapsed into a single `PhoneMatch`** (a chosen primary + candidate dependents) rather than reported as ambiguous — real ambiguity is reserved for the same phone appearing across *different* groups. Getting this wrong makes the receipt invisible everywhere: `ShadowModeService` only auto-processes an exact single match, and the admin review screens filter on `phone_match_count = 1` (fixed in PRs #36/#38 — watch for this if adding any new phone-lookup path).
- `shadow-mode.service.ts` runs the full pipeline (OCR → parse → phone resolution → proposed allocation) for every ingested receipt but only records the outcome in `shadow_voucher_decisions`, never writes to `charges`/`vouchers` and never sends WhatsApp — used to measure automation accuracy before trusting it with real money. **The `shadow_voucher_decisions` row must be inserted *before* calling `AutoApplyService.tryApply()`**: `tryApply()` fires `ChargesService.notifyReceiptStatus()` in the background (not awaited) as soon as it confirms a voucher, and that background call resolves the sender's identity by reading `shadow_voucher_decisions` by `intake_id` — if the row isn't there yet, it silently concludes "no clear identity" and skips notifying, with no error (fixed in PR #38 after a real payment auto-applied but never notified the member).
- `auto-apply.service.ts` is the real-money gate: several concrete criteria (exact-match strategy, transaction ID present, date in range, daily cap, no duplicate receipt, etc.) must all pass, and it takes a Postgres advisory lock per candidate user before re-deriving the allocation inside its own transaction — it never trusts shadow-mode's precomputed result for the actual write.
- `multi-user-allocation.ts` splits a single receipt across multiple candidate users (sender + dependents) when text hints implicate more than one person.
- `receipt-review.controller.ts`/`.service.ts` back the admin "Revisar Pagos" screens, comparing shadow-mode decisions against real outcomes and listing pending receipts with their parsed fields.

**Humanization module** (`backend/src/humanization/`) generates humanized reply text for the n8n cédula-verification flow (`GET /humanization/verification`, `@Public()`) — see the Infrastructure section below for the full flow. It is **not** purely text-generation: it also owns `message-queue.service.ts` (`MessageQueueService`), a send-with-randomized-delay queue that calls `WhatsAppService.sendText(...)` directly, and `auth.service.ts` uses it to send verification/password-recovery WhatsApp messages (`messageQueue.enqueue(user.telefono, humanResponse.text)`). Don't assume this module only produces text and never sends — that's true for the n8n-driven verification-reply path (n8n itself sends the reply), but not for the auth-triggered recovery path, which sends from inside this module.

**Charges/vouchers** (`charges.service.ts`, ~2200 lines — the largest file in the backend) handles fee generation, payment recording, voucher allocation/reversal, and (as of the Suspension panel, see below) member suspension actions with undo support. Because `paid_amount` is accumulated via repeated floating-point addition across partial payments, comparisons against the full amount (`paid_amount >= amount`) are done through a `roundCents()` helper rather than raw float comparison — apply the same rounding when adding new payment-accumulation logic here.

## Suspension panel (`admin/groups/[slug]?tab=suspension`)

Lets an admin wind down a member who can no longer sustain their obligations, without deleting their history or corrupting group-wide financial totals. Backend logic lives mostly in `charges.service.ts` and `loans.service.ts`; frontend in `components/admin/groups/[slug]/SuspensionTab.tsx`.

- **Suspend/reactivate** (`groups.service.ts setMemberSuspension`, `POST /groups/:id/members/:userId/suspension`): sets `group_members.status` (`active`/`suspended`) + `suspended_at`/`suspended_reason`. A suspended member is excluded from fee generation (`frontend/src/app/api/admin/groups/[slug]/fees/route.ts` filters `memberIds` against `status='suspended'` before generating — this Next.js route is not a thin proxy, it contains real fee-generation logic including config merging and per-loan interest-charge creation, unlike most `api/` routes) and from `notification-automation.service.ts`'s candidate list.
- **Delete pending fees** (`charges.service.ts deletePendingFeesForMember`): hard-deletes `type='fee'` charges in `pending`/`partial` status that have no `voucher_allocations` (charges with a real payment attached are skipped and reported, never force-deleted — same rule as `deleteCharge`).
- **Waive loan interest** (`loans.service.ts waiveLoanInterest`): rewrites future `loan_payment` charges' `amount` down to capital-only and sets `charges.interest_waived = true`. Because loan interest isn't its own charge (a `loan_payment` charge's `amount` is `capital_per_month + interest_per_month` combined), the three queries that recompute interest from the loan record (`getGlobalCollections`, `getMonthlyMetrics`'s billed/projected queries, `getInterestDistribution`'s pending-interest query, all in `charges.service.ts`) check `interest_waived` and zero out interest for those charges — but only for *pending/future* interest; already-collected interest (past `voucher_allocations`) is untouched, since that money was genuinely collected before the waiver.
- **Settle savings against debt** (`charges.service.ts settleMemberSavings`): the delicate one. A member's "ahorro" (paid `fee`/`agasajo` charges) is money already counted as collected in `getGlobalCollections`/`getLiquidity` via `voucher_allocations`. Creating a *new* voucher to "pay" a debt with that same money would double-count it and inflate reported liquidity. Instead this **reassigns existing `voucher_allocations` rows** (splitting one if needed) from paid-off savings charges onto pending debt charges (oldest-first on both sides), so the group's total collected money never changes — it's purely reclassified. This can legitimately reopen a charge from a *previously closed month* back to `pending`/`partial`, retroactively changing that month's reported "recaudado" total in Aportes/Resumen — this is intentional, confirmed behavior, not a bug to fix if you see it.
- **Undo** (`member_action_log` table + `charges.service.ts undoMemberAction`, `GET/POST .../actions[/​:actionId/undo]`): all three mutating actions above write a snapshot (JSONB) of exactly what they changed before changing it. Undo re-validates that the current DB state still matches the snapshot's "after" state for every touched row before reverting anything — if the row changed since (e.g. a new payment landed on a charge that was waived/settled), the whole undo is rejected, all-or-nothing, with no partial reversal. This is the mechanism to know about before writing a new mutating action in this module: it needs its own snapshot capture + undo case in `undoMemberAction`, following the existing `delete_pending_fees` / `waive_interest` / `settle_savings` cases as the pattern.

Relevant tables (all new, see `backend/migrations/1784900000000_member-suspension.ts` onward): `group_members.status/suspended_at/suspended_reason`, `charges.interest_waived`, `member_settlements` (lightweight audit summary of each settlement), `member_action_log` (the detailed undo mechanism, generic across all three action types via its `action_type`/`snapshot` columns).

## Frontend architecture

Two role-scoped route trees under `frontend/src/app/`: `(user)/` (member-facing) and `admin/` (admin panel). The admin group detail page (`admin/groups/[slug]/page.tsx`) is a tab shell whose state and handlers all live in one large hook, `useGroupPageLogic.ts` (~1500 lines) — new admin group features generally mean adding state/handlers there and a new tab component under `components/admin/groups/[slug]/`, rather than colocating state in the tab itself. Some tabs (`GeneralSummaryTab.tsx`, `InterestDistributionTab.tsx`) instead fetch their own scoped data directly in a local `useEffect` rather than through the shared hook — both patterns are in active use; follow whichever the tab you're touching already uses, and prefer the shared-hook pattern for anything that needs to trigger a full group-wide refresh after a mutation (the Suspension tab does this for all of its handlers).

**API routes** under `frontend/src/app/api/` are thin proxies to the NestJS backend, not real API logic — they read the session cookie, forward to the backend with the JWT attached, and pass the response through. Use `backendFetch()` / `proxyJsonToBackend()` / `proxyToBackend()` from `frontend/src/lib/backendFetch.ts` rather than hand-rolling `fetch` + auth header in a new route; a proxy route that forgets to forward the actual request body (passing `{}` instead) is a real bug that has happened here and fails silently (the backend just sees an empty payload, no error). **Not every route follows this** — `frontend/src/app/api/admin/groups/[slug]/fees/route.ts` is a known exception with substantial fee-generation business logic embedded directly in the Next.js route (config merging, per-member/per-loan charge construction) instead of the backend; be aware of it if you're touching fee generation, and don't assume `charges.service.ts` is the only place that logic lives.

Auth session is a `soma_session` cookie (set in `app/api/auth/login/route.ts`) containing `{ role, id, name, token }` — `token` is the backend JWT. `frontend/middleware.ts` decodes (does not verify the signature of — the backend does that) this JWT purely to check expiry and gate `protectedRoutes`/`adminRoutes` with a redirect; it is not the source of truth for authorization, the backend still enforces roles independently on every request.

`getAvatarColor(firstName, lastName)` (defined in `useGroupPageLogic.ts`, passed down as a prop) is the shared deterministic per-person color used for avatar initials across all admin tabs (Préstamos, Aportes, Actividad Extra, Resumen, Notificaciones, Suspensión) — reuse it rather than inventing a new avatar treatment in a new tab. The same applies to displaying member names: raw `first_name`/`last_name` from the DB can have inconsistent casing/whitespace, so the established convention is to lowercase and apply Tailwind's `capitalize` class rather than trusting stored casing.

Voucher/receipt OCR (`ReceiptOCRModal.tsx`) uses `tesseract.js` client-side to pre-fill payment form fields from a photographed receipt; it's an assist, not a validation source — the actual charge/payment record is still created through the normal charges API.

## Infrastructure

Deployed on a self-hosted VPS via Dokploy (see Deployment above). Full operational details (service list, DB access, backups, WhatsApp re-linking steps) live in `GUIA_DE_TRABAJO.md`; actual credentials live in `SECRETS_VAULT.md` (gitignored, local-only) — never copy secrets from either into code or commits.

**Cédula verification flow** (what the `humanization` module's `GET /humanization/verification` endpoint serves): a member messages a fixed WhatsApp number ("Mi cédula es: XXXXXXXXXX") → Evolution API (self-hosted WhatsApp gateway) forwards it to an n8n workflow ("Verificación Humanizada SOMA") via webhook → n8n looks up the member in `SOMAdb`, calls this backend endpoint to generate a humanized reply, waits a randomized delay, and sends it back through Evolution API. This is a separate mechanism from the `notifications` module's outbound cron/queue and from the `receipts` module's inbound receipt pipeline — `humanization`'s `verification` endpoint only generates reply text for this specific inbound n8n-driven flow (n8n sends it, not the backend); the backend only sends directly from `humanization` for the unrelated auth-triggered recovery-code path (see Backend architecture above).
