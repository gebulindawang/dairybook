package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"unicode/utf8"
)

type BackupPreview struct {
	ID              string `json:"id"`
	Diaries         int    `json:"diaries"`
	Notes           int    `json:"notes"`
	Versions        int    `json:"versions"`
	SkippedDiary    int    `json:"skippedDiary"`
	SkippedNotes    int    `json:"skippedNotes"`
	SkippedVersions int    `json:"skippedVersions"`
	UnlinkedNotes   int    `json:"unlinkedNotes"`
	Draft           bool   `json:"draft"`
	SkippedDraft    bool   `json:"skippedDraft"`
}

type backupImport struct {
	source  Daybook
	preview BackupPreview
}

func (s *DiaryService) PreviewBackupImport() (*BackupPreview, error) {
	if s.chooseBackup == nil {
		return nil, errors.New("无法打开备份选择窗口")
	}
	path, err := s.chooseBackup()
	if err != nil || path == "" {
		return nil, err
	}
	source, err := readBackup(path)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.loadError != nil {
		return nil, s.loadError
	}
	preview := mergeBackup(nil, s.data, source)
	preview.ID = rand.Text()
	s.pendingImport = &backupImport{source: source, preview: preview}
	return &preview, nil
}

func (s *DiaryService) CancelBackupImport(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pendingImport != nil && s.pendingImport.preview.ID == id {
		s.pendingImport = nil
	}
}

func (s *DiaryService) ImportBackup(id string) (Daybook, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.loadError != nil {
		return Daybook{}, s.loadError
	}
	planned := s.pendingImport
	if planned == nil || planned.preview.ID != id {
		return Daybook{}, errors.New("请重新选择备份文件")
	}
	next := s.copyData()
	preview := mergeBackup(&next, s.data, planned.source)
	preview.ID = id
	if preview != planned.preview {
		return Daybook{}, errors.New("当前记录已变化，请重新预览备份")
	}
	if preview.Diaries > 0 || preview.Notes > 0 || preview.Versions > 0 || preview.Draft {
		if err := s.persist(next); err != nil {
			return Daybook{}, err
		}
	}
	s.pendingImport = nil
	return s.data.currentView(), nil
}

func readBackup(path string) (Daybook, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return Daybook{}, fmt.Errorf("无法读取备份：%w", err)
	}
	return decodeDaybook(raw)
}

func decodeDaybook(raw []byte) (Daybook, error) {
	if !utf8.Valid(raw) {
		return Daybook{}, errors.New("日记文件不是有效的 UTF-8 文本")
	}
	var book Daybook
	if err := json.Unmarshal(raw, &book); err != nil {
		return Daybook{}, fmt.Errorf("日记文件格式不正确：%w", err)
	}
	if book.Notes == nil || book.Diaries == nil {
		// Older exports may encode empty slices as null. Missing fields, on the
		// other hand, must not turn an unrelated file into a writable empty book.
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(raw, &fields); err != nil || fields["notes"] == nil || fields["diaries"] == nil {
			return Daybook{}, errors.New("文件缺少日记或随手记列表")
		}
	}
	dates := make(map[string]bool, len(book.Diaries))
	for index, diary := range book.Diaries {
		if validateDate(diary.Date) != nil || dates[diary.Date] ||
			(diary.Mood != "" && diaryMoodLabels[diary.Mood] == "") || (!diary.hasText() && diary.Mood == "") {
			return Daybook{}, errors.New("文件包含空白、无效或重复日期的日记")
		}
		tags, err := normalizeTags(diary.Tags)
		if err != nil {
			return Daybook{}, err
		}
		book.Diaries[index].Tags = tags
		dates[diary.Date] = true
	}
	ids := make(map[string]bool, len(book.Notes))
	for _, note := range book.Notes {
		if strings.TrimSpace(note.ID) == "" || ids[note.ID] || note.CreatedAt.IsZero() ||
			strings.TrimSpace(note.Text) == "" || (note.DiaryDate != "" && validateDate(note.DiaryDate) != nil) {
			return Daybook{}, errors.New("文件包含无效或重复的随手记")
		}
		ids[note.ID] = true
	}
	versionIDs := make(map[string]bool, len(book.History))
	for _, version := range book.History {
		if strings.TrimSpace(version.ID) == "" || versionIDs[version.ID] || version.SavedAt.IsZero() ||
			validateDate(version.Date) != nil || !(Diary{Title: version.Title, Body: version.Body}).hasText() {
			return Daybook{}, errors.New("文件包含无效或重复的日记版本")
		}
		versionIDs[version.ID] = true
	}
	return book, nil
}

// With no destination, count the changes without applying them.
func mergeBackup(destination *Daybook, current, source Daybook) BackupPreview {
	var preview BackupPreview
	dates := make(map[string]string, len(current.Diaries))
	for _, diary := range current.Diaries {
		dates[diary.Date] = diary.Body
	}
	matchedBodies := make(map[string]bool)
	for _, diary := range source.Diaries {
		if original, found := dates[diary.Date]; found {
			preview.SkippedDiary++
			matchedBodies[diary.Date] = original == diary.Body
			continue
		}
		preview.Diaries++
		if destination != nil {
			destination.Diaries = append(destination.Diaries, diary)
		}
	}
	ids := make(map[string]bool, len(current.Notes))
	for _, note := range current.Notes {
		ids[note.ID] = true
	}
	for _, note := range source.Notes {
		if ids[note.ID] {
			preview.SkippedNotes++
			continue
		}
		preview.Notes++
		if _, found := dates[note.DiaryDate]; found && !matchedBodies[note.DiaryDate] {
			note.DiaryDate = ""
			preview.UnlinkedNotes++
		}
		if destination != nil {
			destination.Notes = append(destination.Notes, note)
		}
	}
	if destination != nil && preview.Notes > 0 {
		slices.SortStableFunc(destination.Notes, func(a, b Note) int { return a.CreatedAt.Compare(b.CreatedAt) })
	}
	versions := make(map[string]bool, len(current.History))
	for _, version := range current.History {
		versions[version.ID] = true
	}
	for _, version := range source.History {
		if versions[version.ID] {
			preview.SkippedVersions++
			continue
		}
		preview.Versions++
		if destination != nil {
			destination.History = append(destination.History, version)
		}
	}
	if source.NoteDraft != nil && *source.NoteDraft != "" {
		preview.SkippedDraft = current.NoteDraft != nil && *current.NoteDraft != ""
		preview.Draft = !preview.SkippedDraft
		if destination != nil && preview.Draft {
			destination.NoteDraft = source.NoteDraft
		}
	}
	return preview
}
