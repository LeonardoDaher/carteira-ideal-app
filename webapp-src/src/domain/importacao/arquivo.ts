// Importador de ARQUIVOS DE PLANILHA (CSV, XLSX e extratos da B3). Fica separado do index.ts de
// propósito: este arquivo NÃO importa nada de PDF, então a tela do app pode usá-lo sem arrastar o
// pdf.js (~1,8 MB) para dentro do pacote único.
import { lerNegociosOpcoes } from '../extratoOpcoesB3'
import type { Matriz } from './celulas'
import { decodificarTexto, lerCsv } from './csv'
import { importarMatriz, type ResultadoImportacao } from './planilha'
import { lerXlsx } from './xlsx'

function falha(msg: string): ResultadoImportacao {
  return { perfil: null, lancamentos: [], avisos: [], erros: [], linhasLidas: 0, erroGeral: msg }
}

/** Opções e futuros não entram na carteira, mas seguem à parte para o imposto; o aviso de "fora do escopo" deles sai. */
function comOpcoes(r: ResultadoImportacao, matrizes: Matriz[]): ResultadoImportacao {
  const negocios = matrizes.flatMap((m) => lerNegociosOpcoes(m).negocios)
  if (negocios.length === 0) return r
  // Outros futuros (índice e dólar cheios, juros...) continuam de fora: o aviso de futuro fica só com o que sobrou.
  const minis = negocios.filter((n) => n.futuro).length
  const avisos = r.avisos.flatMap((a) => {
    if (/Mercado "Op[cç][aã]o/i.test(a)) return []
    const futuro = /^(\d+)( linha\(s\) ignorada\(s\): Mercado "Futuro.*)$/i.exec(a)
    if (!futuro) return [a]
    const sobra = Number(futuro[1]) - minis
    return sobra > 0 ? [`${sobra}${futuro[2]}`] : []
  })
  return { ...r, negociosOpcoes: negocios, avisos }
}

export async function importarArquivo(nome: string, bytes: ArrayBuffer): Promise<ResultadoImportacao> {
  const ext = nome.toLowerCase().split('.').pop() ?? ''

  if (ext === 'xls') {
    return falha('Este é um Excel antigo (.xls). Abra no Excel e use "Salvar como" .xlsx, ou exporte como CSV, e importe de novo.')
  }

  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
    const matriz = lerCsv(decodificarTexto(bytes))
    return comOpcoes(importarMatriz(matriz), [matriz])
  }

  if (ext === 'xlsx') {
    let abas
    try {
      abas = await lerXlsx(bytes)
    } catch {
      return falha('Não conseguimos abrir este arquivo Excel. Ele pode estar corrompido ou protegido por senha.')
    }
    const lidas = abas.map((a) => ({ aba: a.nome, r: importarMatriz(a.dados, a.nome) })).filter((x) => x.r.perfil !== null)
    if (lidas.length === 0) return importarMatriz(abas[0]?.dados ?? [])
    const matrizes = abas.map((a) => a.dados)
    if (lidas.length === 1) return comOpcoes(lidas[0].r, matrizes)
    // Várias abas reconhecidas (ex.: a Posição da B3, uma aba por categoria): junta tudo e
    // identifica a aba nos erros. Avisos repetidos entre abas aparecem uma vez só.
    const posicao = lidas.flatMap((x) => x.r.posicao ?? [])
    const futuros = lidas.flatMap((x) => x.r.eventosFuturos ?? [])
    const junto: ResultadoImportacao = {
      perfil: lidas[0].r.perfil,
      lancamentos: lidas.flatMap((x) => x.r.lancamentos),
      avisos: [...new Set(lidas.flatMap((x) => x.r.avisos))],
      erros: lidas.flatMap((x) => x.r.erros.map((e) => ({ ...e, motivo: `[aba ${x.aba}] ${e.motivo}` }))),
      linhasLidas: lidas.reduce((s, x) => s + x.r.linhasLidas, 0),
    }
    if (posicao.length) junto.posicao = posicao
    if (futuros.length) junto.eventosFuturos = futuros
    const naoLidas = abas.filter((a) => !lidas.some((x) => x.aba === a.nome)).map((a) => a.nome)
    if (naoLidas.length) junto.avisos.push(`Abas não reconhecidas e ignoradas: ${naoLidas.join(', ')}.`)
    return comOpcoes(junto, matrizes)
  }

  return falha('Formato não suportado. Envie um arquivo .xlsx ou .csv.')
}
