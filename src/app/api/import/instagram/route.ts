import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { NextRequest, NextResponse } from 'next/server'
import { payload } from '@/app/(app)/(client)/payload-client'
import { hasBearerSecret } from '@/lib/bearer-auth'
import { parisDay } from '@/lib/event-date'
import {
  buildPostText,
  buildSystemPrompt,
  ExtractionSchema,
  InstagramPostSchema,
  isSameTitle,
  MAX_ATTEMPTS,
  MAX_IMAGES,
  toEventData,
  type InstagramPost,
  type NamedRef,
} from '@/lib/instagram-import'
import type { InstagramImport } from '@/payload-types'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
/** Un import « en cours » depuis plus longtemps a été interrompu : on peut le reprendre. */
const STALE_AFTER_MS = 10 * 60 * 1000
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
type ImageType = (typeof IMAGE_TYPES)[number]
type DownloadedImage = { data: Buffer; type: ImageType }

async function downloadImage(url: string): Promise<DownloadedImage> {
  // `redirect: 'error'` : une redirection sortirait de la liste de domaines autorisés.
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`Image Instagram inaccessible (${res.status})`)
  const type = res.headers.get('content-type')?.split(';')[0] as ImageType
  if (!IMAGE_TYPES.includes(type)) throw new Error(`Format d'image inattendu : ${type}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (data.length > MAX_IMAGE_BYTES) throw new Error('Image trop lourde')
  return { data, type }
}

async function extractEvents(
  post: InstagramPost,
  images: DownloadedImage[],
  locations: NamedRef[],
  categories: NamedRef[],
) {
  const client = new Anthropic({ timeout: 120_000, maxRetries: 1 })
  const response = await client.beta.messages.parse({
    model: 'claude-opus-5-6',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: buildSystemPrompt(locations, categories),
    messages: [
      {
        role: 'user',
        content: [
          ...images.map((image) => ({
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: image.type,
              data: image.data.toString('base64'),
            },
          })),
          { type: 'text' as const, text: buildPostText(post, images.length) },
        ],
      },
    ],
    output_config: { effort: 'medium', format: betaZodOutputFormat(ExtractionSchema) },
  })
  if (response.stop_reason !== 'end_turn' || !response.parsed_output) {
    throw new Error(`Extraction inutilisable (${response.stop_reason})`)
  }
  return response.parsed_output.events
}

/** Réserve le post. Renvoie `null` s'il n'y a rien à faire, avec la réponse à donner. */
async function claim(
  post: InstagramPost,
): Promise<{ record: InstagramImport } | { response: NextResponse }> {
  const { docs } = await payload.find({
    collection: 'instagram-imports',
    where: { post_id: { equals: post.id } },
    limit: 1,
    depth: 0,
  })
  const existing = docs[0]

  if (!existing) {
    // `post_id` est unique : si deux appels arrivent ensemble, le second échoue ici.
    const record = await payload.create({
      collection: 'instagram-imports',
      data: {
        post_id: post.id,
        post_url: post.url,
        author: post.author,
        status: 'en_cours',
        attempts: 1,
      },
      depth: 0,
    })
    return { record }
  }

  const attempts = existing.attempts ?? 1
  const running =
    existing.status === 'en_cours' &&
    Date.now() - new Date(existing.updatedAt).getTime() < STALE_AFTER_MS
  if (running) {
    return { response: NextResponse.json({ status: 'en_cours', final: false }, { status: 409 }) }
  }
  if (
    existing.status === 'importe' ||
    existing.status === 'sans_event' ||
    attempts >= MAX_ATTEMPTS
  ) {
    return { response: NextResponse.json({ status: existing.status, final: true }) }
  }
  const record = await payload.update({
    collection: 'instagram-imports',
    id: existing.id,
    data: { status: 'en_cours', attempts: attempts + 1 },
    depth: 0,
  })
  return { record }
}

async function importPost(post: InstagramPost, record: InstagramImport) {
  const [locations, categories] = await Promise.all([
    payload.find({ collection: 'locations', pagination: false, depth: 1 }),
    payload.find({ collection: 'categories', pagination: false, depth: 0 }),
  ])
  const images = await Promise.all(post.images.slice(0, MAX_IMAGES).map(downloadImage))
  const extracted = await extractEvents(
    post,
    images,
    locations.docs.map((l) => {
      const city = l['city V2']
      return {
        id: l.id,
        name: l.name,
        city: (city && typeof city === 'object' ? city.name : l.city) ?? undefined,
      }
    }),
    categories.docs.map((c) => ({ id: c.id, name: c.name })),
  )

  const refs = {
    locationIds: new Set(locations.docs.map((l) => l.id)),
    categoryIds: new Set(categories.docs.map((c) => c.id)),
    today: parisDay(new Date()),
    sourceUrl: post.url,
  }
  const notes: string[] = []
  if (post.images.length > MAX_IMAGES) {
    notes.push(`Seules les ${MAX_IMAGES} premières images ont été lues.`)
  }
  // Events déjà créés par une tentative précédente interrompue.
  const eventIds = (record.events ?? []).map((e) => (typeof e === 'string' ? e : e.id))
  const mediaIds = new Map<number, string>()

  for (const event of extracted) {
    const result = toEventData(event, refs)
    if (result.skipped !== undefined) {
      notes.push(result.skipped)
      continue
    }
    const { data } = result

    const sameDay = await payload.find({
      collection: 'events',
      where: { date: { equals: data.date } },
      pagination: false,
      depth: 0,
      select: { title: true },
    })
    const duplicate = sameDay.docs.find((e) => isSameTitle(e.title, data.title))
    if (duplicate) {
      notes.push(`${data.title} : déjà dans Goazen (« ${duplicate.title} »)`)
      continue
    }

    const index = event.image_index ?? 0
    const image = images[index]
    if (image && !mediaIds.has(index)) {
      const media = await payload.create({
        collection: 'medias',
        data: {},
        file: {
          name: `instagram-${post.id}-${index}.${image.type.split('/')[1]}`,
          mimetype: image.type,
          size: image.data.length,
          data: image.data,
        },
      })
      mediaIds.set(index, media.id)
    }

    const created = await payload.create({
      collection: 'events',
      data: { ...data, category: [...data.category], image: mediaIds.get(index), _status: 'draft' },
      draft: true,
      depth: 0,
    })
    eventIds.push(created.id)
    // Noté au fur et à mesure : si la suite échoue, on garde la trace de ce qui existe.
    await payload.update({
      collection: 'instagram-imports',
      id: record.id,
      data: { events: eventIds },
      depth: 0,
    })
  }

  if (extracted.length === 0) notes.push('Aucun event trouvé dans ce post.')
  return { eventIds, note: notes.join('\n') }
}

/**
 * Reçoit un post Instagram du robot (robot-instagram/) et crée un brouillon par
 * event annoncé. Ne publie jamais. `final: true` indique au robot qu'il n'a plus
 * à renvoyer ce post.
 */
export async function POST(req: NextRequest) {
  if (!hasBearerSecret(req.headers.get('authorization'), process.env.INSTAGRAM_IMPORT_SECRET)) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  const parsed = InstagramPostSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { message: 'Post invalide', issues: parsed.error.issues },
      { status: 400 },
    )
  }
  const post = parsed.data

  const claimed = await claim(post)
  if ('response' in claimed) return claimed.response
  const { record } = claimed

  try {
    const { eventIds, note } = await importPost(post, record)
    const status = eventIds.length > 0 ? 'importe' : 'sans_event'
    await payload.update({
      collection: 'instagram-imports',
      id: record.id,
      data: { status, note },
      depth: 0,
    })
    return NextResponse.json({ status, final: true, drafts: eventIds.length, note })
  } catch (error) {
    console.error('Import Instagram :', error)
    const message = error instanceof Error ? error.message : String(error)
    await payload.update({
      collection: 'instagram-imports',
      id: record.id,
      data: { status: 'echec', note: message.slice(0, 500) },
      depth: 0,
    })
    const final = (record.attempts ?? 1) >= MAX_ATTEMPTS
    return NextResponse.json({ status: 'echec', final }, { status: 502 })
  }
}
