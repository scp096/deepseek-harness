/**
 * Cross-Session handoff history: the single-turn log a compact-and-continue
 * fork stores so the new Session begins from one checkpoint instead of the
 * source conversation.
 * @module @deepseek-ai/dsh-api-session-controller/handoff
 */

import type { CompactionId } from '@deepseek-ai/dsh-compaction'
import { createSystemMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'

/**
 * Durable provenance of one handoff message: the Session whose compaction
 * produced the checkpoint and the compaction transaction that wrote it.
 */
export interface SessionHandoffSource {
  readonly kind: 'session-handoff'
  /** Session that was compacted to produce this checkpoint. */
  readonly sourceSessionId: SessionId
  /** Compaction transaction whose summary this message carries. */
  readonly compactionId: CompactionId
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'session-handoff': SessionHandoffSource
  }
}

/**
 * Model-facing lead-in that presents the checkpoint as established background
 * rather than a request, so the first new user message reads as the task.
 */
const HANDOFF_PREAMBLE = 'This conversation continues an earlier one. The checkpoint below condenses '
  + 'that earlier conversation: treat it as established background and build on it without restating it. '
  + 'Continue the task from the messages that follow.'

/** One event input before the builder assigns its sequence and time. */
type HandoffEventInput = SessionEvent extends infer Event
  ? Event extends SessionEvent ? Omit<Event, 'seq' | 'time'> : never
  : never

/**
 * Content of the first user-role message: the lead-in plus the exact
 * checkpoint blocks the compaction backend produced.
 * @param summary - safe summary blocks returned by the compaction transaction.
 * @returns content blocks for one model-visible handoff message.
 */
export function handoffContent(summary: readonly ContentBlock[]): ContentBlock[] {
  return [{ type: 'text', text: HANDOFF_PREAMBLE }, ...summary]
}

/**
 * Build the complete stored history of a handoff Session: one completed turn
 * whose only message is the checkpoint. The empty system head occupies surface
 * node 0 so the resumed Agent rewrites that node with its real prompt instead
 * of appending a system message after this history, which the stored format
 * rejects. A turn, rather than a bare message, keeps the Session out of the
 * blank state that lets a new conversation reuse it.
 * @param input.summary - checkpoint blocks from the source Session's compaction.
 * @param input.source - durable provenance of the source Session and transaction.
 * @param input.time - event time recorded on every event in this synthetic turn.
 * @returns contiguous seed events from seq 0.
 */
export function buildHandoffSeed(input: {
  readonly summary: readonly ContentBlock[]
  readonly source: SessionHandoffSource
  readonly time: number
}): SessionEvent[] {
  const events: SessionEvent[] = []
  const add = (event: HandoffEventInput): void => {
    events.push({ ...event, seq: SessionSeq(events.length), time: input.time } as SessionEvent)
  }
  add({ type: 'turn/start', data: { turn: 1 } })
  add({ type: 'step/start', data: { turn: 1, step: 1 } })
  add({
    type: 'system/message',
    data: { turn: 1, step: 1, message: createSystemMessage('') },
    surfaceOp: 'append',
  })
  add({
    type: 'user/message',
    data: createUserMessage({ content: handoffContent(input.summary), source: input.source }),
    surfaceOp: 'append',
  })
  add({ type: 'step/end', data: { turn: 1, step: 1 } })
  add({ type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  return events
}
