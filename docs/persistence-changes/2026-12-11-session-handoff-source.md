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
    previous: "2026-11-25-latest-reminder-source"
    after: "7ca1eb12323d68e3932373fe5dc114d1684b0a7cc21c82aa0b5d0f908a5955a3"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "f610d113f8234732ecdb9081549a7dc927181cc737bf1b2cd7496f1c2bcf2c73"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-25-latest-reminder-source"
    after: "4b880ac808089c51aa862ef8b3401ae1c26bdfb70ec31756d688e07eef7a0274"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "e87726dfd9e9f83b0b7baa6c8240ff7607d460c05b852c87f2bd51a89ff128b8"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Reader-side: existing logs are unchanged, and the new kind appears only in Sessions the new action creates. MessageSourceMap is merge-extensible and every consumer falls through unknown source kinds, so an older reader renders the message as an unknown context producer while still replaying its user-role content. Writer-side: writers that do not know the kind never emit it, and no existing source discriminator can be mistaken for it, so the format version stays 4.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/api/session-controller/tests/session-fork.host.spec.ts: 34 tests passed, including the summary fork, the stored handoff source read-back, the isolated compaction dispatch, and the no-compactable-history refusal. pnpm run typecheck: 5 gates passed.

<a id="dev-note"></a>
## Dev Note

None.
