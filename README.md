# 哥布林日记

一个用 Go 和 Wails v3 写的 Windows 桌面日记。白天可以随手记几句，写日记时再把片段加到指定日期。

## 怎么用

1. 按 Ctrl+N 或点「新建随手记」打开输入框，按 Ctrl+Enter 保存。未提交的随手记草稿会写入本地日记数据，关窗重开或从备份恢复后可以继续写。
2. 点「加入本篇」就能追加到当前日记。也可以从「更多操作」打开日历，选择其他日期后确认加入。点「多选」可以批量加入同一篇，或按随手记写下的日期分到多篇。整理后可以从提示里撤销，直到涉及的日记正文被继续修改。
3. 点「选日期」打开大日历。带圆点的日期有日记，点日历上的年月可直接跳到目标月份。日期旁的箭头逐天翻页。标题和正文会自动保存，也可以按 Ctrl+S。按 Ctrl+Shift+F 或点「专注」可以收起两侧栏，按 Esc 退出专注。
4. 按 Ctrl+F 搜索标题、正文和随手记。点击结果或用上下键再按 Enter，可以直接跳到匹配的文字。
5. 随手记可移到回收站，也可恢复到原来的待整理或已整理列表。从回收站操作随手记时，已经写进日记的文字会保留下来。
6. 点写作区底部的星标收藏日记。打开左侧「收藏」，或在搜索里选择「收藏」，可以浏览和搜索这些日记。
7. 如果以前的同月同日写过日记，封面会显示「往年此日」。也可以从搜索打开这个回顾，结果以当前打开的日期为准。
8. 写作区的「模板」有日常、复盘和感恩三个提纲。可以先预览再追加到正文末尾，光标会落在第一个问题下方。
9. 在写作区底部点「心情」即可记下当天的感受。只记心情也会保存在日历里，日历圆点用颜色区分不同心情。
10. 从左侧日历的「月度」或日期面板打开「月度回顾」，可以看记录天数、正文字数和心情分布，也能直接打开本月的任一记录。
11. 点左上角应用名称，打开「日记设置」。可以把当前记录或全部日记保存为 Markdown，文件会包含日期、标题、正文及已有的心情和收藏标记。
12. 「日记设置」里的「完整备份」会把日记、随手记和回收站保存为一个本地 JSON 文件。导入前可以预览，合并时保留本机同日期的日记和同 ID 的随手记。
13. 用写作区的「标签」给日记分类。点击正文上方的标签卡片，可以查看同标签的日记，也可以从搜索里组合关键词与标签筛选。
14. 在「日记设置」里，可以选择浅色、深色或跟随系统，调整正文字号和横线纸张，并切换哥布林森林与冰湖日期封面。封面会随本地时间显示晨光或夜景。
15. 点写作区底部的「阅读」进入只读视图。用左右方向键或翻页按钮浏览有记录的日期，点「查看编辑页」再切到对应日记。
16. 按 Ctrl+K 打开「快捷操作」。输入功能名即可筛选，方向键选中后按 Enter 执行。手机布局可以从「日记设置」打开。
17. 写作区底部的「版本」可以保存和预览日记快照。恢复旧版时会先留下当前标题和正文的版本，心情、标签等信息则沿用当前记录。
18. 清空原有正文或整篇日记时，应用会自动保存清空前的文字版本。
19. 从「日记设置」或快捷操作打开「写作计时」，可选择 5、15 或 25 分钟，也可暂停和继续。计时进度会显示在当前窗口的写作区底部。
20. 在「月度回顾」中打开「年度足迹」，可以看全年的记录天数、最长连续记录和正文字数。点月份即可回到对应的月度回顾。
21. 待整理的随手记可以从「更多操作」置顶，方便先看到需要处理的记录。
22. 随手记面板标题旁的搜索按钮可以筛选当前列表，多选时的「全选」只选中符合筛选条件的随手记。
23. 待整理和已整理列表支持批量移到回收站，回收站支持多选恢复。恢复后，每条随手记会回到原来的列表。
24. 「已整理」中的「只看本篇」可以查看当前日记的随手记素材。阅读视图也可以直接打开那一天的素材列表。
25. 阅读视图的「Markdown」可以预览标题、清单、引用和表格等排版。链接和图片以文字显示，预览全程在本地生成。
26. 随手记和搜索结果可以分页浏览。搜索结果超过一页后，可用上下键连续翻页并打开匹配内容。

前端在手机宽度下采用单列写作界面，随手记从屏幕底部展开。当前构建脚本生成 Windows 桌面应用。

日期封面随本机时钟切换暖光、蓝调和星夜。系统启用「减少动态效果」时，界面会省略过渡和跟随指针的光晕。

记录默认存放在 `%APPDATA%\GoblinDaybook\daybook.json`。备份时可以先退出程序，再复制这个文件。若要用独立目录试跑，可以在启动前设置 `DAYBOOK_DATA_DIR`。

## 构建 Windows 版

需要 Go 1.26 或更新版本、Wails v3 CLI 和 Microsoft Edge WebView2 Runtime。前端由 Go 直接嵌入，使用原生 HTML、CSS 和 JavaScript。

```powershell
go test ./...
powershell -ExecutionPolicy Bypass -File .\build\windows\build.ps1
.\bin\GoblinDaybook.exe
```

构建产物是 `bin\GoblinDaybook.exe`，双击即可运行。

## 代码入口

- `main.go` 注册 Wails 服务并创建应用窗口。
- `daybook.go` 负责本地读写、日记编辑和随手记整合。
- `frontend/app.js` 负责界面状态，通过 Wails 运行时调用 Go 服务。

## 插画

`frontend/assets/blue-hour.jpg`、`frontend/assets/ice-lake-dawn.jpg`、`frontend/assets/ice-lake-night.jpg`、`frontend/assets/forest.jpg` 和 `frontend/assets/forest-night.jpg` 由内置 ImageGen 生成后转换为 JPEG。

<details>
<summary>日期封面生成提示词</summary>

> Generate a premium original cinematic wallpaper for a minimalist desktop journaling app date card. Wide 3:1 banner composition, around 1500x550. No text, no UI, no numbers, no lettering, no logos. Concept: blue-hour quiet at a glacial lake, an elegant single sculptural translucent sapphire-blue ice ridge and distant lilac mountains toward the RIGHT third, their soft bright cyan reflection in dark smooth water, curving slightly from right foreground to midground. A sparse point of pale sunlight or near-white blue glow on right horizon, subtle atmospheric mist. Photographer's realism and clean art direction with a sculptural graphic silhouette and soft volumetric light, saturated cobalt and periwinkle restrained by deep ink navy, subtle luminous highlights. LEFT 45% especially upper and middle left is almost entirely dark smooth navy cobalt sky and its calm gradient, low detail, no mountains on left at all: white text will be placed there. Keep the visual focus right of center and image well-readable if cropped vertically. Flat full bleed rectangular artwork without a frame or border, elegant, quiet, crisp.

</details>

<details>
<summary>暖光及星夜封面生成提示词</summary>

共用构图

> Create an original wide cinematic photo-realistic editorial wallpaper 3:1 aspect ratio for the date header of a quiet journal. No text, logo, frame, interface, borders or lettering. Full-bleed. Take the viewpoint from the opposite shore of a calm glacial lake. My reference is a composed landscape with a single large sculptural translucent ice slab and jagged ridge at the extreme RIGHT in the foreground, a pointed horizon of distant mountains across the RIGHT half, and a smooth horizontal calm water reflection taking up the bottom 30%. Keep the left half largely quiet and unoccupied, especially upper and mid left where white UI type will be placed.

暖光

> Warm sunrise, honey-peach and blush on the RIGHT, a pale rose sunrise with diffuse light reflected in the iced water, muted dusty pink mountains, near ice pale warm rose mixed with frosted lilac blue. The LEFT third has smoothly graded deep plum and indigo shadows under the sky with no bright features.

星夜

> Deep blue midnight. A faint ribbon of fine mint and lavender aurora very high on the right, a few subtle stars, snowy distant peaks, quiet dark-blue lake with a sapphire and mint reflected glow toward the RIGHT. Near glacier catches the cyan edge-light on the right. The LEFT third is extremely dark navy and smooth with nearly no stars and no bright features.

共用风格

> Photographic realism, very clean composition, beautiful restrained color, sharp highlights and atmospheric distant mountains, strong coherent lighting, crisp panel-scale legibility.

</details>

`frontend/assets/goblin.png` 由内置 ImageGen 生成。

<details>
<summary>生成提示词</summary>

> Create a small editorial spot illustration for a thoughtful Chinese-language desktop diary app. A tiny moss-green goblin with generous pointed ears sits on a low forest log and writes in a cream notebook, with a few ferns and two muted apricot mushrooms. Tender, quiet expression and original character design. Printmaking-inspired gouache and colored pencil, subtle grain, hand-drawn edges, restrained forest green and warm golden tones. Compact composition with natural clean edges, isolated on a genuinely transparent background. Sized to read as a small sidebar illustration. No lettering, no words, no frame, no watermark.

</details>
