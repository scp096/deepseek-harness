/**
 * Session tag vocabulary: normalization and the authoritative bounds every
 * writer shares. Tags are opaque display strings the browser groups by; the
 * registry stores them verbatim after this normalization, so filtering can
 * compare exact strings without re-normalizing on read.
 * @module @deepseek-ai/dsh-workspace/src/tags
 */

/** Longest accepted tag, counted in Unicode code points. */
export const SESSION_TAG_MAX_LENGTH = 32

/** Most tags one Session may carry. */
export const SESSION_TAGS_MAX_PER_SESSION = 10

/** Control characters never belong in a single-line display tag. */
const CONTROL_CHARACTER = /[\u0000-\u001F\u007F]/u

/** Why a requested tag set was refused. */
export type SessionTagRejection = 'empty' | 'too-long' | 'control-character' | 'too-many'

/**
 * A tag request the registry refused: the offending tag, and which bound it
 * broke. Nothing was written.
 */
export class WorkspaceInvalidTagError extends Error {
  /**
   * @param reason - Which rule refused the request.
   * @param tag - The offending tag, or the first tag beyond the per-Session bound.
   */
  constructor(readonly reason: SessionTagRejection, readonly tag: string) {
    super(describeRejection(reason, tag))
    this.name = 'WorkspaceInvalidTagError'
  }
}

function describeRejection(reason: SessionTagRejection, tag: string): string {
  switch (reason) {
    case 'empty':
      return 'a Session tag must contain at least one non-whitespace character'
    case 'too-long':
      return `Session tag '${tag}' exceeds ${SESSION_TAG_MAX_LENGTH} characters`
    case 'control-character':
      return `Session tag '${tag}' contains a control character`
    case 'too-many':
      return `a Session carries at most ${SESSION_TAGS_MAX_PER_SESSION} tags; '${tag}' was extra`
  }
}

/**
 * Validate one requested tag set and return it in display order.
 * Surrounding whitespace is trimmed, exact duplicates keep their first
 * position, and two spellings that differ only by case stay distinct: the
 * filter compares exact strings.
 * @param tags - requested tags in display order.
 * @returns the normalized tags; a fresh array.
 * @throws {WorkspaceInvalidTagError} for a blank, over-long, or control-character tag,
 *   or more tags than {@link SESSION_TAGS_MAX_PER_SESSION}.
 */
export function normalizeSessionTags(tags: readonly string[]): string[] {
  const normalized: string[] = []
  for (const value of tags) {
    const tag = value.trim()
    if (tag === '') throw new WorkspaceInvalidTagError('empty', value)
    if (Array.from(tag).length > SESSION_TAG_MAX_LENGTH) throw new WorkspaceInvalidTagError('too-long', tag)
    if (CONTROL_CHARACTER.test(tag)) throw new WorkspaceInvalidTagError('control-character', tag)
    if (normalized.includes(tag)) continue
    if (normalized.length === SESSION_TAGS_MAX_PER_SESSION) {
      throw new WorkspaceInvalidTagError('too-many', tag)
    }
    normalized.push(tag)
  }
  return normalized
}
