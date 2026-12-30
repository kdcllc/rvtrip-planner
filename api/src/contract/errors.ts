// Message format for 400 INVALID_BODY responses.
import type { z } from 'zod'

/** The first issue as `<dotted path>: <message>`, or the message alone at the root. */
export function formatZodError(error: z.ZodError): string {
  const issue = error.issues[0]
  if (!issue) return 'Invalid input'
  const path = issue.path.map(String).join('.')
  return path ? `${path}: ${issue.message}` : issue.message
}
