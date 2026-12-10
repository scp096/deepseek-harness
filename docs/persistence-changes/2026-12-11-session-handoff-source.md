---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-11-session-handoff-source

English | [中文](2026-12-11-session-handoff-source.zh.md)

## Summary

Adds the `session-handoff` user-message source written when a compact-and-continue fork seeds a new Session with only a compaction checkpoint.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-11-session-handoff-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-27-retry-control-input"
    after: "e82f597759a35cf272c82a496d77c60d2cd145e61ec64e13e046d41eb1fc4dd1"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-27-retry-control-input"
    after: "f3133d766fd0a1333b5bcc322487329bf4a06d778fee56e4155cdcfd3e822e0f"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-27-retry-control-input"
    after: "b2046d6956da6b0d8e08efc67fe1a45c2debf3863a081208def09b12aadefc55"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-27-retry-control-input"
    after: "f0078dbebe9da4613b558095526cd986b8383a85949c29a94226656eb6199e7f"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Reader-side: existing logs are unchanged, and the new kind appears only in Sessions the new action creates. MessageSourceMap is merge-extensible and every consumer falls through unknown source kinds, so an older reader renders the message as an unknown context producer while still replaying its user-role content. Writer-side: writers that do not know the kind never emit it, and no existing source discriminator can be mistaken for it, so the format version stays 4.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/api/session-controller/tests/session-fork.host.spec.ts: 27 tests passed, including the summary fork, the JSONL read-back of the stored handoff message, and the no-compactable-history refusal. pnpm run typecheck: 5 gates passed.

<a id="dev-note"></a>
## Dev Note

None.
