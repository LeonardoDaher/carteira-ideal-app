import { useState } from 'react'
import { SNAPSHOT_FUTUROS } from '../data/snapshotFuturos'
import { jurosFuturos, pivos, viesDoDia } from '../domain/dayTrade'
import { analisarSerie, atrPct, rotuloVencimento, ROTULO_LEITURA, type ProdutoFuturo, type SnapshotFuturos } from '../domain/futuros'
import type { AppCtx } from '../state/useAppState'
import { AbasDaTela, type AbaDaTela } from '../ui/AbasDaTela'
import { AvisoEducacional } from '../ui/AvisoEducacional'
import { PainelTradingView, type Cotacao } from '../ui/PainelTradingView'
import { RegistroDayTrade } from '../ui/RegistroDayTrade'
import { VoltarInicio } from '../ui/VoltarInicio'

type AbaDayTrade = 'preMercado' | 'plano'

const ABAS: AbaDaTela<AbaDayTrade>[] = [
  { id: 'preMercado', emoji: '🌅', titulo: 'Pré-mercado', descricao: 'Ásia, EUA, commodities e juros' },
  { id: 'plano', emoji: '📝', titulo: 'Plano de trade', descricao: 'Registro das operações do dia' },
]

export const PAINEIS: { titulo: string; cotacoes: Cotacao[] }[] = [
  {
    titulo: 'Bolsas asiáticas',
    cotacoes: [
      { codigo: 'INDEX:NKY', nome: 'Japão (Nikkei 225)' },
      { codigo: 'INDEX:HSI', nome: 'Hong Kong (Hang Seng)' },
      { codigo: 'SSE:000001', nome: 'China (Xangai)' },
      { codigo: 'INDEX:KSIC', nome: 'Coreia do Sul (Kospi)' },
    ],
  },
  {
    titulo: 'Futuros americanos',
    cotacoes: [
      { codigo: 'FOREXCOM:SPXUSD', nome: 'S&P 500' },
      { codigo: 'FOREXCOM:NSXUSD', nome: 'Nasdaq 100' },
      { codigo: 'FOREXCOM:DJI', nome: 'Dow Jones' },
    ],
  },
  {
    titulo: 'Commodities',
    cotacoes: [
      { codigo: 'TVC:UKOIL', nome: 'Petróleo Brent' },
      { codigo: 'TVC:USOIL', nome: 'Petróleo WTI' },
      { codigo: 'NYSE:VALE', nome: 'Vale em NY (ref. minério)' },
      { codigo: 'TVC:GOLD', nome: 'Ouro' },
    ],
  },
  {
    titulo: 'Juros americanos (dia anterior)',
    cotacoes: [
      { codigo: 'FRED:DGS2', nome: 'Treasury 2 anos' },
      { codigo: 'FRED:DGS10', nome: 'Treasury 10 anos' },
    ],
  },
]

/** Contratos com níveis do pregão anterior no pré-mercado. */
const CONTRATOS_DOS_NIVEIS = ['WIN', 'WDO']

const numero = (v: number, casas = 0) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
const dataBr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

/**
 * Day trade: pré-mercado (cotações de fora, pelo TradingView, e juros do DI pela B3) e plano de trade (registro diário das
 * operações, guardado no aparelho). Estritamente descritivo (D19).
 */
export function DayTrade({ ctx, snapshot = SNAPSHOT_FUTUROS }: { ctx: AppCtx; snapshot?: SnapshotFuturos }) {
  const [aba, setAba] = useState<AbaDayTrade>('preMercado')

  return (
    <div className="screen">
      <VoltarInicio />

      <div className="col" style={{ gap: 4 }}>
        <h1 style={{ fontSize: 21 }}>Day trade</h1>
        <div className="muted small justify">O que olhar antes da abertura e o registro de cada operação, para analisar depois.</div>
      </div>

      <AbasDaTela prefixo="daytrade" rotulo="O que você quer ver" ativa={aba} aoMudar={setAba} abas={ABAS}>
        {aba === 'preMercado' ? <PreMercado tema={ctx.tema} snapshot={snapshot} /> : <RegistroDayTrade produtos={snapshot.produtos} />}
      </AbasDaTela>

      <div className="card-outline small muted justify" style={{ lineHeight: 1.5 }} role="note">
        <strong>Day trade é de alto risco: a maioria das pessoas perde dinheiro, e o prejuízo pode passar da margem depositada.</strong>{' '}
        O que está aqui é informação e conta, não indica compra ou venda.
      </div>

      <AvisoEducacional />
    </div>
  )
}

function PreMercado({ tema, snapshot }: { tema: 'dark' | 'light'; snapshot: SnapshotFuturos }) {
  const di = snapshot.produtos.find((p) => p.tipo === 'taxa')
  const juros = di && snapshot.dataPregao ? jurosFuturos(di, snapshot.dataPregao) : []
  return (
    <div className="col" style={{ gap: 14 }}>
      <Tendencia produtos={snapshot.produtos} dataPregao={snapshot.dataPregao} />

      {PAINEIS.map((p) => (
        <PainelTradingView key={p.titulo} titulo={p.titulo} cotacoes={p.cotacoes} tema={tema} />
      ))}

      {CONTRATOS_DOS_NIVEIS.flatMap((codigo) => snapshot.produtos.find((p) => p.codigo === codigo) ?? []).map((p) => (
        <Niveis key={p.codigo} produto={p} dataPregao={snapshot.dataPregao} />
      ))}

      {juros.length > 0 && (
        <div className="card col" style={{ gap: 8 }}>
          <h2 className="titulo-setor font-display">Juros futuro no Brasil (DI)</h2>
          <table className="small" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr className="muted">
                <th style={{ textAlign: 'left' }}>Vencimento</th>
                <th style={{ textAlign: 'right' }}>Taxa ao ano</th>
                <th style={{ textAlign: 'right' }}>No dia</th>
              </tr>
            </thead>
            <tbody>
              {juros.map((j) => (
                <tr key={j.ticker}>
                  <td style={{ padding: '4px 0' }}>{j.ticker} · {rotuloVencimento(j.vencimento)}</td>
                  <td style={{ textAlign: 'right' }}>{numero(j.taxa, 2)}%</td>
                  <td style={{ textAlign: 'right' }}>{j.variacaoPb === null ? '-' : `${j.variacaoPb > 0 ? '+' : ''}${numero(j.variacaoPb)} pb`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="muted small">Ajuste da B3 no pregão de {dataBr(snapshot.dataPregao!)}.</div>
        </div>
      )}

      <div className="muted small justify">
        Cotações internacionais fornecidas pelo TradingView, que podem ter atraso. Os futuros americanos são mostrados por
        contratos que acompanham o índice fora do pregão (CFDs), não pelos futuros da CME. O quadro gratuito não traz o preço
        do minério de ferro: a ação da Vale em Nova York serve de referência, mas não é a cotação do minério.
      </div>
    </div>
  )
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="small" style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
      <span className="muted">{rotulo}</span>
      <strong>{valor}</strong>
    </div>
  )
}

/** Tendência (a mesma leitura da aba Tendência de Futuros) e viés de partida do WIN e do WDO. */
function Tendencia({ produtos, dataPregao }: { produtos: ProdutoFuturo[]; dataPregao: string | null }) {
  const linhas = CONTRATOS_DOS_NIVEIS.flatMap((codigo) => {
    const produto = produtos.find((p) => p.codigo === codigo)
    const c = produto?.contratos.find((x) => x.ticker === produto.vertice) ?? produto?.contratos[0]
    const analise = produto && analisarSerie(produto.serie)
    if (!produto || !c || c.maxima === null || c.minima === null || !analise) return []
    const fechamento = c.ultimo ?? c.ajuste
    const dia = c.ajusteAnterior ? (c.ajuste / c.ajusteAnterior - 1) * 100 : null
    return [{ produto, analise, dia, vies: viesDoDia(c.maxima, c.minima, fechamento), pivo: pivos(c.maxima, c.minima, fechamento).pivo }]
  })
  if (!linhas.length) return null
  return (
    <div className="card col" style={{ gap: 10 }}>
      <h2 className="titulo-setor font-display">Tendência e viés do dia</h2>
      {linhas.map(({ produto, analise, dia, vies, pivo }) => (
        <div key={produto.codigo} className="card-outline col" style={{ gap: 4 }}>
          <strong>{produto.apelido}</strong>
          <Linha rotulo="Tendência (médias de 21 e 80 pregões)" valor={ROTULO_LEITURA[analise.leitura]} />
          <Linha rotulo="Viés de partida" valor={vies[0].toUpperCase() + vies.slice(1)} />
          <Linha rotulo="Pivô (referência do dia)" valor={numero(pivo, produto.tick < 1 ? 1 : 0)} />
          {dia !== null && <Linha rotulo="Ajuste no último pregão" valor={`${dia > 0 ? '+' : ''}${numero(dia, 2)}%`} />}
        </div>
      ))}
      <div className="muted small justify">
        O viés compara o fechamento do pregão de {dataPregao ? dataBr(dataPregao) : '-'} com o pivô: acima é positivo, abaixo é
        negativo, perto é neutro. É uma leitura do passado, não uma previsão: notícias e a abertura lá fora podem mudar o dia.
      </div>
    </div>
  )
}

/** Níveis do último pregão do vencimento mais negociado. */
function Niveis({ produto, dataPregao }: { produto: ProdutoFuturo; dataPregao: string | null }) {
  const c = produto.contratos.find((x) => x.ticker === produto.vertice) ?? produto.contratos[0]
  if (!c || c.maxima === null || c.minima === null) return null
  const fechamento = c.ultimo ?? c.ajuste
  const p = pivos(c.maxima, c.minima, fechamento)
  const atr = atrPct(produto.serie)
  const casas = produto.tick < 1 ? 1 : 0
  const niveis: [string, number][] = [
    ['Resistência 2', p.r2],
    ['Resistência 1', p.r1],
    ['Máxima anterior', c.maxima],
    ['Pivô', p.pivo],
    ['Ajuste', c.ajuste],
    ['Fechamento', fechamento],
    ['Mínima anterior', c.minima],
    ['Suporte 1', p.s1],
    ['Suporte 2', p.s2],
  ]
  return (
    <div className="card col" style={{ gap: 6 }}>
      <h2 className="titulo-setor font-display">Níveis para hoje: {c.ticker}</h2>
      {niveis.sort((a, b) => b[1] - a[1]).map(([nome, valor]) => (
        <Linha key={nome} rotulo={nome} valor={numero(valor, casas)} />
      ))}
      {atr !== null && <Linha rotulo="Amplitude média de um dia (14 pregões)" valor={`${numero((atr / 100) * fechamento, casas)} pts`} />}
      <div className="muted small">Calculados com o pregão de {dataPregao ? dataBr(dataPregao) : '-'} (B3).</div>
    </div>
  )
}
