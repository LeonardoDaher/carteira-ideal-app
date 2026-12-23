/**
 * Quadro de cotações do TradingView em iframe, sem carregar o script deles no nosso domínio (a CSP libera só o quadro, em
 * frame-src). As cotações são do TradingView e podem ter atraso. Os códigos são instrumentos que o quadro gratuito mostra.
 */
export interface Cotacao {
  codigo: string
  nome: string
}

export function enderecoDoPainel(grupo: string, cotacoes: Cotacao[], tema: 'dark' | 'light') {
  const config = {
    width: '100%',
    height: '100%',
    colorTheme: tema,
    isTransparent: true,
    showSymbolLogo: false,
    symbolsGroups: [{ name: grupo, symbols: cotacoes.map((c) => ({ name: c.codigo, displayName: c.nome })) }],
  }
  return `https://www.tradingview-widget.com/embed-widget/market-quotes/?locale=br#${encodeURIComponent(JSON.stringify(config))}`
}

export function PainelTradingView({ titulo, cotacoes, tema }: { titulo: string; cotacoes: Cotacao[]; tema: 'dark' | 'light' }) {
  const src = enderecoDoPainel(titulo, cotacoes, tema)
  return (
    <div className="card col" style={{ gap: 8 }}>
      <h2 className="titulo-setor font-display">{titulo}</h2>
      <iframe
        key={src}
        src={src}
        title={`Cotações: ${titulo}`}
        loading="lazy"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="strict-origin-when-cross-origin"
        style={{ width: '100%', height: 80 + cotacoes.length * 48, border: 0 }}
      />
    </div>
  )
}
