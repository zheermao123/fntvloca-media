# UI 2.0 批次 E 实施计划（冗余文案删除 + 隐私扫描范围隔离）

> **基线：** v3.5.7 @ `95fbeb2`
> **目标版本：** 3.5.8
> **来源：** `docs/ui2/ISSUES_INVENTORY.md` §八 **U14 + U15 + F18**
> **执行环境：** OpenCode（仓库根目录会话，遵循 AGENTS.md）
> **性质：** 实施计划——本文档不改动任何产品代码；由执行方按工作包顺序实施
> **合并原因：** 用户要求三个问题一起修复；F18 为**高**严重度隐私隔离缺陷，U14/U15 为文案精简，互不冲突

## 已确认决策

| 项 | 决策 |
|---|---|
| U14④ | 操作记录提示**整条删除**（2026-11-29 产品确认） |
| F18 方案 | **主进程按自身隐私状态（`isPrivacyUnlocked()`）过滤扫描目标**，不新增 IPC 参数、不改 preload 白名单。理由：主进程是隐私状态的唯一权威；classic 与 React 两个渲染端自动同时修复；避免 renderer 传参被伪造。备选方案（renderer 传 `scope` 参数）因需改协议且信任渲染端而弃用 |

---

## E-1：库维护页冗余文案删除（U14，4 处，`src/renderer/pages/tasks/TasksPage.tsx`）

| 编号 | 位置 | 当前 | 改为 |
|---|---|---|---|
| ① | :242 | `<p className="library-page__count">扫描与 TMDB 刮削（数据来自既有主进程任务）</p>` | 整行删除（页头仅保留 `<h2>库维护</h2>`） |
| ② | :269 | `重新扫描所有本地媒体源，添加新文件并清理失效条目。扫描不提供实时进度，完成后显示汇总。` | **以 E-3 的最终文案为准**：`重新扫描当前媒体库的全部源，添加新文件并清理失效条目。` |
| ③ | :314-316 | `{privacy.active ? (<p className="task-note">隐私模式：刮削不可用，仅保留媒体库扫描。</p>) : null}` | 整块删除（刮削卡隐藏逻辑由 `:282` 的 `!privacy.active` 控制，不变） |
| ④ | :325 | `<span className="task-history__hint">本次软件运行期间（关闭软件后清空）</span>` | 整元素删除（标题行只保留"操作记录"） |

## E-2：跨页面同类文案删除（U15，6 处）

| 编号 | 页面 | 位置 | 当前 | 改为 |
|---|---|---|---|---|
| A1 | 搜索面板 | `SearchPanel.tsx:104-106` | `<p className="search-panel__hint">按标题搜索（含剧集名），不支持按文件名搜索；结果最多 50 条，分类过滤基于媒体源内容类型。</p>` | 整块删除 |
| A2 | 搜索面板 | `SearchPanel.tsx:111` | `最近搜索（仅本次弹层）` | `最近搜索` |
| A3 | 首页 | `HomeHeader.tsx:19` | `<p className="home-header__hint">浏览本地媒体库，查看最近播放或最近入库的内容。</p>` | 整行删除 |
| A4 | 设置 | `SettingsPage.tsx:144` | `<p className="settings-page__subtitle">外观、刮削、隐私、播放与网络选项。</p>` | 整行删除 |
| A5 | 设置·外观 | `SettingsPage.tsx:152` | `<p className="settings-card__hint">主题选择会立即生效，并在下次启动时保留。</p>` | 整行删除 |
| A6 | 手动匹配弹窗 | `DetailScrapeActions.tsx:166` | `<p className="detail-match__hint">输入关键词并搜索，选择正确的 TMDB 条目。</p>` | 整行删除 |

**明确保留（有信息价值）：** API Key 安全说明（`SettingsPage:170`）、"剧集匹配会影响整部剧"（`DetailScrapeActions:115`）、隐私源新增说明（`AddSourceDialog:168`）、源地址隐藏说明（`SourcesPage:253`）、隐私密码状态分支（`SettingsPage:204-209`）、空状态引导、数据行。

## E-3：隐私扫描范围隔离（F18，高）

### 根因回顾

`library:scan` 无 `sourceId` 时，`runScan`（`src/main/handlers/plugins/library.ts:145-177`）目标是**全部本地源**（公开 + 隐私），且扫描路径（`:88-177`）没有任何隐私门禁——`isPrivacyUnlocked` 在其余 9 处读取/播放路径均有。后果：① 汇总数字双向混入（公开模式"新增 3"实为隐私源）；② **隐私源名称泄露**——`scanSource`（`:101`）在文件夹缺失时返回源名，`runScan`（`:161-168`）把最多 5 个源名放入回包 `removedSources`，渲染层直接显示"已清理失效源：…"（`sources.mapper.ts:94-95`）。

### 改动点

**1. 新增纯函数模块 `src/modules/library/scanScope.ts`**（可单测，不依赖 electron）：

```ts
export type ScanScopeInput = {
    sources: SourceConfig[];
    sourceId?: string;
    privacyUnlocked: boolean;
};
export type ScanScopeResult = { sourceIds: string[]; scope: 'public' | 'private' } | { error: string };

export function selectScanTargets(input: ScanScopeInput): ScanScopeResult;
```

规则：
1. **指定 `sourceId`**：源不存在 → `{ error: '媒体源不存在' }`；源为隐私源且 `!privacyUnlocked` → `{ error: '需要解锁隐私模式' }`（纵深防御，封堵锁定态扫描隐藏源）；否则返回该源
2. **未指定**：`privacyUnlocked === true` → 仅隐私本地源；`false` → 仅公开本地源。保持现状约束：默认全扫只含 `type === 'local'`（WebDAV 不在默认范围）
3. `scope` 字段仅用于日志与回包诊断，不含任何源名/路径

**2. 修改 `src/main/handlers/plugins/library.ts` `runScan`（:145-177）：**
- `:149-151` 的目标计算替换为 `selectScanTargets({ sources: store.listSources(), sourceId, privacyUnlocked: isPrivacyUnlocked() })`
- 返回 `{ error }` 时直接 `reply(event, 'library:scan-done', { error })` 并 `return`
- 开扫前记录一行日志：`[library] scan scope=${scope} targets=${sourceIds.length}`
- `removedSources` 机制不改——范围过滤后天然只含当前范围的源名

**3. 不改动：** IPC channel 名与 payload 结构（`{ sourceId? }`）、preload 白名单、`scanSource`/`ingest` 逻辑、classic UI 文件（`resource/library/index.html`，其 `startScan()` 无参调用自动受主进程过滤保护）、数据库 schema。

**4. 文案联动：** 见 E-1 ②（"重新扫描当前媒体库的全部源…"）。

### 测试

- **新增 `tests/scanScope.test.cjs`**（遵循 `node --test tests/*.test.cjs` glob）：
  1. 锁定 + 无 sourceId → 仅公开本地源
  2. 解锁 + 无 sourceId → 仅隐私本地源
  3. 锁定 + 指定隐私源 → `error: '需要解锁隐私模式'`
  4. 解锁 + 指定隐私源 → 返回该源
  5. WebDAV 源不出现在默认范围（保持现状）
  6. sourceId 不存在 → error
- **隐私 E2E 追加**（`scripts/ui2-privacy-e2e.cjs`，隔离数据目录）：
  1. 锁定态全量扫描：ingest 只覆盖公开源，汇总不含隐私源新增
  2. 解锁态全量扫描：只覆盖隐私源
  3. 锁定态下删除隐私源文件夹后扫描：界面提示与回包均不出现隐私源名
- 现有套件回归：`npm test` 全绿

### 文档

- `docs/ui2/integration/PRIVACY_PARITY.md`：增补"扫描范围按隐私态隔离"条目
- `docs/ui2/CONTRACT_NOTES.md`：增补扫描范围规则（主进程权威，不信任渲染端传参）

## E-4：版本与记录

- `package.json` → `3.5.8`；`CHANGELOG.md`：
  - **修复（隐私）**：库维护与媒体源页的扫描按当前隐私状态限定范围——公开模式不再扫描或统计隐私源，隐私模式不再扫描公开源；公开界面不再出现隐私源名称
  - **调整**：精简库维护、搜索、首页、设置与手动匹配弹窗的说明文案
- 建议提交切分：
  1. `fix(library): scope library scan by privacy state`
  2. `test(ui2): cover scan scope and privacy scan isolation`
  3. `feat(ui2): trim redundant copy across pages`
  4. `docs(ui2): record batch E verification`（实施记录 `docs/ui2/BATCH_E_IMPLEMENTATION.md`）
- 安装验证：安装前备份 `~/.fntv`；真实库核对——隐私模式扫描"跳过 0"（不再混入公开源的 `4K.mkv`），公开模式扫描"新增 0"（隐私源新增不再出现）

## 验收标准

1. **文案**：U14 的 4 处与 U15 的 6 处不再出现——`git grep -n "扫描不提供实时进度\|数据来自既有主进程任务\|隐私模式：刮削不可用\|本次软件运行期间\|不支持按文件名搜索\|仅本次弹层\|浏览本地媒体库\|外观、刮削、隐私、播放与网络选项\|主题选择会立即生效\|输入关键词并搜索" -- src/renderer` 零命中
2. **范围隔离**（隔离数据目录实测）：锁定态"开始扫描"只产生公开源的 ingest 行；解锁态只产生隐私源的 ingest 行；汇总数字与范围一致
3. **名称不泄露**：锁定态下隐私源文件夹缺失并触发自动清理时，`library:scan-done` 回包与界面提示均不含隐私源名
4. **纵深防御**：锁定态对隐私源发起指定源扫描 → 返回"需要解锁隐私模式"
5. **classic 回归**：`FNTV_UI_SHELL=classic` 下扫描同样受范围隔离（未改 classic 代码）
6. `npm test`（含新增 `scanScope` 用例）、`renderer:typecheck`、`renderer:build`、隐私 E2E 全部通过
7. 无 IPC channel、preload 白名单、数据库 schema 变更；页面布局无异常

## 风险与说明

- 范围隔离后，**公开模式不再自动发现隐私源的新文件**——符合"隐私源仅在隐私模式可见/可操作"的既有语义；隐私源需进入隐私模式扫描
- 主进程 `isPrivacyUnlocked()` 与渲染层 `privacy.active` 的一致性：退出隐私模式即 `library:privacy-lock`（`PrivacyStateProvider` lock 流程），两者同步；实施时核对不存在"已解锁但处于公开视图"的状态
- **回滚注意**：revert E-3 会恢复隐私隔离缺口，回滚决策须维护者确认

## 回滚

按提交分别 revert；无数据迁移、无 schema 变更。

---

**计划结束。** 执行完成后交回复核：依据本验收标准出具复核报告并更新 `ISSUES_INVENTORY.md` §八 U14/U15/F18 处置列。
