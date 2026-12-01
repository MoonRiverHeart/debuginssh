# DebugInSSH

一个专注于 **SSH 连接管理、终端日志、命令历史与文件传输** 的轻量工作台。界面为深色桌面风格，同一套 React 前端可以：

- 作为**网页版**直接打开，也可以安装为 Windows / Linux 上的 **PWA 桌面应用**；
- 通过 Tauri 打包为 Windows（MSI/EXE）与 Linux（AppImage/DEB/RPM）安装包。

## 功能

- **连接管理器**：全部 SSH/SFTP、Telnet、FTP 连接以卡片网格一次呈现，可按分组、类型、状态和关键词即时过滤，双击卡片即可进入终端。Telnet 走标准 IAC 协商和交互登录，不再误用 SSH 认证。
- **交互终端**：连接后打开真正的 PTY Shell，命令在同一个会话里持续执行，`cd` 会保留目录；`cmd`、`xmake`、`python` 以及 y/n 提示这类交互程序可以直接输入回答，`Ctrl+C` 中断，输出边产生边显示。本地终端在 Windows 上默认使用 PowerShell（有 `pwsh` 时优先用 `pwsh`），在 Linux/macOS 上使用登录 Shell；原生本地服务通过 ConPTY/openpty 启动真正的终端，不再把 `powershell` 当成一次性命令；启动时先等 Shell 自己画出提示符，再发送探测命令，慢加载的 PowerShell 配置不会被误判成静默 Shell。zsh/oh-my-zsh 和 oh-my-pwsh 的提示符重绘会被还原成最终画面，不会把 `%`、空格和重复字符粘进日志。仍然是格式化日志视图（时间、级别、来源、消息），自动给引号、数字、网址、键值、路径和括号加语义色；错误详情可展开；支持文本 / 正则过滤、按级别筛选、匹配高亮与导出过滤结果。日志级别面板默认收起，点击“级别”悬浮展开，再点 ALL 可一键开 / 关。日志右侧有一条细竖线的时间线，鼠标点击或按 ↑↓ 只选中并弹出命令和时间，按回车才滚动到该命令，界面不会跟着上移。
- **命令历史**：自动记录在终端输入的命令，显示主机、退出码、耗时，可搜索、复制、重新填入；打开后可以**固定在左侧**，边看日志边执行命令。
- **命令联想**：在命令输入框键入任意片段，匹配的历史命令和快捷命令会直接显示在输入框上方，用 ↑ ↓ 选择、Tab 填入、回车执行；没有匹配时 ↑ ↓ 仍然在全部历史里前后翻，继续按 ↓ 会回到没写完的草稿。
- **命令管理器**：按分类保存常用命令模板，一键发送到当前会话。
- **文件传输**：本地 / 远端双栏浏览，文本、通配符、正则三种筛选模式，勾选后加入上传 / 下载队列，显示进度与断点状态。当前目录位于 Git 仓库时，路径下方会显示分支、上游、领先/落后、已暂存/未暂存/未跟踪数量和最近提交。
- **AI 分析 / 美化**：终端单元和连接失败卡片都能调用 DSH 无头模式。AI 菜单提供「分析」和「美化排版」：分析用 Markdown 标题、表格、代码块和 ❌/⚠️/✅ 彩色标记展示；美化可以填写要求，尽量保留原文并整理成 HTML：支持表格、状态色、局部 `<style>` 和内联 SVG 图表，原文会被逐行保留。分析结果会保留，可随时查看或重新分析，避免重复调用。
- **顶部导航**：概览、连接管理、文件传输、工具（快捷命令、密钥、代理、后台会话）和设置全部放在顶部菜单栏，窗口更宽；窄屏时收进菜单按钮。命令历史、日志级别、快捷命令和设置仍以悬浮层出现，默认不占用主界面。
- **设置**：深色 / 浅色主题、终端字号、连接默认与命令历史。常用项平铺展示，连接默认和高级信息默认收起；需要输入的项先点“修改”再出现输入框。

连接、命令模板、命令历史与界面设置只保存在本机：网页版使用浏览器 `localStorage`，桌面版直接读写本机配置。密码默认不保存；在连接窗口勾选“记住密码”后，会用本机随机密钥以 AES-GCM 加密保存在本机，设置 → 安全里可以看到数量并一键清除。它防的是误看，不是本机上有权限的程序。

## Web 开发

```bash
npm install
npm run dev        # 本地开发（不会自动打开浏览器）
npm run build      # 生成静态站点到 dist/
npm run preview    # 预览 dist/
```

`dist/` 可以部署到任意静态托管（GitHub Pages、Netlify、Nginx 等）。页面地址支持 `?page=connections`、`?page=commands` 等直达链接。

## 网页版连接真实服务器（一键本地服务）

浏览器出于安全不能直接打开 SSH，所以网页版需要一个小程序在本机转接。**不需要终端、不需要 npm，也不需要找安装路径：**

1. 打开网页，点右上角的「一键启动服务」。
2. 第一次使用，点「下载本地服务」，选 Windows 或 Linux。
3. 解压后双击一次。它会安装到用户目录、注册开机启动和 `debuginssh://` 网页唤起，然后自动打开网页。
4. 以后打开网页，点「一键启动服务」即可；本地服务已经随电脑启动时，网页会自动连上，什么都不用点。

它只监听 `127.0.0.1:17822`，SSH 密码和私钥口令只在内存中使用，不写入磁盘。默认只允许本机页面和 `https://moonriverheart.github.io` 调用接口；其他来源可用环境变量 `DEBUGINSSH_ORIGINS` 追加。

### 开发时运行

```bash
npm run app          # 构建网页 + 用 Node 启动本地服务并打开浏览器
npm run service      # 构建网页 + 编译无 Node 依赖的原生本地服务
```

也可以直接双击 `bridge/start-bridge.cmd`（Windows）或执行 `bridge/start-bridge.sh`（Linux/macOS）。原生服务在 `local-service/`，产物是单个 `debuginssh-bridge` 可执行文件，发布页会提供 Windows / Linux 两个版本。

### 卸载本地服务

- Windows：在「设置 > 应用 > 启动」里关闭 DebugInSSH，或删除 `%LOCALAPPDATA%\DebugInSSH` 和注册表项 `HKCU\Software\Classes\debuginssh`。
- Linux：删除 `~/.config/autostart/debuginssh.desktop`、`~/.local/share/applications/debuginssh-handler.desktop` 和 `~/.local/share/debuginssh`。
- 也可以在启动器所在目录运行 `debuginssh-bridge --uninstall`。

桌面版（Tauri）不需要这个服务，它直接使用内置的 Rust SSH/SFTP 引擎。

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

> 桌面版内置 Rust SSH/SFTP 引擎（`ssh2`）：支持密码、私钥和 SSH Agent 认证，终端命令与文件传输都直接作用于真实服务器。

## 说明与边界

- 浏览器无法直接发起裸 TCP/SSH 连接：网页版启动 `npm run app` 后通过本机的小程序连接真实服务器；不启动时仍可管理连接、命令模板、历史与设置，但不会用假数据冒充连接。
- 桌面版的主机密钥只显示 SHA256 指纹，首次连接请自行核对；项目不会把凭据上传到任何服务器。
- AI 分析使用本机已安装并登录的 DSH 无头模式（设置 → AI 分析，默认 `dsh headless`），终端内容通过标准输入交给该命令；不配置时功能保持关闭，不会上传任何内容。
- 本项目为独立重建版本，界面与交互参考同类 SSH 工作台的通用设计，未使用原应用的商标或素材。

## 发布状态

- **v1.2.5 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.2.5>
  - 修复：#55 美化视图现在支持完整 HTML（`html`/`body` 外壳、局部 `<style>`）和内联 SVG（`rect`、`circle`、`path`、`text`、`linearGradient` 等）；样式自动限定在美化框内，脚本、事件属性、外链、`foreignObject` 会被移除，原文仍需逐行保留。
  - 修复：#56 本机终端不再在打开后立刻写入探测命令：先等 Shell 输出提示符，最多等 10 秒，再发 `echo PTY_OK`；一次不响应会重开一次新 Shell。慢加载的 PowerShell / ConPTY 不再被 4 秒超时误判为“没有返回测试输出”，失败时也会说明是“没有输出”还是“有提示符但没响应”。
  - 修复：#57 发送命令后（包括逐条执行时输入框被禁用后）会把焦点放回命令输入框；窗口重新激活且没有其他焦点时也会自动归位，方便连续输入。隐藏的终端标签页不会抢焦点。
  - 修复：#58 点击右侧时间线或按 ↑↓ 只选中并显示命令/时间，不再触发布局滚动；只有回车/双击才在日志框内部滚动到对应命令，页面和终端头部保持不动。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.2.4 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.2.4>
  - 修复：#50 本地终端先做一次双向探测（`echo` 一个测试词）；Shell 只进不出时自动退回逐条执行并在终端里说明，命令单元也不会再在等待时说“没有输出”。
  - 修复：#51 命令时间线改为日志右侧的细竖线：不再显示序号和命令文字，鼠标点击或 ↑↓ 选择，选中时弹出命令和时间。
  - 修复：#52 标题栏双击改为自绘的“最大化 / 还原”切换；Windows 上切换后重新聚焦窗口，避免 WebView2 停留在放大前的画面。
  - 修复：#53 AI 分析的超时与美化排版的超时在设置里分开配置（默认 180 秒 / 300 秒，范围 20–900 秒）。
  - 修复：#54 分析结果自动滚到末尾，阅读长答案时在底部固定显示 AI 回复的最后一句。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.2.3 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.2.3>
  - 修复：#42 桌面版改为无系统标题栏的自绘窗口，顶栏空白区通过原生 `window_start_drag` 拖动，关闭按钮先询问最小化或退出。
  - 修复：#49 勾选「记住密码」后没有真正写入本机加密存储；现在保存成功会提示，下次启动自动使用，服务器拒绝时自动清除。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.2.2 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.2.2>
  - 修复：#47 中文文件名被还原后列宽变化，`ls` 多列输出对不齐；解码时按原转义串的显示宽度补空格，保持后续列位置。
  - 修复：#48 本地终端输入没有反应：只有确认是全屏程序（备用屏幕，或已知命令 + 清屏帧）才切到屏幕视图；单独的光标归位/清屏不再误判，回放为空时自动退回普通日志行。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.2.1 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.2.1>
  - 新增：#46 终端文本搜索增加「仅匹配行」可选项。默认保留命中命令单元的上下文；开启后只显示命中行，隐藏同一单元中不匹配的行。选择会保存在本机并随个人配置导出/导入。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.2.0 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.2.0>
  - 修复：#36 `top`、`less`、`vi` 这类全屏程序按最终画面刷新，不再把每次重绘追加成新日志；
    #37 GNU `ls` 在非 UTF-8 环境输出的 `$'\346\226\207'` 文件名会在显示时还原为中文；
    #38 命令回显与命令单元标题重复，输入一条命令不再多显示一行；
    #39 Windows 上 AI 分析不再弹出空的终端窗口；#40 分析进行中不再提前出现“查看分析结果”；
    #41 命令单元工具栏下新增可点击的命令时间线；#42 顶部空白区域可拖动窗口，关闭按钮会先询问最小化还是退出；
    #43 覆盖安装 / PWA 升级不再因为旧缓存引用已删除的资源而显示 404，旧设置会迁移保留；
    #44 帮助里的 GitHub 仓库链接可以在桌面版和网页版正常打开；
    #45 AI 美化改为在原文位置套用安全的内联样式，只改变呈现、不重写或增删原文，并保留原文校验。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.1.0 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.1.0>
  - 修复：#27 端口可填 0（按协议自动选择 22/23/21），默认端口设置真正用于新建连接；
    #28 Telnet 测试能识别 SSH 端口并给出明确提示，终端也会说明服务器为何断开；
    #29 终端页的背景透明度与其他页面一致；#30 AI 分析按 Markdown 渲染；
    #31 分析结果会保留并可多份同时展开，避免重复分析；#32 AI 菜单新增「美化排版」，
    可填写要求并输出带表格的 Markdown；#33 网页版本地终端改用真正的 PTY，`ls`
    等命令横向排列，并跟随窗口宽度调整；#34 文件管理器显示 Git 分支、暂存区和提交信息；
    #35 连接失败卡片新增「AI 分析失败原因」。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.0.3 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.0.3>
  - 修复：#21 Telnet 新建连接不再显示 SSH 密钥/密码认证；#22 旧版本地服务缺少 AI 接口时给出明确的升级提示，
    不再显示“未知的接口”；#23 终端里的 ERROR/WARN 级别与来源文字按同一中心线对齐；#24 命令单元工具栏新增
    历史命令搜索，按命令过滤单元格；#25 首页副标题与标题共用中心线；#26 自定义背景图不再被内容层的纯色底遮住。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.0.2 已发布**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.0.2>
  - 新增：#10 自定义连接分组、#11 可调终端行距（默认最窄）、#12 按命令折叠/展开的命令单元与暂存区、
    #13 可点击链接与连续 INFO 合并、#15 个人配置导入导出与升级继承、#16 自定义背景图/透明度/模糊、
    #17 默认关闭的错误提示音、#18 过滤历史与 ↑↓ 选择、#19 DSH 无头模式 AI 分析、
    #20 概览默认只显示最近连接。
  - 发布数据保持干净：#14 新安装不再预置演示命令和分类；旧配置仍可导入。
  - Windows / Linux 安装包、网页版 zip 与两个平台的本地服务包随标签构建。
- **v1.0.1**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.0.1>
  - Windows：`DebugInSSH_1.0.1_x64-setup.exe`、`DebugInSSH_1.0.1_x64_en-US.msi`
  - Linux：`DebugInSSH_1.0.1_amd64.AppImage`、`.deb`、`.rpm`
  - 网页版安装包与 Windows / Linux 本地服务包同名版本。
  - 修复：#1 zsh/oh-my-pwsh 输出格式、#2 Windows 路径 `\\?\`、#3 Windows 本地终端默认 PowerShell、
    #4 Telnet 连接、#5 断线后仍显示绿灯、#6 双击已断开标签重连、#7 可选保存密码、
    #8 ↑↓ 历史选择、#9 SFTP 空闲后 “Unable to startup channel”。
- **v1.0.0**：<https://github.com/MoonRiverHeart/debuginssh/releases/tag/v1.0.0>
  - 网页版：`DebugInSSH-web.zip`（解压后运行本地服务即可在浏览器使用）
  - 本地服务：`DebugInSSH-local-service-windows-x86_64.zip`、`...-linux-x86_64.tar.gz`
- **网页版**：在线地址 <https://moonriverheart.github.io/debuginssh/>。`npm run build` 生成 `dist/`；推送到 `main` 后，工作流会把构建结果发布到 `gh-pages` 分支，GitHub Pages 从该分支自动发布（`vite.config.ts` 的 `base: './'` 让资源在子路径下也能加载）。
- **本地服务（网页版真实 SSH）**：`v*` 标签会构建两个平台的本地服务包，网页上的下载按钮直接指向 Releases。
- **Windows / Linux 安装包**：同一工作流用 Windows 与 Ubuntu 运行器分别构建 MSI/EXE 与 DEB/RPM/AppImage，并发布到 Releases。

本地服务与桌面版都只用本机回环地址，不会把连接信息上传到任何服务器。
