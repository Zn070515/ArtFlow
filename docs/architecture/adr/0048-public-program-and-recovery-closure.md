# ADR-0048: 公开节目单边界、就绪检查与存储补偿

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

全平台复核确认了五个跨模块缺口：

1. `getPublicProgram` 在没有正式 Schedule Release 时回退到 approved 报名，
   把报名答案（含工作人员内部备注）公开；`participantsVisible` 开关不覆盖
   这条路径。
2. 首次启用邮件通知时，空 outbox 不写 cursor；第一条事件随后被当成历史跳过。
   双副本下 cursor 还可能被较慢的 worker 写回更小值。
3. 封面字节在数据库事务提交前写入对象存储；receipt/audit/commit 失败时，
   事务回滚但新对象没有数据库引用，也没有进入孤儿队列。
4. `/readyz` 只检查 0002–0005 四条迁移，无法发现恢复/漂移后缺失的当前表。
5. 归档下载先 stat 当前版本、再重新解析当前版本读取；期间封新包会让流与
   响应头不一致。封面回收只按 replaced_at 排序，删不掉的条目会堵住队列。

## 决策

1. **公开节目单只来自正式发布**：没有 Schedule Release 时返回 `null`
   （公开路由 404，页面显示“节目单未发布”），不再读取原始报名；最新 release
   被撤销同样 `null`（fail closed）。内部主持预览需要独立的授权读，不复用公开读。
2. **通知游标**：首次启用即使 head 为 0 也持久化 cursor；写入使用
   `greatest(existing, new)`，双副本不会把游标推回。
3. **封面补偿**：`saveActivityCover` 在 `executeCommand` 外层捕获失败；若
   提交后的数据库行没有指向新对象，则删除新对象。若无法确认（数据库不可
   读），保留对象，宁可孤儿也不删除可能被引用的数据。
4. **就绪检查**：从迁移注册表导出 `MIGRATION_NAMES`，`checkReady` 要求当前
   二进制携带的全部迁移都已应用。
5. **归档版本固定**：HTTP 层 stat 得到版本后，把该版本传给读流，避免
   stat/read 之间封新包导致头与流不一致。
6. **回收队列防饿死**：`listCoverOrphansDue` 先按 `attempts` 再按
   `replaced_at` 排序。

## 后果

- 主持手卡在正式节目单发布前显示“节目单尚未发布”；这是有意的数据边界，
  不是回归。后续可增加需要 `schedule.manage` 的内部预览。
- `/readyz` 在缺失任一当前迁移时返回 503；滚动发布时旧二进制只检查自己的
  迁移集合，不会被新迁移误伤。
- 封面补偿在数据库不可读时选择保留对象，极少数情况下会留下孤儿，等待后续
  人工/清理；不会删除已被提交行引用的封面。
- 通知仍以 120 秒 settle 窗口缓解 outbox id 乱序提交；该残留风险不在本 ADR
  内彻底消除。

## 验证

- runtime：空 outbox 首次启用后第一条事件入队；游标不倒退；无正式节目单时
  公开节目单为空；封面在 audit 写失败后删除新对象；封面孤儿延迟回收。
- db：删除最新迁移后 `checkReady` 拒绝。
- `pnpm run check`、`schema:check`、结构门禁、golden、`check_docs`、
  `graph:check`。
