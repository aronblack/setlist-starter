import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import StudioPage from '../app/builder/studio/page'
import PlaybackProvider from '../app/components/PlaybackProvider'

describe('studio server rendering', () => {
  it('renders a hydration-safe loading draft with section and player controls', () => {
    const html = renderToStaticMarkup(<PlaybackProvider><StudioPage /></PlaybackProvider>)
    expect(html).toContain('Loading local draft')
    expect(html).toContain('SETLIST NAME')
    expect(html).toContain('Set One')
    expect(html).toContain('Set Two')
    expect(html).toContain('Encore')
    expect(html).toContain('Load into player')
    expect(html).toContain('disabled=""')
    expect(html).toContain('Playback availability depends on the source track')
    expect(html).not.toContain('Archive listening rights are not yet verified')
    expect(html).toContain('Use the player in one tab at a time')
    expect(html).toContain('/explore')
  })
})