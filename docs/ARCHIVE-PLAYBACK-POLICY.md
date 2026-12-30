# Archive playback policy

## User-provided evidence

The user supplied the following summary of written LMA answers:

> noncommercial direct HTML5 playback of publicly accessible audio approved; public soundboard MP3 derivatives approved; matrix follows LMA restrictions incl streaming-only; avoid abusive scraping; attribution appreciated; LMA unaware of additional GD approval needed for noncommercial/no ads.

This is the user's summary, not a quotation from the underlying correspondence, which is not present here. Its author, provenance, date, verification, duration, and revocation terms have not been independently established. The statement about additional Grateful Dead approval is limited to LMA's reported awareness; it is not confirmation from the band or other rights holders. LMA does not represent every rights holder. This evidence does not authorize commercial use or advertising, and does not override item or file restrictions.

## Current operation

The user has authorized proceeding on the basis of the supplied noncommercial evidence for audience, soundboard and matrix recordings. This is not independently verified correspondence or an assertion of rights beyond that evidence. No commercial use or advertising is authorized. The collection identity is evidence of scope; the application does not invent a recording category when it is absent.

Playback is attempted only after an interaction or queue transition. The resolver checks the GratefulDead collection, exact recording and opaque track identity, item restrictions and the selected MP3's privacy and restriction evidence. A public derivative can be selected independently of its original's privacy; a uniquely identified public MP3 need not have original lineage. Stream-only is not required for playback, and an item marked both `access-restricted-item` and `stream_only` may use an eligible streaming derivative. Missing optional flags do not automatically mean private. No HEAD check or per-track preflight is required; the browser handles delivery failures, including 401 and 403. Studio descriptions and queue entries are not grants. Do not offer downloads, bypass restrictions, scrape aggressively, or proxy media. Preserve attribution and the original Archive item link.

The existing Archive client uses bounded responses, timeouts, retries and no-store requests. Its bounded process-local metadata cache lasts at most ten seconds; revocations may take that long to be observed and do not interrupt a source already playing. Pause, error and subsequent track selection discard the resolved source and require another resolution. Sources are not written to the player snapshot or application logs. Items with additional restrictive, malformed or conflicting access evidence, or ambiguous identity, remain unavailable.

The captured Cornell fixture omits optional item-restriction and derivative-privacy flags and identifies the collection as stream-only. Its uniquely linked MP3 derivatives meet the resolver's current rules despite the private originals; the originals themselves are not selected. This captured metadata does not establish current availability, and live playback has not been verified.

The server constructs an encoded Archive URL; clients cannot supply media URLs. The client verifies the initial HTTPS Archive host and exact recording path. The adapter accepts reported HTTPS Archive subdomain delivery URLs, checks the assigned source and current media error, and ignores a known previous currentSrc until a new currentSrc is observed. Browser redirects occur before an event can be checked and cannot be constrained by the adapter. Native events with indistinguishable current state, including some same-URL and delayed events, cannot always be attributed perfectly. Browser delivery and autoplay behavior remain unverified; a blocked play exposes the persistent player's Play retry control, but another gesture does not guarantee playback.

Production consultations require the existing Redis configuration and use an atomic shared 600-request window per minute and at most 16 concurrent 45-second leases; unavailable, slow, or unexpected Redis responses deny the request. The server limits each process to four concurrent resolutions and aborts resolution after 25 seconds. The lease expires after crashes or release failure. Redis script compatibility, cross-instance operation, clock behavior, capacity, and operational monitoring require deployment verification. A shared limit can still throttle other users under load; no client headers are trusted. Development and test use only a process-local 120-request window and four concurrent resolutions and do not provide deployment-wide protection. Play All queues up to 500 unique track identities, and each track is resolved when played.

## Validation and review

No live Archive metadata, delivery, browser playback, or real audio was checked for this implementation. Run the deterministic checks and build manually with the operator's required public build configuration:

```sh
pnpm exec vitest run tests/archive-playback-resolution.test.ts tests/archive-playback-client.test.ts tests/playback-consultation.test.ts tests/archive-show-page.test.tsx tests/playback-controls.test.tsx tests/persistent-player.test.tsx tests/playback-runtime.test.ts tests/player-core.test.ts
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```