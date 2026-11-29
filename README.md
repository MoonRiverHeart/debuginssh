# DebugInSSH

一个专注于 **SSH 连接管理、终端日志、命令历史与文件传输** 的轻量工作台。界面为深色桌面风格，同一套 React 前端可以：

- 作为**网页版**直接打开，也可以安装为 Windows / Linux 上的 **PWA 桌面应用**；
- 通过 Tauri 打包为 Windows（MSI/EXE）与 Linux（AppImage/DEB/RPM）安装包。

## 功能

- **连接管理器**：全部 SSH/SFTP、Telnet、FTP 连接以卡片网格一次呈现，可按分组、类型、状态和关键词即时过滤，双击卡片即可进入终端。
- **终端**：格式化日志视图（时间、级别、来源、消息），自动给引号、数字、网址、键值、路径和括号加语义色；错误详情可展开；支持文本 / 正则过滤、按级别筛选、匹配高亮与导出过滤结果。日志级别面板默认收起，点击“级别”悬浮展开，再点 ALL 可一键开 / 关。
- **命令历史**：自动记录在终端输入的命令，显示主机、退出码、耗时，可搜索、复制、重新填入。
- **命令管理器**：按分类保存常用命令模板，一键发送到当前会话。
- **文件传输**：本地 / 远端双栏浏览，文本、通配符、正则三种筛选模式，勾选后加入上传 / 下载队列，显示进度与断点状态。
- **顶部导航**：概览、连接管理、文件传输、工具（快捷命令、密钥、代理、后台会话）和设置全部放在顶部菜单栏，窗口更宽；窄屏时收进菜单按钮。命令历史、日志级别、快捷命令和设置仍以悬浮层出现，默认不占用主界面。
- **设置**：深色 / 浅色主题、终端字号、连接默认与命令历史。常用项平铺展示，连接默认和高级信息默认收起；需要输入的项先点“修改”再出现输入框。

演示版内置示例连接、日志和文件，所有数据只保存在浏览器 `localStorage`，不会向外部发送。

## Web 开发

```bash
npm install
npm run dev        # 本地开发（不会自动打开浏览器）
npm run build      # 生成静态站点到 dist/
npm run preview    # 预览 dist/
```

`dist/` 可以部署到任意静态托管（GitHub Pages、Netlify、Nginx 等）。页面地址支持 `?page=connections`、`?page=commands` 等直达链接。

## 安装为桌面应用（Windows / Linux）

用 Chrome / Edge 打开部署后的网页，菜单 → **安装 DebugInSSH / 添加到桌面**。安装后从开始菜单或应用列表启动，拥有独立窗口与离线缓存。

## Tauri 安装包

需要 Rust 与对应平台的原生依赖。请在目标操作系统上构建（Tauri 不支持跨平台交叉打包）：

```bash
npm install
npm run build
npx @tauri-apps/cli@^2 build
```

- Windows：`src-tauri/target/release/bundle/msi/`、`nsis/`
- Linux：`src-tauri/target/release/bundle/appimage/`、`deb/`、`rpm/`

`src-tauri/tauri.conf.json` 已配置好窗口、CSP 与图标。推送到 GitHub 后，`.github/workflows/release.yml` 会自动构建网页版、两个平台的安装包，并在打 `v*` 标签时发布到 Releases。

> 当前桌面壳加载的仍是同一套演示前端；真正的 SSH/SFTP 传输层尚未接入，安装包用于验证窗口、离线资源与发布链路。

## 说明与边界

- 浏览器无法直接发起裸 TCP/SSH 连接，所以网页版使用内置示例数据演示完整交互；真实 SSH/SFTP 需要 Tauri 桌面壳或一个 SSH WebSocket 网关。
- 示例数据是虚构的，域名使用 `example.com` / 私有网段，不指向任何真实主机。
- 本项目为独立重建版本，界面与交互参考同类 SSH 工作台的通用设计，未使用原应用的商标或素材。

## 发布状态

- **网页版**：`npm run build` 生成 `dist/`，可直接部署到任意静态托管；`vite.config.ts` 的 `base: './'` 让资源在子路径（如 GitHub Pages）下也能加载。
- **Windows 便携版**：`release/DebugInSSH-windows-x86_64.zip`，解压后双击 `DebugInSSH.exe`；需要系统自带的 Edge WebView2 运行时（Windows 11 已内置）。
- **Linux 便携版**：`release/DebugInSSH-linux-x86_64.tar.gz`（含一键安装脚本），解压后可免安装运行。
- **Windows / Linux 安装包**：仓库内的 GitHub Actions 工作流会在推送 `v*` 标签后，用 Windows 与 Ubuntu 运行器分别构建 MSI/EXE 与 DEB/RPM/AppImage，并发布到 Releases。

当前两个便携版都已在本机构建通过；带签名的 MSI/EXE 与 DEB/RPM/AppImage 安装包由云端构建。
