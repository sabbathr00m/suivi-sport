import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { GuideSheet } from '../../../src/features/session/GuideSheet'
import { guideFor, type Guide } from '../../../src/lib/domain/guides'

const goblet = guideFor('squat-goblet') as Guide

/** « Réduire les animations » des réglages d'accessibilité, vu par la page. */
function reducedMotion(on: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: on && query.includes('prefers-reduced-motion: reduce'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  )
}

const figureOf = (alt: string) => screen.getByAltText(alt).closest('figure')!

beforeEach(() => reducedMotion(false))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('la fiche montre le nom, les deux photos légendées, les consignes numérotées et le crédit', () => {
  render(<GuideSheet guide={goblet} onClose={() => {}} />)

  const sheet = screen.getByRole('dialog', { name: 'Goblet squat' })
  expect(within(sheet).getByAltText('Goblet squat, début du mouvement')).toHaveAttribute('src', '/guides/squat-goblet-debut.webp')
  expect(within(sheet).getByAltText('Goblet squat, fin du mouvement')).toHaveAttribute('src', '/guides/squat-goblet-fin.webp')
  expect(within(sheet).getByText('Début')).toBeInTheDocument()
  expect(within(sheet).getByText('Fin')).toBeInTheDocument()
  const cues = within(within(sheet).getByRole('list')).getAllByRole('listitem')
  expect(cues.map((cue) => cue.textContent)).toEqual(goblet.cues)
  expect(within(sheet).getByRole('list').tagName).toBe('OL')
  expect(within(sheet).getByText(goblet.photoNote!)).toBeInTheDocument()
  expect(within(sheet).getByText('Photos : Free Exercise DB, domaine public.')).toBeInTheDocument()
})

test('les photos ne se chargent qu’à l’ouverture, sans bloquer la feuille', () => {
  render(<GuideSheet guide={goblet} onClose={() => {}} />)

  const photo = screen.getByAltText('Goblet squat, début du mouvement')
  expect(photo).toHaveAttribute('loading', 'lazy')
  expect(photo).toHaveAttribute('decoding', 'async')
})

test('sans note sur la photo, aucune ligne « Sur la photo »', () => {
  render(<GuideSheet guide={guideFor('gainage-planche')!} onClose={() => {}} />)

  expect(screen.queryByText(/Sur la photo/)).not.toBeInTheDocument()
})

test('les deux photos alternent toutes les 1,5 s ; celle qui est cachée l’est aussi pour VoiceOver', () => {
  vi.useFakeTimers()
  render(<GuideSheet guide={goblet} onClose={() => {}} />)

  const start = 'Goblet squat, début du mouvement'
  const end = 'Goblet squat, fin du mouvement'
  expect(figureOf(start)).not.toHaveAttribute('aria-hidden')
  expect(figureOf(end)).toHaveAttribute('aria-hidden', 'true')

  act(() => vi.advanceTimersByTime(1500))
  expect(figureOf(start)).toHaveAttribute('aria-hidden', 'true')
  expect(figureOf(end)).not.toHaveAttribute('aria-hidden')

  act(() => vi.advanceTimersByTime(1500))
  expect(figureOf(start)).not.toHaveAttribute('aria-hidden')
})

test('avec « Réduire les animations », les deux photos côte à côte, immobiles', () => {
  reducedMotion(true)
  vi.useFakeTimers()
  render(<GuideSheet guide={goblet} onClose={() => {}} />)

  act(() => vi.advanceTimersByTime(3000))

  expect(figureOf('Goblet squat, début du mouvement')).not.toHaveAttribute('aria-hidden')
  expect(figureOf('Goblet squat, fin du mouvement')).not.toHaveAttribute('aria-hidden')
  expect(figureOf('Goblet squat, début du mouvement').parentElement).toHaveClass('fiche__photos--cote')
})

test('fermée, la feuille arrête l’alternance', () => {
  const start = vi.spyOn(window, 'setInterval')
  const stop = vi.spyOn(window, 'clearInterval')
  const view = render(<GuideSheet guide={goblet} onClose={() => {}} />)
  expect(start).toHaveBeenCalledTimes(1)

  view.unmount()

  expect(stop).toHaveBeenCalledWith(start.mock.results[0].value)
})

test('une position tenue n’a qu’une photo, sans légende ni alternance', () => {
  const start = vi.spyOn(window, 'setInterval')
  const stretch = guideFor('etirement-ischios')!
  render(<GuideSheet guide={stretch} onClose={() => {}} />)

  const sheet = screen.getByRole('dialog', { name: stretch.name })
  const photos = within(sheet).getAllByRole('img')
  expect(photos).toHaveLength(1)
  expect(photos[0]).toHaveAttribute('src', '/guides/etirement-ischios.webp')
  expect(photos[0]).toHaveAttribute('alt', stretch.name)
  expect(within(sheet).queryByText('Début')).not.toBeInTheDocument()
  expect(within(sheet).queryByText('Fin')).not.toBeInTheDocument()
  expect(start).not.toHaveBeenCalled()
})
