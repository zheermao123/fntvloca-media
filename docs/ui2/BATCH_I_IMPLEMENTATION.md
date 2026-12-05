# 批次 I：隐私扫描范围隔离与文案精简

- 基线：v3.5.7 @ `95fbeb2`
- 版本：3.5.8
- 来源：`docs/ui2/BATCH_E_IMPLEMENTATION_PLAN.md` / `ISSUES_INVENTORY.md` §八（U14 / U15 / F18）

## F18 扫描范围隔离

- 新增 `src/modules/library/scanScope.ts` 纯函数 `selectScanTargets`：
  - 未指定 `sourceId`：锁定态只返回公开本地源，解锁态只返回隐私本地源；
  - 指定 `sourceId`：源不存在返回 `媒体源不存在`，锁定态扫描隐私源返回 `需要解锁隐私模式`；
  - 保持默认全扫只含 `type === 'local'` 的既有约束。
- `src/main/handlers/plugins/library.ts` 的 `runScan` 使用主进程 `isPrivacyUnlocked()` 调用该函数；失败直接回包，不做扫描。
- 开扫日志记录 `scan scope=<public|private> targets=<N>`。
- 未改 IPC channel、preload 白名单、classic UI、数据库 schema。

## U14 / U15 文案精简

- 库维护页删除页头描述与隐私说明；扫描卡说明改为“重新扫描当前媒体库的全部源，添加新文件并清理失效条目。”；操作记录提示删除。
- 搜索面板删除实现限制提示；“最近搜索（仅本次弹层）”改为“最近搜索”。
- 首页欢迎语副说明、设置页副标题与主题说明、手动匹配空态提示删除。
- 保留 API Key 安全说明、“剧集匹配会影响整部剧”、隐私源新增说明、源地址隐藏说明与隐私密码状态分支。

## 测试与验证

- 新增 `tests/scanScope.test.cjs`：6 个范围/门禁用例。
- 新增/更新隐私 E2E：
  - 锁定态全量扫描只入公开源（added=1）；
  - 锁定态指定隐私源被拒绝；
  - 解锁态全量扫描只入隐私源（added=1）；
  - 公开库只显示公开 fixture；全链路隐私门禁继续通过。
- `npm test`：302/302。
- `renderer:typecheck`、`renderer:build`：通过。
- 隐私 E2E：通过（profile 隔离，报告写入临时目录）。
- `git grep` 十条冗余文案：零命中。
- CI：run `47465234866` 成功；`FNMedia_3.5.8_win_x64.exe` 139,665,396 字节，SHA256 `8818ADCDEDADB076E81D0A47CF3F5282C9E9BA7615F1A4A23FD0C9035F680306`。
- 已安装 3.5.8；安装前备份 `C:\Users\Administrator\.fntv-backup-20261205-101053-pre358`。
- 打包版实测：库维护页标题/描述正确，冗余提示为空；扫描公开源成功且 `added=0`；无运行时异常。

## 已知影响

- 公开模式不再自动发现隐私源新文件；隐私源需进入隐私模式扫描。
- E3 revert 会恢复隐私隔离缺口；如需回滚须维护者确认。
