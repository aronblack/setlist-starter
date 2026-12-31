import styled, { createGlobalStyle } from 'styled-components'

const playerTokens = `
  --player-paper: #f7f1df;
  --player-ink: #075054;
  --player-ink-deep: #063d40;
  --player-accent: #b85a38;
  --player-soft: #e5dabc;
  --player-text: #34382d;
`

export const GlobalSpace = createGlobalStyle`
  body { padding-bottom: var(--playback-dock-height, 0px); }
`

export const IconButton = styled.button<{ $primary?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: ${({ $primary }) => $primary ? 'var(--player-ink, #075054)' : 'transparent'};
  color: ${({ $primary }) => $primary ? 'var(--player-paper, #f7f1df)' : 'var(--player-ink, #075054)'};
  font-size: 19px;
  cursor: pointer;
  &:hover:not(:disabled) { background: ${({ $primary }) => $primary ? 'var(--player-ink-deep, #063d40)' : 'var(--player-soft, #e5dabc)'}; }
  &:focus-visible { outline: 3px solid var(--player-accent, #b85a38); outline-offset: 2px; }
  &:disabled { opacity: .4; cursor: not-allowed; }
`

export const Dock = styled.aside`
  ${playerTokens}
  position: fixed;
  z-index: 900;
  bottom: 0;
  left: 0;
  right: 0;
  background: var(--player-paper);
  color: var(--player-ink);
  border-top: 2px solid var(--player-ink);
  padding: 8px max(16px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  font-family: system-ui, sans-serif;
  box-shadow: 0 -3px 16px #0003;
`

export const DockInner = styled.div`
  display: grid;
  grid-template-columns: 44px minmax(120px, 1fr) auto auto minmax(140px, 1fr) minmax(100px, 160px) auto;
  align-items: center;
  gap: 12px;
  max-width: 1500px;
  margin: auto;
  @media (max-width: 1023px) {
    grid-template-columns: minmax(0, 1fr) auto auto;
    row-gap: 2px;
    & > :nth-child(1) { grid-column: 1; grid-row: 1; }
    & > :nth-child(2) { grid-column: 1 / -1; grid-row: 2; }
    & > :nth-child(3) { grid-column: 2; grid-row: 1; }
    & > :nth-child(6) { grid-column: 3; grid-row: 1; }
  }
  @media (max-width: 767px) { gap: 4px; }
`

const sharedPanel = `
  ${playerTokens}
  color: var(--player-ink);
  background: var(--player-paper);
  font-family: system-ui, sans-serif;
  border: 2px solid #075054;
  box-shadow: 0 -8px 32px #0004;
`

export const Panel = styled.section`
  ${sharedPanel}
  position: fixed;
  z-index: 899;
  bottom: var(--playback-dock-height, 0px);
  right: 16px;
  box-sizing: border-box;
  width: min(460px, calc(100vw - 32px));
  max-height: min(75dvh, 850px, max(0px, calc(100dvh - var(--playback-dock-height, 0px) - max(16px, env(safe-area-inset-top)))));
  overflow: auto;
`

export const Sheet = styled.dialog`
  ${sharedPanel}
  position: fixed;
  inset: 0;
  width: 100%;
  max-width: none;
  height: 100dvh;
  max-height: none;
  margin: 0;
  padding: 0;
  overflow: auto;
  &::backdrop { background: #000a; }
`

export const PanelContent = styled.div`
  padding: max(20px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(24px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
  display: grid;
  gap: 12px;
  h2, h3, p { margin: 0; }
  h2 { font: 600 26px/1.1 Georgia, serif; }
  h3 { margin-top: 8px; font: 600 20px/1.2 Georgia, serif; }
  h3 span { font: 400 14px system-ui, sans-serif; }
  > button { min-height: 44px; justify-self: start; padding: 8px 14px; border: 1px solid #075054; border-radius: 4px; background: transparent; color: #075054; font-weight: 700; cursor: pointer; }
  > button:disabled { opacity: .4; cursor: not-allowed; }
  > button:focus-visible { outline: 3px solid #B85A38; outline-offset: 2px; }
  .queue-announcement { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
`

export const Heading = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  span { font-size: 11px; font-weight: 700; }
`

export const Artwork = styled.svg`
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 10 / 3;
  border: 1px solid #075054;
  box-shadow: 3px 3px 0 var(--player-accent);
`

export const Metadata = styled.div`
  min-width: 0;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  grid-template-rows: auto auto;
  column-gap: 8px;
  align-items: center;
  overflow-wrap: anywhere;
  .player-thumbnail { grid-row: 1 / 3; width: 44px; height: 44px; border: 1px solid #075054; box-shadow: 2px 2px 0 #b85a38; }
  .expanded-player-artwork { width: min(220px, 55vw); margin: 4px auto 8px; }
  strong { grid-column: 2; font: 600 17px/1.2 Georgia, serif; }
  span { grid-column: 2; color: #34382D; font-size: 12px; }
  ${Dock} & {
    strong, span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }
`

export const Status = styled.div<{ $standalone?: boolean }>`
  color: var(--player-text, #34382d);
  background: var(--player-paper, #f7f1df);
  font-size: 12px;
  font-weight: 600;
  padding: ${({ $standalone }) => $standalone ? '8px 16px' : '0'};
`

export const Controls = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
`

export const Progress = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  input { flex: 1; min-width: 0; height: 44px; padding: 0; accent-color: #075054; background: transparent; border: 0; }
  input:focus-visible { outline: 3px solid #B85A38; outline-offset: 2px; }
  ${Dock} & { @media (max-width: 1023px) { display: none; } }
`

export const Volume = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  input { min-width: 0; width: 100%; height: 44px; padding: 0; accent-color: #075054; background: transparent; border: 0; }
  input:focus-visible { outline: 3px solid #B85A38; outline-offset: 2px; }
  ${Dock} & { @media (max-width: 1023px) { display: none; } }
`

export const Queue = styled.ol`
  display: grid;
  gap: 2px;
  list-style: none;
  margin: 0;
  padding: 0;
`

export const QueueRow = styled.li<{ $active: boolean }>`
  display: flex;
  align-items: center;
  min-width: 0;
  border-left: 4px solid ${({ $active }) => $active ? '#B85A38' : 'transparent'};
  background: ${({ $active }) => $active ? '#e5dabc' : 'transparent'};
  > button:first-child { flex: 1; min-width: 0; min-height: 44px; display: grid; gap: 3px; text-align: left; overflow-wrap: anywhere; padding: 8px; background: transparent; color: #075054; border: 0; cursor: pointer; }
  > button:first-child:focus-visible { outline: 3px solid #B85A38; outline-offset: -3px; }
  small { color: #34382D; }
`
