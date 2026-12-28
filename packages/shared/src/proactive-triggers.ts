export interface ProactiveRuleContext {
  pageUrl?: string | undefined
  pageTitle?: string | undefined
  timeOnPageSeconds: number
  events: string[]
  attributes: Record<string, unknown>
}

export interface ProactiveRuleMatchReason {
  rule: 'urlIncludes' | 'urlExcludes' | 'minTimeOnPageSeconds' | 'events' | 'attributeEquals'
  passed: boolean
  detail: string
}

export interface ProactiveRuleEvaluation {
  matched: boolean
  reasons: ProactiveRuleMatchReason[]
}

/**
 * Evaluates a single proactive trigger's rules against visitor context and returns
 * a per-predicate breakdown. Shared between the server evaluator and the admin
 * simulator so preview results always match production behavior.
 */
export function explainProactiveRules({
  rules,
  context
}: {
  rules: Record<string, unknown>
  context: ProactiveRuleContext
}): ProactiveRuleEvaluation {
  const url = context.pageUrl ?? ''
  const includes = Array.isArray(rules.urlIncludes) ? rules.urlIncludes.map(String) : []
  const excludes = Array.isArray(rules.urlExcludes) ? rules.urlExcludes.map(String) : []
  const events = Array.isArray(rules.events) ? rules.events.map(String) : []
  const minTime = typeof rules.minTimeOnPageSeconds === 'number' ? rules.minTimeOnPageSeconds : 0
  const attrs =
    rules.attributeEquals && typeof rules.attributeEquals === 'object'
      ? (rules.attributeEquals as Record<string, unknown>)
      : {}

  const reasons: ProactiveRuleMatchReason[] = []

  if (includes.length > 0) {
    const matchedPart = includes.find((part) => url.includes(part))
    reasons.push({
      rule: 'urlIncludes',
      passed: Boolean(matchedPart),
      detail: matchedPart
        ? `URL matched "${matchedPart}"`
        : `URL did not contain any of: ${includes.join(', ')}`
    })
  }

  if (excludes.length > 0) {
    const blockedPart = excludes.find((part) => url.includes(part))
    reasons.push({
      rule: 'urlExcludes',
      passed: !blockedPart,
      detail: blockedPart ? `URL excluded by "${blockedPart}"` : 'URL passed exclusion filters'
    })
  }

  if (minTime > 0) {
    const passed = context.timeOnPageSeconds >= minTime
    reasons.push({
      rule: 'minTimeOnPageSeconds',
      passed,
      detail: passed
        ? `Dwell time ${context.timeOnPageSeconds}s >= ${minTime}s`
        : `Dwell time ${context.timeOnPageSeconds}s < ${minTime}s`
    })
  }

  if (events.length > 0) {
    const matchedEvent = events.find((event) => context.events.includes(event))
    reasons.push({
      rule: 'events',
      passed: Boolean(matchedEvent),
      detail: matchedEvent
        ? `Event "${matchedEvent}" received`
        : `Waiting for one of: ${events.join(', ')}`
    })
  }

  const attrEntries = Object.entries(attrs)
  if (attrEntries.length > 0) {
    let allAttrsPassed = true
    const mismatches: string[] = []
    for (const [key, expected] of attrEntries) {
      const hasOwn = Object.hasOwn(context.attributes, key)
      if (!hasOwn || context.attributes[key] !== expected) {
        allAttrsPassed = false
        mismatches.push(
          `${key}=${JSON.stringify(expected)} (got ${hasOwn ? JSON.stringify(context.attributes[key]) : 'unset'})`
        )
      }
    }
    reasons.push({
      rule: 'attributeEquals',
      passed: allAttrsPassed,
      detail: allAttrsPassed
        ? `Matched ${attrEntries.length} contact attribute(s)`
        : `Attribute mismatch: ${mismatches.join('; ')}`
    })
  }

  return {
    matched: reasons.every((reason) => reason.passed),
    reasons
  }
}

/** Pure boolean predicate matcher used by the server evaluation endpoint. */
export function evaluateProactiveRules({
  rules,
  context
}: {
  rules: Record<string, unknown>
  context: ProactiveRuleContext
}): boolean {
  return explainProactiveRules({ rules, context }).matched
}
