import type { Estrategia } from '../domain/registroDayTrade'

// Desenhos de exemplo, com candles inventados: mostram o formato de cada estratégia, não são gráfico de ativo.
// Cada candle é [abertura, máxima, mínima, fechamento] numa escala de 0 (embaixo) a 100 (em cima).
type Candle = [number, number, number, number]

const TENDENCIA: Candle[] = [
  [10, 20, 7, 18], [18, 30, 16, 28], [28, 40, 26, 37], [37, 39, 29, 31], [31, 33, 23, 25], [25, 36, 23, 34],
  [34, 49, 32, 47], [47, 61, 45, 58], [58, 60, 50, 52], [52, 54, 43, 45], [45, 57, 42, 55], [55, 70, 53, 68],
  [68, 82, 66, 79], [79, 92, 76, 89],
]

const LATERALIDADE: Candle[] = [
  [50, 66, 47, 63], [63, 79, 60, 72], [72, 75, 55, 58], [58, 60, 38, 41], [41, 43, 22, 30], [30, 47, 26, 45],
  [45, 62, 43, 60], [60, 78, 58, 71], [71, 73, 52, 54], [54, 56, 36, 39], [39, 41, 21, 31], [31, 50, 29, 47],
  [47, 65, 45, 62], [62, 74, 56, 58],
]

const LARGURA = 320
const ALTURA = 180
const x = (i: number) => 14 + i * 20.5
const y = (v: number) => 164 - v * 1.48

interface Marca {
  indice: number
  lado: 'compra' | 'venda'
  texto: string
}

const EXEMPLOS: Record<Estrategia, { titulo: string; candles: Candle[]; linhas: { valor: number; texto: string }[]; marcas: Marca[]; explicacao: string }> = {
  tendencia: {
    titulo: 'Tendência',
    candles: TENDENCIA,
    linhas: [{ valor: 30, texto: 'stop abaixo do último fundo' }],
    marcas: [{ indice: 10, lado: 'compra', texto: 'entrada' }],
    explicacao: 'Topos e fundos subindo. A entrada vem na retomada, depois do recuo, com o stop abaixo do fundo. Na baixa, é o espelho.',
  },
  lateralidade: {
    titulo: 'Lateralidade',
    candles: LATERALIDADE,
    linhas: [{ valor: 79, texto: 'resistência' }, { valor: 21, texto: 'suporte' }],
    marcas: [{ indice: 7, lado: 'venda', texto: 'venda' }, { indice: 11, lado: 'compra', texto: 'compra' }],
    explicacao: 'Preço indo e voltando entre suporte e resistência. As entradas vêm nas bordas, depois da rejeição; no meio não há referência.',
  },
}

export function IlustracaoEstrategia({ estrategia }: { estrategia: Estrategia }) {
  const e = EXEMPLOS[estrategia]
  return (
    <figure className="card-outline col" style={{ gap: 6, margin: 0 }}>
      <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} width="100%" role="img" aria-label={`Exemplo de ${e.titulo.toLowerCase()} em candles`}>
        {e.linhas.map((l) => (
          <g key={l.texto}>
            <line x1="4" x2={LARGURA - 4} y1={y(l.valor)} y2={y(l.valor)} stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="5 4" />
            <text x={LARGURA - 4} y={y(l.valor) + (l.valor > 50 ? -5 : 14)} textAnchor="end" fontSize="11" fill="var(--text-muted)">{l.texto}</text>
          </g>
        ))}
        {e.candles.map(([abertura, maxima, minima, fechamento], i) => {
          const cor = fechamento >= abertura ? 'var(--success)' : 'var(--danger)'
          return (
            <g key={i}>
              <line x1={x(i)} x2={x(i)} y1={y(maxima)} y2={y(minima)} stroke={cor} strokeWidth="1.5" />
              <rect x={x(i) - 6} y={y(Math.max(abertura, fechamento))} width="12" height={Math.abs(fechamento - abertura) * 1.48} rx="1.5" fill={cor} />
            </g>
          )
        })}
        {e.marcas.map((m) => {
          const [, maxima, minima] = e.candles[m.indice]
          const compra = m.lado === 'compra'
          const ponta = compra ? y(minima) + 4 : y(maxima) - 4
          const base = compra ? ponta + 10 : ponta - 10
          return (
            <g key={m.indice}>
              <path d={`M ${x(m.indice)} ${ponta} L ${x(m.indice) - 6} ${base} L ${x(m.indice) + 6} ${base} Z`} fill="var(--accent)" />
              <text x={x(m.indice) + 10} y={compra ? base : base + 8} fontSize="11" fontWeight="700" fill="var(--text)">{m.texto}</text>
            </g>
          )
        })}
      </svg>
      <figcaption className="small muted">
        <strong>{e.titulo}.</strong> {e.explicacao} Desenho de exemplo, não é indicação de compra ou venda.
      </figcaption>
    </figure>
  )
}
