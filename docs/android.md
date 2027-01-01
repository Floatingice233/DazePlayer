# TingMuni 安卓版（原型）

把现有 Web 界面和零依赖 Node 后端装进 Android App：WebView 负责界面，`nodejs-mobile` 在 App 进程里运行 `server.mjs`，ffmpeg / ffprobe 作为原生可执行文件一起打包。

## 当前产物

- `release/android/TingMuni-Android1.0.0a.apk`（约 65 MB，debug 签名，版本名 Android1.0.0a）
- GitHub Releases：https://github.com/Floatingice233/TingMuni/releases/tag/android-1.0.0a （标签 `android-1.0.0a`，标记为 Pre-release，不影响桌面版自动更新）
- 包名：`com.tingmuni.app`
- 最低系统：Android 7.0（API 24）
- ABI：`arm64-v8a`、`x86_64`

> 这是开发用调试包，不是上架包。要分发正式版，需要自己的 release keystore、`assembleRelease`，并把 `versionCode` 往上加。

## 已实现

- 内嵌 Node 24 运行时（`nodejs-mobile` 24.24.0），App 启动后在应用私有目录释放代码并启动本地 HTTP 服务
- WebView 加载 `http://127.0.0.1:<随机端口>/?android=1`，复用现有曲库、歌单、播放、歌词、搜索、设置等页面
- 手机布局：顶部菜单/新增/设置、左侧抽屉、底部迷你播放条、全屏播放页、全屏设置/新增/编辑弹层
- 单击曲目直接播放；长按曲目弹出操作菜单（播放、队列、音质、喜欢、歌单、编辑、导出、删除）
- 左右滑动歌曲行（歌单详情和播放队列）：滑过一定距离后沿滑动方向继续滑出并淡出，随后移除；没到阈值会弹回原位。其它列表（全部歌曲、我喜欢、最近播放）不启用
- 歌单移除后显示「已移除《歌名》+ 撤回」提示约 5 秒，点「撤回」可把歌曲放回歌单原位置；播放队列移除不弹提示
- 播放队列打开时主界面蒙一层遮罩：点遮罩只收起队列，不会误触下面的按钮
- 「新增歌曲」只保留标题栏右上角的「+」，侧边栏里的同名按钮在手机端隐藏
- 歌词页点左上角菜单：先退出歌词页回到列表，再打开侧栏；在侧栏里选歌单/导航也会回到列表页
- 返回键：优先关闭弹层/抽屉/播放页；在主界面时退到后台，不直接杀进程
- 原生文件选择器：选择手机里的音频/视频，复制到应用私有目录，读取时长和标签后导入
- 导出：ffmpeg 导出到应用私有目录后，再复制到系统「下载/TingMuni」
- 系统媒体控制卡片：通过 `MediaSession` + `MediaStyle` 通知接入通知栏、锁屏和控制中心，显示封面、歌名、歌手、进度，支持上一首/播放暂停/下一首、喜欢和关闭；关闭后恢复成「正在运行」通知
- 状态栏与导航栏跟随页面主题：浅色主题白底深色图标，深色主题深底浅色图标，切换主题时实时更新
- 恢复上次会话：记住上次的曲目、队列和进度，打开时固定停在暂停状态，不会自动播放（桌面端同样如此）
- 手机端列表整页滚动：由 `body` 作为滚动容器（`html` 高度 100% 且 overflow hidden，`body` 高度 100%、overflow-y auto）；切换列表/正在播放时回到顶部
- 歌词页：整页固定一屏，标题和封面固定，歌词区域独立滚动，去掉了会遮住开头几行的整页渐隐遮罩
- 「传入文件」面板只保留「选择手机里的音频或视频」主提示，隐藏了「或 选择本地文件」小字（整个区域都可点）
- ffmpeg 远程输入回退：内置的 Android ffmpeg / ffprobe 没有编译 https 协议，远程音源（B站等）的波形、探测、截帧和导出会先由 Node 下载到本地临时文件再交给 ffmpeg 处理
- 自建壁纸主题：手机端同样可用（设置 → 外观 → 界面背景 → 新建主题），调用系统图片选择器，读取后按 EXIF 纠正方向、缩到 1920px 以内，再进入原有的裁剪、命名、保存流程
- 前台服务 + 通知，减少切到后台时本地服务被系统回收
- 屏幕常亮：播放时保持亮屏
- 启动失败时在界面显示错误和日志路径

## 移动端降级

桌面端专属功能没有搬到安卓：

- 托盘、任务栏歌词、无边框窗口控制
- 检查更新、打开配置文件、桌面下载目录
- 本地语音识别（依赖 Python / faster-whisper，未打包）
- 图片背景主题（设置里隐藏）

ffmpeg 相关能力只在 `arm64-v8a` 上提供：

- 安装包内置 FFmpeg 8.1.1（LGPL 2.1）`ffmpeg` / `ffprobe`，许可证在 APK 的 `assets/licenses/FFmpeg-LGPL-2.1.txt`
- `x86_64`（模拟器）没有内置 ffmpeg，播放和本地导入可用，波形、封面截帧、导出会失败；本地导入会退化为用 Android `MediaMetadataRetriever` 读到的时长和标签
- 这些可执行文件放在 APK 的 `lib/arm64-v8a/libffmpeg_cli.so`、`libffprobe_cli.so`，运行时从 `nativeLibraryDir` 直接执行，不落可写目录

## 验证状态

已在 arm64 真机（Redmi 2602BRT18C，Android 16，MIUI）上验证通过：

- 首次启动：WebView 加载本地服务页面，菜单、新增、设置、空曲库提示和底部播放条全部正常显示
- 曲库：通过接口加入一首本地 m4a 后列表正确显示曲目行；删除后回到空状态
- 播放：单击曲目开始播放，播放条显示歌名、进度和暂停图标，播放时间正常推进；播放条播放/暂停按钮可切换
- 设置：点击齿轮打开设置面板（通用 / 外观 / 音源与音质 / 关于），关闭按钮与返回键都能关闭
- 新增歌曲：点击「+」打开新增弹窗；「传入文件」面板文案正确；点击「选择本地文件」能拉起系统文件选择器
- 导出：长按菜单（contextmenu）里的「导出」调用内置 ffmpeg 完成切片，并写入系统「下载/TingMuni」目录（`/sdcard/Download/TingMuni`）
- 返回键逻辑：`window.__androidBack()` 在设置打开时关闭弹层并返回 `true`，主界面返回 `false` 由原生层退到后台
- 内嵌 Node 24 启动、`/api/health`、`/api/library`、`/api/tracks`、内置 ffmpeg 路径识别均正常

尚未在真机验证：

- 系统文件选择器里真正选中一个文件后的导入流程（选择器本身已能打开，受限于设备无法自动点击系统界面，需要手点确认）
- 后台播放、前台服务通知
- 真实手指长按手势（长按菜单逻辑本身已用 contextmenu 事件验证）
- x86_64 模拟器（本机模拟器无法启动）

### 调试时踩过的坑

- **WebView 主线程被死循环占满**：`web/mobile.js` 里曾用 `MutationObserver` 监听歌曲列表，并在回调里无条件重设 `.lyr-empty` 的 `innerHTML`，导致回调自我触发、主线程 100% 占用。表现是页面能画出首帧，但按钮点击无响应、DOM 更新不刷新、WebView 调试接口的 `Runtime.evaluate` 不返回。修复：删掉这个监听，空状态文案在 `app.js` 渲染时按 `html.android` 直接给出。
- **`backdrop-filter` 覆盖**：移动端样式中对播放条 / 标题栏写 `backdrop-filter: none !important` 会让部分 WebView 的合成层异常，列表骨架屏卡住不刷新，已移除这些覆盖。
- **启动模式**：`MainActivity` 必须 `android:launchMode="singleTask"`，否则连续启动会在同一任务里堆叠多个 Activity，屏幕显示的是后创建的那个，容易只画出一部分。
- **移动端按钮/图标用静态 HTML**：菜单、新增、设置齿轮和播放条图标直接写在 `index.html` 里（内联 SVG），不再依赖 JS 后插入和 `hydrateIcons`，避免 WebView 首帧后不重画这些节点。
- **硬件加速**：`AndroidManifest.xml` 保持 `android:hardwareAccelerated="true"`。
- **调试辅助**：可通过 `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>` 用 CDP 点击元素、读取状态；部分小米设备禁用了 `adb shell input tap/keyevent`，会报 `INJECT_EVENTS` 权限错误，此时用 CDP `Input.dispatchMouseEvent` 代替。
- **抽屉遮罩层级**：遮罩 `#android-drawer-mask` 必须挂在 `.app` 里面。启用背景主题时 `.app` 有 `z-index: 1`，会形成独立层叠上下文，遮罩若挂在 `body` 上会盖住整个应用（包括侧栏），表现为抽屉变暗且无法点击。
- **播放条进度条**：在网格容器里给绝对定位的 `.bar` 写 `grid-area` 会让它按网格区域定位（下沉到内容区），要改成 `grid-area: auto` 并贴播放条顶边。
- **查找面板**：输入框和搜索按钮在移动端改为纵向排列；横向 flex 里两边都 `width: 100%` 会把输入框挤成一条缝。
- **长屏适配**：歌单详情顶部为「封面在左、名称和简介在右」，四个操作按钮单独占满一行放在下方；设置页和新增歌曲页的关闭按钮移到顶部标签栏最右侧。
- **整页滚动的容器**：这个 WebView 里把 `html` 设为滚动容器（`html { overflow-y: auto; height: auto }`）时，程序滚动有效但触摸拖动不滚；改成 `html { height: 100%; overflow: hidden }` + `body { height: 100%; overflow-y: auto }` 后触摸滚动正常。歌词页则单独固定一屏，只让 `#now-lyrics` 自己滚动。

## 构建

需要准备（本机默认都放在 `D:\Tools\Android\` 下，路径都是 ASCII）：

- JDK 21（`D:\Tools\Android\jdk21`，也可用 `JAVA_HOME` 指定）
- Android SDK 35、Build-Tools 35.0.0、NDK 27.1.12297006、CMake 3.22.1（`D:\Tools\Android\sdk`，也可用 `ANDROID_HOME` 指定）
- Gradle 8.11.1（`D:\Tools\Android\gradle\gradle-8.11.1`，缓存/依赖在 `D:\Tools\Android\gradle-home`，临时目录 `D:\Tools\Android\temp`）
- 也可用环境变量 `ANDROID_TOOLS_DIR` 把整个工具目录指到别处
- `tools/.cache/android/nodejs-mobile/`（`nodejs-mobile-android-24.24.0-0.zip` 解压）
- `tools/.cache/android/ffmpeg/`（`ffmpeg`、`ffprobe`、`LGPL-2.1.txt`）

```bat
node tools/build-android.mjs
```

脚本会把 `web/`、`lib/`、`server.mjs`、`package.json` 和 `android/bootstrap.mjs` 同步到 `android/app/src/main/assets/app/`，把 `libnode.so`、ffmpeg / ffprobe 同步到 `jniLibs/`，再用 Gradle 构建，最后复制 APK 到 `release/android/`。

Windows 下 Android Gradle Plugin 拒绝含中文的项目路径，脚本会自动建一个 ASCII 临时联接目录来构建，源码和产物仍在原工作区。JDK / Gradle / Gradle 缓存也建议放到 ASCII 路径，否则 Java 可能无法创建临时目录。

## 目录

```text
android/
  bootstrap.mjs             Android 端 Node 启动脚本
  app/src/main/java/...      Activity、Application、前台服务、JNI 声明
  app/src/main/cpp/          JNI 启动 Node + Node 头文件
  app/src/main/assets/       构建时同步的前端/后端和许可证
  app/src/main/jniLibs/      构建时同步的 libnode / ffmpeg / ffprobe
  app/src/main/res/          图标、主题、通知图标
web/mobile.css              html.android 下的移动端样式
web/mobile.js               WebView 桥接、抽屉、长按菜单、返回键
tools/build-android.mjs     安卓构建脚本
```

## 下一步

1. 在 arm64 真机上安装调试 APK，确认启动、曲库、播放、文件导入、导出和后台运行
2. 根据真机结果补 release 签名和 arm64 正式包
3. 如需上架或公开下载，再考虑把 ffmpeg 的 LGPL 许可说明、源码获取方式和隐私说明补齐
