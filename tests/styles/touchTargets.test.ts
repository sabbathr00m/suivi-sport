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

// Conception, §7.3 et §10 : toute cible fait au moins 44 points, même quand le dessin est plus petit.
test('une pastille de série se touche sur 44 points, sans chevaucher sa voisine', () => {
  const session = read('session.css')
  expect(rule(session, '.serie')).toContain('width: 32px')
  // 32 px de rond et 6 px de marge tactile de chaque côté : 44 px.
  expect(rule(session, 'button.serie::before')).toContain('inset: -6px')
  // Deux marges de 6 px tiennent dans l'écart : les zones ne se recouvrent pas.
  expect(rule(session, '.series__pastilles')).toContain('gap: 12px')
})

test('une option du choix de période se touche sur 44 points de haut', () => {
  const components = read('components.css')
  expect(rule(components, '.segmente__option')).toContain('min-height: 36px')
  expect(rule(components, '.segmente__option::before')).toContain('inset: -4px 0')
})

test('l’heure d’une saisie du jour se touche sur 44 points, dans une colonne alignée (heure des repas, 11/12/2026)', () => {
  // Le bouton d'heure est un lien d'action : 44 points de haut, comme « Retirer » sur la même ligne.
  expect(rule(read('components.css'), '.btn-lien')).toContain('min-height: 44px')
  // Assez large pour « 23 h 59 » : les noms des repas commencent tous au même endroit.
  const time = rule(read('details.css'), '.saisies__heure')
  expect(time).toContain('flex: none')
  expect(time).toContain('min-width: 4.5em')
})

test('le bouton d’information se touche sur 44 points, sans chevaucher le détail de la carte (explication d’un chiffre, 11/12/2026)', () => {
  const components = read('components.css')
  const info = rule(components, '.bouton-info')
  // 28 px dessinés et 8 px de marge tactile de chaque côté : 44 px.
  expect(info).toContain('width: 28px')
  expect(info).toContain('height: 28px')
  expect(rule(components, '.bouton-info::before')).toContain('inset: -8px')
  // Pas de marge négative sur les côtés : la marge tactile de 8 px tient dans l'écart de 8 px de
  // l'en-tête de carte, sans passer sur « Voir le détail » ; en hauteur, -4 px pour que les
  // 28 px n'agrandissent pas une ligne de titre.
  expect(info).toContain('margin: -4px 0')
  expect(rule(components, '.carte__entete')).toContain('gap: 8px')
  // L'écart ne suffit que si le titre garde sa largeur : comprimé, il ferait passer le « i » sur
  // le détail. C'est le détail qui passe à la ligne, et la pastille de Récupération sous le titre.
  expect(rule(components, '.carte__titre:has(> .bouton-info)')).toContain('flex-shrink: 0')
  // En grand texte, le détail passe sous le titre, calé à droite (la pastille de Récupération, à
  // gauche), au lieu de sortir de la carte.
  expect(rule(components, '.carte__entete:has(> .carte__titre > .bouton-info)')).toContain('flex-wrap: wrap')
  const detail = rule(components, '.carte__entete:has(> .carte__titre > .bouton-info) > .carte__detail')
  expect(detail).toContain('flex: 1 1 0')
  expect(detail).toContain('max-width: max-content')
  expect(detail).toContain('margin-left: auto')
})

test('« Voir » sur une étape d’échauffement se touche sur 44 points de large et de haut (lot 2, 17/12/2026)', () => {
  expect(rule(read('components.css'), '.btn-lien')).toContain('min-height: 44px')
  expect(rule(read('session.css'), '.routine__voir')).toContain('min-width: 44px')
})
