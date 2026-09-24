# Repository Guidelines

## Project Structure & Architecture

SOMA is a savings-group and small-loan management monorepo. `frontend/` is a Next.js 16 App Router application using TypeScript and Tailwind CSS; its source is in `frontend/src/app`, reusable UI in `frontend/src/components`, and finance helpers in `frontend/src/lib` and `frontend/src/utils`. `backend/` is a NestJS/TypeScript API backed by PostgreSQL and raw `pg` queries. Keep backend features in their module directory under `backend/src/<feature>/`; put schema changes in `backend/migrations/`. Shared static data lives in `shared/`.

## Build, Test, and Development Commands

From the repository root:

```bash
npm run install:all  # install all three package workspaces
npm run dev          # run Next.js and NestJS concurrently
```

From `frontend/`, use `npm run lint`, `npm test`, and `npm run build`. Frontend tests use Vitest. From `backend/`, use `npm run build`, `npm run lint`, `npm test`, `npm run test:e2e`, and `npm run test:cov`. Create and apply local migrations with `npm run migrate:create -- descriptive-name` and `npm run migrate:up`.

## Coding Style & Naming Conventions

Use TypeScript throughout. Follow existing formatting: two spaces in frontend files and Prettier formatting in backend files. Use PascalCase for React components/classes (`MemberPaymentPanel.tsx`), camelCase for functions and variables, and kebab-case for backend feature files (`receipt-review.service.ts`). Nest modules should retain the established `*.controller.ts`, `*.service.ts`, `*.module.ts`, and `dto/` layout. Reuse `backendFetch` helpers for frontend API proxies and add validated DTO properties for all Nest controller bodies.

## Testing Guidelines

Name backend tests `*.spec.ts` next to the code under test; use Jest. Name frontend unit tests `*.test.ts` beside pure utilities and use Vitest. Add or update tests for business rules, especially payment allocation and fine calculations; keep frontend and backend implementations aligned. Run the affected package's lint, tests, and build before opening a PR.

## Commits, Pull Requests, and Safety

Use Conventional Commit-style subjects seen in history, for example `feat: add personal category budgets` or `fix(charges): correct fine allocation`. Keep commits focused. PRs should explain behavior changes, identify migrations/configuration impact, link related issues, and include screenshots for UI changes. Never commit secrets: use `backend/.env.example` for configuration shape. Deployments follow `dev`; production migrations must be applied separately with `npm run migrate:up:prod` inside the backend container.
