# 计划二《fntvloca_media_ios_ui.md》完整执行记录（Batch L）

> 日期：2026-12-05 · 分支：`release-3.5.7` · 版本：3.6.0（测试构建）
> 执行范围：`docs/fntvloca_media_ios_ui.md` 全部四个里程碑（M1–M4），不做兼容子集降级。

## 一、决策与边界

- 按用户明确指示，**完整执行计划二原方案**：以 iOS / Apple TV+ / Infuse 风格预览为基准，重写 classic 媒体库 UI（`resource/library/`），零框架依赖，纯 HTML/CSS/JS。
- **classic（iOS 风格重写版）恢复为全环境默认页面**（用户明确表态：写计划的目的就是更新页面）。React UI 2.0 改为显式 opt-in：`FNTV_UI_SHELL=react`（打包版加载构建产物；开发版可用 `FNTV_UI2_DEV_URL` 连 Vite）。改动位于 `src/main/common/uiShell.ts`，测试同步更新。
- 计划三（主进程/Preload 配套）中 `mainwin.ts` 的 macOS `titleBarStyle: 'hiddenInset' + trafficLightPosition {x:14,y:14}` 经核对已存在，无需重复改动。

## 二、文件结构（M1 目录重构）

```text
resource/library/
├── index.html              # 精简 DOM 骨架 + 收紧 CSP（script-src 'self'，无内联脚本）
├── styles/
│   ├── tokens.css          # 深色(默认)/浅色/隐私模式 CSS 变量、Apple 圆角体系、毛玻璃参数
│   ├── layout.css          # 弹性双栏布局、可折叠侧边栏、窗口控制、骨架屏、活动卡
│   ├── components.css      # 卡片、继续观看 16:9 行、UI Menu 下拉、右键菜单、设置分组、胶囊开关
│   └── modals.css          # 详情 Sheet、源管理/设置弹窗、单集卡、手动匹配抽屉
└── scripts/
    ├── ipc.js              # window.electronAPI 封装 + 按 reply 通道串行化队列（防 once 串包）
    ├── state.js            # 单一状态源 + 外观偏好（localStorage + 主进程 uiPreferences 双写）
    ├── uiMenu.js           # iOS UIMenu 毛玻璃下拉组件（替代原生 select）
    ├── catalogView.js      # 继续观看/海报网格/Inset 列表/骨架屏/局部收藏更新/侧边栏计数
    ├── historyView.js      # 观看历史（library:history）
    ├── detailModal.js      # 沉浸式详情 Sheet、多季 Segmented、单集卡、手动匹配抽屉
    ├── sourcesModal.js     # 源管理（连通性探测、离线保护徽标、WebDAV 测试、二次确认移除）
    ├── settingsModal.js    # 4-Tab 设置中心 + 自定义确认弹窗（无原生 confirm）
    ├── contextMenu.js      # 卡片/列表行右键毛玻璃菜单
    ├── taskCard.js         # 侧边栏底部 Live Activity 进度卡（能力探测）
    └── main.js             # 事件初始化、快捷键、隐私模式、窗口控制、入口编排
```

## 三、主进程 / Preload 配套（计划三）

| 文件 | 改动 |
| --- | --- |
| `src/modules/fn_config/config.ts` | 新增 `uiPreferences`（theme / posterSize / sidebarCollapsed）与 `getUiPreferences` / `setUiPreferences` |
| `src/main/handlers/plugins/library.ts` | 新增 `library:ui-prefs-get/set`（reply `library:ui-prefs-info`）、`library:open-in-folder`（`shell.showItemInFolder`，隐私源门禁校验后放行） |
| `src/preload/index.ts` | SEND 白名单补 `library:ui-prefs-get/set`、`library:open-in-folder`；RECEIVE 白名单补 `library:ui-prefs-info`、`library:open-folder-done`；暴露只读 `platform`（计划三要求，已在位） |

## 四、M1–M4 逐项落实

### M1 基础框架 / 标题栏 / P0
- 拆分 tokens/layout，纵向弹性布局消除底部裁切；跨平台标题栏：macOS 交通灯安全区（`body.platform-mac`），Windows/Linux 右侧最小化/最大化/关闭胶囊按钮（`window-minimize/maximize/close`）。
- 可折叠毛玻璃侧边栏（236px↔72px）：Logo + iOS Segmented（媒体库/隐私库）、分类导航与个人视图**实时计数徽标**（`library:catalog` total 查询：全部/电影/剧集/动漫/其他/收藏）、观看历史、底部源管理/设置入口与版本号。
- 顶部单行毛玻璃工具栏：胶囊搜索（清空按钮 + Ctrl/Cmd+K 提示）、**4 个 UIMenu 毛玻璃下拉**（观看/收藏/排序/海报尺寸）、网格/列表切换、深浅色切换（持久化 + 主进程双写）、扫描/刮削胶囊按钮。

### M2 内容区 / 卡片系统
- Apple TV+ 风格 **16:9 继续观看横滑行**：左右滚动箭头、磨砂圆播放按钮、剩余时长、白色底部进度条。
- 2:3 海报网格卡片：极简角标（季/全 N 集/清晰度/已看完绿勾）、悬停放大、收藏星标、底部进度条、无海报优雅降级。
- Inset Grouped 列表视图（圆角卡片容器 + 迷你海报缩略图）。
- 脉冲**骨架屏**；收藏点击**局部更新卡片 DOM**（仅收藏筛选视图才整页刷新）；`ipc.js` 请求序号 + 按 reply 通道串行队列，丢弃过期响应。

### M3 详情 Sheet / 剧集管理
- 24px 圆角毛玻璃 Sheet：`backdropPath` 全宽渐变头图、2:3 海报、元数据胶囊（年份/类型/时长/清晰度/评分/观看状态）。
- **剧集季管理补齐**：整季标为已看/未看（按计划的兼容策略：逐集 `library:set-watched`）、重新刮削、手动匹配 TMDB、打开文件所在目录（隐私模式自动隐藏刮削与匹配）。
- 多季切换 iOS Segmented；单集 Inset Grouped 16:9 剧照卡 + **行内圆形已看切换按钮**。
- 可展开「手动匹配 TMDB」抽屉：搜索、评分/年份展示、一键应用后原地刷新详情。

### M4 弹窗 / 右键 / 任务卡 / 快捷键
- 源管理 Inset Grouped：**每源连通性探测**（`library:test-source`，绿点「在线 · Xms」/ 红点「离线 · 离线源已受保护」）、上次扫描时间、行内分类 UIMenu、单源扫描、**页内二次确认移除**；新增源支持本地多选批量添加与 WebDAV 连通性测试。
- 4-Tab 设置中心（刮削/播放与增强/存储与缓存/常规）：iOS 分组容器、胶囊开关、API Key 明文切换、强制重刮全部自定义二次确认（无原生 confirm）；存储与缓存按计划预留入口（后端能力接入后启用）。
- 侧边栏底部 Live Activity 常驻任务卡：监听 `library-scrape-progress/done`，恢复运行中刮削状态（`library:scrape-status`）；`library:scan-progress` 与 `library:scrape-cancel` 按计划「能力探测」——探测失败即降级（隐藏取消按钮、进度条走不确定动画），后端接入后自动激活。
- 右键毛玻璃菜单：电影（播放/查看详情/标记已看未看/收藏/打开所在目录/重新刮削）、剧集季（打开剧集/继续播放/整季已看未看/收藏/打开文件所在目录/重新刮削）、单集与版本行同样支持。
- 快捷键：`Ctrl/Cmd+K` 与 `Ctrl/Cmd+F` 聚焦搜索、`F5` 刷新、`Esc` 分层关闭（右键菜单→详情 Sheet→弹窗→清空搜索）。

## 五、与后端计划的接口对接矩阵（按计划五策略落地）

| UI 能力 | 通道 | 状态 |
| --- | --- | --- |
| 目录/收藏/已看/隐私/刮削设置/手动匹配 | `library:catalog` 等 | ✅ 现有后端直接对接 |
| 源分类修改 | `library:set-source-category` → `library:source-updated` | ✅ 白名单已在位 |
| 源连通性 | `library:test-source`（saved/draft 双形态，`sourceId` 或 url 表单） | ✅ |
| 扫描实时进度 / 扫描取消 | `library-scan-progress` / `library:scan-cancel` | ⏸ 按计划能力探测降级，后端就绪自动激活 |
| 刮削进度 / 刮削取消 | `library-scrape-progress/done` ✅ / `library:scrape-cancel` ⏸ 探测降级 | 部分 |
| 整季已看 | 兼容策略：逐集 `library:set-watched`（原计划明确允许） | ✅ |
| 缓存统计/清理、数据库备份 | 设置中心预留入口（`library:cache-*`、`library:export-backup` 随后端阶段三） | ⏸ 预留 |
| 大库分页 | `library:catalog` 已返回 `{total,hasMore}`；当前 limit=1200 一次性拉取 | ✅（分页追加持后续） |

## 六、验证记录

| 项目 | 结果 |
| --- | --- |
| `npm run compile` | ✅ 通过 |
| `npm test` | ✅ 305/305（含更新后的 `resolveUiShell` 默认壳测试） |
| 打包 | ✅ `electron-builder` NSIS，`release/FNMedia_3.6.1_win_x64.exe`；asar 内含新 UI 全部 11 个脚本 + 4 个样式表 |
| 打包版 EXE SHA256（含 titlebar 插件修复的最终构建） | `31B452356880B4C1F91FACAB87064DF4ADAC0FEA305F6FB64CD8F0FB7AD38D6A` |
| 默认壳 | ✅ 打包版 3.6.1 启动日志「加载本地媒体库页面」，页面 URL 为 `resource/library/index.html` |
| 运行时冒烟（CDP，打包版安装实例） | ✅ 控制台 0 报错、0 CSP 拦截、0 `IPC channel not allowed`、无插件重复标题栏（`injectedTitlebar:false`、`bodyPaddingTop:0px`） |
| 渲染验证 | 112 海报卡、继续观看 16:9 横滑行 10 张、计数徽标（112/42/40…）、版本号、详情 Sheet（单集 46 卡、7 操作、多季 Segmented）、源管理 6 源在线探测、观看历史 50 行 |
| 交互验证 | 电影/季卡右键菜单项完整、观看筛选 7→112、深浅色 accent `#0a84ff→#007aff`、海报尺寸 150→184px、列表视图 112 行、Ctrl+K 聚焦、隐私密码弹窗 |
| 隐私安全 | 隐私进入弹窗正常；详情/右键中刮削与匹配按隐私态隐藏；`library:open-in-folder` 主进程隐私门禁 |

### 冒烟过程中发现并修复的缺陷
1. `main.js` 误听 `library-scrape-started`（连字符）→ 抛 `IPC channel not allowed` 并中断 `initEvents`（初始加载/快捷键/任务卡全部未绑定）→ 改为 `library:scrape-started`。
2. 源连通性探测传参 `id` → 后端期望 `sourceId`，全部误报「无效的测试目标」→ 修正。
3. 同一 reply 通道并发 `once` 串包 → `ipc.js` 增加 `requestQueued` 按 reply 通道串行队列（计数查询/目录查询共用安全）。
4. preload `titlebar` 插件按旧 classic 约定探测 `#titlebar`，新页面无该 id → 重复注入悬浮窗口按钮与顶部拖拽条并挤压布局（`paddingTop:10px`）→ 插件跳过条件补 `#toolbar`，验证 `injectedTitlebar:false`、`bodyPaddingTop:0px`。

## 七、遗留与后续

- 扫描实时进度/取消、缓存统计清理、数据库备份导出：UI 已预留与探测，等待后端阶段三接口。
- 大库分页追加（哨兵无限滚动）：`hasMore` 已具备，后续接入。
- 多分辨率/macOS 目视走查：CDP 程序化冒烟已覆盖 Windows 常规路径；960×640/4K 与 macOS 交通灯布局建议人工复核一遍。
- 本批改动（含 3.6.1 默认壳切换与 titlebar 插件修复）已提交 `release-3.5.7` 分支，尚未合并 `release`，等待用户授权。
