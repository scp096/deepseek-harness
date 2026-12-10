import { describe, expect, it } from 'vitest'
import {
  normalizeSessionTags, SESSION_TAG_MAX_LENGTH, SESSION_TAGS_MAX_PER_SESSION, WorkspaceInvalidTagError,
} from '../src/tags.ts'

describe('normalizeSessionTags', () => {
  it('trims, keeps the first exact duplicate, and preserves display order', () => {
    expect(normalizeSessionTags(['  bug  ', 'bug', 'urgent'])).toEqual(['bug', 'urgent'])
  })

  it('keeps spellings that differ only by case distinct', () => {
    expect(normalizeSessionTags(['Bug', 'bug'])).toEqual(['Bug', 'bug'])
  })

  it('accepts an empty request', () => {
    expect(normalizeSessionTags([])).toEqual([])
  })

  it('counts code points for the length bound', () => {
    const tag = '😀'.repeat(SESSION_TAG_MAX_LENGTH)
    expect(normalizeSessionTags([tag])).toEqual([tag])
    expect(() => normalizeSessionTags([`${tag}😀`]))
      .toThrow(new WorkspaceInvalidTagError('too-long', `${tag}😀`))
  })

  it('refuses a blank tag', () => {
    expect(() => normalizeSessionTags(['   ']))
      .toThrow(new WorkspaceInvalidTagError('empty', '   '))
  })

  it('refuses a control character', () => {
    expect(() => normalizeSessionTags(['a\nb']))
      .toThrow(new WorkspaceInvalidTagError('control-character', 'a\nb'))
  })

  it('refuses more tags than the per-Session bound', () => {
    const tags = Array.from({ length: SESSION_TAGS_MAX_PER_SESSION }, (_, index) => `tag-${index}`)
    expect(normalizeSessionTags(tags)).toHaveLength(SESSION_TAGS_MAX_PER_SESSION)
    const extra = [...tags, 'one-more']
    expect(() => normalizeSessionTags(extra))
      .toThrow(new WorkspaceInvalidTagError('too-many', 'one-more'))
  })
})
