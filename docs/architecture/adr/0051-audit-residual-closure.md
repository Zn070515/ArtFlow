# ADR-0051: 审计残留关闭——会话摘要、TOTP 步、归档/材料回收与登录来源

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

全仓审计（security/adversarial/production/前端四条线）在完成节目单 404、
reconcile 单调、材料晚到保护后，仍列出以下残留：会话 token 明文存储、TOTP
可在窗口内重放、归档崩溃留下大对象、材料崩溃留下 staging blob、反馈服务
无内部权限检查、CSP 允许任意 WS 主机、登录/注册豁免 CSRF。

## 决策

1. **会话 token 只存摘要**：`local_session.token` 与 `auth_context` 存
   `SHA-256`；查询、续期、撤销先哈希。迁移 `0048` 把现有行就地哈希，浏览器
   持有的原始 cookie 仍能匹配，活跃会话不失效。原始 token 只在 cookie 与
   请求中出现。
2. **TOTP 防重放**：迁移 `0049` 增加 `local_account.mfa_last_step`；
   `verifyTotpStep` 返回匹配步，登录（`/api/auth/login` 带码、
   `/api/auth/mfa`）在同一事务外原子推进步数；重复或更旧的步返回
   `MFA_INVALID`。
3. **归档 write-ahead intent**：迁移 `0050` 新增 `archive_orphan`（无 activity
   FK，避免与命令持有的行锁冲突）。归档在对象写入前用独立连接提交 intent；
   成功后删除。worker 的 5 分钟存储 GC 检查 `archive_package` 引用，回收崩溃
   遗留的 zip。
4. **材料 staging 回收**：`sweepStaleMaterialStaging` 删除超过 7 天、
   `current=false` 且 `content_ready=false` 的行及其字节；worker 同一循环运行。
5. **反馈读权限下沉**：`getActivityFeedback` 自身要求
   `result.manage/studio.manage/competition.manage/judge.manage`，不再只靠路由。
6. **登录来源校验**：登录/注册 POST 若带 `Origin`，必须与
   `ARTFLOW_PLUS_APP_BASE_URL`（或 forwarded Host）同源，否则
   `CSRF_INVALID`；无 Origin 的 CLI/测试不受影响。
7. **CSP 收紧**：`connect-src` 从 `ws: wss:` 改为同源
   `ws(s)://{$CADDY_SITE_ADDRESS}`。
8. **部署补齐**：worker 增加 archive 卷挂载（compose 与 k8s base；HA overlay
   仍移除本地卷），GC 才能看到真实归档对象。

## 后果

- 迁移 `0048` 不可逆（哈希无法还原）；回滚会让所有活跃会话失效。
- TOTP 首次登录后写入最后步；同一验证码不能重复使用。NTP 大幅漂移时用户需
  等待下一窗口，属预期。
- `archive_orphan` 无 FK：删除活动不会级联清理 intent 行，由 GC 按 key 回收；
  若对象已不存在，`remove` 幂等。
- 登录来源校验依赖代理正确传递 `Origin`/`Host`；生产应设置
  `ARTFLOW_PLUS_APP_BASE_URL`。
- CSP 只允许同源 WebSocket；若未来引入跨域实时服务需显式放行。

## 验证

- API：跨源登录返回 403；会话 token 迁移后原 cookie 仍可认证；MFA 同码重放
  返回 400。
- runtime：TOTP 步返回；归档崩溃 intent 被回收且已引用 key 保留；材料
  staging 行与字节被回收；反馈服务拒绝无权限 actor。
- `pnpm run check`、`schema:check`（迁移 0048–0050）、全部测试、结构门禁、
  golden、`check_docs`、`graph:check`。
