# ADR-0049: 通知乱序兜底、封面写入意图与投递吞吐

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

ADR-0047 的 120 秒 settle 只是降低 outbox 自增 id 乱序提交的漏发概率；
ADR-0048 的封面补偿只覆盖“事务失败”，进程在对象写入后、提交前崩溃仍会留下
无引用对象；邮件投递每轮 20 封、60 秒一轮，大活动的收件人需要很久才能发完。

## 决策

1. **乱序兜底游标**：`notification_cursor` 增加
   `reconciled_through / reconciled_outbox_id`。前台 id 游标保持低延迟；一个
   独立的 reconcile 扫描按 `(occurred_at, id)` 顺序、**滞后 1 小时**重读
   outbox，并把投递幂等写入（唯一键 `(event_id, channel, recipient)`）。任何
   在其时间戳后 1 小时内提交的事件都会被补发；前台已经发过的事件只是被
   幂等重放。
2. **封面写入意图**：上传前先在独立事务写入一条
   `activity_cover_orphan`（新的 storage key）；成功提交后删除该行。进程在
   任意位置崩溃都留下可回收的意图行，GC 在保留期后删除未被引用的对象。
3. **GC 引用保护**：`sweepCoverOrphans` 删除对象前先读当前 `activity_cover`；
   若 key 仍是当前封面，只删除队列行、不删除对象。这同时兜住“意图行未及时
   删除”和任何误入队的当前封面。
4. **投递吞吐**：`deliverPendingEmailNotifications` 默认每轮领取 100 条
   （上限 100），worker 仍每 60 秒一轮，单副本约 100 封/分钟。

## 后果

- 漏发的显式边界从“事务时长”变为“事件时间戳后 1 小时”；超过 1 小时才提交
  的事务仍可能漏发，但这是可观测、可解释的上界，而不是概率窗口。
- reconcile 每轮最多读 100 个事件；事件量超过扫描速率时滞后会增长，但不会
  丢失，恢复后逐步补齐。
- 每次封面上传多一次小的意图写入；GC 每个条目多一次当前封面的读。
- 投递更快，但仍是顺序 SMTP；单个慢连接会拖慢整轮。

## 验证

- runtime：未提交事件在提交后被 reconcile 补发（关闭 sweep 时测试先红）；
  崩溃遗留的封面对象在保留期后被回收；被当前封面引用的队列行只清行不删对象。
- API/E2E：`E2E-DEMO` seed 增加正式 Schedule Release，恢复结果页的
  节目单/主持手卡入口；移动端 E2E 本地通过。
- `pnpm run check`、`schema:check`（迁移 0047）、结构门禁、golden、
  `check_docs`、`graph:check`。
