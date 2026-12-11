/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

// Vitest neutralise les fichiers CSS : on lit les règles depuis la racine du projet.
const components = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8')

/** Corps d'une règle CSS, par son sélecteur exact. */
function rule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)
  expect(start, `règle ${selector}`).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start))
}

/** Seuil d'une grille de tuiles, en px, pour un texte de 17 px (la taille par défaut d'iOS). */
const thresholdAt17px = (selector: string) =>
  Number(/--tuiles-seuil: ([\d.]+)rem/.exec(rule(components, selector))?.[1]) * 17

/** Largeur de chacune des deux colonnes d'une grille de tuiles, de 10 px d'écart, moins un demi-pixel. */
const halfOf = (width: number) => (width - 11) / 2

test('les tuiles passent sur une colonne quand le texte grandit, jamais à la taille par défaut (relecture du lot 1, 11/12/2026)', () => {
  const grid = rule(components, '.tuiles')
  // Une colonne dès que la demi-largeur est sous le seuil, en rem pour suivre la taille du texte
  // d'iOS ; sinon les deux colonnes d'avant.
  expect(grid).toContain('repeat(auto-fill, minmax(min(100%, max(var(--tuiles-seuil), (100% - 11px) / 2)), 1fr))')
  expect(grid).toContain('gap: 10px')

  // Le seuil grandit avec ce que porte la ligne du libellé : le « i », puis l'alerte, selon la
  // longueur des libellés qui peuvent la porter.
  const plain = thresholdAt17px('.tuiles')
  const info = thresholdAt17px('.tuiles:has(.bouton-info)')
  const alert = thresholdAt17px('.tuiles:has(:is(.tuile--seance, .tuile--proteines, .tuile--sommeil) .tuile__alerte)')
  const heartAlert = thresholdAt17px('.tuiles:has(.tuile--coeur .tuile__alerte)')
  expect(plain).toBeLessThan(info)
  expect(info).toBeLessThan(alert)
  expect(alert).toBeLessThan(heartAlert)

  // À 17 px, sur l'iPhone le plus étroit (375 points, 16 px de marge de page de chaque côté), deux
  // colonnes partout : au Bilan, même avec l'alerte d'une tuile du cœur, et dans la carte
  // Récupération (16 px de marge intérieure de plus), dont les tuiles ont un « i » mais pas d'alerte.
  expect(heartAlert).toBeLessThanOrEqual(halfOf(375 - 2 * 16))
  expect(info).toBeLessThanOrEqual(halfOf(375 - 2 * 16 - 2 * 16))
})

test('en très grand texte, le texte de droite d’un en-tête à « i » passe sous le titre au lieu de sortir de la carte (relecture du lot 1, 11/12/2026)', () => {
  // Le titre suivi de son « i » ne se comprime plus sous son plus long mot : c'est le texte de
  // droite qui se resserre, puis passe à la ligne.
  expect(rule(components, '.titre-info')).not.toContain('min-width: 0')
  expect(rule(components, '.carte:has(> .carte__entete > .titre-info)')).toContain('container-type: inline-size')

  // Seulement quand la carte est étroite pour la taille du texte : aux tailles courantes, rien ne change.
  const start = components.indexOf('@container (width < 12em) {')
  expect(start, 'requête de conteneur').toBeGreaterThanOrEqual(0)
  const query = components.slice(start)
  expect(rule(query, '.carte__entete:has(> .titre-info)')).toContain('flex-wrap: wrap')
  expect(rule(query, '.carte__entete > .titre-info + .texte-secondaire')).toContain('margin-left: auto')
})
