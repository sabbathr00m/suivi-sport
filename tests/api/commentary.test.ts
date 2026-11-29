// @vitest-environment node
import { expect, test } from 'vitest'
import { checkSentence, keepCommentary } from '../../api/_lib/commentary'

test('une phrase chiffrée passe', () => {
  expect(checkSentence('Vos pas ont reculé de 9 100 à 7 450 par jour.')).toEqual({ ok: true })
})

test('une phrase sans chiffre est écartée', () => {
  expect(checkSentence('Pensez à bien dormir.')).toEqual({
    ok: false,
    reason: 'no_figure',
  })
})

test('une phrase médicale est écartée', () => {
  expect(checkSentence('Prenez 400 mg d’ibuprofène avant la séance.')).toEqual({
    ok: false,
    reason: 'medical_advice',
  })
})

test('une phrase sur les calories est écartée', () => {
  expect(checkSentence('Vous avez dépensé 2 300 kcal mardi.')).toEqual({
    ok: false,
    reason: 'calories',
  })
  expect(checkSentence('Vos calories brûlées ont doublé en 2 semaines.')).toEqual({
    ok: false,
    reason: 'calories',
  })
  expect(checkSentence('Vous avez dépensé 9 600 kJ mardi.')).toEqual({
    ok: false,
    reason: 'calories',
  })
})

test('une phrase de plus de 300 caractères est écartée', () => {
  const long = `${'Vos pas ont reculé de 9 100 à 7 450 par jour. '.repeat(8)}`.trim()
  expect(long.length).toBeGreaterThan(300)
  expect(checkSentence(long)).toEqual({ ok: false, reason: 'too_long' })
})

test('au plus 4 phrases sont gardées', () => {
  const sentences = [1, 2, 3, 4, 5].map((n) => `Séance numéro ${n} validée.`)

  const { kept, discarded } = keepCommentary(sentences)

  expect(kept).toEqual(sentences.slice(0, 4))
  expect(discarded).toEqual([{ proposal: sentences[4], reason: 'commentary:over_limit' }])
})

test('les phrases écartées partent au journal avec leur motif', () => {
  const { kept, discarded } = keepCommentary(['Pensez à bien dormir.', 'Deux nuits sous 6 h cette semaine.'])

  expect(kept).toEqual(['Deux nuits sous 6 h cette semaine.'])
  expect(discarded).toEqual([{ proposal: 'Pensez à bien dormir.', reason: 'commentary:no_figure' }])
})

test('une valeur qui n est pas une liste de phrases ne donne rien', () => {
  expect(keepCommentary(undefined)).toEqual({ kept: [], discarded: [] })
  expect(keepCommentary(['ok 1', 42])).toEqual({
    kept: ['ok 1'],
    discarded: [{ proposal: 42, reason: 'commentary:invalid' }],
  })
})
