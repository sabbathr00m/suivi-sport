// @vitest-environment node
import { expect, test } from 'vitest'
import { matchesMediaType, NOT_A_MEAL, shapeEstimate } from '../../api/_lib/mealPhoto'

/** Sortie du modèle pour une croziflette, telle que le format imposé la rend. */
const output = (overrides: Record<string, unknown> = {}) => ({
  isMeal: true,
  dish: 'Croziflette aux lardons végétaux',
  items: [
    { food: 'Reblochon', grams: 82.4, proteinG: 16.3 },
    { food: 'Lardons végétaux', grams: 45, proteinG: 7.6 },
    { food: 'Crozets', grams: 150, proteinG: 7.4 },
  ],
  lowG: 27.6,
  highG: 37.2,
  unseen: 'La quantité de lardons sous le fromage.',
  ...overrides,
})

test('une estimation est arrondie au gramme, et le chiffre proposé est la borne basse', () => {
  expect(shapeEstimate(output())).toEqual({
    ok: true,
    answer: {
      estimate: {
        dish: 'Croziflette aux lardons végétaux',
        items: [
          { food: 'Reblochon', grams: 82, proteinG: 16 },
          { food: 'Lardons végétaux', grams: 45, proteinG: 8 },
          { food: 'Crozets', grams: 150, proteinG: 7 },
        ],
        lowG: 27,
        highG: 38,
        suggestedG: 27,
        unseen: 'La quantité de lardons sous le fromage.',
      },
    },
  })
})

test('si le détail sort de la fourchette, elle s élargit pour le contenir', () => {
  const shaped = shapeEstimate(
    output({
      items: [
        { food: 'Poulet', grams: 40, proteinG: 12 },
        { food: 'Lentilles', grams: 145, proteinG: 13 },
      ],
      lowG: 10,
      highG: 20,
    }),
  )

  expect(shaped).toMatchObject({ ok: true, answer: { estimate: { lowG: 10, highG: 25, suggestedG: 10 } } })
})

test('une photo sans repas donne un message, sans estimation', () => {
  expect(shapeEstimate(output({ isMeal: false }))).toEqual({
    ok: true,
    answer: { estimate: null, message: NOT_A_MEAL },
  })
  expect(NOT_A_MEAL).toBe('Je ne vois pas de repas sur cette photo.')
})

test.each([
  ['un aliment sans poids', { items: [{ food: 'Poulet', grams: 0, proteinG: 0 }] }],
  ['un aliment de plus de 2 kg', { items: [{ food: 'Poulet', grams: 2500, proteinG: 30 }] }],
  ['des protéines négatives', { items: [{ food: 'Poulet', grams: 100, proteinG: -1 }] }],
  ['plus de 300 g de protéines pour un aliment', { items: [{ food: 'Poulet', grams: 1000, proteinG: 301 }] }],
  ['une fourchette à l envers', { lowG: 40, highG: 30 }],
  ['une fourchette au-delà de 300 g', { highG: 320 }],
  ['une sortie hors du format', { items: 'beaucoup' }],
])('une sortie invraisemblable est écartée : %s', (_, overrides) => {
  expect(shapeEstimate(output(overrides))).toMatchObject({ ok: false })
})

test.each(['Environ 900 kcal de plus avec la crème.', 'Évitez ce plat si vous prenez un médicament.'])(
  'une phrase sur les calories ou le médical est retirée de ce qui manque : %s',
  (unseen) => {
    expect(shapeEstimate(output({ unseen }))).toMatchObject({ ok: true, answer: { estimate: { unseen: '' } } })
  },
)

test('un nom de plat ou d aliment qui parle de calories écarte la sortie', () => {
  expect(shapeEstimate(output({ dish: 'Gratin hypocalorique' }))).toMatchObject({ ok: false })
  expect(
    shapeEstimate(output({ items: [{ food: 'Crème (300 kcal)', grams: 20, proteinG: 1 }] })),
  ).toMatchObject({ ok: false })
})

test('le nom du plat, qui deviendra le libellé du repas, tient en 80 caractères', () => {
  const shaped = shapeEstimate(output({ dish: `  ${'Croziflette '.repeat(12)}` }))

  expect(shaped.ok && shaped.answer.estimate?.dish.length).toBe(80)
})

const bytes = (...values: number[]) => Buffer.from(values).toString('base64')
const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01)
const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d)
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]).toString(
  'base64',
)

test('le type annoncé d une image se vérifie sur ses premiers octets', () => {
  expect(matchesMediaType(jpeg, 'image/jpeg')).toBe(true)
  expect(matchesMediaType(png, 'image/png')).toBe(true)
  expect(matchesMediaType(webp, 'image/webp')).toBe(true)
  expect(matchesMediaType(png, 'image/jpeg')).toBe(false)
  expect(matchesMediaType(jpeg, 'image/webp')).toBe(false)
  expect(matchesMediaType(Buffer.from('pas une image').toString('base64'), 'image/png')).toBe(false)
})
