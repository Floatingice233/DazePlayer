# TingMuni 安卓版（原型）

把现有 Web 界面和零依赖 Node 后端装进 Android App：WebView 负责界面，`nodejs-mobile` 在 App 进程里运行 `server.mjs`，ffmpeg / ffprobe 作为原生可执行文件一起打包。

## 当前产物

- `release/android/TingMuni-Android-1.0.0-debug.apk`（约 65 MB，debug 签名）
- 包名：`com.tingmuni.app`
- 最低系统：Android 7.0（API 24）
- ABI：`arm64-v8a`、`x86_64`

> 这是开发用调试包，不是上架包。要分发正式版，需要自己的 release keystore、`assembleRelease`，并把 `versionCode` 往上加。

## 已实现

- 内嵌 Node 24 运行时（`nodejs-mobile` 24.24.0），App 启动后在应用私有目录释放代码并启动本地 HTTP 服务
- WebView 加载 `http://127.0.0.1:<随机端口>/?android=1`，复用现有曲库、歌单、播放、歌词、搜索、设置等页面
- 手机布局：顶部菜单/新增/设置、左侧抽屉、底部迷你播放条、全屏播放页、全屏设置/新增/编辑弹层
- 单击曲目直接播放；长按曲目弹出操作菜单（播放、队列、音质、喜欢、歌单、编辑、导出、删除）
- 返回键：优先关闭弹层/抽屉/播放页；在主界面时退到后台，不直接杀进程
- 原生文件选择器：选择手机里的音频/视频，复制到应用私有目录，读取时长和标签后导入
- 导出：ffmpeg 导出到应用私有目录后，再复制到系统「下载/TingMuni」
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

已完成：

- `tools/build-android.mjs` 构建成功，产出 65.3 MB APK
- APK 签名校验通过（v2，Android Debug 证书）
- `aapt2` 确认 `extractNativeLibs=true`、包名/版本/权限正确
- `llvm-readelf` 确认 `libnode.so`、ffmpeg / ffprobe、`libtingmuni.so` 都是 64 位对应 ABI，且按 16 KB 页对齐
- 从 APK 解出 `assets/app` 后运行 `android-bootstrap.mjs`，本地服务能启动、写端口文件、`/api/health` 和 `/api/library` 正常
- 用无头 Chrome 在 390×844 视口跑过主界面、抽屉、设置、正在播放、新增、编辑、队列、长按菜单、返回键逻辑

尚未完成：

- 当前开发机的 Android 模拟器在 QEMU 初始化后立即退出（宿主环境问题），所以还没有在真机/模拟器上点开过 APK；Node 在 Android 上的实际启动、WebView 加载、文件选择器和导出复制仍需真机确认
- 真机上的 arm64 ffmpeg 执行、前台服务通知、后台播放也没有实际验证

## 构建

需要准备：

- JDK 21（建议放在 ASCII 路径，例如 `D:\AndroidJdk21`）
- Android SDK 35、Build-Tools 35.0.0、NDK 27.1.12297006、CMake 3.22.1
- Gradle 8.11.1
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
