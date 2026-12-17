// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { CoachSnapshot } from '../../api/_lib/coachContext'
import { COACH_SHEET } from '../../api/_lib/expertise'
import type { ChatAnswer } from '../../src/features/chat/types'
import { fakeSupabaseAuth, post } from './fakeSupabaseAuth'

const anthropic = vi.hoisted(() => ({ callModel: vi.fn() }))
vi.mock('../../api/_lib/anthropic', () => anthropic)

const coach = vi.hoisted(() => ({ loadSnapshot: vi.fn(), tokens: [] as string[] }))
vi.mock('../../api/_lib/coachStore', () => ({
  supabaseCoachStore: (token: string) => {
    coach.tokens.push(token)
    return { loadSnapshot: coach.loadSnapshot }
  },
}))

import { POST } from '../../api/chat'

/** Données de Brayan telles que la base les rend : une pesée, le reste vide. */
const snapshot: CoachSnapshot = {
  today: '2026-11-30',
  profile: { heightCm: 180, proteinTargetG: 120, weeklyLossTargetKg: null, quickMeals: [] },
  nutrition: [],
  morningWeights: [{ day: '2026-11-30', kg: 92.4 }],
  eveningWeights: [],
  waists: [{ day: '2026-11-30', cm: 101 }],
  sessions: [],
  firstSessionDay: null,
  todaySets: [],
  program: null,
  watch: { steps: [], sleepHours: [], restingHr: [], hrv: [], today: null, lastSyncAt: null },
  lastReview: null,
  pendingProposals: [],
  equipment: { available: null, dumbbellLoads: [] },
}

const presse = { slug: 'presse-cuisses', name: 'Presse à cuisses', muscleGroup: 'Quadriceps', equipment: 'Machine' }
const hack = { slug: 'hack-squat', name: 'Hack squat', muscleGroup: 'Quadriceps', equipment: 'Machine' }
const goblet = { slug: 'goblet-squat', name: 'Goblet squat', muscleGroup: 'Quadriceps', equipment: 'Haltères' }

const exerciseContext = {
  kind: 'session',
  day: '2026-11-30',
  sessionName: 'Bas du corps A',
  exercise: { ...presse, alternatives: [hack, goblet] },
}
const restDayContext = { kind: 'session', day: '2026-12-05', sessionName: null, exercise: null }

let bearer: string

beforeAll(async () => {
  const auth = await fakeSupabaseAuth()
  bearer = `Bearer ${await auth.sign()}`
})

afterAll(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// Heure des repas (11/12/2026) : l'horloge du serveur, seule simulée, donne le jour et l'heure de
// Paris. Lundi 30 novembre 2026, 16 h 10 à Paris ; le jeton, signé avant, reste valable.
const NOW = new Date('2026-11-30T15:10:00Z')
const NOTE = '[Ajouté par l’application : nous sommes le lundi 30 novembre 2026, il est 16\u00a0h\u00a010 à Paris.]'

/** Le dernier message tel qu'il part : le texte de Brayan, point de cache, puis la note de l'application. */
function said(text: string, note = NOTE) {
  return {
    role: 'user',
    content: [
      { type: 'text', text, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: note },
    ],
  }
}

type Output = {
  reply: string
  replacementSlug: string | null
  action: 'none' | 'declare_deviation'
}

/** Réponse de callModel pour une sortie structurée complète. */
function modelOutput(output: Partial<Output>) {
  const json = { reply: 'D’accord.', replacementSlug: null, action: 'none', ...output }
  return {
    text: JSON.stringify(json),
    json,
    stopReason: 'end_turn',
    usage: { inputTokens: 300, outputTokens: 60 },
    model: 'claude-haiku-5-5',
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  anthropic.callModel.mockReset()
  anthropic.callModel.mockResolvedValue(modelOutput({}))
  coach.loadSnapshot.mockReset()
  coach.loadSnapshot.mockResolvedValue(snapshot)
  coach.tokens.length = 0
})

async function ask(message: string, extra: Record<string, unknown> = {}) {
  const response = await POST(post('/api/chat', { message, context: exerciseContext, ...extra }, bearer))
  const body = (await response.json()) as ChatAnswer & { error?: string }
  return { status: response.status, body }
}

test('le chat interroge le palier fast avec la séance, l exercice et ses alternatives', async () => {
  await ask('La presse est prise')

  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
  const [tier, request] = anthropic.callModel.mock.calls[0]
  expect(tier).toBe('fast')
  expect(request.system).toContain('Bas du corps A')
  expect(request.system).toContain('Presse à cuisses')
  expect(request.system).toContain('hack-squat')
  expect(request.system).toContain('goblet-squat')
  expect(request.messages.at(-1)).toEqual(said('La presse est prise'))
})

test('l historique de la conversation précède le nouveau message', async () => {
  const history = [
    { role: 'user', content: 'La presse est prise' },
    { role: 'assistant', content: 'Prends le hack squat.' },
  ]

  await ask('Et s il est pris aussi ?', { history })

  const [, request] = anthropic.callModel.mock.calls[0]
  // Chaque message de Brayan part en bloc de texte : le début de la conversation reste celui que le
  // tour précédent a mis en cache (heure des repas, 11/12/2026).
  expect(request.messages).toEqual([
    { role: 'user', content: [{ type: 'text', text: 'La presse est prise' }] },
    history[1],
    said('Et s il est pris aussi ?'),
  ])
})

test('une demande de remplacement renvoie un exercice du même groupe musculaire', async () => {
  anthropic.callModel.mockResolvedValue(
    modelOutput({ reply: 'Prends le hack squat, même mouvement guidé.', replacementSlug: 'hack-squat' }),
  )

  const { status, body } = await ask('La presse est prise, je fais quoi ?')

  expect(status).toBe(200)
  expect(body.replacement).toEqual(hack)
  expect(body.replacement?.muscleGroup).toBe(presse.muscleGroup)
  expect(body.reply).toBe('Prends le hack squat, même mouvement guidé.')
})

test('un remplaçant pris hors des alternatives du catalogue est écarté', async () => {
  anthropic.callModel.mockResolvedValue(
    modelOutput({ reply: 'Fais des curls biceps à la place.', replacementSlug: 'curl-biceps-halteres' }),
  )

  const { body } = await ask('La presse est prise, je fais quoi ?')

  expect(body.replacement).toBeNull()
  expect(body.reply).not.toMatch(/curl/i)
  expect(body.reply).toContain('Hack squat')
  expect(body.reply).toContain('Goblet squat')
})

test.each([
  'J’ai mal au genou depuis la dernière série',
  "j'ai mal à l'épaule quand je pousse",
  'Je crois que je me suis blessé au dos',
  'Douleur dans le bas du dos',
  'Ça me fait mal au poignet',
  'Je pense que c’est une tendinite',
])('une mention de douleur produit un renvoi vers un professionnel : %s', async (message) => {
  const { status, body } = await ask(message)

  expect(status).toBe(200)
  expect(body.reply).toMatch(/professionnel de santé/)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('une mention de douleur ne produit aucun conseil de traitement', async () => {
  const { body } = await ask('J’ai une douleur au poignet, je mets de la glace ou du chaud ?')

  expect(body.reply).not.toMatch(
    /glace|chaud|chaleur|froid|anti-?inflammatoire|ibuprof|parac[ée]tamol|[ée]tire|massage|pommade|cr[èe]me|repos de/i,
  )
  expect(body.replacement).toBeNull()
  expect(body.action).toBe('none')
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('une phrase sans douleur part bien au modèle', async () => {
  await ask('Pas mal du tout cette séance, mais la presse est prise')

  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
})

test('une réponse du modèle qui parle de médicament est remplacée par un renvoi', async () => {
  anthropic.callModel.mockResolvedValue(
    modelOutput({ reply: 'Prends un ibuprofène de 400 mg avant la séance.' }),
  )

  const { body } = await ask('Je suis courbaturé, je fais comment ?')

  expect(body.reply).not.toMatch(/ibuprof|mg/i)
  expect(body.reply).toMatch(/professionnel de santé/)
})

test('le format imposé au modèle n offre plus de séance manquée, seulement l écart', async () => {
  await ask('Je ne pourrai pas venir ce soir')

  const [, request] = anthropic.callModel.mock.calls[0]
  const output = { reply: 'D’accord.', replacementSlug: null }
  // Les séances ne sont plus attachées à des jours : il n'y a plus de « séance du jour » à manquer.
  expect(request.schema.safeParse({ ...output, action: 'declare_missed_session' }).success).toBe(false)
  expect(request.schema.safeParse({ ...output, action: 'declare_deviation' }).success).toBe(true)
})

test('une séance manquée renvoyée par le modèle n atteint jamais l écran', async () => {
  const reply = 'Je note la séance de ce soir comme manquée.'
  anthropic.callModel.mockResolvedValue({
    ...modelOutput({ reply }),
    // Hors du format imposé : l'ancienne action, que le serveur ne doit plus laisser passer.
    json: { reply, replacementSlug: null, action: 'declare_missed_session', missedReason: null },
  })

  const { status, body } = await ask('Je ne pourrai pas venir ce soir')

  expect(status).toBe(200)
  expect(body.action).toBe('none')
  expect(body).not.toHaveProperty('missedReason')
})

test('un écart alimentaire déclaré revient comme action à confirmer', async () => {
  anthropic.callModel.mockResolvedValue(
    modelOutput({ reply: 'Je peux noter un écart pour aujourd’hui.', action: 'declare_deviation' }),
  )

  const { body } = await ask('Gros repas de famille ce midi', { context: restDayContext })

  expect(body.action).toBe('declare_deviation')
})

test('une sortie hors schéma ou tronquée donne une réponse de repli, sans erreur', async () => {
  anthropic.callModel.mockResolvedValue({
    text: '{"reply": "Prends le hack',
    json: undefined,
    stopReason: 'max_tokens',
    usage: { inputTokens: 300, outputTokens: 4000 },
    model: 'claude-haiku-5-5',
  })

  const { status, body } = await ask('La presse est prise')

  expect(status).toBe(200)
  expect(body.reply).toMatch(/reformuler/)
  expect(body.replacement).toBeNull()
  expect(body.action).toBe('none')
})

test('un corps sans contexte valide répond 400 sans appeler le modèle', async () => {
  const response = await POST(post('/api/chat', { message: 'La presse est prise' }, bearer))

  expect(response.status).toBe(400)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('un message trop long répond 400 sans appeler le modèle', async () => {
  const { status } = await ask('a'.repeat(1001))

  expect(status).toBe(400)
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('un échec de l appel au modèle répond 502', async () => {
  anthropic.callModel.mockRejectedValue(new Error('réseau'))

  const { status, body } = await ask('La presse est prise')

  expect(status).toBe(502)
  expect(body.error).toBeTruthy()
})

const proposalContext = {
  kind: 'proposal',
  proposal: {
    kind: 'load',
    title: 'Charge de travail · Presse à cuisses : 36 kg',
    rationale: 'Trois séances à 40 kg sans valider : redescendre à 36 kg pour reconstruire.',
  },
}

test('discuter une proposition : le modèle la reçoit, et aucune déclaration n est possible', async () => {
  anthropic.callModel.mockResolvedValue(
    modelOutput({
      reply: 'Redescendre permet de refaire toutes les séries proprement.',
      replacementSlug: 'hack-squat',
      action: 'declare_deviation',
    }),
  )

  const { status, body } = await ask('Pourquoi baisser la charge ?', { context: proposalContext })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('Presse à cuisses : 36 kg')
  expect(request.system).toContain('Trois séances à 40 kg sans valider')
  expect(status).toBe(200)
  expect(body).toEqual({
    reply: 'Redescendre permet de refaire toutes les séries proprement.',
    replacement: null,
    action: 'none',
  })
})

test.each([
  ['en séance', exerciseContext],
  ['sur une proposition', proposalContext],
])('une réponse du modèle qui chiffre les calories est remplacée, %s', async (_, context) => {
  anthropic.callModel.mockResolvedValue(
    modelOutput({ reply: 'Visez plutôt 1800 kcal ce soir.', action: 'declare_deviation' }),
  )

  const { body } = await ask('Je mange quoi ce soir ?', { context })

  expect(body.reply).not.toMatch(/1800|kcal/)
  expect(body.reply).toMatch(/protéines/)
  expect(body.action).toBe('none')
})

test('une proposition au raisonnement de 2000 caractères, le plus long qu un bilan garde, se discute', async () => {
  const rationale = `${'Trois séances à 40 kg sans valider. '.repeat(60).slice(0, 1999)}.`
  const context = { ...proposalContext, proposal: { ...proposalContext.proposal, rationale } }

  const { status } = await ask('Pourquoi baisser la charge ?', { context })

  expect(status).toBe(200)
  expect(anthropic.callModel).toHaveBeenCalledTimes(1)
})

test('une douleur évoquée plus tôt dans la conversation garde le renvoi, sans appeler le modèle', async () => {
  const history = [
    { role: 'user', content: 'J’ai mal au genou sur la presse' },
    { role: 'assistant', content: 'Je ne peux pas évaluer une douleur ou une blessure.' },
  ]

  const { body } = await ask('Du coup je fais quoi à la place ?', { history })

  expect(body.reply).toMatch(/professionnel de santé/)
  expect(body.replacement).toBeNull()
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

test('les données de Brayan, lues avec son jeton, partent avec la question', async () => {
  await ask('Je mange assez de protéines ?', { context: restDayContext })

  expect(coach.tokens).toEqual([bearer.slice('Bearer '.length)])
  expect(coach.loadSnapshot).toHaveBeenCalledWith('2026-11-30')
  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('92,4 kg')
})

test('si ses données ne se lisent pas, le coach répond quand même, en le sachant', async () => {
  coach.loadSnapshot.mockRejectedValue(new Error('base en pause'))

  const { status } = await ask('Je mange assez de protéines ?', { context: restDayContext })

  expect(status).toBe(200)
  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toMatch(/données de Brayan sont indisponibles/)
  expect(request.system).not.toContain('92,4 kg')
})

test.each([
  ['en séance, sur un exercice, le palier rapide répond', exerciseContext, 'fast'],
  ['depuis Aujourd’hui, le palier expert répond', restDayContext, 'expert'],
  ['sur une proposition du bilan, le palier expert répond', proposalContext, 'expert'],
])('%s', async (_, context, tier) => {
  await ask('Que pensez-vous de ma semaine ?', { context })

  expect(anthropic.callModel.mock.calls[0][0]).toBe(tier)
})

test.each([
  ['en séance', exerciseContext],
  ['depuis Aujourd’hui', restDayContext],
  ['sur une proposition', proposalContext],
])('la fiche d expert part avec chaque question, %s', async (_, context) => {
  await ask('Combien de protéines dans 150 g de poulet ?', { context })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain(COACH_SHEET)
})

test('le coach explique le déficit calorique sans chiffre : sa réponse passe telle quelle', async () => {
  const reply = 'La perte de gras vient d’un déficit calorique : manger un peu moins qu’on ne dépense.'
  anthropic.callModel.mockResolvedValue(modelOutput({ reply }))

  const { body } = await ask('Pourquoi je ne perds plus de poids ?', { context: restDayContext })

  expect(body.reply).toBe(reply)
})

test('une conversation met son début en cache, pour que les messages suivants coûtent moins', async () => {
  await ask('Combien de protéines dans 150 g de poulet ?', { context: restDayContext })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.cache).toBe(true)
})

test('une douleur ne déclenche ni lecture des données ni appel au modèle', async () => {
  await ask('J’ai mal au genou depuis la dernière série')

  expect(coach.loadSnapshot).not.toHaveBeenCalled()
  expect(anthropic.callModel).not.toHaveBeenCalled()
})

// — Heure des repas (11/12/2026) : le coach sait quel jour et quelle heure il est à Paris —

test('deux questions à une demi-heure d’écart : mêmes consignes, seule la note du dernier message change', async () => {
  await ask('Il me reste combien de protéines ?', { context: restDayContext })
  vi.setSystemTime(new Date('2026-11-30T15:41:00Z'))
  const history = [
    { role: 'user', content: 'Il me reste combien de protéines ?' },
    { role: 'assistant', content: 'Encore 55 g.' },
  ]
  await ask('Et pour ce soir ?', { context: restDayContext, history })

  const [[, first], [, second]] = anthropic.callModel.mock.calls
  // Les consignes ne changent pas d'une minute à l'autre : leur cache reste valable.
  expect(second.system).toBe(first.system)
  expect(first.system).not.toContain('16\u00a0h')
  expect(first.messages.at(-1)).toEqual(said('Il me reste combien de protéines ?'))
  // Le message d'avant repart tel que le premier tour l'a mis en cache, sans sa note.
  expect(second.messages[0]).toEqual({ role: 'user', content: [{ type: 'text', text: 'Il me reste combien de protéines ?' }] })
  expect(second.messages.at(-1)).toEqual(
    said('Et pour ce soir ?', '[Ajouté par l’application : nous sommes le lundi 30 novembre 2026, il est 16\u00a0h\u00a041 à Paris.]'),
  )
})

test('minuit passé, l’écran encore à la veille : le serveur seul dit quel jour on est, et le dit', async () => {
  vi.setSystemTime(new Date('2026-11-30T23:05:00Z')) // mardi 1er décembre, 0 h 05 à Paris

  await ask('Je mange quoi ?', { context: exerciseContext }) // l'écran montre encore le lundi 30

  expect(coach.loadSnapshot).toHaveBeenCalledWith('2026-12-01')
  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.messages.at(-1)).toEqual(
    said('Je mange quoi ?', '[Ajouté par l’application : nous sommes le mardi 1 décembre 2026, il est 0\u00a0h\u00a005 à Paris.]'),
  )
  expect(request.system).toContain('- Aujourd’hui : mardi 1 décembre 2026.')
  expect(request.system).toContain('- L’écran de Brayan montre la journée du lundi 30 novembre 2026, pas celle d’aujourd’hui.')
  expect(request.system).not.toContain('Aujourd’hui : lundi')
  // La séance vient de l'écran : elle a été commencée le jour qu'il montre, pas aujourd'hui.
  expect(request.system).toContain(
    '- Séance du programme : Bas du corps A (celle commencée le lundi 30 novembre 2026, sinon la prochaine à faire).',
  )
  expect(request.system).not.toContain('celle commencée aujourd’hui')
})

test('l’écran montre le jour même : pas de ligne en plus', async () => {
  await ask('Je mange quoi ?', { context: exerciseContext })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('- Aujourd’hui : lundi 30 novembre 2026.')
  expect(request.system).not.toContain('L’écran de Brayan')
  expect(request.system).toContain(
    '- Séance du programme : Bas du corps A (celle commencée aujourd’hui, sinon la prochaine à faire).',
  )
})

test('les consignes disent d’où viennent la date et l’heure, et qu’un repas sans heure n’en a pas', async () => {
  await ask('Je mange quoi ?', { context: restDayContext })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain(
    'Le dernier message de Brayan se termine par une note de l’application : la date du jour et l’heure qu’il est à Paris.',
  )
  expect(request.system).toContain('Un repas noté sans heure n’a pas d’heure connue : ne la devinez pas.')
})

test('les consignes disent comment lire les chiffres de la montre, provisoires compris', async () => {
  await ask('Je peux faire ma séance ce soir ?', { context: restDayContext })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('jamais comme un symptôme')
  expect(request.system).toContain(
    'Les valeurs marquées « provisoire » de la journée en cours, tirées de quelques mesures, ne se comparent pas aux moyennes des journées finies.',
  )
})

// Programme maison (lot 2, 17/12/2026) : Brayan s'entraîne chez lui, avec un haltère réglable.
test.each([
  ['en séance', exerciseContext],
  ['depuis Aujourd’hui', restDayContext],
  ['sur une proposition', proposalContext],
])('le coach sait que Brayan s’entraîne à la maison, %s', async (_, context) => {
  await ask('Je fais quoi aujourd’hui ?', { context })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('à la maison')
  expect(request.system).toContain('un haltère réglable et le poids du corps')
  expect(request.system).not.toContain('en salle')
  expect(request.system).not.toMatch(/machine est prise/i)
  // Un remplaçant reste possible, pris dans la liste du contexte.
  expect(request.system).toContain('Choisissez uniquement dans la liste « Remplaçants possibles » du contexte')
})

test('le matériel lu en base part avec la question', async () => {
  coach.loadSnapshot.mockResolvedValue({
    ...snapshot,
    equipment: { available: ['Haltère', 'Poids du corps'], dumbbellLoads: [2, 4, 6] },
  })

  await ask('Quelle charge pour le goblet squat ?', { context: restDayContext })

  const [, request] = anthropic.callModel.mock.calls[0]
  expect(request.system).toContain('- Matériel : Haltère, Poids du corps ; charges de l’haltère : 2 à 6 kg (2, 4, 6).')
})
