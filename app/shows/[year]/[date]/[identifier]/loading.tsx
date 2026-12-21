import {
  LoadingByline,
  LoadingEyebrow,
  LoadingHeader,
  LoadingLayout,
  LoadingSectionHeading,
  LoadingTitle,
  LoadingTrackRow,
  LoadingTrackRows,
  LoadingTrackSection,
  ShowShell,
  VisuallyHidden
} from './show.styles'

export default function Loading() {
  return (
    <ShowShell>
      <LoadingLayout role="status" aria-live="polite" aria-label="Loading recording details">
        <VisuallyHidden>Loading recording details</VisuallyHidden>
        <div aria-hidden="true">
          <LoadingHeader>
            <LoadingEyebrow />
            <LoadingTitle />
            <LoadingByline />
          </LoadingHeader>
          <LoadingTrackSection>
            <LoadingSectionHeading />
            <LoadingTrackRows>
              <LoadingTrackRow />
              <LoadingTrackRow />
              <LoadingTrackRow />
              <LoadingTrackRow />
              <LoadingTrackRow />
            </LoadingTrackRows>
          </LoadingTrackSection>
        </div>
      </LoadingLayout>
    </ShowShell>
  )
}