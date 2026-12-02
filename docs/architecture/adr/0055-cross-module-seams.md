# ADR-0055: 跨模块语义用契约清单 + 可执行证据约束

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

`16714eca` 的审计指出三类结构门禁无法发现的问题：

1. Outbox 自增 ID 是分配顺序，不是提交顺序；增量读取、实时主题序号和投影都
   可能永久跳过迟提交的低 ID 事件。
2. 命令 Receipt 命中时直接返回缓存响应，Handler 内的权限检查被跳过；撤权后
   同一 actor 仍可重放旧的受限响应。
3. 实时心跳的 `void connection.refreshActor()` 没有捕获数据库异常；
   Node 24 的未处理拒绝可能终止 API 进程。

结构 lint 只能证明代码模式，不能证明事务提交顺序、撤权后的授权或故障隔离。

## 决策

1. **提交顺序**：`appendEvent` 在插入前取 **activity 级** advisory transaction
   lock（不是 `activity:mode`）。活动级事件流和实时 head 合并所有 mode；若只按
   mode 加锁，不同 mode 的事务仍可能以不同于 id 的顺序提交，使活动级游标跳过
   迟提交事件。activity 级锁使同一活动的 id 顺序等于提交顺序；Relay 仍按
   `(activity, mode)` 逐个分区、按 id 应用。全局邮件流跨活动，保留 settle
   window + reconcile。
2. **重放授权**：所有在 Handler 内检查权限的命令，在 `executeCommand` 之前
   再执行一次同样的当前权限检查。Receipt 命中时先过这个检查，再返回缓存
   响应；首次执行时重复检查是无害的。门禁
   `test_command_replay_rechecks_authorization` 扫描所有 `executeCommand`
   调用，禁止「只有 Handler 内有权限检查」。
3. **实时故障隔离**：`refreshActor` 捕获 Session 重验和订阅重授权异常，记录
   日志并以 1011 关闭该连接（fail closed）；`message` 处理与心跳定时器都加
   最终 catch。数据库短暂不可用不会升级为 API 进程退出。
4. **跨模块 Seam Contract**：`docs/artflow-plus/seam-contracts.json` 为每条
   跨模块链路声明 producer、consumer、不变量、覆盖的入口和至少一个可执行
   测试证据。`tests/gates/test_plus_seam_contracts.py` 校验：
   - 声明字段完整、路径存在、证据字符串仍在测试文件中；
   - 每个实时 namespace 都已声明；
   - worker 调用的每个消费者（Relay、邮件、三类 sweep）都已声明；
   - 邮件 reconcile 入口属于契约。
   结构门禁是「声明完整性」；被引用的测试才是「运行时语义」的证明。

## 后果

- 同一活动所有 mode 的命令在 append 处串行，换取了活动级游标与实时 head 的
  提交安全；这是有意的吞吐换正确性。
- 新命令若只在 Handler 内检查权限，会直接让结构门禁失败。
- 新的实时 namespace 或 worker 消费者必须更新 seam 清单并给出测试证据，
  否则 Gates 失败。
- 结构门禁仍不能证明全部并发时序；seam 清单不能代替故障注入与集成测试，
  它只保证每条已知链路都有可执行证据。

## 验证

- db：106 项（含 Outbox 分区锁串行化）；runtime：298 项（含重放撤权、
  封面补偿失败保留 intent）。
- realtime：22 项（含数据库故障关闭、权限移除、Session 撤销）。
- `tests/gates`：58 项；`ruff`；`schema:check`；golden；`check_docs`；
  `graph:check`。
