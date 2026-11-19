import { formatNumber } from '../../lib/format'
import type { Meal } from './nutritionApi'

type Props = {
  meals: Meal[]
  onAdd(meal: Meal): void
}

/** Un bouton par repas récurrent : un geste ajoute ses protéines au total du jour. */
export function QuickMealButtons({ meals, onAdd }: Props) {
  if (meals.length === 0) {
    return <p className="muted">Aucun repas récurrent pour l’instant. Ajoutez-en ci-dessous.</p>
  }

  return (
    <div className="quick-meals">
      {meals.map((meal, index) => (
        <button
          key={`${meal.label}-${index}`}
          type="button"
          className="button button--ghost quick-meals__item"
          aria-label={`${meal.label}, ${formatNumber(meal.grams)} g`}
          onClick={() => onAdd(meal)}
        >
          <span>{meal.label}</span>
          <strong>{formatNumber(meal.grams)} g</strong>
        </button>
      ))}
    </div>
  )
}
