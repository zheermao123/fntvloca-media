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

- `npm test`：304/304。
- `tests/scanScope.test.cjs`：新增 WebDAV 纳入与 `autoScan=0` 用例。
- `tests/libraryScanner.test.cjs`：更新魔数嗅探用例为 ≥1MB；新增非视频/小文件跳过用例。
- `tests/ui2SourcesTasks.test.cjs`：新增离线源汇总断言。
- 隐私 E2E：通过。

## 未包含

- `ipcMain.handle` 全量迁移、扫描/刮削并发池、事务包装、缩略图、任务取消、自动扫描、数据备份、剧集季管理接口。
- iOS classic UI 重构未执行；当前默认为 React UI 2.0，详见核对文档。

## 打包验证

待 CI 构建与安装验证补充。
