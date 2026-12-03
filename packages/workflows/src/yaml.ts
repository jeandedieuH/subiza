import { type WorkflowDefinition, workflowDefinitionSchema } from '@subiza/shared'
import { parseDocument, stringify } from 'yaml'
import type { z } from 'zod'

export interface WorkflowYamlValidationResult {
  valid: boolean
  definition: WorkflowDefinition | null
  errors: string[]
}

function formatZodError(error: z.ZodError) {
  return error.issues.map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
}

export function workflowToYaml(definition: WorkflowDefinition) {
  return stringify(definition, { indent: 2, lineWidth: 100 })
}

export function parseWorkflowYaml(yamlSource: string): WorkflowYamlValidationResult {
  try {
    const document = parseDocument(yamlSource)
    if (document.errors.length) {
      return {
        valid: false,
        definition: null,
        errors: document.errors.map((error) => error.message)
      }
    }

    const parsed = workflowDefinitionSchema.safeParse(document.toJS())
    if (!parsed.success) {
      return { valid: false, definition: null, errors: formatZodError(parsed.error) }
    }

    return { valid: true, definition: parsed.data, errors: [] }
  } catch (error) {
    return {
      valid: false,
      definition: null,
      errors: [error instanceof Error ? error.message : 'Invalid YAML workflow']
    }
  }
}

export function validateWorkflowDefinition(input: unknown): WorkflowYamlValidationResult {
  const parsed = workflowDefinitionSchema.safeParse(input)
  if (!parsed.success) {
    return { valid: false, definition: null, errors: formatZodError(parsed.error) }
  }
  return { valid: true, definition: parsed.data, errors: [] }
}
