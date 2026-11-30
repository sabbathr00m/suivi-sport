import { Icon } from './Icon'

type Props = { label: string; onClick(): void }

/** Retour vers la page précédente, qui porte son nom (« ‹ Parcourir »). */
export function BackButton({ label, onClick }: Props) {
  return (
    <button type="button" className="retour" aria-label={`Retour : ${label}`} onClick={onClick}>
      <Icon name="retour" size={22} />
      <span>{label}</span>
    </button>
  )
}
