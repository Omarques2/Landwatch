import { AnalysisKind } from '@prisma/client';
import { scopeDocMatchesToDatasets } from './analysis-dataset-snapshot';

describe('scopeDocMatchesToDatasets', () => {
  const matches = [
    {
      dataset_code: 'LISTA_EMBARGOS_IBAMA',
      category_code: 'LISTA_EMBARGOS_IBAMA',
      doc_normalized: '1',
    },
    {
      dataset_code: 'NOVO_DATASET',
      category_code: 'NOVO',
      doc_normalized: '1',
    },
  ];
  const datasets = [{ dataset_code: 'LISTA_EMBARGOS_IBAMA' }];

  it('drops doc matches from datasets outside the snapshot', () => {
    expect(
      scopeDocMatchesToDatasets(matches, datasets, AnalysisKind.STANDARD).map(
        (row) => row.dataset_code,
      ),
    ).toEqual(['LISTA_EMBARGOS_IBAMA']);
  });

  it('keeps DETER doc matches unchanged', () => {
    expect(
      scopeDocMatchesToDatasets(matches, datasets, AnalysisKind.DETER),
    ).toBe(matches);
  });
});
