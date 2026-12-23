import { useEffect, useState } from 'react'
import { apagarImagem, lerImagem, prepararImagem, salvarImagem } from '../data/imagensDoDiario'
import { storage } from '../data/storage'
import { contasDoPlano, errosDoPlano } from '../domain/dayTrade'
import type { ProdutoFuturo } from '../domain/futuros'
import { multiploDoRisco, NOME_ESTRATEGIA, ordenar, paraCsv, resultadoDaOperacao, resumir, type Estrategia, type Operacao } from '../domain/registroDayTrade'
import { IlustracaoEstrategia } from './IlustracaoEstrategia'

export const CHAVE_REGISTRO = 'daytrade-registro'

/** Contratos oferecidos prontos; "Outro" serve para ação ou outro ativo (1 real por 1 real de preço). */
const CONTRATOS = ['WIN', 'WDO', 'IND', 'DOL']
const OUTRO = 'outro'

const numero = (v: number, casas = 0) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (iso: string) => iso.split('-').reverse().join('/')

/** Aceita "168.000", "5.682,5" e "5682.5". */
export function lerNumero(texto: string): number {
  const t = texto.trim()
  const limpo = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  const n = Number(limpo)
  return t !== '' && Number.isFinite(n) ? n : NaN
}

/** Data de hoje no relógio do aparelho, AAAA-MM-DD. */
function hoje() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

interface Campos {
  data: string
  hora: string
  codigo: string
  outroAtivo: string
  lado: 'compra' | 'venda'
  contratos: string
  entrada: string
  saida: string
  stop: string
  alvo: string
  custos: string
  setup: string
  seguiuPlano: boolean
  anotacoes: string
  estrategia: Estrategia | ''
}

const camposVazios = (): Campos => ({
  data: hoje(), hora: '', codigo: 'WIN', outroAtivo: '', lado: 'compra', contratos: '1', entrada: '', saida: '', stop: '', alvo: '',
  custos: '', setup: '', seguiuPlano: true, anotacoes: '', estrategia: '',
})

const texto = (v: number | null) => (v === null ? '' : String(v).replace('.', ','))

function lerGuardadas(salvo: string | null): Operacao[] {
  try {
    const lista = JSON.parse(salvo ?? '[]')
    return Array.isArray(lista) ? lista : []
  } catch {
    return []
  }
}

function baixarPlanilha(operacoes: Operacao[]) {
  // O BOM faz o Excel ler os acentos.
  const url = URL.createObjectURL(new Blob(['\uFEFF' + paraCsv(operacoes)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `day-trade-${hoje()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

/** Diário de trade: registro diário das operações, guardado só no aparelho, com exportação em planilha. */
export function RegistroDayTrade({ produtos }: { produtos: ProdutoFuturo[] }) {
  // null enquanto o que está guardado não foi lido: salvar antes disso apagaria o registro.
  const [operacoes, setOperacoes] = useState<Operacao[] | null>(null)
  const [campos, setCampos] = useState<Campos>(camposVazios)
  const [editando, setEditando] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [mes, setMes] = useState(() => hoje().slice(0, 7))
  // Imagem do gráfico no formulário (data: URL); null sem imagem.
  const [imagem, setImagem] = useState<string | null>(null)
  const [aberta, setAberta] = useState<{ id: string; dados: string } | null>(null)

  useEffect(() => {
    void storage.getItem(CHAVE_REGISTRO).then((s) => setOperacoes(lerGuardadas(s)))
  }, [])

  if (!operacoes) return null

  const contratos = CONTRATOS.flatMap((c) => produtos.find((p) => p.codigo === c) ?? [])
  const produto = contratos.find((p) => p.codigo === campos.codigo)
  const mudar = (parte: Partial<Campos>) => {
    setCampos({ ...campos, ...parte })
    setErro('')
  }
  const guardar = (lista: Operacao[]) => {
    setOperacoes(lista)
    void storage.setItem(CHAVE_REGISTRO, JSON.stringify(lista))
  }

  const entrada = lerNumero(campos.entrada)
  const saida = lerNumero(campos.saida)
  const stop = lerNumero(campos.stop)
  const alvo = lerNumero(campos.alvo)
  const qtd = Math.floor(lerNumero(campos.contratos))
  const multiplicador = produto?.multiplicador ?? 1
  const custos = lerNumero(campos.custos) || 0

  const plano = { lado: campos.lado, entrada, stop, alvo, contratos: qtd, multiplicador, custoPorContrato: qtd > 0 ? custos / qtd : 0, perdaMaximaDia: 0 }
  const planoCompleto = entrada > 0 && stop > 0 && alvo > 0 && qtd >= 1
  const avisos = planoCompleto ? errosDoPlano(plano) : []
  const contas = planoCompleto && !avisos.length ? contasDoPlano(plano) : null

  const escolherImagem = async (arquivo: File | undefined) => {
    if (!arquivo) return
    const dados = await prepararImagem(arquivo)
    if (dados) setImagem(dados)
    else setErro('Não consegui abrir essa imagem.')
  }

  const limpar = () => {
    setEditando(null)
    setImagem(null)
    setErro('')
  }

  const salvar = async () => {
    const ativo = produto ? produto.apelido : campos.outroAtivo.trim().toUpperCase()
    if (!campos.data || !ativo || !(qtd >= 1) || !(entrada > 0) || !(saida > 0)) {
      setErro('Preencha data, ativo, quantidade, entrada e saída.')
      return
    }
    if (!campos.estrategia) {
      setErro('Marque a estratégia: tendência ou lateralidade.')
      return
    }
    const id = editando ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const temImagem = imagem !== null && (await salvarImagem(id, imagem))
    const semEspaco = imagem !== null && !temImagem
    if (!imagem) void apagarImagem(id)
    const operacao: Operacao = {
      id, estrategia: campos.estrategia, temImagem,
      data: campos.data, hora: campos.hora, ativo, lado: campos.lado, contratos: qtd, multiplicador, entrada, saida,
      stop: stop > 0 ? stop : null, alvo: alvo > 0 ? alvo : null, custos, setup: campos.setup.trim(),
      seguiuPlano: campos.seguiuPlano, anotacoes: campos.anotacoes.trim(),
    }
    guardar(editando ? operacoes.map((o) => (o.id === editando ? operacao : o)) : [...operacoes, operacao])
    setMes(operacao.data.slice(0, 7))
    setCampos({ ...camposVazios(), data: campos.data, codigo: campos.codigo, outroAtivo: campos.outroAtivo })
    setAberta(null)
    limpar()
    if (semEspaco) setErro('A operação foi registrada, mas o aparelho não conseguiu guardar a imagem.')
  }

  const editar = (o: Operacao) => {
    const pronto = contratos.find((p) => p.apelido === o.ativo)
    setEditando(o.id)
    setErro('')
    setImagem(null)
    if (o.temImagem) void lerImagem(o.id).then(setImagem)
    setCampos({
      estrategia: o.estrategia ?? '',
      data: o.data, hora: o.hora, codigo: pronto?.codigo ?? OUTRO, outroAtivo: pronto ? '' : o.ativo, lado: o.lado,
      contratos: String(o.contratos), entrada: texto(o.entrada), saida: texto(o.saida), stop: texto(o.stop), alvo: texto(o.alvo),
      custos: texto(o.custos || null), setup: o.setup, seguiuPlano: o.seguiuPlano, anotacoes: o.anotacoes,
    })
  }

  const excluir = (o: Operacao) => {
    if (!window.confirm(`Excluir a operação de ${o.ativo} em ${dataBr(o.data)}?`)) return
    guardar(operacoes.filter((x) => x.id !== o.id))
    void apagarImagem(o.id)
    if (editando === o.id) {
      limpar()
      setCampos(camposVazios())
    }
  }

  const meses = [...new Set([mes, ...operacoes.map((o) => o.data.slice(0, 7))])].sort().reverse()
  const doMes = ordenar(operacoes.filter((o) => o.data.startsWith(mes))).reverse()
  const resumo = resumir(doMes)

  const campo = (id: 'data' | 'hora' | 'outroAtivo' | 'contratos' | 'entrada' | 'saida' | 'stop' | 'alvo' | 'custos' | 'setup', rotulo: string, tipo = 'text', decimal = false) => (
    <label className="col small" style={{ gap: 4, fontWeight: 600, minWidth: 0 }}>
      {rotulo}
      <input className="input-cotas" type={tipo} inputMode={decimal ? 'decimal' : undefined} value={campos[id]} onChange={(e) => mudar({ [id]: e.target.value })} style={{ padding: '10px 12px', fontSize: 16, width: '100%' }} />
    </label>
  )
  const grade = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="card col" style={{ gap: 12 }}>
        <h2 className="titulo-setor font-display">{editando ? 'Alterar operação' : 'Nova operação'}</h2>
        <div className="col small" style={{ gap: 6, fontWeight: 600 }}>
          Estratégia (marque antes da entrada)
          <div className="grade-tickers" role="group" aria-label="Estratégia" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            {(Object.keys(NOME_ESTRATEGIA) as Estrategia[]).map((e) => (
              <button key={e} className={`chip ${campos.estrategia === e ? 'selected' : ''}`} aria-pressed={campos.estrategia === e} onClick={() => mudar({ estrategia: e })}>
                {NOME_ESTRATEGIA[e]}
              </button>
            ))}
          </div>
        </div>
        {campos.estrategia && <IlustracaoEstrategia estrategia={campos.estrategia} />}
        <div className="grade-tickers" role="group" aria-label="Ativo" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          {[...contratos.map((p) => [p.codigo, p.apelido]), [OUTRO, 'Outro']].map(([codigo, rotulo]) => (
            <button key={codigo} className={`chip ${campos.codigo === codigo ? 'selected' : ''}`} aria-pressed={campos.codigo === codigo} onClick={() => mudar({ codigo })}>
              {rotulo}
            </button>
          ))}
        </div>
        <div className="grade-tickers" role="group" aria-label="Posição" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          {(['compra', 'venda'] as const).map((l) => (
            <button key={l} className={`chip ${campos.lado === l ? 'selected' : ''}`} aria-pressed={campos.lado === l} onClick={() => mudar({ lado: l })}>
              {l === 'compra' ? 'Compra' : 'Venda'}
            </button>
          ))}
        </div>
        <div style={grade}>
          {!produto && campo('outroAtivo', 'Código do ativo')}
          {campo('data', 'Data', 'date')}
          {campo('hora', 'Hora', 'time')}
          {campo('contratos', produto ? 'Contratos' : 'Quantidade', 'text', true)}
          {campo('entrada', 'Entrada', 'text', true)}
          {campo('stop', 'Stop', 'text', true)}
          {campo('alvo', 'Alvo', 'text', true)}
          {campo('saida', 'Saída', 'text', true)}
          {campo('custos', 'Custos (R$)', 'text', true)}
          {campo('setup', 'Setup (gatilho)')}
        </div>
        {contas && (
          <div className="small muted">
            Planejado: perda de {reais(contas.perdaNoStop)} no stop e ganho de {reais(contas.ganhoNoAlvo)} no alvo
            {contas.riscoRetorno !== null && ` (1 para ${numero(contas.riscoRetorno, 1)})`}.
          </div>
        )}
        {avisos.map((a) => (
          <div key={a} className="small" role="alert">{a}</div>
        ))}
        <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600 }}>
          <input type="checkbox" checked={campos.seguiuPlano} onChange={(e) => mudar({ seguiuPlano: e.target.checked })} />
          Segui o plano
        </label>
        <label className="col small" style={{ gap: 4, fontWeight: 600 }}>
          Anotações
          <textarea className="input-cotas" rows={3} value={campos.anotacoes} onChange={(e) => mudar({ anotacoes: e.target.value })} placeholder="Por que entrou, por que saiu, o que sentiu" style={{ padding: '10px 12px', fontSize: 16, width: '100%' }} />
        </label>
        <label className="col small" style={{ gap: 4, fontWeight: 600 }}>
          Imagem do gráfico
          <input type="file" accept="image/*" onChange={(e) => { void escolherImagem(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {imagem && (
          <div className="col" style={{ gap: 6 }}>
            <img src={imagem} alt="Gráfico anexado" style={{ width: '100%', borderRadius: 10 }} />
            <button className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => setImagem(null)}>Remover imagem</button>
          </div>
        )}
        {erro && <div className="small" role="alert" style={{ fontWeight: 700 }}>{erro}</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button className="chip selected" onClick={() => void salvar()}>{editando ? 'Salvar alteração' : 'Registrar operação'}</button>
          {editando && (
            <button className="chip" onClick={() => { limpar(); setCampos(camposVazios()) }}>Cancelar</button>
          )}
        </div>
      </div>

      <div className="card col" style={{ gap: 8 }}>
        <h2 className="titulo-setor font-display">Histórico</h2>
        <label className="col small" style={{ gap: 4, fontWeight: 600 }}>
          Mês
          <select className="input-cotas" value={mes} onChange={(e) => setMes(e.target.value)} style={{ padding: '10px 12px', fontSize: 16 }}>
            {meses.map((m) => (
              <option key={m} value={m}>{m.split('-').reverse().join('/')}</option>
            ))}
          </select>
        </label>
        {!doMes.length ? (
          <div className="muted small">Nenhuma operação registrada neste mês.</div>
        ) : (
          <>
            <Linha rotulo="Resultado do mês" valor={reais(resumo.resultado)} />
            <Linha rotulo="Operações (ganhos / perdas)" valor={`${resumo.operacoes} (${resumo.ganhos} / ${resumo.perdas})`} />
            {resumo.acertoPct !== null && <Linha rotulo="Acerto" valor={`${numero(resumo.acertoPct)}%`} />}
            {resumo.mediaGanho !== null && <Linha rotulo="Ganho médio" valor={reais(resumo.mediaGanho)} />}
            {resumo.mediaPerda !== null && <Linha rotulo="Perda média" valor={reais(resumo.mediaPerda)} />}
            <Linha rotulo="IR estimado (20%)" valor={reais(resumo.irEstimado)} />
            <div className="muted small justify">O IR estimado não considera prejuízo de meses anteriores nem o imposto retido na fonte.</div>
            {doMes.map((o) => {
              const multiplo = multiploDoRisco(o)
              return (
                <div key={o.id} className="card-outline col small" style={{ gap: 4 }}>
                  <Linha rotulo={`${dataBr(o.data)}${o.hora ? ` ${o.hora}` : ''} · ${o.ativo} · ${o.lado} · ${o.contratos}`} valor={reais(resultadoDaOperacao(o))} />
                  <div className="muted">
                    {numero(o.entrada, o.entrada % 1 ? 2 : 0)} → {numero(o.saida, o.saida % 1 ? 2 : 0)}
                    {o.estrategia && ` · ${NOME_ESTRATEGIA[o.estrategia]}`}
                    {multiplo !== null && ` · ${numero(multiplo, 1)}R`}
                    {o.setup && ` · ${o.setup}`}
                    {!o.seguiuPlano && ' · fora do plano'}
                  </div>
                  {o.anotacoes && <div className="muted">{o.anotacoes}</div>}
                  {aberta?.id === o.id && <img src={aberta.dados} alt={`Gráfico da operação de ${o.ativo}`} style={{ width: '100%', borderRadius: 10 }} />}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {o.temImagem && (
                      <button className="chip" onClick={() => (aberta?.id === o.id ? setAberta(null) : void lerImagem(o.id).then((dados) => setAberta(dados ? { id: o.id, dados } : null)))}>
                        {aberta?.id === o.id ? 'Fechar gráfico' : 'Ver gráfico'}
                      </button>
                    )}
                    <button className="chip" onClick={() => editar(o)}>Alterar</button>
                    <button className="chip" onClick={() => excluir(o)}>Excluir</button>
                  </div>
                </div>
              )
            })}
          </>
        )}
        {operacoes.length > 0 && (
          <button className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => baixarPlanilha(operacoes)}>
            Exportar tudo em planilha (CSV)
          </button>
        )}
        <div className="muted small justify">
          O registro fica salvo só neste aparelho. Limpar os dados do navegador apaga o histórico: exporte a planilha de tempos em tempos. As imagens não vão na planilha.
        </div>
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
