package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// ExportMarkdown exports one diary, or all diaries when date is empty.
func (s *DiaryService) ExportMarkdown(date string) (bool, error) {
	book, err := s.Load()
	if err != nil {
		return false, err
	}
	diaries := slices.Clone(book.Diaries)
	name := "哥布林日记.md"
	if date != "" {
		if err := validateDate(date); err != nil {
			return false, err
		}
		diary := findDiary(book, date)
		if !diary.hasText() && diary.Mood == "" {
			return false, errors.New("这一天还没有可以导出的记录")
		}
		diaries = []Diary{diary}
		name = "日记-" + date + ".md"
	}
	if len(diaries) == 0 {
		return false, errors.New("还没有可以导出的日记")
	}
	if s.chooseSavePath == nil {
		return false, errors.New("无法打开保存对话框")
	}
	path, err := s.chooseSavePath(name, "md")
	if err != nil || path == "" {
		return false, err
	}
	if !strings.EqualFold(filepath.Ext(path), ".md") {
		return false, errors.New("请选择 .md 文件名")
	}
	if err := writeAtomically(path, func(file *os.File) error {
		_, err := file.WriteString(markdownDiaries(diaries))
		return err
	}); err != nil {
		return false, fmt.Errorf("无法导出日记：%w", err)
	}
	return true, nil
}

func markdownDiaries(diaries []Diary) string {
	slices.SortFunc(diaries, func(a, b Diary) int { return strings.Compare(a.Date, b.Date) })
	var result strings.Builder
	for i, diary := range diaries {
		if i > 0 {
			result.WriteString("\n---\n\n")
		}
		result.WriteString("# " + diary.Date)
		if title := strings.Join(strings.Fields(diary.Title), " "); title != "" {
			result.WriteString(" · " + title)
		}
		result.WriteString("\n\n")
		if mood := exportMoodNames[diary.Mood]; mood != "" {
			result.WriteString("心情 · " + mood + "\n\n")
		}
		if diary.Favorite {
			result.WriteString("已收藏\n\n")
		}
		if diary.Body != "" {
			result.WriteString(diary.Body)
			if !strings.HasSuffix(diary.Body, "\n") {
				result.WriteByte('\n')
			}
		}
	}
	return result.String()
}

var exportMoodNames = map[string]string{
	"bright": "开心",
	"calm":   "平静",
	"okay":   "一般",
	"low":    "低落",
	"tense":  "烦躁",
}
