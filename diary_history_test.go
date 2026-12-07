package main

import (
	"path/filepath"
	"slices"
	"testing"
)

func TestRestoringDiaryVersionKeepsCurrentMetadataAndPreviousText(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	s := openDaybook(path)
	const date = "2026-12-08"
	if _, err := s.SaveDiary(date, "旧标题", "旧正文"); err != nil {
		t.Fatal(err)
	}
	versions, err := s.SaveDiaryVersion(date)
	if err != nil || len(versions) != 1 {
		t.Fatalf("save version failed: %+v, %v", versions, err)
	}
	if _, err := s.SaveDiary(date, "新标题", "新正文"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetDiaryMood(date, "calm"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetDiaryTags(date, []string{"记录"}); err != nil {
		t.Fatal(err)
	}
	s = openDaybook(path)
	restored, err := s.RestoreDiaryVersion(date, versions[0].ID)
	if err != nil || restored.Title != "旧标题" || restored.Body != "旧正文" || restored.Mood != "calm" ||
		!slices.Equal(restored.Tags, []string{"记录"}) {
		t.Fatalf("restore lost title, body, or metadata: %+v, %v", restored, err)
	}
	versions, err = s.DiaryVersions(date)
	if err != nil || len(versions) != 2 || versions[0].Body != "新正文" {
		t.Fatalf("restore did not keep newer text: %+v, %v", versions, err)
	}
	if view, err := s.Load(); err != nil || len(view.History) != 0 {
		t.Fatalf("working view contained history: %+v, %v", view.History, err)
	}
}

func TestBackupImportKeepsVersionsForDatesWithoutADiary(t *testing.T) {
	dir := t.TempDir()
	original := openDaybook(filepath.Join(dir, "original.json"))
	const date = "2026-12-08"
	if _, err := original.SaveDiary(date, "", "可以恢复的正文"); err != nil {
		t.Fatal(err)
	}
	if _, err := original.SaveDiaryVersion(date); err != nil {
		t.Fatal(err)
	}
	if _, err := original.SaveDiary(date, "", ""); err != nil {
		t.Fatal(err)
	}
	backup := filepath.Join(dir, "backup.json")
	original.chooseSavePath = func(string, string) (string, error) { return backup, nil }
	if written, err := original.ExportBackup(); err != nil || !written {
		t.Fatalf("export failed: %v, %v", written, err)
	}
	restored := openDaybook(filepath.Join(dir, "restored.json"))
	restored.chooseBackup = func() (string, error) { return backup, nil }
	preview, err := restored.PreviewBackupImport()
	if err != nil || preview.Diaries != 0 || preview.Versions != 1 {
		t.Fatalf("unexpected import preview: %+v, %v", preview, err)
	}
	if _, err := restored.ImportBackup(preview.ID); err != nil {
		t.Fatal(err)
	}
	versions, err := restored.DiaryVersions(date)
	if err != nil || len(versions) != 1 || versions[0].Body != "可以恢复的正文" {
		t.Fatalf("import lost old version: %+v, %v", versions, err)
	}
}

func TestClearingBodyAutomaticallySavesRecoverableVersion(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	service := openDaybook(path)
	const date = "2026-12-08"
	if _, err := service.SaveDiary(date, "标题", "清空前的正文"); err != nil {
		t.Fatal(err)
	}
	if _, err := service.SaveDiary(date, "标题", "正文中只删了几字"); err != nil {
		t.Fatal(err)
	}
	if history, err := service.DiaryVersions(date); err != nil || len(history) != 0 {
		t.Fatalf("ordinary autosave unexpectedly created a snapshot: %+v, %v", history, err)
	}
	if _, err := service.SaveDiary(date, "标题", " "); err != nil {
		t.Fatal(err)
	}
	history, err := openDaybook(path).DiaryVersions(date)
	if err != nil || len(history) != 1 || history[0].Body != "正文中只删了几字" {
		t.Fatalf("clearing body lost the earlier version: %+v, %v", history, err)
	}
}
