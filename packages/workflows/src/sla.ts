import type { BusinessHoursConfig } from '@subiza/shared'

const dayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const weekdayMap: Record<string, (typeof dayKeys)[number]> = {
  Sun: 'sun',
  Mon: 'mon',
  Tue: 'tue',
  Wed: 'wed',
  Thu: 'thu',
  Fri: 'fri',
  Sat: 'sat'
}

interface ParsedPeriod {
  start: number
  end: number
}

function parseMinute(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/.exec(time.trim())
  if (!match) return null
  if (time.trim() === '24:00') return 1440
  return Number(match[1]) * 60 + Number(match[2])
}

function getZonedParts(date: Date, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(date)
  let year = '1970'
  let month = '01'
  let day = '01'
  let weekday = 'Mon'
  let hour = 0
  let minute = 0
  for (const part of parts) {
    if (part.type === 'year') year = part.value
    else if (part.type === 'month') month = part.value
    else if (part.type === 'day') day = part.value
    else if (part.type === 'weekday') weekday = part.value
    else if (part.type === 'hour') hour = Number(part.value) % 24
    else if (part.type === 'minute') minute = Number(part.value)
  }
  return {
    dateKey: `${year}-${month}-${day}`,
    dayKey: weekdayMap[weekday.slice(0, 3)] ?? 'mon',
    minuteOfDay: hour * 60 + minute
  }
}

function normalizePeriods(
  periods: Array<{ start: string; end: string }> | undefined
): ParsedPeriod[] {
  if (!periods?.length) return []
  const valid: ParsedPeriod[] = []
  for (const period of periods) {
    const start = parseMinute(period.start)
    const end = parseMinute(period.end)
    if (start !== null && end !== null && start < end) {
      valid.push({ start, end })
    }
  }
  valid.sort((a, b) => a.start - b.start)
  return valid
}

function assertValidTimezone(timezone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
  } catch {
    throw new Error(`Invalid IANA timezone: ${timezone}`)
  }
}

export function addBusinessMinutes(
  startedAt: Date,
  durationMinutes: number,
  config: BusinessHoursConfig
) {
  const formatter = assertValidTimezone(config.timezone)
  if (durationMinutes <= 0) return new Date(startedAt)

  const scheduleByDay = Object.fromEntries(
    dayKeys.map((key) => [key, normalizePeriods(config.schedule[key])])
  ) as Record<(typeof dayKeys)[number], ParsedPeriod[]>
  const hasAnyPeriods = dayKeys.some((key) => scheduleByDay[key].length > 0)
  if (!hasAnyPeriods) {
    return new Date(startedAt.getTime() + durationMinutes * 60_000)
  }

  const holidaySet = new Set(config.holidays)
  let remainingMinutes = durationMinutes
  let cursorMs = startedAt.getTime()
  const maxDays = Math.max(366, Math.ceil(durationMinutes / 30) + 60)

  for (let dayStep = 0; dayStep < maxDays && remainingMinutes > 0; dayStep += 1) {
    const zoned = getZonedParts(new Date(cursorMs), formatter)
    const periods = holidaySet.has(zoned.dateKey) ? [] : scheduleByDay[zoned.dayKey]

    for (const period of periods) {
      if (period.end <= zoned.minuteOfDay) continue
      const currentMinute = getZonedParts(new Date(cursorMs), formatter).minuteOfDay
      if (currentMinute >= period.end) continue

      const waitMinutes = Math.max(0, period.start - currentMinute)
      if (waitMinutes > 0) {
        // Snap sub-minute remainder when waiting for a business window to open so
        // due dates anchor cleanly to period.start (e.g. 09:00:00.000).
        const subMinuteMs = cursorMs % 60_000
        cursorMs += waitMinutes * 60_000 - subMinuteMs
      }

      const activeMinute = Math.max(currentMinute, period.start)
      const available = period.end - activeMinute
      const consume = Math.min(remainingMinutes, available)
      cursorMs += consume * 60_000
      remainingMinutes -= consume
      if (remainingMinutes <= 0) {
        return new Date(cursorMs)
      }
    }

    // Advance cleanly to the start of the next local day; recomputing parts handles DST shifts.
    const latestParts = getZonedParts(new Date(cursorMs), formatter)
    const minutesUntilNextDay = Math.max(1, 1440 - latestParts.minuteOfDay)
    const subMinuteMs = cursorMs % 60_000
    cursorMs += minutesUntilNextDay * 60_000 - subMinuteMs
  }

  return new Date(cursorMs)
}

export function isWithinBusinessHours(date: Date, config: BusinessHoursConfig): boolean {
  const formatter = assertValidTimezone(config.timezone)
  const zoned = getZonedParts(date, formatter)
  const holidaySet = new Set(config.holidays)
  if (holidaySet.has(zoned.dateKey)) return false

  const periods = normalizePeriods(config.schedule[zoned.dayKey])
  if (periods.length === 0) return false
  return periods.some(
    (period) => zoned.minuteOfDay >= period.start && zoned.minuteOfDay < period.end
  )
}

export function calculateSlaDueDates(input: {
  createdAt: Date
  firstResponseMinutes: number
  resolutionMinutes: number
  businessHours: BusinessHoursConfig
}) {
  return {
    firstResponseDueAt: addBusinessMinutes(
      input.createdAt,
      input.firstResponseMinutes,
      input.businessHours
    ),
    resolutionDueAt: addBusinessMinutes(
      input.createdAt,
      input.resolutionMinutes,
      input.businessHours
    )
  }
}

/**
 * Computes elapsed duration in milliseconds between `startedAt` and `endedAt`
 * counting only minutes that fall inside configured business hours and outside holidays.
 * Falls back to raw calendar duration when `config` is null or has no scheduled periods.
 */
export function calculateBusinessDurationMs(
  startedAt: Date,
  endedAt: Date,
  config: BusinessHoursConfig | null | undefined
): number {
  const rawDiffMs = endedAt.getTime() - startedAt.getTime()
  if (rawDiffMs <= 0) return 0
  if (!config) return rawDiffMs

  const formatter = assertValidTimezone(config.timezone)
  const scheduleByDay = Object.fromEntries(
    dayKeys.map((key) => [key, normalizePeriods(config.schedule[key])])
  ) as Record<(typeof dayKeys)[number], ParsedPeriod[]>
  const hasAnyPeriods = dayKeys.some((key) => scheduleByDay[key].length > 0)
  if (!hasAnyPeriods) return rawDiffMs

  const holidaySet = new Set(config.holidays)
  const endMs = endedAt.getTime()
  let cursorMs = startedAt.getTime()
  let totalBusinessMs = 0

  // Step day-by-day in the workspace's IANA timezone, accumulating overlapping interval ms.
  const maxDays = Math.ceil(rawDiffMs / 86_400_000) + 3
  for (let dayStep = 0; dayStep < maxDays && cursorMs < endMs; dayStep += 1) {
    const zoned = getZonedParts(new Date(cursorMs), formatter)
    const periods = holidaySet.has(zoned.dateKey) ? [] : scheduleByDay[zoned.dayKey]
    // Anchor local midnight relative to current cursorMs and its local minuteOfDay.
    // Checking minuteOfDay after each jump keeps DST transitions accurate.
    const minutesRemainingInDay = Math.max(1, 1440 - zoned.minuteOfDay)
    const nextDayBoundaryMs = Math.min(endMs, cursorMs + minutesRemainingInDay * 60_000)

    for (const period of periods) {
      if (period.end <= zoned.minuteOfDay) continue
      const currentParts = getZonedParts(new Date(cursorMs), formatter)
      if (currentParts.dateKey !== zoned.dateKey) break
      const periodStartMs = cursorMs + (period.start - currentParts.minuteOfDay) * 60_000
      const periodEndMs = cursorMs + (period.end - currentParts.minuteOfDay) * 60_000
      const overlapStart = Math.max(cursorMs, periodStartMs)
      const overlapEnd = Math.min(endMs, periodEndMs)
      if (overlapEnd > overlapStart) {
        totalBusinessMs += overlapEnd - overlapStart
      }
    }

    cursorMs = nextDayBoundaryMs
  }

  return Math.round(totalBusinessMs)
}

export type ComputedSlaStatus = 'ok' | 'warning' | 'breached' | null

/**
 * Computes a conversation's live SLA state from persisted due timestamps and
 * warning/breach metadata so list views, headers, and inspectors stay in sync.
 */
export function computeConversationSlaStatus({
  status,
  firstResponseDueAt,
  firstRespondedAt,
  resolutionDueAt,
  resolvedAt,
  metadata,
  nowMs = Date.now()
}: {
  status: string
  firstResponseDueAt: Date | string | null | undefined
  firstRespondedAt: Date | string | null | undefined
  resolutionDueAt: Date | string | null | undefined
  resolvedAt: Date | string | null | undefined
  metadata?: Record<string, unknown> | null | undefined
  nowMs?: number
}): ComputedSlaStatus {
  const frtDue = firstResponseDueAt ? new Date(firstResponseDueAt).getTime() : null
  const frtAt = firstRespondedAt ? new Date(firstRespondedAt).getTime() : null
  const resDue = resolutionDueAt ? new Date(resolutionDueAt).getTime() : null
  const resAt = resolvedAt ? new Date(resolvedAt).getTime() : null

  if (!frtDue && !resDue) return null

  const isClosed = status === 'resolved' || status === 'archived'
  const frtBreached = Boolean(
    frtDue && (frtAt !== null ? frtAt > frtDue : !isClosed && nowMs > frtDue)
  )
  const resBreached = Boolean(
    resDue && (resAt !== null ? resAt > resDue : !isClosed && nowMs > resDue)
  )
  if (frtBreached || resBreached) return 'breached'

  if (isClosed) return 'ok'

  const meta = metadata ?? {}
  const frtWarningActive = !frtAt && Boolean(meta.slaFirstResponseWarningAt || meta.slaWarningAt)
  const resWarningActive = !resAt && Boolean(meta.slaResolutionWarningAt || meta.slaWarningAt)
  if (frtWarningActive || resWarningActive) return 'warning'

  return 'ok'
}
