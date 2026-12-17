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
 * consignes. Avec « Réduire les animations », les deux photos côte à côte, immobiles. Une position
 * tenue n'a qu'une photo, sans légende.
 */
export function GuideSheet({ guide, onClose }: Props) {
  // Lu à l'ouverture : la feuille est brève, un changement de réglage pendant qu'elle est ouverte attend la suivante.
  const [motionReduced] = useState(prefersReducedMotion)
  const { start, end } = guide.photos
  const still = motionReduced || end === null
  const [showingEnd, setShowingEnd] = useState(false)

  useEffect(() => {
    if (still) return
    const timer = window.setInterval(() => setShowingEnd((showing) => !showing), PHOTO_MS)
    return () => window.clearInterval(timer)
  }, [still])

  const photos =
    end === null
      ? [{ src: start, alt: guide.name, caption: null, hidden: false }]
      : [
          { src: start, alt: `${guide.name}, début du mouvement`, caption: 'Début', hidden: !still && showingEnd },
          { src: end, alt: `${guide.name}, fin du mouvement`, caption: 'Fin', hidden: !still && !showingEnd },
        ]

  return (
    <Sheet title={guide.name} onClose={onClose} initialFocus="panel">
      <div className={`fiche__photos${still ? ' fiche__photos--cote' : ''}`}>
        {photos.map((photo) => (
          <figure
            key={photo.src}
            className={`fiche__photo${photo.hidden ? ' fiche__photo--cachee' : ''}`}
            aria-hidden={photo.hidden ? true : undefined}
          >
            <img src={photo.src} alt={photo.alt} loading="lazy" decoding="async" />
            {photo.caption && <figcaption>{photo.caption}</figcaption>}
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
