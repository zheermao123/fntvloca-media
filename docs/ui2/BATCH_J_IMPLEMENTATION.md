# 批次 J：扫描汇总精简为三项

- 基线：v3.5.8 @ `e12e7ec`
- 版本：3.5.9
- 来源：`docs/ui2/BATCH_J_IMPLEMENTATION_PLAN.md` / `ISSUES_INVENTORY.md` §八（U16）

## 改动

- `src/renderer/pages/sources/sources.mapper.ts`
  - `formatScanResult` 的 `parts` 删除“跳过”一项。
  - 保留 `ScanDoneDto.skipped?: number` 类型字段。
  - 保留“已清理失效源：…”后缀逻辑。
- `tests/ui2SourcesTasks.test.cjs`
  - 用例改名为 `scan results format added, updated and removed only`。
  - 两处期望值改为三项；入参继续带 `skipped`，验证其被忽略。
  - 刮削汇总（成功/失败/跳过）断言未改。

## 不改动

- 后端 sample / 花絮特典 / 无法解析片名的过滤规则。
- `library:scan-done` 回包中的 `skipped` 字段。
- 主进程 ingest 日志中的 `skipped=N`。
- TMDB 刮削汇总里的“跳过”。
- classic 界面扫描提示。

## 验证

- `npm test`：302/302。
- `renderer:typecheck`、`renderer:build`：通过。
- `formatScanResult` 输出不再包含“跳过”；刮削汇总仍包含“跳过”。
- CI：run `47488240543` 成功；`FNMedia_3.5.9_win_x64.exe` 139,665,248 字节，SHA256 `D9ED42CE3DEC259A72DD36AB55A5E73271FF4219DAE10C9D165E40CFCFB5A71D`。
- 已安装 3.5.9；安装前备份 `C:\Users\Administrator\.fntv-backup-20261205-142344-pre359`。
- 打包版实测：库维护页点击“开始扫描”，操作记录显示“扫描完成：新增 1，更新 0，移除 0”，不含“跳过”；无运行时异常。
