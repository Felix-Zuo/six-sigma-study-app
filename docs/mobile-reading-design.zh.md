# FLY view 手机阅读体验

这一版把三个常用动作放在不同位置。首页打开今天或上次的文章，材料库找以前存的内容，阅读器里点词、存表达。系统设置负责首次配对、授权通知和处理同步错误。

## 0.10 的改版记录

| 屏幕 | 旧版遇到的情况 | 本版取舍 |
| --- | --- | --- |
| 首页 | 同一屏三次要求连接，下面还有一块口号占据的大海报 | 品牌只出现一次，主版位交给文章标题和一个阅读动作。未连接时把配对入口集中在一处。 |
| 材料库 | 管理操作和多层分类与文章标题竞争位置 | 先按文章、计划与笔记、表达找到内容。细分方向与管理操作按需展开。 |
| 阅读器 | 文章、四周计划和日报共用教材的章节、页码及工具结构 | 文章按原段落排版，口语问题单独列出，中文计划和日报按自身结构阅读。点词后可以保留原句并回到原位置。 |
| 设置 | 配对、同步、备份和清除数据同时出现在日常操作路径里 | 正常情况展示自动接收状态。修复、备份和数据管理各自在明确入口下展开。 |

## 早期阅读交互的依据

- 阅读器的正文、显示偏好和导航分别处理。正文保留自己的字号，返回时恢复之前的筛选、位置和焦点。[Readium Kotlin Toolkit](https://github.com/readium/kotlin-toolkit)
- 主导航使用有文字的图标，给底部手势区和窄屏留出空间。通知、权限和安装确认沿用安卓系统的交互。[Expo 原生移动界面设计指引](https://github.com/expo/skills/blob/main/plugins/expo/skills/expo-native-ui/SKILL.md)
- 在手机上用真实长度的标题、长短语、正文、无数据状态和大字号检查层次。英文字体 Spectral 随安装包分发，中文采用设备字体。[Apple 排印指南](https://developer.apple.com/design/human-interface-guidelines/typography)
- 从阅读这件事选图和字。0.10 曾使用钴蓝双色的折页 F 和翻开的书页图，用真实文章作为首屏标题。减少装饰性的口号、卡片套卡片和成排的英文眉题。[Anthropic 前端设计指引](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)
- 同一图标分别适配方形、圆形、自适应遮罩和单色通知。保留边缘安全空间，确保缩小时两片书页仍可分辨。[Android 自适应图标规范](https://developer.android.com/develop/ui/views/launch/icon_design_adaptive)

## 0.12 的排版与插图

首页是一份可翻阅的晨读刊物。日期与插画在上方，英文标题、正文字数与阅读按钮排在独立纸面上。材料库以同一套插图装订四个书架，文章列表直接露出原文。单词释义、书签和助教收录回执沿用正文、出处、动作的阅读顺序。

- 参考 Anthropic 对真实内容、字号和视觉重心的建议，先排手机上的长标题，再为图片留位置。[Anthropic 前端设计](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)
- 参考 Impeccable 的字体与视觉层次检查，减少同屏重复标题和边框，以暖白、炭墨和陶土红区分正文、归档与选中状态。[Impeccable](https://github.com/pbakaus/impeccable)
- 学习过程只在状态真正变化时给出反馈。减少动态效果开启后，色彩、文本和焦点依然完整表达结果。[Motion 可访问性](https://motion.dev/docs/react-accessibility)
- 圈选在进入工具时声明触控模式，用户完成选段后立即恢复普通滚动。摘录锚点保留原句、字符位置与前后文。[W3C Pointer Events](https://www.w3.org/TR/pointerevents/) · [Web Annotation Data Model](https://www.w3.org/TR/annotation-model/)

### 后续手机界面提示词

为一个人每天用手机学英语的 FLY view 排版。拿一篇真正的英文长标题和一段自然中文来做设计。暖白纸面、炭色正文、陶土色选中状态；英文标题用 Spectral，中文交互文字用设备字体。正文够大，每个屏幕只有一个最值得做的动作，次要操作按需出现。词卡第一眼能看到词义，第二眼能看到原句。校对 320 像素下的一手操作、字号放大后的换行和深色模式。每一处动效都写明触发动作和最终状态。

### 从原文到复习

首页提供晨读和续读，材料库承载导入与归类，阅读页承载查词和摘录，复习页安排到期词卡。设置只放密钥、配对、更新和备份。安卓手机是主要设备，同时保留宽屏阅读与键盘操作。

- 在材料库可粘贴内容或分别选择英文、中文的 TXT / Markdown 文件，再直接开始阅读。同一篇文章重新打开时按正文段落恢复。陌生表达的注释按需显示，正文保留完整行距。词汇注释对二语阅读学习的支持来自研究；采用点查与短面板是为这款软件做的选择。[词汇注释荟萃分析](https://doi.org/10.1017/S0272263119000688)
- 导入的词汇注释、教材提供的对应片段和整篇参考译文有不同的适用范围。明确保存的个人修订优先；只有用户主动选择 AI 才发送所需内容。参考译文仍可单独查看，失败时保留选区和已有结果。区分信息来源、可更正与可退出的操作参照人机 AI 交互原则。[Amershi 等](https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/)
- 每日复习先看英文，尝试回忆后揭示当前语境义，再记录自评。沿用现有 FSRS 以每张卡的历史安排下次复习，用户控制每轮数量。研究支持主动提取，并说明间隔效果受目标保持时间影响。界面步骤、批量上限和调度参数是本项目的实现选择。[主动提取实验](https://doi.org/10.1126/science.1152408) · [间隔与长期保持](https://doi.org/10.1111/j.1467-9280.2008.02209.x)
- 读词可用左右方向键、回车和退出键。连续正文保留原生选择与复制，独立工具提供可点击目标。检查键盘焦点、缩放、窄屏重排和状态反馈时，区分正文行内目标与独立操作按钮的适用条件。[WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [可用性启发式原则](https://www.nngroup.com/articles/ten-usability-heuristics/)

### 同系列生图提示词

以下母版保留媒介、用色、比例和裁切条件，后续出图只替换方括号里的主体。把已有的同系列封面作为样式参考。四个现用主体分别是掠过风线的雨燕、相向的两把椅子、咖啡杯与折起的纸、照亮信件的台灯。文字和日期由应用排版。[OpenAI 图像提示指南](https://developers.openai.com/api/docs/guides/image-prompting)

```text
An original editorial spot illustration for the same FLY view literary quarterly.
Subject: [one recognizable object or scene and its action].
Print on warm oat-colored uncoated stock, fine dark brown engraved lines and broad
masses of oxide vermilion. Use the same two pigments, fine paper grain and line
weight as the reference print. One clear silhouette, readable at 90 pixels.
Compose for a square book jacket and a crop through the middle of a phone cover.
Keep the paper visible around the subject. Deliver flat print artwork, without
lettering, captions, a logo, a UI, glossy shading or a cover mockup.
```
