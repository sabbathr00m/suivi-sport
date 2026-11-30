/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

// Vitest neutralise les fichiers CSS : on lit les règles depuis la racine du projet.
const read = (file: string) => readFileSync(resolve(process.cwd(), 'src/styles', file), 'utf8')

/** Corps d'une règle CSS, par son sélecteur exact. */
function rule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)
  expect(start, `règle ${selector}`).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start))
}

// Séance suivante (conception du 30/11) : la semaine montre ses 7 jours, sur une seule ligne.
test('les 7 jours de la tuile Entraînement tiennent sur une ligne, même dans une demi-largeur', () => {
  const browse = read('browse.css')
  const row = rule(browse, '.tuile-parcourir__jours')
  expect(row).toContain('grid-template-columns: repeat(7, minmax(0, 1fr))')
  expect(row).not.toContain('flex-wrap: wrap')
  // Les ronds rétrécissent avec la tuile, sans dépasser leur taille de la carte Séance.
  const pill = rule(browse, '.tuile-parcourir__jours .semaine__jour')
  expect(pill).toContain('aspect-ratio: 1')
  expect(pill).toContain('max-width: 26px')
})

test('carte Séance : le décompte à droite du libellé, les 7 jours sur la ligne d’en dessous', () => {
  const today = read('today.css')
  expect(rule(today, '.semaine')).toContain('grid-template-columns: 1fr auto')
  expect(rule(today, '.semaine__jours')).toContain('grid-column: 1 / -1')
  expect(rule(today, '.semaine__compte')).toContain('grid-row: 1')
  // Plus aucun jour « manqué » : sa règle disparaît.
  expect(today).not.toContain('.semaine__jour--manquee')
})
