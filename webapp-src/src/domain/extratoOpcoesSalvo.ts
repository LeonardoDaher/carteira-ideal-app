// O que a pessoa tem guardado de opções neste aparelho (localStorage). É a mesma fonte para a aba Imposto do Simule Opções
// e para o cartão de Imposto de renda do Meus Ativos, para os dois mostrarem o mesmo número.
import type { NegocioOpcao } from './extratoOpcoesB3'
import type { OperacaoIr } from './impostoOpcoes'

export const CHAVE_OPCOES_MANUAIS = 'carteira-ideal:imposto-opcoes:v1'
export const CHAVE_OPCOES_B3 = 'carteira-ideal:imposto-opcoes-b3:v1'

export interface ExtratoSalvo { negocios: NegocioOpcao[]; exercidas: string[]; ignoradas: number; arquivos: string[]; avisos: string[] }
export const EXTRATO_VAZIO: ExtratoSalvo = { negocios: [], exercidas: [], ignoradas: 0, arquivos: [], avisos: [] }

export function lerExtratoSalvo(): ExtratoSalvo {
  try {
    const b = JSON.parse(window.localStorage.getItem(CHAVE_OPCOES_B3) ?? 'null')
    return b && Array.isArray(b.negocios) ? { ...EXTRATO_VAZIO, ...b } : EXTRATO_VAZIO
  } catch {
    return EXTRATO_VAZIO
  }
}

export function gravarExtratoSalvo(extrato: ExtratoSalvo): void {
  try { window.localStorage.setItem(CHAVE_OPCOES_B3, JSON.stringify(extrato)) } catch { /* sem armazenamento: segue só na memória */ }
}

export function lerOperacoesManuais(): OperacaoIr[] {
  try {
    const bruto = JSON.parse(window.localStorage.getItem(CHAVE_OPCOES_MANUAIS) ?? '[]')
    return Array.isArray(bruto) ? bruto.filter((o) => o && typeof o.data === 'string' && Number.isFinite(o.resultado)) : []
  } catch {
    return []
  }
}

const chaveDe = (n: NegocioOpcao) => [n.data, n.codigo, n.lado, n.quantidade, n.preco, n.valor].join('|')

/**
 * Soma um arquivo novo ao que já estava guardado. Reenviar o mesmo período não duplica; negócios idênticos dentro de um
 * mesmo arquivo (duas ordens iguais no dia) continuam valendo os dois.
 */
export function acrescentarNegocios(extrato: ExtratoSalvo, novos: NegocioOpcao[], arquivo: string): ExtratoSalvo {
  const jaTem = new Map<string, number>()
  for (const n of extrato.negocios) jaTem.set(chaveDe(n), (jaTem.get(chaveDe(n)) ?? 0) + 1)
  const faltam = novos.filter((n) => {
    const resta = jaTem.get(chaveDe(n)) ?? 0
    if (resta > 0) jaTem.set(chaveDe(n), resta - 1)
    return resta === 0
  })
  if (faltam.length === 0) return extrato
  return { ...extrato, negocios: [...extrato.negocios, ...faltam], arquivos: [...new Set([...extrato.arquivos, arquivo])] }
}
