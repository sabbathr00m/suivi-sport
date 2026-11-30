import { useCallback, useEffect, useRef, useState } from 'react'
import { shrinkPhoto } from '../../lib/photo/shrinkPhoto'
import { estimateMeal } from './mealPhotoApi'
import type { MealEstimate, MealPhotoRequest } from './mealPhotoTypes'

export const NETWORK_ERROR = 'L’estimation n’a pas abouti. Vérifiez le réseau, puis réessayez.'
const UNREADABLE = 'Cette photo ne peut pas être lue.'

export type MealPhotoState = {
  hasPhoto: boolean
  /** Aperçu de la photo choisie ; `null` sans photo, ou si le navigateur ne sait pas l'afficher. */
  previewUrl: string | null
  note: string
  setNote(note: string): void
  pick(file: File): void
  estimating: boolean
  estimate: MealEstimate | null
  /** Photo sans repas : le message du serveur, à la place d'une estimation. */
  message: string | null
  error: string | null
  label: string
  setLabel(label: string): void
  /** Protéines à ajouter, telles que saisies : préremplies avec la borne basse. */
  grams: string
  setGrams(grams: string): void
  /** Estime, ou relance avec les précisions du moment ; la photo n'est réduite qu'une fois. */
  run(): Promise<void>
}

/** Photo d'un repas (conception du 30/11/2026) : choix, réduction, estimation, correction. */
export function useMealPhoto(): MealPhotoState {
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [estimating, setEstimating] = useState(false)
  const [estimate, setEstimate] = useState<MealEstimate | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [grams, setGrams] = useState('')
  // La photo réduite, gardée pour les relances : une seule réduction par photo choisie.
  const shrunk = useRef<{ file: File; body: Pick<MealPhotoRequest, 'image' | 'mediaType'> } | null>(null)
  const preview = useRef<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      // L'aperçu se libère quand la feuille se ferme.
      if (preview.current) URL.revokeObjectURL(preview.current)
    }
  }, [])

  const pick = useCallback((next: File) => {
    if (preview.current) URL.revokeObjectURL(preview.current)
    preview.current = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(next) : null
    setPreviewUrl(preview.current)
    setFile(next)
    setEstimate(null)
    setMessage(null)
    setError(null)
  }, [])

  const run = useCallback(async () => {
    if (!file || estimating) return
    setEstimating(true)
    setError(null)
    setMessage(null)
    try {
      let body = shrunk.current?.file === file ? shrunk.current.body : null
      if (!body) {
        try {
          body = await shrinkPhoto(file)
        } catch {
          if (mounted.current) setError(UNREADABLE)
          return
        }
        shrunk.current = { file, body }
      }
      const answer = await estimateMeal({ ...body, note: note.trim() })
      if (!mounted.current) return
      if (answer.estimate) {
        setEstimate(answer.estimate)
        setLabel(answer.estimate.dish)
        setGrams(String(answer.estimate.suggestedG))
      } else {
        setEstimate(null)
        setMessage(answer.message)
      }
    } catch {
      if (mounted.current) setError(NETWORK_ERROR)
    } finally {
      if (mounted.current) setEstimating(false)
    }
  }, [file, estimating, note])

  return {
    hasPhoto: file !== null,
    previewUrl,
    note,
    setNote,
    pick,
    estimating,
    estimate,
    message,
    error,
    label,
    setLabel,
    grams,
    setGrams,
    run,
  }
}
