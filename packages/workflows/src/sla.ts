import type { BusinessHoursConfig } from '@subiza/shared'

const dayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

function minutes(time: string) {
  const [hours = '0', mins = '0'] = time.split(':')
  return Number(hours) * 60 + Number(mins)
}

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

function zonedDate(date: Date, timezone: string) {
  return new Date(date.toLocaleString('en-US', { timeZone: timezone }))
}

function isBusinessMoment(config: BusinessHoursConfig, date: Date) {
  const zoned = zonedDate(date, config.timezone)
  if (config.holidays.includes(dateKey(zoned))) return false
  const periods = config.schedule[dayKeys[zoned.getDay()] ?? 'mon'] ?? []
  const minuteOfDay = zoned.getHours() * 60 + zoned.getMinutes()
  return periods.some(
    (period) => minuteOfDay >= minutes(period.start) && minuteOfDay < minutes(period.end)
  )
}

export function addBusinessMinutes(
  startedAt: Date,
  durationMinutes: number,
  config: BusinessHoursConfig
) {
  if (durationMinutes <= 0) return new Date(startedAt)

  // Minute-granularity is deliberate: deterministic, cheap enough for SLA horizons, and easy to audit.
  const cursor = new Date(startedAt)
  let remainingSeconds = durationMinutes * 60
  const maxIterations = Math.max(durationMinutes + 2, 100_000)
  for (let i = 0; i < maxIterations && remainingSeconds > 0; i++) {
    if (isBusinessMoment(config, cursor)) remainingSeconds -= 60
    cursor.setMinutes(cursor.getMinutes() + 1)
  }
  return cursor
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
