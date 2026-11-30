import type { Tab } from '../navigation/routes'
import { Icon, type IconName } from './Icon'

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'aujourdhui', label: 'Aujourd’hui', icon: 'aujourdhui' },
  { id: 'parcourir', label: 'Parcourir', icon: 'parcourir' },
  { id: 'bilan', label: 'Bilan', icon: 'bilan' },
]

type Props = { tab: Tab; onChange(tab: Tab): void }

/** Barre d'onglets flottante, en verre translucide ; l'onglet actif est dans une pastille teintée. */
export function TabBar({ tab, onChange }: Props) {
  return (
    <nav className="barre-onglets" aria-label="Sections">
      {TABS.map((item) => (
        <button
          key={item.id}
          type="button"
          className="barre-onglets__onglet"
          aria-current={tab === item.id ? 'page' : undefined}
          onClick={() => onChange(item.id)}
        >
          <Icon name={item.icon} size={24} />
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  )
}
