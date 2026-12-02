# ADR-0050: 审计跟进——节目单 404、reconcile 单调与材料晚到保护

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

按技能批次的视角做全仓只读审计，确认了三个新问题：

1. ADR-0048 把“从未发布节目单”改成返回 `{ entries: [] }`（200）。前端
   `/program` 只在 404 时显示“节目单未发布”，于是渲染出一个空白节目单；
   这与“只公开已发布内容”的边界不一致。
2. ADR-0049 的 reconcile 游标用普通 update 写回；双副本结束时序不同，较慢的
   worker 可以把 `reconciled_through` 写回更早时间，导致反复重扫。
3. 材料上传是“先建 staging metadata，再 PUT 字节”。慢速旧上传如果在更新的
   上传成为 current 之后才完成 attach，会把旧文件重新激活为 current。

## 决策

1. `getPublicProgram` 在没有正式 Schedule Release 时返回 `null`；公开路由
   404，页面进入既有“节目单未发布或已撤回”状态。不再返回空对象。
2. `advanceReconciledThrough` 只在 `(reconciled_through, reconciled_outbox_id)`
   前进时更新；双副本不会让兜底窗口倒退。
3. `attachMaterialContent` 在激活前锁定该 slot 的 current；若 current 的
   `createdAt` 晚于本次 staging，返回 `STALE_REVISION`。`uploadMaterial` 的
   `created_at` 使用注入时钟，便于确定性测试。
4. 继续保留 ADR-0048/0049 的其他边界：节目单只读正式 release、reconcile 1 小时
   滞后、封面 write-ahead intent。

## 后果

- 未发布节目单的 API 从 200 变为 404；依赖 `entries: []` 的调用方需处理 404。
  仓库内调用方与测试已更新。
- 材料旧 staging 行在更新的 current 出现后不能再 attach；参与者需要重新选择
  文件（新的 upload 命令），不会静默回退旧内容。
- reconcile 的重复扫描减少；仍保留“提交晚于事件 1 小时”的显式上界。

## 验证

- runtime：节目单无 release → null/404；reconcile 游标不倒退；旧 staging
  attach 返回 `STALE_REVISION`；API 节目单路由 404。
- `pnpm run check`、`schema:check`、结构门禁、golden、`check_docs`、
  `graph:check`。
