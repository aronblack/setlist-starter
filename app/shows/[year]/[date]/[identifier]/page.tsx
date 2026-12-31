import {
  getArchiveItem,
  type ArchiveItemAvailability,
  type ArchiveItemFailure,
  type ArchiveItemRecording,
  type ArchiveItemTrack
} from '@/lib/archive/item-service'
import AddStudioTrack from '@/app/components/AddStudioTrack'
import ArchivePlaybackActions from '@/app/components/ArchivePlaybackActions'
import { archiveTrackForDraft } from '@/lib/builder/archive-track'
import {
  ArchiveLink,
  AvailabilityNote,
  ConcertByline,
  DiscHeading,
  MetadataGrid,
  MetadataItem,
  RecordingArtist,
  RecordingHeader,
  RecordingInfo,
  RecordingInfoSummary,
  RecordingTitle,
  ShowShell,
  StateEyebrow,
  StatePanel,
  TrackDuration,
  TrackList,
  TrackListItem,
  TrackOrder,
  TrackSection,
  TrackUnavailable,
  TrackTitle
} from './show.styles'

export const dynamic = 'force-dynamic'

function failureCopy(error: ArchiveItemFailure) {
  if (error.status === 404) {
    return { title: 'Recording not found', detail: 'This Archive item could not be found.' }
  }
  return {
    title: 'Recording details unavailable',
    detail: 'Recording details could not be loaded. Please try again later.'
  }
}

function availabilityCopy(availability: ArchiveItemAvailability) {
  switch (availability) {
    case 'restricted':
      return 'Recording details and track descriptions are withheld because this item is restricted.'
    case 'unavailable':
      return 'This recording is unavailable from the Archive. Descriptive details and tracks are withheld.'
    case 'ambiguous':
      return 'The Archive metadata does not establish access status. Details and track descriptions are withheld.'
    case 'stream_only':
      return 'This recording may be available to stream. Playback availability is confirmed only when the player starts.'
    case 'no_compatible_audio':
      return 'No compatible audio tracks are listed. Listening availability and recording rights have not been verified.'
    case 'unverified':
      return 'Listening availability and recording rights have not been verified.'
  }
}

function availabilityHeading(availability: ArchiveItemAvailability) {
  switch (availability) {
    case 'stream_only':
      return 'Stream-only status'
    case 'unverified':
      return 'Access not verified'
    case 'no_compatible_audio':
      return 'No compatible audio'
    case 'restricted':
    case 'unavailable':
    case 'ambiguous':
      return 'Track availability'
  }
}

function formatConcertDate(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return date

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const parsedDate = new Date(Date.UTC(year, month - 1, day))
  if (
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) return date

  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(parsedDate)
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return null
  const totalSeconds = Math.floor(seconds)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const remainder = totalSeconds % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
  }
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

function displayTrackTitle(title: string | null): string | null {
  if (!title) return title
  const cleaned = title
    .replace(/^gd\d{2,4}-\d{2}-\d{2}\s+t\d{1,3}\s+/i, '')
    .replace(/^(?:track\s*)?\d{1,3}\s*[-.]\s+/i, '')
    .trim()
  return cleaned || title
}

interface TrackGroup {
  discNumber: number | null
  entries: { track: ArchiveItemTrack; index: number }[]
}

function groupTracksByDisc(tracks: ArchiveItemTrack[]): TrackGroup[] {
  const entries = tracks.map((track, index) => ({ track, index }))
  if (!entries.some(({ track }) => track.discNumber !== null)) {
    return [{ discNumber: null, entries }]
  }

  return entries.reduce<TrackGroup[]>((groups, entry) => {
    const previous = groups[groups.length - 1]
    if (previous?.discNumber === entry.track.discNumber) {
      previous.entries.push(entry)
    } else {
      groups.push({ discNumber: entry.track.discNumber, entries: [entry] })
    }
    return groups
  }, [])
}

function RecordingInfoDisclosure({ recording }: { recording: ArchiveItemRecording }) {
  return (
    <RecordingInfo>
      <RecordingInfoSummary>Recording info</RecordingInfoSummary>
      <MetadataGrid aria-label="Recording info">
        {recording.source && (
          <MetadataItem>
            <dt>Recording source</dt>
            <dd>{recording.source}</dd>
          </MetadataItem>
        )}
        {recording.attribution && (
          <MetadataItem>
            <dt>Attribution</dt>
            <dd>{recording.attribution}</dd>
          </MetadataItem>
        )}
        <MetadataItem>
          <dt>Archive item identifier</dt>
          <dd>{recording.identifier}</dd>
        </MetadataItem>
        {recording.itemUrl && (
          <MetadataItem>
            <dt>Archive item</dt>
            <dd>
              <ArchiveLink href={recording.itemUrl} target="_blank" rel="noopener noreferrer">
                View Archive item
              </ArchiveLink>
            </dd>
          </MetadataItem>
        )}
      </MetadataGrid>
    </RecordingInfo>
  )
}

export default async function ShowPage({
  params
}: {
  params: Promise<{ year: string; date: string; identifier: string }>
}) {
  const { identifier } = await params
  const result = await getArchiveItem(identifier, { includeTrackIds: true })

  if (!result.ok) {
    const state = failureCopy(result)
    return (
      <ShowShell>
        <StatePanel role={result.status === 404 ? 'status' : 'alert'}>
          <StateEyebrow>Archive recording</StateEyebrow>
          <h1>{state.title}</h1>
          <p>{state.detail}</p>
        </StatePanel>
      </ShowShell>
    )
  }

  const { recording, availability, tracks } = result
  const restricted = availability === 'restricted' || availability === 'unavailable' || availability === 'ambiguous'

  if (restricted) {
    return (
      <ShowShell>
        <StatePanel role="status">
          <StateEyebrow>Archive recording</StateEyebrow>
          <h1>{availability === 'unavailable' ? 'Recording unavailable' : 'Recording details withheld'}</h1>
          <p>{availabilityCopy(availability)}</p>
          <RecordingInfoDisclosure recording={recording} />
        </StatePanel>
      </ShowShell>
    )
  }

  const displayTracks = tracks.map(track => ({ ...track, title: displayTrackTitle(track.title) }))
  const trackGroups = groupTracksByDisc(displayTracks)

  return (
    <ShowShell>
      <RecordingHeader>
        <div>
          <StateEyebrow>{recording.venue ?? 'Grateful Dead archive'}</StateEyebrow>
          <RecordingTitle>{recording.title ?? 'Recording'}</RecordingTitle>
          {recording.artist && <RecordingArtist>{recording.artist}</RecordingArtist>}
          <ConcertByline>
            {recording.date && <time dateTime={recording.date}>{formatConcertDate(recording.date)}</time>}
            {recording.venue && <span>{recording.venue}</span>}
            {recording.location && <span>{recording.location}</span>}
          </ConcertByline>
          <RecordingInfoDisclosure recording={recording} />
        </div>
        <div className='recording-landscape' aria-hidden='true'>
          <span className='landscape-sun' />
          <span className='landscape-ridge landscape-ridge-back' />
          <span className='landscape-ridge landscape-ridge-middle' />
          <span className='landscape-ridge landscape-ridge-front' />
          <span className='landscape-river' />
        </div>
      </RecordingHeader>

      <TrackSection aria-labelledby="track-heading">
        <header>
          <div>
            <StateEyebrow>Recording contents</StateEyebrow>
            <h2 id="track-heading">Track listing</h2>
          </div>
          {displayTracks.length > 0 && <ArchivePlaybackActions recording={recording} tracks={displayTracks} all />}
        </header>
        <AvailabilityNote role="status">
          <strong>{availabilityHeading(availability)}</strong>
          <span>{availabilityCopy(availability)}</span>
        </AvailabilityNote>
        {tracks.length === 0 ? (
          <p>No track descriptions are available for this recording.</p>
        ) : (
          trackGroups.map((group, groupIndex) => (
            <div key={`${group.discNumber ?? 'unknown'}-${groupIndex}`}>
              {group.discNumber !== null && <DiscHeading>Disc {group.discNumber}</DiscHeading>}
              <TrackList start={group.entries[0].index + 1}>
                {group.entries.map(({ track, index }) => {
                  const duration = formatDuration(track.durationSeconds)
                  return (
                    <TrackListItem key={track.order}>
                      <TrackOrder>{String(index + 1).padStart(2, '0')}</TrackOrder>
                      <TrackTitle>{track.title ?? 'Title not listed'}</TrackTitle>
                      {duration && <TrackDuration>{duration}</TrackDuration>}
                      <ArchivePlaybackActions recording={recording} tracks={[track]} />
                      {track.id ? <AddStudioTrack track={archiveTrackForDraft(recording, track)} title={track.title ?? 'Untitled track'} /> : <TrackUnavailable>Not available to add</TrackUnavailable>}
                    </TrackListItem>
                  )
                })}
              </TrackList>
            </div>
          ))
        )}
      </TrackSection>
    </ShowShell>
  )
}