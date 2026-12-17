// @vitest-environment node
import { expect, test } from 'vitest'
import {
  applyGuards,
  givesCalorieNumbers,
  mentionsPainOrInjury,
  recoveryGuard,
  swapCandidates,
  tempoPlateauGuard,
  type GuardContext,
} from '../../api/_lib/guards'
import type { Proposal } from '../../api/_lib/schemas'
import type { Signal } from '../../src/lib/domain/signals'

const TODAY = '2026-12-21'

const catalogueEntry = (slug: string, muscleGroup: string, alternativeSlugs: string[] = []) => ({
  slug,
  name: slug,
  muscleGroup,
  equipment: 'Machine',
  alternativeSlugs,
})

const context = (overrides: Partial<GuardContext> = {}): GuardContext => ({
  today: TODAY,
  // Programme en place depuis plus de deux semaines, débutant depuis plus de trois mois.
  programSince: '2026-11-29',
  firstSessionDay: '2026-08-31',
  proteinTargetG: 120,
  program: [
    {
      slug: 'presse-cuisses',
      name: 'Presse à cuisses',
      muscleGroup: 'Quadriceps',
      equipment: 'Machine',
      tracksLoad: true,
      unit: 'reps',
      targetSets: 4,
      targetReps: 10,
      lastLoadKg: 40,
    },
    {
      slug: 'leg-curl-allonge',
      name: 'Leg curl allongé',
      muscleGroup: 'Ischio-jambiers',
      equipment: 'Machine',
      tracksLoad: true,
      unit: 'reps',
      targetSets: 3,
      targetReps: 12,
      lastLoadKg: null,
    },
    {
      slug: 'gainage-planche',
      name: 'Gainage planche',
      muscleGroup: 'Abdominaux',
      equipment: 'Poids du corps',
      tracksLoad: false,
      unit: 'seconds',
      targetSets: 3,
      targetReps: 40,
      lastLoadKg: null,
    },
  ],
  catalogue: [
    catalogueEntry('presse-cuisses', 'Quadriceps', ['hack-squat', 'goblet-squat']),
    catalogueEntry('hack-squat', 'Quadriceps'),
    catalogueEntry('goblet-squat', 'Quadriceps'),
    catalogueEntry('curl-biceps-halteres', 'Biceps'),
  ],
  dumbbellLoads: [],
  availableEquipment: null,
  ...overrides,
})

const rationale = 'Trois séances validées à 40 kg : la charge peut monter.'

const load = (loadKg: number, target = 'presse-cuisses'): Proposal => ({
  kind: 'load',
  target,
  change: { loadKg },
  rationale,
})
const volume = (sets: number, reps: number, target = 'presse-cuisses'): Proposal => ({
  kind: 'volume',
  target,
  change: { sets, reps },
  rationale,
})
const protein = (grams: number): Proposal => ({
  kind: 'protein_target',
  target: 'protein',
  change: { grams },
  rationale,
})
const swap = (replacementSlug: string, target = 'presse-cuisses'): Proposal => ({
  kind: 'exercise_swap',
  target,
  change: { replacementSlug },
  rationale,
})

test('une proposition d augmentation de charge conforme est acceptée', () => {
  expect(applyGuards(load(42.5), context())).toEqual({ ok: true })
})

test('un changement de programme à moins de deux semaines du dernier est refusé', () => {
  // Dernière version du programme créée il y a 10 jours.
  const recent = context({ programSince: '2026-12-11' })

  expect(applyGuards(load(42.5), recent)).toEqual({ ok: false, reason: 'program_changed_recently' })
  expect(applyGuards(volume(3, 10), recent)).toEqual({ ok: false, reason: 'program_changed_recently' })
})

test('deux semaines pile après le dernier changement, le programme peut changer', () => {
  expect(applyGuards(load(42.5), context({ programSince: '2026-12-07' }))).toEqual({ ok: true })
})

test('une proposition abaissant la cible protéines sous le plancher est refusée', () => {
  expect(applyGuards(protein(90), context())).toEqual({ ok: false, reason: 'below_protein_floor' })
})

test('une cible protéines au plancher est permise, même juste après un changement de programme', () => {
  expect(applyGuards(protein(100), context({ programSince: '2026-12-18' }))).toEqual({ ok: true })
})

test('une cible protéines démesurée est refusée', () => {
  expect(applyGuards(protein(400), context())).toEqual({ ok: false, reason: 'protein_target_too_high' })
})

test('une proposition de refonte des exercices est refusée pendant la période débutant', () => {
  expect(applyGuards(swap('hack-squat'), context({ firstSessionDay: '2026-11-30' }))).toEqual({
    ok: false,
    reason: 'beginner_period',
  })
  // Avant même la première séance, on est débutant.
  expect(applyGuards(swap('hack-squat'), context({ firstSessionDay: null }))).toEqual({
    ok: false,
    reason: 'beginner_period',
  })
})

test('après la période débutant, un remplaçant prévu par le catalogue est permis', () => {
  expect(applyGuards(swap('hack-squat'), context())).toEqual({ ok: true })
})

test('un remplaçant déjà au programme est refusé : il y serait deux fois', () => {
  const base = context()
  const withGoblet = context({
    program: [
      ...base.program,
      { ...base.program[0], slug: 'goblet-squat', name: 'Goblet squat', equipment: 'Haltère' },
    ],
  })

  expect(applyGuards(swap('goblet-squat'), withGoblet)).toEqual({ ok: false, reason: 'replacement_not_allowed' })
  expect(applyGuards(swap('hack-squat'), withGoblet)).toEqual({ ok: true })
  expect(swapCandidates('presse-cuisses', withGoblet).map((candidate) => candidate.slug)).toEqual(['hack-squat'])
})

test('un remplaçant hors catalogue ou d un autre groupe musculaire est refusé', () => {
  expect(applyGuards(swap('curl-biceps-halteres'), context())).toEqual({
    ok: false,
    reason: 'replacement_not_allowed',
  })
  expect(applyGuards(swap('exercice-invente'), context())).toEqual({
    ok: false,
    reason: 'replacement_not_allowed',
  })
})

test('une proposition sur un exercice absent du programme est refusée', () => {
  expect(applyGuards(load(42.5, 'developpe-couche-barre'), context())).toEqual({
    ok: false,
    reason: 'unknown_exercise',
  })
})

test('une variation de charge de plus de 20 % est refusée', () => {
  expect(applyGuards(load(50), context())).toEqual({ ok: false, reason: 'load_change_too_large' })
  expect(applyGuards(load(30), context())).toEqual({ ok: false, reason: 'load_change_too_large' })
})

test('une baisse de charge raisonnable, pour débloquer une stagnation, est permise', () => {
  expect(applyGuards(load(36), context())).toEqual({ ok: true })
})

test('une charge sur un exercice jamais fait ou sans charge est refusée', () => {
  expect(applyGuards(load(20, 'leg-curl-allonge'), context())).toEqual({
    ok: false,
    reason: 'no_load_history',
  })
  expect(applyGuards(load(5, 'gainage-planche'), context())).toEqual({
    ok: false,
    reason: 'load_not_tracked',
  })
})

test('une proposition qui ne change rien est refusée', () => {
  expect(applyGuards(load(40), context())).toEqual({ ok: false, reason: 'no_change' })
  expect(applyGuards(volume(4, 10), context())).toEqual({ ok: false, reason: 'no_change' })
  expect(applyGuards(protein(120), context())).toEqual({ ok: false, reason: 'no_change' })
})

// Programme maison (lot 2, 17/12/2026) : un seul haltère réglable, dont les charges possibles sont
// connues. Un palier de 2 kg sur 8 kg fait 25 % : la règle des 20 % ne s'applique pas.
const DUMBBELL_LOADS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]

const home = (overrides: Partial<GuardContext> = {}) =>
  context({
    program: [
      {
        slug: 'squat-goblet',
        name: 'Goblet squat',
        muscleGroup: 'Quadriceps',
        equipment: 'Haltère',
        tracksLoad: true,
        unit: 'reps',
        targetSets: 4,
        targetReps: 12,
        lastLoadKg: 8,
      },
    ],
    catalogue: [
      { slug: 'squat-goblet', name: 'Goblet squat', muscleGroup: 'Quadriceps', equipment: 'Haltère', alternativeSlugs: ['presse-cuisses', 'squat-bulgare'] },
      { slug: 'presse-cuisses', name: 'Presse à cuisses', muscleGroup: 'Quadriceps', equipment: 'Machine', alternativeSlugs: [] },
      { slug: 'squat-bulgare', name: 'Squat bulgare', muscleGroup: 'Quadriceps', equipment: 'Haltère', alternativeSlugs: [] },
      { slug: 'extension-poulie', name: 'Extension à la poulie', muscleGroup: 'Quadriceps', equipment: 'Poulie', alternativeSlugs: [] },
    ],
    dumbbellLoads: DUMBBELL_LOADS,
    availableEquipment: ['Haltère', 'Poids du corps'],
    ...overrides,
  })

test('haltère : la charge possible juste au-dessus ou au-dessous de la dernière est permise, même à 25 %', () => {
  expect(applyGuards(load(10, 'squat-goblet'), home())).toEqual({ ok: true })
  expect(applyGuards(load(6, 'squat-goblet'), home())).toEqual({ ok: true })
})

test('haltère : deux paliers d un coup, ou une charge que l haltère ne fait pas, sont refusés', () => {
  expect(applyGuards(load(12, 'squat-goblet'), home())).toEqual({ ok: false, reason: 'load_not_on_dumbbell_step' })
  expect(applyGuards(load(9, 'squat-goblet'), home())).toEqual({ ok: false, reason: 'load_not_on_dumbbell_step' })
})

test('haltère : une dernière charge hors de la liste mène aux charges possibles voisines', () => {
  const offList = home()
  offList.program[0].lastLoadKg = 13

  expect(applyGuards(load(14, 'squat-goblet'), offList)).toEqual({ ok: true })
  expect(applyGuards(load(12, 'squat-goblet'), offList)).toEqual({ ok: true })
  expect(applyGuards(load(16, 'squat-goblet'), offList)).toEqual({ ok: false, reason: 'load_not_on_dumbbell_step' })
})

test('haltère sans liste de charges : la règle des 20 % s applique, comme avant', () => {
  expect(applyGuards(load(10, 'squat-goblet'), home({ dumbbellLoads: [] }))).toEqual({
    ok: false,
    reason: 'load_change_too_large',
  })
  expect(applyGuards(load(9, 'squat-goblet'), home({ dumbbellLoads: [] }))).toEqual({ ok: true })
})

test('un remplaçant hors du matériel de Brayan est refusé, même prévu par le catalogue', () => {
  expect(applyGuards(swap('squat-bulgare', 'squat-goblet'), home())).toEqual({ ok: true })
  expect(applyGuards(swap('presse-cuisses', 'squat-goblet'), home())).toEqual({
    ok: false,
    reason: 'replacement_not_allowed',
  })
  expect(applyGuards(swap('extension-poulie', 'squat-goblet'), home())).toEqual({
    ok: false,
    reason: 'replacement_not_allowed',
  })
  // Sans liste de matériel, tout le catalogue reste permis.
  expect(applyGuards(swap('presse-cuisses', 'squat-goblet'), home({ availableEquipment: null }))).toEqual({ ok: true })
})

test('un volume hors des bornes de l exercice est refusé', () => {
  expect(applyGuards(volume(8, 10), context())).toEqual({ ok: false, reason: 'volume_out_of_bounds' })
  expect(applyGuards(volume(4, 50), context())).toEqual({ ok: false, reason: 'volume_out_of_bounds' })
  // Gainage : des secondes, pas des répétitions.
  expect(applyGuards(volume(3, 45, 'gainage-planche'), context())).toEqual({ ok: true })
})

test('un raisonnement qui s aventure sur un médicament est refusé', () => {
  const advice: Proposal = { ...load(42.5), rationale: 'Prenez un anti-inflammatoire avant la séance.' }

  expect(applyGuards(advice, context())).toEqual({ ok: false, reason: 'medical_advice' })
})

test.each([
  'Restez autour de 1800 kcal par jour : 110 g de protéines suffiront.',
  'Votre déficit calorique est fort, la cible de 120 g est difficile à tenir.',
  'Comptez vos Calories pour tenir 110 g de protéines.',
])('un raisonnement qui parle de calories est refusé : %s', (rationale) => {
  expect(applyGuards({ ...protein(110), rationale }, context())).toEqual({ ok: false, reason: 'calories' })
})

test.each([
  'Ça tire dans le bas du dos depuis la dernière série',
  'Ça me tire derrière la cuisse',
  'Ça me lance dans le genou quand je pousse',
  'Au genou, ça lance.',
  'J’ai des élancements dans le coude',
  'J’ai le dos bloqué depuis hier',
  'Je me suis bloqué le dos en soulevant la barre',
  'J’ai l’épaule bloquée',
  'Un nerf coincé dans la nuque, je crois',
  'Ça craque dans le genou à chaque répétition',
  'Ça a craqué dans mon épaule',
  'Mon genou craque quand je descends',
])('une tournure de douleur est détectée : %s', (message) => {
  expect(mentionsPainOrInjury(message)).toBe(true)
})

test.each([
  'Pas mal du tout cette séance',
  'J’ai des courbatures partout',
  'Je suis courbaturé des jambes',
  // Un écart alimentaire, que le chat doit pouvoir noter.
  'J’ai craqué sur une pizza ce midi',
  // Une stagnation, une machine prise, une séance manquée : rien de médical.
  'Je suis bloqué à 40 kg depuis trois séances',
  'La presse est bloquée, quelqu’un a laissé ses affaires',
  'Je suis coincé au travail ce soir',
  'Je tire 40 kg au tirage vertical',
  'Ça lance bien la semaine',
])('une phrase sans douleur n est pas détectée : %s', (message) => {
  expect(mentionsPainOrInjury(message)).toBe(false)
})

const shortSleep: Signal = {
  kind: 'short_sleep',
  detail: { averageHours: 5.4, nightsMeasured: 6, shortNights: 4 },
}
const restingHrUp: Signal = { kind: 'resting_hr_up', detail: { averageBpm: 64, baselineBpm: 56 } }

test('une hausse de charge est écartée quand la récupération est mauvaise', () => {
  expect(recoveryGuard(load(42), context(), [shortSleep])).toEqual({ ok: false, reason: 'poor_recovery' })
})

test('une baisse de charge passe malgré une mauvaise récupération', () => {
  expect(recoveryGuard(load(36), context(), [shortSleep])).toEqual({ ok: true })
})

test('une hausse de volume est écartée quand la récupération est mauvaise', () => {
  expect(recoveryGuard(volume(4, 12), context(), [restingHrUp])).toEqual({
    ok: false,
    reason: 'poor_recovery',
  })
  expect(recoveryGuard(volume(3, 10), context(), [restingHrUp])).toEqual({ ok: true })
})

test('sans signal de récupération, une hausse de charge passe', () => {
  expect(recoveryGuard(load(42), context(), [])).toEqual({ ok: true })
})

test('la cible de protéines n est pas concernée', () => {
  expect(recoveryGuard(protein(130), context(), [shortSleep])).toEqual({ ok: true })
})

test('à la charge la plus lourde de l’haltère, une stagnation déjà validée bloque charge et volume de cet exercice seul', () => {
  const plateau: Signal = {
    kind: 'stagnation',
    detail: { slug: 'presse-cuisses', exercise: 'Presse', loadKg: 40, sessions: 3, since: '2026-11-30', atDumbbellMax: true },
  }
  expect(tempoPlateauGuard(load(36), [plateau])).toEqual({ ok: false, reason: 'tempo_plateau' })
  expect(tempoPlateauGuard(volume(5, 10), [plateau])).toEqual({ ok: false, reason: 'tempo_plateau' })
  expect(tempoPlateauGuard(load(36, 'leg-curl-allonge'), [plateau])).toEqual({ ok: true })
  expect(tempoPlateauGuard(protein(130), [plateau])).toEqual({ ok: true })
  // Une stagnation ordinaire garde la règle commune.
  const ordinary: Signal = { kind: 'stagnation', detail: { ...plateau.detail, atDumbbellMax: undefined } }
  expect(tempoPlateauGuard(load(36), [ordinary])).toEqual({ ok: true })
})

test.each([
  'Visez 1 800 kcal par jour.',
  'Un déficit de 500 calories suffit.',
  'Vos besoins sont d’environ 2 400 kcal.',
  'Vous dépensez 9 600 kJ par jour.',
  'Mille calories de moins par jour, c’est trop.',
  'Comptez vos calories pendant une semaine.',
])('pour l assistant, un chiffre de calories ou l invitation à les compter est repéré : %s', (text) => {
  expect(givesCalorieNumbers(text)).toBe(true)
})

test.each([
  'La perte de gras vient d’un déficit calorique : manger un peu moins qu’on ne dépense.',
  'Les boissons sucrées apportent beaucoup de calories sans caler.',
  'Visez 120 g de protéines et 8 000 pas par jour.',
  'En 2 semaines, les aliments les plus caloriques ne calent pas mieux.',
])('pour l assistant, expliquer sans chiffrer reste permis : %s', (text) => {
  expect(givesCalorieNumbers(text)).toBe(false)
})

test('une mesure en kilojoules compte comme des calories', () => {
  expect(applyGuards({ ...load(42), rationale: 'Vous dépensez 9 600 kJ par jour.' }, context())).toEqual({
    ok: false,
    reason: 'calories',
  })
})
