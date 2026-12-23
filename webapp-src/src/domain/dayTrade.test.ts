import { describe, expect, it } from 'vitest'
import { contasDoPlano, errosDoPlano, jurosFuturos, pivos, viesDoDia, type PlanoDeTrade } from './dayTrade'
import { puDI, diasUteisAproximados, dataVencimentoDI, type ProdutoFuturo } from './futuros'

const plano: PlanoDeTrade = {
  lado: 'compra', entrada: 168000, stop: 167800, alvo: 168400, contratos: 2,
  multiplicador: 0.2, custoPorContrato: 1, perdaMaximaDia: 300,
}

describe('plano de trade', () => {
  it('soma o custo à perda, tira do ganho e desconta 20% de IR', () => {
    const c = contasDoPlano(plano)
    expect(c.perdaNoStop).toBeCloseTo(82)
    expect(c.ganhoNoAlvo).toBeCloseTo(158)
    expect(c.ganhoAposIr).toBeCloseTo(126.4)
    expect(c.contratosQueCabem).toBe(7)
    expect(c.stopsAteOLimite).toBe(3)
  })

  it('acusa stop e alvo do lado errado', () => {
    expect(errosDoPlano(plano)).toEqual([])
    expect(errosDoPlano({ ...plano, lado: 'venda' })).toHaveLength(2)
  })

  it('não informa limite sem perda máxima do dia', () => {
    const c = contasDoPlano({ ...plano, perdaMaximaDia: 0 })
    expect(c.contratosQueCabem).toBeNull()
    expect(c.stopsAteOLimite).toBeNull()
  })
})

describe('pivôs', () => {
  it('usa máxima, mínima e fechamento do pregão anterior', () => {
    expect(pivos(110, 90, 100)).toEqual({ r2: 120, r1: 110, pivo: 100, s1: 90, s2: 80 })
  })
})

describe('viés do dia', () => {
  it('compara o fechamento com o pivô, com faixa neutra', () => {
    expect(viesDoDia(110, 90, 108)).toBe('positivo')
    expect(viesDoDia(110, 90, 92)).toBe('negativo')
    expect(viesDoDia(110, 90, 101)).toBe('neutro')
  })
})

describe('juros futuros', () => {
  it('compara a taxa do ajuste com a do ajuste anterior, em pontos-base', () => {
    const hoje = '2026-12-18'
    const du = diasUteisAproximados(hoje, dataVencimentoDI('2028-01'))
    const di = {
      contratos: [{ ticker: 'DI1F28', vencimento: '2028-01', ajuste: puDI(13.1, du), ajusteAnterior: puDI(13, du + 1) }],
    } as ProdutoFuturo
    const [juro] = jurosFuturos(di, hoje)
    expect(juro.taxa).toBeCloseTo(13.1)
    expect(juro.variacaoPb).toBeCloseTo(10)
  })
})
