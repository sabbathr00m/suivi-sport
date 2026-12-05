import { useState, type FormEvent } from 'react'
import { formatNumber, parseDecimal } from '../../lib/format'
import { SecondaryButton } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { TextField } from '../../ui/TextField'
import type { Meal } from './nutritionApi'

/** `onChange` répond faux si la liste est refusée : elle n'a encore jamais été lue. */
type Props = { meals: Meal[]; onChange(meals: Meal[]): boolean; onClose(): void }

/** Feuille « Repas récurrents » : l'éditeur de l'ancien écran Protéines, mêmes règles et messages. */
export function QuickMealsSheet({ meals, onChange, onClose }: Props) {
  const [label, setLabel] = useState('')
  const [grams, setGrams] = useState('')
  const [error, setError] = useState<string | null>(null)

  /** Un changement refusé ne passe jamais pour enregistré : il le dit, et ce qui est saisi reste. */
  function save(next: Meal[]): boolean {
    const saved = onChange(next)
    setError(saved ? null : 'Liste non enregistrée : elle n’est pas encore chargée. Vérifiez le réseau, puis réessayez.')
    return saved
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const value = parseDecimal(grams)
    if (!label.trim() || !(value > 0)) {
      setError('Indiquez un nom et un nombre de grammes supérieur à 0.')
      return
    }
    if (!save([...meals, { label: label.trim(), grams: value }])) return
    setLabel('')
    setGrams('')
  }

  return (
    <Sheet title="Repas récurrents" onClose={onClose}>
      {meals.length === 0 ? (
        <p className="texte-secondaire">Aucun repas récurrent pour l’instant.</p>
      ) : (
        <ul className="liste-repas">
          {meals.map((meal, index) => (
            <li key={`${meal.label}-${index}`} className="liste-repas__ligne">
              <span className="liste-repas__nom">{meal.label}</span>
              <span className="liste-repas__grammes">{`${formatNumber(meal.grams)} g`}</span>
              <button
                type="button"
                className="btn-lien btn-lien--danger"
                aria-label={`Supprimer le repas ${meal.label}`}
                onClick={() => save(meals.filter((_, other) => other !== index))}
              >
                Supprimer
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="nouveau-repas" onSubmit={handleSubmit} noValidate>
        <h3 className="nouveau-repas__titre">Nouveau repas</h3>
        <div className="nouveau-repas__champs">
          <TextField label="Nom du repas" kind="text" placeholder="Skyr" value={label} onChange={setLabel} />
          <TextField label="Protéines" accessibleLabel="Protéines (g)" unit="g" value={grams} onChange={setGrams} />
        </div>
        {error && (
          <p role="alert" className="message-erreur">
            {error}
          </p>
        )}
        <SecondaryButton type="submit">Ajouter ce repas</SecondaryButton>
      </form>
    </Sheet>
  )
}
