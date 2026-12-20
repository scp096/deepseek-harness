/** Workspace title plus the path suffix that separates same-titled Workspaces. */

import css from './WorkspaceLabel.module.css'

/**
 * Render a Workspace label whose title another listed Workspace shares.
 * @param props.title - resolved Workspace title.
 * @param props.suffix - shortest trailing path that differs from every same-titled Workspace.
 * @param props.hoverPath - canonical Workspace path exposed as the native hover title, when the surface has no hover card.
 * @returns the inline title and path suffix.
 */
export function WorkspaceLabel({ title, suffix, hoverPath }: {
  title: string
  suffix: string
  hoverPath?: string
}) {
  return (
    <span className={css.disambiguated} title={hoverPath}>
      <span className={css.title}>{title}</span>
      {' '}
      <span className={css.pathSuffix}>{suffix}</span>
    </span>
  )
}
