# 2026-12-07 可续传材料上传 spike

- **Status**: implemented（服务端 + 参与者客户端 + 清扫/指标）
- **Date**: 2026-12-07
- **Scope**: 参与者材料上传（最大 800 MiB）；不改变审核、问卷、名单与发布语义
- **Method**: 阅读现有上传路径与存储实现，对照 tus 1.0 规范、`tus-js-client` API、`@tus/server` 的 Fastify 集成方式；未做浏览器带宽基准测试

## 0. 结论

1. 采用 **tus 1.0 子集 + `tus-js-client`**：服务端自己实现 `OPTIONS/POST/HEAD/PATCH/DELETE`，客户端使用成熟库负责续传、重试和本地 URL 存储。
2. 不引入 `@tus/server` 作为第一版依赖：它的 DataStore、鉴权钩子和错误形状仍要适配 ArtFlow 的受控材料 API，收益不足以抵消集成面。
3. 不复用单个 `PUT /content` 做 `Content-Range`：浏览器端要自己处理断点、重试、页面刷新后的 URL 存储，等于重写一个更差的 tus 客户端。
4. 新增一张 `material_upload_session` 表；分片只写临时文件，**最终仍通过现有 `attachMaterialContent` 命令**完成存储采用、审计与投影，保持单写路径。
5. 客户端按需加载 `tus-js-client`，不进入首屏预算；服务端不支持新端点时自动回退到现有单次 PUT。

### Phase 1 实施记录

- 迁移 `0054_material_upload_session`：会话表、状态约束、单活跃会话唯一索引、
  过期索引。
- 会话仓库：`packages/db/src/material-upload-session-repository.ts`。
- 服务端：`packages/runtime/src/material-upload-session-service.ts`，实现创建、
  HEAD 对账、顺序追加、finalize、终止。
- HTTP：`apps/api/src/routes/registration.ts` 的 `OPTIONS/POST/HEAD/PATCH/DELETE`；
  `application/offset+octet-stream` 解析器；单分片 16 MiB 上限。
- 契约测试：`apps/api/test/resumable-upload.test.ts`，含真实 `tus-js-client`
  分片上传；断言重复 offset、越界、越权、过期、签名失败与最终 material。
- Consumer Graph：三个动态 URL 路由已在 `tools/contracts/api-only.json` 声明。

### Phase 2 实施记录

- 读模型：`listMaterialsForRegistration` 在没有 current 材料时返回 24 小时内最新的
  staging 行；刷新后 material id 保持稳定，才能续传。已有 current 材料时仍只显示
  current，替换中的 staging 不提前暴露。
- 客户端：`apps/web/src/api/resumableUpload.ts` 按需加载 `tus-js-client`；
  小文件拆成四片、上限 8 MiB；fingerprint 绑定 activity + question + 文件；
  自动优先恢复最近一次上传；恢复 404/410 时自动新建 session；旧 API 回退单次 PUT。
- UI：上传中显示百分比、暂停/继续、取消；刷新后显示“字节尚未保存”，重新选择同一
  文件会继续上次上传；离开页面时 `abort(false)` 保留服务端会话。
- E2E：`registration-loop.spec.ts` 上传 900 KiB，首片成功后阻断后续 PATCH，
  刷新并重新选择同一文件，验证从服务端 offset 继续，再完成提交。

### Phase 3 实施记录

- 清扫：`sweepExpiredMaterialUploadSessions` 由 API 进程每 10 分钟执行一次
  （`ARTFLOW_PLUS_UPLOAD_SWEEP_INTERVAL_MS`）；`receiving` 超过 TTL、`finalizing`
  卡住超过 2 小时的会话标记过期并删除临时文件；过期行 1 小时后、完成/失败行
  7 天后回收。清扫在 API 而不是 worker，因为临时文件在 API 容器的 `/tmp`。
  多副本部署需要共享临时目录，代码注释与本文都记录了这一点。
- 指标：`/metrics` 增加 `artflow_upload_sessions_active`、
  `artflow_upload_oldest_age_seconds`、`artflow_upload_received_bytes`；
  `/api/operations/outbox` 返回 `uploads` 汇总，Ops 高级诊断显示上传中数量与
  最老年龄。
- 体检：`doctor_plus.sh` 检查活跃会话数、最老活跃会话、待清扫过期会话，阈值可
  通过 `ARTFLOW_DOCTOR_UPLOAD_*` 调整。
- 并发：每个 actor 最多 3 个活跃上传会话，超过返回 409。
- 测试：API 增加清扫、actor 上限、指标断言；doctor 契约测试覆盖新增检查。

## 1. 现状与问题

当前参与者上传分两步：

```text
POST /api/activities/:id/registrations/:registrationId/materials   metadata + staging row
PUT  /api/activities/:id/materials/:materialId/content             raw stream -> temp file
```

服务端 `receiveUpload` 把整个请求流写入一个临时文件，超过 800 MiB 立即中止；
`attachMaterialContent` 在同一命令事务里做大小/签名/归属校验，再由
`MaterialStorage.putFile` 采用临时文件。内存是有界的，但**网络没有断点**：

- 浏览器关闭、刷新、切网、系统休眠都会让 800 MiB 从头再来；
- 失败后的“重新选择文件重试”只是重新开始，不是续传；
- `XMLHttpRequest` 只提供进度，没有 offset 查询与分片重试。

800 MiB 在家庭上行链路上通常需要十几分钟到数十分钟，这是当前参与者体验里
成本最高的单点。

## 2. 方案比较

| 方案 | 协议正确性 | 鉴权/CSRF 适配 | 存储适配 | 客户端续传 | 依赖/测试成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| A. `@tus/server` + `@tus/file-store` | 高，维护中 | 需要 `onIncomingRequest` 重建鉴权；Fastify 需 `reply.hijack()` | FileStore 自带目录；finalize 需从 store 路径 adopt | `tus-js-client` | 中高；多一层协议框架 | 备选 |
| B. tus 1.0 子集 + `tus-js-client` | 子集可控，测试覆盖 | 直接复用现有 actor/CSRF/visitor | 直接写临时文件，复用 `attachMaterialContent` | 成熟 | 中；协议面小 | **推荐** |
| C. 自定义 `Content-Range` | 自担 | 直接 | 直接 | 需要自己实现 URL 存储/重试/刷新恢复 | 中 | 不选 |
| D. S3 multipart 预签名直传 | 依赖 S3 | 需要额外签名与 CORS | 默认本地盘部署不适用 | 需自实现 | 高 | 不选 |

### 为什么不是 `@tus/server`

官方 README 确认它可以在 Fastify 上通过 `handle(req.raw, res.raw)` 挂载，并提供
`onUploadFinish`。但它仍要求：

- 自定义 DataStore 或从 FileStore 的目录里找到临时文件；
- 在 `onIncomingRequest` 里重建 ArtFlow 的会话、CSRF、visitor 与材料归属校验；
- 处理它自己的错误形状与 Location 语义，和现有 `DomainError`/`errorResponse` 并行。

这些正是我们最需要控制的部分。第一版只支持单文件、顺序分片、本地临时文件，
协议面很小，自实现更直接。若后续需要并行分片、跨客户端续传或 S3 multipart，
再评估切换到 `@tus/server` + `@tus/s3-store`。

### 为什么不是 `Content-Range`

`Content-Range` 只解决“服务端接受从某偏移开始的字节”，不解决：

- 页面刷新后如何记住上传 URL；
- 分片失败后的退避与重试；
- `HEAD` 查询当前 offset；
- 多标签页/重复分片的冲突语义。

这些正是 `tus-js-client` 已经提供的。

## 3. 目标协议：tus 1.0 子集

### 3.1 端点

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `OPTIONS` | `/api/activities/:id/materials/:materialId/uploads` | 声明 `Tus-Version`、`Tus-Max-Size`、`Tus-Extension` |
| `POST` | 同上 | 创建上传会话；`Upload-Length` 必须等于材料 metadata 的 `byteLength` |
| `HEAD` | `.../uploads/:uploadId` | 返回 `Upload-Offset`、`Upload-Length`、`Cache-Control: no-store` |
| `PATCH` | 同上 | 追加一个分片；`Content-Type: application/offset+octet-stream` |
| `DELETE` | 同上 | 终止会话并删除临时文件 |

`POST` 成功返回 `201`、`Location: <uploads path>/<uploadId>`、`Tus-Resumable: 1.0.0`。
`HEAD`/`PATCH`/`DELETE` 成功返回 `204`。所有响应都带 `Tus-Resumable: 1.0.0`。

### 3.2 请求头与状态码

| 场景 | 行为 |
| --- | --- |
| `Tus-Resumable` 缺失或不是 `1.0.0` | `412 Precondition Failed` |
| `OPTIONS` | `204`，`Tus-Version: 1.0.0`，`Tus-Max-Size: 838860800`，`Tus-Extension: creation,termination` |
| `Upload-Length` 缺失 | `400` |
| `Upload-Length` 与材料 metadata 不一致 | `409` |
| `Upload-Length` 超过 800 MiB | `413` |
| `PATCH` 的 `Content-Type` 不是 `application/offset+octet-stream` | `415` |
| `PATCH` 的 `Upload-Offset` 不等于当前 `received_bytes` | `409`，响应带当前 `Upload-Offset` |
| 分片越过 `Upload-Length` | `413` |
| 会话不存在、已过期或不属于当前 actor | `404`（不泄露存在性） |
| 材料已完成或已被更新版本取代 | `409` |
| 最终校验失败（签名、大小、存储） | `422` 或 `500`，会话标记 `failed` |

错误响应沿用现有 `{ code, message, details }` 形状；tus 只要求状态码和
`Upload-Offset`，客户端可以读取错误体展示中文消息。

### 3.3 分片与偏移

- 分片大小由客户端决定；推荐 8 MiB。服务端单次请求体上限设为 `chunkSize + 1 MiB`，
  不再用 800 MiB 的请求超时与 body 预算。
- 只接受顺序分片：`offset === received_bytes`。更小的 offset 返回 `409`，
  客户端按 tus 语义先 `HEAD` 再继续。
- 服务端在行锁内写文件、`fsync`、更新 `received_bytes`，三者串行。
- `HEAD` 时对账：文件小于数据库 offset（崩溃丢数据）时把数据库回退到文件大小；
  文件大于 offset（写完未提交）时把文件截断到 offset。

### 3.4 过期

- 默认 24 小时；`expires_at` 写入会话行。
- TTL 只让 `receiving` 会话过期。`completed` 会话保持可读，避免一次成功上传
  在 24 小时后表现成“会话不存在”。
- `finalizing` 期间不删除会话或临时文件；`DELETE` 返回 `409`，防止 finalize
  读取临时文件时被删成 ENOENT。
- 过期会话在 `POST`/`HEAD` 时按需清理，worker 再做有界清扫。
- 不实现 tus `expiration` 扩展的 `Upload-Expires` 头；过期直接 `404`，
  客户端提示重新选择文件。这样协议面更小，也不会承诺未实现的行为。

## 4. 数据模型

新增迁移 `0054_material_upload_session`：

```sql
create table material_upload_session (
  id varchar(100) primary key,
  material_id varchar(100) not null references material(id) on delete cascade,
  activity_id varchar(100) not null references activity(id) on delete cascade,
  actor_id varchar(100) not null,
  expected_bytes integer not null check (expected_bytes > 0 and expected_bytes <= 838860800),
  received_bytes integer not null default 0 check (received_bytes >= 0 and received_bytes <= expected_bytes),
  temp_path text not null,
  status varchar(20) not null default 'receiving'
    check (status in ('receiving', 'finalizing', 'completed', 'failed', 'expired')),
  last_error text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index material_upload_session_active_idx
  on material_upload_session(material_id)
  where status in ('receiving', 'finalizing');

create index material_upload_session_expiry_idx
  on material_upload_session(expires_at)
  where status in ('receiving', 'finalizing');
```

状态机：

```text
receiving --最后一个分片--> finalizing --attachMaterialContent 成功--> completed
receiving/finalizing --清扫--> expired
receiving/finalizing --不可恢复错误--> failed
```

`completed`/`failed`/`expired` 是终态；失败会话允许用同一个 `uploadId` 重试
finalize（相同 commandId），但不允许再追加分片。

`temp_path` 由服务端生成（`tmpdir/artflow-upload-<uploadId>`），绝不接受客户端路径。
最终采用仍由 `attachMaterialContent` 完成；会话表只负责 staging，不写业务事实。

## 5. 最终化

- commandId 固定为 `material-content-<uploadId>`，重试走既有 receipt replay。
- `byteLength` 使用 `expected_bytes`，与材料 metadata 的 `byteLength` 必须一致。
- 成功顺序：`received_bytes === expected_bytes` → 状态 `finalizing` →
  `attachMaterialContent(tempPath)` → 状态 `completed`。
- 失败：保留临时文件，状态 `failed`，记录 `last_error`；再次 `PATCH` 到满 offset
  时重新尝试 finalize。
- `attachMaterialContent` 已有的 magic bytes、大小、归属与 stale 检查全部保留。

## 6. 客户端设计

使用 `tus-js-client`，按需加载（只在选中文件后 import），不进入首屏。

```ts
const upload = new Upload(file, {
  endpoint: `/api/activities/${activityId}/materials/${materialId}/uploads`,
  // 小文件拆四片便于续传；800 MiB 时封顶 8 MiB。
  chunkSize: Math.min(8 * 1024 * 1024, Math.max(256 * 1024, Math.ceil(file.size / 4))),
  retryDelays: [0, 1000, 3000, 5000, 10000],
  headers: { "x-csrf-token": csrf, "x-artflow-visitor": visitor },
  fingerprint: () => `${activityId}|${questionKey}|${file.name}|${file.size}|${file.lastModified}|${file.type}`,
  removeFingerprintOnSuccess: true,
  onProgress: (sent, total) => setPercent(Math.round((sent / total) * 100)),
});
const previous = await upload.findPreviousUploads();
if (previous.length > 0) upload.resumeFromPreviousUpload(previous[0]);
upload.start();
```

- 读模型在有 staging、无 current 材料时返回 staging 行，刷新后 material id 不变；
  重新选择同名/同大小/同类型的文件会复用该 material。
- `fingerprint` 绑定 activity + question + 文件，避免跨活动误续传。
- 恢复时优先最近一次上传；若 URL 已过期（404/410），自动新建 session 重传。
- 提供“暂停/继续”和“取消”两个动作；取消调用 `abort(true)` 终止服务端会话。
- 组件卸载时调用 `abort(false)`，保留服务端会话供下次续传。
- 上传完成后由现有 `onChanged()` 刷新报名详情，材料 `contentReady` 变为 true。
- 旧 API 没有新端点时（滚动升级）：创建请求返回 `404/405/501` 且尚未拿到上传
  URL，自动回退到现有 `uploadMaterialContent` 单次 PUT，此时不显示暂停按钮。

## 7. 安全边界

- 每个分片请求都重新校验 actor 与材料归属；不信任创建时的会话缓存。
- 复用现有 CSRF 与 visitor 头；错误、过期、越权都返回 `404`，不区分存在性。
- 会话只能由创建它的 actor 使用；staff 兜底规则与 `attachMaterialContent` 一致。
- 每个材料最多 1 个活跃会话；每个 actor 最多 3 个活跃会话。
- `Upload-Metadata` 只作为客户端提示，不参与材料 metadata；服务端以 `material` 行为准。
- 分片请求体上限、单请求超时和速率限制独立于 800 MiB 整体上传。
- 临时文件目录权限与应用一致；过期清理同时删除行和文件，防止孤儿。

## 8. 可观测性

- `artflow_upload_sessions_active`、`artflow_upload_sessions_expired_total`、
  `artflow_upload_bytes_received_total`。
- `/api/operations/queue` 增加上传会话数量与最老会话年龄（与 outbox 指标并列）。
- `doctor_plus.sh` 增加临时上传目录残留检查（已有）与会话过期数。

## 9. Test architecture（测试架构）

### 9.1 触碰的契约与能力

- `materials` capability：不新增能力，只扩展其上传传输层。
- 复用 `attachMaterialContent` 的命令契约、receipt、audit、outbox 与存储采用。
- 新增 tus 传输契约：offset、长度、状态码、过期、终止。

### 9.2 受影响的消费者与读模型

- 参与者报名页：上传控件与进度；无新读模型。
- `RegistrationMaterialDto`、`RegistrationDetail` 不变。
- Ops 材料审核、参与者中心、导出与归档只看到最终 `contentReady` 的材料。
- Consumer Graph：新增上传路由与一张会话表；XHR/tus 动态 URL 需在
  `tools/contracts/api-only.json` 显式声明，避免“无 Web 调用方”误报。

### 9.3 生命周期边界与终态守卫

- `receiving` 只能顺序追加；`finalizing` 不接受新分片；`completed/failed/expired`
  是终态。
- 过期会话不能复活；失败会话只能用同一 commandId 重试 finalize。
- 材料被新上传取代时，旧会话 finalize 必须返回 stale，不得覆盖新内容。
- 模式隔离：材料不属于 test/rehearsal/formal 事实分区，沿用现有材料语义，不新增模式分支。

### 9.4 Adapter 与复用

- 不新增契约 harness adapter；tus 是 HTTP 传输契约，用 API 集成测试覆盖。
- 材料命令仍由现有 `materials` adapter 覆盖；不把实现细节写进契约。
- 客户端复用 `FileMetadataField` 的进度展示，不新建上传组件体系。

### 9.5 故障与恢复用例

| 故障 | 期望 |
| --- | --- |
| 文件写入后、DB 更新前崩溃 | `HEAD` 对账把文件截断到 DB offset |
| DB 更新后、响应前崩溃 | 客户端重发同一 offset，服务端返回 `409` + 当前 offset，客户端 HEAD 后继续 |
| 重复分片 | `409`，不重复写入 |
| 乱序分片 | `409` |
| finalize 时存储失败 | 状态 `failed`，临时文件保留，允许重试 |
| finalize 时签名/大小不符 | `422`，不产生 `contentReady` 材料 |
| 会话过期 | `404`，客户端提示重新选择文件 |
| 并发 PATCH | 行锁串行化，只有一个成功，另一个 `409` |
| 新上传取代旧上传 | 旧 finalize 返回 stale，新内容不被覆盖 |
| 过期清扫 | 活跃会话标记过期，临时文件删除，过期行随后回收 |
| actor 超过 3 个活跃会话 | 新 POST 返回 `409`，已有会话不受影响 |

### 9.6 为什么现有测试不够

现有 `upload.test.ts` 只覆盖流式接收与大小上限；`registration-service.test.ts`
覆盖单次 attach 的签名与 stale；没有 offset、resume、过期、并发分片、刷新恢复。
必须用真实的 `tus-js-client` 对真实 Fastify 实例跑一遍，避免“服务端自测通过但
客户端不兼容”。

### 9.7 反膨胀决定（anti-bloat）

- 扩展 `materials`，不新建 capability。
- 一张表、四个路由、一个按需加载的客户端模块；复用现有进度组件与错误文案。
- 不引入 `@tus/server`、不实现并行分片、不实现 S3 multipart、不实现 checksum
  扩展；这些等真实需求出现再加。
- 协议测试用一份共享 fixture（小文件 + 分片大小），不复制到多个 suite。

### 9.8 聚焦门禁

```powershell
pnpm -C plus --filter @artflow-plus/db test
pnpm -C plus --filter @artflow-plus/api test
pnpm -C plus --filter @artflow-plus/web test
pnpm -C plus run schema:check
pnpm -C plus --filter @artflow-plus/contract-tools run graph:check
pnpm -C plus --filter @artflow-plus/contract-tools run audit:check
uv run pytest tests/gates -q
pnpm -C plus --filter @artflow-plus/web exec playwright test e2e/registration-loop.spec.ts e2e/mobile.spec.ts
pnpm -C plus run budget:web
```

## 10. 实施顺序

| 阶段 | 内容 | 出口 |
| --- | --- | --- |
| 1 | 迁移 + 会话仓库 + tus 子集服务端 | DB/API 测试通过；tus-js-client 能创建、HEAD、PATCH、完成 |
| 2 | 客户端按需加载 + 暂停/续传 UI + 旧端点回退 | Web 单测与 E2E 通过；预算不超 |
| 3 | 过期清扫 + 指标 + doctor + 文档 | worker/API 测试通过；ops 可见 |
| 4 | 小流量启用与观察 | 真实 800 MiB 上传中断后能续传 |

阶段 1 先不接 UI，用 API 测试证明协议兼容；阶段 2 再替换参与者上传路径。

## 11. 未决问题

- 是否需要跨设备续传（更换浏览器后继续）？tus 的 URL storage 是浏览器本地的，
  跨设备需要账号级上传会话列表，当前不做。
- 是否需要在 finalize 时校验完整文件 SHA-256？800 MiB 客户端二次读取成本高，
  第一版不做，依赖 TLS、长度与签名校验。
- 是否要把 `@tus/server` 作为后续替换路径？如果出现并行分片、S3 multipart 或
  第三方客户端需求，再评估。

## 12. 来源

- tus 1.0 协议：<https://tus.io/protocols/resumable-upload>
- tus-js-client API（fingerprint / findPreviousUploads）：<https://github.com/tus/tus-js-client/blob/main/docs/api.md>
- tus-js-client 使用指南：<https://github.com/tus/tus-js-client/blob/main/docs/usage.md>
- `@tus/server` README（Fastify 集成、onUploadFinish）：<https://github.com/tus/tus-node-server>
- `@tus/server` npm：<https://www.npmjs.com/package/@tus/server>
