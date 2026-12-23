import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DayTrade } from './DayTrade'
import { CHAVE_REGISTRO } from '../ui/RegistroDayTrade'
import type { AppCtx } from '../state/useAppState'

const ctx = { screen: 'dayTrade', setScreen: vi.fn(), tema: 'dark' } as unknown as AppCtx

describe('Day trade', () => {
  beforeEach(() => localStorage.clear())

  it('abre no pré-mercado, com os quadros de cotação e os juros do DI', () => {
    render(<DayTrade ctx={ctx} />)
    for (const titulo of ['Bolsas asiáticas', 'Futuros americanos', 'Commodities', 'Juros americanos (dia anterior)']) {
      expect(screen.getByTitle(`Cotações: ${titulo}`).getAttribute('src')).toContain('https://www.tradingview-widget.com/')
    }
    expect(screen.getByText('Juros futuro no Brasil (DI)')).toBeTruthy()
    expect(screen.getByText('Tendência e viés do dia')).toBeTruthy()
  })

  it('registra uma operação, guarda no aparelho e mostra no histórico', async () => {
    render(<DayTrade ctx={ctx} />)
    fireEvent.click(screen.getByRole('tab', { name: /Diário de trade/ }))
    fireEvent.change(await screen.findByLabelText('Entrada'), { target: { value: '168.000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar operação' }))
    expect(screen.getByRole('alert').textContent).toContain('Preencha')
    fireEvent.change(screen.getByLabelText('Saída'), { target: { value: '168.500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar operação' }))
    expect(screen.getByRole('alert').textContent).toContain('estratégia')
    fireEvent.click(screen.getByRole('button', { name: 'Tendência' }))
    expect(screen.getByRole('img', { name: 'Exemplo de tendência em candles' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Registrar operação' }))
    await screen.findByRole('button', { name: 'Excluir' })
    const [guardada] = JSON.parse(localStorage.getItem(CHAVE_REGISTRO)!)
    expect(guardada).toMatchObject({ ativo: 'WINFUT', entrada: 168000, saida: 168500, multiplicador: 0.2, estrategia: 'tendencia', temImagem: false })
  })
})
