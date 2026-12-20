/**
 * Horizontal tag filter above the session list: one selectable chip per tag in
 * use. Picking a tag narrows every list and search to Sessions carrying it;
 * picking the active chip clears the filter, so the bar itself is the whole
 * filter control and needs no second clear affordance.
 */
import { useCallback } from 'react'
import { Pill } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import css from './WorkspaceBrowser.module.css'

/** One filter chip: selecting it applies its tag, or clears the active filter. */
function TagFilterChip({ tag, active, onPickTag, t }: {
  tag: string
  active: boolean
  onPickTag: (tag: string | undefined) => void
  t: WorkspaceBrowserProps['t']
}) {
  const pick = useCallback((): void => { onPickTag(active ? undefined : tag) }, [active, onPickTag, tag])
  return (
    <Pill
      className={css.tagFilterChip}
      active={active}
      aria-pressed={active}
      title={active ? t('tags.filter.clear') : undefined}
      onClick={pick}
    >
      <span className={css.tagFilterChipText}>{tag}</span>
    </Pill>
  )
}

/**
 * Render the tag filter chips.
 * @param props.tags - every tag in use, plus the active filter when stale; caller-sorted.
 * @param props.activeTag - the exact tag currently filtering, or undefined for every Session.
 * @param props.onPickTag - apply a tag, or clear the filter with undefined.
 * @param props.t - the browser root's locale seat.
 * @returns the filter bar.
 */
export function TagFilterBar({ tags, activeTag, onPickTag, t }: {
  tags: readonly string[]
  activeTag: string | undefined
  onPickTag: (tag: string | undefined) => void
  t: WorkspaceBrowserProps['t']
}) {
  return (
    <div className={css.tagFilterBar} role="toolbar" aria-label={t('tags.filter.label')}>
      <div className={css.tagFilterChips}>
        {tags.map(tag => (
          <TagFilterChip key={tag} tag={tag} active={tag === activeTag} onPickTag={onPickTag} t={t} />
        ))}
      </div>
    </div>
  )
}
