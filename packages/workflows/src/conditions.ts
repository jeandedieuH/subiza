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

function compare(left: unknown, leaf: WorkflowConditionLeaf): boolean {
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
      return !compare(left, { ...leaf, op: 'contains' })
    case 'gt':
      return typeof left === 'number' && typeof right === 'number' ? left > right : false
    case 'gte':
      return typeof left === 'number' && typeof right === 'number' ? left >= right : false
    case 'lt':
      return typeof left === 'number' && typeof right === 'number' ? left < right : false
    case 'lte':
      return typeof left === 'number' && typeof right === 'number' ? left <= right : false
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
    case 'in':
      return Array.isArray(right) && right.includes(left)
    case 'not_in':
      return Array.isArray(right) && !right.includes(left)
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

  return compare(getPathValue(context, node.field), node)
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
