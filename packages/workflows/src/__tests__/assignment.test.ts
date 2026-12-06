import { describe, expect, test } from 'bun:test'
import type { BusinessHoursConfig } from '@subiza/shared'
import { isWithinBusinessHours, selectNextAssignee } from '../index'

describe('M8 assignment policy v2 & business hours', () => {
  test('selectNextAssignee respects presence, maxConcurrentChats, and fairAssignCap', () => {
    const candidates = [
      {
        userId: 'user-1',
        presenceStatus: 'offline' as const,
        maxConcurrentChats: 10,
        activeOpenCount: 0,
        recentAssignmentsCount: 0
      },
      {
        userId: 'user-2',
        presenceStatus: 'online' as const,
        maxConcurrentChats: 2,
        activeOpenCount: 2, // at capacity
        recentAssignmentsCount: 0
      },
      {
        userId: 'user-3',
        presenceStatus: 'online' as const,
        maxConcurrentChats: 5,
        activeOpenCount: 1,
        recentAssignmentsCount: 3 // at fair cap
      },
      {
        userId: 'user-4',
        presenceStatus: 'online' as const,
        maxConcurrentChats: 5,
        activeOpenCount: 2,
        recentAssignmentsCount: 1
      }
    ]

    const chosen = selectNextAssignee({
      candidates,
      distributionMode: 'round_robin',
      respectPresence: true,
      respectCapacity: true,
      fairAssignCap: 3
    })
    expect(chosen?.userId).toBe('user-4')

    // When all online agents are at capacity, returns null
    const none = selectNextAssignee({
      candidates: candidates.slice(0, 2),
      distributionMode: 'balanced',
      respectPresence: true,
      respectCapacity: true
    })
    expect(none).toBeNull()
  })

  test('selectNextAssignee supports round_robin cursor rotation and balanced load', () => {
    const candidates = [
      {
        userId: 'a-user',
        presenceStatus: 'online' as const,
        maxConcurrentChats: 10,
        activeOpenCount: 4,
        recentAssignmentsCount: 2
      },
      {
        userId: 'b-user',
        presenceStatus: 'online' as const,
        maxConcurrentChats: 10,
        activeOpenCount: 1,
        recentAssignmentsCount: 1
      },
      {
        userId: 'c-user',
        presenceStatus: 'online' as const,
        maxConcurrentChats: 10,
        activeOpenCount: 3,
        recentAssignmentsCount: 0
      }
    ]

    const rrNext = selectNextAssignee({
      candidates,
      distributionMode: 'round_robin',
      respectPresence: true,
      respectCapacity: true,
      lastAssignedUserId: 'a-user'
    })
    expect(rrNext?.userId).toBe('b-user')

    const rrWrap = selectNextAssignee({
      candidates,
      distributionMode: 'round_robin',
      respectPresence: true,
      respectCapacity: true,
      lastAssignedUserId: 'c-user'
    })
    expect(rrWrap?.userId).toBe('a-user')

    const balanced = selectNextAssignee({
      candidates,
      distributionMode: 'balanced',
      respectPresence: true,
      respectCapacity: true
    })
    expect(balanced?.userId).toBe('b-user')
  })

  test('isWithinBusinessHours checks timezone schedule and holidays', () => {
    const config: BusinessHoursConfig = {
      timezone: 'UTC',
      schedule: {
        mon: [{ start: '09:00', end: '17:00' }],
        tue: [{ start: '09:00', end: '17:00' }],
        wed: [],
        thu: [],
        fri: [],
        sat: [],
        sun: []
      },
      holidays: ['2026-12-28']
    }

    // Monday 10:30 UTC -> open
    expect(isWithinBusinessHours(new Date('2026-12-07T10:30:00Z'), config)).toBe(true)
    // Monday 18:00 UTC -> closed
    expect(isWithinBusinessHours(new Date('2026-12-07T18:00:00Z'), config)).toBe(false)
    // Sunday -> closed
    expect(isWithinBusinessHours(new Date('2026-12-06T12:00:00Z'), config)).toBe(false)
    // Holiday Monday -> closed
    expect(isWithinBusinessHours(new Date('2026-12-28T10:30:00Z'), config)).toBe(false)
  })
})
