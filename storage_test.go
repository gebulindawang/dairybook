package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestInvalidLocalDataCannotBeOverwritten(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	for _, raw := range []string{
		`null`, `{}`, `{"notes":[]}`, `{"diaries":[]}`, `{"notes":[],"diaries":[]}` + "\xff",
		`{"notes":[],"diaries":[{"date":"2025-02-29","body":"日期错误"}]}`,
		`{"notes":[],"diaries":[{"date":"2024-02-29","body":"甲"},{"date":"2024-02-29","body":"乙"}]}`,
		`{"notes":[],"diaries":[],"history":[{"date":"2020-03-01"}]}`,
	} {
		if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
		s := openDaybook(path)
		if _, err := s.Load(); err == nil {
			t.Fatalf("opened invalid file %s", raw)
		}
		if err := s.SaveNoteDraft("不能覆盖原文件"); err == nil {
			t.Fatal("saved despite a load error")
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != raw {
			t.Fatalf("file changed after load error: %q, %v", got, err)
		}
	}
}

func TestCompatibleWithOldJSONAndPreservesPublishedSnapshots(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	old := []byte(`{
	  "notes": null,
	  "diaries": [{"date":"2020-02-29","title":"旧标题","body":"原文","tags":["日常"]}]
	}`)
	if err := os.WriteFile(path, old, 0600); err != nil {
		t.Fatal(err)
	}
	s := openDaybook(path)
	const date = "2020-02-29"
	if _, err := s.AddNote("一条随手记"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveDiaryVersion(date); err != nil {
		t.Fatal(err)
	}
	before, err := s.snapshot()
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(before)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.EditNote(before.Notes[0].ID, "已修改"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetDiaryTags(date, []string{"生活"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveDiary(date, "", ""); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveNoteDraft("中文 & < > 😊"); err != nil {
		t.Fatal(err)
	}
	if got, err := json.Marshal(before); err != nil || !bytes.Equal(got, raw) {
		t.Fatalf("earlier response was mutated: %s, %v", got, err)
	}
	reopened, err := openDaybook(path).snapshot()
	if err != nil || len(reopened.History) != 1 || len(reopened.Diaries) != 0 ||
		reopened.NoteDraft == nil || *reopened.NoteDraft != "中文 & < > 😊" || reopened.Notes[0].Text != "已修改" {
		t.Fatalf("unexpected reopened data: %+v, %v", reopened, err)
	}
}

func TestUnchangedSavesSkipDiskWrite(t *testing.T) {
	path := filepath.Join(t.TempDir(), "daybook.json")
	s := openDaybook(path)
	const date = "2020-02-29"
	if _, err := s.SaveDiary(date, "标题", "正文"); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveNoteDraft("草稿"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveDiaryVersion(date); err != nil {
		t.Fatal(err)
	}
	then := time.Unix(1234567890, 0)
	if err := os.Chtimes(path, then, then); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveDiary(date, "标题", "正文"); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveNoteDraft("草稿"); err != nil {
		t.Fatal(err)
	}
	if history, err := s.SaveDiaryVersion(date); err != nil || len(history) != 1 {
		t.Fatalf("duplicate version: %+v, %v", history, err)
	}
	if info, err := os.Stat(path); err != nil || !info.ModTime().Equal(then) {
		t.Fatalf("unchanged file was rewritten: %v, %v", info, err)
	}
}

func TestFailedAtomicWritePreservesOriginalAndCleansTemp(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "daybook.json")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	err := writeAtomically(path, func(f *os.File) error {
		if _, err := f.WriteString("partial"); err != nil {
			return err
		}
		return io.ErrShortWrite
	})
	if !errors.Is(err, io.ErrShortWrite) {
		t.Fatalf("missing write error: %v", err)
	}
	if contents, err := os.ReadFile(path); err != nil || string(contents) != "original" {
		t.Fatalf("lost original file: %s, %v", contents, err)
	}
	if files, err := os.ReadDir(dir); err != nil || len(files) != 1 {
		t.Fatalf("temporary files left: %v, %v", files, err)
	}
}
