# Grateful Dead Setlist Builder

A work-in-progress fan project for discovering live recordings and building custom concerts using permitted Internet Archive recordings.

## Development

Node 24 and the pnpm version pinned in package.json are required.

```bash
pnpm install --frozen-lockfile
cp .env.local.example .env.local
pnpm dev
```

Open http://localhost:3000. Authentication requires a configured Supabase project. Redis is optional; cache failures fall back to upstream. Never commit real credentials.

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Phase 0 status

Read [PROJECT.md](PROJECT.md), [AGENTS.md](AGENTS.md), [the audit](docs/PHASE-0-AUDIT.md) and [the Phase 1 plan](docs/PHASE-1-PLAN.md).

- Archive browsing and the local builder remain prototypes; global playback is not implemented.
- Setlist API reads and writes intentionally return HTTP 503 while database authorization and session handling are unverified. Do not treat this as an operational saved-setlist service.
- The new SQL containment migration protects ordinary clients from unsafe RLS paths once applied. Review and test it against a disposable Supabase project first. No production migration is included in deployment automation.
- Existing installations must back up their data, inspect policies and apply only the incremental migration after approval; do not rerun the baseline. Review existing public lists, since the old default was public.
- For a fresh disposable database only, first apply the starter schema at `supabase/sql/001_init.sql`, then the incremental migration and the rollback-only SQL test in `tests/security-sql.phase0.sql`. See comments in those files. Never run the fixture test in production.
- Configure the Supabase allowed callback URL at `/auth/callback` for each intended environment. OAuth and magic links still require real provider/session testing.
- Direct Archive playback eligibility and recording rights must be verified before release.
- Opaque track IDs are descriptive identifiers, not authorization or proof of playback eligibility. For tracks without uniquely validated original-file lineage, the fallback identity includes mutable metadata such as title and duration, so later Archive metadata changes can change the ID and leave saved draft references unresolved. No Archive playback resolver is integrated.

Work in branches and draft PRs; production main is not a testing environment.
