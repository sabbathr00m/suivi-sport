import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ProgramDay, ProgramExercise, SessionLog, SessionSet } from '../../../src/features/session/types'

// Contrôle du 03/12 : double toucher sur « Valider » (M2), réglages perdus quand le mode séance
// est rouvert (M1), et rang des séries quand un numéro saute après une suppression (P4, P5).

const hook = vi.hoisted(() => ({ value: null as unknown as SessionLog }))

vi.mock('../../../src/features/session/useSessionLog', () => ({ useSessionLog: () => hook.value }))

import { SessionMode } from '../../../src/features/session/SessionMode'

const exercise = (overrides: Partial<ProgramExercise>): ProgramExercise => ({
  exerciseId: 'ex',
  name: 'Exercice',
  position: 1,
  targetSets: 4,
  targetReps: 10,
  unit: 'reps',
  tracksLoad: true,
  equipment: 'Machine',
  note: null,
  lastLoad: 40,
  suggestedLoad: null,
  ...overrides,
})

const monday: ProgramDay = {
  id: 'd1',
  name: 'Bas du corps A',
  weekday: 1,
  exercises: [
    exercise({ exerciseId: 'presse', name: 'Presse à cuisses' }),
    exercise({ exerciseId: 'curl', name: 'Leg curl allongé', position: 2, targetSets: 3, targetReps: 12, lastLoad: 25 }),
  ],
}

const logSet = vi.fn()

function setHook(sets: SessionSet[]) {
  hook.value = {
    loading: false,
    error: false,
    reload: vi.fn(),
    day: monday,
    sets,
    logSet,
    retryFailed: vi.fn(),
    updateSet: vi.fn().mockResolvedValue(undefined),
    deleteLastSet: vi.fn().mockResolvedValue(undefined),
    deleteError: null,
    ended: false,
    endSession: vi.fn(),
    lastSetAt: null,
    queuedElsewhere: 0,
    earlierSent: 0,
  }
}

const done = (setNumber: number, loadKg: number, reps: number): SessionSet => ({
  key: `presse-${setNumber}`,
  exerciseId: 'presse',
  setNumber,
  loadKg,
  reps,
  sync: 'synced',
})

const show = () => render(<SessionMode date={new Date('2026-11-16T18:00:00Z')} onBack={vi.fn()} onOpenAssistant={vi.fn()} />)

beforeEach(() => {
  logSet.mockReset()
  logSet.mockResolvedValue(undefined)
  setHook([])
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('M2 : un double toucher sur la dernière série prévue n’enregistre qu’une série', async () => {
  const user = userEvent.setup()
  setHook([done(1, 40, 10), done(2, 40, 10), done(3, 40, 10)])
  show()

  await user.dblClick(screen.getByRole('button', { name: 'Valider la série 4' }))

  expect(logSet).toHaveBeenCalledTimes(1)
  expect(logSet).toHaveBeenCalledWith({ exerciseId: 'presse', loadKg: 40, reps: 10 })
})

test('témoin : deux séries validées à plus d’une seconde d’écart sont deux séries', async () => {
  const user = userEvent.setup()
  show()
  const now = Date.now()

  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  vi.spyOn(Date, 'now').mockReturnValue(now + 1500)
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledTimes(2)
})

test('témoin : un toucher daté avant le précédent (une autre horloge) n’est jamais pris pour un double toucher', async () => {
  const user = userEvent.setup()
  show()
  const now = Date.now()

  vi.spyOn(Date, 'now').mockReturnValue(now)
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  vi.spyOn(Date, 'now').mockReturnValue(now - 60_000)
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  vi.spyOn(Date, 'now').mockReturnValue(now - 58_000)
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledTimes(3)
})

test('trois touchers délibérés à 0,7 s d’écart (séries oubliées, identiques) font trois séries', async () => {
  const user = userEvent.setup()
  show()
  const now = Date.now()

  for (const after of [0, 700, 1400]) {
    vi.spyOn(Date, 'now').mockReturnValue(now + after)
    await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  }

  expect(logSet).toHaveBeenCalledTimes(3)
})

test('témoin : un double toucher lent, à 0,3 s d’écart, n’enregistre qu’une série', async () => {
  const user = userEvent.setup()
  show()
  const now = Date.now()

  vi.spyOn(Date, 'now').mockReturnValue(now)
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))
  vi.spyOn(Date, 'now').mockReturnValue(now + 300)
  await user.click(screen.getByRole('button', { name: 'Valider la série 1' }))

  expect(logSet).toHaveBeenCalledTimes(1)
})

test('M1 : rouvert sans réglage touché, le mode séance reprend la dernière série du jour', () => {
  // Le mode séance remonté (app relancée par iOS) : 42,5 kg × 8 à la dernière série, au lieu des
  // 40 kg × 10 proposés.
  setHook([done(1, 40, 10), done(2, 42.5, 8)])
  show()

  expect(screen.getByRole('button', { name: 'Charge : 42,5 kg' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Répétitions : 8 rép.' })).toBeInTheDocument()
})

test('témoin : sans série de l’exercice aujourd’hui, la charge proposée reste', () => {
  show()

  expect(screen.getByRole('button', { name: 'Charge : 40 kg' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Répétitions : 10 rép.' })).toBeInTheDocument()
})

test('une série dont le numéro saute après une suppression garde son rang dans la feuille de correction', async () => {
  const user = userEvent.setup()
  // La série 3 supprimée en base sans réponse, puis une série validée : numéros 1, 2 et 4.
  setHook([done(1, 40, 10), done(2, 40, 10), done(4, 45, 6)])
  show()

  await user.click(screen.getByRole('button', { name: 'Série 3, faite' }))

  expect(screen.getByRole('dialog', { name: 'Série 3' })).toBeInTheDocument()
})
