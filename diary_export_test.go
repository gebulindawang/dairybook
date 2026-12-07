package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestExportMarkdownMakesStandaloneChronologicalFile(t *testing.T) {
	dir := t.TempDir()
	service := openDaybook(filepath.Join(dir, "daybook.json"))
	const later = "2026-12-08"
	if _, err := service.SaveDiary(later, "夜晚", "一行\n另一行"); err != nil {
		t.Fatal(err)
	}
	if _, err := service.SetDiaryMood(later, "calm"); err != nil {
		t.Fatal(err)
	}
	if _, err := service.SetDiaryFavorite(later, true); err != nil {
		t.Fatal(err)
	}
	const earlier = "2024-02-29"
	if _, err := service.SetDiaryMood(earlier, "bright"); err != nil {
		t.Fatal(err)
	}
	service.chooseSavePath = func(name, extension string) (string, error) {
		if extension != "md" {
			t.Fatalf("unexpected extension %q", extension)
		}
		return filepath.Join(dir, name), nil
	}
	if written, err := service.ExportMarkdown(""); err != nil || !written {
		t.Fatalf("export all: %t, %v", written, err)
	}
	raw, err := os.ReadFile(filepath.Join(dir, "哥布林日记.md"))
	if err != nil {
		t.Fatal(err)
	}
	want := "# 2024-02-29\n\n心情 · 开心\n\n\n---\n\n# 2026-12-08 · 夜晚\n\n心情 · 平静\n\n已收藏\n\n一行\n另一行\n"
	if string(raw) != want {
		t.Fatalf("unexpected markdown %q", raw)
	}
	if written, err := service.ExportMarkdown(later); err != nil || !written {
		t.Fatalf("export single: %t, %v", written, err)
	}
	raw, err = os.ReadFile(filepath.Join(dir, "日记-"+later+".md"))
	if err != nil || strings.Contains(string(raw), earlier) || !strings.Contains(string(raw), later) {
		t.Fatalf("unexpected single export: %q, %v", raw, err)
	}
	service.chooseSavePath = func(string, string) (string, error) { return "", nil }
	if written, err := service.ExportMarkdown(later); err != nil || written {
		t.Fatalf("cancelled export: %t, %v", written, err)
	}
}
