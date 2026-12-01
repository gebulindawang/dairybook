# 哥布林日记

一个用 Go 和 Wails v3 写的 Windows 桌面日记。白天可以随手记几句，写日记时再把片段加到指定日期。

## 怎么用

1. 在右侧写一条随手记，点击「记一条」或按 Ctrl+Enter。
2. 勾选片段，点击「加入日记」，确认日期。文字会按记录顺序追加到日记正文，原随手记移到「已整理」。提示里的「撤销」可以收回本次加入，直到正文被继续修改。
3. 用左侧日历打开任意一天。标题和正文会自动保存，也可以按 Ctrl+S。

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

+> Create a small editorial spot illustration for a thoughtful Chinese-language desktop diary app. A tiny moss-green goblin with generous pointed ears sits on a low forest log and writes in a cream notebook, with a few ferns and two muted apricot mushrooms. Tender, quiet expression and original character design. Printmaking-inspired gouache and colored pencil, subtle grain, hand-drawn edges, restrained forest green and warm golden tones. Compact composition with natural clean edges, isolated on a genuinely transparent background. Sized to read as a small sidebar illustration. No lettering, no words, no frame, no watermark.

</details>
