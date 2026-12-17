import { useEffect, useState } from 'react'
import type { Guide } from '../../lib/domain/guides'
import { Sheet } from '../../ui/Sheet'

type Props = { guide: Guide; onClose(): void }

/** Durée de chaque photo dans l'alternance début, fin (conception du lot 2, §5.4). */
const PHOTO_MS = 1500

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Feuille « Voir le mouvement » : les photos du début et de la fin du mouvement en fondu, puis les
 * consignes. Avec « Réduire les animations », les deux photos côte à côte, immobiles.
 */
export function GuideSheet({ guide, onClose }: Props) {
  // Lu à l'ouverture : la feuille est brève, un changement de réglage pendant qu'elle est ouverte attend la suivante.
  const [still] = useState(prefersReducedMotion)
  const [showingEnd, setShowingEnd] = useState(false)

  useEffect(() => {
    if (still) return
    const timer = window.setInterval(() => setShowingEnd((end) => !end), PHOTO_MS)
    return () => window.clearInterval(timer)
  }, [still])

  const photos = [
    { src: guide.photos.start, moment: 'début', caption: 'Début', hidden: !still && showingEnd },
    { src: guide.photos.end, moment: 'fin', caption: 'Fin', hidden: !still && !showingEnd },
  ]

  return (
    <Sheet title={guide.name} onClose={onClose} initialFocus="panel">
      <div className={`fiche__photos${still ? ' fiche__photos--cote' : ''}`}>
        {photos.map((photo) => (
          <figure
            key={photo.moment}
            className={`fiche__photo${photo.hidden ? ' fiche__photo--cachee' : ''}`}
            aria-hidden={photo.hidden ? true : undefined}
          >
            <img src={photo.src} alt={`${guide.name}, ${photo.moment} du mouvement`} loading="lazy" decoding="async" />
            <figcaption>{photo.caption}</figcaption>
          </figure>
        ))}
      </div>
      {guide.photoNote && <p className="texte-secondaire">{guide.photoNote}</p>}
      <ol className="fiche__consignes">
        {guide.cues.map((cue) => (
          <li key={cue}>{cue}</li>
        ))}
      </ol>
      <p className="fiche__credit texte-secondaire">Photos : Free Exercise DB, domaine public.</p>
    </Sheet>
  )
}
