package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestMergeNotesPersistsDiaryAndCanUndo(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	service := openDaybook(path)
	const date = "2026-11-30"
	if _, err := service.SaveDiary(date, "标题", "已有正文"); err != nil {
		t.Fatal(err)
	}
	if _, err := service.AddNote("第一条"); err != nil {
		t.Fatal(err)
	}
	book, err := service.AddNote("第二条")
	if err != nil {
		t.Fatal(err)
	}
	first, second := book.Notes[0].ID, book.Notes[1].ID
	if _, err := service.MergeNotes(date, []string{first, "不存在"}); err == nil {
		t.Fatal("expected invalid selection to fail")
	}
	if _, err := service.MergeNotes(date, []string{second, first}); err != nil {
		t.Fatal(err)
	}
	reopened, err := openDaybook(path).Load()
	if err != nil {
		t.Fatal(err)
	}
	diary := findDiary(reopened, date)
	if diary.Title != "标题" || diary.Body != "已有正文\n\n第一条\n\n第二条" {
		t.Fatalf("unexpected diary after reopening: %+v", diary)
	}
	for _, note := range reopened.Notes {
		if note.DiaryDate != date {
			t.Fatalf("unarchived note after reopening: %+v", note)
		}
	}
	undone, err := service.UndoMerge()
	if err != nil {
		t.Fatal(err)
	}
	if findDiary(undone, date).Body != "已有正文" || undone.Notes[0].DiaryDate != "" || undone.Notes[1].DiaryDate != "" {
		t.Fatalf("undo did not restore the diary and note statuses: %+v", undone)
	}
}

func TestUndoDoesNotDiscardLaterDiaryEdits(t *testing.T) {
	service := openDaybook(filepath.Join(t.TempDir(), "daybook.json"))
	const date = "2026-12-01"
	book, err := service.AddNote("原始随手记")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.MergeNotes(date, []string{book.Notes[0].ID}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.SaveDiary(date, "新的标题", "重新整理的正文"); err != nil {
		t.Fatal(err)
	}
	if _, err := service.UndoMerge(); err == nil {
		t.Fatal("undo accepted after an edit to merged text")
	}
	book, err = service.Load()
	if err != nil {
		t.Fatal(err)
	}
	if findDiary(book, date).Body != "重新整理的正文" || book.Notes[0].DiaryDate != date {
		t.Fatalf("rejected undo changed persisted state: %+v", book)
	}
}

func TestFailedWriteDoesNotChangeInMemoryData(t *testing.T) {
	blockedDir := filepath.Join(t.TempDir(), "blocked")
	service := openDaybook(filepath.Join(blockedDir, "daybook.json"))
	if err := os.WriteFile(blockedDir, []byte("not a directory"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := service.AddNote("未成功保存"); err == nil {
		t.Fatal("expected the write to fail")
	}
	book, err := service.Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(book.Notes) != 0 {
		t.Fatalf("failed save changed in-memory state: %+v", book.Notes)
	}
}
