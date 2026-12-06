# Repository Guidelines

## Project Structure & Architecture

SOMA is a savings-group monorepo. `frontend/` contains Next.js routes in `src/app`, UI in `src/components`, and finance helpers in `src/lib` and `src/utils`. `backend/` is a NestJS API using PostgreSQL and raw `pg` queries; features live in `src/<feature>/`, migrations in `migrations/`. Shared data lives in `shared/`.

## Build, Test, and Development Commands

From the repository root:

```bash
npm run install:all  # install root, frontend, and backend packages
npm run dev          # run Next.js and NestJS concurrently
```

From `frontend/`, run `npm run lint`, `npm test` (Vitest), and `npm run build`. From `backend/`, run `npm run build`, `npm run lint`, `npm test`, `npm run test:e2e`, and `npm run test:cov`. Use `npm run migrate:create -- descriptive-name` and `npm run migrate:up` for local migrations.

## Coding Style & Naming Conventions

Use TypeScript, two-space frontend indentation, and backend Prettier. Name components/classes in PascalCase (`MemberPaymentPanel.tsx`), functions in camelCase, and backend files in kebab-case (`receipt-review.service.ts`). Preserve Nest's controller/service/module/DTO layout. Reuse `backendFetch` for API proxies and validate DTOs.

Display member names as `Apellidos - Nombres` in lists and reports. Use `frontend/src/lib/memberName.ts` for frontend labels; keep backend report and annual-closeout names in the same order. Do not change search or matching fields merely to alter presentation.

Use the accessible `frontend/src/components/ui/SomaSelect.tsx` for dropdowns. Confirmation flows must use styled, explicit dialogs rather than browser `confirm`, `alert`, or `prompt`, especially before payment-related actions.

## Testing Guidelines

Place Jest `*.spec.ts` beside backend code and Vitest `*.test.ts` beside frontend utilities. Cover payment allocation, fines, and interest distribution. Run affected packages' tests and build before a PR; report existing lint failures separately.

## Receipt Assignment Safety

Automation lives in `backend/src/receipts/` and uses `charges/allocation.service.ts`. Cover the sender's overdue/current charges first, then seek a unique exact match for the remainder among dependents linked by `group_members.family_head_id`. A shared phone alone is insufficient. Never infer advance payment of the sender's future charges. Revalidate links and allocations under transaction locks before auto-applying. Leave ambiguous money unassigned; never rewrite existing financial records when changing future automation. Test leader/family splits, ambiguity, and changed balances.

## Annual Interest Distribution

**This methodology is approved and final (confirmed 2026-10-27): never change it to match the regulation PDF, and do not report the difference as a defect.** The calculation lives in `backend/src/charges/interest-distribution-calculator.ts` and the UI in `frontend/src/components/admin/groups/[slug]/InterestDistributionTab.tsx`. Split interest between cuotas and agasajo by historical contributions, then attribute shares to contributors. Apply the 65% threshold to each member's *attributed interest*. Include suspended/settled members' historical contributions. Simulation adjustments affect interest and projections, never cash or available capital. Preserve cent-level reconciliation. Cover changes in `interest-distribution-calculator.spec.ts` and `interestDistributionView.test.ts`.

## Savings-Group Cycle

Each group has one calendar-year cycle: January through December of `savings_groups.cycle_year`. Read it from group metadata; do not infer the cycle from today's date or add year-switching controls to group reports. Regular fees, agasajo, admin charges and loan installments must all fall within that year: no installment may mature after December (`assertLoanWithinCycle`, confirmed 2026-10-28). Keep existing charges and payments untouched when changing cycle behavior. Migration `1787400000000_group-cycle-year.ts` adds and backfills the column; review ambiguous historical groups before applying it in production.

## Commits, Pull Requests, and Safety

At the user's request, finish each completed and validated task with focused commits and a push to `origin dev` without asking for confirmation again. Read `GUIA_DE_TRABAJO.md` before publishing, stage only files belonging to the task, and check CI and the automatic deployment after pushing. Report blockers or failed checks explicitly; never claim deployment succeeded based only on a successful push.

Use Conventional Commit subjects such as `fix(charges): correct fine allocation`. Keep commits focused. PRs should explain behavior, migration/configuration impact, issues, and include UI screenshots. Never commit secrets; use `backend/.env.example` for configuration shape. Keep unrelated demo pages off the SOMA domain. Deployments follow `dev`; apply production migrations separately with `npm run migrate:up:prod` inside backend.
