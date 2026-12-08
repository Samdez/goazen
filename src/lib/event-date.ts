/**
 * Le champ `date` d'un event ne porte qu'une journée (l'heure est dans `time`,
 * en texte libre). Mais selon le chemin d'écriture, le timestamp stocké variait :
 * 12:00 UTC depuis l'admin (le date picker de Payload cale sur midi UTC),
 * 14:00 UTC depuis le formulaire public, n'importe quelle heure via l'API / MCP.
 *
 * Or les filtres de la liste admin comparent le timestamp exact que renvoie le
 * date picker, soit midi UTC du jour choisi : « date égale au 31/12 » ne
 * trouvait que les events stockés pile à 12:00 UTC, et « après le 30/12 »
 * ratait ou rattrapait des events selon leur heure de stockage.
 *
 * On ramène donc toute date à midi UTC de sa journée parisienne, le format
 * même de l'admin : les filtres (égal, avant, après…) redeviennent exacts.
 */
const PARIS_TZ = 'Europe/Paris'

/** Journée parisienne `YYYY-MM-DD` d'un instant. */
export function parisDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PARIS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

/**
 * `2026-12-30T23:00:00Z` (minuit à Paris le 31) → `2026-12-31T12:00:00.000Z`.
 * Une valeur vide ou illisible est renvoyée telle quelle (la validation du
 * champ s'en charge).
 */
export function normalizeEventDate<T>(value: T): T | string {
  if (!value || !(typeof value === 'string' || value instanceof Date)) return value
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return `${parisDay(d)}T12:00:00.000Z`
}
