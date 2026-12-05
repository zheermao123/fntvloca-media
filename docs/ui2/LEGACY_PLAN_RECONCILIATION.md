# 旧计划分析与处置（fntvloca_media.md / fntvloca_media_ios_ui.md）

- 分析日期：2026-12-05
- 当前基线：v3.5.9 → v3.6.0
- 计划来源：`docs/fntvloca_media.md`、`docs/fntvloca_media_ios_ui.md`
- 说明：两份计划位于被 `.gitignore` 忽略的 `docs/` 根目录，基线写的是 v3.2.9 / classic UI；以下按当前 React UI 2.0 架构逐项核对。

## 一、功能与性能计划（fntvloca_media.md）

| 计划项 | 当前状态 | 处置 |
|---|---|---|
| 1.1 离线源自动删除风险 | 已实现 | 根目录不可用不再 `removeSource`；回包 `offlineSources`；数据保留 |
| 1.2 分类 IPC 白名单 / once 监听泄漏 | 已实现 | `library:set-source-category` 与 `library:source-updated` 已在白名单；`once()` 触发后清理包装器 |
| 1.3 全局扫描遗漏 WebDAV | 已实现 | 默认扫描纳入 WebDAV；`autoScan: '0'` 可排除 |
| 1.4 `MAX_SEASONS=20` 截断 | 已实现 | 移除硬截断，仅过滤负季号 |
| 1.5 高频查询迁移 `invoke/handle` | 未执行 | 协议迁移范围大；当前 catalog 已用 requestId 防串线，其余通道保留 send/once |
| 2.1 扫描 I/O 降噪 | 部分实现 | 非视频黑名单 + 未知扩展 ≥1MB 才嗅探；并发工作池/进度推送未做 |
| 2.2 目录 N+1 查询 | 部分实现 | 批量读取季信息；watch/favorite 已是批量读取 |
| 2.3 入库事务与增量跳过 | 部分实现 | 未变更文件跳过 NFO/海报/upsert；未引入事务包装 |
| 2.4 刮削并发池 | 未执行 | 需要限流器、图片并发与取消信号，另行排期 |
| 2.5 分页与缩略图 | 部分实现 | 分页已存在；未做 WebP 缩略图缓存 |
| 3.1 剧集/季管理接口 | 未执行 | 需新增 IPC、preload 白名单与 UI |
| 3.2 任务取消/自动扫描 | 未执行 | 需主进程 AbortController 与配置项 |
| 3.3 设置/缓存/备份接口 | 未执行 | 需新增 IPC 与 UI |

## 二、iOS 风格 UI 重构计划（fntvloca_media_ios_ui.md）

> **状态更新（2026-12-05）**：经用户明确指示，本计划已**按原方案完整执行**（Batch L，M1–M4 全部落地），
> 不再是"未执行"。以下为当初的分析记录，保留作历史背景；执行结果见
> `docs/ui2/CLASSIC_UI_PLAN2_IMPLEMENTATION.md`。

原判断（历史）：

1. 计划目标是 `resource/library` classic 单页应用，而当前打包默认是 React UI 2.0；按原计划重构会重建 classic，而不是当前默认界面。
2. 计划中的 M1–M4 大部分能力已由 React UI 2.0 覆盖：双栏外壳、深浅主题、卡片网格/列表、详情页、源管理、设置中心、任务页、搜索与隐私门禁。
3. 计划要求纯 HTML/CSS/JS，无 React；与当前 React 组件体系、路由和状态管理冲突。
4. 计划基线 v3.2.9，未包含 v3.4–v3.5 的隐私、操作记录、刮削补刮与扫描隔离。

最终决策：完整执行 classic 重写（尊重用户指示）；React UI 2.0 仍为打包版默认壳，classic 在开发模式默认加载、打包版经 `FNTV_UI_SHELL=classic` 或回退时使用。

## 三、本次实际执行

- 版本：3.6.0
- 执行项：1.1、1.2、1.3、1.4；2.1/2.2/2.3 的安全子集；**计划二（iOS classic UI）M1–M4 已于 Batch L 完整执行**。
- 未执行项：1.5、2.1 并发/进度、2.3 事务、2.4、2.5 缩略图、3.x。
- 详细验证见 `BATCH_K_IMPLEMENTATION.md` 与 `CLASSIC_UI_PLAN2_IMPLEMENTATION.md`。
