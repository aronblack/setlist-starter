# Agent instructions

Read PROJECT.md before modifying the code. Follow its stack, security, accessibility, release scope and coding standards. Inspect implementation first; do not treat roadmap targets as existing features.

- Use strict TypeScript, single quotes, no semicolons, styled-components, pnpm and App Router.
- Keep changes focused on one approved phase; coordinate overlapping file ownership.
- Validate upstream data, treat access and recording rights as mandatory. Never invent Archive metadata.
- Never expose secrets or bypass RLS for ordinary user operations. Do not apply production migrations without approval.
- Run typecheck, lint, tests and production build with placeholder public environment values where appropriate; document what is unverified.
- Work on feature branches and draft pull requests; never merge to main or deploy production without explicit approval.
