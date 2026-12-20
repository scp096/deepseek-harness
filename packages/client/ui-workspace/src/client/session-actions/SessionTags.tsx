/**
 * Tag editor shared by the Session row menu: one dialog per request, keyed by
 * Session so a new request starts a fresh draft. The draft is the complete
 * assignment the dialog saves; suggestions are the tags other Sessions
 * already use, so a filter stays coherent without a separate tag registry.
 */
import { useCallback, useRef, useState } from 'react'
import { Button, Modal, Pill, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  SessionTagDialogInjected, SessionTagDialogProps, SessionTagRequest,
} from '../contract/slots.ts'
import css from '../rows/WorkspaceBrowser.module.css'

/** Mirrors the Host's `SESSION_TAG_MAX_LENGTH`; the registry stays authoritative. */
const TAG_MAX_LENGTH = 32
/** Mirrors the Host's `SESSION_TAGS_MAX_PER_SESSION`; the registry stays authoritative. */
const TAGS_MAX_PER_SESSION = 10
/** Tags separate on ASCII and ideographic commas in typed or pasted input. */
const TAG_SEPARATOR = /[,，]/u
/** Control characters never belong in a single-line display tag (Host rule). */
const CONTROL_CHARACTER = /[\u0000-\u001F\u007F]/gu

/** Code-point length, matching the Host's bound rather than UTF-16 units. */
function codePointLength(value: string): number {
  return Array.from(value).length
}

/**
 * The `shell.overlay` entry: nothing while no tag edit is requested,
 * otherwise one dialog per request.
 * @param props - the request hook, its settlement, the save hop, and the locale seat.
 * @returns the open dialog, or null.
 */
export function SessionTagDialog({
  useTagEditorRequest, settleTagEditor, setSessionTags, t,
}: SessionTagDialogProps) {
  const request = useTagEditorRequest(pending => pending)
  if (request === null) return null
  return (
    <TagForm
      key={request.sessionId}
      request={request}
      setSessionTags={setSessionTags}
      onSettle={settleTagEditor}
      t={t}
    />
  )
}

/** One suggested tag the reader can add with one click. */
function SuggestionPill({ tag, disabled, onAdd }: {
  tag: string
  disabled: boolean
  onAdd: (tag: string) => void
}) {
  const add = useCallback((): void => { onAdd(tag) }, [onAdd, tag])
  return (
    <Pill className={css.tagSuggestion} disabled={disabled} onClick={add}>{tag}</Pill>
  )
}

/** One request's dialog: the draft seeds from the request on mount; in-flight and error state die with it. */
function TagForm({ request, setSessionTags, onSettle, t }: {
  request: SessionTagRequest
  setSessionTags: SessionTagDialogInjected['setSessionTags']
  onSettle: () => void
  t: SessionTagDialogProps['t']
}) {
  const [draft, setDraft] = useState<readonly string[]>(request.tags)
  const [typed, setTyped] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const composing = useRef(false)
  const full = draft.length >= TAGS_MAX_PER_SESSION
  const close = useCallback((): void => {
    if (saving) return
    onSettle()
  }, [onSettle, saving])
  const add = useCallback((raw: string): void => {
    const tag = raw.replace(CONTROL_CHARACTER, '').trim()
    if (tag === '') return
    if (codePointLength(tag) > TAG_MAX_LENGTH) {
      setError(t('tags.tooLong', { max: TAG_MAX_LENGTH }))
      return
    }
    if (draft.includes(tag)) {
      setTyped('')
      return
    }
    if (draft.length >= TAGS_MAX_PER_SESSION) {
      setError(t('tags.limit', { max: TAGS_MAX_PER_SESSION }))
      return
    }
    setDraft([...draft, tag])
    setTyped('')
    setError(null)
  }, [draft, t])
  const remove = (tag: string): void => {
    setDraft(draft.filter(candidate => candidate !== tag))
    setError(null)
  }
  const commitTyped = (): void => {
    for (const part of typed.split(TAG_SEPARATOR)) add(part)
    setTyped('')
  }
  const save = useCallback((): void => {
    if (saving) return
    setSaving(true)
    setError(null)
    setSessionTags(request.sessionId, draft).then(() => {
      setSaving(false)
      onSettle()
    }).catch(() => {
      setSaving(false)
      setError(t('tags.saveFailed'))
    })
  }, [draft, onSettle, request.sessionId, saving, setSessionTags, t])
  const suggestions = request.knownTags.filter(tag => !draft.includes(tag))
  return (
    <Modal
      open
      onClose={close}
      closeLabel={t('close')}
      title={t('tags.title')}
      footer={(
        <>
          <Button variant="outline" disabled={saving} onClick={close}>{t('cancel')}</Button>
          <Button variant="primary" disabled={saving} onClick={save}>{t('tags.save')}</Button>
        </>
      )}
    >
      <div className={css.tagForm}>
        <div className={css.tagFormDescription}>
          {t('tags.desc', { title: request.displayTitle || t('session.untitled') })}
        </div>
        {draft.length === 0
          ? <div className={css.tagFormEmpty}>{t('tags.none')}</div>
          : (
            <div className={css.tagChips}>
              {draft.map(tag => (
                <Tag key={tag} tone="neutral" className={css.tagChip}>
                  <span className={css.tagChipLabel}>{tag}</span>
                  <button
                    type="button"
                    className={css.tagChipRemove}
                    aria-label={t('tags.remove', { name: tag })}
                    disabled={saving}
                    onClick={() => { remove(tag) }}
                  >
                    ×
                  </button>
                </Tag>
              ))}
            </div>
          )}
        <div className={css.tagFormField}>
          <input
            className={css.renameInput}
            value={typed}
            aria-label={t('tags.addLabel')}
            placeholder={full ? t('tags.limitReached') : t('tags.placeholder')}
            data-modal-autofocus
            disabled={saving || full}
            onCompositionStart={() => { composing.current = true }}
            onCompositionEnd={() => { composing.current = false }}
            onChange={(e) => {
              const value = e.target.value
              if (TAG_SEPARATOR.test(value)) {
                for (const part of value.split(TAG_SEPARATOR)) add(part)
                setTyped('')
                return
              }
              setTyped(value)
              setError(null)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || composing.current) return
              e.preventDefault()
              commitTyped()
            }}
          />
          <div className={css.tagFormCount}>{t('tags.count', { n: draft.length, max: TAGS_MAX_PER_SESSION })}</div>
        </div>
        {suggestions.length > 0 && (
          <div className={css.tagSuggestions}>
            <div className={css.tagSuggestionsLabel}>{t('tags.suggestions')}</div>
            <div className={css.tagSuggestionsList}>
              {suggestions.map(tag => (
                <SuggestionPill key={tag} tag={tag} disabled={saving || full} onAdd={add} />
              ))}
            </div>
          </div>
        )}
        {error !== null && <div className={css.renameError} role="alert">{error}</div>}
      </div>
    </Modal>
  )
}
