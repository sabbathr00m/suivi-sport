import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement>

const join = (base: string, extra?: string) => (extra ? `${base} ${extra}` : base)

/** L'action principale de la vue : une seule par vue, en bas, encre sur fond. */
export function PrimaryButton({ className, type = 'button', ...rest }: Props) {
  return <button type={type} className={join('btn-principal', className)} {...rest} />
}

export function SecondaryButton({ className, type = 'button', ...rest }: Props) {
  return <button type={type} className={join('btn-secondaire', className)} {...rest} />
}

/** Lien d'action, dans la teinte. */
export function LinkButton({ className, type = 'button', ...rest }: Props) {
  return <button type={type} className={join('btn-lien', className)} {...rest} />
}
