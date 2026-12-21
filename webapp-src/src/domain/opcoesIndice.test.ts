import { describe, expect, it } from 'vitest'
import { loteDoAtivo, tipoVencimento } from './opcoes'
import type { AtivoComOpcoes, SerieOpcao, SnapshotOpcoes } from './opcoes'
import { FILTRO_PREMIOS_PADRAO, calcularTopPremios } from './premios'

const serie = (codigo: string, tipo: 'call' | 'put', strike: number, ultimo: number, vencimento = '2026-12-16'): SerieOpcao => ({
  codigo, tipo, estilo: 'europeia', strike, vencimento, ultimo, dataUltimo: '2026-12-04', variacao: null, negocios: 50, volume: 1_000_000,
})

describe('opções sobre o Ibovespa (IBOV11)', () => {
  it('o lote do índice é 1 contrato; ações e ETFs seguem em 100', () => {
    expect(loteDoAtivo({ lote: 1, indice: true })).toBe(1)
    expect(loteDoAtivo({ lote: 100 })).toBe(100)
    expect(loteDoAtivo({ lote: 1 })).toBe(100) // ETF com lote 1 no cadastro: o app usa 100
    expect(loteDoAtivo({ lote: 200 })).toBe(200)
  })

  it('o vencimento de quarta-feira perto do dia 15 é o mensal do índice', () => {
    expect(tipoVencimento('2026-12-16')).toBe('mensal') // quarta
    expect(tipoVencimento('2027-01-13')).toBe('mensal') // quarta
    expect(tipoVencimento('2026-12-23')).toBe('semanal') // quarta fora da janela
    expect(tipoVencimento('2026-12-18')).toBe('mensal') // sexta de opções de ações, como antes
  })

  it('o Top 15 de prêmios não inclui o índice', () => {
    const indice: AtivoComOpcoes = {
      ticker: 'IBOV11', nome: 'Ibovespa', cotacao: 165000, volumeOpcoes: 1, lote: 1, indice: true,
      series: [serie('IBOVX1', 'put', 150000, 1500)],
    }
    const snapshot: SnapshotOpcoes = { geradoEm: '', dataPregao: '2026-12-04', fonte: 'B3', ativos: [indice] }
    expect(calcularTopPremios(snapshot, { ...FILTRO_PREMIOS_PADRAO, vencimentos: 'todos', chanceMaxima: null }, 13.75)).toEqual([])
  })
})
