package main

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func benchmarkBook() Daybook {
	var book Daybook
	start := time.Date(2015, 1, 1, 12, 0, 0, 0, time.UTC)
	body := strings.Repeat("今天天气很好，记下沿途看到的风景。\n", 12)
	for i := range 3000 {
		created := start.AddDate(0, 0, i)
		date := created.Format(time.DateOnly)
		book.Diaries = append(book.Diaries, Diary{Date: date, Title: "散步", Body: body})
		book.Notes = append(book.Notes, Note{ID: fmt.Sprint(i), Text: "一条随手记", CreatedAt: created})
		if i%3 == 0 {
			book.History = append(book.History, DiaryVersion{ID: date, Date: date, Body: body, SavedAt: created})
		}
	}
	return book
}

func BenchmarkAutosave(b *testing.B) {
	s := openDaybook(filepath.Join(b.TempDir(), "daybook.json"))
	s.data = benchmarkBook()
	date := s.data.Diaries[1500].Date
	b.ReportAllocs()
	for i := 0; b.Loop(); i++ {
		if _, err := s.SaveDiary(date, "散步", fmt.Sprint(i)); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkMergeByDayAndUndo(b *testing.B) {
	s := openDaybook(filepath.Join(b.TempDir(), "daybook.json"))
	s.data = benchmarkBook()
	ids := make([]string, len(s.data.Notes))
	for i, note := range s.data.Notes {
		ids[i] = note.ID
	}
	b.ReportAllocs()
	for b.Loop() {
		if _, err := s.MergeNotesByCreatedDate(ids); err != nil {
			b.Fatal(err)
		}
		if _, err := s.UndoMerge(); err != nil {
			b.Fatal(err)
		}
	}
}
