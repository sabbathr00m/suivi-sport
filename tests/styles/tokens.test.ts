/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

// Vitest neutralise les fichiers CSS (même en `?raw`) et, sous jsdom, import.meta.url n'est pas
// une adresse de fichier : on lit le fichier depuis la racine du projet.
const css = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

// Jetons du §7.1 de la conception : chacun existe en clair et en sombre, sous le même nom.
const TOKEN_NAMES = [
  'fond-page',
  'fond-carte',
  'fond-carte-2',
  'fond-verre',
  'texte-principal',
  'texte-secondaire',
  'ligne-grille',
  'ligne-contour',
  'action-teinte',
  'action-encre',
  'action-sur-encre',
  'categorie-seance',
  'categorie-corps',
  'categorie-proteines',
  'categorie-sommeil',
  'categorie-activite',
  'categorie-coeur',
  'voile-seance',
  'voile-corps',
  'voile-proteines',
  'voile-sommeil',
  'voile-activite',
  'voile-coeur',
  'voile-teinte',
  'sommeil-eveil',
  'sommeil-paradoxal',
  'sommeil-leger',
  'sommeil-profond',
  'etat-bon',
  'etat-attention',
  'etat-serieux',
  'etat-critique',
]

function blockFrom(start: number): string {
  const open = css.indexOf(':root {', start)
  return css.slice(open, css.indexOf('}', open))
}

const lightBlock = blockFrom(0)
const darkBlock = blockFrom(css.indexOf('@media (prefers-color-scheme: dark)'))

function value(block: string, name: string): string | undefined {
  return block.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim().toLowerCase()
}

test('chaque jeton de la spec est défini en clair et en sombre', () => {
  expect(TOKEN_NAMES).toHaveLength(32)
  for (const name of TOKEN_NAMES) {
    expect(value(lightBlock, name), `${name} en clair`).toBeDefined()
    expect(value(darkBlock, name), `${name} en sombre`).toBeDefined()
  }
})

test('les valeurs de catégorie et de texte sont celles validées', () => {
  expect(value(lightBlock, 'categorie-seance')).toBe('#ff9500')
  expect(value(darkBlock, 'categorie-seance')).toBe('#d4760a')
  expect(value(lightBlock, 'categorie-proteines')).toBe('#34c759')
  expect(value(darkBlock, 'categorie-proteines')).toBe('#2aae4c')
  expect(value(lightBlock, 'texte-secondaire')).toBe('#636366')
  expect(value(darkBlock, 'ligne-contour')).toBe('#8e8e93')
})
