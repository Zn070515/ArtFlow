# ADR-0047: 通知消费与存储回收的可靠性修订

- **Status**: accepted
- **Date**: 2026-12-02

## 背景

全平台审核在 ADR-0045 的邮件消费者上发现四个问题：两个 worker 副本会同时
读到同一批 `pending` 行并各自发送；按自增 id 推进的 cursor 在并发事务提交
乱序时会永久跳过较小 id 的事件；每个事件最多 500 位收件人，其余被静默丢弃；
归档包每次下载（包括 Range）都完整重算 SHA-256。另有封面替换不回收旧对象，
以及高级 Definition JSON 的顶层结构仍可把编译异常变成 HTTP 500。

## 决策

1. **投递领取**：`notification_delivery` 增加 `claim_token/claimed_at`。worker
   用一条 `UPDATE ... FROM (SELECT ... FOR UPDATE SKIP LOCKED)` 原子领取，
   领取租约 10 分钟；`mark sent/failed` 必须携带同一 token，租约过期后的旧
   worker 写回会被忽略。
2. **游标安全**：事件只有在 `occurred_at` 早于“当前时间 − settle”时才消费，
   默认 settle 120 秒；遇到第一个过新事件就停止，不把 cursor 推过它。残留
   风险被限制在“事件时间戳到提交之间的延迟超过 settle”这一窗口。
3. **收件人上限**：删除每事件 500 人的静默截断；写库按 500 行分块，单次扫描
   预算 5,000 行，单个超大事件仍然完整处理。cursor 只推进到已完整处理的
   事件。
4. **归档下载**：新增 `statArchiveFile` 只读元数据；HTTP Range 先 stat 再取
   部分字节，跳过全量 SHA-256。大小每次校验；无 Range 的完整下载仍在发送
   字节前校验 SHA-256。
5. **封面回收**：替换封面时在同一个事务把旧 `storage_key` 写入
   `activity_cover_orphan`；worker 每 5 分钟清理超过 1 小时的条目，删除成功
   才移除队列行，失败记录 `attempts/last_error` 留待下次。API/worker 都必须
   能访问媒体存储（compose 与 k8s base 已补挂载，HA overlay 移除本地卷）。
6. **定义边界**：活动编译器校验 package / manifest / capabilities / bindings
   的运行时形状；任何 capability 编译器抛出的异常都转为
   `CAPABILITY_COMPILER_EXCEPTION` CompileIssue，不再冒泡成 500。

## 后果

- 邮件是“至少一次”：正常双副本并发不会重复，但 worker 在发信成功后、写回
  前崩溃仍可能重发。
- 通知最多延迟约 2 分钟；这是换取 cursor 不跳事件的代价。
- Range 下载不再检测“大小相同但内容被篡改”的存储损坏；完整下载仍会检测。
  归档对象在封包后不可变，大小校验与对象存储校验和是主要防线。
- 封面旧对象在替换后至少保留 1 小时，避免已读到旧行的并发请求拿到空文件。
- 编译期异常被降级为 issue，便于 Studio 展示；应继续逐个修复 capability
  编译器的形状校验，而不是依赖该兜底。

## 验证

- runtime 新增：双 worker 并发只领取一次；未提交事件不会被 cursor 跳过；
  501 位收件人全部入队；封面替换入队并在保留期后删除；Range 读取不再打开
  全量流；活动编译器对 null/畸形 package、manifest、capabilities 与
  capability 异常返回 issue。
- `pnpm run check`、`schema:check`（迁移 0045/0046）、结构门禁、golden、
  `check_docs`、`graph:check` 为验收门禁。
