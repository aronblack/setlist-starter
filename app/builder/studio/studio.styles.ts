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
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  @media (max-width: 650px) { padding: 32px 16px 110px; }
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
  display: flex;
  justify-content: space-between;
  align-items: end;
  gap: 24px;
  border-top: 4px solid var(--gold);
  padding: 26px 0 32px;
  p:not(${Label}) { margin: 12px 0 0; line-height: 1.5; }
  a { flex-shrink: 0; padding: 10px 0; }
  @media (max-width: 650px) { display: block; a { display: inline-block; margin-top: 12px; } }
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
  width: 100%; min-height: 42px; border: 1px solid #aaa98e; border-radius: 2px;
  padding: 8px 10px; background: #fffdf5; color: var(--ink); font: 600 1rem Georgia, serif;
`

export const Button = styled.button<{ $secondary?: boolean }>`
  min-height: 42px; border: 1px solid var(--teal); border-radius: 3px; padding: 8px 16px;
  background: ${props => props.$secondary ? 'transparent' : 'var(--teal)'};
  color: ${props => props.$secondary ? 'var(--teal)' : '#fffdf5'}; font-weight: 700; cursor: pointer;
  &:disabled { opacity: 0.55; cursor: not-allowed; }
`

export const Notice = styled.p`
  margin: 12px 0; color: #4c5342; font-size: 0.86rem; line-height: 1.45;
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
  margin: 0; border-bottom: 1px solid #c9c7af; padding: 20px 0; color: #59604f; font-size: 0.9rem;
`

export const Item = styled.li`
  display: grid; grid-template-columns: 2rem minmax(0, 1fr) auto auto; align-items: center; gap: 12px;
  border-bottom: 1px solid #c9c7af; padding: 14px 0;
  > span { color: #5b6547; font-size: 0.8rem; font-variant-numeric: tabular-nums; }
  @media (max-width: 800px) { grid-template-columns: 2rem minmax(0, 1fr) auto; }
`

export const ItemInfo = styled.div`
  min-width: 0; overflow-wrap: anywhere;
  strong { display: block; color: var(--ink); line-height: 1.35; }
  small { display: block; margin-top: 4px; color: #59604f; line-height: 1.4; }
`

export const ItemActions = styled.div`
  display: flex; flex-wrap: wrap; gap: 4px;
  button, select { min-height: 44px; border: 1px solid #aaa98e; border-radius: 3px; background: #fffdf5; color: var(--teal); }
  button { min-width: 44px; font-size: 1.1rem; cursor: pointer; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  select { max-width: 120px; padding: 5px; }
  @media (max-width: 800px) { grid-column: 2 / -1; }
`

export const Actions = styled.div`
  display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-top: 30px;
`