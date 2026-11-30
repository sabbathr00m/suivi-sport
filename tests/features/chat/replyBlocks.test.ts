import { expect, test } from 'vitest'
import { replyBlocks } from '../../../src/features/chat/replyBlocks'

test('une réponse sans liste reste un paragraphe', () => {
  expect(replyBlocks('Visez 30 g au petit-déjeuner. Un skyr de 150 g en apporte 15.')).toEqual([
    { kind: 'paragraph', text: 'Visez 30 g au petit-déjeuner. Un skyr de 150 g en apporte 15.' },
  ])
})

test('des lignes en tirets deviennent une liste, entre la phrase qui l annonce et celle qui conclut', () => {
  expect(replyBlocks('Pour demain :\n- Skyr 150 g : 15 g\n- Poulet 120 g : 36 g\nTotal : 51 g.')).toEqual([
    { kind: 'paragraph', text: 'Pour demain :' },
    { kind: 'list', ordered: false, items: ['Skyr 150 g : 15 g', 'Poulet 120 g : 36 g'] },
    { kind: 'paragraph', text: 'Total : 51 g.' },
  ])
})

test('des puces « • » comptent comme des tirets', () => {
  expect(replyBlocks('• Œufs\n• Thon')).toEqual([{ kind: 'list', ordered: false, items: ['Œufs', 'Thon'] }])
})

test('des étapes numérotées deviennent une liste ordonnée', () => {
  expect(replyBlocks('1. Échauffez-vous à vide.\n2) Montez par paliers de 10 kg.')).toEqual([
    { kind: 'list', ordered: true, items: ['Échauffez-vous à vide.', 'Montez par paliers de 10 kg.'] },
  ])
})

test('les lignes d un paragraphe se rejoignent ; une ligne vide sépare deux paragraphes', () => {
  expect(replyBlocks('Première phrase.\nSuite de la même idée.\n\nAutre paragraphe.')).toEqual([
    { kind: 'paragraph', text: 'Première phrase. Suite de la même idée.' },
    { kind: 'paragraph', text: 'Autre paragraphe.' },
  ])
})

test('un tiret au milieu d une phrase ne fait pas de liste, et le gras en astérisques disparaît', () => {
  expect(replyBlocks('**Menu** du jour - simple et rassasiant.')).toEqual([
    { kind: 'paragraph', text: 'Menu du jour - simple et rassasiant.' },
  ])
})
