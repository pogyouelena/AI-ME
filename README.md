# AI ME Android 黑客松演示版

工程沿用 Pixso 主要图层并按 Word 交互规则实现拍照、复核、笔记、每日星球与 AI 朋友对话。相机、文件选择、语音、录音及持久化由 Android 提供。

## 安装和运行

用 Android Studio 打开包含 settings.gradle 的工程目录。完成 Gradle 同步后选择 Android 设备并点 Run。也可以安装已签名的调试 APK。工程使用 Gradle 9.3.1、AGP 9.1.1、编译 SDK Android API 37，最低 Android 版本为 7.0。

## 在手机上配置 DeepSeek

1. 打开 AI ME，进入 My Notes。
2. 打开笔记菜单，点击 **DeepSeek API Key**。
3. 在手机的输入框填写 Key 并保存。以后可以从同一个入口更换或清除。

演示版通过 HTTPS 直接访问 https://api.deepseek.com/chat/completions，模型标识为 deepseek-flash。Key 由 Android Keystore 支持的加密存储保存在本机，输入与使用都在 Android 原生层完成。APK 和工程源码不含 Key。 [DeepSeek 接口文档](https://api-docs.deepseek.com/api/create-chat-completion/)

事件拆分、Mood、图文心情 Agent 和创作或聊天会按当前操作把语音转写、照片压缩副本、选中的笔记文本或聊天发给 DeepSeek。设备没有可用的系统语音识别时，可用 DeepSeek 将本次录音转写为文字。图文心情 Agent 支持当页实时拍照与图库上传两种图片输入，配合语音/文字补充，自动分析照片和文字并给出评价、可执行建议，以及自动识别当前图片心情并打上情绪分类与 Tag，保存后自动联动 My Notes 与 My Planet。原照片和笔记附件保存在设备。 [语音识别接口](https://api-docs.deepseek.com/guides/asr/) · [图片识别接口](https://api-docs.deepseek.com/guides/vision/)

Android 工程中包含 12 份固定版本的 GitHub 人物资料与 MIT 许可证。 [人物资料](https://github.com/alchaincyf/nuwa-skill/tree/8944932e35597bbcaf52b807e506c3900d0557c1/examples)
