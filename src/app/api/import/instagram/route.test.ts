import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

type Doc = Record<string, unknown> & { id: string }
const { db, payload, parse } = vi.hoisted(() => {
  const db: Record<string, Doc[]> = {}
  let nextId = 1
  const payload = {
    find: async ({
      collection,
      where,
    }: {
      collection: string
      where?: Record<string, { equals: unknown }>
    }) => ({
      docs: (db[collection] ?? []).filter((doc) =>
        Object.entries(where ?? {}).every(([key, { equals }]) => doc[key] === equals),
      ),
    }),
    create: async ({ collection, data }: { collection: string; data: object }) => {
      const doc = { ...data, id: String(nextId++), updatedAt: new Date().toISOString() }
      ;(db[collection] ??= []).push(doc)
      return doc
    },
    update: async ({ collection, id, data }: { collection: string; id: string; data: object }) =>
      Object.assign(db[collection].find((d) => d.id === id)!, data),
  }
  return { db, payload, parse: vi.fn() }
})

vi.mock('@/app/(app)/(client)/payload-client', () => ({ payload }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { messages: { parse } }
  },
}))

import { POST } from './route'

const post = {
  id: '123',
  url: 'https://www.instagram.com/p/abc/',
  author: 'atabal',
  caption: 'Kazadur le 15 janvier',
  takenAt: '2026-12-20T18:00:00+00:00',
  images: ['https://scontent.cdninstagram.com/a.jpg'],
}
const nextYear = new Date().getUTCFullYear() + 1
const event = {
  title: 'Kazadur',
  description: null,
  date: `${nextYear}-01-15`,
  time: '20h30',
  location_id: 'loc1',
  location_name: null,
  region: 'pays-basque',
  event_kind: 'live_show',
  category_ids: [],
  genres: null,
  price: null,
  ticketing_url: null,
  image_index: 0,
}
const send = (body: unknown, secret = 's3cret') =>
  POST(
    new Request('https://goazen.test/api/import/instagram', {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      body: JSON.stringify(body),
    }) as NextRequest,
  )
const answer = (events: object[]) =>
  parse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: { events } })

beforeEach(() => {
  for (const key of Object.keys(db)) delete db[key]
  db.locations = [{ id: 'loc1', name: 'Atabal', city: 'biarritz' }]
  parse.mockReset()
  vi.stubEnv('INSTAGRAM_IMPORT_SECRET', 's3cret')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    async () => new Response('img', { headers: { 'content-type': 'image/jpeg' } }),
  )
})

describe('POST /api/import/instagram', () => {
  it('refuse un mauvais secret, ou un secret non configuré', async () => {
    expect((await send(post, 'non')).status).toBe(401)
    vi.stubEnv('INSTAGRAM_IMPORT_SECRET', '')
    expect((await send(post, '')).status).toBe(401)
  })

  it('crée des brouillons, une seule image, et ne réimporte pas le post', async () => {
    answer([event, { ...event, title: 'Autre soirée', date: `${nextYear}-01-22` }])
    expect(await (await send(post)).json()).toMatchObject({
      status: 'importe',
      final: true,
      drafts: 2,
    })
    expect(db.events.map((e) => e._status)).toEqual(['draft', 'draft'])
    expect(db.medias).toHaveLength(1)
    expect(db.events[0].source_url).toBe(post.url)

    expect(await (await send(post)).json()).toMatchObject({ status: 'importe', final: true })
    expect(db.events).toHaveLength(2)
    expect(parse).toHaveBeenCalledTimes(1)
  })

  it('n’ajoute pas un event déjà présent', async () => {
    db.events = [{ id: 'e1', title: 'KAZADUR + guest', date: `${nextYear}-01-15T12:00:00.000Z` }]
    answer([event])
    const body = await (await send(post)).json()
    expect(body).toMatchObject({ status: 'sans_event', final: true, drafts: 0 })
    expect(body.note).toContain('déjà dans Goazen')
  })

  it('réessaie après un échec, trois fois au plus', async () => {
    parse.mockRejectedValue(new Error('panne'))
    const finals = []
    for (let i = 0; i < 4; i++) finals.push((await (await send(post)).json()).final)
    expect(finals).toEqual([false, false, true, true])
    expect(parse).toHaveBeenCalledTimes(3)
  })
})
