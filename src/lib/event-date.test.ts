import { describe, expect, it } from 'vitest'
import { normalizeEventDate } from './event-date'

describe('normalizeEventDate', () => {
  it('garde la date admin (midi UTC) telle quelle', () => {
    expect(normalizeEventDate('2026-12-31T12:00:00.000Z')).toBe('2026-12-31T12:00:00.000Z')
  })

  it('ramène le 14h UTC du formulaire public à midi UTC', () => {
    expect(normalizeEventDate('2026-12-31T14:00:00.000')).toBe('2026-12-31T12:00:00.000Z')
  })

  it('prend la journée parisienne, pas la journée UTC', () => {
    // minuit à Paris le 31 (hiver, UTC+1)
    expect(normalizeEventDate('2026-12-30T23:00:00.000Z')).toBe('2026-12-31T12:00:00.000Z')
    // minuit à Paris le 15 juillet (été, UTC+2)
    expect(normalizeEventDate('2026-07-14T22:00:00.000Z')).toBe('2026-07-15T12:00:00.000Z')
    // 23h30 à Paris le 31
    expect(normalizeEventDate('2026-12-31T22:30:00.000Z')).toBe('2026-12-31T12:00:00.000Z')
  })

  it('accepte une Date et une date sans heure', () => {
    expect(normalizeEventDate(new Date('2026-12-31T20:00:00Z'))).toBe('2026-12-31T12:00:00.000Z')
    expect(normalizeEventDate('2026-12-31')).toBe('2026-12-31T12:00:00.000Z')
  })

  it('laisse passer les valeurs vides ou illisibles', () => {
    expect(normalizeEventDate(null)).toBe(null)
    expect(normalizeEventDate(undefined)).toBe(undefined)
    expect(normalizeEventDate('')).toBe('')
    expect(normalizeEventDate('pas une date')).toBe('pas une date')
  })
})
