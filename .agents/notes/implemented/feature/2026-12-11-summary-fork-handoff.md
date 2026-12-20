# Agent Note: Compact-and-continue fork

Status: implemented

English | [中文](2026-12-11-summary-fork-handoff.zh.md)

## Problem

A long Session stops being usable as working context, and a reader who wants a clean conversation has two incomplete options: continue in the same Session after `/compact`, which keeps the source thread as the only thread, or fork an event prefix, which copies the whole transcript and condenses nothing. The handoff becomes a document a person writes, so it drifts from the log and cannot seed a Session.

## Decision

`session.fork` accepts `summary: true`. The Host dispatches the Session's own `/compact` command through `ctx.commands`, so the Agent's preset-owned compaction service performs the transaction, then creates an independent Session whose stored history is one completed turn holding one `session-handoff` user message: a lead-in line and the compaction checkpoint. The child has no `parentSession`; it inherits the source cwd and Agent preset, and its only record of origin is the message source naming the source Session and compaction transaction. The Session row menu exposes the action as a second fork entry, and the Client opens the child immediately. The source keeps its own history under the compaction replacement, exactly as `/compact` leaves it.

The stored history is synthetic: `turn/start`, `step/start`, an empty `system/message` head, the handoff `user/message`, `step/end`, `turn/end`. The empty system head is required because a `system/message` may occupy only surface node 0; without it the resumed Agent's first request would append a system node after the history, which the stored format rejects. The turn keeps the child out of the blank state, which hides a Session from the list and lets New Session reuse it. The checkpoint content is model-visible and durable; the message source is log metadata that never enters a request.

## Alternatives considered

**Compact, then fork the source prefix.** It reuses existing paths, but the child's transcript still shows the whole conversation, which is the opposite of the requested effect.

**Append one message to a fresh Session.** Without a turn the Session stays blank (hidden and reusable), and without the empty system head its first request cannot store a system prompt after the history.

**Record the checkpoint as a human `user` message.** It avoids a new persistence type but misattributes authorship and loses the source and transaction identity.

**Summarize outside the compaction seam.** A second summarizer would duplicate the checkpoint prompt and drift from `/compact` output.

**Fork a compacted prefix and hide the shadowed rows.** That is client-only surgery over real history: the log still carries everything, and every other reader would disagree with the page.

## Consequences

A new persisted message source kind, `session-handoff`, widens the `user/message` schema; it is acknowledged as a same-version change in [`docs/persistence-changes/2026-12-11-session-handoff-source.md`](../../../../docs/persistence-changes/2026-12-11-session-handoff-source.md). The compaction operation retains the last surface node, so the checkpoint summarizes everything before the final message and the child starts from that checkpoint only. The source must be idle: a running Session is refused as busy, and a Session with nothing compactable is refused as unavailable. The child is independent, so later source work does not reach it, and it appears as an ordinary Session whose inherited title increments like an exact fork.
