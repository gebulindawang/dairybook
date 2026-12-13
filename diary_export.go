package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// ExportMarkdown exports one diary, or all diaries when date is empty.
func (s *DiaryService) ExportMarkdown(date string) (bool, error) {
	book, err := s.Load()
	if err != nil {
		return false, err
	}
	diaries := book.Diaries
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
	return s.saveExport(name, "md", func(path string) error {
		return writeAtomically(path, func(file *os.File) error {
			return writeMarkdown(file, diaries)
		})
	})
}

func (s *DiaryService) ExportBackup() (bool, error) {
	book, err := s.snapshot()
	if err != nil {
		return false, err
	}
	name := "哥布林日记备份-" + time.Now().Format(time.DateOnly) + ".json"
	return s.saveExport(name, "json", func(path string) error {
		return writeDaybook(path, book)
	})
}

func (s *DiaryService) saveExport(name, extension string, write func(string) error) (bool, error) {
	if s.chooseSavePath == nil {
		return false, errors.New("无法打开保存对话框")
	}
	path, err := s.chooseSavePath(name, extension)
	if err != nil || path == "" {
		return false, err
	}
	if !strings.EqualFold(filepath.Ext(path), "."+extension) {
		return false, fmt.Errorf("请选择 .%s 文件名", extension)
	}
	source, err := filepath.Abs(s.path)
	if err != nil {
		return false, err
	}
	destination, err := filepath.Abs(path)
	if err != nil {
		return false, err
	}
	original, originalErr := os.Stat(source)
	target, targetErr := os.Stat(destination)
	sameFile := originalErr == nil && targetErr == nil && os.SameFile(original, target)
	if strings.EqualFold(source, destination) || sameFile {
		return false, errors.New("请选择其他位置，应用正在使用这个日记文件")
	}
	if err := write(destination); err != nil {
		return false, fmt.Errorf("无法导出日记：%w", err)
	}
	return true, nil
}

func writeMarkdown(w io.Writer, diaries []Diary) error {
	if len(diaries) > 1 {
		diaries = slices.Clone(diaries)
		slices.SortFunc(diaries, func(a, b Diary) int { return strings.Compare(a.Date, b.Date) })
	}
	// bufio retains the first write error and returns it from Flush.
	result := bufio.NewWriterSize(w, 64*1024)
	for i, diary := range diaries {
		if i > 0 {
			result.WriteString("\n---\n\n")
		}
		result.WriteString("# " + diary.Date)
		if title := strings.Join(strings.Fields(diary.Title), " "); title != "" {
			result.WriteString(" · " + title)
		}
		result.WriteString("\n\n")
		if mood := diaryMoodLabels[diary.Mood]; mood != "" {
			result.WriteString("心情 · " + mood + "\n\n")
		}
		if diary.Favorite {
			result.WriteString("已收藏\n\n")
		}
		if len(diary.Tags) > 0 {
			result.WriteString("标签 · " + strings.Join(diary.Tags, "、") + "\n\n")
		}
		if diary.Body != "" {
			result.WriteString(diary.Body)
			if !strings.HasSuffix(diary.Body, "\n") {
				result.WriteByte('\n')
			}
		}
	}
	return result.Flush()
}

var diaryMoodLabels = map[string]string{
	"bright": "开心",
	"calm":   "平静",
	"okay":   "一般",
	"low":    "低落",
	"tense":  "烦躁",
}
