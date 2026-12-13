package main

import (
	"embed"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed frontend/index.html frontend/*.css frontend/*.js frontend/assets/*.jpg
var assets embed.FS

func main() {
	dir := os.Getenv("DAYBOOK_DATA_DIR")
	if dir == "" {
		configDir, err := os.UserConfigDir()
		if err != nil {
			log.Fatal(err)
		}
		dir = filepath.Join(configDir, "GoblinDaybook")
	}
	frontend, err := fs.Sub(assets, "frontend")
	if err != nil {
		log.Fatal(err)
	}
	service := openDaybook(filepath.Join(dir, "daybook.json"))
	var window *application.WebviewWindow
	var closing atomic.Bool
	application.RegisterEvent[bool]("daybook:close")
	app := application.New(application.Options{
		Name:        "哥布林日记",
		Description: "本地随手记和日记",
		Services:    []application.Service{application.NewService(service)},
		Assets:      application.AssetOptions{Handler: application.BundledAssetFileServer(frontend)},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "app.goblin.daybook",
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				if window != nil {
					window.Show()
					window.Focus()
				}
			},
		},
	})
	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title: "哥布林日记", URL: "/", Width: 1200, Height: 780,
		MinWidth: 890, MinHeight: 570, BackgroundColour: application.NewRGB(244, 244, 236),
	})
	service.chooseSavePath = func(filename, extension string) (string, error) {
		path, err := app.Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
			Title:    "导出哥布林日记",
			Filename: filename,
			Filters:  []application.FileFilter{{DisplayName: extension + " 文件", Pattern: "*." + extension}},
			Window:   window,
		}).PromptForSingleSelection()
		return fileDialogResult(path, err)
	}
	service.chooseBackup = func() (string, error) {
		path, err := app.Dialog.OpenFile().
			SetTitle("选择哥布林日记备份").
			AttachToWindow(window).
			AddFilter("JSON 备份", "*.json").
			PromptForSingleSelection()
		return fileDialogResult(path, err)
	}
	service.closeWindow = func() {
		closing.Store(true)
		window.Close()
	}
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if service.frontendReady.Load() && !closing.Load() {
			event.Cancel()
			app.Event.Emit("daybook:close", true)
		}
	})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

func fileDialogResult(path string, err error) (string, error) {
	// Wails' Windows file dialog returns an internal error when dismissed.
	if err != nil && err.Error() == "cancelled by user" {
		return "", nil
	}
	return path, err
}
