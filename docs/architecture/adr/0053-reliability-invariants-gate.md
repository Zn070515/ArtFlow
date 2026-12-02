# ADR-0053: 把可靠性教训写成结构门禁

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

2026-12 的连续修复反复出现同一类问题：外部对象写入与数据库不同步、游标假设
顺序、多副本假设单进程、公开读回退到可变表、共享语义只改一侧、GC 的
check-then-act、门禁绑定行号。逐个修 bug 不能阻止下一轮以另一种形式复发。

## 决策

1. 新增 `tests/gates/test_plus_reliability_invariants.py`，由现有
   `pytest tests/gates` 自动执行，检查：
   - 外部对象写（`storage.put/putFile`）必须有补偿或 write-ahead intent/GC；
   - `getPublicProgram` 不得读取 `listRegistrations`，参与者目录仍受
     `participantsVisible` 控制；
   - 通知前后游标单调、enqueue 必须运行 reconcile；
   - 材料 staging GC 使用 `FOR UPDATE SKIP LOCKED`，归档 GC 与归档命令共用
     key advisory lock；
   - 封面/归档的 intent 之前必须有权限检查；
   - 登录、MFA challenge、关闭 MFA 都消费 TOTP 步；
   - 每个调用 `setSessionCookies` 的路由都做同源检查；
   - 会话查询返回调用方原始 token（摘要只用于存储）；
   - readiness 使用迁移注册表；
   - E2E API 配置 `ARTFLOW_PLUS_APP_BASE_URL` 为 Vite origin。
2. CodeQL 例外改为**代码内** `codeql[rule]` 注释；评估脚本在报告行 ±1 内查找
   注释，另保留一组 rule/file 级误报例外。行号例外被门禁拒绝。
3. 新增行为测试：会话进入续期窗口后过期时间被延长；登录消费过的 TOTP 码不能
   再关闭 MFA。

## 后果

- 新代码如果破坏上述模式，`Gates` 的 structural 步骤直接失败，而不是等到
  下一次人工审查。
- 文本门禁是窄检查，不替代契约/集成测试；新增抽象应扩展该文件而不是绕过。
- CodeQL 例外随代码移动，不再因无关编辑的行号位移而误红。
- E2E 的登录同源配置成为显式契约，避免本地代理场景再次 403。

## 验证

- `uv run pytest tests/gates -q`（40 项）与 `uv run ruff check tests/gates`。
- API：会话续期、/me CSRF、TOTP 重放、跨源登录测试。
- `pnpm run check`、`schema:check`、全部测试、golden、`check_docs`、
  `graph:check`。
