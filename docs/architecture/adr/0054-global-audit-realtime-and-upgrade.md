# ADR-0054: 全局审计跟进——实时撤权、会话迁移扩展阶段与补偿保留

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

全局审计在 `29b79f4f` 上确认了三类风险：

1. 实时连接只按 `actorId` 重读账户，未重新验证原 Session；权限下降时已有订阅
   继续收到快照，登出/撤销会话也不会关闭连接。
2. `0048` 原地把 `local_session.token` 改为摘要，旧 Pod 仍按原始 token 查询；
   RollingUpdate 期间新旧 Pod 共存会让旧 Pod 无法识别会话，回滚也不可逆。
3. 封面/归档补偿在对象删除失败后仍删除 intent，GC 失去唯一的回收记录；材料
   晚到保护只比较毫秒时间戳，时间戳相等时旧上传可以通过。

## 决策

1. **实时会话绑定**：`RealtimeActor` 增加仅服务端使用的 `sessionToken`；
   `authenticate` 把会话 token 传入连接；`revalidate` 改为接收整个 actor，
   API 侧用 `resolveActorFromBearer` 重新解析原始 Session（同时覆盖登出、
   撤销会话、停用与权限变化）。`refreshActor` 在更新 actor 后重新执行每个已有
   订阅的 `authorize`，不通过就移除订阅并发送 `FORBIDDEN`；Session 失效则
   关闭连接。心跳扫描保证窗口上限为一个 heartbeat 周期。
2. **握手同源**：WebSocket 握手复用登录的 `isSameOrigin`（`http/origin.ts`）。
   浏览器跨源连接到 API 时会被拒绝；无 Origin 的程序化客户端仍可携带 bearer。
3. **会话迁移 expand-contract**：`0048` 改为只新增 `token_digest` 并回填，
   保留原始 `token`；新代码先按摘要查询，未命中再按原始 token 回退，写入时
   两列都填。旧 Pod 继续读写原始列，新 Pod 读写摘要；RollingUpdate 与回滚
   都不再打断会话。未来的 contract 迁移（删除 `token`）必须等所有 Pod 升级
   完成后单独发布，不能与 expand 同批自动执行。
4. **补偿保留 intent**：封面/归档在异常路径中，只有确认对象删除成功或对象
   仍被提交行引用时才删除 intent；删除失败或数据库不可读时保留，交给 GC
   重试。
5. **材料上传序号**：迁移 `0052` 给 `material` 增加 `upload_seq bigserial`；
   晚到保护比较序号，时间戳只在序号缺失时作为回退。
6. **备份文档**：明确写屏障只在 `ARTFLOW_BACKUP_WRITE_LOCK=1` 时启用。

## 门禁

`tests/gates/test_plus_reliability_invariants.py` 增加对应检查：实时 `revalidate`
必须接收 session 并重新授权已有订阅；任何迁移出现 `set token =` 直接失败；
`drop ... token` 只能出现在文件名带 `contract` 的迁移；封面/归档必须保留
`keepIntent`；材料晚到保护必须使用 `uploadSeq`；备份文档必须写明写屏障是
opt-in。

这些检查按模式扫描整个模块面，而不是只覆盖审计点名的文件：`plus/**` 的每个
`storage.put/putFile`、runtime 的每个 `insert*Orphan` 与 `sweep*`、每个
`getPublic*` 读者、DB 的每个 `advance*Cursor`、每个 `verifyTotp(` 调用点、
每个设置 session cookie 的路由、全部迁移，以及 worker 的三类存储回收。新增
同类代码会自动进入检查；结构门禁不替代 realtime 单测与数据库集成测试。

## 后果

- 权限撤销在实时侧最迟一个 heartbeat 周期生效；已有订阅不会继续收数据。
- 会话 token 在 expand 阶段仍以原始形式保存在 `token` 列（旧 Pod 兼容），
  摘要列供新代码使用；contract 完成后才获得完整的静态加密收益。迁移脚本
  与发布手册必须保留这个顺序。
- 补偿失败时 intent 行会短暂保留；`attempts` 排序避免阻塞其他回收。
- `upload_seq` 是数据库单调值，不依赖应用时钟。

## 验证

- realtime 单测：权限移除后订阅被移除且不再发快照；Session 撤销关闭连接。
- API：旧 Pod 形态的 raw-only session 仍可解析；`/me` CSRF 与登录一致；
  MFA 关闭重放被拒。
- runtime：封面/归档/材料 GC 与晚到上传测试；材料时间戳相等时仍拒绝旧上传。
- `pnpm run check`、`schema:check`（迁移 0048/0052）、全部测试、结构门禁、
  golden、`check_docs`、`graph:check`。
