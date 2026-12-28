import type { PlaybackQueueEntry, PlaybackSourcePolicy, PlaybackSourceResolver } from './types'

const RECORDING_ID = 'dev-generated-tones'
const FREQUENCIES = new Map([
  ['dev-tone-c', 261.63],
  ['dev-tone-e', 329.63],
  ['dev-tone-g', 392]
])

export function isDevToneEntry(entry: PlaybackQueueEntry | undefined): boolean {
  return entry?.recordingId === RECORDING_ID && FREQUENCIES.has(entry.trackId)
}

function writeText(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index))
  }
}

function createToneBlob(frequency: number): Blob {
  const sampleRate = 8000
  const sampleCount = sampleRate * 3
  const buffer = new ArrayBuffer(44 + sampleCount * 2)
  const view = new DataView(buffer)
  writeText(view, 0, 'RIFF')
  view.setUint32(4, 36 + sampleCount * 2, true)
  writeText(view, 8, 'WAVE')
  writeText(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeText(view, 36, 'data')
  view.setUint32(40, sampleCount * 2, true)

  for (let sample = 0; sample < sampleCount; sample += 1) {
    const envelope = Math.min(1, sample / 160, (sampleCount - sample) / 160)
    const amplitude = Math.sin((2 * Math.PI * frequency * sample) / sampleRate) * envelope * 0.35
    view.setInt16(44 + sample * 2, amplitude * 32767, true)
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

export function createDevToneSources() {
  const urls = new Map<string, string>()
  for (const [trackId, frequency] of FREQUENCIES) {
    urls.set(trackId, URL.createObjectURL(createToneBlob(frequency)))
  }

  const resolver: PlaybackSourceResolver = {
    async resolve(entry, signal) {
      if (signal.aborted || entry.recordingId !== RECORDING_ID) {
        throw new Error('Development tone source is unavailable')
      }
      const url = urls.get(entry.trackId)
      if (!url) throw new Error('Development tone source is unavailable')
      return { url }
    }
  }
  const sourcePolicy: PlaybackSourcePolicy = {
    isAuthorized(url, entry) {
      return entry.recordingId === RECORDING_ID && urls.get(entry.trackId) === url.href &&
        url.protocol === 'blob:' && url.origin === window.location.origin
    }
  }

  return {
    resolver,
    sourcePolicy,
    dispose() {
      for (const url of urls.values()) URL.revokeObjectURL(url)
      urls.clear()
    }
  }
}

export function createDevToneQueue(): PlaybackQueueEntry[] {
  return [
    { entryId: 'dev-tone-entry-c', recordingId: RECORDING_ID, trackId: 'dev-tone-c', title: 'C tone', date: null, venue: 'Generated fixture', durationSeconds: 3, sourceType: 'Synthetic' },
    { entryId: 'dev-tone-entry-e', recordingId: RECORDING_ID, trackId: 'dev-tone-e', title: 'E tone', date: null, venue: 'Generated fixture', durationSeconds: 3, sourceType: 'Synthetic' },
    { entryId: 'dev-tone-entry-g', recordingId: RECORDING_ID, trackId: 'dev-tone-g', title: 'G tone', date: null, venue: 'Generated fixture', durationSeconds: 3, sourceType: 'Synthetic' }
  ]
}