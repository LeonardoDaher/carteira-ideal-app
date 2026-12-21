import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SimuleOpcoes } from './SimuleOpcoes'
import type { AppCtx } from '../state/useAppState'
import type { SerieOpcao, SnapshotOpcoes } from '../domain/opcoes'

const ctx = { screen: 'simuleOpcoes', setScreen: vi.fn() } as unknown as AppCtx
const serie = (codigo: string, tipo: 'call' | 'put', strike: number, ultimo: number): SerieOpcao => ({
  codigo, tipo, estilo: 'europeia', strike, vencimento: '2026-12-16', ultimo, dataUltimo: '2026-12-04', variacao: null, negocios: 20, volume: 5_000_000,
})
const snapshot: SnapshotOpcoes = {
  geradoEm: '2026-12-05T01:00:00Z', dataPregao: '2026-12-04', fonte: 'B3',
  ativos: [{
    ticker: 'IBOV11', nome: 'IBOVESPA', cotacao: 165000, dataCotacao: '2026-12-04', variacao: 0.5, volumeOpcoes: 9_000_000, lote: 1, indice: true,
    series: [serie('IBOVL165', 'call', 165000, 2500), serie('IBOVX165', 'put', 165000, 2400)],
  }],
}

describe('Simule Opções: Ibovespa (IBOV11)', () => {
  it('aparece na lista de séries, com a nota de que os valores são em pontos', () => {
    render(<SimuleOpcoes ctx={ctx} snapshot={snapshot} />)
    expect(screen.getByTestId('nota-indice').textContent).toMatch(/pontos.*R\$ 1,00 por contrato/)
    expect(document.body.textContent).toMatch(/IBOVL165/)
  })

  it('a aba Roda explica que não se aplica ao índice', () => {
    render(<SimuleOpcoes ctx={ctx} snapshot={snapshot} />)
    fireEvent.click(screen.getByRole('tab', { name: /Roda/ }))
    expect(screen.getByTestId('roda-indice').textContent).toMatch(/não se aplica ao índice/)
  })
})
