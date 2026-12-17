export type CatalogueExercise = {
  slug: string
  name: string
  muscleGroup: string
  equipment: string
  /** Remplaçants choisis dans le catalogue pour cet exercice, par ordre de préférence. */
  alternativeSlugs: string[]
}

/**
 * Exercices que l'assistant a le droit de proposer à la place de `slug` : d'abord les
 * alternatives du catalogue, dans leur ordre, puis les autres exercices du même groupe
 * musculaire. Rien d'autre : l'assistant ne sort jamais de cette liste.
 *
 * `availableEquipment` est le matériel de Brayan (`profile.available_equipment`, programme maison
 * du 17/12/2026) : un exercice qui demande autre chose n'est pas proposé, même prévu par le
 * catalogue. Absent ou `null` : tout le matériel est permis, comme avant.
 */
export function replacementCandidates(
  slug: string,
  catalogue: CatalogueExercise[],
  availableEquipment?: readonly string[] | null,
): CatalogueExercise[] {
  const target = catalogue.find((exercise) => exercise.slug === slug)
  if (!target) return []

  const bySlug = new Map(catalogue.map((exercise) => [exercise.slug, exercise]))
  const listed = target.alternativeSlugs.flatMap((alternative) => {
    const found = bySlug.get(alternative)
    return found && found.slug !== slug ? [found] : []
  })
  const sameGroup = catalogue
    .filter(
      (exercise) =>
        exercise.muscleGroup === target.muscleGroup &&
        exercise.slug !== slug &&
        !listed.includes(exercise),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))

  const candidates = [...listed, ...sameGroup]
  if (!availableEquipment) return candidates
  return candidates.filter((exercise) => availableEquipment.includes(exercise.equipment))
}
