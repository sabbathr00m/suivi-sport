import { expect, test } from 'vitest'
import {
  DUMBBELL_INCREMENT_KG,
  isDumbbell,
  LOAD_INCREMENT_KG,
  loadStep,
  loadUnitOf,
  nextLoad,
  SECONDS_STEP,
  SINGLE_DUMBBELL_EQUIPMENT,
  stepLoad,
  suggestLoad,
} from '../../src/lib/domain/progression'

let day = 0
const session = (load: number, allRepsCompleted: boolean) => ({
  day: `2026-11-${String(++day).padStart(2, '0')}`,
  load,
  allRepsCompleted,
})
const done = (load: number) => session(load, true)
const missed = (load: number) => session(load, false)

// Règle du programme, retenue par Brayan : +2,5 kg dès que toutes les séries passent.
test('nextLoad propose +2,5 kg dès que la dernière séance est validée', () => {
  expect(nextLoad([done(40)], 2.5)).toBe(42.5)
})

test('nextLoad renvoie null si la dernière séance est incomplète', () => {
  expect(nextLoad([done(40), done(40), missed(40)], 2.5)).toBeNull()
})

test('nextLoad renvoie null sans historique', () => {
  expect(nextLoad([], 2.5)).toBeNull()
})

test('nextLoad ne regarde que la dernière séance', () => {
  expect(nextLoad([missed(40), missed(40), done(40)], 2.5)).toBe(42.5)
})

test('nextLoad part de la charge de la dernière séance, même juste après une hausse', () => {
  expect(nextLoad([done(37.5), done(40)], 2.5)).toBe(42.5)
})

// Pas de l'haltère inconnu (salle de Brayan) : 2,5 kg par défaut, dans une constante à part.
test('pas de charge des haltères', () => {
  expect(LOAD_INCREMENT_KG).toBe(2.5)
  expect(DUMBBELL_INCREMENT_KG).toBe(2.5)
  expect(loadStep('Haltères')).toBe(DUMBBELL_INCREMENT_KG)
  expect(loadStep('Machine')).toBe(LOAD_INCREMENT_KG)
})

test('les exercices en durée avancent de 5 secondes', () => {
  expect(SECONDS_STEP).toBe(5)
})

// Un seul haltère réglable (lot 2, 17/12/2026) : les charges possibles sont une liste, inventée ici.
const loads = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]
const single = SINGLE_DUMBBELL_EQUIPMENT

test('le matériel « haltère unique » a son nom exact', () => {
  expect(SINGLE_DUMBBELL_EQUIPMENT).toBe('Haltère')
})

test('stepLoad avance et recule d’une charge possible de l’haltère', () => {
  expect(stepLoad(12, 1, single, loads)).toBe(14)
  expect(stepLoad(12, -1, single, loads)).toBe(10)
})

test('stepLoad ramène une charge saisie hors de la liste à la plus proche dans le sens demandé', () => {
  expect(stepLoad(13, 1, single, loads)).toBe(14)
  expect(stepLoad(13, -1, single, loads)).toBe(12)
})

test('stepLoad reste aux bornes de l’haltère', () => {
  expect(stepLoad(20, 1, single, loads)).toBe(20)
  expect(stepLoad(2, -1, single, loads)).toBe(2)
  // Au-delà des bornes (un disque ajouté), la valeur saisie reste, sauf à revenir dans la liste.
  expect(stepLoad(25, 1, single, loads)).toBe(25)
  expect(stepLoad(25, -1, single, loads)).toBe(20)
  expect(stepLoad(1, -1, single, loads)).toBe(1)
  expect(stepLoad(1, 1, single, loads)).toBe(2)
})

test('stepLoad sans valeur part de la charge la plus légère', () => {
  expect(stepLoad(null, 1, single, loads)).toBe(2)
  expect(stepLoad(null, -1, single, loads)).toBe(2)
})

test('stepLoad retombe sur le pas de 2,5 kg sans liste ou pour un autre matériel', () => {
  expect(stepLoad(12, 1, single, [])).toBe(14.5)
  expect(stepLoad(40, 1, 'Machine', loads)).toBe(42.5)
  expect(stepLoad(2.5, -1, 'Machine', [])).toBe(2.5)
  expect(stepLoad(null, 1, 'Machine', [])).toBe(2.5)
  expect(stepLoad(null, -1, 'Haltères', [])).toBe(2.5)
})

test('stepLoad lit une liste dans le désordre ou avec des doublons comme triée', () => {
  expect(stepLoad(4, 1, single, [8, 4, 4, 6])).toBe(6)
  expect(stepLoad(8, -1, single, [8, 4, 4, 6])).toBe(6)
})

test('suggestLoad propose la charge possible suivante après une séance validée', () => {
  expect(suggestLoad([done(12)], single, loads)).toEqual({ load: 14, atMax: false })
  expect(suggestLoad([done(13)], single, loads)).toEqual({ load: 14, atMax: false })
})

test('suggestLoad ne propose rien à la charge maximale de l’haltère, et le dit', () => {
  expect(suggestLoad([done(20)], single, loads)).toEqual({ load: null, atMax: true })
  expect(suggestLoad([done(22)], single, loads)).toEqual({ load: null, atMax: true })
})

test('au maximum validé, la consigne reste quand la descente lente fait perdre des répétitions', () => {
  // Maximum validé, puis séance au maximum non validée (tempo) : la consigne ne s'efface pas.
  expect(suggestLoad([done(20), missed(20)], single, loads)).toEqual({ load: null, atMax: true })
  expect(suggestLoad([done(20), missed(20), missed(20)], single, loads)).toEqual({ load: null, atMax: true })
  // Jamais validé au maximum : pas de consigne.
  expect(suggestLoad([done(18), missed(20)], single, loads)).toEqual({ load: null, atMax: false })
  // Redescendu sous le maximum : la progression normale reprend.
  expect(suggestLoad([done(20), missed(18)], single, loads)).toEqual({ load: null, atMax: false })
  expect(suggestLoad([done(20), done(18)], single, loads)).toEqual({ load: 20, atMax: false })
})

test('au maximum, une hausse de volume du bilan n’efface pas la consigne de tempo', () => {
  // Validée au maximum sous l’ancienne cible (validatedThen), non validée face à la nouvelle.
  const raised = (validatedThen: boolean | undefined) => ({
    day: '2026-12-10',
    load: 20,
    allRepsCompleted: false,
    ...(validatedThen === undefined ? {} : { validatedThen }),
  })
  expect(suggestLoad([raised(true), missed(20)], single, loads)).toEqual({ load: null, atMax: true })
  // Jamais validée, ni alors ni aujourd’hui : pas de consigne.
  expect(suggestLoad([raised(false), missed(20)], single, loads)).toEqual({ load: null, atMax: false })
  // Cible de la séance inconnue : on juge face à celle d’aujourd’hui, comme avant.
  expect(suggestLoad([raised(undefined), missed(20)], single, loads)).toEqual({ load: null, atMax: false })
})

test('suggestLoad ne propose rien sans séance validée', () => {
  expect(suggestLoad([missed(12)], single, loads)).toEqual({ load: null, atMax: false })
  expect(suggestLoad([missed(20)], single, loads)).toEqual({ load: null, atMax: false })
  expect(suggestLoad([], single, loads)).toEqual({ load: null, atMax: false })
})

test('suggestLoad garde le pas de 2,5 kg sans liste ou pour un autre matériel', () => {
  expect(suggestLoad([done(40)], 'Machine', loads)).toEqual({ load: 42.5, atMax: false })
  expect(suggestLoad([done(12)], single, [])).toEqual({ load: 14.5, atMax: false })
})

test('unité de la charge : par haltère pour une paire, en kilos pour un haltère unique', () => {
  expect(loadUnitOf('Haltères')).toBe('kg par haltère')
  expect(loadUnitOf('Haltère')).toBe('kg')
  expect(loadUnitOf('Machine')).toBe('kg')
})

test('isDumbbell reconnaît l’haltère unique et la paire', () => {
  expect(isDumbbell('Haltère')).toBe(true)
  expect(isDumbbell('Haltères')).toBe(true)
  expect(isDumbbell('Machine')).toBe(false)
  expect(isDumbbell('Poids du corps')).toBe(false)
})
