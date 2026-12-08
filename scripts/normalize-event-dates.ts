/**
 * Ramène le champ `date` de tous les events (et de leurs versions / brouillons)
 * à midi UTC de leur journée parisienne — le format de l'admin.
 *
 *   pnpm payload run scripts/normalize-event-dates.ts           # lecture seule
 *   pnpm payload run scripts/normalize-event-dates.ts --apply   # écrit en base
 *
 * Pourquoi : les filtres par date de la liste admin comparent le timestamp
 * exact du date picker (midi UTC du jour choisi). Les events créés par le
 * formulaire public (14:00 UTC) ou par l'API / MCP (heure quelconque)
 * échappaient donc aux filtres « égal à » et faussaient « avant / après ».
 * Le hook du champ `date` (src/lib/event-date.ts) normalise les nouvelles
 * écritures ; ce script rattrape l'existant.
 *
 * Écrit directement dans Mongo (pas de hooks Payload : ni nouvelle version, ni
 * révalidation). Le site public n'affiche que la journée, qui ne change pas.
 */
import { getPayload } from 'payload'
import config from '../src/payload.config'
import { normalizeEventDate } from '../src/lib/event-date'

type Target = {
  label: string
  model: any
  path: string
}

async function normalize({ label, model, path }: Target, apply: boolean) {
  const docs: Array<{ _id: unknown } & Record<string, unknown>> = await model
    .find({ [path]: { $type: 'date' } }, { [path]: 1 })
    .lean()

  const ops = []
  const samples: string[] = []
  for (const doc of docs) {
    const current = path.split('.').reduce<unknown>((o, k) => (o as never)?.[k], doc) as Date
    const target = new Date(normalizeEventDate(current) as string)
    if (target.getTime() === current.getTime()) continue
    if (samples.length < 10) samples.push(`  ${doc._id}  ${current.toISOString()} → ${target.toISOString()}`)
    ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { [path]: target } } } })
  }

  console.log(`${label} : ${ops.length} / ${docs.length} dates à corriger`)
  if (samples.length) console.log(samples.join('\n'))
  if (apply && ops.length) {
    const res = await model.bulkWrite(ops, { ordered: false })
    console.log(`${label} : ${res.modifiedCount} documents modifiés`)
  }
}

async function main() {
  const apply = process.argv.includes('--apply')
  const payload = await getPayload({ config })
  const db = payload.db as any

  await normalize({ label: 'events', model: db.collections.events, path: 'date' }, apply)
  if (db.versions?.events) {
    await normalize({ label: 'events (versions)', model: db.versions.events, path: 'version.date' }, apply)
  }

  if (!apply) console.log('\nLecture seule. Relancer avec --apply pour écrire.')
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
