# Assignment 019E.2 Playback Runtime

## Ownership and lifecycle

`PlaybackProvider` is mounted in the root layout beside the retained legacy `PlayerProvider`. Its controller is created without browser APIs and provides stable `getSnapshot`, `getServerSnapshot`, and `subscribe` functions for `useSyncExternalStore`. The server and initial hydration snapshots are the same immutable idle snapshot.

The provider creates one `HTMLAudioElement`, adapter, and engine inside an effect. Cleanup disposes the engine and adapter and detaches the runtime. This makes Strict Mode effect replay create a fresh, cleaned-up runtime rather than sharing a module singleton; the root layout keeps the active runtime mounted through client navigation. Storage access is client-only and guarded, and restore clears the source and pauses without calling play.

The existing `PlayerProvider`, `gd:builder:queue`, builder draft keys, and their data formats are unchanged. Legacy queue entries are neither read by the new runtime nor converted into identity queue entries. The old queue remains visible and editable, but its inline audio controls have been removed with an explicit temporary-unavailability notice.

## Source authorization

The production engine receives no source resolver or policy, so its existing deny-by-default behavior remains in force. Only a development build dynamically loads the synthetic tone source module. That module creates three short PCM WAV Blob URLs in memory and authorizes only those exact URLs paired with the three synthetic track identities. It makes no network requests and reads no legacy queue URLs. Blob URLs are revoked when the effect runtime is disposed.

## Native event identity

Each assigned source receives a captured entry/session identity. The adapter binds listeners to that identity and a monotonically increasing source generation, removes them on replacement, session invalidation, clear, and disposal, rejects events timestamped at or before the current listener binding, and checks `currentSrc` against the captured URL when the browser provides it. Events already delivered to the engine are also checked against the engine's active entry and media-session ID. Async event-handler promises are explicitly caught.

HTML media events do not carry the source or session that caused them. The timestamp cutoff is a best-effort transition guard for events timestamped before listener binding; it does not prove which source caused an event. Listener removal, captured generations, engine identity checks, and `currentSrc` filtering reject stale callbacks when the source differs or the captured callback is retained. A delayed old event delivered to the new listener with a post-rebind timestamp cannot be attributed conclusively, even if `currentSrc` now reports a different source. Events after a replay of the exact same URL, or while `currentSrc` is empty, have the same limitation. The browser API provides no source-generation token, so these cases cannot be guaranteed distinguishable.

At natural completion, browsers may emit `pause` before `ended`. When the element's `ended` flag is already true, the adapter treats that pause as a terminal side-effect and does not invalidate the current session; the following `ended` event remains eligible to advance the queue. Explicit user pause goes through `PlaybackEngine.pause()`, which invalidates the session and removes listeners, so a delayed `ended` cannot start another track. Development diagnostics log pause state (`ended`, `paused`, current time and duration), event forwarding/filtering, and post-handler engine state. To confirm browser ordering, inspect whether the pause diagnostic reports `ended: true`, whether `ended` is subsequently forwarded with the same session, and whether the engine reports the next active entry or an error.

## Manual browser verification

Automated browser testing is not configured in this repository. In a development browser, verify:

1. Open the development playback harness and load the three generated tones. Start playback and confirm the C, E, and G tones are distinguishable and advance automatically.
2. Exercise pause/resume, previous/next, seek, volume, mute, and queue reordering.
3. Navigate to Explore and return. Confirm the same track and position continue without a second player.
4. Refresh while playing. Confirm the queue/preferences restore in a paused state and playback does not start until explicitly requested.
5. In Builder Queue, confirm legacy items remain listed and removable, the temporary-unavailability notice appears, and no inline audio control is present. Confirm builder drafts remain available.
6. In a production build, confirm the development harness is absent and the production runtime cannot resolve a source without an independently authorized production resolver/policy.