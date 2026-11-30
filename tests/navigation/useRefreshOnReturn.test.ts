import { renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { useRefreshOnReturn } from '../../src/navigation/useRefreshOnReturn'

test('un écran relit ses données quand il redevient visible, pas à son arrivée', () => {
  const refresh = vi.fn()
  const { rerender } = renderHook(({ visible }) => useRefreshOnReturn(visible, refresh), {
    initialProps: { visible: true },
  })
  expect(refresh).not.toHaveBeenCalled()

  // Un détail s'ouvre par-dessus : l'écran est caché, rien à relire.
  rerender({ visible: false })
  rerender({ visible: false })
  expect(refresh).not.toHaveBeenCalled()

  // Retour : le détail a pu changer ses données (un repas, une pesée).
  rerender({ visible: true })
  expect(refresh).toHaveBeenCalledTimes(1)

  rerender({ visible: true })
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('un écran monté caché ne relit qu’à sa première apparition', () => {
  const refresh = vi.fn()
  const { rerender } = renderHook(({ visible }) => useRefreshOnReturn(visible, refresh), {
    initialProps: { visible: false },
  })

  rerender({ visible: true })

  expect(refresh).toHaveBeenCalledTimes(1)
})
