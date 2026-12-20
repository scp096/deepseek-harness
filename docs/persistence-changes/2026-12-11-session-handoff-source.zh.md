---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-11-session-handoff-source

[English](2026-12-11-session-handoff-source.md) | 中文

## 概述

新增 `session-handoff` 用户消息来源：压缩后继续的分叉用它在只带一份压缩检查点的全新 Session 中写入历史。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

读取侧：既有日志不变，新来源只出现在该操作创建的 Session 中。MessageSourceMap 可合并扩展，且所有消费者都会对未知来源逐级回退，因此旧读取方会把该消息当作未知上下文生产者渲染，同时照常回放其 user 角色内容。写入侧：不了解该来源的写入方不会产生它，也不存在可被误认的既有来源判别值，因此格式版本保持 4。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/api/session-controller/tests/session-fork.host.spec.ts：34 个测试通过，覆盖摘要分叉、已存储 handoff 来源的回读、隔离作用域压缩分派，以及无可压缩历史时的拒绝。pnpm run typecheck：5 个 gate 通过。

<a id="dev-note"></a>
## 开发备注

无。
