# Agent instructions

Read PROJECT.md before modifying the code. Follow its stack, security, accessibility, release scope and coding standards. Inspect implementation first; do not treat roadmap targets as existing features.

- Use strict TypeScript, single quotes, no semicolons, styled-components, pnpm and App Router.
- Keep changes focused on one approved phase; coordinate overlapping file ownership.
- Validate upstream data, treat access and recording rights as mandatory. Never invent Archive metadata.
- Never expose secrets or bypass RLS for ordinary user operations. Do not apply production migrations without approval.
- Run typecheck, lint, tests and production build with placeholder public environment values where appropriate; document what is unverified.
- Work on feature branches and draft pull requests; never merge to main or deploy production without explicit approval.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
