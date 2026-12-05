import { useRef, useState } from 'react'
import { formatNumber, parseDecimal } from '../../lib/format'
import { PrimaryButton, SecondaryButton } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { TextField } from '../../ui/TextField'
import type { Meal } from './nutritionApi'
import { useMealPhoto } from './useMealPhoto'

type Props = {
  /** Faux si le repas est refusé (la journée n'est pas encore lue) : la feuille reste ouverte. */
  onAdd(meal: Meal): boolean
  onClose(): void
}

/**
 * Feuille « Photo d'un repas » (conception du 30/11/2026, §8) : une photo, quelques mots si elle
 * ne montre pas tout, une estimation des protéines en fourchette, que Brayan confirme ou corrige.
 * Rien n'est ajouté avant son geste ; seulement des protéines, jamais de calories.
 */
export function MealPhotoSheet({ onAdd, onClose }: Props) {
  const photo = useMealPhoto()
  const input = useRef<HTMLInputElement>(null)
  // Un seul ajout, même sur deux gestes rapides.
  const added = useRef(false)
  const [refused, setRefused] = useState(false)
  const { estimate } = photo
  const grams = parseDecimal(photo.grams)
  const canAdd = estimate !== null && grams > 0 && !photo.estimating

  function add() {
    if (!canAdd || added.current) return
    added.current = true
    if (onAdd({ label: photo.label.trim() || 'Repas', grams })) {
      onClose()
      return
    }
    // Refusé : rien n'est ajouté ; la photo et l'estimation restent pour réessayer.
    added.current = false
    setRefused(true)
  }

  const footer = estimate ? (
    <>
      <PrimaryButton disabled={!canAdd} onClick={add}>
        {`Ajouter ${grams > 0 ? formatNumber(grams) : '…'} g`}
      </PrimaryButton>
      <SecondaryButton disabled={photo.estimating} onClick={() => void photo.run()}>
        Relancer
      </SecondaryButton>
    </>
  ) : (
    <PrimaryButton disabled={!photo.hasPhoto || photo.estimating} onClick={() => void photo.run()}>
      Estimer
    </PrimaryButton>
  )

  return (
    <Sheet title="Photo d’un repas" onClose={onClose} footer={footer}>
      <input
        ref={input}
        className="visually-hidden"
        type="file"
        accept="image/*"
        aria-label="Photo du repas"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) photo.pick(file)
          // Choisir la même photo une seconde fois doit encore se remarquer.
          event.target.value = ''
        }}
      />
      {photo.previewUrl && (
        // Une fois l'estimation affichée, la photo déjà vue se réduit : le chiffre à ajouter reste en vue.
        <img
          className={estimate ? 'photo-repas__apercu photo-repas__apercu--vignette' : 'photo-repas__apercu'}
          src={photo.previewUrl}
          alt="Photo du repas choisie"
        />
      )}
      <SecondaryButton onClick={() => input.current?.click()}>
        {photo.hasPhoto ? 'Changer de photo' : 'Prendre ou choisir une photo'}
      </SecondaryButton>

      {photo.hasPhoto && (
        <TextField
          kind="text"
          label="Précisions (facultatif)"
          placeholder="150 g de poulet sous la sauce"
          value={photo.note}
          onChange={photo.setNote}
        />
      )}

      {photo.estimating && (
        <p role="status" className="texte-secondaire">
          Estimation…
        </p>
      )}
      {photo.error && (
        <p role="alert" className="message-erreur">
          {photo.error}
        </p>
      )}
      {photo.message && <p role="alert">{photo.message}</p>}

      {estimate && (
        <section className="carte photo-repas__estimation" aria-label="Estimation">
          <p className="photo-repas__fourchette">{`${formatNumber(estimate.lowG)} à ${formatNumber(estimate.highG)} g de protéines`}</p>
          {/* Ce qui sera ajouté d'abord, modifiable ; le détail qui l'explique ensuite. */}
          <TextField
            label="Protéines à ajouter"
            accessibleLabel="Protéines à ajouter (g)"
            unit="g"
            value={photo.grams}
            onChange={photo.setGrams}
          />
          <TextField kind="text" label="Nom du repas" value={photo.label} onChange={photo.setLabel} />
          <ul className="saisies">
            {estimate.items.map((item, index) => (
              <li key={`${item.food}-${index}`} className="saisies__ligne">
                {`${item.food} · environ ${formatNumber(item.grams)} g · ${formatNumber(item.proteinG)} g de protéines`}
              </li>
            ))}
          </ul>
          {estimate.unseen && <p className="texte-secondaire">{estimate.unseen}</p>}
        </section>
      )}
      {refused && (
        <p role="alert" className="message-erreur">
          Repas non ajouté : la journée n’est pas encore chargée. Vérifiez le réseau, puis réessayez.
        </p>
      )}
    </Sheet>
  )
}
