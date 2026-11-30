/**
 * Code d'une erreur (Postgres, PostgREST), seul détail qui part au journal : le message
 * complet peut citer la ligne refusée, donc des valeurs mesurées.
 */
export function codeOf(error: unknown): string | null {
  if (error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return null
}
