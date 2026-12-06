# 飞牛影视正式 Release 记录

## v3.6.5（当前正式版）

- 发布日期：2026-12-06
- Release：`https://github.com/zheermao123/fntvloca-media/releases/tag/v3.6.5`
- Tag：`v3.6.5` → release 分支 merge commit `be7fa6f1`（workflow 自动打标）
- PR：`#11`（`chore/release-3-6-5` → `release`：下拉菜单修复 + 版本号 + CHANGELOG）
- 发布 CI：
  - 构建 run `47594911891`（Windows/macOS/Linux 三平台构建与冒烟全部成功）
  - 发布 run `47595202154`（`workflow_dispatch` `publish=true`，经 `environment: release` 审批后创建正式 Release）
- 发布内容：修复自 v3.6.2 起下拉菜单被工具栏容器裁剪导致「全部 / 最近添加」及弹窗内下拉点击无反应的问题（列表挂载到页面根节点并按触发按钮定位），见 `CHANGELOG.md` v3.6.5。

### 资产

| 平台 | 文件 | 大小 |
|---|---|---:|
| Windows x64 | `FNMedia_3.6.5_win_x64.exe` | 139,683,614 |
| macOS arm64 | `FNMedia_3.6.5_mac_arm64.dmg` | 139,738,740 |
| macOS x64 | `FNMedia_3.6.5_mac_x64.dmg` | 144,915,382 |
| Linux arm64 | `FNMedia_3.6.5_linux_arm64.AppImage` | 139,230,697 |
| Linux x86_64 | `FNMedia_3.6.5_linux_x86_64.AppImage` | 139,440,085 |

Windows x64 SHA256（发布资产实测）：`EDE430B2105AA4816C077EC4A8CE80498C4C1D78C67975ED32C744E87D3C9991`

## v3.6.4（历史正式版）

- 发布日期：2026-12-05
- Release：`https://github.com/zheermao123/fntvloca-media/releases/tag/v3.6.4`
- Tag：`v3.6.4` → release 分支 merge commit（workflow 自动打标）
- PR：`#8`（v3.6.4 全量内容同步）、`#10`（release 冒烟断言修正：default-classic + React 显式 opt-in）
- 发布 CI：
  - 构建 run `47526429059`（Windows/macOS/Linux 三平台构建与冒烟全部成功）
  - 发布 run `47526799137`（`workflow_dispatch` `publish=true`，正式 Release 创建成功）
- 已知问题：工具栏「全部 / 最近添加」及弹窗内自定义下拉被容器裁剪、点击无反应（自 v3.6.2 起），已在 **v3.6.5** 修复。
- 发布内容：classic（iOS 风格重写版）为默认页面、三端统一红绿灯与 Apple 控件、隐私库加固（修改密码 / 自动上锁 / 后端门禁 / 重置绕过移除）、隐私库上下文视图修复、继续观看独立视图、刮削引擎并发与取消、扫描并发与取消、存储事务与联合索引、打包版 Proxy 绝对路径修复等，见 `CHANGELOG.md` v3.6.4–v3.5.8。

### 资产

| 平台 | 文件 | 大小 |
|---|---|---:|
| Windows x64 | `FNMedia_3.6.4_win_x64.exe` | 139,682,515 |
| macOS arm64 | `FNMedia_3.6.4_mac_arm64.dmg` | 139,738,137 |
| macOS x64 | `FNMedia_3.6.4_mac_x64.dmg` | 144,914,617 |
| Linux arm64 | `FNMedia_3.6.4_linux_arm64.AppImage` | 139,230,815 |
| Linux x86_64 | `FNMedia_3.6.4_linux_x86_64.AppImage` | 139,440,138 |

Windows x64 SHA256（发布资产实测）：`47B1909B86B142A083CFBD5D5ECFD0BED950F7FD3B03A43E80E4F7EAA1DC9EE6`

## v3.5.7（历史正式版）

- 发布日期：2026-11-28
- Release：`https://github.com/zheermao123/fntvloca-media/releases/tag/v3.5.7`
- Tag：`v3.5.7` → `4cab863c78a724a118ef67e8d3d05a249e1f8032`（release merge commit）
- PR：`#6`（`release-3.5.7` → `release`）
- 发布 CI：run `46107910182`（Windows/macOS/Linux 构建与 Release Job 全部成功）
- 发布内容：UI 2.0 功能补齐、操作记录、刮削/补刮修复、日志路径修复等，见 `CHANGELOG.md`。

### 资产

| 平台 | 文件 | 大小 |
|---|---|---:|
| Windows x64 | `FNMedia_3.5.7_win_x64.exe` | 139,665,048 |
| macOS arm64 | `FNMedia_3.5.7_mac_arm64.dmg` | 139,663,293 |
| macOS x64 | `FNMedia_3.5.7_mac_x64.dmg` | 144,865,030 |
| Linux arm64 | `FNMedia_3.5.7_linux_arm64.AppImage` | 139,202,132 |
| Linux x86_64 | `FNMedia_3.5.7_linux_x86_64.AppImage` | 139,411,512 |

Windows x64 SHA256：`04B49E07232562509807B599CDEE6DEB1E084F445DF900247C93C799EED32BCE`

证据：`evidence/v3.5.7-final-run.json`。

## v3.3.0（历史正式版）

- Release：`https://github.com/zheermao123/fntvloca-media/releases/tag/v3.3.0`
- Tag 指向：`1a40e8d`
- Windows x64 SHA256：`5C733306A54F696A5AC80E8BB120BC04CF479DB29F18D284826EB3406873E025`
- 详细门禁记录：`FORMAL_RELEASE_GATE_REPORT.md`

## 说明

- macOS/Linux 正式资产已完成 CI 构建与上传，但未进行实机运行验收。
- 测试构建与预览构建不列入正式 Release 记录；其 CI run 与哈希见对应批次文档。

## 测试构建备忘（非正式 Release）

### 3.6.4（Batch O：三端视觉统一）
- 日期：2026-12-05 · 分支：`feature/unified-chrome`（`3d55799`，已合入 `ui2-integration`/`main`）
- 内容：全平台统一红绿灯窗口栏（Windows/Linux 自绘 12px 三圆点于标题栏最左，悬停 × − +，绑定 close/min/max；macOS 原生红绿灯 + 相同 78px 左边距，无双份）；全局无原生 `<select>`、6px 极细圆角滚动条、字体栈补 `SF Pro Text`、浅色 Apple 状态色（#34c759/#ff3b30/#ff9f0a）；「刮削」Apple 蓝主按钮、「全部影片」区块标题 + 计数胶囊、浅色无海报占位细边框渐变。
- 验证：`npm test` 321/321；CDP 验收——三圆点颜色 `#ff5f57/#febc2e/#28c840` 精确匹配、左缘 12px、悬停图标显示、旧 `— □ ×` 移除、`select` 数量 0、最大化/还原绑定有效（1400→2560→1400）、浅色占位边框 `rgba(60,60,67,0.1) 1px` + 渐变、控制台 0 报错；双主题截图目视复核。
- Windows x64：`FNMedia_3.6.4_win_x64.exe` SHA256 `380111CC4B3F1B98BF921470A21F87D7E68B148F598A61B5FA1943B0DDD3B13E`

### 3.6.3（Batch N：性能与功能补齐）
- 日期：2026-12-05 · 分支：`feature/perf-batch-n`（`853933b`+修复 `47e48b0`/`b4c9131`/`74fd5a6`，已合入 `ui2-integration`/`main`）
- 内容：刮削去重延迟 + 图片并发池（默认 4 路）+ AbortSignal；扫描目录级并发池（默认 6）+ 取消；`runInTransaction`（SQLite `BEGIN IMMEDIATE`/回滚/可重入；JSON 防抖合并）+ 联合索引 `idx_items_source_kind`/`idx_shows_source` + 单事务入库；`library-scan-progress`（200ms 节流）、`library:scan-cancel`/`library:scrape-cancel`（AbortController + 状态锁复位）、`library:set-season-watched`（隐私门禁 + 事务批量）、preload `INVOKE_CHANNELS` + `ipcMain.handle`（catalog/show/item/continue 与 send/on 并存）。
- 验证：`npm run compile` ✅；`npm test` **321/321**（16 项新增：并发扫描一致性/中止、事务提交/回滚/重入/JSON 防抖、刮削延迟去重/图片池上限/运行中取消/预中止零网络、IPC 白名单隔离）；打包实例 CDP 冒烟——扫描进度推送与取消链路、`invoke('library:show'|'library:catalog'|'library:continue')` 全通、未白名单 invoke 正确拒绝、页面 112 卡无回归、控制台 0 报错。
- Windows x64：`FNMedia_3.6.3_win_x64.exe` SHA256 `B2A1E75C7968693F425AE412F0E2F0E653F25AD9EDD79A9B52769F8D54FAB41F`
- 已知边界：WebDAV 在途扫描暂不支持中止（本地扫描器支持 signal），取消在当前源完成后于下一源边界生效；活动卡收起时同步复位取消按钮。

### 3.6.2（Batch M：视觉集中纠偏）
- 日期：2026-12-05 · 分支：`feature/ui-visual-polish`（`730e474`，已合入 `ui2-integration`/`main`）
- 内容：顶部三层结构（独立 38px 标题栏 / 内容区大标题 / 单行 34px 胶囊工具栏，移除与侧边栏重复控件）；继续观看卡 258px + 渐变遮罩 + 右下角磨砂播放钮 + 隐藏滚动条；海报卡单枚右上角标、收藏星标悬停显隐、50px 磨砂播放钮；统一 28px 玻璃与 Apple 色板间距。
- 验证：`npm test` 305/305；CDP 双分辨率（1280×800、1024×720）自检全绿——顶栏无溢出无折行（`toolbarOverflow:false`、无 >34px 控件）、搜索框 340px 完整可读、继续观看无中央遮脸钮（右下角 34px）、横向滚动条高度 0、每卡角标 ≤1、未收藏星标 opacity 0（悬停 1）、播放钮悬停白底黑三角；控制台 0 报错；截图目视复核通过。
- Windows x64：`FNMedia_3.6.2_win_x64.exe` SHA256 `E1C4C38F494FDDFDC7E145087AD6D0C9ACD35EBF53D1E2294FC468310B2F4039`
- 备注：`release` 分支受 GitHub 保护（`build-and-test` PR 门禁），v3.6.2 将随下次正式发版经 PR 流程进入 `release`；当前 `release` 停留在已对齐的 v3.6.1 内容（`18a9ace`）。

### 3.6.1（Batch L：iOS 风格 classic UI 重写 + 默认壳切换）
- 日期：2026-12-05 · 分支：`release-3.5.7`
- 内容：计划二 M1–M4 完整执行；classic 恢复为全环境默认页面（`FNTV_UI_SHELL=react` 显式 opt-in）；preload `titlebar` 插件兼容新 `#toolbar`。
- 验证：`npm test` 305/305；打包 NSIS 安装实例 CDP 冒烟 0 报错（112 卡片/详情/源管理/设置/右键/隐私）。
- Windows x64：`FNMedia_3.6.1_win_x64.exe` SHA256 `31B452356880B4C1F91FACAB87064DF4ADAC0FEA305F6FB64CD8F0FB7AD38D6A`
- 记录：`docs/ui2/CLASSIC_UI_PLAN2_IMPLEMENTATION.md`
