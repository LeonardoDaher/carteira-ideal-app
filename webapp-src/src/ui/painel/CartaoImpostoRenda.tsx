import { useId, useMemo, useState } from 'react'
import { DARF_MINIMO, apuracaoParaCsv, LIMITE_ISENCAO_ACOES } from '../../domain/impostoRenda'
import type { ApuracaoIR, MesIR, SaldoPrejuizo } from '../../domain/impostoRenda'
import { CampoReais } from '../CampoReais'
import { dataCurta, mesPorExtensoDe } from './formatar'
import { useValores } from './valoresOcultos'

const LINHAS_RESULTADO: { campo: keyof MesIR['resultados']; rotulo: string }[] = [
  { campo: 'acoes', rotulo: 'Ações' },
  { campo: 'fiis', rotulo: 'Fundos imobiliários' },
  { campo: 'etfs', rotulo: 'ETFs' },
  { campo: 'bdrs', rotulo: 'BDRs' },
  { campo: 'opcoes', rotulo: 'Opções e futuros' },
  { campo: 'daytrade', rotulo: 'Day trade (ações, FIIs, ETFs e BDRs)' },
  { campo: 'opcoesDaytrade', rotulo: 'Day trade (opções e futuros)' },
]

function baixarCsv(nome: string, texto: string) {
  const a = document.createElement('a')
  const blob = typeof URL.createObjectURL === 'function' ? new Blob([texto], { type: 'text/csv;charset=utf-8' }) : null
  a.href = blob ? URL.createObjectURL(blob) : `data:text/csv;charset=utf-8,${encodeURIComponent(texto)}`
  a.download = nome
  a.click()
  if (blob) setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function Mes({ m }: { m: MesIR }) {
  const { reais } = useValores()
  const uso = Math.min(1, m.vendasAcoes / LIMITE_ISENCAO_ACOES)
  const total = Object.values(m.resultados).reduce((s, v) => s + v, 0)
  const situacao = m.darf !== null ? `DARF ${reais(m.darf)}` : m.represado > 0 ? 'Imposto abaixo de R$ 10: soma ao próximo mês' : m.dentroDaIsencao && total >= 0 ? 'Isento' : total < 0 ? 'Prejuízo: sem imposto' : 'Sem imposto'
  const { saldo, acoes, opcoes, fii, daytrade } = m.aCompensar
  const aCompensar = [
    saldo > 0.004 && `de anos anteriores ${reais(saldo)}`,
    acoes > 0.004 && `de ações, ETFs e BDRs ${reais(acoes)}`,
    opcoes > 0.004 && `de opções e futuros ${reais(opcoes)}`,
    fii > 0.004 && `de FIIs ${reais(fii)}`,
    daytrade > 0.004 && `de day trade ${reais(daytrade)}`,
  ].filter(Boolean).join(' · ')
  return (
    <li className="mc-pendente" data-testid={`ir-mes-${m.mes}`}>
      <div className="mc-pendente-topo">
        <strong>{mesPorExtensoDe(m.mes)}</strong>
        <span className="mc-selo">{situacao}</span>
      </div>
      {m.vendasAcoes > 0 && (
        <>
          <div className="mc-nota">
            Vendas de ações: {reais(m.vendasAcoes)} de {reais(LIMITE_ISENCAO_ACOES)}
            {m.vendasAcoes > LIMITE_ISENCAO_ACOES ? ' (limite ultrapassado: o lucro de ações é tributado)' : ` (faltam ${reais(LIMITE_ISENCAO_ACOES - m.vendasAcoes)} para perder a isenção)`}
          </div>
          <div className="mc-barra-progresso" role="img" aria-label={`Vendas de ações no mês: ${Math.round(uso * 100)}% do limite de isenção`}>
            <span style={{ width: `${uso * 100}%` }} />
          </div>
        </>
      )}
      {LINHAS_RESULTADO.filter((l) => Math.abs(m.resultados[l.campo]) > 0.004).map((l) => (
        <div key={l.campo} className="mc-nota">
          {l.rotulo}: {m.resultados[l.campo] >= 0 ? 'lucro' : 'prejuízo'} de {reais(Math.abs(m.resultados[l.campo]))}
        </div>
      ))}
      {m.abatidoNoMes.acoes > 0 && <div className="mc-nota">Abatimento no mês: {reais(m.abatidoNoMes.acoes)} de prejuízo com ações abateu lucro com opções e futuros.</div>}
      {m.abatidoNoMes.opcoes > 0 && <div className="mc-nota">Abatimento no mês: {reais(m.abatidoNoMes.opcoes)} de prejuízo com opções e futuros abateu lucro com ações.</div>}
      {m.compensadoDoSaldo > 0.004 && <div className="mc-nota">Abatido do saldo de anos anteriores: {reais(m.compensadoDoSaldo)}.</div>}
      {m.compensadoDe.acoes > 0.004 && <div className="mc-nota">Abatido de meses anteriores: {reais(m.compensadoDe.acoes)} de prejuízo com ações, ETFs e BDRs.</div>}
      {m.compensadoDe.opcoes > 0.004 && <div className="mc-nota">Abatido de meses anteriores: {reais(m.compensadoDe.opcoes)} de prejuízo com opções e futuros.</div>}
      {aCompensar && <div className="mc-nota">Prejuízo a compensar nos próximos meses: {aCompensar}.</div>}
      <details className="mc-detalhes">
        <summary>Ver a conta</summary>
        <ul className="mc-nota" style={{ marginTop: 6, paddingLeft: 18 }}>
          {m.lucroIsento > 0 && <li>Lucro isento (vendas de ações até R$ 20 mil): {reais(m.lucroIsento)}</li>}
          {m.prejuizoCompensado > 0 && <li>Prejuízo de meses anteriores abatido: {reais(m.prejuizoCompensado)}</li>}
          <li>Imposto do mês: {reais(m.imposto)}</li>
          {m.irrfAbatido > 0 && <li>IRRF já retido, abatido: {reais(m.irrfAbatido)}</li>}
          {m.darf !== null && m.vencimento && (
            <li>
              DARF código 6015: {reais(m.darf)}, até {dataCurta(m.vencimento)} (sem considerar feriados)
            </li>
          )}
        </ul>
      </details>
    </li>
  )
}

/** Situação das séries de opções e futuros que não aparecem na conta. */
export interface ResumoOpcoes {
  /** Séries ainda em aberto (fora da conta). */
  abertas: number
  /** Séries que venceram sem encerramento: contam como vencidas sem valor. */
  vencidas: number
  /** Futuros que venceram sem encerramento no extrato (fora da conta). */
  futurosSemEncerramento: number
}

/** Campo para a pessoa informar o prejuízo que já tinha no fim de um ano (o que está na declaração). */
function CampoSaldo({ saldo, onSaldo, anoAtual }: { saldo: SaldoPrejuizo | null; onSaldo: (s: SaldoPrejuizo | null) => void; anoAtual: number }) {
  const id = useId()
  const { oculto, reais } = useValores()
  const [rascunho, setRascunho] = useState<SaldoPrejuizo>(() => saldo ?? { ano: String(anoAtual - 1), comum: 0, daytrade: 0, fii: 0 })
  const anos = Array.from({ length: 10 }, (_, i) => String(anoAtual - 1 - i))
  const mudar = (parte: Partial<SaldoPrejuizo>) => setRascunho((r) => ({ ...r, ...parte }))
  const vazio = rascunho.comum + rascunho.daytrade + rascunho.fii <= 0
  return (
    <details className="mc-detalhes" data-testid="ir-saldo">
      <summary>
        Saldo de prejuízo de anos anteriores
        {saldo && ` (31/12/${saldo.ano}: ${reais(saldo.comum + saldo.daytrade + saldo.fii)})`}
      </summary>
      {oculto ? (
        <p className="mc-nota">Mostre os valores no olho, no alto da tela, para informar o saldo.</p>
      ) : (
        <div className="col" style={{ gap: 10, marginTop: 8 }}>
          <p className="mc-nota">
            Informe o prejuízo a compensar como está na sua declaração no fim do ano. Ele passa a valer em janeiro do ano seguinte e substitui o que o app calcularia até ali.
          </p>
          <div className="mc-form-linha">
            <label htmlFor={`${id}-ano`} className="mc-rotulo-campo">Saldo em 31/12 de</label>
            <select id={`${id}-ano`} className="mc-campo" value={rascunho.ano} onChange={(e) => mudar({ ano: e.target.value })}>
              {anos.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
          <CampoReais rotulo="Operações comuns (ações, ETFs, BDRs, opções e futuros)" valor={rascunho.comum} onMudar={(comum) => mudar({ comum })} />
          <CampoReais rotulo="Day trade" valor={rascunho.daytrade} onMudar={(daytrade) => mudar({ daytrade })} />
          <CampoReais rotulo="Fundos imobiliários" valor={rascunho.fii} onMudar={(fii) => mudar({ fii })} />
          <div className="mc-acoes">
            <button type="button" className="btn btn-secondary mc-btn" disabled={vazio} onClick={() => onSaldo(rascunho)}>Salvar saldo</button>
            {saldo && (
              <button type="button" className="btn btn-ghost mc-btn" onClick={() => { onSaldo(null); setRascunho((r) => ({ ...r, comum: 0, daytrade: 0, fii: 0 })) }}>
                Remover saldo
              </button>
            )}
          </div>
        </div>
      )}
    </details>
  )
}

export function CartaoImpostoRenda({ apuracao, opcoes, saldo = null, onSaldo, anoAtual = new Date().getFullYear() }: { apuracao: ApuracaoIR; opcoes?: ResumoOpcoes; saldo?: SaldoPrejuizo | null; onSaldo?: (s: SaldoPrejuizo | null) => void; anoAtual?: number }) {
  const idTitulo = useId()
  const { reais } = useValores()
  const anos = useMemo(() => [...new Set(apuracao.meses.map((m) => m.mes.slice(0, 4)))].sort().reverse(), [apuracao.meses])
  const [ano, setAno] = useState<string | null>(null)
  const anoVisivel = ano && anos.includes(ano) ? ano : anos[0]
  const meses = apuracao.meses.filter((m) => m.mes.startsWith(anoVisivel ?? '')).reverse()
  const { comum, fii, daytrade } = apuracao.prejuizoAcumulado
  const temPrejuizo = comum + fii + daytrade > 0.004

  return (
    <section className="mc-card" aria-labelledby={idTitulo}>
      <h2 id={idTitulo} className="mc-titulo">Imposto de renda</h2>
      {onSaldo && <CampoSaldo key={saldo ? 'salvo' : 'novo'} saldo={saldo} onSaldo={onSaldo} anoAtual={anoAtual} />}
      {meses.length === 0 ? (
        <p className="mc-texto">
          Quando você tiver vendas de ações, FIIs, ETFs ou BDRs nos lançamentos, ou operações com opções e futuros, o app mostra aqui mês a mês se você está dentro da isenção de R$ 20 mil e quanto de DARF pagar.
        </p>
      ) : (
        <>
          <p className="mc-texto">
            Calculado pelos seus lançamentos e pelo extrato de Negociação: lucro de cada venda contra o preço médio, isenção de ações até R$ 20 mil vendidos no mês, compensação de prejuízos e DARF (mínimo de {reais(DARF_MINIMO)}).
          </p>
          <p className="mc-texto">
            <strong>Abatimento:</strong> prejuízo em operação comum (swing trade) com ações, ETFs e BDRs abate lucro com opções e futuros, e o contrário. Day trade só abate day trade; FII só abate FII.
          </p>
          {anos.length > 1 && (
            <div className="mc-form-linha">
              <label htmlFor={`${idTitulo}-ano`} className="mc-rotulo-campo">Ano</label>
              <select id={`${idTitulo}-ano`} className="mc-campo" value={anoVisivel} onChange={(e) => setAno(e.target.value)}>
                {anos.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
          )}
          <ul className="mc-pendentes">
            {meses.map((m) => (
              <Mes key={m.mes} m={m} />
            ))}
          </ul>
          <div className="mc-acoes">
            <button type="button" className="btn btn-secondary mc-btn" onClick={() => baixarCsv(`imposto-de-renda-${anoVisivel}.csv`, apuracaoParaCsv(apuracao.meses, anoVisivel ?? ''))}>
              Baixar planilha de {anoVisivel}
            </button>
          </div>
          {temPrejuizo && (
            <div className="mc-nota">
              Prejuízo a compensar em meses futuros:{' '}
              {[comum > 0.004 && `ações, ETFs, BDRs, opções e futuros ${reais(comum)}`, fii > 0.004 && `FIIs ${reais(fii)}`, daytrade > 0.004 && `day trade ${reais(daytrade)}`].filter(Boolean).join(' · ')}.
            </div>
          )}
        </>
      )}
      {opcoes && (opcoes.abertas > 0 || opcoes.vencidas > 0 || opcoes.futurosSemEncerramento > 0) && (
        <div className="mc-nota">
          {opcoes.abertas > 0 && `${opcoes.abertas} posição(ões) de opções ou futuros em aberto ainda não entram na conta. `}
          {opcoes.vencidas > 0 && `${opcoes.vencidas} série(s) vencida(s) sem encerramento contam como vencidas sem valor; se alguma foi exercida, marque em Simule Opções, aba Imposto. `}
          {opcoes.futurosSemEncerramento > 0 && `${opcoes.futurosSemEncerramento} contrato(s) futuro(s) vencido(s) sem encerramento no extrato ficaram fora da conta.`}
        </div>
      )}
      {apuracao.historicoIncompleto.length > 0 && (
        <div className="mc-erro" role="alert">
          Faltam compras no histórico de {[...new Set(apuracao.historicoIncompleto.map((h) => h.ativo))].join(', ')}: vendeu mais do que os lançamentos mostram. O lucro desses ativos pode estar errado. Veja em Conferência com a Posição.
        </div>
      )}
      {apuracao.semCategoria.length > 0 && (
        <div className="mc-nota">
          Ficaram de fora porque não sabemos se são ação, FII ou ETF: {apuracao.semCategoria.join(', ')}. Escolha a classe do ativo em Posições.
        </div>
      )}
      <div className="mc-nota">
        Estimativa para conferência, não substitui a declaração. Do IRRF retido, considera só o de opções e futuros. Não considera feriados no vencimento, criptomoedas nem ativos do exterior.
      </div>
    </section>
  )
}
