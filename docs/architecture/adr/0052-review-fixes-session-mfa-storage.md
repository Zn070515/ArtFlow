# ADR-0052: 审查修复——会话续期、MFA 关闭、存储 GC 锁与索引

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

对 `18bac8e6..bf046150` 做回归审查，确认上一轮安全修复引入了几个新问题：
会话摘要被当成原始 token 返回，滑动续期与 `/api/auth/me` 的 CSRF 失效；
材料/归档 GC 的 check-then-act 可能删掉刚激活的数据；关闭 MFA 未消费 TOTP
步；封面 intent 在存在性/权限检查前写入会把 404 变成 500；reconcile 与材料
GC 缺少索引；登录来源校验在配置格式错误时直接 403；归档 intent 使用过旧的
时间戳可能一写入就被 GC。

## 决策

1. `getLocalSessionWithAccount` 查询用摘要，但返回调用方传入的**原始 token**；
   滑动续期与 `/api/auth/me` 的 CSRF 派生使用它。数据库仍只存摘要。
2. `disableMfa` 改为 `verifyTotpStep` + `consumeMfaStep`，登录消费过的验证码
   不能再关闭 MFA。
3. 材料 staging GC 在事务内 `FOR UPDATE SKIP LOCKED` 选行，删除字节与行前
   锁定；attach 持锁时 GC 跳过。归档 GC 与归档命令共用
   `pg_advisory_xact_lock(hashtextextended(key))`：命令从写对象到提交持锁，
   GC 等锁后再判断引用，避免删除即将被引用的 zip。
4. 封面上传在写 intent 前做 `studio.manage` 与活动存在性检查；外键 23503
   映射为 `NOT_FOUND`。
5. 迁移 `0051`：`outbox(occurred_at, id)` 索引、material staging 部分索引，
   并把 outbox 时间规范到毫秒，避免微秒边界被反复重读。
6. `claim-invite` 与 `/api/auth/mfa` 也做同源检查；`ARTFLOW_PLUS_APP_BASE_URL`
   格式错误时回退到 Host 比较，而不是拒绝所有带 Origin 的登录。
7. 归档 intent 的 `created_at` 在对象写入前用新的 `deps.now()`，不从长时间
   构建开始前的时间戳继承。

## 后果

- 会话摘要迁移后，登录、`/me`、续期、登出都正常；数据库泄露仍无法直接复用
  token。
- 关闭 MFA 与登录共享 TOTP 步；同一验证码在窗口内只能使用一次。
- 材料 GC 不会删除进行中的 attach；归档 GC 与归档命令串行化，代价是每个
  归档/回收条目一次 advisory lock。
- 新索引增加少量写放大；outbox 毫秒规范化只影响历史微秒值。

## 验证

- API：`/me` 的 CSRF 与登录一致；跨源登录仍 403。
- runtime：归档/材料 GC 测试、TOTP 登录重放测试、封面/材料/反馈测试全绿。
- `pnpm run check`、`schema:check`（迁移 0051）、全部测试、结构门禁、golden、
  `check_docs`、`graph:check`。
