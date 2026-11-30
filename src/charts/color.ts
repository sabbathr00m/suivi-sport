import { useSyncExternalStore } from 'react'

/** Encre d'un texte posé sur un bloc de couleur : blanche (« clair ») ou presque noire (« sombre »). */
export type Ink = 'clair' | 'sombre'

type Rgb = [number, number, number]

/** Le presque-noir de l'encre sombre (#1C1C1E). */
const NEAR_BLACK: Rgb = [28, 28, 30]

function parse(color: string): Rgb | null {
  const value = color.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1]
    return [0, 2, 4].map((start) => parseInt(digits.slice(start, start + 2), 16)) as Rgb
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(value)
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null
}

/** Luminance relative (WCAG). */
function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const s = value / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/** L'encre qui contraste le plus avec `color` ; blanche quand la couleur ne se lit pas. */
export function inkOn(color: string): Ink {
  const rgb = parse(color)
  if (!rgb) return 'clair'
  const background = luminance(rgb)
  return contrast(background, 1) >= contrast(background, luminance(NEAR_BLACK)) ? 'clair' : 'sombre'
}

/** Valeur d'une couleur `var(--nom)` dans le thème en cours ; toute autre couleur est rendue telle quelle. */
export function resolveColor(color: string): string {
  const variable = /^var\((--[\w-]+)\)$/.exec(color.trim())
  if (!variable) return color
  return getComputedStyle(document.documentElement).getPropertyValue(variable[1]).trim()
}

const DARK = '(prefers-color-scheme: dark)'

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(DARK)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

const isDark = () => typeof window.matchMedia === 'function' && window.matchMedia(DARK).matches

/** Vrai en thème sombre ; fait relire les couleurs des jetons quand le thème change. */
export function useDarkScheme(): boolean {
  return useSyncExternalStore(subscribe, isDark, () => false)
}
