import { useEffect, useState, type FormEvent } from 'react'
import { dailyProtein, isTargetMet } from '../../lib/domain/protein'
import { parisDay } from '../../lib/domain/week'
import { formatNumber, parseDecimal } from '../../lib/format'
import * as api from './nutritionApi'
import type { Meal } from './nutritionApi'
import { QuickMealButtons } from './QuickMealButtons'

type Props = { date: Date }

export function NutritionPage({ date }: Props) {
  const day = parisDay(date)

  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [target, setTarget] = useState(0)
  const [quickMeals, setQuickMeals] = useState<Meal[]>([])
  const [entries, setEntries] = useState<Meal[]>([])
  const [deviation, setDeviation] = useState(false)
  const [freeGrams, setFreeGrams] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadFailed(false)
    Promise.all([api.fetchProfile(), api.fetchDay(day)])
      .then(([profile, stored]) => {
        if (!active) return
        setTarget(profile.proteinTargetG)
        setQuickMeals(profile.quickMeals)
        setEntries(stored?.entries ?? [])
        setDeviation(stored?.deviationDeclared ?? false)
      })
      .catch(() => {
        if (active) setLoadFailed(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [day, attempt])

  const total = dailyProtein(entries)
  const met = isTargetMet(total, target)

  /** Optimiste : l'écran change tout de suite, l'échec d'écriture se signale après. */
  function persist(nextEntries: Meal[], nextDeviation: boolean) {
    setEntries(nextEntries)
    setDeviation(nextDeviation)
    setSaveFailed(false)

    const proteinG = dailyProtein(nextEntries)
    api
      .saveDay({
        day,
        entries: nextEntries,
        proteinG,
        targetMet: isTargetMet(proteinG, target),
        deviationDeclared: nextDeviation,
      })
      .catch(() => setSaveFailed(true))
  }

  function handleFreeSubmit(event: FormEvent) {
    event.preventDefault()
    const grams = parseDecimal(freeGrams)
    if (!(grams > 0)) {
      setInputError('Indiquez un nombre de grammes supérieur à 0.')
      return
    }
    setInputError(null)
    setFreeGrams('')
    persist([...entries, { label: 'Autre repas', grams }], deviation)
  }

  if (loading) return <main className="page" aria-busy="true" />

  // Sans la journée ni la cible réelles, toute saisie écraserait ce qui est en base.
  if (loadFailed) {
    return (
      <main className="page">
        <h1>Protéines</h1>
        <p role="alert" className="notice notice--error">
          Chargement impossible. Vérifiez le réseau, puis réessayez.
        </p>
        <button type="button" className="button" onClick={() => setAttempt((count) => count + 1)}>
          Réessayer
        </button>
      </main>
    )
  }

  return (
    <main className="page">
      <h1>Protéines</h1>

      <section className="card stack">
        <div className="row row--between">
          <output className="big-number" aria-label="Total du jour">
            {formatNumber(total)} g
          </output>
          <span className="tag">Cible : {formatNumber(target)} g</span>
        </div>
        <p className="muted">{met ? 'Cible atteinte' : `Encore ${formatNumber(target - total)} g`}</p>
        {deviation && <p className="tag tag--warn">Écart déclaré pour aujourd’hui</p>}
      </section>

      {saveFailed && (
        <p role="alert" className="notice notice--warn">
          Le dernier changement n’a pas été enregistré. Il reste affiché ; refaites une saisie
          quand le réseau revient.
        </p>
      )}

      <section className="stack">
        <h2>Repas récurrents</h2>
        <QuickMealButtons meals={quickMeals} onAdd={(meal) => persist([...entries, meal], deviation)} />
      </section>

      <form className="card stack" onSubmit={handleFreeSubmit} noValidate>
        <div className="row row--end">
          <label className="field">
            <span>Autre repas (g de protéines)</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={freeGrams}
              onChange={(event) => setFreeGrams(event.target.value)}
            />
          </label>
          <button type="submit" className="button">
            Ajouter
          </button>
        </div>
        {inputError && (
          <p role="alert" className="notice notice--error">
            {inputError}
          </p>
        )}
      </form>

      {!deviation && (
        <button
          type="button"
          className="button button--ghost"
          onClick={() => persist(entries, true)}
        >
          Déclarer un écart
        </button>
      )}

      {entries.length > 0 && (
        <section className="stack">
          <h2>Saisies du jour</h2>
          <ul className="list">
            {entries.map((entry, index) => (
              <li key={index} className="card row row--between">
                <span>
                  {entry.label} — {formatNumber(entry.grams)} g
                </span>
                <button
                  type="button"
                  className="button button--ghost"
                  aria-label={`Retirer ${entry.label}, ${formatNumber(entry.grams)} g`}
                  onClick={() =>
                    persist(
                      entries.filter((_, other) => other !== index),
                      deviation,
                    )
                  }
                >
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <QuickMealEditor
        meals={quickMeals}
        onChange={(meals) => {
          setQuickMeals(meals)
          setSaveFailed(false)
          api.saveQuickMeals(meals).catch(() => setSaveFailed(true))
        }}
      />
    </main>
  )
}

function QuickMealEditor({ meals, onChange }: { meals: Meal[]; onChange(meals: Meal[]): void }) {
  const [label, setLabel] = useState('')
  const [grams, setGrams] = useState('')
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const value = parseDecimal(grams)
    if (!label.trim() || !(value > 0)) {
      setError('Indiquez un nom et un nombre de grammes supérieur à 0.')
      return
    }
    setError(null)
    setLabel('')
    setGrams('')
    onChange([...meals, { label: label.trim(), grams: value }])
  }

  return (
    <details className="card">
      <summary>Modifier les repas récurrents</summary>
      <div className="stack details__body">
        {meals.length > 0 && (
          <ul className="list">
            {meals.map((meal, index) => (
              <li key={`${meal.label}-${index}`} className="row row--between">
                <span>
                  {meal.label} — {formatNumber(meal.grams)} g
                </span>
                <button
                  type="button"
                  className="button button--ghost"
                  aria-label={`Supprimer le repas ${meal.label}`}
                  onClick={() => onChange(meals.filter((_, other) => other !== index))}
                >
                  Supprimer
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="stack" onSubmit={handleSubmit} noValidate>
          <div className="row">
            <label className="field">
              <span>Nom du repas</span>
              <input type="text" value={label} onChange={(event) => setLabel(event.target.value)} />
            </label>
            <label className="field">
              <span>Protéines (g)</span>
              <input
                type="text"
                inputMode="decimal"
                value={grams}
                onChange={(event) => setGrams(event.target.value)}
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="notice notice--error">
              {error}
            </p>
          )}
          <button type="submit" className="button button--ghost">
            Ajouter ce repas
          </button>
        </form>
      </div>
    </details>
  )
}
