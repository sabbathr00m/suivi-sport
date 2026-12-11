import type { ReactNode } from 'react'

/**
 * Les 21 icônes de l'annexe A de la conception, plus « info » (explication d'un chiffre, 11/12/2026) :
 * 24 × 24, trait de 2, couleur héritée.
 */
export const ICON_NAMES = [
  'seance',
  'proteines',
  'corps',
  'activite',
  'sommeil',
  'coeur',
  'recuperation',
  'aujourdhui',
  'parcourir',
  'bilan',
  'chevron',
  'retour',
  'plus',
  'moins',
  'assistant',
  'fermer',
  'coche',
  'annuler',
  'etincelle',
  'attention',
  'info',
  'profil',
] as const

export type IconName = (typeof ICON_NAMES)[number]

const SHAPES: Record<IconName, ReactNode> = {
  seance: <path d="M6.5 7.5v9M3.5 10v4M17.5 7.5v9M20.5 10v4M6.5 12h11" />,
  proteines: <path d="M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 21V3c-2 1-3.5 3.5-3.5 7 0 1.5.8 2.5 2 2.5H17" />,
  corps: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M8.5 10a4.5 4.5 0 0 1 7 0M12 10.5l1.5-2" />
    </>
  ),
  activite: (
    <path d="M8.5 3.5c1.6 0 2.4 1.7 2.4 3.8s-1 3.7-2.4 3.7-2.4-1.6-2.4-3.7S6.9 3.5 8.5 3.5zM6.6 14h3.8v1.6a1.9 1.9 0 0 1-3.8 0zM15.5 7.5c1.6 0 2.4 1.7 2.4 3.8s-1 3.7-2.4 3.7-2.4-1.6-2.4-3.7.8-3.8 2.4-3.8zM13.6 18h3.8v.6a1.9 1.9 0 0 1-3.8 0z" />
  ),
  sommeil: <path d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1z" />,
  coeur: <path d="M12 20s-7.5-4.5-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.5 12 20 12 20z" />,
  recuperation: (
    <>
      <path d="M4.5 16a7.5 7.5 0 1 1 15 0" />
      <path d="M12 16l3.2-4.2" />
    </>
  ),
  aujourdhui: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="3.5" />
      <path d="M8 3v3.5M16 3v3.5M4 10h16M9.5 15l1.8 1.8 3.4-3.6" />
    </>
  ),
  parcourir: (
    <>
      <rect x="4" y="4" width="6.8" height="6.8" rx="2" />
      <rect x="13.2" y="4" width="6.8" height="6.8" rx="2" />
      <rect x="4" y="13.2" width="6.8" height="6.8" rx="2" />
      <rect x="13.2" y="13.2" width="6.8" height="6.8" rx="2" />
    </>
  ),
  bilan: (
    <>
      <rect x="4.5" y="3" width="15" height="18" rx="3.5" />
      <path d="M8.5 16.5v-3M12 16.5V9M15.5 16.5v-5" />
    </>
  ),
  chevron: <path d="m9.5 6 6 6-6 6" />,
  retour: <path d="m14.5 6-6 6 6 6" />,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  moins: <path d="M5.5 12h13" />,
  assistant: (
    <>
      <path d="M5 18.5V6.5a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 19 6.5v7a2.5 2.5 0 0 1-2.5 2.5H8.3z" />
      <path d="M9 9.5h6M9 12.5h3.5" />
    </>
  ),
  fermer: <path d="M7 7l10 10M17 7 7 17" />,
  coche: <path d="m5.5 12.5 4.2 4.2 8.8-9.2" />,
  annuler: (
    <>
      <path d="M9 13.5 4.5 9 9 4.5" />
      <path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-2" />
    </>
  ),
  etincelle: (
    <path d="M12 3.5c.7 4.3 2.4 6 6.5 6.6-4.1.6-5.8 2.4-6.5 6.6-.7-4.2-2.4-6-6.5-6.6 4.1-.6 5.8-2.3 6.5-6.6zM18.5 15.5c.3 1.6.9 2.2 2.5 2.5-1.6.3-2.2.9-2.5 2.5-.3-1.6-.9-2.2-2.5-2.5 1.6-.3 2.2-.9 2.5-2.5z" />
  ),
  attention: (
    <>
      <path d="M12 4.5 3 19.5h18z" />
      <path d="M12 10v4.2M12 16.9v.2" />
    </>
  ),
  // Un « i » dans un cercle, avec le même point arrondi que « attention ».
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 7.9v.2" />
    </>
  ),
  profil: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c1.2-3 3.8-4.5 7-4.5s5.8 1.5 7 4.5" />
    </>
  ),
}

type Props = {
  name: IconName
  size?: number
  /** Avec un libellé, l'icône est une image nommée ; sans, elle est décorative. */
  label?: string
}

export function Icon({ name, size = 24, label }: Props) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: false }
  return (
    <svg
      className="icone"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...a11y}
    >
      {SHAPES[name]}
    </svg>
  )
}
