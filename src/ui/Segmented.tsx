type Props<T extends string> = {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange(value: T): void
}

/** Contrôle segmenté (choix d'une période) : un groupe de boutons radio. */
export function Segmented<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <div className="segmente" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className="segmente__option"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
