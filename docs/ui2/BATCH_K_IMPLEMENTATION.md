# 批次 K：旧计划兼容子集实施记录

- 基线：v3.5.9
- 版本：3.6.0
- 来源：`docs/fntvloca_media.md`（兼容子集）；完整核对见 `LEGACY_PLAN_RECONCILIATION.md`

## 已实施

### 数据安全

- `scanSource`：本地源根目录不可用时不再自动删除源。
  - 保留条目、观看记录、收藏、skip 信息。
  - `library:scan-done` 新增 `offlineSources`。
  - `formatScanResult` 显示“离线源：…”。
- `preload.once()`：触发后立即从 `listenerWrappers` 删除，避免长会话泄漏。

### 扫描

- `selectScanTargets`：默认扫描纳入 WebDAV；`autoScan: '0'` 排除。
- `scanner.ts`：
  - 明确非视频扩展名直接跳过；
  - 未知扩展名仅对 ≥1MB 文件做魔数嗅探；
  - stat 前置，避免重复 I/O。
- `ingest.ts`：文件大小/mtime 未变化时跳过 NFO/海报读取与 upsert。
- `catalog.ts`：批量读取季信息，替换逐季 `getSeason`。
- `scraper.ts`：移除 `MAX_SEASONS=20` 硬截断。

## 测试

- `npm test`：305/305。
- `renderer:typecheck`、`renderer:build`：通过。
- 隐私 E2E：通过。
- `tests/rendererIsolation.test.cjs`：新增 `once()` 包装器清理断言。
- CI：run `47495375681` 成功；`FNMedia_3.6.0_win_x64.exe` 139,665,599 字节，SHA256 `566AC6A6CCD3A4B805B28C38B4AFECA1B8507963E2C6B3B95D4B1E01D7C3AE82`。
- 已安装 3.6.0；安装前备份 `C:\Users\Administrator\.fntv-backup-20261205-154806-pre360`。
- 打包版实测：库维护页扫描完成显示“新增 0，更新 0，移除 0”，版本 3.6.0，无“跳过”，无运行时异常。

## 未包含

- `ipcMain.handle` 全量迁移、扫描/刮削并发池、事务包装、缩略图、任务取消、自动扫描、数据备份、剧集季管理接口。
- iOS classic UI 重构未执行；当前默认为 React UI 2.0，详见 `LEGACY_PLAN_RECONCILIATION.md`。
