/**
 * Workspace tabs above the Session list. Left click (or
 * Enter/Space) shows one Workspace; right click (or Shift-click and
 * Shift+Enter) toggles a tab in the visible set. At least one
 * tab stays selected. The strip wraps onto additional rows when needed, and
 * each clipped label shows its full title in a tooltip.
 */
import {
  Button, IconFolderCloseRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import css from './WorkspaceBrowser.module.css'

/** One selectable Workspace tab, including the ungrouped bucket when it has Sessions. */
export interface WorkspaceTab {
  /** Workspace id or the Ungrouped key. */
  readonly key: string
  /** Display label; the Ungrouped label arrives localized. */
  readonly label: string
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
        {tabs.map((tab) => {
          const active = selected.has(tab.key)
          return (
            <Tooltip key={tab.key} label={tab.label} side="bottom" delayMs={500} onlyWhenClipped portal>
              <Button
                variant="ghost"
                size="sm"
                icon={<IconFolderCloseRegular size={14} />}
                className={css.workspaceTab}
                data-workspace-tab={tab.key}
                aria-pressed={active}
                aria-description={t('tabs.hint')}
                onClick={(event) => {
                  if (event.shiftKey) onToggle(tab.key)
                  else onSelect(tab.key)
                }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  onToggle(tab.key)
                }}
                onKeyDown={(event) => {
                  if (!event.shiftKey || (event.key !== 'Enter' && event.key !== ' ')) return
                  event.preventDefault()
                  onToggle(tab.key)
                }}
              >
                <span className={css.workspaceTabLabel}>{tab.label}</span>
              </Button>
            </Tooltip>
          )
        })}
      </div>
    </div>
  )
}
