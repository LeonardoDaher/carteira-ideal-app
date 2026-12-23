import { describe, expect, it } from 'vitest'
import { multiploDoRisco, paraCsv, resultadoDaOperacao, resumir, type Operacao } from './registroDayTrade'

const op: Operacao = {
  id: '1', data: '2026-12-22', hora: '10:15', ativo: 'WINFUT', lado: 'compra', contratos: 2, multiplicador: 0.2,
  entrada: 168000, saida: 168400, stop: 167800, alvo: 168600, custos: 2, setup: 'Rompimento', seguiuPlano: true, anotacoes: '',
}

describe('registro de day trade', () => {
  it('calcula o resultado já sem os custos, na compra e na venda', () => {
    expect(resultadoDaOperacao(op)).toBeCloseTo(158)
    expect(resultadoDaOperacao({ ...op, lado: 'venda' })).toBeCloseTo(-162)
    expect(multiploDoRisco(op)).toBeCloseTo(158 / 80)
    expect(multiploDoRisco({ ...op, stop: null })).toBeNull()
  })

  it('resume o conjunto e estima o IR só sobre resultado positivo', () => {
    const r = resumir([op, { ...op, id: '2', saida: 167800, custos: 0 }])
    expect(r.resultado).toBeCloseTo(78)
    expect(r.acertoPct).toBe(50)
    expect(r.mediaPerda).toBeCloseTo(-80)
    expect(r.irEstimado).toBeCloseTo(15.6)
    expect(resumir([]).acertoPct).toBeNull()
  })

  it('gera a planilha com vírgula decimal, em ordem de data e sem fórmula em texto', () => {
    const linhas = paraCsv([op, { ...op, id: '2', data: '2026-12-21', anotacoes: '=SOMA(A1)', multiplicador: 0.2 }]).split('\r\n')
    expect(linhas).toHaveLength(3)
    expect(linhas[1].startsWith('2026-12-21;')).toBe(true)
    expect(linhas[1]).toContain(`"'=SOMA(A1)"`)
    expect(linhas[2]).toContain(';0,2;')
  })
})
