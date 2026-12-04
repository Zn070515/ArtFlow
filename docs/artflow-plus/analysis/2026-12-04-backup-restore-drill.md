# 2026-12-04 本地备份 / 恢复演练

- **Status**: drill passed（本地开发库）
- **Date**: 2026-12-04
- **Environment**: Windows 11 + Docker Desktop；容器 `artflow-plus-postgres`（PostgreSQL 18.6）
- **Source DB**: `artflow_plus`（开发库，含演示数据）
- **Restore DB**: `artflow_restore_drill`（临时，演练后删除）

## 目的

验证当前备份命令能把 schema 与数据完整恢复到空库，并记录可复现步骤。不是生产
RTO/RPO 承诺，也不替代生产备份演练。

## 步骤

```powershell
docker exec artflow-plus-postgres pg_dump -U artflow -d artflow_plus -Fc -f /tmp/artflow-drill.dump
docker exec artflow-plus-postgres psql -U artflow -d postgres -c "drop database if exists artflow_restore_drill"
docker exec artflow-plus-postgres psql -U artflow -d postgres -c "create database artflow_restore_drill"
docker exec artflow-plus-postgres pg_restore -U artflow -d artflow_restore_drill --no-owner /tmp/artflow-drill.dump
```

## 结果

| 项目 | 源库 | 恢复库 |
| --- | ---: | ---: |
| `public` schema 表数 | 72 | 72 |
| `activity` 行数 | 15 | 15 |
| `registration` 行数 | 25 | 25 |
| `outbox` 行数 | 35 | 35 |

- `pg_dump` 退出码 0；`pg_restore` 退出码 0。
- 恢复后未启动 API；只验证 schema 与数据计数。
- 演练库与 dump 文件已删除。

## 未覆盖

- 生产数据规模与耗时（RTO）；本次是开发库。
- 媒体卷、归档包、S3 对象与数据库的一致性。
- PITR / WAL 恢复（见 `docs/artflow-plus/backup-restore.md`）。
- 恢复后应用冒烟：登录、报名、Live、导出、归档。

## 后续

1. 在 staging 用生产规模快照复测，记录 dump/restore 耗时与 RTO。
2. 恢复后跑一组冒烟：`/healthz`、登录、活动列表、报名、导出、归档下载。
3. 把媒体/归档对象的备份与数据库恢复放在同一次演练里，验证引用完整性。
