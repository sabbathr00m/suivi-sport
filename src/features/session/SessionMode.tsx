import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { guideFor, type Guide } from '../../lib/domain/guides'
import { SECONDS_STEP } from '../../lib/domain/progression'
import { sessionProgress } from '../../lib/domain/training'
import { parisDay } from '../../lib/domain/week'
import { formatNumber } from '../../lib/format'
import { LinkButton, PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import type { ChatContext } from '../chat/types'
import { EditSetSheet } from './EditSetSheet'
import { CUE_TEXT, loadControl, loadUnit, startingLoad, targetSentence } from './exerciseText'
import { FinishedCard } from './FinishedCard'
import { GuideSheet } from './GuideSheet'
import { NextExercises } from './NextExercises'
import { RoutineChecklist } from './RoutineChecklist'
import { readRoutineState, writeRoutineState, type RoutineState } from './routineState'
import { SetDots } from './SetDots'
import { Stepper } from './Stepper'
import type { SessionSet } from './types'
import { UndoToast } from './UndoToast'
import { useSessionLog } from './useSessionLog'

type Props = {
  date: Date
  /** Faux quand le mode séance est caché sous les onglets, où il reste monté. */
  visible?: boolean
  /** Retour vers Aujourd'hui : la séance continue. */
  onBack(): void
  /** L'assistant, avec l'exercice en cours pour contexte. */
  onOpenAssistant(context: ChatContext): void
}

type Draft = { load: number | null; reps: number | null }

/**
 * Deux touchers sur « Valider » plus rapprochés que ça sont un double toucher, pas deux séries. Un
 * double toucher involontaire tient sous 300 à 400 ms ; valider de nouveau après avoir vu le bouton
 * passer à la série suivante (des séries oubliées, rattrapées) prend plus longtemps, et compte.
 */
const DOUBLE_TAP_MS = 400

// L'exercice choisi hors de l'ordre est gardé sur l'appareil pour la journée : relancée par iOS
// pendant le repos, l'app reprend sur lui, pas sur le premier exercice pas encore fait.
const CHOSEN_PREFIX = 'suivi-sport:exercice-choisi:'
const chosenKey = (day: string) => `${CHOSEN_PREFIX}${day}`

function readChosen(day: string): string | null {
  try {
    return localStorage.getItem(chosenKey(day))
  } catch {
    return null
  }
}

function storeChosen(day: string, exerciseId: string | null) {
  try {
    // Le choix d'un jour précédent ne sert plus : il ne s'accumule pas sur l'appareil.
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(CHOSEN_PREFIX) && key !== chosenKey(day)) localStorage.removeItem(key)
    }
    if (exerciseId === null) localStorage.removeItem(chosenKey(day))
    else localStorage.setItem(chosenKey(day), exerciseId)
  } catch {
    // Stockage indisponible (navigation privée, quota) : le choix tient tant que l'app reste ouverte.
  }
}

/** Mode séance plein écran (conception, §8.3 ; maquette 7:143). */
export function SessionMode({ date, visible = true, onBack, onOpenAssistant }: Props) {
  const { loading, error, reload, day, sets, logSet, retryFailed, updateSet, deleteLastSet, deleteError, endSession } =
    useSessionLog(date)
  // Exercice choisi dans la liste (machine prise) ; sinon le premier exercice pas encore fait. Un
  // exercice gardé qui n'est pas au programme du jour est ignoré (`currentId`).
  const [chosen, setChosen] = useState<string | null>(() => readChosen(parisDay(date)))
  // Réglages gardés d'une série à l'autre, par exercice.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [invalid, setInvalid] = useState<string | null>(null)
  // Série touchée pour être corrigée, bandeau d'annulation, confirmation de fin.
  const [editing, setEditing] = useState<SessionSet | null>(null)
  // `reselect` : la série du bandeau était la dernière prévue d'un exercice choisi hors de l'ordre.
  const [toast, setToast] = useState<{ id: number; exerciseId: string; text: string; reselect: boolean } | null>(null)
  const [confirmingEnd, setConfirmingEnd] = useState(false)
  // Fiche du mouvement ouverte (« Voir le mouvement »).
  const [shownGuide, setShownGuide] = useState<Guide | null>(null)
  // Cases de l'échauffement et du retour au calme, gardées sur l'appareil pour la journée ; relues
  // quand la journée change (le mode séance suit le nouveau jour à minuit).
  const today = parisDay(date)
  const [routines, setRoutines] = useState(() => ({ day: today, state: readRoutineState(today), reopened: false }))
  if (routines.day !== today) setRoutines({ day: today, state: readRoutineState(today), reopened: false })
  const saveRoutines = (state: RoutineState, reopened = routines.reopened) => {
    setRoutines({ day: routines.day, state, reopened })
    writeRoutineState(routines.day, state)
  }
  const toggle = (checked: number[], index: number) =>
    checked.includes(index) ? checked.filter((other) => other !== index) : [...checked, index].sort((a, b) => a - b)
  // « Échauffement terminé » et « Revoir » disparaissent quand on les touche (la carte se replie ou se
  // déplie) : le focus passe à « Revoir » ou à la première étape, pour que VoiceOver garde sa place.
  const warmupRef = useRef<HTMLDivElement>(null)
  const warmupFocus = useRef<'collapsed' | 'expanded' | null>(null)
  useEffect(() => {
    const target = warmupFocus.current
    if (!target) return
    warmupFocus.current = null
    warmupRef.current?.querySelector<HTMLElement>(target === 'collapsed' ? 'button' : 'input[type="checkbox"]')?.focus()
  })
  // Caché (retour aux onglets, par un bouton ou par le geste du système), le mode séance reste
  // monté : sa feuille et sa confirmation se ferment, sinon la feuille laisserait figée la page
  // affichée à sa place, et toutes deux reviendraient à la réouverture. Exercice et réglages restent.
  if (!visible && (editing !== null || confirmingEnd || shownGuide !== null)) {
    setEditing(null)
    setConfirmingEnd(false)
    setShownGuide(null)
  }
  const dismissToast = useCallback(() => setToast(null), [])
  // Chaque validation a son bandeau : un nouveau numéro relance le délai d'annulation.
  const toastCount = useRef(0)
  // Instant du toucher qui a validé la dernière série, pour ignorer le second d'un double toucher.
  const lastValidation = useRef(Number.NEGATIVE_INFINITY)

  const exercises = day?.exercises ?? []
  const progress = sessionProgress(exercises, sets)
  const currentId = (chosen !== null && exercises.some((exercise) => exercise.exerciseId === chosen) ? chosen : null) ?? progress.current
  const current = exercises.find((exercise) => exercise.exerciseId === currentId) ?? null

  const openAssistant = () =>
    onOpenAssistant({
      kind: 'session',
      day: parisDay(date),
      programDayId: day?.id ?? null,
      sessionName: day?.name ?? null,
      exerciseId: current?.exerciseId ?? null,
    })

  const header = (title: string, subtitle?: string) => (
    <header className="seance__entete">
      <button type="button" className="bouton-rond" aria-label="Retour : Aujourd’hui" onClick={onBack}>
        <Icon name="retour" size={22} />
      </button>
      <div className="seance__titres">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <button type="button" className="bouton-rond" aria-label="Assistant" onClick={openAssistant}>
        <Icon name="assistant" size={22} />
      </button>
    </header>
  )

  const screen = (children: ReactNode) => <div className="seance">{children}</div>

  if (loading) {
    return screen(
      <div className="seance__contenu" aria-busy="true">
        {header('Séance')}
        <p className="visually-hidden" role="status">
          Chargement de la séance…
        </p>
        <div className="carte">
          <Skeleton lines={5} />
        </div>
      </div>,
    )
  }

  if (error) {
    return screen(
      <div className="seance__contenu">
        {header('Séance')}
        <div className="carte">
          <p role="alert">Chargement impossible. Vérifiez le réseau, puis réessayez.</p>
          <LinkButton onClick={reload}>Réessayer</LinkButton>
        </div>
      </div>,
    )
  }

  if (!day) {
    return screen(
      <div className="seance__contenu">
        {header('Repos')}
        <div className="carte">
          <p>Pas de séance au programme aujourd’hui.</p>
          <p className="texte-secondaire">C’est là que le muscle se construit.</p>
        </div>
      </div>,
    )
  }

  const currentSets = current
    ? sets.filter((set) => set.exerciseId === current.exerciseId).sort((a, b) => a.setNumber - b.setNumber)
    : []
  const failed = sets.filter((set) => set.sync === 'failed').length
  const index = current ? exercises.indexOf(current) + 1 : null
  const timed = current?.unit === 'seconds'
  // Sans réglage touché depuis l'ouverture (l'app relancée par iOS, par exemple), la série suivante
  // reprend la dernière faite aujourd'hui, comme le font les réglages gardés d'une série à l'autre.
  const lastSet = currentSets.at(-1)
  const draft: Draft | null = current
    ? (drafts[current.exerciseId] ??
      (lastSet ? { load: lastSet.loadKg, reps: lastSet.reps } : { load: startingLoad(current), reps: current.targetReps }))
    : null

  function change(field: keyof Draft, value: number | null) {
    if (!current || !draft) return
    setInvalid(null)
    setDrafts((previous) => ({ ...previous, [current.exerciseId]: { ...draft, [field]: value } }))
  }

  function choose(exerciseId: string | null) {
    setChosen(exerciseId)
    storeChosen(parisDay(date), exerciseId)
  }

  /** `at` : l'instant du toucher, celui de l'évènement. */
  function validate(at: number) {
    if (!current || !draft) return
    // Le second toucher d'un double toucher enregistrerait une série non faite, sur la série
    // suivante, voire sur l'exercice suivant après la dernière série prévue (M2). Un toucher daté
    // avant le précédent (une autre horloge) n'en est pas un : « Valider » ne se bloque jamais.
    const gap = at - lastValidation.current
    if (gap >= 0 && gap < DOUBLE_TAP_MS) return
    const loadKg = current.tracksLoad ? draft.load : null
    if (current.tracksLoad && !(loadKg !== null && loadKg > 0)) {
      setInvalid('La charge doit être supérieure à 0 kg.')
      return
    }
    if (draft.reps === null || !Number.isInteger(draft.reps) || draft.reps <= 0) {
      setInvalid(
        timed
          ? 'La durée doit être un nombre de secondes supérieur à 0.'
          : 'Le nombre de répétitions doit être un entier supérieur à 0.',
      )
      return
    }
    setInvalid(null)
    lastValidation.current = at
    const number = currentSets.length + 1
    const detail = loadKg !== null ? `${formatNumber(loadKg)} kg × ${draft.reps}` : timed ? `${draft.reps} s` : `${draft.reps} rép.`
    toastCount.current += 1
    const last = number >= current.targetSets
    setToast({
      id: toastCount.current,
      exerciseId: current.exerciseId,
      text: `Série ${number} enregistrée · ${detail}`,
      reselect: last && chosen === current.exerciseId,
    })
    // Dernière série prévue : l'exercice suivant de la liste devient l'exercice en cours.
    if (last) choose(null)
    // Optimiste : on n'attend pas le réseau, l'échec se lit sur la pastille de la série.
    void logSet({ exerciseId: current.exerciseId, loadKg, reps: draft.reps }).catch(() => {})
  }

  const canEnd = current !== null && sets.length > 0 && !progress.complete
  const endFooter = canEnd ? (
    confirmingEnd ? (
      <div className="confirmation">
        <p>Terminer la séance maintenant ? Les séries non faites resteront à faire.</p>
        <div className="confirmation__actions">
          <SecondaryButton onClick={() => setConfirmingEnd(false)}>Continuer la séance</SecondaryButton>
          <SecondaryButton
            onClick={() => {
              endSession()
              onBack()
            }}
          >
            Terminer
          </SecondaryButton>
        </div>
      </div>
    ) : (
      <LinkButton onClick={() => setConfirmingEnd(true)}>Terminer la séance</LinkButton>
    )
  ) : null

  const editedExercise = editing ? exercises.find((exercise) => exercise.exerciseId === editing.exerciseId) : undefined
  // Rang de la série touchée parmi celles de son exercice, comme sur les pastilles : son numéro en
  // base peut sauter une valeur après une suppression.
  const editedPosition = editing
    ? sets
        .filter((set) => set.exerciseId === editing.exerciseId)
        .sort((a, b) => a.setNumber - b.setNumber)
        .findIndex((set) => set.key === editing.key) + 1
    : 0
  const lastNumberOf = (exerciseId: string) =>
    Math.max(0, ...sets.filter((set) => set.exerciseId === exerciseId).map((set) => set.setNumber))

  const dumbbellLoads = day.dumbbellLoads ?? []
  const control = loadControl(current?.equipment ?? '', dumbbellLoads)
  const cue = current?.progressionCue ? CUE_TEXT[current.progressionCue] : null
  const currentGuide = guideFor(current?.slug)

  return screen(
    <>
      <div className="seance__contenu">
        {header(day.name, index === null ? 'Toutes les séries sont faites' : `Exercice ${index} sur ${exercises.length}`)}
        <ol className="seance__avancement" aria-hidden="true">
          {exercises.map((exercise) => {
            const count = sets.filter((set) => set.exerciseId === exercise.exerciseId).length
            const state = count >= exercise.targetSets ? 'fait' : exercise.exerciseId === currentId ? 'en-cours' : 'a-faire'
            return <li key={exercise.exerciseId} className={`seance__segment seance__segment--${state}`} />
          })}
        </ol>

        {current && draft && day.warmup && (
          // Avant la première série et tant qu'il n'est pas terminé, l'échauffement est déplié ; ensuite,
          // une ligne qui le rouvre.
          (sets.length === 0 && !routines.state.warmup.done) || routines.reopened ? (
            <div ref={warmupRef} className="carte routine-carte">
              <RoutineChecklist
                title="Échauffement"
                routine={day.warmup}
                checked={routines.state.warmup.checked}
                onToggle={(index) =>
                  saveRoutines({
                    ...routines.state,
                    warmup: { ...routines.state.warmup, checked: toggle(routines.state.warmup.checked, index) },
                  })
                }
                onShowGuide={setShownGuide}
              />
              <SecondaryButton
                onClick={() => {
                  warmupFocus.current = 'collapsed'
                  saveRoutines({ ...routines.state, warmup: { ...routines.state.warmup, done: true } }, false)
                }}
              >
                Échauffement terminé
              </SecondaryButton>
            </div>
          ) : (
            <div ref={warmupRef} className="carte routine-repliee">
              <p>{routines.state.warmup.done ? 'Échauffement fait' : 'Échauffement'}</p>
              <LinkButton
                aria-label="Revoir l’échauffement"
                onClick={() => {
                  warmupFocus.current = 'expanded'
                  setRoutines({ ...routines, reopened: true })
                }}
              >
                Revoir
              </LinkButton>
            </div>
          )
        )}

        {current && draft ? (
          <section className="carte exercice-en-cours" aria-labelledby="exercice-en-cours">
            <div className="exercice-en-cours__textes">
              <h2 id="exercice-en-cours">{current.name}</h2>
              <p className="texte-secondaire">{targetSentence(current)}</p>
              {currentGuide && (
                <LinkButton className="exercice-en-cours__fiche" onClick={() => setShownGuide(currentGuide)}>
                  Voir le mouvement
                </LinkButton>
              )}
            </div>
            <SetDots sets={currentSets} target={current.targetSets} onSelect={setEditing} />
            {(current.tracksLoad || cue) && (
              <div className="exercice-en-cours__rappel">
                {current.tracksLoad && (
                  <p>
                    {current.lastLoad === null
                      ? 'Première fois : prenez une charge confortable.'
                      : `Dernière fois : ${formatNumber(current.lastLoad)} ${loadUnit(current)}`}
                  </p>
                )}
                {cue && <p className="exercice-en-cours__consigne">{cue}</p>}
              </div>
            )}
            <div className="reglages">
              {current.tracksLoad && (
                <Stepper
                  label="la charge"
                  title="Charge"
                  value={draft.load}
                  unit={loadUnit(current)}
                  step={control.step}
                  next={control.next}
                  inputMode="decimal"
                  format={(value) => formatNumber(value)}
                  hint={control.hint}
                  onChange={(value) => change('load', value)}
                />
              )}
              <Stepper
                label={timed ? 'la durée' : 'les répétitions'}
                title={timed ? 'Durée' : 'Répétitions'}
                value={draft.reps}
                unit={timed ? 's' : 'rép.'}
                step={timed ? SECONDS_STEP : 1}
                inputMode="numeric"
                format={(value) => formatNumber(value)}
                hint={timed ? `par pas de ${SECONDS_STEP} s` : 'par pas de 1'}
                onChange={(value) => change('reps', value)}
              />
            </div>
          </section>
        ) : (
          <FinishedCard exercises={exercises} sets={sets} onBack={onBack}>
            {day.cooldown && (
              <RoutineChecklist
                title="Retour au calme"
                level={3}
                routine={day.cooldown}
                checked={routines.state.cooldown.checked}
                onToggle={(index) =>
                  saveRoutines({ ...routines.state, cooldown: { checked: toggle(routines.state.cooldown.checked, index) } })
                }
                onShowGuide={setShownGuide}
              />
            )}
          </FinishedCard>
        )}

        {failed > 0 && (
          <div className="seance__attente">
            <span>
              <Icon name="attention" size={16} /> {failed} {failed > 1 ? 'séries en attente' : 'série en attente'}
            </span>
            <LinkButton onClick={() => void retryFailed()}>Renvoyer</LinkButton>
          </div>
        )}

        {deleteError && (
          <p role="alert" className="seance__erreur">
            {deleteError}
          </p>
        )}

        <NextExercises
          exercises={exercises}
          sets={sets}
          currentId={currentId}
          onSelect={(exerciseId) => {
            setInvalid(null)
            choose(exerciseId)
          }}
          footer={endFooter}
        />
      </div>

      {current && (
        <div className="seance__pied">
          {toast && (
            <UndoToast
              key={toast.id}
              text={toast.text}
              onDismiss={dismissToast}
              onUndo={() => {
                void deleteLastSet(toast.exerciseId).catch(() => {})
                // Annulée, la dernière série prévue d'un exercice choisi hors de l'ordre est à refaire
                // sur lui, pas sur le premier exercice pas encore fait (sauf si un autre a été choisi depuis).
                if (toast.reselect && chosen === null) choose(toast.exerciseId)
                setToast(null)
              }}
            />
          )}
          {invalid && (
            <p role="alert" className="seance__erreur">
              {invalid}
            </p>
          )}
          <PrimaryButton onClick={(event) => validate(event.timeStamp)}>Valider la série {currentSets.length + 1}</PrimaryButton>
        </div>
      )}

      {shownGuide && <GuideSheet guide={shownGuide} onClose={() => setShownGuide(null)} />}

      {editing && editedExercise && (
        <EditSetSheet
          set={editing}
          position={editedPosition > 0 ? editedPosition : undefined}
          isLast={editing.setNumber === lastNumberOf(editing.exerciseId)}
          unit={loadUnit(editedExercise)}
          load={loadControl(editedExercise.equipment, dumbbellLoads)}
          timed={editedExercise.unit === 'seconds'}
          onClose={() => setEditing(null)}
          onSave={(change) => {
            void updateSet(editing.key, change).catch(() => {})
            setEditing(null)
          }}
          onDelete={() => {
            void deleteLastSet(editing.exerciseId).catch(() => {})
            setEditing(null)
            // « Annuler » visait la série tout juste validée : après une autre suppression, il
            // supprimerait la précédente.
            setToast(null)
          }}
        />
      )}
    </>,
  )
}
