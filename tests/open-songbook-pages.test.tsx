import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import HomePage from '../app/page'
import SetlistsPage from '../app/setlists/page'

describe('Open Songbook entry points', () => {
  it('links home to concerts, song discovery, and the local studio', () => {
    const html = renderToStaticMarkup(<HomePage />)

    expect(html).toContain('href="/explore"')
    expect(html).toContain('href="/explore?mode=songs"')
    expect(html).toContain('href="/builder/studio"')
    expect(html).not.toContain('href="/builder/new"')
  })

  it('describes the local draft without claiming account saving is available', () => {
    const html = renderToStaticMarkup(<SetlistsPage />)

    expect(html).toContain('saved on this device')
    expect(html).toContain('Account-saved setlists are not available yet')
    expect(html).toContain('href="/builder/studio"')
  })
})
