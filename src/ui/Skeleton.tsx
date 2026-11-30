type Props = { lines?: number }

/** Forme du contenu pendant le premier chargement, à la place d'une page blanche. Décoratif. */
export function Skeleton({ lines = 3 }: Props) {
  return (
    <div className="squelette" aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="squelette__ligne" />
      ))}
    </div>
  )
}
