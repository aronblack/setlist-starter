import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import HomePage from '../app/page'
import SetlistsPage from '../app/setlists/page'

vi.mock('../app/components/PlaybackProvider', () => ({
  usePlaybackController: () => ({ replace: vi.fn(), play: vi.fn() }),
  usePlaybackRuntimeStatus: () => 'ready'
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() })
}))

describe('Open Songbook entry points', () => {
  it('links home to concerts, song discovery, and the local studio', () => {
    const html = renderToStaticMarkup(<HomePage />)

    expect(html).toContain('href="/explore"')
    expect(html).toContain('href="/explore?mode=songs"')
    expect(html).toContain('href="/builder/studio"')
    expect(html).not.toContain('href="/builder/new"')
  })

  it('renders the local collection loading state without claiming account saving is available', () => {
    const html = renderToStaticMarkup(<SetlistsPage />)

    expect(html).toContain('My Setlists')
    expect(html).toContain('Loading your setlists')
    expect(html).toContain('New setlist')
    expect(html).not.toMatch(/Account-saved setlists are available|cloud-saved/i)
  })
})
