package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestDiaryFavoriteSurvivesEditsAndReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	service := openDaybook(path)
	const date = "2026-12-08"
	if _, err := service.SetDiaryFavorite(date, true); err == nil {
		t.Fatal("favorited an empty date")
	}
	if _, err := service.SaveDiary(date, "标题", "正文"); err != nil {
		t.Fatal(err)
	}
	if diary, err := service.SetDiaryFavorite(date, true); err != nil || !diary.Favorite {
		t.Fatalf("favorite failed: %+v, %v", diary, err)
	}
	if diary, err := service.SaveDiary(date, "新标题", "新正文"); err != nil || !diary.Favorite {
		t.Fatalf("edit lost favorite: %+v, %v", diary, err)
	}
	service = openDaybook(path)
	book, err := service.Load()
	if err != nil || !findDiary(book, date).Favorite {
		t.Fatalf("favorite did not survive reopen: %+v, %v", book, err)
	}
	if diary, err := service.SetDiaryFavorite(date, false); err != nil || diary.Favorite || diary.Title != "新标题" {
		t.Fatalf("unfavorite changed diary content: %+v, %v", diary, err)
	}
}

func TestMoodOnlyDiaryPersistsAndCanBeCleared(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	service := openDaybook(path)
	const date = "2026-12-08"
	if _, err := service.SetDiaryMood(date, "arbitrary"); err == nil {
		t.Fatal("accepted an invalid mood")
	}
	if _, err := service.SetDiaryMood(date, "calm"); err != nil {
		t.Fatal(err)
	}
	service = openDaybook(path)
	if diary, err := service.SaveDiary(date, "标题", "正文"); err != nil || diary.Mood != "calm" {
		t.Fatalf("save lost mood: %+v, %v", diary, err)
	}
	if diary, err := service.SaveDiary(date, "", ""); err != nil || diary.Mood != "calm" {
		t.Fatalf("clearing text also cleared mood: %+v, %v", diary, err)
	}
	if _, err := service.SetDiaryMood(date, ""); err != nil {
		t.Fatal(err)
	}
	book, err := openDaybook(path).Load()
	if err != nil || len(book.Diaries) != 0 {
		t.Fatalf("cleared mood left an empty diary: %+v, %v", book, err)
	}
}

func TestDiaryTagsPersistAcrossEdits(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	s := openDaybook(path)
	const date = "2026-12-08"
	if _, err := s.SaveDiary(date, "日记", "正文"); err != nil {
		t.Fatal(err)
	}
	want := []string{"旅行", "Go"}
	diary, err := s.SetDiaryTags(date, []string{" 旅行 ", "Go", "go", "", "旅行"})
	if err != nil || !slices.Equal(diary.Tags, want) {
		t.Fatalf("unexpected tags: %v, %v", diary.Tags, err)
	}
	if _, err := s.SetDiaryTags(date, []string{"two\nlines"}); err == nil {
		t.Fatal("accepted a multi-line tag")
	}
	if diary, err := openDaybook(path).SaveDiary(date, "修改后", "新的正文"); err != nil || !slices.Equal(diary.Tags, want) {
		t.Fatalf("retagged after editing: %v, %v", diary.Tags, err)
	}
}

func TestNoteDraftPersistsUntilSubmitted(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	s := openDaybook(path)
	const text = "  先留着这句话\n"
	if err := s.SaveNoteDraft(text); err != nil {
		t.Fatal(err)
	}
	s = openDaybook(path)
	book, err := s.Load()
	if err != nil || book.NoteDraft == nil || *book.NoteDraft != text || len(book.Notes) != 0 {
		t.Fatalf("unfinished note was lost or submitted: %+v, %v", book, err)
	}
	if _, err := s.AddNote(text); err != nil {
		t.Fatal(err)
	}
	book, err = openDaybook(path).Load()
	if err != nil || book.NoteDraft == nil || *book.NoteDraft != "" || len(book.Notes) != 1 ||
		book.Notes[0].Text != "先留着这句话" {
		t.Fatalf("submitting did not atomically clear draft: %+v, %v", book, err)
	}
}

func TestPinnedNoteSurvivesArchiveUndo(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	s := openDaybook(path)
	book, err := s.AddNote("置顶后还要再整理")
	if err != nil {
		t.Fatal(err)
	}
	id := book.Notes[0].ID
	if _, err := s.SetNotePinned(id, true); err != nil {
		t.Fatal(err)
	}
	s = openDaybook(path)
	book, err = s.MergeNotes("2026-12-08", []string{id})
	if err != nil || !book.Notes[0].Pinned {
		t.Fatalf("archive lost pin: %+v, %v", book, err)
	}
	if _, err := s.SetNotePinned(id, false); err == nil {
		t.Fatal("changed pin while note was archived")
	}
	book, err = s.UndoMerge()
	if err != nil || !book.Notes[0].Pinned || book.Notes[0].DiaryDate != "" {
		t.Fatalf("undo did not restore the pinned note: %+v, %v", book, err)
	}
}

func TestBatchTrashAndRestoreAreAtomic(t *testing.T) {
	s := openDaybook(filepath.Join(t.TempDir(), "daybook.json"))
	for _, text := range []string{"待整理", "已整理"} {
		if _, err := s.AddNote(text); err != nil {
			t.Fatal(err)
		}
	}
	book, err := s.Load()
	if err != nil {
		t.Fatal(err)
	}
	const date = "2026-12-08"
	a, b := book.Notes[0].ID, book.Notes[1].ID
	if _, err := s.MergeNotes(date, []string{b}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.TrashNotes([]string{a, "missing"}); err == nil {
		t.Fatal("allowed a partially invalid bulk trash")
	}
	book, err = s.Load()
	if err != nil || book.Notes[0].TrashedAt != nil {
		t.Fatalf("failed request changed note: %+v, %v", book, err)
	}
	book, err = s.TrashNotes([]string{a, b})
	if err != nil || book.Notes[0].TrashedAt == nil || book.Notes[1].TrashedAt == nil {
		t.Fatalf("batch trash failed: %+v, %v", book, err)
	}
	book, err = s.RestoreNotes([]string{a, b})
	if err != nil || book.Notes[0].TrashedAt != nil || book.Notes[1].TrashedAt != nil ||
		book.Notes[0].DiaryDate != "" || book.Notes[1].DiaryDate != date || findDiary(book, date).Body != "已整理" {
		t.Fatalf("batch restore changed links or diary: %+v, %v", book, err)
	}
}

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

func TestMergeNotesByCreatedDateAndUndoAsOneBatch(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	zone := time.FixedZone("UTC+08", 8*60*60)
	const first = "2026-12-07"
	const second = "2026-12-08"
	if err := writeDaybook(path, Daybook{
		Diaries: []Diary{{Date: first, Body: "已有正文", Mood: "calm"}},
		Notes: []Note{
			{ID: "a", Text: "07 日第一条", CreatedAt: time.Date(2026, 12, 7, 0, 10, 0, 0, zone)},
			{ID: "b", Text: "07 日第二条", CreatedAt: time.Date(2026, 12, 7, 8, 0, 0, 0, zone)},
			{ID: "c", Text: "08 日", CreatedAt: time.Date(2026, 12, 8, 0, 10, 0, 0, zone)},
		},
	}); err != nil {
		t.Fatal(err)
	}
	service := openDaybook(path)
	if _, err := service.MergeNotesByCreatedDate([]string{"a", "unknown"}); err == nil {
		t.Fatal("accepted a missing note")
	}
	book, err := service.MergeNotesByCreatedDate([]string{"c", "b", "a"})
	if err != nil {
		t.Fatal(err)
	}
	if diary := findDiary(book, first); diary.Body != "已有正文\n\n07 日第一条\n\n07 日第二条" || diary.Mood != "calm" {
		t.Fatalf("unexpected first diary: %+v", diary)
	}
	if diary := findDiary(book, second); diary.Body != "08 日" || book.Notes[2].DiaryDate != second {
		t.Fatalf("unexpected second diary: %+v", diary)
	}
	if _, err := service.SetDiaryTags(second, []string{"标签"}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.SetDiaryMood(second, "bright"); err != nil {
		t.Fatal(err)
	}
	undone, err := service.UndoMerge()
	if err != nil {
		t.Fatal(err)
	}
	if diary := findDiary(undone, second); diary.Body != "" || diary.Mood != "bright" || !slices.Equal(diary.Tags, []string{"标签"}) {
		t.Fatalf("undo lost later metadata: %+v", diary)
	}
	if findDiary(undone, first).Body != "已有正文" || undone.Notes[0].DiaryDate != "" || undone.Notes[2].DiaryDate != "" {
		t.Fatalf("batch not fully undone: %+v", undone)
	}
	merged, err := service.MergeNotesByCreatedDate([]string{"a", "c"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.SaveDiary(second, "追加编辑", "另一篇已修改"); err != nil {
		t.Fatal(err)
	}
	if _, err := service.UndoMerge(); err == nil {
		t.Fatal("accepted undo after a second diary was edited")
	}
	reopened, err := openDaybook(path).Load()
	if err != nil || findDiary(reopened, first).Body != findDiary(merged, first).Body || reopened.Notes[0].DiaryDate != first {
		t.Fatalf("rejected undo changed the first diary: %+v, %v", reopened, err)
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

func TestTrashAndRestoreOrganizedNotePreserveDiary(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	service := openDaybook(path)
	const date = "2026-12-01"
	const text = "已经整理的随手记"
	book, err := service.AddNote(text)
	if err != nil {
		t.Fatal(err)
	}
	id := book.Notes[0].ID
	if _, err := service.MergeNotes(date, []string{id}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.TrashNote(id); err != nil {
		t.Fatal(err)
	}

	reopened := openDaybook(path)
	book, err = reopened.Load()
	if err != nil {
		t.Fatal(err)
	}
	if note := book.Notes[0]; note.TrashedAt == nil || note.DiaryDate != date || note.Text != text {
		t.Fatalf("trash did not preserve the note and its diary link: %+v", note)
	}
	if diary := findDiary(book, date); diary.Body != text {
		t.Fatalf("trash modified the diary: %+v", diary)
	}

	if _, err := reopened.RestoreNote(id); err != nil {
		t.Fatal(err)
	}
	book, err = openDaybook(path).Load()
	if err != nil {
		t.Fatal(err)
	}
	if note := book.Notes[0]; note.TrashedAt != nil || note.DiaryDate != date || note.Text != text {
		t.Fatalf("restore did not return the note to its organized state: %+v", note)
	}
	if diary := findDiary(book, date); diary.Body != text {
		t.Fatalf("restore modified the diary: %+v", diary)
	}
}

func TestTrashedNoteCannotBeEditedOrMerged(t *testing.T) {
	service := openDaybook(filepath.Join(t.TempDir(), "daybook.json"))
	const date = "2026-12-01"
	if _, err := service.AddNote("保留这条"); err != nil {
		t.Fatal(err)
	}
	book, err := service.AddNote("移到回收站")
	if err != nil {
		t.Fatal(err)
	}
	kept, trashed := book.Notes[0].ID, book.Notes[1].ID
	if _, err := service.TrashNote(trashed); err != nil {
		t.Fatal(err)
	}
	if _, err := service.EditNote(trashed, "新的正文"); err == nil {
		t.Fatal("editing a trashed note should fail")
	}
	if _, err := service.MergeNotes(date, []string{kept, trashed}); err == nil {
		t.Fatal("merging a selection that contains a trashed note should fail")
	}
	book, err = service.RestoreNote(trashed)
	if err != nil {
		t.Fatal(err)
	}
	if len(book.Diaries) != 0 || book.Notes[0].DiaryDate != "" || book.Notes[1].DiaryDate != "" {
		t.Fatalf("rejected merge modified stored data: %+v", book)
	}
	if note := book.Notes[1]; note.TrashedAt != nil || note.Text != "移到回收站" {
		t.Fatalf("restore did not return the original pending note: %+v", note)
	}
}

func TestUndoMergeKeepsTrashedNoteInTrash(t *testing.T) {
	service := openDaybook(filepath.Join(t.TempDir(), "daybook.json"))
	book, err := service.AddNote("可恢复的随手记")
	if err != nil {
		t.Fatal(err)
	}
	id := book.Notes[0].ID
	if _, err := service.MergeNotes("2026-12-01", []string{id}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.TrashNote(id); err != nil {
		t.Fatal(err)
	}
	book, err = service.UndoMerge()
	if err != nil {
		t.Fatal(err)
	}
	if note := book.Notes[0]; note.TrashedAt == nil || note.DiaryDate != "" {
		t.Fatalf("undo should clear the link and retain the note in trash: %+v", note)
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
