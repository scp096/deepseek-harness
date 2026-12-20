/**
 * Workspace tabs above the Session list. Left click (or
 * Enter/Space) shows one Workspace; right click (or Shift-click and
 * Shift+Enter) toggles a tab in the visible set. At least one
 * tab stays selected. The strip wraps onto additional rows when needed, and
 * each clipped label shows its full title and distinguishing path suffix in
 * a tooltip.
 */
import { useCallback, type KeyboardEvent, type MouseEvent } from 'react'
import clsx from 'clsx'
import {
  Button, IconFolderCloseRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import { WorkspaceLabel } from '../WorkspaceLabel.tsx'
import css from './WorkspaceBrowser.module.css'

/** One selectable Workspace tab, including the ungrouped bucket when it has Sessions. */
export interface WorkspaceTab {
  /** Workspace id or the Ungrouped key. */
  readonly key: string
  /** Display label; the Ungrouped label arrives localized. */
  readonly label: string
  /** Distinguishing trailing path when another listed Workspace shares the label; absent for unique titles and Ungrouped. */
  readonly pathSuffix?: string
}

/** One tab button: a plain click selects it and a modified click toggles it. */
function WorkspaceTabButton({ tab, active, onSelect, onToggle, t }: {
  tab: WorkspaceTab
  active: boolean
  onSelect: (key: string) => void
  onToggle: (key: string) => void
  t: WorkspaceBrowserProps['t']
}) {
  const select = useCallback((event: MouseEvent<HTMLButtonElement>): void => {
    if (event.shiftKey) onToggle(tab.key)
    else onSelect(tab.key)
  }, [onSelect, onToggle, tab.key])
  const toggle = useCallback((event: MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    onToggle(tab.key)
  }, [onToggle, tab.key])
  const toggleWithKeyboard = useCallback((event: KeyboardEvent<HTMLButtonElement>): void => {
    if (!event.shiftKey || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    onToggle(tab.key)
  }, [onToggle, tab.key])
  return (
    <Tooltip
      label={tab.pathSuffix === undefined ? tab.label : `${tab.label} ${tab.pathSuffix}`}
      side="bottom"
      delayMs={500}
      onlyWhenClipped
      portal
    >
      <Button
        variant="ghost"
        size="sm"
        icon={<IconFolderCloseRegular size={14} />}
        className={clsx(css.workspaceTab, tab.pathSuffix !== undefined && css.workspaceTabDisambiguated)}
        data-workspace-tab={tab.key}
        aria-pressed={active}
        aria-description={t('tabs.hint')}
        onClick={select}
        onContextMenu={toggle}
        onKeyDown={toggleWithKeyboard}
      >
        <span className={css.workspaceTabLabel}>
          {tab.pathSuffix === undefined
            ? tab.label
            : <WorkspaceLabel title={tab.label} suffix={tab.pathSuffix} />}
        </span>
      </Button>
    </Tooltip>
  )
}

/**
 * Render the Workspace tab strip.
 * @param props.tabs - selectable tabs in Workspace order; the Ungrouped bucket trails.
 * @param props.selected - selected tab keys; always contains at least one key while tabs exist.
 * @param props.onSelect - show one tab exclusively.
 * @param props.onToggle - add or remove one tab from the visible set.
 * @param props.t - the browser root's locale seat.
 * @returns the tab strip.
 */
export function WorkspaceTabs({ tabs, selected, onSelect, onToggle, t }: {
  tabs: readonly WorkspaceTab[]
  selected: ReadonlySet<string>
  onSelect: (key: string) => void
  onToggle: (key: string) => void
  t: WorkspaceBrowserProps['t']
}) {
  return (
    <div className={css.workspaceTabsBar} role="group" aria-label={t('groupBy.workspaceTabs')}>
      <div className={css.workspaceTabs}>
        {tabs.map(tab => (
          <WorkspaceTabButton
            key={tab.key}
            tab={tab}
            active={selected.has(tab.key)}
            onSelect={onSelect}
            onToggle={onToggle}
            t={t}
          />
        ))}
      </div>
    </div>
  )
}
