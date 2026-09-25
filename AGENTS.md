# Repository Guidelines

## Project Structure & Architecture

SOMA is a savings-group and loan-management monorepo. `frontend/` contains the Next.js App Router: routes in `src/app`, UI in `src/components`, finance helpers in `src/lib` and `src/utils`. `backend/` is a NestJS API using PostgreSQL and raw `pg` queries; features live in `src/<feature>/` and schema changes in `migrations/`. Shared static data lives in `shared/`.

## Build, Test, and Development Commands

From the repository root:

```bash
npm run install:all  # install root, frontend, and backend packages
npm run dev          # run Next.js and NestJS concurrently
```

From `frontend/`, run `npm run lint`, `npm test` (Vitest), and `npm run build`. From `backend/`, run `npm run build`, `npm run lint`, `npm test`, `npm run test:e2e`, and `npm run test:cov`. Create/apply local migrations with `npm run migrate:create -- descriptive-name` and `npm run migrate:up`.

## Coding Style & Naming Conventions

Use TypeScript, two-space frontend indentation, and backend Prettier formatting. Name components/classes in PascalCase (`MemberPaymentPanel.tsx`), functions in camelCase, and backend feature files in kebab-case (`receipt-review.service.ts`). Preserve Nest's controller/service/module/DTO layout. Reuse `backendFetch` for API proxies and validate all controller DTO properties.

## Testing Guidelines

Place Jest `*.spec.ts` beside backend code and Vitest `*.test.ts` beside frontend utilities. Cover payment allocation, fines, and interest distribution. Run affected packages' lint, tests, and build before a PR.

## Annual Interest Distribution

The calculation lives in `backend/src/charges/interest-distribution-calculator.ts`, reporting in `charges-reports.service.ts`, and UI in `frontend/src/components/admin/groups/[slug]/InterestDistributionTab.tsx`. Split annual interest between cuotas and agasajo by historical contributions, then attribute each share to contributors. Apply the 65% threshold to each member's *attributed interest*. Include suspended/settled members' historical contributions even if reclaimable savings are zero. Simulation adjustments affect interest and projections, never cash or available capital. Preserve cent-level reconciliation and fallback behavior. Cover changes in `interest-distribution-calculator.spec.ts` and `interestDistributionView.test.ts`.

## Commits, Pull Requests, and Safety

Use Conventional Commit-style subjects seen in history, for example `feat: add personal category budgets` or `fix(charges): correct fine allocation`. Keep commits focused. PRs should explain behavior changes, identify migrations/configuration impact, link related issues, and include screenshots for UI changes. Never commit secrets: use `backend/.env.example` for configuration shape. Deployments follow `dev`; production migrations must be applied separately with `npm run migrate:up:prod` inside the backend container.
