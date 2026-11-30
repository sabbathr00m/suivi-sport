/** Un morceau de réponse de l'assistant : un paragraphe, ou une liste (menu, courses, étapes). */
export type ReplyBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }

/** « - Skyr », « • Skyr » ou « * Skyr » en début de ligne. */
const BULLET = /^[-•*]\s+(.+)$/
/** « 1. Échauffez-vous » ou « 2) Montez ». */
const NUMBERED = /^\d+[.)]\s+(.+)$/

/**
 * Découpe une réponse en paragraphes et en listes, d'après des lignes simples : les consignes
 * demandent une ligne par élément, commençant par « - » (ou un numéro pour des étapes). Le
 * texte reste du texte : rien n'est interprété comme du HTML. Le gras en « ** » disparaît.
 */
export function replyBlocks(text: string): ReplyBlock[] {
  const blocks: ReplyBlock[] = []
  let paragraph: string[] = []
  const closeParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
    paragraph = []
  }

  for (const raw of text.replaceAll('**', '').split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '') {
      closeParagraph()
      continue
    }
    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    const item = bullet?.[1] ?? numbered?.[1]
    if (item === undefined) {
      paragraph.push(line)
      continue
    }
    closeParagraph()
    const ordered = numbered !== null
    const last = blocks.at(-1)
    if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item)
    else blocks.push({ kind: 'list', ordered, items: [item] })
  }
  closeParagraph()
  return blocks
}
