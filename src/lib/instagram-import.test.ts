import { describe, expect, it } from 'vitest'
import {
  InstagramPostSchema,
  isInstagramImageUrl,
  isSameTitle,
  toEventData,
  type ExtractedEvent,
} from './instagram-import'

const base: ExtractedEvent = {
  title: 'Kazadur',
  description: null,
  date: '2027-01-15',
  time: '20h30',
  location_id: 'loc1',
  location_name: 'Atabal',
  region: 'pays-basque',
  event_kind: 'live_show',
  category_ids: ['rock', 'inconnue'],
  genres: null,
  price: '12 €',
  ticketing_url: null,
  image_index: 0,
}
const refs = {
  locationIds: new Set(['loc1']),
  categoryIds: new Set(['rock']),
  today: '2026-12-29',
  sourceUrl: 'https://www.instagram.com/p/abc/',
}

describe('isInstagramImageUrl', () => {
  it('accepte les CDN Instagram et rien d’autre', () => {
    expect(isInstagramImageUrl('https://scontent-cdg4-1.cdninstagram.com/v/a.jpg?x=1')).toBe(true)
    expect(isInstagramImageUrl('https://instagram.fbiq1-1.fna.fbcdn.net/a.jpg')).toBe(true)
    expect(isInstagramImageUrl('http://scontent.cdninstagram.com/a.jpg')).toBe(false)
    expect(isInstagramImageUrl('https://cdninstagram.com.evil.fr/a.jpg')).toBe(false)
    expect(isInstagramImageUrl('https://evilcdninstagram.com/a.jpg')).toBe(false)
    expect(isInstagramImageUrl('https://169.254.169.254/')).toBe(false)
  })
})

describe('InstagramPostSchema', () => {
  it('accepte la date avec décalage envoyée par Python', () => {
    const post = {
      id: '123',
      url: 'https://www.instagram.com/p/A-b_1/',
      author: 'salle',
      caption: '',
      takenAt: '2026-12-20T18:00:00+00:00',
      images: [],
    }
    expect(InstagramPostSchema.safeParse(post).success).toBe(true)
    expect(InstagramPostSchema.safeParse({ ...post, images: ['https://x.fr/a'] }).success).toBe(
      false,
    )
  })
})

describe('toEventData', () => {
  it('garde la salle et les catégories connues, à midi UTC', () => {
    const { data } = toEventData(base, refs)
    expect(data).toMatchObject({
      location: 'loc1',
      category: ['rock'],
      date: '2027-01-15T12:00:00.000Z',
    })
    expect(data).not.toHaveProperty('region')
  })
  it('passe en lieu libre quand l’id de salle est inventé', () => {
    const { data } = toEventData({ ...base, location_id: 'faux' }, refs)
    expect(data).toMatchObject({ location_alt: 'Atabal', region: 'pays-basque' })
    expect(data).not.toHaveProperty('location')
  })
  it('écarte dates passées, impossibles et lieux hors zone', () => {
    expect(toEventData({ ...base, date: '2026-12-28' }, refs).skipped).toContain('passée')
    expect(toEventData({ ...base, date: '2027-02-30' }, refs).skipped).toContain('illisible')
    expect(toEventData({ ...base, location_id: null, region: 'autre' }, refs).skipped).toContain(
      'hors',
    )
  })
})

describe('isSameTitle', () => {
  it('ignore accents et casse, et reconnaît un titre inclus', () => {
    expect(isSameTitle('Fête Électro', 'fete electro')).toBe(true)
    expect(isSameTitle('Kazadur', 'Kazadur + guest')).toBe(true)
    expect(isSameTitle('DJ', 'DJ Bob')).toBe(false)
    expect(isSameTitle('Kazadur', 'Autre groupe')).toBe(false)
  })
})
