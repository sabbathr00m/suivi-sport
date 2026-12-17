import { replacementCandidates, type CatalogueExercise } from '../../lib/domain/replacements'
import { supabase } from '../../lib/supabase'
import type { ChatAnswer, ChatExercise, ChatRequest, ChatTurn, ExerciseOption } from './types'

/** Pose la question au relais serveur, avec le jeton de la session en cours. */
export async function ask(body: ChatRequest): Promise<ChatAnswer> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Session expirée.')

  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Assistant indisponible (${response.status}).`)
  return (await response.json()) as ChatAnswer
}

const toOption = ({ slug, name, muscleGroup, equipment }: ExerciseOption): ExerciseOption => ({
  slug,
  name,
  muscleGroup,
  equipment,
})

/**
 * L'exercice et les remplaçants que le catalogue autorise pour lui, avec le matériel de Brayan
 * (programme maison, 17/12/2026) : sans profil ou sans matériel renseigné, tout est permis.
 */
export async function fetchExerciseContext(exerciseId: string): Promise<ChatExercise | null> {
  const [exercises, profile] = await Promise.all([
    supabase.from('exercises').select('id, slug, name, muscle_group, equipment, alternative_slugs'),
    supabase.from('profile').select('available_equipment').maybeSingle(),
  ])
  if (exercises.error) throw exercises.error
  if (profile.error) throw profile.error

  const catalogue: (CatalogueExercise & { id: string })[] = exercises.data.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    muscleGroup: row.muscle_group,
    equipment: row.equipment,
    alternativeSlugs: row.alternative_slugs,
  }))
  const target = catalogue.find((exercise) => exercise.id === exerciseId)
  if (!target) return null

  const available = profile.data?.available_equipment ?? null
  return {
    ...toOption(target),
    alternatives: replacementCandidates(target.slug, catalogue, available).map(toOption),
  }
}

/** Garde la trace d'un échange ; `proposalId` le rattache à une proposition discutée. */
export async function saveMessages(turns: ChatTurn[], proposalId: string | null): Promise<void> {
  // Une milliseconde d'écart par message : l'ordre de la conversation survit au tri par date.
  const start = Date.now()
  const { error } = await supabase.from('chat_messages').insert(
    turns.map((turn, index) => ({
      role: turn.role,
      content: turn.content,
      proposal_id: proposalId,
      created_at: new Date(start + index).toISOString(),
    })),
  )
  if (error) throw error
}
