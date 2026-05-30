# TodoBook

> 浮在桌面边缘的本地待办书本。多本清单、贴边隐藏、分组整理、离线存储，适合把日常任务放在手边，而不是塞进另一个复杂系统。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows-blue.svg)](#安装与使用)
[![Release](https://img.shields.io/badge/release-portable_zip-orange.svg)](https://github.com/CheemsaDoge/todobook/releases/latest)

TodoBook 是一个 Windows 优先的开源桌面待办应用，基于 Electron、React 和 TypeScript 构建。它把任务清单做成可独立浮动的「书本」窗口：需要时展开编辑，不需要时贴到屏幕边缘缩成一条细圆角线。

它不是云端项目管理系统，也不追求协作、提醒和复杂工作流。TodoBook 更关注三件事：本地可控、随手可见、快速整理。

## 功能亮点

- **多本 TodoBook**：每本书本拥有独立窗口、分组、任务、外观和行为设置。
- **桌面贴边隐藏**：书本可停靠在屏幕边缘，缩成细圆角条，需要时从边缘唤回。
- **本地优先存储**：数据保存在 Electron `userData` 目录下的 SQLite snapshot 中，支持 JSON 导入导出。
- **分组任务管理**：支持分组重命名、删除、新建任务、按截止日期排序，以及任务跨组拖拽排序。
- **任务详情编辑**：标题、正文、备注、截止日期、分组和呈现模式分层编辑，列表可显示仅标题、标题加摘要或标题加全文。
- **完成归档**：完成任务进入「已完成」组，取消完成后优先回到完成前所在分组。
- **高密度外观控制**：每本书可单独设置置顶、透明度、色调、密度、任务字号、边缘触发距离和细边露出宽度。
- **模板系统**：外观、行为和可选分组结构可保存为模板，方便快速复用书本风格。
- **托盘与启动项**：支持系统托盘入口和开机自启动选项。
- **发布更新**：支持 GitHub `latest.json` 更新源、启动时自动检查、手动检查、一键更新和自动更新开关。

## 安装与使用

### 下载发行版

从 GitHub Releases 下载最新的 Windows portable zip：

<https://github.com/CheemsaDoge/todobook/releases/latest>

解压后运行 `TodoBook.exe`。发行版是便携式 Electron 包，不需要全局安装 Node.js 或 npm。

### 从源码运行

```powershell
npm install
npm run dev
```

如果 Electron 在当前网络环境下无法从默认源下载，项目的 `postinstall` 脚本会自动尝试使用 `https://npmmirror.com/mirrors/electron/` 作为备用镜像。

## 常用命令

```powershell
npm run dev        # 启动开发环境
npm run test       # 运行 Vitest 测试
npm run typecheck  # 检查所有 TypeScript 包
npm run build      # 构建 main/preload/renderer
npm run release    # 生成 Windows portable zip 和 latest.json
```

## 更新源

`npm run release` 会在 `release/` 目录生成：

- `TodoBook-<version>-win32-<arch>-portable.zip`
- `latest.json`

把 zip 和 `latest.json` 上传到同一个 GitHub Release 后，可以在应用主控里配置更新源，也可以在打包时通过环境变量写入默认更新源：

```powershell
$env:TODOBOOK_UPDATE_BASE_URL = "https://github.com/CheemsaDoge/todobook/releases/latest/download/"
npm run release
```

也可以直接指定 manifest：

```powershell
$env:TODOBOOK_UPDATE_MANIFEST_URL = "https://github.com/CheemsaDoge/todobook/releases/latest/download/latest.json"
npm run release
```

## 数据与隐私

- TodoBook 的任务数据默认保存在本机 Electron `userData` 目录。
- 导入导出使用版本化 JSON bundle，可导出全部书本或单本书本。
- 应用不会提供云同步、账号系统或多人协作。
- 如果启用更新检查，应用会访问用户配置的更新 manifest URL。

## 工作区结构

```text
apps/desktop-shell  Electron main/preload、托盘、窗口编排、持久化和更新服务
apps/ui             React renderer，渲染主控、书本和缩边条窗口
packages/core       领域类型、默认值、模板、导入导出和窗口几何
scripts             开发、构建和发行脚本
docs                架构、运行手册、决策记录和开发日志
```

## 当前边界

TodoBook 目前聚焦本地桌面待办，不包含：

- 云同步
- 日程提醒
- 多人协作
- 移动端客户端
- 附件和嵌套子任务

## 许可证

TodoBook 使用 [MIT License](LICENSE) 开源。
