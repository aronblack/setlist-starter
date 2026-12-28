# Assignment 020: Archive playback gates

Assignment 020 is incomplete. Production playback continues to deny all sources. A compatible MP3, an Archive access label, a collection name, or an opaque Studio track identity is not evidence of permission to stream.

## Evidence and approval required

Before enabling any recording category, obtain and document applicable, current permission from the relevant rights holders and Archive for direct browser streaming in this application. Record the scope, permitted recordings and use, source and verification date, expiration or revocation conditions, and the person responsible for approval. Obtain explicit owner approval for the category and its evidence. Do not treat a general enable flag, public access, stream-only metadata, or the existence of an Archive player as permission.

The implementation must bind each authorization decision to the exact recording and unique current track identity and deny missing, stale, conflicting, or out-of-scope evidence. It must independently reject restricted, private, ambiguous, malformed, missing, or changed item and file lineage. The current descriptive track identities are also used by Studio and do not establish safe original/derivative lineage; do not change their meaning or treat their presence as a playback grant.

Before any real audio request, independently review the policy and verify the actual Archive delivery behavior, including redirects, URL lifetime, path handling, and browser playback restrictions. The application cannot enforce the destination of redirects followed internally by an HTML media element merely by validating its initial URL. Any allowed delivery design must address that limitation without a media proxy, bypassing restrictions, or accepting arbitrary client URLs.

The repository links to the original Archive item. No locally inspected documentation establishes whether an official embedded player is available and permitted for these recordings or this application. Embedding is not implemented or represented as authorized; investigate official documentation and applicable rights before considering it.

## Consultation Foundation

`POST /api/playback/consult` accepts only a validated Archive recording identifier and the existing opaque descriptive track identity. The public endpoint never performs inspection, including when `ARCHIVE_PLAYBACK_CONSULTATION_MODE` is set to `inspect`. It denies authorization and returns only generic unavailability, never a media URL, filename, upstream error, or raw metadata. Nothing calls this endpoint automatically, and it is not connected to the player or Studio. Adding tracks remains independent of playback.

The disconnected internal inspection function uses the existing bounded Archive client and exact existing identity hash. A very narrow internal technical candidate requires a single explicitly non-private original MP3, an exact unique match, explicit public item metadata, and no unrecognized item or file attributes. This is intentionally too narrow for many real responses. It is not a rights or availability grant; other cases are unavailable or indeterminate. In particular, descriptive normalization does not prove general derivative lineage or permission, and public access or a compatible format cannot authorize playback. Metadata size, file count and filename length are bounded. Tests use synthetic data only.

The endpoint limits body bytes and reading time and applies a process-local request limit. This limit is not shared across instances, can reset on restart, and does not provide reliable distributed abuse protection; it can also throttle unrelated users sharing an instance. Public inspection is hard-disabled and cannot be enabled by configuration. Any future exposure requires independently reviewed deployment-wide abuse protection and capacity controls. The internal client's upstream timeout, response size limit, retry bounds, redirect rejection, and no-store behavior remain in effect.

After a media error, rejected play, or pause, the player discards its resolved source. A later explicit play resolves again at the saved position; errors do not trigger automatic retries. Queue navigation remains available, but playback is unavailable for Archive entries. The development resolver and policy permit only generated Blob tones; the production resolver and engine policy deny all sources. Display gating is not authorization. A pause inconsistent with the element's current state is ignored, but native event guards cannot reliably attribute every delayed event to an earlier session when the same source is rebound. No Archive playback authorization, direct URL, live playback, or detail-page play action has been added.

## Validation and review

Run the following locally with the project's required public build configuration supplied by the operator. Do not use real credentials in logs or source files.

```sh
pnpm exec vitest run tests/playback-consultation.test.ts tests/playback-controls.test.tsx tests/persistent-player.test.tsx tests/playback-runtime.test.ts tests/player-core.test.ts
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

These commands were not run for this change. Obtain an independent review and owner approval before continuing with a rights-aware implementation or enabling any real streaming. No live Archive request or real audio request was made for this assignment. Official embed availability and permission remain unestablished.