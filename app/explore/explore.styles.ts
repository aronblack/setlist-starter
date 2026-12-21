import styled from 'styled-components'
import Link from 'next/link'

export const ExploreShell = styled.main`
  width: min(100% - 40px, 980px);
  margin: 0 auto;
  padding: 48px 0 72px;
  color: #f3efe6;

  & :focus-visible {
    outline: 2px solid #e4b34f;
    outline-offset: 3px;
  }

  @media (max-width: 600px) {
    width: min(100% - 28px, 980px);
    padding-top: 32px;
  }
`

export const ExploreHeader = styled.header`
  padding-bottom: 26px;
  border-bottom: 1px solid #393630;

  p {
    margin: 0 0 10px;
    color: #a7b49b;
    font: 600 0.72rem/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  h1 {
    margin: 0;
    color: #f4ede0;
    font: 400 2.6rem/1.08 Georgia, 'Times New Roman', serif;

    @media (max-width: 600px) {
      font-size: 2rem;
    }
  }
`

export const ExploreForm = styled.form`
  margin-top: 24px;
  padding-bottom: 20px;
  border-bottom: 1px solid #393630;
`

export const FilterFieldset = styled.fieldset`
  min-width: 0;
  margin: 0;
  border: 0;
  padding: 0;

  legend {
    margin-bottom: 12px;
    padding: 0;
    color: #a7b49b;
    font-size: 0.78rem;
    font-weight: 600;
  }
`

export const FilterGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) minmax(120px, 0.7fr) minmax(170px, 1fr);
  gap: 14px;

  @media (max-width: 600px) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
`

export const Field = styled.div`
  min-width: 0;
  display: grid;
  gap: 7px;

  &:first-child {
    @media (max-width: 600px) {
      grid-column: 1 / -1;
    }
  }
`

export const FormLabel = styled.label`
  color: #c9c1b2;
  font-size: 0.8rem;
  font-weight: 600;
`

export const FilterInput = styled.input`
  width: 100%;
  min-width: 0;
  height: 42px;
  border: 1px solid #4a463d;
  border-radius: 4px;
  padding: 0 11px;
  background: #111310;
  color: #f4efe6;
  color-scheme: dark;
  font: inherit;

  &:hover {
    border-color: #77705f;
  }

  &:focus {
    border-color: #e4b34f;
  }
`

export const FilterActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin-top: 15px;
`

export const FormButton = styled.button<{ $secondary?: boolean }>`
  min-height: 40px;
  border: 1px solid ${({ $secondary }) => $secondary ? '#575248' : '#e4b34f'};
  border-radius: 4px;
  padding: 0 16px;
  background: ${({ $secondary }) => $secondary ? '#191a17' : '#dba941'};
  color: ${({ $secondary }) => $secondary ? '#e5dfd3' : '#211b10'};
  font-family: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: ${({ $secondary }) => $secondary ? '#24251f' : '#efbd58'};
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`

export const ValidationMessage = styled.p`
  margin: 12px 0 0;
  color: #e28d83;
  font-size: 0.85rem;
`

export const ScopeNote = styled.p`
  margin: 14px 0 0;
  color: #a8a397;
  font-size: 0.82rem;
  line-height: 1.5;
`

export const ResultSummary = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px 18px;
  margin: 27px 0 13px;
  color: #e4b34f;
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
`

export const StatusText = styled.p`
  margin: 0;
  color: #aaa69c;
  font-size: 0.82rem;
`

export const Alert = styled.div`
  margin: 12px 0;
  border-left: 3px solid #bd695e;
  padding: 10px 12px;
  background: #211715;
  color: #f0b0a7;
  font-size: 0.9rem;
`

export const ResultList = styled.ul`
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`

export const RecordingListItem = styled.li`
  min-width: 0;
`

export const RecordingCard = styled(Link)`
  display: grid;
  gap: 5px;
  min-width: 0;
  border: 1px solid #373831;
  border-left: 3px solid #687c5b;
  border-radius: 3px;
  padding: 14px 16px;
  background: #151713;
  color: inherit;
  text-decoration: none;
  transition: border-color 120ms ease, background-color 120ms ease;

  &:hover {
    border-color: #79715e;
    border-left-color: #d6a542;
    background: #1b1d18;
    text-decoration: none;
  }
`

export const CardTitle = styled.span`
  color: #f2ecdf;
  font: 400 1.18rem/1.3 Georgia, 'Times New Roman', serif;
  overflow-wrap: anywhere;
`

export const CardMetadata = styled.span`
  color: #b6b2a7;
  font-size: 0.84rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
`

export const CardIdentifier = styled.span`
  margin-top: 2px;
  color: #8da084;
  font: 0.72rem/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  overflow-wrap: anywhere;
`

export const LoadMoreRow = styled.div`
  display: flex;
  justify-content: center;
  margin-top: 18px;
`