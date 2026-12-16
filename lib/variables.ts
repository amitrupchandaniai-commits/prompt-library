const VARIABLE_PATTERN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g

/**
 * Detects {{VARIABLE_NAME}} placeholders in prompt text, in first-seen order,
 * de-duplicated. Case doesn't matter: {{topic}} and {{TOPIC}} are one variable.
 * Names always come back in uppercase, so values saved against a name still
 * match if the prompt's spelling changes.
 */
export function detectVariables(promptText: string): string[] {
  const found = new Set<string>()
  for (const match of promptText.matchAll(VARIABLE_PATTERN)) {
    found.add(match[1].toUpperCase())
  }
  return Array.from(found)
}

/** Fills placeholders from `values`, keyed by the names detectVariables returns. Unfilled ones keep their original spelling. */
export function fillVariables(
  promptText: string,
  values: Record<string, string>
): string {
  return promptText.replace(VARIABLE_PATTERN, (fullMatch, name: string) => {
    const value = values[name.toUpperCase()]
    return value && value.trim().length > 0 ? value : fullMatch
  })
}

/** How many times a variable appears in the text, in any case. `name` is as detectVariables returns it. */
export function countVariable(promptText: string, name: string): number {
  return [...promptText.matchAll(VARIABLE_PATTERN)].filter((match) => match[1].toUpperCase() === name).length
}
