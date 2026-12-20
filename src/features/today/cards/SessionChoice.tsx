type Props = {
  choices: { id: string; name: string }[]
  onChoose(programDayId: string): void
}

/** « Changer de séance » : les autres séances du programme, tant que rien n'est commencé aujourd'hui. */
export function SessionChoice({ choices, onChoose }: Props) {
  if (choices.length === 0) return null
  return (
    <div className="assistant__groupe">
      <span className="assistant__libelle">Changer de séance</span>
      <ul className="assistant__choix">
        {choices.map((choice) => (
          <li key={choice.id}>
            <button type="button" className="choix" onClick={() => onChoose(choice.id)}>
              {choice.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
