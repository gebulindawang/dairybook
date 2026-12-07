package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestBackupImportPreviewsAndKeepsLocalConflicts(t *testing.T) {
	dir := t.TempDir()
	live := filepath.Join(dir, "daybook.json")
	backup := filepath.Join(dir, "restore.json")
	const shared = "2026-12-08"
	const older = "2025-12-08"
	now := time.Now()
	if err := writeDaybook(live, Daybook{
		Diaries: []Diary{{Date: shared, Title: "本机", Body: "原来的正文"}},
		Notes:   []Note{{ID: "same", Text: "本机便签", CreatedAt: now}},
	}); err != nil {
		t.Fatal(err)
	}
	if err := writeDaybook(backup, Daybook{
		Diaries: []Diary{{Date: shared, Body: "备份的正文"}, {Date: older, Mood: "calm"}},
		Notes: []Note{
			{ID: "same", Text: "备份便签", CreatedAt: now},
			{ID: "conflict", Text: "关联冲突", CreatedAt: now.Add(-time.Hour), DiaryDate: shared},
			{ID: "archive", Text: "已整理", CreatedAt: now.Add(-2 * time.Hour), DiaryDate: older, TrashedAt: &now},
		},
	}); err != nil {
		t.Fatal(err)
	}
	s := openDaybook(live)
	s.chooseBackup = func() (string, error) { return backup, nil }
	preview, err := s.PreviewBackupImport()
	if err != nil {
		t.Fatal(err)
	}
	if preview.Diaries != 1 || preview.Notes != 2 || preview.SkippedDiary != 1 || preview.SkippedNotes != 1 || preview.UnlinkedNotes != 1 {
		t.Fatalf("unexpected preview: %+v", preview)
	}
	unchanged, err := openDaybook(live).Load()
	if err != nil || len(unchanged.Diaries) != 1 || len(unchanged.Notes) != 1 {
		t.Fatalf("preview changed disk: %+v, %v", unchanged, err)
	}
	if _, err := s.ImportBackup("stale"); err == nil {
		t.Fatal("accepted an invalid preview ID")
	}
	if _, err := s.ImportBackup(preview.ID); err != nil {
		t.Fatal(err)
	}
	result, err := openDaybook(live).Load()
	if err != nil {
		t.Fatal(err)
	}
	if findDiary(result, shared).Body != "原来的正文" || findDiary(result, older).Mood != "calm" {
		t.Fatalf("wrong diaries: %+v", result.Diaries)
	}
	if len(result.Notes) != 3 || result.Notes[0].DiaryDate != older || result.Notes[0].TrashedAt == nil ||
		result.Notes[1].DiaryDate != "" || result.Notes[2].Text != "本机便签" {
		t.Fatalf("wrong notes: %+v", result.Notes)
	}
	again, err := s.PreviewBackupImport()
	if err != nil || again.Diaries != 0 || again.Notes != 0 {
		t.Fatalf("re-import should be idempotent: %+v, %v", again, err)
	}
}

func TestReadBackupRejectsInvalidAndDuplicateRecords(t *testing.T) {
	path := filepath.Join(t.TempDir(), "bad.json")
	for _, input := range []string{
		`{}`,
		`{"notes":[],"diaries":[{"date":"2025-02-29","title":"无效日期"}]}`,
		`{"notes":[],"diaries":[{"date":"2024-02-29","title":"A"},{"date":"2024-02-29","title":"B"}]}`,
		`{"notes":[{"text":"漏掉了 ID"}],"diaries":[]}`,
	} {
		if err := os.WriteFile(path, []byte(input), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readBackup(path); err == nil {
			t.Fatalf("accepted invalid backup: %s", input)
		}
	}
}

func TestBackupOnlyFillsEmptyNoteDraft(t *testing.T) {
	dir := t.TempDir()
	backup := filepath.Join(dir, "backup.json")
	original := "来自备份"
	if err := writeDaybook(backup, Daybook{NoteDraft: &original}); err != nil {
		t.Fatal(err)
	}
	s := openDaybook(filepath.Join(dir, "daybook.json"))
	s.chooseBackup = func() (string, error) { return backup, nil }
	if err := s.SaveNoteDraft("已经在本机写过"); err != nil {
		t.Fatal(err)
	}
	preview, err := s.PreviewBackupImport()
	if err != nil || !preview.SkippedDraft || preview.Draft {
		t.Fatalf("did not protect local draft: %+v, %v", preview, err)
	}
	if err := s.SaveNoteDraft(""); err != nil {
		t.Fatal(err)
	}
	preview, err = s.PreviewBackupImport()
	if err != nil || !preview.Draft || preview.SkippedDraft {
		t.Fatalf("did not recognize restorable draft: %+v, %v", preview, err)
	}
	book, err := s.ImportBackup(preview.ID)
	if err != nil || book.NoteDraft == nil || *book.NoteDraft != original {
		t.Fatalf("did not restore draft: %+v, %v", book, err)
	}
}
