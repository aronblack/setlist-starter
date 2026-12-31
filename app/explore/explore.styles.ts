import styled from 'styled-components'

export const ExploreShell = styled.main`
  width: min(100% - 48px, 1100px);
  margin: 0 auto;
  padding: 48px 0 90px;
  color: #34382d;

  & :focus-visible {
    outline: 3px solid #b85a38;
    outline-offset: 3px;
  }

  @media (max-width: 600px) {
    width: calc(100% - 32px);
    padding-top: 32px;
  }
`

export const ExploreHeader = styled.header`
  border-top: 4px solid #d6a83b;
  padding: 24px 0 26px;
  border-bottom: 1px solid #b5b39a;

  p {
    margin: 0 0 10px;
    color: #536039;
    font: 700 0.72rem/1.3 ui-monospace, monospace;
  }

  h1 {
    margin: 0;
    color: #075054;
    font: 400 3.5rem/1.08 Georgia, serif;

    @media (max-width: 600px) {
      font-size: 2.4rem;
    }
  }
`

export const ExploreForm = styled.form`
  margin-top: 24px;
  padding-bottom: 20px;
  border-bottom: 1px solid #b5b39a;
`

export const FilterFieldset = styled.fieldset`
  min-width: 0;
  margin: 0;
  border: 0;
  padding: 0;

  legend {
    margin-bottom: 12px;
    padding: 0;
    color: #536039;
    font-size: 0.8rem;
    font-weight: 700;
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

  @media (max-width: 600px) {
    &:first-child {
      grid-column: 1 / -1;
    }
  }
`

export const FormLabel = styled.label`
  color: #34382d;
  font-size: 0.8rem;
  font-weight: 700;
`

export const FilterInput = styled.input`
  width: 100%;
  min-width: 0;
  min-height: 44px;
  border: 1px solid #8a9079;
  border-radius: 3px;
  padding: 0 11px;
  background: #fffdf6;
  color: #34382d;
  font: inherit;

  &:hover {
    border-color: #075054;
  }
`

export const FilterActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin-top: 15px;
`

export const FormButton = styled.button<{ $secondary?: boolean }>`
  min-height: 44px;
  border: 1px solid #075054;
  border-radius: 3px;
  padding: 8px 16px;
  background: ${({ $secondary }) => $secondary ? 'transparent' : '#075054'};
  color: ${({ $secondary }) => $secondary ? '#075054' : '#fffdf6'};
  font-family: inherit;
  font-size: 0.88rem;
  font-weight: 700;
  line-height: 1.2;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: ${({ $secondary }) => $secondary ? '#e5e6d3' : '#0c6466'};
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`

export const ValidationMessage = styled.p`
  margin: 12px 0 0;
  color: #9a382a;
  font-size: 0.85rem;
`

export const ScopeNote = styled.p`
  margin: 14px 0 0;
  color: #59604f;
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
  color: #075054;
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
`

export const StatusText = styled.p`
  margin: 0;
  color: #59604f;
  font-size: 0.82rem;
`

export const Alert = styled.div`
  margin: 12px 0;
  border-left: 3px solid #b85a38;
  padding: 10px 12px;
  background: #f3ded0;
  color: #772f27;
  font-size: 0.9rem;
`

export const ResultList = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
  border-top: 2px solid #075054;
`

export const RecordingListItem = styled.li`
  min-width: 0;
`

export const RecordingCard = styled.article`
  display: grid;
  gap: 5px;
  min-width: 0;
  border-bottom: 1px solid #c9c7af;
  padding: 18px 4px;
  color: inherit;

  .concert-date {
    color: #9a482f;
    font: 700 0.82rem/1.4 ui-monospace, monospace;
  }

  .concert-alternatives {
    margin-top: 8px;
  }

  .concert-alternatives summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    color: #075054;
    font-weight: 700;
    cursor: pointer;
  }

  .concert-alternatives summary .concert-chevron { margin-left: 6px; transition: transform 120ms ease; }
  .concert-alternatives[open] summary .concert-chevron { transform: rotate(180deg); }

  .concert-alternatives ul {
    display: grid;
    gap: 8px;
    margin: 8px 0 0;
    padding: 0 0 0 16px;
    list-style: none;
  }

  .concert-alternatives li {
    display: grid;
    grid-template-columns: 110px minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 10px;
    border-left: 2px solid #79834b;
    padding: 8px 10px;
  }

  .concert-alternatives strong {
    color: #075054;
  }

  .concert-alternatives span,
  .concert-alternatives small {
    color: #59604f;
    overflow-wrap: anywhere;
  }

  .concert-alternatives a,
  .concert-detail-link {
    color: #075054;
    font-size: 0.82rem;
    font-weight: 700;
  }

  @media (max-width: 700px) {
    .concert-alternatives li {
      grid-template-columns: 1fr;
    }
  }
`

export const CardTitle = styled.span`
  color: #075054;
  font: 400 1.3rem/1.3 Georgia, serif;
  overflow-wrap: anywhere;
`

export const CardMetadata = styled.span`
  color: #4c5342;
  font-size: 0.84rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
`

export const CardIdentifier = styled.span`
  margin-top: 2px;
  color: #536039;
  font: 0.72rem/1.4 ui-monospace, monospace;
  overflow-wrap: anywhere;
`

export const LoadMoreRow = styled.div`
  display: flex;
  justify-content: center;
  margin-top: 18px;
`