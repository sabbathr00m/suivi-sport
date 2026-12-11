type Props = {
  /** Libellé affiché dans le champ, au-dessus de la valeur : « Poids ». */
  label: string
  /** Nom lu par VoiceOver quand il dit plus que le libellé : « Poids (kg) ». */
  accessibleLabel?: string
  /** Unité écrite dans le champ, après la valeur : « kg ». */
  unit?: string
  value: string
  onChange(value: string): void
  /**
   * Nombre décimal (pavé numérique), texte libre, adresse e-mail, mot de passe, ou heure « HH:MM »
   * (la roue d'iOS, heure des repas, 11/12/2026).
   */
  kind?: 'decimal' | 'text' | 'email' | 'password' | 'time'
  /** Ce que le gestionnaire de mots de passe reconnaît : « username », « current-password ». */
  autoComplete?: string
  placeholder?: string
  /** Grand chiffre (poids, tour de taille de la feuille « Nouvelle mesure »). */
  large?: boolean
  /** Libellé seulement lu par VoiceOver (champ seul sur sa ligne, comme « Protéines du repas »). */
  hideLabel?: boolean
  /** Champ montré pour le gestionnaire de mots de passe (le compte), pas à modifier. */
  readOnly?: boolean
}

/** Champ de saisie : libellé et unité dans la même boîte que la valeur (conception, §7.3). */
export function TextField({
  label,
  accessibleLabel,
  unit,
  value,
  onChange,
  kind = 'decimal',
  autoComplete = 'off',
  placeholder,
  large = false,
  hideLabel = false,
  readOnly = false,
}: Props) {
  const type = kind === 'email' || kind === 'password' || kind === 'time' ? kind : 'text'
  const inputMode = kind === 'decimal' ? 'decimal' : kind === 'email' ? 'email' : undefined
  return (
    <label className={large ? 'champ champ--grand' : 'champ'}>
      <span className={hideLabel ? 'visually-hidden' : 'champ__libelle'}>{label}</span>
      <span className="champ__ligne">
        <input
          className="champ__saisie"
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          // Le nom du champ, sans l'unité écrite à côté de la valeur.
          aria-label={accessibleLabel ?? label}
          placeholder={placeholder}
          readOnly={readOnly}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {unit && (
          <span className="champ__unite" aria-hidden="true">
            {unit}
          </span>
        )}
      </span>
    </label>
  )
}
