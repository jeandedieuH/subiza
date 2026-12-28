import type { WorkflowConditionLeaf, WorkflowConditionNode } from '@subiza/shared'

const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_CONDITION_DEPTH = 10
const NESTED_QUANTIFIER_RE =
  /\((?:[^()\\]|\\.)*(?:[+*]|\{\d+,?\d*\})(?:[^()\\]|\\.)*\)(?:[+*?]|\{\d+,?\d*\})/

function isGroup(
  node: WorkflowConditionNode
): node is Exclude<WorkflowConditionNode, WorkflowConditionLeaf> {
  return 'all' in node || 'any' in node || 'not' in node
}

function getPathValue(input: Record<string, unknown>, path: string): unknown {
  let current: unknown = input
  for (const part of path.split('.')) {
    if (
      !part ||
      FORBIDDEN_PATH_SEGMENTS.has(part) ||
      !current ||
      typeof current !== 'object' ||
      Array.isArray(current) ||
      !Object.hasOwn(current, part)
    ) {
      return undefined
    }
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

function readAiCache(
  context: Record<string, unknown>,
  field: string,
  value: unknown
): boolean | undefined {
  const cache = context.__aiDetectsCache
  if (!cache || typeof cache !== 'object') return undefined
  const key = `${field}::${String(value ?? '')}`
  const hit = (cache as Record<string, unknown>)[key]
  return typeof hit === 'boolean' ? hit : undefined
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function normalizeListValue(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    const items = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    return items.length > 0 ? items : []
  }
  return null
}

function compare(
  left: unknown,
  leaf: WorkflowConditionLeaf,
  context: Record<string, unknown>
): boolean {
  const right = leaf.value
  switch (leaf.op) {
    case 'equals':
      return left === right
    case 'not_equals':
      return left !== right
    case 'contains':
      if (Array.isArray(left)) return left.includes(right)
      return typeof left === 'string' && typeof right === 'string'
        ? left.toLowerCase().includes(right.toLowerCase())
        : false
    case 'not_contains':
      return !compare(left, { ...leaf, op: 'contains' }, context)
    case 'gt': {
      const l = toFiniteNumber(left)
      const r = toFiniteNumber(right)
      return l !== null && r !== null ? l > r : false
    }
    case 'gte': {
      const l = toFiniteNumber(left)
      const r = toFiniteNumber(right)
      return l !== null && r !== null ? l >= r : false
    }
    case 'lt': {
      const l = toFiniteNumber(left)
      const r = toFiniteNumber(right)
      return l !== null && r !== null ? l < r : false
    }
    case 'lte': {
      const l = toFiniteNumber(left)
      const r = toFiniteNumber(right)
      return l !== null && r !== null ? l <= r : false
    }
    case 'matches':
      if (
        typeof left !== 'string' ||
        typeof right !== 'string' ||
        left.length > 50_000 ||
        right.length > 256 ||
        NESTED_QUANTIFIER_RE.test(right)
      ) {
        return false
      }
      try {
        return new RegExp(right).test(left)
      } catch {
        return false
      }
    case 'exists':
      return left !== undefined && left !== null
    case 'not_exists':
      return left === undefined || left === null
    case 'in': {
      const list = normalizeListValue(right)
      return Boolean(list?.includes(left))
    }
    case 'not_in': {
      const list = normalizeListValue(right)
      return list !== null && !list.includes(left)
    }
    case 'ai_detects': {
      const cached = readAiCache(context, leaf.field, right)
      return cached ?? false
    }
    case 'ai_not_detects': {
      const cached = readAiCache(context, leaf.field, right)
      return cached === undefined ? false : !cached
    }
    default:
      return false
  }
}

class ConditionDepthExceededError extends Error {}

function evaluateNode(
  node: WorkflowConditionNode,
  context: Record<string, unknown>,
  depth: number
): boolean {
  if (depth > MAX_CONDITION_DEPTH) throw new ConditionDepthExceededError()

  if (isGroup(node)) {
    if (node.all?.length && !node.all.every((child) => evaluateNode(child, context, depth + 1))) {
      return false
    }
    if (node.any?.length && !node.any.some((child) => evaluateNode(child, context, depth + 1))) {
      return false
    }
    if (node.not && evaluateNode(node.not, context, depth + 1)) return false
    return true
  }

  return compare(getPathValue(context, node.field), node, context)
}

export function evaluateWorkflowCondition(
  node: WorkflowConditionNode | undefined,
  context: Record<string, unknown>
): boolean {
  if (!node) return true
  try {
    return evaluateNode(node, context, 0)
  } catch (error) {
    if (error instanceof ConditionDepthExceededError) return false
    throw error
  }
}

export type AiDetectsEvaluator = (input: {
  field: string
  text: string
  predicate: string
}) => Promise<boolean>

async function evaluateNodeAsync(
  node: WorkflowConditionNode,
  context: Record<string, unknown>,
  depth: number,
  options: {
    evaluateAiDetects?: AiDetectsEvaluator | undefined
    cache: Map<string, boolean>
  }
): Promise<boolean> {
  if (depth > MAX_CONDITION_DEPTH) throw new ConditionDepthExceededError()

  if (isGroup(node)) {
    if (node.all?.length) {
      for (const child of node.all) {
        if (!(await evaluateNodeAsync(child, context, depth + 1, options))) return false
      }
    }
    if (node.any?.length) {
      let matched = false
      for (const child of node.any) {
        if (await evaluateNodeAsync(child, context, depth + 1, options)) {
          matched = true
          break
        }
      }
      if (!matched) return false
    }
    if (node.not && (await evaluateNodeAsync(node.not, context, depth + 1, options))) return false
    return true
  }

  const left = getPathValue(context, node.field)
  if (node.op === 'ai_detects' || node.op === 'ai_not_detects') {
    const predicate = typeof node.value === 'string' ? node.value.trim() : ''
    const text =
      typeof left === 'string'
        ? left
        : left === undefined || left === null
          ? ''
          : JSON.stringify(left)
    if (!predicate || !text.trim()) {
      return node.op === 'ai_not_detects'
    }

    const cacheKey = `${node.field}::${predicate}::${text}`
    let detected = options.cache.get(cacheKey)
    if (detected === undefined) {
      const preseeded = readAiCache(context, node.field, predicate)
      if (preseeded !== undefined) {
        detected = preseeded
      } else if (options.evaluateAiDetects) {
        detected = await options.evaluateAiDetects({ field: node.field, text, predicate })
      } else {
        detected = false
      }
      options.cache.set(cacheKey, detected)
    }
    return node.op === 'ai_detects' ? detected : !detected
  }

  return compare(left, node, context)
}

/**
 * Async workflow condition evaluator that supports LLM-backed `ai_detects` /
 * `ai_not_detects` predicates with per-run deduplicated caching.
 */
export async function evaluateWorkflowConditionAsync(
  node: WorkflowConditionNode | undefined,
  context: Record<string, unknown>,
  options: {
    evaluateAiDetects?: AiDetectsEvaluator | undefined
    cache?: Map<string, boolean> | undefined
  } = {}
): Promise<boolean> {
  if (!node) return true
  const cache = options.cache ?? new Map<string, boolean>()
  try {
    return await evaluateNodeAsync(node, context, 0, {
      evaluateAiDetects: options.evaluateAiDetects,
      cache
    })
  } catch (error) {
    if (error instanceof ConditionDepthExceededError) return false
    throw error
  }
}
