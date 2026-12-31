import styled from 'styled-components'

export const ShowShell = styled.main`
  --show-ink: #34382d;
  --show-muted: #59604f;
  --show-rule: #c9c7af;
  --show-gold: #b85a38;
  --show-green: #536039;

  width: min(100% - 48px, 1100px);
  min-height: calc(100vh - 112px);
  margin: 0 auto;
  padding: 48px 0 90px;
  color: var(--show-ink);

  & :focus-visible {
    outline: 3px solid #b85a38;
    outline-offset: 3px;
  }

  @media (max-width: 600px) {
    width: calc(100% - 32px);
    padding-top: 32px;
  }
`

export const StateEyebrow = styled.p`
  margin: 0 0 13px;
  color: var(--show-green, #536039);
  font: 700 0.72rem/1.35 ui-monospace, monospace;
  text-transform: uppercase;
`

export const RecordingHeader = styled.header`
  max-width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 270px); gap: 30px;
  align-items: start; border-top: 4px solid #d6a83b; padding: 24px 0 32px; border-bottom: 1px solid var(--show-rule);
  .recording-landscape { position: relative; overflow: hidden; width: 100%; aspect-ratio: 4 / 3; background: #e7d9ae; }
  .recording-landscape .landscape-sun { width: 28%; height: auto; aspect-ratio: 1; top: 10%; right: 16%; }
  .recording-landscape .landscape-ridge-back { height: 72%; }
  .recording-landscape .landscape-ridge-middle { height: 56%; }
  .recording-landscape .landscape-ridge-front { height: 40%; }
  .recording-landscape .landscape-river { width: 42%; height: 37%; right: 8%; }
  @media (max-width: 600px) { grid-template-columns: 1fr; .recording-landscape { max-width: 100%; aspect-ratio: 2 / 1; } }
`

export const RecordingTitle = styled.h1`
  max-width: 22ch;
  margin: 0;
  color: #075054;
  font: 400 3.55rem/1.05 Georgia, serif;
  overflow-wrap: anywhere;

  @media (max-width: 600px) {
    font-size: 2.25rem;
  }
`

export const RecordingArtist = styled.p`
  margin: 13px 0 0;
  color: #4c5342;
  font: 400 1.08rem/1.4 Georgia, serif;
`

export const ConcertByline = styled.p`
  display: flex;
  flex-wrap: wrap;
  gap: 5px 12px;
  margin: 18px 0 0;
  color: #34382d;
  font-size: 1rem;
  font-weight: 700;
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
    font-weight: 700;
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
  border: 1px solid #075054;
  border-radius: 3px;
  padding: 0 15px;
  color: #075054;
  font-size: 0.86rem;
  font-weight: 700;
  text-decoration: none;

  &:hover {
    background: #e5e6d3;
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
    min-height: 44px;
    margin-top: 0;
    padding: 0 10px;
  }
`

export const RecordingInfoSummary = styled.summary`
  width: fit-content;
  min-height: 44px;
  color: #075054;
  font-size: 0.86rem;
  font-weight: 700;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`

export const AvailabilityNote = styled.aside`
  display: grid;
  gap: 6px;
  max-width: 850px;
  margin: 24px 0 0;
  border-left: 3px solid #b85a38;
  padding: 12px 16px;
  background: #eee8d2;
  color: #34382d;
  font-size: 0.88rem;
  line-height: 1.5;

  strong {
    color: #075054;
    font-size: 0.78rem;
  }
`

export const TrackSection = styled.section`
  max-width: 850px;
  margin-top: 42px;

  header {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    align-items: end;
    justify-content: space-between;
    border-bottom: 2px solid #075054;
    padding-bottom: 15px;
  }

  ${StateEyebrow} {
    margin: 0 0 6px;
  }

  h2 {
    margin: 0;
    color: #075054;
    font: 400 1.8rem/1.2 Georgia, serif;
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
  border-bottom: 1px solid var(--show-rule);
  padding: 0 4px 8px;
  color: #536039;
  font: 700 0.76rem/1.4 ui-monospace, monospace;
  text-transform: uppercase;
`

export const TrackListItem = styled.li`
  display: grid;
  grid-template-columns: 2rem minmax(0, 1fr) auto auto auto;
  align-items: start;
  gap: 12px;
  border-bottom: 1px solid var(--show-rule);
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
  color: #a14830;
  font: 700 0.78rem/1.4 ui-monospace, monospace;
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
  color: #59604f;
  font-size: 0.75rem;
  line-height: 1.4;

  @media (max-width: 600px) {
    grid-column: 2 / -1;
    max-width: none;
  }
`

export const LoadingLayout = styled.section`
  max-width: 850px;
`

export const LoadingHeader = styled.header`
  border-top: 4px solid #d6a83b;
  border-bottom: 1px solid var(--show-rule);
  padding: 22px 0 32px;
`

export const LoadingEyebrow = styled.div`
  width: 10rem;
  height: 0.75rem;
  margin-bottom: 18px;
  background: #d3d1ba;
`

export const LoadingTitle = styled.div`
  width: min(74%, 35rem);
  height: 3.5rem;
  background: #d3d1ba;

  @media (max-width: 600px) {
    width: 92%;
    height: 2.4rem;
  }
`

export const LoadingByline = styled.div`
  width: min(66%, 29rem);
  height: 0.95rem;
  margin-top: 20px;
  background: #d3d1ba;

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
  background: #d3d1ba;
`

export const LoadingTrackRows = styled.ol`
  margin: 0;
  padding: 0;
  list-style: none;
`

export const LoadingTrackRow = styled.li`
  height: 3.25rem;
  border-bottom: 1px solid var(--show-rule);
  padding: 1rem 4px;

  &::before {
    display: block;
    width: min(70%, 31rem);
    height: 0.9rem;
    background: #d3d1ba;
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
  border-top: 4px solid #d6a83b;
  padding: 25px 0 0;

  h1 {
    margin: 0;
    color: #075054;
    font: 400 3rem/1.1 Georgia, serif;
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