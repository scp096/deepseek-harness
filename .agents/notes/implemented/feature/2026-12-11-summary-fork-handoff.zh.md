# Agent Note：压缩后继续的分叉

Status: implemented

[English](2026-12-11-summary-fork-handoff.md) | 中文

## 问题

长 Session 最终不再适合作为工作上下文。想要一个干净对话的读者只有两个不完整的选择：在 `/compact` 之后继续同一个 Session，源会话因此成为唯一线索；或者分叉事件前缀，把整段对话复制过去，什么也没有压缩。交接于是变成由人撰写的文档，它会与日志漂移，也无法作为 Session 的种子。

## 决策

`session.fork` 接受 `summary: true`。Host 通过 `ctx.commands` 派发该 Session 自己的 `/compact` 命令，由 Agent preset 持有的压缩服务完成事务，然后创建一个独立 Session，其存储历史是一个已结束轮次中的一条 `session-handoff` user 消息：一行引导语加压缩检查点。子会话没有 `parentSession`，继承源 cwd 与 Agent preset，其来源仅由消息 source 记录——源 Session 与本次压缩事务。Session 行菜单以第二个 fork 条目暴露该操作，Client 创建后立即打开子会话。源会话在压缩替换之下保留自身历史，与 `/compact` 留下的结果一致。

存储历史是合成的：`turn/start`、`step/start`、一个空的 `system/message` 头、handoff `user/message`、`step/end`、`turn/end`。空 system 头是必需的，因为 `system/message` 只能占据 surface 节点 0；缺少它，恢复后的 Agent 首次请求会在历史之后追加 system 节点，而存储格式会拒绝该日志。轮次让子会话脱离 blank 状态；blank 会让 Session 从列表隐藏，并允许 New Session 复用它。检查点内容对模型可见且持久；消息 source 是日志元数据，从不进入请求。

## 考虑过的替代方案

**先压缩，再分叉源前缀。** 它复用既有路径，但子会话的对话记录仍显示整段对话，正是所求效果的反面。

**向全新 Session 追加一条消息。** 没有轮次时 Session 仍是 blank（隐藏且可复用），没有空 system 头时其首次请求也无法在历史之后存下 system prompt。

**把检查点记录为人类 `user` 消息。** 它避免新增持久化类型，但错误归属作者，并丢失源 Session 与事务身份。

**在压缩 seam 之外另行总结。** 第二个 summarizer 会重复检查点提示词，并与 `/compact` 的输出漂移。

**分叉已压缩前缀并隐藏被遮蔽的行。** 这是对真实历史的纯客户端手术：日志仍携带全部内容，其他读取方会与页面显示不一致。

## 后果

新增持久化消息来源 `session-handoff`，扩展 `user/message` schema；它以同版本变更记录在 [`docs/persistence-changes/2026-12-11-session-handoff-source.zh.md`](../../../../docs/persistence-changes/2026-12-11-session-handoff-source.zh.md)。压缩操作保留最后一个 surface 节点，因此检查点总结的是最后一条消息之前的内容，子会话只从该检查点开始。源 Session 必须空闲：运行中的 Session 以 busy 拒绝，没有可压缩内容的 Session 以 unavailable 拒绝。子会话是独立的，源会话后续工作不会进入它；它以普通 Session 出现，继承标题像精确 fork 一样递增。
