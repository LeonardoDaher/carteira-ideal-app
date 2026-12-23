// Registro das operações de day trade: guarda o plano (stop e alvo) e o que aconteceu (saída), para analisar depois.
import { IR_DAY_TRADE } from './dayTrade'

export type Estrategia = 'tendencia' | 'lateralidade'

export const NOME_ESTRATEGIA: Record<Estrategia, string> = { tendencia: 'Tendência', lateralidade: 'Lateralidade' }

export interface Operacao {
  id: string
  /** AAAA-MM-DD */
  data: string
  /** HH:MM, opcional. */
  hora: string
  ativo: string
  lado: 'compra' | 'venda'
  contratos: number
  /** Reais por ponto (ou por unidade de preço) de um contrato; 1 nas ações. */
  multiplicador: number
  entrada: number
  saida: number
  /** null quando a pessoa não definiu. */
  stop: number | null
  alvo: number | null
  /** Corretagem e taxas da operação inteira, em reais. */
  custos: number
  setup: string
  seguiuPlano: boolean
  anotacoes: string
  /** Marcada antes da entrada. Ausente nas operações registradas antes de o campo existir. */
  estrategia?: Estrategia
  /** Há uma imagem do gráfico guardada no aparelho com o id da operação. */
  temImagem?: boolean
}

/** Resultado em reais, já sem os custos e antes do IR. */
export function resultadoDaOperacao(o: Operacao): number {
  const sinal = o.lado === 'compra' ? 1 : -1
  return (o.saida - o.entrada) * sinal * o.multiplicador * o.contratos - o.custos
}

/** Resultado em múltiplos do risco planejado (distância até o stop). null sem stop. */
export function multiploDoRisco(o: Operacao): number | null {
  if (o.stop === null) return null
  const risco = Math.abs(o.entrada - o.stop) * o.multiplicador * o.contratos
  return risco > 0 ? resultadoDaOperacao(o) / risco : null
}

export interface Resumo {
  operacoes: number
  resultado: number
  ganhos: number
  perdas: number
  /** % das operações com resultado positivo. null sem operação. */
  acertoPct: number | null
  mediaGanho: number | null
  /** Valor negativo. */
  mediaPerda: number | null
  /** 20% sobre o resultado positivo do conjunto. Não considera prejuízo de outros meses nem o IR retido na fonte. */
  irEstimado: number
}

export function resumir(operacoes: Operacao[]): Resumo {
  const resultados = operacoes.map(resultadoDaOperacao)
  const soma = (v: number[]) => v.reduce((a, b) => a + b, 0)
  const ganhos = resultados.filter((r) => r > 0)
  const perdas = resultados.filter((r) => r < 0)
  const resultado = soma(resultados)
  return {
    operacoes: operacoes.length,
    resultado,
    ganhos: ganhos.length,
    perdas: perdas.length,
    acertoPct: operacoes.length ? (ganhos.length / operacoes.length) * 100 : null,
    mediaGanho: ganhos.length ? soma(ganhos) / ganhos.length : null,
    mediaPerda: perdas.length ? soma(perdas) / perdas.length : null,
    irEstimado: resultado > 0 ? resultado * IR_DAY_TRADE : 0,
  }
}

/** Planilha do registro, no formato que o Excel em português abre direto: ponto e vírgula e vírgula decimal. */
export function paraCsv(operacoes: Operacao[]): string {
  const numero = (v: number | null) => (v === null ? '' : String(Math.round(v * 10000) / 10000).replace('.', ','))
  // Texto que começa com =, +, - ou @ seria lido como fórmula pela planilha: o apóstrofo impede.
  const texto = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`
  const cabecalho = ['Data', 'Hora', 'Ativo', 'Lado', 'Contratos', 'Valor por ponto', 'Entrada', 'Saída', 'Stop', 'Alvo', 'Custos', 'Resultado', 'Múltiplo do risco', 'Setup', 'Seguiu o plano', 'Anotações', 'Estratégia']
  const linhas = ordenar(operacoes).map((o) =>
    [
      o.data, o.hora, texto(o.ativo), o.lado, numero(o.contratos), numero(o.multiplicador), numero(o.entrada), numero(o.saida),
      numero(o.stop), numero(o.alvo), numero(o.custos), numero(resultadoDaOperacao(o)), numero(multiploDoRisco(o)), texto(o.setup),
      o.seguiuPlano ? 'sim' : 'não', texto(o.anotacoes), o.estrategia ? NOME_ESTRATEGIA[o.estrategia] : '',
    ].join(';'),
  )
  return [cabecalho.join(';'), ...linhas].join('\r\n')
}

/** Da mais antiga para a mais nova. */
export function ordenar(operacoes: Operacao[]): Operacao[] {
  return [...operacoes].sort((a, b) => `${a.data} ${a.hora}`.localeCompare(`${b.data} ${b.hora}`))
}
