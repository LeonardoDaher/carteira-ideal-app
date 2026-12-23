// Imagens dos gráficos do diário de day trade: ficam no IndexedDB do aparelho, porque não cabem no localStorage.
// Nenhuma função lança: sem IndexedDB (ou sem espaço), salvar devolve false e ler devolve null.
const BANCO = 'daytrade-imagens'
const LOJA = 'imagens'

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const pedido = indexedDB.open(BANCO, 1)
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(LOJA)
    pedido.onsuccess = () => ok(pedido.result)
    pedido.onerror = () => falha(pedido.error)
  })
}

async function operar<T>(modo: IDBTransactionMode, acao: (loja: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const banco = await abrir()
  try {
    return await new Promise<T>((ok, falha) => {
      const transacao = banco.transaction(LOJA, modo)
      const pedido = acao(transacao.objectStore(LOJA))
      transacao.oncomplete = () => ok(pedido.result)
      transacao.onerror = transacao.onabort = () => falha(transacao.error)
    })
  } finally {
    banco.close()
  }
}

export async function salvarImagem(id: string, dados: string): Promise<boolean> {
  try {
    await operar('readwrite', (loja) => loja.put(dados, id))
    return true
  } catch {
    return false
  }
}

export async function lerImagem(id: string): Promise<string | null> {
  try {
    const dados = await operar<unknown>('readonly', (loja) => loja.get(id))
    return typeof dados === 'string' ? dados : null
  } catch {
    return null
  }
}

export async function apagarImagem(id: string): Promise<void> {
  try {
    await operar('readwrite', (loja) => loja.delete(id))
  } catch {
    // nada a fazer: a imagem só ocupa espaço
  }
}

/** Reduz a imagem escolhida (lado maior até 1600 px, JPEG) e devolve como data: URL, o que a CSP do site permite. */
export function prepararImagem(arquivo: File): Promise<string | null> {
  return new Promise((ok) => {
    const leitor = new FileReader()
    leitor.onerror = () => ok(null)
    leitor.onload = () => {
      const img = new Image()
      img.onerror = () => ok(null)
      img.onload = () => {
        const escala = Math.min(1, 1600 / Math.max(img.width, img.height))
        const tela = document.createElement('canvas')
        tela.width = Math.round(img.width * escala)
        tela.height = Math.round(img.height * escala)
        const desenho = tela.getContext('2d')
        if (!desenho) return ok(null)
        desenho.drawImage(img, 0, 0, tela.width, tela.height)
        ok(tela.toDataURL('image/jpeg', 0.85))
      }
      img.src = String(leitor.result)
    }
    leitor.readAsDataURL(arquivo)
  })
}
