# UI 2.0 批次 J 实施计划（扫描结果汇总精简为三项）

> **基线：** v3.5.8 @ `e12e7ec`
> **目标版本：** 3.5.9
> **来源：** `docs/ui2/ISSUES_INVENTORY.md` §八 U16（2026-12-05 用户决定）
> **执行环境：** OpenCode（仓库根目录会话，遵循 AGENTS.md）
> **性质：** 实施计划——本文档不改动任何产品代码；由执行方按工作包实施

## 需求与边界

扫描完成后的汇总只显示 **新增 / 更新 / 移除** 三项，去掉"跳过"。

**只改显示，不改行为：**

| 保留不动 | 原因 |
|---|---|
| 后端过滤规则（sample / 花絮特典 / 无法解析片名的文件不入库） | 去掉会把非正片文件当成内容入库 |
| `library:scan-done` 回包中的 `skipped` 字段 | 日志与诊断需要（曾用它定位 `D:\【电影】\4K.mkv`） |
| 主进程 ingest 日志里的 `skipped=N` | 同上 |
| TMDB 刮削汇总里的"跳过"（成功/失败/跳过） | 含义不同（未搜到匹配），不在本次范围 |
| classic 界面 | 本就只显示三项（`resource/library/index.html` 扫描 toast 无"跳过"） |

---

## J-1：汇总格式（`src/renderer/pages/sources/sources.mapper.ts`）

`formatScanResult`（`:84-98`）的 `parts` 数组删除"跳过"一项：

```ts
// 改前（:88-93）
const parts = [
    `新增 ${result.added ?? 0}`,
    `更新 ${result.updated ?? 0}`,
    `移除 ${result.removed ?? 0}`,
    `跳过 ${result.skipped ?? 0}`,
];
// 改后
const parts = [
    `新增 ${result.added ?? 0}`,
    `更新 ${result.updated ?? 0}`,
    `移除 ${result.removed ?? 0}`,
];
```

- `ScanDoneDto.skipped?: number`（`:27`）类型字段**保留**（后端仍返回）
- "已清理失效源：…"后缀逻辑（`:94-96`）不变
- 该函数是唯一拼接点：库维护页扫描横幅、操作记录文案、媒体源页单源重扫提示全部自动生效，无需改 `TasksPage.tsx` / `SourcesPage.tsx`

## J-2：测试（`tests/ui2SourcesTasks.test.cjs:45-54`）

用例 `scan results format all outcomes` 的两处期望值改为三项，入参保留 `skipped` 以验证其被忽略：

| 行 | 改前期望 | 改后期望 |
|---|---|---|
| :48 | `'扫描完成：新增 2，更新 3，移除 1，跳过 4'` | `'扫描完成：新增 2，更新 3，移除 1'` |
| :52 | `'扫描完成：新增 0，更新 0，移除 1，跳过 0，已清理失效源：Old'` | `'扫描完成：新增 0，更新 0，移除 1，已清理失效源：Old'` |

- 建议用例名改为 `scan results format added, updated and removed only`
- 同文件 `:61,65` 的刮削汇总断言（"上次刮削：成功 8，失败 1，跳过 2"）**不改**
- 已核验：`scripts/` 下 E2E 脚本无扫描汇总"跳过"断言

## J-3：版本与记录

- `package.json` → `3.5.9`；`CHANGELOG.md` 新增条目（调整：扫描完成汇总仅显示新增、更新、移除）
- 建议提交：`feat(ui2): show only added/updated/removed in scan summary` + `docs(ui2): record batch J verification`（实施记录 `docs/ui2/BATCH_J_IMPLEMENTATION.md`）

## 验收标准

1. `formatScanResult` 任何输出都不含"跳过"（入参带 `skipped` 时同样不出现）
2. 实际界面：库维护页扫描完成横幅、操作记录中的扫描条目、媒体源页单源重扫提示均为"新增 X，更新 Y，移除 Z"（可带"已清理失效源"后缀）
3. 后端行为不变：`library:scan-done` 回包仍含 `skipped`；ingest 日志仍含 `skipped=N`；sample/花絮/无法解析文件仍不入库
4. 刮削汇总文案（成功/失败/跳过）不变
5. `npm test`、`renderer:typecheck`、`renderer:build` 全部通过

## 回滚

按提交 revert；纯展示变更，无数据与行为影响。

---

**计划结束。** 执行完成后交回复核：依据本验收标准出具复核报告并更新 `ISSUES_INVENTORY.md` §八 U16 处置列。
