import styled from 'styled-components'

export const Shell = styled.main`
  --paper: #f7f1df;
  --teal: #075054;
  --gold: #d6a83b;
  --orange: #b85a38;
  --olive: #79834b;
  --ink: #34382d;
  min-height: calc(100vh - 60px);
  padding: 48px max(24px, calc((100% - 1100px) / 2)) 120px;
  background-color: var(--paper);
  background-image: repeating-linear-gradient(115deg, transparent 0 34px, rgb(52 56 45 / 2%) 35px 36px);
  color: var(--ink);
  a { color: var(--teal); font-weight: 700; }
  :focus-visible { outline: 3px solid var(--orange); outline-offset: 3px; }
  .collection-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 12px 0; }
  .collection-controls button { min-height: 44px; border: 1px solid var(--teal); border-radius: 3px; padding: 8px 12px; background: transparent; color: var(--teal); font-weight: 700; }
  .collection-controls span { color: #59604f; font-size: 0.76rem; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .album-workspace { display: grid; grid-template-columns: minmax(280px, 42%) minmax(0, 58%); gap: 36px; align-items: start; }
  .cover-column { position: sticky; top: 96px; min-width: 0; }
  .editor-column { min-width: 0; }
  .artwork-presets { margin: 18px 0 8px; border: 0; padding: 0; }
  .artwork-presets legend { margin-bottom: 8px; color: #536039; font: 700 0.7rem/1.2 ui-monospace, monospace; }
  .artwork-presets div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .artwork-presets button { min-height: 44px; border: 1px solid #aaa98e; border-radius: 3px; background: #fffdf5; color: var(--teal); text-transform: capitalize; }
  .artwork-presets button[aria-pressed='true'] { border: 2px solid var(--orange); background: #eee8d2; }
  .artwork-advanced { border-top: 1px solid #c9c7af; margin-top: 10px; padding-top: 8px; }
  .artwork-advanced summary { min-height: 44px; display: flex; align-items: center; color: var(--teal); font-weight: 700; cursor: pointer; }
  .artwork-advanced label { display: grid; gap: 5px; margin-top: 8px; color: #536039; font-size: 0.78rem; }
  .artwork-advanced select, .artwork-advanced input { min-height: 44px; border: 1px solid #aaa98e; border-radius: 3px; background: #fffdf5; color: var(--ink); }
  .artwork-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .artwork-actions button, .programme-button { min-height: 44px; border: 1px solid var(--teal); border-radius: 3px; padding: 8px 12px; background: transparent; color: var(--teal); font-weight: 700; }
  @media (max-width: 650px) { padding: 32px 16px 110px; }
  @media (max-width: 850px) { .album-workspace { grid-template-columns: 1fr; } .cover-column { position: static; width: min(520px, 100%); margin: auto; } }
`

export const Label = styled.p`
  margin: 0 0 8px;
  color: #536039;
  font: 700 0.7rem/1.3 ui-monospace, monospace;
`

export const Heading = styled.h1`
  margin: 0;
  color: var(--teal);
  font: 400 3.5rem/1.05 Georgia, serif;
  @media (max-width: 650px) { font-size: 2.4rem; }
`

export const DraftHeader = styled.header`
  display: grid; grid-template-columns: minmax(0, 1fr) 150px; align-items: center;
  gap: 24px; border-top: 4px solid var(--gold); padding: 26px 0 32px;
  p:not(${Label}) { margin: 12px 0 0; line-height: 1.5; }
  a { flex-shrink: 0; padding: 10px 0; }
  .studio-artwork { width: 150px; aspect-ratio: 1; display: grid; place-items: center; border: 1px solid var(--teal); background: #e5d7af; box-shadow: 5px 5px 0 #b85a38; color: var(--teal); }
  .studio-artwork span { font: 700 1.15rem/1.1 Georgia, serif; text-align: center; letter-spacing: .08em; }
  @media (max-width: 650px) { grid-template-columns: minmax(0, 1fr) 92px; .studio-artwork { width: 92px; } }
`

export const Summary = styled.section`
  display: grid;
  grid-template-columns: minmax(180px, 1fr) auto auto auto;
  align-items: end;
  gap: 24px;
  border-block: 1px solid #b5b39a;
  padding: 22px 0;
  label { display: block; margin-bottom: 8px; color: #536039; font: 700 0.7rem/1.3 ui-monospace, monospace; }
  strong { display: block; min-height: 38px; padding-top: 8px; color: var(--teal); font-size: 1rem; }
  @media (max-width: 800px) { grid-template-columns: 1fr 1fr; }
  @media (max-width: 450px) { gap: 16px; > div:first-child { grid-column: 1 / -1; } }
`

export const TitleInput = styled.input`
  width: 100%; min-height: 52px; border: 0; border-bottom: 2px solid var(--teal); border-radius: 0;
  padding: 8px 0; background: transparent; color: var(--ink); font: 400 1.8rem Georgia, serif;
`

export const Button = styled.button<{ $secondary?: boolean }>`
  min-height: 42px; border: 1px solid var(--teal); border-radius: 3px; padding: 8px 16px;
  background: ${props => props.$secondary ? 'transparent' : 'var(--teal)'};
  color: ${props => props.$secondary ? 'var(--teal)' : '#fffdf5'}; font-weight: 700; cursor: pointer;
  &:disabled { opacity: 0.55; cursor: not-allowed; }
`

export const Notice = styled.p`
  margin: 8px 0; color: #4c5342; font-size: 0.82rem; line-height: 1.45;
  &.save-status { min-height: 18px; color: #59604f; font-size: 0.76rem; }
`

export const SectionBlock = styled.section`
  margin-top: 36px;
  ol { margin: 0; padding: 0; list-style: none; }
`

export const SectionHeader = styled.header`
  display: flex; align-items: end; justify-content: space-between; gap: 16px;
  border-bottom: 2px solid var(--teal); padding-bottom: 12px;
  h2 { margin: 0; color: var(--teal); font: 400 1.9rem/1.1 Georgia, serif; }
  > span { color: #4c5342; font-size: 0.82rem; text-align: right; }
`

export const Empty = styled.p`
  margin: 0; min-height: 82px; display: flex; align-items: center; justify-content: center;
  border: 1px dashed #9b9d80; padding: 20px; color: #59604f; background: rgb(121 131 75 / 5%); text-align: center;
`

export const Item = styled.li`
  display: grid; grid-template-columns: 44px minmax(0, 1fr) auto 44px; align-items: center; gap: 12px;
  border-bottom: 1px solid #c9c7af; padding: 14px 0;
  .drag-handle { min-height: 44px; display: grid; place-items: center; color: #79834b; font-size: 1.25rem; cursor: grab; }
  > span { color: #5b6547; font-size: 0.8rem; font-variant-numeric: tabular-nums; }
  @media (max-width: 800px) { grid-template-columns: 44px minmax(0, 1fr) 44px; }
`

export const ItemInfo = styled.div`
  min-width: 0; overflow-wrap: anywhere;
  strong { display: block; color: var(--ink); line-height: 1.35; }
  small { display: block; margin-top: 4px; color: #59604f; line-height: 1.4; }
`

export const ItemActions = styled.div`
  position: relative;
  .track-menu { position: relative; }
  .track-menu summary { min-width: 44px; min-height: 44px; display: grid; place-items: center; border: 1px solid #aaa98e; border-radius: 3px; background: #fffdf5; color: var(--teal); cursor: pointer; list-style: none; }
  .track-menu summary::-webkit-details-marker { display: none; }
  .track-menu > div { position: absolute; right: 0; z-index: 20; width: 190px; display: grid; gap: 4px; padding: 8px; border: 1px solid #aaa98e; background: #fffdf5; box-shadow: 0 8px 18px #34382d22; }
  .track-menu button, .track-menu select { min-height: 44px; width: 100%; border: 0; border-radius: 2px; background: transparent; color: var(--teal); text-align: left; padding: 8px; }
  .track-menu button:hover { background: #e8e8d7; }
  .track-menu label { display: grid; gap: 4px; color: #536039; font-size: 0.75rem; }
  .track-menu .remove-track { color: #9a382a; }
`

export const Actions = styled.div`
  display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-top: 30px;
  .studio-utilities { color: #59604f; }
  .studio-utilities summary { min-height: 44px; cursor: pointer; color: var(--teal); font-weight: 700; }
  .studio-utilities > div { display: flex; gap: 8px; padding-top: 8px; }
`