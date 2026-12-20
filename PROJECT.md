# Grateful Dead Setlist Builder

## Product
A fan-created, music-first web application for exploring Grateful Dead live recordings, assembling dream concerts from different dates and sources, listening continuously, and sharing original setlists. Internet Archive (IA) is the exclusive recording source. Browse/listen as a guest; require an account to persist, publish, favourite or collaborate. Keep hosting inexpensive and the architecture maintainable. Do not misrepresent fictional setlists as historical shows.

## Stack and engineering conventions
- Next.js App Router, React, strict TypeScript, styled-components, Supabase PostgreSQL/Auth/Realtime, Redis via Upstash, HTML5 Audio, Vercel, GitHub, pnpm. Target supported patched Next.js 16 + compatible React 19 and Node 24. Verify actual versions in package.json/lockfile.
- Single quotes, no semicolons, functional components, reusable types and hooks. Prefer Server Components except for interactivity. No Tailwind. Avoid unrelated refactors, unnecessary dependencies and new architecture without approval.
- Accessible WCAG 2.2 AA, responsive desktop/mobile, loading/empty/error states. Use an original dark, music-first design with subtle retro concert-poster accents; do not use unauthorized official logos or artwork.
- Run typecheck, lint, deterministic tests and production build before review. Vitest for units; Playwright for E2E as the project matures. Separate deterministic fixtures from limited live checks.

## Core features and acceptance
1. **Explore**: search and filter by date, year, decade, song, venue, city, state, recording source/type (soundboard/audience/matrix); sort and paginate. Group multiple recordings under a historical concert, with selectable source. Concert-level search alone does not guarantee song matches.
2. **Concert detail**: date, venue, location, available recordings, ordered tracks, taper, lineage, duration, attribution and source link. Preview a playable track, play a whole concert, add one/multiple tracks or entire concert to builder; favourite/share.
3. **Song and venue discovery**: canonical title, aliases, original titles, performance date, duration, type, source, venue/city and Archive identifier. Preview and add. Normalize titles without inventing data or discarding composite tracks. Venue pages and year views show relevant shows.
4. **Builder**: create/title/describe, add, remove, duplicate, replace and reorder tracks from any verified recording. Accessible up/down alternatives to drag-and-drop; optional Set 1, Set 2, Set 3, Encore or custom sections; optional segue markers, notes, total duration, guest drafts, autosave, persisted private drafts, duplicate, publish and share unique slug. No historical accuracy requirement.
5. **Player**: global persistent HTML5 Audio across navigation; play/pause/previous/next/seek/volume/mute, elapsed/remaining, queue, repeat/shuffle, now-playing mobile controls, upcoming track, recording/date/venue. Reliable single-element playback first; optional guarded preloading/crossfade. Preserve consecutive authentic transitions; do not promise gapless. Handle autoplay, buffering, failures, rapid changes, stale media events, timer/listener cleanup, mobile and consider Media Session API. Composite tracks remain intact unless reliable boundaries exist.
6. **Legendary shows**: verified availability only. Examples Cornell 1977-05-08, Veneta 1972-08-27, Englishtown 1977-09-03, Buffalo 1977-05-09, Winterland 1978-12-31, Hampton 1989-10-09, Nassau 1990-03-29. Explore, play where permitted, clone and replace tracks. Historical prominence is not proof of streaming rights.
7. **Accounts**: Supabase GitHub OAuth and email magic link, later Google/Apple; profile display name, picture, bio, favourite era, own/published/favourite setlists and concerts. Cookie-consistent client/server auth and protected server mutations.
8. **Sharing**: public /s/[slug] pages include creator, track details, listening if allowed, copy link, clone, SEO/social metadata. Private lists never accessible without permission. Default new drafts private.
9. **Collaboration** (later): invitations, owner/editor/viewer, realtime insert/remove/reorder, presence, concurrent-edit handling. Synchronized listening is distinct and deferred.
10. **Community** (later): discover, likes/favourites, follow, trending/recent/featured, comments, ratings, challenges, reporting/moderation. Smart discovery: random, history, tours, versions, related tracks/setlists, segue suggestions and verified-data recommendations (no invented performances).

## Archive integration and rights
- Collection: https://archive.org/details/GratefulDead
- Advanced Search: https://archive.org/advancedsearch.php; Scrape: https://archive.org/services/search/v1/scrape; Metadata: https://archive.org/metadata/{identifier}; attribution: https://archive.org/details/{identifier}.
- Verify upstream request, response schema, status and query encoding. Validate identifiers, bounded pagination, timeouts, retries with backoff and rate limits. Do not turn upstream failures into successful empty responses.
- Retrieve eligible metadata, classify format (e.g. VBR MP3), deduplicate derivatives by original track identity, parse durations, preserve disc/track order, original titles and attribution. Dates/venues may be uncertain. Never infer availability or song title indexing from concert metadata alone.
- Stream directly from IA **only when access and recording rights permit**. Respect private files, stream-only policies, access restrictions, removals and available formats. Do not mirror, host, proxy, download or bypass restrictions. Use official Archive player/original item when direct playback eligibility is uncertain. Review rights before launch.
- Shared typed archive service for detail/search/API; do not duplicate parsers.
- Redis optional, safe failure and versioned keys; initial TTL search 24h, recording/venue 7d, popular lists 15m, featured 24h; do not cache failed responses as successes.
- Persistent searchable catalog in PostgreSQL, ingest only relevant metadata. Bounded background batches, checkpoints, retries, rate limiting, idempotent upserts, reconciliation. Never import the whole archive or perform a full sync inside a Vercel request.

## Database model (target, not assumed implemented)
Inspect existing schema first. Incremental migrations only. Preserve data and avoid destructive replacements.
- profiles; venues (name/location); shows (date/venue/title); recordings (show, unique archive_identifier, type, taper, lineage, description, availability, last_synced_at); songs (canonical title/slug/aliases); performances (show/song/order/set); recording_tracks (recording, filename/original title, track order, duration, format, stream eligibility); recording_track_performances (many-to-many).
- setlists (owner/title/slug/description/visibility, timestamps/published_at); setlist_items (list, recording track, position, optional section/segue/notes/crossfade); setlist_collaborators (user/role); favourites.
- Preserve raw metadata and multiple recordings per show. No duplicate logical tracks per recording, but allow intentional duplicate entries in user lists. Use transactional insertion/reorder, stable IDs, constraints and concurrency handling.
- RLS for user data; scoped user clients, no service role for ordinary CRUD. Explicit owner/editor/viewer permissions; test direct REST access as well as APIs. Validate input and parent IDs; sanitize content, protect redirects, avoid arbitrary media URLs and sensitive logs.

## Route targets
Public: /, /explore, /shows, existing /shows/[year]/[date]/[identifier], /songs, /songs/[slug], /venues, /venues/[slug], /years/[year], /legendary-shows, /community, /s/[slug], /login, /auth/callback.
Authenticated: /builder/new, /builder/[id], /my-setlists, /favorites, /profile, /settings. Preserve existing routes until verified replacements; existing /builder/studio is a prototype.
Existing APIs: /api/search, /api/item, /api/setlists, /api/setlists/[id], /api/setlists/[id]/items, /api/setlists/[id]/items/[itemId]. Proposed: /api/songs, /api/songs/[id]/performances, /api/shows, /api/venues, /api/recordings/[id], /api/community/setlists, /api/setlists/[id]/duplicate, /publish, /reorder, /collaborators, /api/favorites, /api/health. Consistent typed validation/status/error messages.

## Visual experience
Desktop: left navigation, main content, optional queue/builder panel, global bottom player. Mobile: simple navigation, full width, compact dock and expandable now playing, touch-friendly controls. Homepage: search, build a dream show, legendary shows, history, decades, songs, venues, public sets, continue listening. Introduce real content progressively, no nonfunctional features masquerading as available.

## Deployment and secrets
Repository https://github.com/aronblack/setlist-starter; Vercel Next.js preset, pnpm build, default Next output, main production and automatic deployments. Preview branch/PR before merge. Required public variables NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY; optional cache KV_REST_API_URL and KV_REST_API_TOKEN; optional genuine admin SUPABASE_SERVICE_ROLE server-only. Never commit secrets; .env.local.example placeholders only. No admin key required for regular use. Do not expose production data from previews. No generated .next/node_modules in Git.

## Development roadmap (one phase at a time)
- **0 Stabilize:** audit repo and actual feature status, supported dependencies, build/TypeScript/lint/test baseline, reliable environment handling, containment of critical authorization bugs, documented migrations. Do not assume live deployment or database verified. Gate unsafe functionality until Phase 3.
- **1 Archive:** diagnose prior empty result (not yet established), validate real responses, fix search and metadata, normalized typed track eligibility, versioned cache, pagination, UI states and real show/track preview where eligible. Acceptance: real concert search and reliable eligible track playback.
- **2 Player:** persistent real queue and controls, continuous concert playback across navigation, error handling, mobile, optional crossfade after baseline. Acceptance: concert playback survives navigation.
- **3 Auth/security:** full consistent cookie auth, OAuth/magic link/logout/refresh, protected routes, direct RLS and API authorization tests, apply approved incremental migrations, reopen safely gated endpoints. Acceptance: owner can manage own data, unauthorized access denied.
- **4 Builder:** consolidate studio, real tracks, ordering, persistence, autosave, sections/segue/duration, duplicate and playback. Acceptance: create/save/reopen/edit/listen.
- **5 Catalog:** normalized tables/ingestion, song/venue/year search, indexes, recording grouping. Acceptance: verified performance variants.
- **6 Share/discover:** public share URLs, private visibility, playback/duplicate, SEO, legendary templates, favourites/community browse.
- **7 Collaboration:** invitations, roles, realtime presence and conflict handling.
- **8 Community/advanced:** recommendations, challenges, ratings, comments, moderation, history.
- **9 Launch:** security/accessibility/mobile/performance/SEO audits, monitoring, privacy/terms, recording rights, cost monitoring and production smoke.

MVP: search/open real concert, see and play eligible tracks/whole show, create a custom setlist combining recordings, reorder, continuous listening, account, save, publish and share. Advanced community features must not delay MVP.

## Test plan
Unit: query construction, metadata/duration/title normalization, derivative selection, track order, cache, queue, validation. Integration: archived fixtures, Redis outages, Supabase auth, CRUD, RLS, ordering conflicts. E2E: explore/open/play, authenticate, add/reorder/save/publish/share, private-list denial. Live Archive smoke separate; verify recording permissions before playback.

## Current status and constraints
Starter has partial archive search/detail, local studio, basic pages, unmounted/no-op player, legacy auth and CRUD prototypes, initial SQL. Historical empty response and missing tracks need root-cause treatment; historical service configuration is not proof of working deployment. See docs/PHASE-0-AUDIT.md and docs/PHASE-1-PLAN.md. Work in a feature branch/draft PR; no automatic merge to main. Review and approve each phase and any production migrations.

## AI agent instructions
Read this file and AGENTS.md before changes. Inspect actual code and dependencies; state objective, files, risks, plan and tests. Implement only approved scope, no unrelated refactoring, no destructive database work, no secrets, no RLS bypass and no fabricated archive data. Use focused changes suitable for PR review. Report commands/results, limitations and recommended next task. Ask before major architecture or scope changes.
