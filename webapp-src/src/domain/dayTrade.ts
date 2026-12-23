// Day trade: contas do pré-mercado (juros do DI) e do diário de trade. Estritamente descritivo (D19): níveis e contas sobre o
// que a própria pessoa informa, sem indicar compra, venda ou preço.
import { curvaDI, diasUteisAproximados, taxaDoPU, type ProdutoFuturo } from './futuros'

export interface JuroFuturo {
  ticker: string
  vencimento: string
  /** Taxa implícita no ajuste do pregão, % ao ano. */
  taxa: number
  /** Diferença para o ajuste anterior, em pontos-base. null sem ajuste anterior. */
  variacaoPb: number | null
}

/** Contratos de janeiro do DI1 (os mais acompanhados), sem o que está perto de vencer. */
export function jurosFuturos(di: ProdutoFuturo, dataPregao: string, maximo = 5): JuroFuturo[] {
  const janeiros = di.contratos.filter((c) => c.vencimento.endsWith('-01'))
  return curvaDI(janeiros, dataPregao)
    .filter((p) => p.diasUteis > 21)
    .slice(0, maximo)
    .map((p) => {
      const anterior = di.contratos.find((c) => c.ticker === p.ticker)?.ajusteAnterior
      // O ajuste anterior está a um dia útil a mais do vencimento.
      const taxaAnterior = anterior ? taxaDoPU(anterior, diasUteisAproximados(dataPregao, p.data) + 1) : null
      return { ticker: p.ticker, vencimento: p.vencimento, taxa: p.taxa, variacaoPb: taxaAnterior === null ? null : (p.taxa - taxaAnterior) * 100 }
    })
}

export interface Pivos {
  r2: number
  r1: number
  pivo: number
  s1: number
  s2: number
}

/** Pontos de pivô clássicos, a partir da máxima, da mínima e do fechamento do pregão anterior. */
export function pivos(maxima: number, minima: number, fechamento: number): Pivos {
  const pivo = (maxima + minima + fechamento) / 3
  return {
    r2: pivo + (maxima - minima),
    r1: 2 * pivo - minima,
    pivo,
    s1: 2 * pivo - maxima,
    s2: pivo - (maxima - minima),
  }
}

export type Vies = 'positivo' | 'negativo' | 'neutro'

/** Distância do pivô, em fração da amplitude do pregão, abaixo da qual o viés é neutro. */
export const FAIXA_NEUTRA_DO_PIVO = 0.1

/** Viés de partida: onde o pregão anterior fechou em relação ao pivô. Descreve o que já aconteceu, não prevê o dia. */
export function viesDoDia(maxima: number, minima: number, fechamento: number): Vies {
  const distancia = fechamento - pivos(maxima, minima, fechamento).pivo
  if (Math.abs(distancia) <= (maxima - minima) * FAIXA_NEUTRA_DO_PIVO) return 'neutro'
  return distancia > 0 ? 'positivo' : 'negativo'
}

/** Alíquota do IR sobre o ganho em day trade. */
export const IR_DAY_TRADE = 0.2

export interface PlanoDeTrade {
  lado: 'compra' | 'venda'
  entrada: number
  stop: number
  alvo: number
  contratos: number
  multiplicador: number
  /** Corretagem e taxas de ida e volta, por contrato, em reais. */
  custoPorContrato: number
  /** Quanto a pessoa aceita perder no dia, em reais. 0 = não informado. */
  perdaMaximaDia: number
}

export interface ContasDoPlano {
  /** Perda no stop, já com custos (valor positivo). */
  perdaNoStop: number
  /** Ganho no alvo, já sem custos. */
  ganhoNoAlvo: number
  /** Ganho no alvo depois do IR de 20%. */
  ganhoAposIr: number
  /** Ganho líquido dividido pela perda líquida. null se não houver perda. */
  riscoRetorno: number | null
  /** Contratos que cabem na perda máxima do dia. null sem perda máxima informada. */
  contratosQueCabem: number | null
  /** Quantas operações seguidas no stop esgotam a perda máxima do dia. null sem perda máxima ou se uma só já passa. */
  stopsAteOLimite: number | null
}

/** Stop e alvo do lado errado da entrada: compra pede stop abaixo e alvo acima; venda, o contrário. */
export function errosDoPlano(p: PlanoDeTrade): string[] {
  const sinal = p.lado === 'compra' ? 1 : -1
  const erros: string[] = []
  if ((p.entrada - p.stop) * sinal <= 0) erros.push(`Na ${p.lado}, o stop fica ${p.lado === 'compra' ? 'abaixo' : 'acima'} da entrada.`)
  if ((p.alvo - p.entrada) * sinal <= 0) erros.push(`Na ${p.lado}, o alvo fica ${p.lado === 'compra' ? 'acima' : 'abaixo'} da entrada.`)
  return erros
}

export function contasDoPlano(p: PlanoDeTrade): ContasDoPlano {
  const riscoPorContrato = Math.abs(p.entrada - p.stop) * p.multiplicador + p.custoPorContrato
  const ganhoPorContrato = Math.abs(p.alvo - p.entrada) * p.multiplicador - p.custoPorContrato
  const perdaNoStop = riscoPorContrato * p.contratos
  const ganhoNoAlvo = ganhoPorContrato * p.contratos
  const temLimite = p.perdaMaximaDia > 0 && riscoPorContrato > 0
  return {
    perdaNoStop,
    ganhoNoAlvo,
    ganhoAposIr: ganhoNoAlvo > 0 ? ganhoNoAlvo * (1 - IR_DAY_TRADE) : ganhoNoAlvo,
    riscoRetorno: perdaNoStop > 0 ? ganhoNoAlvo / perdaNoStop : null,
    contratosQueCabem: temLimite ? Math.floor(p.perdaMaximaDia / riscoPorContrato + 1e-9) : null,
    stopsAteOLimite: temLimite && perdaNoStop > 0 && perdaNoStop <= p.perdaMaximaDia ? Math.floor(p.perdaMaximaDia / perdaNoStop + 1e-9) : null,
  }
}
