# 哥布林日记

一个用 Go 和 Wails v3 写的 Windows 桌面日记。白天可以随手记几句，写日记时再把片段加到指定日期。

## 怎么用

1. 按 Ctrl+N 或点「新建随手记」，光标会直接落在输入框。按 Ctrl+Enter 保存。未提交的随手记草稿会在当前 WebView 配置中保留，重新打开时可以接着写。
2. 在随手记上点击「加入本篇」，就能追加到当前打开的日记。勾选多条可以按记录顺序批量加入，也可以选其他日期。原记录会进「已整理」，刚加入的内容可以从提示里撤销，直到正文被继续修改。
3. 用日期旁的箭头或左侧日历翻日记。标题和正文会自动保存，也可以按 Ctrl+S。只想写日记时，可以收起右侧随手记。
4. 按 Ctrl+F 搜索标题、正文和随手记。点击结果或用上下键再按 Enter，可以直接打开日记或定位随手记。
5. 随手记可移到回收站，也可恢复到原来的待整理或已整理列表。从回收站操作随手记时，已经写进日记的文字会保留下来。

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

`frontend/assets/goblin.png` 由内置 ImageGen 生成。

<details>
<summary>生成提示词</summary>

> Create a small editorial spot illustration for a thoughtful Chinese-language desktop diary app. A tiny moss-green goblin with generous pointed ears sits on a low forest log and writes in a cream notebook, with a few ferns and two muted apricot mushrooms. Tender, quiet expression and original character design. Printmaking-inspired gouache and colored pencil, subtle grain, hand-drawn edges, restrained forest green and warm golden tones. Compact composition with natural clean edges, isolated on a genuinely transparent background. Sized to read as a small sidebar illustration. No lettering, no words, no frame, no watermark.

</details>
