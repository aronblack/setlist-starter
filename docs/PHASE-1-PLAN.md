# Phase 1 — Reliable Archive.org concert browser

**Status:** proposed implementation plan after Phase 0 audit. Keep changes narrowly scoped; review before implementation or production deployment.

## Objective

An anonymous visitor can browse or search real Grateful Dead recordings, open a recording detail page, see ordered deduplicated track metadata and play an eligible individual track. The UI distinguishes valid empty results, service errors, and unavailable recordings. The existing global-player prototype is not part of this milestone; continuous concert/setlist playback is Phase 2.

## Work packages and boundaries

| Package | Expected files/areas | Approach |
| --- | --- | --- |
| Typed Archive adapter | `lib/archive/` (new small integration module), shared types, `app/api/search/route.ts` | One Advanced Search request per query/page; validated query/year/date/page/identifier, encoded parameters, stable sort and response validation. Use explicit metadata-only search; no sequential metadata scan. Start with confirmed Advanced Search behavior, do not switch APIs without comparing real responses. |
| Metadata and tracks | Adapter, `app/api/item/route.ts` | Normalize singleton/array metadata and dates, preserve original names and IDs, parse durations and disc/order, group audio derivatives using credible original/filename relationship and track identity. Prefer an eligible browser-compatible format; preserve composite files as a single track. |
| Availability and policy | Adapter, detail page | Treat restricted, private, missing and unverified streams conservatively; do not offer downloadable files or workarounds. Only generate approved streaming URLs from validated Archive metadata. Preserve original recording attribution (taper/source/lineage when available) and item link. |
| Cache and failures | `lib/cache/` or existing `lib/kv.ts` | Versioned keys and TTLs (~24 hours search and up to seven days metadata). Shorter freshness or revalidation for availability. Optional/fail-open Redis reads/writes; bounded timeout and retry/backoff for transient upstream failures; no successful cache entry for upstream errors. |
| Explore UI | `app/explore/page.tsx`, focused components | Browse latest/chronological catalog pages without text requirement; separate explicit year/date filters from item-level text, honest labels, accessible states and load-more controls. Abort or suppress stale responses; reset pagination when query/filter changes. |
| Recording UI | `app/shows/[year]/[date]/[identifier]/page.tsx` | Use same adapter/normalized result as item API; present canonical recording metadata, playable rows, duration and source information. Retain original route and native controls as interim playback; only offer queue actions for eligible tracks. |

Search is recording-level in Phase 1: results can contain multiple recordings of one historical concert, and recording-specific metadata may be incomplete. Reliable canonical show grouping, song performances/index, and venue catalog belong to Phase 5. A text search for “Scarlet Begonias” must not label an item as a confirmed performance until track metadata establishes that relationship.

### HTTP/API contract

- Preserve compatible `GET /api/search?q=…&page=…` and `GET /api/item?id=…` endpoints and aliases still used by existing callers; add explicit filters incrementally.
- Search success: normalized recording summaries, bounded pagination with nullable next page and count when provided upstream.
- Item success: normalized metadata, ordered tracks, eligibility/availability status, attribution. Unknown values stay unknown; do not derive a fictional track title or venue.
- Invalid input: HTTP 400; missing item: HTTP 404 if confirmed; upstream/cache-dependent errors: appropriate HTTP 502/503/504 or degraded-but-valid data from available healthy sources. Do not report “no concerts” after a network/parse error.
- Never place raw fetched metadata, user tokens or sensitive environment values in public error responses or debug payloads.
- Do not fetch arbitrary user-provided URLs or redirect to untrusted origins.

## Acceptance and test matrix

| Scenario | Expected result | Validation |
| --- | --- | --- |
| Browse without a search term | Actual Grateful Dead collection items, not fabricated fixtures in production | Deterministic adapter tests + live search smoke |
| Search Winterland/Cornell | Nonempty normalized recording results, identifiers link to existing route | Adapter fixture + live search smoke |
| Filter by 1977 | Explicit year/date constraint, not a substring match; returned dates comply or are clearly unknown as specified | Query construction and returned-record tests |
| Quotes, special symbols, invalid page/year/id | Valid encoding or controlled 400; no malformed/unbounded remote requests | Unit tests |
| Last and empty pages | Correct next-page behavior from upstream count; valid empty state | Fixture tests for fewer, exactly-full and zero rows |
| Archive non-200, invalid JSON, timeout | Error status and retry affordance, not false successful empty result | Mocked HTTP tests |
| Broken/unconfigured Redis | Search and item requests still work without cache if Archive is healthy | Mocked cache errors and hit/miss tests |
| MP3/Ogg/FLAC variants | Choose one eligible track per underlying source; retain original identity and ordering | Fixture test based on live metadata shape |
| Track durations and disc numbering | Correct order and parsed seconds for known input; unknown is null | Unit fixtures |
| Private, access-restricted and removed files | No unauthorized raw stream/download link; status and original item link when appropriate | Fixture tests for private/stream-only/restriction flags and error states |
| Composite tracks | File remains one composite track unless reliable boundaries exist | Fixture |
| Concert page and item endpoint | Consistent normalization; no independent divergent parser | Integration test |
| Play one eligible individual track | User-initiated native playback succeeds; failure reported; no audio download/mirroring | Browser smoke using verified eligible stream |
| Mobile and accessibility | Controls labelled; keyboard and touch interaction; loading/error states announced; no overflow | Browser viewport and manual keyboard checks |

Use sanitized, small deterministic fixtures and mock media behavior in automated tests. Keep live smoke tests explicitly opt-in; avoid bulk collection traversal or automated audio transfers. Live evidence from Phase 0 is in [PHASE-0-AUDIT.md](PHASE-0-AUDIT.md); an HTTP 200 metadata response is not a successful audio test.

## Exit criteria

1. The search and recording page pass the deterministic acceptance matrix.
2. A fresh, time-stamped live smoke confirms query/status/count and normalized recording metadata. At least one eligible individual track is validated in a real browser, or the milestone is marked incomplete with the blocker described.
3. Validate TypeScript, lint, relevant automated tests and production build using the repository's documented pnpm commands; no real secrets in fixtures or commits.
4. Confirm no public setlist routes were reintroduced without authorization; production/preview configuration and security migration state remain explicit gates.
5. Record any pending rights, playback compatibility, catalog coverage or infrastructure caveats. Stop before Phase 2 implementation and review the focused change.

**Estimated effort:** roughly 14–22 development hours (adapter/query 4–6, metadata/eligibility 4–6, cache/error behavior 2–3, UI integration and testing 4–7), assuming readily available representative metadata and an accessible browser. Significant rights/streaming-policy investigation or external service problems may extend this range.
