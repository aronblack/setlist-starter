# Assignment 019E.2 Playback Runtime

## Ownership and lifecycle

`PlaybackProvider` is mounted in the root layout beside the retained legacy `PlayerProvider`. Its controller is created without browser APIs and provides stable `getSnapshot`, `getServerSnapshot`, and `subscribe` functions for `useSyncExternalStore`. The server and initial hydration snapshots are the same immutable idle snapshot.

The provider creates one `HTMLAudioElement`, adapter, and engine inside an effect. Cleanup disposes the engine and adapter and detaches the runtime. This makes Strict Mode effect replay create a fresh, cleaned-up runtime rather than sharing a module singleton; the root layout keeps the active runtime mounted through client navigation. Storage access is client-only and guarded, and restore clears the source and pauses without calling play.

The existing `PlayerProvider`, `gd:builder:queue`, builder draft keys, and their data formats are unchanged. Legacy queue entries are neither read by the new runtime nor converted into identity queue entries. The old queue remains visible and editable, but its inline audio controls have been removed with an explicit temporary-unavailability notice.

## Source authorization

The production engine receives no source resolver or policy, so its existing deny-by-default behavior remains in force. Only a development build dynamically loads the synthetic tone source module. That module creates three short PCM WAV Blob URLs in memory and authorizes only those exact URLs paired with the three synthetic track identities. It makes no network requests and reads no legacy queue URLs. Blob URLs are revoked when the effect runtime is disposed.

## Native event identity

Each assigned source receives a captured entry/session identity. The adapter binds listeners to that identity and a monotonically increasing source generation, removes them on replacement, session invalidation, clear, and disposal, rejects events timestamped before the current listener binding, and checks `currentSrc` against the captured URL when the browser provides it. Equal timestamps are accepted because browser clock precision may make a legitimate new event indistinguishable from binding time. Events already delivered to the engine are also checked against the engine's active entry and media-session ID. Async event-handler promises are explicitly caught.

HTML media events do not carry the source or session that caused them. The timestamp cutoff is a best-effort transition guard for events timestamped before listener binding; it does not prove which source caused an event. Listener removal, captured generations, engine identity checks, and `currentSrc` filtering reject stale callbacks when the source differs or the captured callback is retained. A delayed old event delivered to the new listener with an equal or post-rebind timestamp cannot be attributed conclusively, even if `currentSrc` now reports a different source. Events after a replay of the exact same URL, or while `currentSrc` is empty, have the same limitation. The browser API provides no source-generation token, so these cases cannot be guaranteed distinguishable.

## Queue completion restore

Version 1 snapshots optionally record explicit queue completion. Older snapshots and separately paused-at-end entries restore paused; a marked completed queue restores visibly ended with no source and no autoplay. Play replays its first entry, while seeking first clears completion and play resumes the active entry at the requested position. Missing or invalid storage still follows the existing fallback, and source authorization remains deny by default. Older application versions may ignore the optional marker and restore a completed queue paused.

At natural completion, browsers may emit `pause` before `ended`. When the element's `ended` flag is already true, the adapter treats that pause as a terminal side-effect and does not invalidate the current session; the following `ended` event remains eligible to advance the queue. Explicit user pause goes through `PlaybackEngine.pause()`, which invalidates the session and removes listeners, so a delayed `ended` cannot start another track. Development diagnostics log pause state (`ended`, `paused`, current time and duration), event forwarding/filtering, and post-handler engine state. To confirm browser ordering, inspect whether the pause diagnostic reports `ended: true`, whether `ended` is subsequently forwarded with the same session, and whether the engine reports the next active entry or an error.

## Manual browser verification

Automated browser testing is not configured in this repository. In a development browser, verify:

1. Open the development playback harness and load the three generated tones. Start playback and confirm the C, E, and G tones are distinguishable and advance automatically.
2. Exercise pause/resume, previous/next, seek, volume, mute, and queue reordering.
3. Navigate to Explore and return. Confirm the same track and position continue without a second player.
4. Refresh while playing. Confirm the queue/preferences restore in a paused state and playback does not start until explicitly requested.
5. In Builder Queue, confirm legacy items remain listed and removable, the temporary-unavailability notice appears, and no inline audio control is present. Confirm builder drafts remain available.
6. In a production build, confirm the development harness is absent and the production runtime cannot resolve a source without an independently authorized production resolver/policy.
7. Complete the queue and refresh. Confirm the player shows queue ended without starting audio, and play replays the first entry. Repeat and seek before play; confirm the active entry resumes at the requested position. Separately pause at the end, refresh, and confirm it remains paused on that entry.
8. On a short desktop landscape viewport, confirm the expanded panel stays above the dock and scrolls, including with a wrapped dock or top safe area. Escape closes it when focus is in the panel or on any dock control, but not when focus is elsewhere on the page.
9. Remove the final queue entry while expanded and confirm focus reaches the close control. Resize between mobile and desktop while expanded, then close; confirm modal focus and focus restoration remain usable. Check playback status and queue-change announcements with a screen reader.