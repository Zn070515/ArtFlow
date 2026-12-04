# 2026-12-04 内存与 CPU 审计

- **Status**: implemented（已落地的项） / open（剩余项）
- **Date**: 2026-12-04
- **Scope**: `plus/apps/api`、`plus/apps/worker`、`plus/packages/*`、`plus/apps/web`、`plus/services/document-export`、部署配置
- **Method**: 代码阅读 + 迁移/索引核对 + 浏览器 5 秒帧率与合成层抽样；不修改业务语义

## 0. 结论

本轮没有发现**已经证实的持续性内存泄漏**；材料上传/下载、S3、outbox、限流、
实时连接和文档导出都有明确的边界。但仍有若干**随活动数据规模线性增长的内存
路径**（CSV 整表、归档事件、公开参与者列表），不能把“没有确认泄漏”等同于
“所有数据路径都有严格上限”。当前最值得优化的是重复查询与绘制成本。

已在本轮落地：

| 改动 | 结果 |
| --- | --- |
| analytics 按活动分组批量读取 | Ops 风险板与 Workspace 从 `15 × N` 查询降为 15 条批量查询 |
| `/api/operations/analytics` 批量接口 | Workspace 12 张卡片从 12 个请求降为 1 个 |
| Live 按回合批量读取 panel member 与 score count | 每回合从约 `35+` 条 SQL 降为约 5 条 |
| 0053 索引迁移 | `performance(activity_id,state)`、`score_fact(activity_id)`、`score_fact` context（partial current）、`ballot(activity_id)` |
| Workspace 公开码 chip 去掉 `backdrop-filter` | 模糊元素 27 → 15，60.1 fps |
| Live 呼吸/流动边改为 opacity + offset-path | 不再逐帧重绘 box-shadow / conic-gradient |

提交：`db9b0444`（analytics/indexes）、`ca60f432`（ambient paint）、合并
`c3a1145e` / `feba1e99`。

## 1. 剩余发现

| 优先级 | 位置 | 问题 | 安全优化 |
| --- | --- | --- | --- |
| 中 | `packages/db/src/activity-repository.ts:76` | `/api/activities` 返回全部活动，前端再过滤分页 | 服务端 `limit/cursor + search/status`，返回摘要字段 |
| 中 | `packages/runtime/src/export-service.ts:189` | CSV 先读整表 rows 再拼长字符串 | 按游标分批写入响应流；审计在成功后写 |
| 中 | `packages/runtime/src/registration-read-service.ts` | `getPublicParticipants` 读取全部报名再过滤 approved | 公开读模型分页或上限（例如 500 + 总数） |
| 中 | `packages/runtime/src/archive-service.ts:165` | 归档把所有 formal 事件读入内存后再打包 | 保持 fflate 异步，但限制单活动事件量或分批流式写入 |
| 中 | `apps/web/src/main.tsx:1` | 主入口引入 6 个字体家族，其中 Fraunces / Space Grotesk 仅 Portal 使用 | 移入 `portalFonts.ts` 动态 import；评估系统中文字体 |
| 中 | `deploy/plus/nginx.conf.template` | 无语义化缓存头、无 gzip | `/assets/` 一年 immutable；`index.html` no-cache；开启 gzip |
| 低 | `packages/realtime/src/server/plugin.ts` | 每个连接约 10 秒重读 session + account | 短时缓存撤权结果，权衡撤权窗口 |
| 低 | `packages/runtime/src/oidc-service.ts:51` | discovery cache 无上限 | 多 issuer 时加 TTL/上限 |
| 低 | `apps/api/src/http/upload.ts:20` | 崩溃时临时上传文件残留 | 启动时清理老化的 `artflow-upload-*` |
| 低 | `apps/web/src/auth/SessionProvider.tsx` | `hasOpsAccess` 每次约 20 次数组 includes | 预计算 Set |

## 2. 内存安全确认

以下机制已验证为有界：

- 材料上传流式写临时文件，内存只受流高水位影响（`apps/api/src/http/upload.ts`）。
- 材料下载与 Range 流式返回，不整文件读入内存（`material-storage.ts`）。
- S3 `putFile` 使用 `createReadStream`，不缓冲整个文件（`s3-storage.ts`）。
- outbox relay 批次 100 / 分区 50 / 上限 1000；worker sweep 上限 500。
- 内存限流 Map 超过 1024 后按窗口清理；Postgres 限流每 256 次清理过期桶。
- Metrics 标签取路由模板，不取原始 URL，基数有界。
- 实时每连接 32 订阅、1MB 缓冲，定时器在 close 时清理；撤权重验失败关闭单连接。
- Web three.js 懒加载、dpr 上限 2、页面隐藏时停止渲染；reduced-motion 全量退化。
- 文档导出 sidecar 8MB 请求、50k 行、20MB 响应上限。
- React Query 登录/登出清空非 `me` 缓存；轮询在标签页隐藏时暂停。

## 3. Web 绘制抽样

- 环境：Windows 11 / Playwright Chromium / 1440×900 / 5 秒空闲。
- Workspace：12 张卡片，15 个合成模糊元素，60.1 fps。
- Live 指挥页：6 个模糊元素，59.9 fps。
- **证据限制**：5 秒空闲平均帧率不能代表滚动、频繁切换、Live 连续更新、多个
  玻璃层叠加时的体验；没有 CPU 节流、长任务、JS Heap 峰值或真实规模负载。
- 下一次抽样必须补充：P50/P95 帧时间、主线程长任务、JS Heap 峰值、网络资源量、
  Chromium 6× CPU 节流，以及数百名参与者的真实活动数据。

## 4. 验证

- `pnpm run check`
- `pnpm run test`（含 DB；Web 141 文件 / 525 测试）
- `pnpm run schema:check`
- `pnpm --filter @artflow-plus/contract-tools run graph:check`
- `uv run pytest tests/gates -q`（70 passed）
- `pwsh -NoProfile -File scripts/check_docs.ps1`
- a11y E2E（paper 已移除后为 graphite + afterglow）
