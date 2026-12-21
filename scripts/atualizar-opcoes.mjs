// Atualização diária dos dados do Simule Opções.
//
// Roda nos dias úteis pelo GitHub Actions (.github/workflows/atualizar-opcoes.yml), ou à mão:
//   node scripts/atualizar-opcoes.mjs
//
// Duas fontes oficiais da B3, sem cota e sem secret:
//   1. Cadastro de instrumentos (InstrumentsConsolidatedFile, CSV de ~22 MB), por
//      https://arquivos.b3.com.br/api/download/requestname?fileName=InstrumentsConsolidatedFile&date=AAAA-MM-DD
//      (devolve um token) e depois https://arquivos.b3.com.br/api/download/?token=... Conferido em 16/10/2026:
//      79.545 opções de ações e ETFs em 239 ativos. Dá, de cada série: ativo-objeto (Asst), tipo (OptnTp), estilo
//      (OptnStyle, AMER ou EURO), strike (ExrcPric, com vírgula), vencimento (XprtnDt) e lote (AllcnRndLot).
//   2. COTAHIST diário (série histórica, zip de ~650 KB por pregão):
//      https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_DDDMMAAAA.ZIP
//      Largura fixa, 245 caracteres por linha. Posições (base 1): TIPREG 1-2 (só "01"), DATA 3-10, CODBDI 11-12
//      (02 lote padrão, 14 ETF, 78 call, 82 put), CODNEG 13-24, TPMERC 25-27 (010 vista), NOMRES 28-39,
//      PREULT 109-121, TOTNEG 148-152, VOLTOT 171-188. Preços em centavos.
//
// O cadastro diz quais séries existem; o COTAHIST diz quanto custaram. Para cobrir séries pouco líquidas, o job lê os
// últimos 5 pregões e, de cada série, guarda o último preço, a data desse negócio e a variação contra o fechamento
// anterior dentro da janela. Só entram séries que negociaram em algum desses pregões.
//
// Tendência do ativo (aba "Por visão de mercado"): do histórico de fechamentos que os outros jobs já guardam
// (historico/acoes.json e historico/etfs.json, 260 pregões), o job calcula por ativo as médias de 21 e 63 pregões, o retorno
// nesses prazos, a posição na faixa de 52 semanas e a volatilidade realizada. A leitura (alta, baixa ou lateral) é feita no app,
// com esses números. Ativo sem histórico suficiente fica sem o campo `tendencia`.
//
// A tela é descritiva (sem ranking de "melhor opção"): os ativos aparecem por volume de opções do último pregão.
//
// Regras de segurança: poucos ativos, ativos de controle sem dado ou série inválida = termina com erro SEM gravar
// nada. Pregão já processado = nada muda, sem commit.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { datasCandidatas } from './b3-boletim.mjs'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const ARQUIVO_SAIDA = path.join(RAIZ, 'webapp-src', 'public', 'dados', 'opcoes.json')
export const ARQUIVO_CACHE_CADASTRO = path.join(RAIZ, 'historico', 'cadastro-opcoes.json.gz')
/** Índices com opções no Simule Opções. No cadastro da B3 o Ibovespa se chama IBOV11 e as opções dele são "OPTION ON INDEX" (europeias, em pontos; cada ponto vale R$ 1,00 por contrato). */
export const ATIVOS_INDICE = ['IBOV11']
const ARQUIVO_HISTORICO_IBOV = path.join(RAIZ, 'webapp-src', 'public', 'dados', 'indices-historico', 'IBOV.json')
const ARQUIVOS_HISTORICO = ['acoes', 'etfs'].map((nome) => path.join(RAIZ, 'historico', `${nome}.json`))

export const URL_COTAHIST = (data) => {
  const [a, m, d] = data.split('-')
  return `https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D${d}${m}${a}.ZIP`
}
export const URL_PEDIDO_CADASTRO = (data) =>
  `https://arquivos.b3.com.br/api/download/requestname?fileName=InstrumentsConsolidatedFile&date=${data}&recaptchaToken=`
export const URL_CADASTRO = (token) => `https://arquivos.b3.com.br/api/download/?token=${token}`

export const CONFIG = {
  pregoesNaJanela: 5,
  mesesDeVencimentos: 6,
  minimoAtivosParaPublicar: 60,
  minimoSeriesParaPublicar: 5000,
  controle: ['PETR4', 'VALE3', 'BOVA11'],
  minimoControle: 2,
  tamanhoMinimoZip: 1024,
  diasProcura: 12,
}

// ---------------------------------------------------------------------------------------
// Funções puras (testadas em atualizar-opcoes.test.mjs)
// ---------------------------------------------------------------------------------------

const centavos = (texto) => {
  const n = Number(texto)
  return Number.isFinite(n) ? n / 100 : null
}

const dataIso = (aaaammdd) => {
  const t = String(aaaammdd).trim()
  if (!/^\d{8}$/.test(t) || t.startsWith('9999')) return null
  return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`
}

/** Soma meses a uma data AAAA-MM-DD, limitando o dia ao último do mês de destino (31/08 + 6 meses = 28/02). */
export function adicionarMeses(iso, meses) {
  const total = Number(iso.slice(5, 7)) - 1 + meses
  const alvo = new Date(Date.UTC(Number(iso.slice(0, 4)) + Math.floor(total / 12), ((total % 12) + 12) % 12, 1))
  const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate()
  alvo.setUTCDate(Math.min(Number(iso.slice(8, 10)), ultimoDia))
  return alvo.toISOString().slice(0, 10)
}

/** "4,37" -> 4.37; vazio ou inválido -> null. */
export const numeroBr = (texto) => {
  const t = String(texto ?? '').trim()
  if (!t) return null
  const n = Number(t.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Lê o cadastro (CSV com ";"). Devolve um Map código -> série, só com opções de ações e ETFs que ainda não venceram na
 * data de referência e que vencem em até `meses` meses (a tela mostra só os próximos 6). Procura as colunas pelo nome do cabeçalho, para não quebrar se a B3 reordenar.
 */
export function lerCadastro(texto, dataReferencia, meses = CONFIG.mesesDeVencimentos) {
  const limite = adicionarMeses(dataReferencia, meses)
  const linhas = texto.split(/\r?\n/)
  const iCab = linhas.findIndex((l) => l.startsWith('RptDt;'))
  if (iCab === -1) throw new Error('Cadastro sem cabeçalho (RptDt).')
  const cab = linhas[iCab].split(';')
  const col = Object.fromEntries(cab.map((nome, i) => [nome, i]))
  for (const nome of ['TckrSymb', 'Asst', 'SctyCtgyNm', 'XprtnDt', 'OptnTp', 'ExrcPric', 'OptnStyle', 'AllcnRndLot']) {
    if (!(nome in col)) throw new Error(`Cadastro sem a coluna ${nome}.`)
  }
  const series = new Map()
  for (let i = iCab + 1; i < linhas.length; i++) {
    const c = linhas[i].split(';')
    const categoria = c[col.SctyCtgyNm]
    const deIndice = categoria === 'OPTION ON INDEX' && ATIVOS_INDICE.includes((c[col.Asst] ?? '').toUpperCase())
    if (categoria !== 'OPTION ON EQUITIES' && !deIndice) continue
    const tipo = c[col.OptnTp] === 'Call' ? 'call' : c[col.OptnTp] === 'Put' ? 'put' : null
    const estilo = c[col.OptnStyle] === 'AMER' ? 'americana' : c[col.OptnStyle] === 'EURO' ? 'europeia' : null
    const strike = numeroBr(c[col.ExrcPric])
    const vencimento = c[col.XprtnDt]
    if (!tipo || !estilo || !strike || strike <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(vencimento)) continue
    if (vencimento <= dataReferencia || vencimento > limite) continue
    series.set(c[col.TckrSymb].toUpperCase(), {
      codigo: c[col.TckrSymb].toUpperCase(),
      ativo: c[col.Asst].toUpperCase(),
      tipo,
      estilo,
      strike,
      vencimento,
      lote: Number(c[col.AllcnRndLot]) || 100,
    })
  }
  return series
}

/**
 * Lê uma linha do COTAHIST. Devolve { tipo: 'vista' | 'opcao', ... } ou null para o que não interessa (cabeçalho,
 * rodapé, fracionário, termo, futuro etc.).
 */
export function lerLinha(linha) {
  if (linha.length < 188 || linha.slice(0, 2) !== '01') return null
  const mercado = linha.slice(24, 27)
  const bdi = linha.slice(10, 12)
  const base = {
    data: dataIso(linha.slice(2, 10)),
    codigo: linha.slice(12, 24).trim().toUpperCase(),
    nome: linha.slice(27, 39).trim(),
    ultimo: centavos(linha.slice(108, 121)),
    negocios: Number(linha.slice(147, 152)) || 0,
    volume: centavos(linha.slice(170, 188)) ?? 0,
  }
  if (mercado === '010' && (bdi === '02' || bdi === '14')) return { tipo: 'vista', ...base }
  // 78 e 82: opções de ações e ETFs; 74 e 75: opções sobre o índice Ibovespa.
  if ((mercado === '070' && (bdi === '78' || bdi === '74')) || (mercado === '080' && (bdi === '82' || bdi === '75'))) return { tipo: 'opcao', ...base }
  return null
}

/** Um pregão do COTAHIST: papéis à vista por código e opções por código. */
export function lerPregao(texto) {
  const vista = new Map()
  const opcoes = new Map()
  let data = null
  for (const linha of texto.split(/\r?\n/)) {
    const item = lerLinha(linha)
    if (!item) continue
    data ??= item.data
    if (!item.ultimo || item.ultimo <= 0) continue
    if (item.tipo === 'vista') vista.set(item.codigo, item)
    else opcoes.set(item.codigo, item)
  }
  return { data, vista, opcoes }
}

const arredondar = (v, casas = 2) => Math.round(v * 10 ** casas) / 10 ** casas

/**
 * Monta o snapshot. `pregoes` vem do mais recente para o mais antigo. Cada série traz o último preço dentro da janela,
 * a data desse negócio e a variação contra o fechamento anterior (null se a série não negociou antes, na janela).
 *
 * Formato compacto (tuplas), para o arquivo ficar pequeno:
 *   [código, 'C'|'P', 'A'|'E', strike, vencimento, último, data do último, variação %|null, negócios, volume R$]
 */
export function montarSnapshot(cadastro, pregoes, agora = new Date()) {
  const novo = pregoes[0]
  const porAtivo = new Map()
  for (const serie of cadastro.values()) {
    const dias = pregoes.filter((p) => p.opcoes.has(serie.codigo))
    if (dias.length === 0) continue
    const [ultimoDia, anteriorDia] = dias
    const negocio = ultimoDia.opcoes.get(serie.codigo)
    const anterior = anteriorDia?.opcoes.get(serie.codigo)
    if (!porAtivo.has(serie.ativo)) porAtivo.set(serie.ativo, [])
    porAtivo.get(serie.ativo).push({
      serie,
      negocio,
      data: ultimoDia.data,
      variacao: anterior ? arredondar((negocio.ultimo / anterior.ultimo - 1) * 100) : null,
      noNovo: ultimoDia === novo,
    })
  }
  const ativos = []
  for (const [ticker, lista] of porAtivo) {
    const iPapel = pregoes.findIndex((p) => p.vista.has(ticker))
    if (iPapel === -1) continue
    const papel = pregoes[iPapel].vista.get(ticker)
    const anteriorPapel = pregoes.slice(iPapel + 1).map((p) => p.vista.get(ticker)).find(Boolean)
    lista.sort(
      (a, b) =>
        a.serie.vencimento.localeCompare(b.serie.vencimento) ||
        a.serie.strike - b.serie.strike ||
        a.serie.tipo.localeCompare(b.serie.tipo) ||
        a.serie.codigo.localeCompare(b.serie.codigo),
    )
    ativos.push({
      ticker,
      ...(ATIVOS_INDICE.includes(ticker) ? { indice: true } : {}),
      nome: papel.nome,
      cotacao: arredondar(papel.ultimo),
      dataCotacao: pregoes[iPapel].data,
      variacao: anteriorPapel ? arredondar((papel.ultimo / anteriorPapel.ultimo - 1) * 100) : null,
      volumeOpcoes: Math.round(lista.filter((x) => x.noNovo).reduce((s, x) => s + x.negocio.volume, 0)),
      lote: lista[0].serie.lote,
      series: lista.map((x) => [
        x.serie.codigo,
        x.serie.tipo === 'call' ? 'C' : 'P',
        x.serie.estilo === 'americana' ? 'A' : 'E',
        arredondar(x.serie.strike),
        x.serie.vencimento,
        arredondar(x.negocio.ultimo),
        x.data,
        x.variacao,
        x.negocio.negocios,
        Math.round(x.negocio.volume),
      ]),
    })
  }
  ativos.sort((a, b) => b.volumeOpcoes - a.volumeOpcoes || a.ticker.localeCompare(b.ticker))
  return {
    geradoEm: agora.toISOString(),
    dataPregao: novo.data,
    fonte: 'Cadastro de instrumentos e COTAHIST da B3',
    pregoesNaJanela: pregoes.length,
    ativos,
  }
}

/**
 * Métricas de tendência a partir dos fechamentos de um ativo (do mais antigo para o mais novo; null = não negociou no dia).
 * Devolve null com menos de 64 fechamentos válidos. `pregoes` traz a data de cada posição de `fechamentos`.
 */
export function calcularTendencia(fechamentos, pregoes) {
  const validos = []
  fechamentos.forEach((f, i) => {
    if (typeof f === 'number' && f > 0) validos.push({ f, data: pregoes[i] })
  })
  if (validos.length < 64) return null
  const f = validos.map((x) => x.f)
  const ultimo = f[f.length - 1]
  const media = (n) => f.slice(-n).reduce((a, b) => a + b, 0) / n
  const retorno = (n) => (ultimo / f[f.length - 1 - n] - 1) * 100
  const ano = f.slice(-252)
  const minima = Math.min(...ano)
  const maxima = Math.max(...ano)
  const volatilidade = (n) => {
    const r = []
    for (let i = f.length - n; i < f.length; i++) r.push(Math.log(f[i] / f[i - 1]))
    const m = r.reduce((a, b) => a + b, 0) / r.length
    const variancia = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)
    return Math.sqrt(variancia * 252) * 100
  }
  return {
    data: validos[validos.length - 1].data,
    fechamento: arredondar(ultimo),
    sma21: arredondar(media(21)),
    sma63: arredondar(media(63)),
    retorno21: arredondar(retorno(21)),
    retorno63: arredondar(retorno(63)),
    posicao52: maxima > minima ? arredondar(((ultimo - minima) / (maxima - minima)) * 100, 1) : null,
    volRealizada21: arredondar(volatilidade(21), 1),
    volRealizada63: arredondar(volatilidade(63), 1),
  }
}

/**
 * Mapa ticker -> tendência, a partir dos arquivos de histórico dos outros jobs (os que existirem).
 *
 * O histórico pode estar atrasado em relação ao COTAHIST que este job acabou de ler (o job das ações roda depois do das opções, ou falhou
 * naquela noite). Para a tendência partir sempre do preço mais novo, os pregões do COTAHIST (`pregoesCotahist`, em qualquer ordem) que
 * são mais novos que o último do histórico entram no fim da série, com o fechamento do papel nesse dia (sem negócio = null).
 */
export function tendenciasDosHistoricos(historicos, pregoesCotahist = []) {
  const mapa = new Map()
  const novos = [...pregoesCotahist].filter((p) => p?.data).sort((a, b) => a.data.localeCompare(b.data))
  for (const h of historicos) {
    if (!h?.pregoes || !h?.ativos) continue
    const ultimaData = h.pregoes[h.pregoes.length - 1]
    const maisNovos = novos.filter((p) => !ultimaData || p.data > ultimaData)
    for (const [ticker, serie] of Object.entries(h.ativos)) {
      const codigo = ticker.toUpperCase()
      const fechamentos = serie.map((x) => (Array.isArray(x) ? x[0] : null))
      const datas = [...h.pregoes]
      for (const p of maisNovos) {
        fechamentos.push(p.vista?.get(codigo)?.ultimo ?? null)
        datas.push(p.data)
      }
      const t = calcularTendencia(fechamentos, datas)
      if (t) mapa.set(codigo, t)
    }
  }
  return mapa
}

/**
 * Preço e tendência dos índices (Ibovespa) a partir do histórico de candles de `indices-historico`. O COTAHIST traz o índice só como um valor
 * de referência, um pouco diferente do fechamento oficial; para o preço e a tendência concordarem entre si e com a análise do Ibovespa do app,
 * vale o fechamento do histórico quando ele já tem o pregão. Se o histórico está atrasado, fica o valor do COTAHIST e a série é completada com ele.
 * `historicos`: { IBOV11: arquivo de candles [data, abertura, máxima, mínima, fechamento, volume] }.
 */
export function ajustarIndices(snapshot, historicos) {
  for (const ativo of snapshot.ativos) {
    const barras = historicos?.[ativo.ticker]?.barras
    if (!ativo.indice || !Array.isArray(barras) || barras.length === 0) continue
    const datas = barras.map((b) => b[0])
    const fechamentos = barras.map((b) => b[4])
    const ultima = datas.length - 1
    if (datas[ultima] === snapshot.dataPregao) {
      ativo.cotacao = arredondar(fechamentos[ultima])
      ativo.dataCotacao = datas[ultima]
      ativo.variacao = ultima > 0 ? arredondar((fechamentos[ultima] / fechamentos[ultima - 1] - 1) * 100) : null
    } else if (datas[ultima] < snapshot.dataPregao) {
      datas.push(snapshot.dataPregao)
      fechamentos.push(ativo.cotacao)
    }
    const tendencia = calcularTendencia(fechamentos, datas)
    if (tendencia) ativo.tendencia = tendencia
  }
}

/** Motivo para NÃO publicar, ou null se o snapshot está bom. */
export function motivoInvalido(snapshot, config = CONFIG) {
  if (!snapshot.dataPregao) return 'O arquivo não trouxe data de pregão.'
  if (snapshot.ativos.length < config.minimoAtivosParaPublicar) {
    return `Só ${snapshot.ativos.length} ativos com opções (mínimo ${config.minimoAtivosParaPublicar}).`
  }
  const total = snapshot.ativos.reduce((s, a) => s + a.series.length, 0)
  if (total < config.minimoSeriesParaPublicar) return `Só ${total} séries (mínimo ${config.minimoSeriesParaPublicar}).`
  const presentes = config.controle.filter((t) => snapshot.ativos.some((a) => a.ticker === t))
  if (presentes.length < config.minimoControle) {
    return `Só ${presentes.length} dos ativos de controle (${config.controle.join(', ')}) apareceram (mínimo ${config.minimoControle}).`
  }
  for (const a of snapshot.ativos) {
    for (const [codigo, , , strike, , ultimo] of a.series) {
      if (!(ultimo > 0) || !(strike > 0)) return `Série inválida: ${codigo}.`
    }
  }
  return null
}

// ---------------------------------------------------------------------------------------
// Entrada/saída
// ---------------------------------------------------------------------------------------

async function baixarCotahist(data, pasta, fetchImpl = fetch) {
  const resposta = await fetchImpl(URL_COTAHIST(data), {
    headers: { 'User-Agent': 'carteira-ideal (github actions)' },
    signal: AbortSignal.timeout(120_000),
  })
  if (!resposta.ok) return null // dia sem arquivo
  const conteudo = Buffer.from(await resposta.arrayBuffer())
  if (conteudo.length < CONFIG.tamanhoMinimoZip) return null
  const pastaDia = path.join(pasta, data)
  fs.mkdirSync(pastaDia, { recursive: true })
  const zip = path.join(pastaDia, 'c.zip')
  fs.writeFileSync(zip, conteudo)
  execFileSync('unzip', ['-o', '-q', zip, '-d', pastaDia])
  const txt = fs.readdirSync(pastaDia).find((n) => /^COTAHIST_D.*\.TXT$/i.test(n))
  return txt ? fs.readFileSync(path.join(pastaDia, txt), 'latin1') : null
}

async function baixarCadastro(data, fetchImpl = fetch) {
  const opcoes = { headers: { 'User-Agent': 'carteira-ideal (github actions)' }, signal: AbortSignal.timeout(180_000) }
  const pedido = await fetchImpl(URL_PEDIDO_CADASTRO(data), opcoes)
  if (!pedido.ok) throw Object.assign(new Error(`B3 respondeu ${pedido.status} ao pedir o cadastro de ${data}.`), { status: pedido.status })
  const { token } = await pedido.json()
  if (!token) throw new Error('A B3 não devolveu o token do cadastro.')
  const arquivo = await fetchImpl(URL_CADASTRO(token), opcoes)
  if (!arquivo.ok) throw new Error(`B3 respondeu ${arquivo.status} ao baixar o cadastro de ${data}.`)
  return Buffer.from(await arquivo.arrayBuffer()).toString('latin1')
}

/** Datas (AAAA-MM-DD) dos dias úteis anteriores a `data`, do mais recente para o mais antigo, ignorando sábado e domingo. */
export function diasUteisAnteriores(data, quantidade) {
  const dias = []
  const d = new Date(`${data}T12:00:00Z`)
  while (dias.length < quantidade) {
    d.setUTCDate(d.getUTCDate() - 1)
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) dias.push(d.toISOString().slice(0, 10))
  }
  return dias
}

/**
 * Cadastro do pregão mais novo; se a B3 ainda não publicou o arquivo dele (resposta 4xx, como o 400 de 13/11/2026, que ficou dias sem sair), usa o
 * dos dias anteriores, até `tentativas` datas. As datas são os pregões da janela e, depois deles, os dias úteis anteriores ao mais antigo: sem isso,
 * a cada dia a janela andava e o último cadastro bom saía da lista (o job passou a falhar todo dia desde 19/11). O cadastro muda pouco de um dia
 * para o outro: só séries lançadas nos dias sem arquivo ficam de fora até ele sair. Erro de rede ou 5xx continua derrubando o job.
 * `pregoes` vem do mais recente para o mais antigo.
 */
export async function buscarCadastro(pregoes, baixar = baixarCadastro, aviso = console.warn, tentativas = 10) {
  const datas = pregoes.map((p) => p.data)
  if (datas.length > 0 && datas.length < tentativas) {
    datas.push(...diasUteisAnteriores(datas[datas.length - 1], tentativas - datas.length))
  }
  let ultimoErro = null
  for (const data of datas.slice(0, tentativas)) {
    try {
      const texto = await baixar(data)
      if (data !== datas[0]) aviso(`[aviso] cadastro de ${datas[0]} indisponível na B3; usando o de ${data} (séries novas desses dias entram quando o arquivo sair).`)
      return { texto, data }
    } catch (erro) {
      if (!(erro.status >= 400 && erro.status < 500)) throw erro
      ultimoErro = erro
    }
  }
  throw ultimoErro ?? new Error('Nenhum pregão para buscar o cadastro.')
}

export async function baixarCadastroDisponivel(pregoes, baixar = baixarCadastro, aviso = console.warn, tentativas = 10) {
  return (await buscarCadastro(pregoes, baixar, aviso, tentativas)).texto
}

const DIAS_RENOVAR_CACHE = 7
const DIAS_MAXIMO_CACHE = 90
const TENTATIVAS_SEM_CACHE = 45

const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000)

/** Guarda as séries do cadastro (formato compacto, gzip) para os dias em que a B3 não publicar o arquivo. */
export function gravarCacheCadastro(series, dataCadastro, arquivo = ARQUIVO_CACHE_CADASTRO) {
  const linhas = [...series.values()].map((x) => [x.codigo, x.ativo, x.tipo === 'call' ? 'C' : 'P', x.estilo === 'americana' ? 'A' : 'E', x.strike, x.vencimento, x.lote])
  fs.mkdirSync(path.dirname(arquivo), { recursive: true })
  fs.writeFileSync(arquivo, zlib.gzipSync(JSON.stringify({ dataCadastro, series: linhas })))
}

/** Lê o cadastro guardado. Devolve { dataCadastro, series: Map } ou null se não houver (ou estiver ilegível). */
export function lerCacheCadastro(arquivo = ARQUIVO_CACHE_CADASTRO) {
  try {
    const { dataCadastro, series } = JSON.parse(zlib.gunzipSync(fs.readFileSync(arquivo)).toString('utf8'))
    const mapa = new Map()
    for (const [codigo, ativo, tipo, estilo, strike, vencimento, lote] of series) {
      mapa.set(codigo, { codigo, ativo, tipo: tipo === 'C' ? 'call' : 'put', estilo: estilo === 'A' ? 'americana' : 'europeia', strike, vencimento, lote })
    }
    return { dataCadastro, series: mapa }
  } catch {
    return null
  }
}

/**
 * Séries do cadastro para a data de referência. Usa o arquivo mais novo que a B3 tiver; se ela não tiver nenhum nos últimos dias
 * (o InstrumentsConsolidatedFile parou de sair em 13/11/2026: 400 para qualquer data), cai para a cópia guardada em
 * `historico/cadastro-opcoes.json.gz`, com aviso. Sem cópia, procura até 45 dias úteis para trás e cria a cópia.
 * Erro de rede ou 5xx continua derrubando o job. A cópia é renovada quando a B3 entrega um cadastro 7+ dias mais novo.
 */
export async function obterCadastro(pregoes, { baixar = baixarCadastro, aviso = console.warn, arquivoCache = ARQUIVO_CACHE_CADASTRO } = {}) {
  const referencia = pregoes[0].data
  const cache = lerCacheCadastro(arquivoCache)
  try {
    const { texto, data } = await buscarCadastro(pregoes, baixar, aviso, cache ? 10 : TENTATIVAS_SEM_CACHE)
    const series = lerCadastro(texto, referencia)
    if (!cache || diasEntre(cache.dataCadastro, data) >= DIAS_RENOVAR_CACHE) gravarCacheCadastro(series, data, arquivoCache)
    return series
  } catch (erro) {
    if (!cache || !(erro.status >= 400 && erro.status < 500)) throw erro
    const idade = diasEntre(cache.dataCadastro, referencia)
    if (idade > DIAS_MAXIMO_CACHE) throw new Error(`${erro.message} O cadastro guardado é de ${cache.dataCadastro} (${idade} dias): velho demais para usar.`)
    aviso(`[aviso] B3 sem cadastro novo; usando o guardado de ${cache.dataCadastro} (${idade} dias). Séries lançadas depois dele ficam de fora até a B3 voltar a publicar.`)
    const limite = adicionarMeses(referencia, CONFIG.mesesDeVencimentos)
    return new Map([...cache.series].filter(([, x]) => x.vencimento > referencia && x.vencimento <= limite))
  }
}

export async function principal() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'opcoes-'))
  try {
    const pregoes = []
    for (const data of datasCandidatas(new Date(), CONFIG.diasProcura, '19:30')) {
      if (pregoes.length >= CONFIG.pregoesNaJanela) break
      const texto = await baixarCotahist(data, pasta)
      if (!texto) {
        console.warn(`[aviso] sem COTAHIST para ${data} (feriado ou ainda não publicado).`)
        continue
      }
      pregoes.push(lerPregao(texto))
    }
    if (pregoes.length === 0) throw new Error('Nenhum COTAHIST encontrado nos últimos dias. Arquivo NÃO atualizado.')

    let atual = null
    try { atual = JSON.parse(fs.readFileSync(ARQUIVO_SAIDA, 'utf8')) } catch { /* primeira execução */ }
    // FORCAR=1 (opção do workflow manual) refaz o dia mesmo já processado: serve para conferir o download do cadastro.
    if (atual?.dataPregao === pregoes[0].data && process.env.FORCAR !== '1') {
      console.log(`Pregão ${pregoes[0].data} já processado. Nada a fazer.`)
      return
    }

    const cadastro = await obterCadastro(pregoes)
    const snapshot = montarSnapshot(cadastro, pregoes)
    const tendencias = tendenciasDosHistoricos(
      ARQUIVOS_HISTORICO.map((arquivo) => {
        try {
          return JSON.parse(fs.readFileSync(arquivo, 'utf8'))
        } catch {
          return null // histórico ausente: o ativo fica só sem tendência
        }
      }),
      pregoes, // o histórico pode estar um dia atrás: a tendência parte do fechamento do pregão que acabou de sair
    )
    for (const a of snapshot.ativos) {
      const t = tendencias.get(a.ticker)
      if (t) a.tendencia = t
    }
    let historicoIbov = null
    try { historicoIbov = JSON.parse(fs.readFileSync(ARQUIVO_HISTORICO_IBOV, 'utf8')) } catch { /* sem histórico do índice: fica o valor do COTAHIST, sem tendência */ }
    ajustarIndices(snapshot, { IBOV11: historicoIbov })
    const motivo = motivoInvalido(snapshot)
    if (motivo) throw new Error(`${motivo} Arquivo NÃO atualizado.`)

    fs.mkdirSync(path.dirname(ARQUIVO_SAIDA), { recursive: true })
    fs.writeFileSync(ARQUIVO_SAIDA, JSON.stringify(snapshot) + '\n')
    const series = snapshot.ativos.reduce((s, a) => s + a.series.length, 0)
    console.log(`Pregão ${snapshot.dataPregao}: ${snapshot.ativos.length} ativos, ${series} séries de opções (${pregoes.length} pregões na janela).`)
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().catch((erro) => {
    console.error(`ERRO: ${erro.message}`)
    process.exit(1)
  })
}
