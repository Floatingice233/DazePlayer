---
name: daze-ui-design
description: "听懵你（Daze）音乐播放器的 UI 设计规范与落地手册。当需要为听懵你/Daze 修改或新增界面、或用户要求按我们的 UI 规范/设计风格做页面时使用，包含配色主题、布局尺寸、组件模式、文案风格、交互原则、自检清单与实现落点。"
---

# 听懵你（Daze）UI 设计规范

本项目的界面由用户与 AI 多轮打磨而成，用户偏好**克制、清晰、参考成熟产品（酷狗 / 网易云 / Spotify）**的桌面播放器风格。做任何界面改动前先读本规范；改完必须过一遍最后的自检清单。

> 本项目落点见文末「实现落点」。路径可能随仓库移动，先确认再改。

## 1. 硬性原则（用户明确要求过）

- **别加多余的东西**：删掉解释性长文案、装饰性标签、假在线点、无意义的徽章。标签只留给异常状态（如搜索结果里的「需会员」）。
- **用大白话**：文案直接、具体、不写鸡汤、不写空洞口号。按钮写清具体动作（「打开目录」「设为入点」，不要「打开」「⇤ 入点」）。
- **少用几种字号**：主字号固定 **11 / 12 / 13 / 15 / 18px** 五档（歌词页另有 17/24px 特殊层级）。新增 UI 不要引入新的字号档位。
- **Emoji 不是图标**：图标统一用内联 SVG（`web/icons.js`，24×24 viewBox，`stroke="currentColor"`，线宽 1.8；播放/暂停/上一首/下一首用实心填充）。不要把 emoji 写进按钮、菜单、标题。
- **别给每行加彩色左边框**：播放中的行只用背景色高亮；「收藏 + 正在播放」叠加时，允许用 3px 暖粉色左侧内阴影标记收藏（`--fav-tint`）。
- **不要弹窗套弹窗**：一个操作只开一层对话框；需要二次确认时替换当前对话框内容或串行打开。
- **别让页面加载时乱跳**：主题在首帧前用内联脚本定好；列表加载用与真实行结构一致的骨架屏；固定尺寸的控件不要随内容伸缩。
- **整行可点**：列表行、搜索项、播放条封面/歌名都应整行响应点击，不要只让文字或小图标可点。
- **页面保持干净**：功能划分清楚；主窗口只做曲库（浏览/播放），新增歌曲在独立窗口，编辑在弹窗内。
- **尺寸要听清指的是哪一块**：用户说过「宽度/高度」时通常指播放条等组件的整体厚度/宽度；改前根据上下文确认，不要自作主张把某一块加宽。先满足「完整显示、不挤出、不贴边拥挤」，再谈放大。
- **滚动条统一贴边、灰色半透明、胶囊长条**（见 §3）。
- **别编造数据**：示例曲、统计、状态都必须是真实可得的。
- **复用组件**：对话框统一走 `openDialog / confirmDialog / askText`，右键菜单走 `showMenu`，提示走 `toast`；不要每处手写一套。
- **参考真实产品**：不确定布局时优先对齐酷狗/网易云的成熟做法（左侧大封面 + 右侧歌词、底部播放条、播放队列抽屉、歌单详情页等）。

## 2. 视觉体系（CSS 变量）

所有颜色走 `web/style.css` 顶部的变量，主题通过 `html[data-theme="dark|light"]` 切换（首帧前由 `index.html` 内联脚本读取 `localStorage['xj.theme']`，默认 `auto` 跟随系统）。

```css
/* 深色（默认） */
--bg:#0b0d13; --bg-2:#12141c; --bg-3:#191c26; --elev:#1e222e;
--line:#262a36; --line-strong:#343b4d;
--txt:#e9ecf5; --txt-dim:#98a0b6; --txt-mute:#69708a;
--accent:#3b82f6; --accent-strong:#1d4ed8; --accent-2:#38bdf8;
--accent-soft:rgba(59,130,246,.16); --hover:#1b1f2a; --row-active:#101d33;
--wave-bar:#3f465e; --wave-bar-sel:#3b82f6; --wave-grid:#1b1f2b;
--wave-mask:rgba(8,9,13,.38); --wave-tick:#5f6680; --wave-playhead:#7dd3fc;
/* 浅色 */
--bg:#f4f6fb; --bg-2:#ffffff; --bg-3:#eef1f8; --elev:#ffffff;
--line:#e4e8f1; --line-strong:#ccd3e3;
--txt:#111420; --txt-dim:#5a637a; --txt-mute:#8b93a8;
--accent:#2563eb; --accent-strong:#1e40af; --accent-2:#0ea5e9;
--accent-soft:rgba(37,99,235,.10); --hover:#f0f3fa; --row-active:#e4edff;
--wave-bar:#c2c9dc; --wave-bar-sel:#2563eb; --wave-grid:#e6eaf4;
--wave-mask:rgba(244,246,251,.55); --wave-tick:#8b93a8; --wave-playhead:#0284c7;
```

- 圆角：`--radius` 14px、`--radius-sm` 10px。
- 主按钮用 `linear-gradient(135deg, var(--accent), var(--accent-strong))`；阴影用 `--accent-shadow`（由主题色 palette 注入）。
- 收藏标记色：`--fav-tint`（深 `#f472b6` / 浅 `#db2777`），与主题色独立。
- 主题色共 6 套，定义在 `web/app.js` 的 `PALETTES`（`blue` 默认 / `cyan` / `green` / `purple` / `orange` / `pink`）。切换时通过 `document.documentElement.style.setProperty` 覆盖 `--accent / --accent-strong / --accent-2 / --accent-soft / --row-active / --wave-bar-sel / --wave-playhead / --accent-shadow`，并把 `themeColor` 写进 `config.json` 同步更换窗口/托盘图标（`icons/icon-<id>.ico`，由 `tools/make-icon.py` 生成）。
- **毛玻璃**（标题栏 / 侧栏 / 播放条 / 对话框）：`--glass-blur`、`--glass-alpha`、`--glass-alpha-photo`；设置里滑杆 0–100（默认 60），映射 `blur = 4+s*30 px`，`alpha = 94-s*64 %`，图片背景模式再减 6%。用 `backdrop-filter: blur() saturate()`。
- 图片背景（可选，设置里开关）：`body[data-bg="photo"]`，存 `backdrop.jpg` 在用户目录；标题栏/侧栏/播放条在图片上要保留足够的遮罩与可读性。**注意**：`body[data-bg="photo"] .source-bar` 这类高优先级规则容易盖掉局部透明设置（见 §7）。

### 滚动条（必须这样写）

```css
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--txt-mute) 55%, transparent);
  border-radius: 999px; min-height: 40px;
}
::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--txt-mute) 85%, transparent); }
::-webkit-scrollbar-button { display: none; }
```

**不要**在 `*` 或容器上写 `scrollbar-width / scrollbar-color`：Chromium 121+ 里这两个标准属性会覆盖 `::-webkit-scrollbar` 样式（Electron 33 受影响），之前正是它们导致胶囊滚动条一直不生效。

## 3. 布局与尺寸

### 主窗口（曲库）

- 自绘无边框标题栏：`grid-template-rows: 42px 1fr 94px`；列 `240px 1fr`（侧栏 240，主区自适应）。
- 侧栏：顶部「新增歌曲」在**底部**（`.side-foot`，不在顶部）；导航：全部歌曲 / 我喜欢 / 最近播放；下面是「我的歌单」（带封面缩略图 26px、数量、删除）；底部是主按钮「新增歌曲」。
- 曲目行：`30px minmax(0,1fr) 108px 66px 186px`（序号 / 封面+歌名+歌手 / 来源 / 时长 / 操作），列间距 12px；播放中是背景高亮，不加左边框；收藏行有暖色底。行操作图标 19px，padding 7px。时长与来源列靠左收，不夸张拉宽。
- 歌单详情页：`.playlist-hero` 左 150px 封面，右侧 22px 名称 + 简介 + 按钮（播放全部 / 添加歌曲 / 编辑歌单 / 删除歌单）；排序默认「歌单顺序」（歌单视图）；侧栏歌单条目带 26px 封面缩略图。
- 所有空状态只留一句短提示（如「还没有歌曲。」），不做鸡汤。

### 底部播放条（参考酷狗）

- 高度 **94px**（此前从 112px 降了约 1/6；不要再改成更高的 112/120，除非用户要求）。列：`minmax(300px,420px) minmax(150px,1fr) minmax(360px,430px)`，gap 16，padding 0 22。
- 上边界是**全宽进度条**：3px（hover 6px），`--accent → --accent-2` 渐变填充；悬停/拖动时在进度头部显示一个 `--accent` 圆点（12px + 3px 半透明 halo）；点击/拖动跳转。
- 左侧：74px 封面、歌名 15px、歌手 12px；下一行：喜欢（心形 SVG）、导出（下载 SVG）、时间 `0:00 / 0:00`。
- 中间：上一首 / 播放 / 下一首，**无圆底、透明背景、实心粗图标**；播放图标 42px（按钮 60px），上一首/下一首 30px（按钮 50px）；hover 才出现淡底色。不要做成带圆圈的按钮。
- 右侧：播放模式、**倍速（无边框文字+下箭头的 select）**、**音质（同样无边框文字+下箭头）**、音量图标 + 滑杆、播放队列按钮（最右）。
- 自定义滑杆：`input[type=range]` 用 `::-webkit-slider-runnable-track` 的 `--fill` 变量做填充，白色 14px 圆点，无原生样式。
- 音量/音质/倍速等切换不得导致布局抖动；无歌曲时隐藏音质下拉（`#pb-quality-wrap`）。

### 歌词页（「正在播放」/ 点击封面或歌名进入）

- **覆盖侧栏**：`body.now-mode .sidebar{display:none}`、`.app{grid-template-columns:1fr}`、`.main{padding:0 40px 16px}`。
- 顶部：左侧返回箭头；标题居中（18px 歌名 + 12px 歌手）；**没有「歌词」标签**（之前那个居中胶囊已删除，别再放回来）。
- 主体：左侧**大封面** `clamp(240px, 34vh, 400px)` 正方形圆角 14px；右侧歌词列最大 **560px**（别再加宽到八九百），当前行 24px 主题色加粗，其他行 17px 灰显，左对齐；点击任意行跳转；自动滚动到当前行；两侧有渐变遮罩。
- 底部仍是统一播放条；音质下拉在播放条倍速右边，不在歌词页顶部。

### 播放队列

- 右侧抽屉：`position:fixed; right:0; top:42px; bottom:94px; width:360px`，背景 `--elev`，左边框 + 阴影。
- 头部「播放队列 N 首」+ 关闭；下面一行来源（全部歌曲 / 我喜欢 / 歌单 / 最近播放）；工具行：搜索 + 清空（危险确认）；行：序号/播放中标记、封面 34px、歌名 13px、歌手 11px、时长、hover 出现的移除按钮。当前行用 `--row-active`。点行播放（保持队列）。
- 队列由当前视图构建（`buildQueue`），增删/清空/单条移除要在 `state.queue` 上同步。

### 播放条高度与其他

- `.app` 行高：`42px 1fr 94px`；队列面板 `bottom:94px` 同步。
- 设置对话框：860×620（max 94vw/88vh），左侧 190px 菜单（标题 + 5 个 tab：通用 / 外观 / 音源与音质 / 歌词与识别 / 关于；**「打开配置文件」在左侧菜单栏底部**），右侧内容 + 底部「保存」。右上角只有关闭按钮。
- 歌单/封面等通用对话框用 `.dialog-host > .dialog`（约 424px 宽，宽版 580px）。

### 添加音源 / 编辑弹窗

- 「新增歌曲」打开独立窗口（`?win=editor`），顶部三段标签：**输入链接 / 传入文件 / 查找**（`.source-tabs`，pill 组合），下面分别是 URL 输入+解析、拖放区、站点选择+关键词+搜索。
- 顶部 `.editor-window .source-bar` **必须透明**（无卡片底、无边框、无阴影），标签与面板间距约 18px，输入框与按钮间距 12px；**在有图片背景时也不得有白色图块**（见 §7 的优先级坑）。
- 传入文件：拖放区铺满剩余高度；图标 60px、标题 24px、提示 20px；只保留拖放区内的提示，不再在下面重复一行空状态。支持把文件拖进窗口任意位置，Electron 下用 preload 暴露的 `webUtils.getPathForFile` 取真实路径直接 `/api/import`，浏览器回退上传。
- 查找：搜索结果**直接列在搜索栏下方**（不是带边框的下拉框/浮层），占满剩余空间滚动；`.editor-window .search-results` 去边框/背景/阴影/最大高度限制；每条显示标题与「歌手 · 时长 · 播放量 日期」，异常才标「需会员」。
- 解析后 / 在曲库点「编辑」：统一打开 **「编辑片段」弹窗**（`.editor-dialog`，920px max 94vw max 92vh，标题栏带关闭按钮；`#editor` 在弹窗内且背景透明）。关闭回到原界面（曲库列表或添加音源界面）。编辑已有歌曲不要再跳去「新增歌曲」窗口。
- 触发解析的入口：`openResolved(data)` → 打开弹窗；解析成功显示波形、时长、选中区段、入/出点、保存、导出、歌词。

## 4. 组件与交互约定

- **对话框**：`openDialog({title,message,confirmText,cancelText,danger,icon,input})` / `confirmDialog` / `askText`；主操作键在右，取消在左；`danger:true` 时确认按钮红色；Enter 确认、Esc 取消、点遮罩关闭；必填为空抖动提示。
- **右键菜单**：`showMenu(x,y,items)`，项为纯文字，不加 emoji；曲目菜单含播放、音质、喜欢、加入歌单、编辑、更换封面、导出、从曲库删除（歌单内还有从歌单移除/上移/下移）。
- **Toast**：`toast(msg, isErr)`；成功短句（「已保存到曲库」），错误说明原因与下一步。
- **图标**：`web/icons.js` 的 `window.iconHtml(name)` 生成 SVG；`data-icon="name"` 由 `hydrateIcons()` 填空；动态插入 HTML 后要重新 hydrate 或在 JS 里用 `iconHtml`。
- **空状态**：`.editor-empty` / `.lyr-empty` 等只写一句；不要配长段落。
- **危险操作**：删除曲目/歌单/清空队列/清除歌词一律用 `confirmDialog` 二次确认，message 写清后果（「同时移出所有歌单，本地文件不受影响。」）。
- **动画**：hover 过渡 0.12–0.16s；弹窗 `popIn .16s`；抽屉 `queueIn .18s`；不要做花哨动效。
- **小标签/角标**：只用于异常（需会员、已加入等），不做装饰性徽章/假状态点。

## 5. 文案风格（示例）

| 场景 | 写法 |
| --- | --- |
| 空曲库 | 「还没有歌曲。<br>点左上角『新增歌曲』开始。」（主窗口按钮现在在侧栏底部） |
| 删除曲目确认 | 「从曲库移除」/「同时移出所有歌单，本地文件不受影响。」/ 按钮「移除」 |
| 删除歌单 | 「歌单里的歌仍会保留在『全部歌曲』中。」 |
| 设置说明 | 一句 `field-hint` 说明用途（如「仅用于读取 B站 AI 字幕。」），不写长段落 |
| 按钮 | 动宾短语：保存为歌曲、导出、设为入点、打开配置文件、播放全部、添加歌曲、编辑歌单、删除歌单 |
| 错误 | 给原因 + 可执行下一步（「暂时无法播放：音源可能已失效，请在该曲目的『编辑』中重新解析」） |

术语：曲目/歌曲、片段、入点/出点、曲库、歌单、播放队列、音质。保持简体中文；不写鸡汤、不玩梗、不堆符号。

## 6. 自检清单（交付 UI 前逐条过）

1. 每行有没有多余的彩色左边框？
2. 有没有能删的解释文案、装饰性标签、假的在线点/角标？
3. 是否出现弹窗套弹窗？操作是否可 Esc/点击遮罩退出？
4. 标签是否只留给异常状态？
5. 首屏是否闪主题、列表是否用骨架屏且结构与真实行一致？
6. 列表行/搜索结果/播放条封面歌名是否整行可点？
7. 字号是否仍在 11/12/13/15/18 体系内？按钮文案是否写清动作？
8. 图标是否是 SVG（没有 emoji）？
9. 滚动条是否是 8px 贴边、灰色半透明、胶囊（且没有用 scrollbar-width 覆盖）？→ 见 §7
10. 间距是否舒服（标签与内容、输入框与按钮）？是否误把该改高度的地方改成了宽度？
11. 宽/高/哪一块的调整是否符合用户说的对象？
12. 是否有组件复用（dialog/menu/toast）而不是新写一套？
13. 数据是否真实、没有编造？
14. 改完后跑一遍验证（见 §8），并同步到运行中的安装目录。

## 7. 实现坑（踩过的）

- **CSS 优先级**：`body[data-bg="photo"] .source-bar`（0,2,1）会盖过 `.editor-window .source-bar`（0,2,0）；要写 `body[data-bg="photo"] .editor-window .source-bar` 或加 `!important`。编辑窗口顶部去白块用了这条教训。
- **Chromium 121+ 滚动条**：标准 `scrollbar-width/scrollbar-color` 会禁用 `::-webkit-scrollbar` 样式，必须删掉标准属性、只留 webkit 伪元素（项目只跑 Electron，无需兼容 Firefox 标准属性）。
- **弹窗位置**：`.editor-window` 在库窗口被 `body.mode-library .editor-window{display:none!important}` 隐藏，所以 `#editor-modal` 必须放在 `#editor-window` **外面**（`.main` 的直接子元素，与 `#view-list` 同级），库窗口才能直接弹出编辑弹窗。
- **`#editor` 的显示**：弹窗显示由 `#editor-modal` 的 `.hidden` 控制；`openResolved` 里仍调用 `showView('editor')` 让 `#editor` 可见；关闭弹窗时库窗口要 `showView('list')` 恢复列表。
- **图标水合**：`hydrateIcons()` 只在 boot 调一次；运行时新增带 `data-icon` 的元素要自己调用或直接用 `iconHtml()`。
- **原生 select 定制箭头**：不用 `appearance: none` 后保留原生箭头；包一层 `.plain-select` + `data-icon="chevronDown"` 的绝对定位箭头，`select` 设 `appearance:none;background:transparent;border:none`；`#rate` 有旧的高优先级 padding 规则，需用 `.pb-right .plain-select select#rate` 覆盖。
- **滑杆填充**：`input[type=range]` 的已填充部分用 CSS 变量 `--fill` 在 `::-webkit-slider-runnable-track` 的 linear-gradient 中实现，JS 的 `paintRange()` 在 value 改变后调用。
- **音质选择**：显示「实际可用档位」，来自 `/api/qualities`；当前曲目的音质下拉在播放条倍速右侧，歌词页顶部不再放；歌词页里只有返回箭头和居中歌名歌手。
- **Electron 拖拽**：`webUtils.getPathForFile(file)` 在 preload 里通过 `contextBridge` 暴露（`window.daze.dialog.pathForFile`），渲染层拿到路径走 `/api/import`；没有路径时回退 `/api/upload`。
- **图片背景**：`body[data-bg="photo"]` 下 `::before` 背景图 + `::after` 遮罩；`.source-bar`/`.editor` 等局部面板不要额外加深白底（或用透明覆盖）。
- **窗口图标按主题色**：主进程 `iconPath(color)` 取 `resources/app/icons/icon-<id>.ico`，切换主题色时 IPC `theme:set` 同时更新窗口与托盘。
- **打包/运行**：Electron 里用 `backgroundThrottling:false` 保证后台播放；`desktop/preload.js` 暴露 API；改完同步到 `D:\Application\Daze\resources\app`（不要覆盖 `data/`）。

## 8. 实现落点（听懵你 / Daze）

- 仓库：`D:\Application\DeepSeekHarness\sessions\鼓捣点小玩意`（Windows，git remote 到 `github.com/Floatingice233/DazePlayer`）
- 运行中的绿色版：`D:\Application\Daze\听懵你.exe`，源码在 `resources\app`；改完把 `web/`、`lib/`、`server.mjs`、`desktop/main.js`、`desktop/preload.js` 复制到 `D:\Application\Daze\resources\app\`（保留 `data/`），重启生效。
- 前端：`web/index.html`、`web/app.js`（业务逻辑、主题、对话框、列表渲染）、`web/style.css`（全部样式与设计 tokens）、`web/icons.js`（SVG 图标）。
- 后端：`server.mjs`、`lib/`（providers、lyrics、store、ffmpeg 等），接口为本地 `127.0.0.1:8787`（或桌面版自动选端口）。
- 常用验证命令（在仓库根目录）：
  - `node tools/cdp-v2.mjs tools/shot`：无头浏览器跑主流程（曲库/播放/编辑器/歌词/封面），12 项断言；同时生成 `tools/shot-*.png`
  - `node tools/cdp-playlist-test.mjs tools/playlist`：歌单功能 8 项断言
  - `tools/cdp-shot-windows.mjs`、`tools/cdp-dialog-shot.mjs`：截图用（设置、对话框、编辑窗口三态等）
  - Electron 冒烟：运行 `听懵你.exe --smoke`，看程序目录的 `smoke-result.json`（检查 `ok/editorCheck/taskbarCheck/trayCheck/backgroundPlayback` 等）
- 主要状态/函数：`state`（tracks/playlists/view/activeId/queue/ed...）、`applyTheme(pref)`、`applyAccent(id)`、`applyBg(mode)`、`applyGlass(value)`、`openResolved`、`editTrack` / `loadTrackIntoEditor`、`closeEditorModal`、`renderList`、`renderSidebar`、`renderNowView`、`renderQueue`、`openPlaylistDialog`、`openAddSongsDialog`、`openDialog`、`showMenu`、`toast`、`hydrateIcons`。
- 配置：`config.json`（downloadDir、exportFormat/Mode、bilibiliCookie/neteaseCookie/qqCookie/kugouCookie、defaultQuality、themeColor、taskbarLyrics、closeToTray、asrModel…）；设置入口在标题栏右上角齿轮。

## 9. 使用方式

在会话中加载本技能后：先读用户这次要改的界面区域对应的 HTML/CSS/JS，再按本规范设计；改动涉及现有类名/变量时优先复用（不要另起炉灶）。完成后按 §6 自检并跑 §8 的验证。
