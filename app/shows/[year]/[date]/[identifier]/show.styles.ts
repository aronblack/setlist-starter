import styled from 'styled-components'

export const ShowShell = styled.main`
  --show-ink: #f3efe6;
  --show-muted: #b6b4a9;
  --show-rule: #41443a;
  --show-gold: #e4b34f;
  --show-green: #8fa184;

  width: min(100% - 48px, 1040px);
  min-height: calc(100vh - 112px);
  margin: 0 auto;
  padding: 68px 0 90px;
  color: var(--show-ink);
  background-image: repeating-linear-gradient(135deg, transparent 0 18px, rgb(255 255 255 / 1.2%) 18px 19px);

  & :focus-visible {
    outline: 2px solid var(--show-gold);
    outline-offset: 4px;
  }

  @media (max-width: 600px) {
    width: min(100% - 32px, 1040px);
    padding-top: 32px;
  }
`

export const StateEyebrow = styled.p`
  margin: 0 0 13px;
  color: var(--show-green, #8fa184);
  font: 600 0.72rem/1.35 ui-monospace, SFMono-Regular, Menlo, monospace;
  text-transform: uppercase;
`

export const RecordingHeader = styled.header`
  max-width: 850px;
  border-top: 2px solid var(--show-gold);
  padding: 22px 0 32px;
  border-bottom: 1px solid var(--show-rule);
`

export const RecordingTitle = styled.h1`
  max-width: 22ch;
  margin: 0;
  color: var(--show-ink);
  font: 400 3.55rem/1.05 Georgia, 'Times New Roman', serif;
  overflow-wrap: anywhere;

  @media (max-width: 600px) {
    font-size: 2.25rem;
  }
`

export const RecordingArtist = styled.p`
  margin: 13px 0 0;
  color: #d3cbbb;
  font: 400 1.08rem/1.4 Georgia, 'Times New Roman', serif;
`

export const ConcertByline = styled.p`
  display: flex;
  flex-wrap: wrap;
  gap: 5px 12px;
  margin: 18px 0 0;
  color: #e2d7bd;
  font-size: 0.9rem;
  line-height: 1.5;

  span + span::before,
  time + span::before {
    content: '|';
    margin-right: 12px;
    color: var(--show-gold);
  }

  @media (max-width: 600px) {
    display: grid;
    gap: 4px;

    span + span::before,
    time + span::before {
      content: none;
    }
  }
`

export const MetadataGrid = styled.dl`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
  gap: 18px 30px;
  margin: 29px 0 0;
`

export const MetadataItem = styled.div`
  min-width: 0;

  dt {
    margin-bottom: 5px;
    color: var(--show-muted);
    font-size: 0.73rem;
    font-weight: 600;
  }

  dd {
    margin: 0;
    color: var(--show-ink);
    font-size: 0.92rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
`

export const ArchiveLink = styled.a`
  display: inline-flex;
  align-items: center;
  min-height: 42px;
  margin-top: 26px;
  border: 1px solid #6e6a58;
  border-radius: 3px;
  padding: 0 15px;
  color: #f0d28e;
  font-size: 0.86rem;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 140ms ease, border-color 140ms ease;

  &:hover {
    border-color: var(--show-gold);
    background: rgb(228 179 79 / 8%);
  }
`

export const RecordingInfo = styled.details`
  max-width: 680px;
  margin-top: 23px;
  border-top: 1px solid var(--show-rule);
  padding-top: 12px;

  ${MetadataGrid} {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    gap: 14px 22px;
    margin-top: 16px;
  }

  ${ArchiveLink} {
    min-height: 34px;
    margin-top: 0;
    padding: 0 10px;
  }
`

export const RecordingInfoSummary = styled.summary`
  width: fit-content;
  min-height: 32px;
  color: #f0d28e;
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
  text-underline-offset: 4px;

  &:hover {
    color: #ffe4a8;
  }
`

export const AvailabilityNote = styled.aside`
  display: grid;
  gap: 6px;
  max-width: 850px;
  margin: 24px 0 0;
  border-left: 3px solid var(--show-gold);
  padding: 12px 16px;
  background: #22231d;
  color: #d8d5ca;
  font-size: 0.88rem;
  line-height: 1.5;

  strong {
    color: #f1d18a;
    font-size: 0.78rem;
  }
`

export const TrackSection = styled.section`
  max-width: 850px;
  margin-top: 42px;

  header {
    display: block;
    border-bottom: 1px solid var(--show-rule);
    padding-bottom: 15px;
  }

  ${StateEyebrow} {
    margin: 0 0 6px;
  }

  h2 {
    margin: 0;
    color: var(--show-ink);
    font: 400 1.65rem/1.2 Georgia, 'Times New Roman', serif;
  }

  > ${AvailabilityNote} {
    margin-top: 18px;
  }

  > p {
    margin: 17px 0 0;
    color: var(--show-muted);
    line-height: 1.55;
  }
`

export const TrackList = styled.ol`
  margin: 0;
  padding: 0;
  list-style: none;
`

export const DiscHeading = styled.h3`
  margin: 24px 0 0;
  border-bottom: 1px solid rgb(65 68 58 / 72%);
  padding: 0 4px 8px;
  color: #d7c18e;
  font: 600 0.76rem/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  text-transform: uppercase;
`

export const TrackListItem = styled.li`
  display: grid;
  grid-template-columns: 2rem minmax(0, 1fr) auto auto auto;
  align-items: start;
  gap: 12px;
  border-bottom: 1px solid rgb(65 68 58 / 72%);
  padding: 13px 4px;

  @media (max-width: 600px) {
    grid-template-columns: 2rem minmax(0, 1fr) auto;

    > div {
      grid-column: 2 / -1;
      justify-self: start;
    }
  }
`

export const TrackOrder = styled.span`
  color: var(--show-gold);
  font: 600 0.78rem/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
`

export const TrackTitle = styled.span`
  min-width: 0;
  color: var(--show-ink);
  font-size: 0.95rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
`

export const TrackDuration = styled.span`
  min-width: 4.5rem;
  color: var(--show-muted);
  font-size: 0.76rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
`

export const TrackUnavailable = styled.span`
  max-width: 9rem;
  color: #d3cbbb;
  font-size: 0.75rem;
  line-height: 1.4;
  @media (max-width: 600px) { grid-column: 2 / -1; max-width: none; }
`

export const LoadingLayout = styled.section`
  max-width: 850px;
`

export const LoadingHeader = styled.header`
  border-top: 2px solid var(--show-gold);
  border-bottom: 1px solid var(--show-rule);
  padding: 22px 0 32px;
`

export const LoadingEyebrow = styled.div`
  width: 10rem;
  height: 0.75rem;
  margin-bottom: 18px;
  background: #45483c;
`

export const LoadingTitle = styled.div`
  width: min(74%, 35rem);
  height: clamp(2.5rem, 8vw, 4.4rem);
  background: #393b32;

  @media (max-width: 600px) {
    width: 92%;
    height: 2.4rem;
  }
`

export const LoadingByline = styled.div`
  width: min(66%, 29rem);
  height: 0.95rem;
  margin-top: 20px;
  background: #33362e;

  @media (max-width: 600px) {
    width: 78%;
  }
`

export const LoadingTrackSection = styled.section`
  margin-top: 42px;
`

export const LoadingSectionHeading = styled.div`
  width: 10rem;
  height: 1.6rem;
  margin-bottom: 24px;
  background: #393b32;
`

export const LoadingTrackRows = styled.ol`
  margin: 0;
  padding: 0;
  list-style: none;
`

export const LoadingTrackRow = styled.li`
  height: 3.25rem;
  border-bottom: 1px solid rgb(65 68 58 / 72%);
  padding: 1rem 4px;

  &::before {
    display: block;
    width: min(70%, 31rem);
    height: 0.9rem;
    background: #33362e;
    content: '';
  }
`

export const VisuallyHidden = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
`

export const StatePanel = styled.section`
  max-width: 680px;
  border-top: 2px solid var(--show-gold);
  padding: 25px 0 0;

  h1 {
    margin: 0;
    color: var(--show-ink);
    font: 400 3rem/1.1 Georgia, 'Times New Roman', serif;
    overflow-wrap: anywhere;

    @media (max-width: 600px) {
      font-size: 2rem;
    }
  }

  > p:not(${StateEyebrow}) {
    max-width: 56ch;
    margin: 14px 0 0;
    color: var(--show-muted);
    line-height: 1.6;
  }
`