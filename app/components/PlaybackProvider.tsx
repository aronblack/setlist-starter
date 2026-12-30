'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPlaybackSelection, PlaybackController } from '@/lib/player/controller'
import { archiveSourcePolicy, archiveSourceResolver } from '@/lib/player/archive-source'
import { PlaybackEngine } from '@/lib/player/engine'
import { HtmlAudioAdapter } from '@/lib/player/html-audio-adapter'
import type { PlaybackStorage } from '@/lib/player/engine'
import type { PlaybackSourcePolicy, PlaybackSourceResolver, PlaybackState } from '@/lib/player/types'
import DevPlaybackHarness from './DevPlaybackHarness'
import PersistentPlayer from './PersistentPlayer'

const PlaybackControllerContext = createContext<PlaybackController | null>(null)

function browserStorage(): PlaybackStorage | null {
  if (typeof window === 'undefined') return null
  try {
    const storage = window.localStorage
    return {
      getItem: key => storage.getItem(key),
      setItem: (key, value) => storage.setItem(key, value)
    }
  } catch {
    return null
  }
}

export default function PlaybackProvider({ children }: { children: React.ReactNode }) {
  const [controller] = useState(() => new PlaybackController())

  useEffect(() => {
    let active = true
    let engine: PlaybackEngine | null = null
    let adapter: HtmlAudioAdapter | null = null
    let disposeDevelopmentSources: (() => void) | null = null

    const initialize = async () => {
      let resolver: PlaybackSourceResolver = archiveSourceResolver
      let sourcePolicy: PlaybackSourcePolicy = archiveSourcePolicy

      if (process.env.NODE_ENV === 'development') {
        const { createDevToneSources, isDevToneEntry } = await import('@/lib/player/dev-tones')
        const sources = createDevToneSources()
        if (!active) {
          sources.dispose()
          return
        }
        resolver = { resolve: (entry, signal) => isDevToneEntry(entry) ? sources.resolver.resolve(entry, signal) : archiveSourceResolver.resolve(entry, signal) }
        sourcePolicy = { isAuthorized: (url, entry) => isDevToneEntry(entry) ? sources.sourcePolicy.isAuthorized(url, entry) : archiveSourcePolicy.isAuthorized(url, entry) }
        disposeDevelopmentSources = sources.dispose
      }

      if (!active) return

      const audio = document.createElement('audio')
      audio.preload = 'metadata'
      adapter = new HtmlAudioAdapter(audio, async (event, session) => {
        if (!engine) return

        await engine.handleMediaEvent(event, session.entryId, session.sessionId)
        if (process.env.NODE_ENV === 'development') {
          const state = engine.getState()
          console.debug('[playback] event handling completed', {
            type: event.type,
            status: state.status
          })
        }
      })
      engine = new PlaybackEngine({
        media: adapter,
        resolver,
        sourcePolicy,
        storage: browserStorage(),
        onStateChange: controller.setSnapshot
      })
      engine.restore()
      controller.attach(engine)
    }

    void initialize().catch(() => {
      try { engine?.dispose() } catch {}
      try { adapter?.dispose() } catch {}
      if (engine) controller.detach(engine)
      try { disposeDevelopmentSources?.() } catch {}
      disposeDevelopmentSources = null
      engine = null
      adapter = null
      if (active) controller.setRuntimeStatus('error')
    })

    return () => {
      active = false
      try { engine?.dispose() } catch {}
      try { adapter?.dispose() } catch {}
      if (engine) controller.detach(engine)
      try { disposeDevelopmentSources?.() } catch {}
    }
  }, [controller])

  return (
    <PlaybackControllerContext.Provider value={controller}>
      {children}
      {process.env.NODE_ENV === 'development' && <DevPlaybackHarness />}
      <PersistentPlayer />
    </PlaybackControllerContext.Provider>
  )
}

export function usePlaybackController(): PlaybackController {
  const controller = useContext(PlaybackControllerContext)
  if (!controller) throw new Error('usePlaybackController must be used within PlaybackProvider')
  return controller
}

export function usePlaybackState() {
  const controller = usePlaybackController()
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot)
}

export function usePlaybackSelector<T>(selector: (state: PlaybackState) => T, isEqual: (left: T, right: T) => boolean = Object.is): T {
  const controller = usePlaybackController()
  const committed = useRef<{ value: T } | null>(null)
  const [getSnapshot, getServerSnapshot] = useMemo(() => {
    let select: ((snapshot: PlaybackState) => T) | undefined
    const selectSnapshot = (snapshot: PlaybackState) => {
      select ??= createPlaybackSelection(selector, isEqual, () => committed.current)
      return select(snapshot)
    }
    return [() => selectSnapshot(controller.getSnapshot()), () => selectSnapshot(controller.getServerSnapshot())] as const
  }, [controller, selector, isEqual])
  const value = useSyncExternalStore(controller.subscribe, getSnapshot, getServerSnapshot)
  useEffect(() => { committed.current = { value } }, [value])
  return value
}

export function usePlaybackRuntimeStatus() {
  const controller = usePlaybackController()
  return useSyncExternalStore(controller.subscribeRuntime, controller.getRuntimeStatus, controller.getServerRuntimeStatus)
}