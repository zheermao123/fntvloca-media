# 飞牛影视正式 Release 记录

## v3.5.7（当前正式版）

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
