const CANONICAL = /^[0-9a-f]+$/;

/**
 * Normalise an item ID to canonical form.
 *
 * Steps:
 * 1. If string starts with "{" and ends with "}", remove those characters
 * 2. Remove every "-" wherever it is
 * 3. Convert to lower case
 *
 * Returns null if result is not exactly 32 characters of 0-9a-f
 */
export function normaliseId(input: string): string | null {
  // As Jellyfin writes them: nothing to strip or lower. A library load asks this several times an item (#464).
  if (input.length === 32 && CANONICAL.test(input)) return input;

  let result = input;

  // Step 1: Remove braces if at start and end
  if (result.startsWith("{") && result.endsWith("}")) {
    result = result.substring(1, result.length - 1);
  }

  // Step 2: Remove all hyphens
  result = result.replace(/-/g, "");

  // Step 3: Convert to lower case
  result = result.toLowerCase();

  // Validate: exactly 32 hex characters
  if (result.length !== 32 || !CANONICAL.test(result)) {
    return null;
  }

  return result;
}

/**
 * Check if an item ID is already in strict canonical form.
 *
 * Returns the input unchanged if it is exactly 32 lower-case hex characters,
 * otherwise returns null.
 */
export function strictId(input: string): string | null {
  if (input.length === 32 && /^[0-9a-f]+$/.test(input)) {
    return input;
  }
  return null;
}
