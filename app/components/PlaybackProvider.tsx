'use client'

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { PlaybackController } from '@/lib/player/controller'
import { PlaybackEngine } from '@/lib/player/engine'
import { HtmlAudioAdapter } from '@/lib/player/html-audio-adapter'
import type { PlaybackStorage } from '@/lib/player/engine'
import type { PlaybackSourcePolicy, PlaybackSourceResolver } from '@/lib/player/types'
import DevPlaybackHarness from './DevPlaybackHarness'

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
      let resolver: PlaybackSourceResolver | undefined
      let sourcePolicy: PlaybackSourcePolicy | undefined

      if (process.env.NODE_ENV === 'development') {
        const { createDevToneSources } = await import('@/lib/player/dev-tones')
        const sources = createDevToneSources()
        if (!active) {
          sources.dispose()
          return
        }
        resolver = sources.resolver
        sourcePolicy = sources.sourcePolicy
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
            entryId: session.entryId,
            sessionId: session.sessionId,
            activeEntryId: state.activeEntryId,
            status: state.status,
            error: state.error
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
      disposeDevelopmentSources?.()
      disposeDevelopmentSources = null
    })

    return () => {
      active = false
      engine?.dispose()
      adapter?.dispose()
      if (engine) controller.detach(engine)
      disposeDevelopmentSources?.()
    }
  }, [controller])

  return (
    <PlaybackControllerContext.Provider value={controller}>
      {children}
      {process.env.NODE_ENV === 'development' && <DevPlaybackHarness />}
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