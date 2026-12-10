# Brain State Board

Track cognitive and physical state with sliders, keep task snapshots, and generate a local state summary.

## Installation

In Obsidian, open Settings → Community plugins, browse for **Brain State Board**, then install and enable it. For manual installation, download `main.js`, `manifest.json`, and `styles.css` from the [latest GitHub release](https://github.com/vryTfmcat/brain-state-board/releases/latest). Place them in `.obsidian/plugins/brain-state-board/` inside your vault, then reload Obsidian and enable the plugin.

## Usage

Open the dashboard from the ribbon or command palette. Choose a folder in your vault or accept the default `脑脑仪表盘/`. Adjust the sliders and use the timestamped snapshot action to add an entry to the monthly log. The current Markdown and JSON summaries, logs, and task snapshots use the same folder by default. Diary and task imports are optional.

## 中文说明

记录认知与身心状态，保存任务快照，并维护可供本地工具读取的状态摘要。也可从脑草稿导入分类卡片。

1. 启用插件，从功能区或命令面板打开「脑脑仪表盘」。
2. 首次打开时输入一个库内文件夹，或点击「使用默认目录」。
3. 调整滑块，点击「时间戳保存滑块记录」追加月度日志。

默认目录是 `脑脑仪表盘/`，里面包含自动更新的 `当前状态.md`、`当前状态.json`，以及保存操作生成的月度日志和任务快照。设置中也可以单独指定状态和日志目录。日记与待办聚合为可选功能，填写相应根目录后才读取。

## 数据与隐私

插件在本地 Obsidian 库中读取和写入数据，无需网络服务。升级会沿用已配置的目录。更改目录后，后续输出使用新路径，原有文件留在原位置。

## 手动安装

从 GitHub Release 下载 `main.js`、`manifest.json` 和 `styles.css`，放到库的 `.obsidian/plugins/brain-state-board/`，然后在 Obsidian 的社区插件设置里启用。

## 构建

使用 Node.js 22.13 或更新版本运行 `npm ci`、`npm test` 和 `npm run build`。构建产物在 `dist/`。本地开发可指定 `OBSIDIAN_VAULT` 并运行 `npm run deploy`。

## 许可

MIT，见 [LICENSE](LICENSE)。
