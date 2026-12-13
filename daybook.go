package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type Note struct {
	ID        string     `json:"id"`
	Text      string     `json:"text"`
	CreatedAt time.Time  `json:"createdAt"`
	DiaryDate string     `json:"diaryDate,omitempty"`
	TrashedAt *time.Time `json:"trashedAt,omitempty"`
	Pinned    bool       `json:"pinned,omitempty"`
}

type Diary struct {
	Date     string   `json:"date"`
	Title    string   `json:"title"`
	Body     string   `json:"body"`
	Favorite bool     `json:"favorite,omitempty"`
	Mood     string   `json:"mood,omitempty"`
	Tags     []string `json:"tags,omitempty"`
}

type Daybook struct {
	Notes     []Note         `json:"notes"`
	Diaries   []Diary        `json:"diaries"`
	History   []DiaryVersion `json:"history,omitempty"`
	NoteDraft *string        `json:"noteDraft,omitempty"`
}

type noteMerge struct {
	oldBody string
	newBody string
}

type noteBatchMerge struct {
	diaries map[string]noteMerge
	ids     map[string]bool
}

type DiaryService struct {
	mu             sync.Mutex
	path           string
	data           Daybook
	loadError      error
	lastMerge      *noteBatchMerge
	pendingImport  *backupImport
	frontendReady  atomic.Bool
	closeWindow    func()
	chooseSavePath func(filename, extension string) (string, error)
	chooseBackup   func() (string, error)
}

func openDaybook(path string) *DiaryService {
	service := &DiaryService{path: path, data: Daybook{Notes: []Note{}, Diaries: []Diary{}}}
	contents, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return service
	}
	if err == nil {
		service.data, err = decodeDaybook(contents)
	}
	if err != nil {
		service.loadError = fmt.Errorf("无法读取本地日记文件 %s：%w", path, err)
	}
	return service
}

func (s *DiaryService) FrontendReady() { s.frontendReady.Store(true) }

func (s *DiaryService) CloseWindow() {
	if s.closeWindow != nil {
		s.closeWindow()
	}
}

func (s *DiaryService) Load() (Daybook, error) {
	book, err := s.snapshot()
	return book.currentView(), err
}

func (s *DiaryService) snapshot() (Daybook, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data, s.loadError
}

func (s *DiaryService) AddNote(text string) (Daybook, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return Daybook{}, errors.New("请先写下随手记")
	}
	return s.change(func(next *Daybook) error {
		next.Notes = append(slices.Clip(next.Notes), Note{ID: rand.Text(), Text: text, CreatedAt: time.Now()})
		empty := ""
		next.NoteDraft = &empty
		return nil
	})
}

func (s *DiaryService) SaveNoteDraft(text string) error {
	_, err := s.change(func(next *Daybook) error {
		if next.NoteDraft != nil && *next.NoteDraft == text {
			return errUnchanged
		}
		next.NoteDraft = &text
		return nil
	})
	return err
}

func (s *DiaryService) EditNote(id, text string) (Daybook, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return Daybook{}, errors.New("随手记不能为空")
	}
	return s.changeNotes(func(next *Daybook) error {
		index := slices.IndexFunc(next.Notes, func(note Note) bool { return note.ID == id })
		if index < 0 {
			return errors.New("找不到这条随手记")
		}
		if next.Notes[index].TrashedAt != nil {
			return errors.New("请先恢复这条随手记，再编辑")
		}
		if next.Notes[index].Text == text {
			return errUnchanged
		}
		next.Notes[index].Text = text
		return nil
	})
}

func (s *DiaryService) TrashNote(id string) (Daybook, error) {
	return s.TrashNotes([]string{id})
}

func (s *DiaryService) SetNotePinned(id string, pinned bool) (Daybook, error) {
	return s.changeNotes(func(next *Daybook) error {
		index := slices.IndexFunc(next.Notes, func(note Note) bool { return note.ID == id })
		if index < 0 {
			return errors.New("找不到这条随手记")
		}
		note := &next.Notes[index]
		if note.TrashedAt != nil || note.DiaryDate != "" {
			return errors.New("只有待整理的随手记可以置顶")
		}
		if note.Pinned == pinned {
			return errUnchanged
		}
		note.Pinned = pinned
		return nil
	})
}

func (s *DiaryService) RestoreNote(id string) (Daybook, error) {
	return s.RestoreNotes([]string{id})
}

func (s *DiaryService) TrashNotes(ids []string) (Daybook, error) {
	now := time.Now()
	return s.setNotesTrashedAt(ids, &now)
}

func (s *DiaryService) RestoreNotes(ids []string) (Daybook, error) {
	return s.setNotesTrashedAt(ids, nil)
}

func (s *DiaryService) setNotesTrashedAt(ids []string, timestamp *time.Time) (Daybook, error) {
	if len(ids) == 0 {
		return Daybook{}, errors.New("请先选择随手记")
	}
	selected := make(map[string]bool, len(ids))
	for _, id := range ids {
		selected[id] = true
	}
	return s.changeNotes(func(next *Daybook) error {
		changed := false
		for index := range next.Notes {
			note := &next.Notes[index]
			if !selected[note.ID] {
				continue
			}
			if (timestamp != nil) != (note.TrashedAt != nil) {
				changed = true
				note.TrashedAt = timestamp
			}
			delete(selected, note.ID)
		}
		if len(selected) > 0 {
			return errors.New("找不到选中的随手记")
		}
		if !changed {
			return errUnchanged
		}
		return nil
	})
}

func (s *DiaryService) SaveDiary(date, title, body string) (Diary, error) {
	return s.editDiary(date, func(diary *Diary) error {
		diary.Title, diary.Body = title, body
		return nil
	})
}

func (s *DiaryService) SetDiaryFavorite(date string, favorite bool) (Diary, error) {
	return s.editDiary(date, func(diary *Diary) error {
		if !diary.hasText() {
			return errors.New("请先写下日记，再收藏")
		}
		diary.Favorite = favorite
		return nil
	})
}

func (s *DiaryService) SetDiaryMood(date, mood string) (Diary, error) {
	if mood != "" && diaryMoodLabels[mood] == "" {
		return Diary{}, errors.New("请选择有效的心情")
	}
	return s.editDiary(date, func(diary *Diary) error {
		diary.Mood = mood
		return nil
	})
}

func (s *DiaryService) SetDiaryTags(date string, tags []string) (Diary, error) {
	tags, err := normalizeTags(tags)
	if err != nil {
		return Diary{}, err
	}
	return s.editDiary(date, func(diary *Diary) error {
		if !diary.hasText() && diary.Mood == "" {
			return errors.New("请先写日记或记录心情，再添加标签")
		}
		diary.Tags = tags
		return nil
	})
}

func (s *DiaryService) editDiary(date string, edit func(*Diary) error) (Diary, error) {
	if err := validateDate(date); err != nil {
		return Diary{}, err
	}
	var diary Diary
	_, err := s.change(func(next *Daybook) error {
		before := findDiary(*next, date)
		diary = before
		if err := edit(&diary); err != nil {
			return err
		}
		if before.Title == diary.Title && before.Body == diary.Body && before.Mood == diary.Mood &&
			before.Favorite == diary.Favorite && slices.Equal(before.Tags, diary.Tags) {
			return errUnchanged
		}
		if clearedDiaryText(before, diary) {
			addVersion(next, before)
		}
		diary = setDiary(next, diary)
		return nil
	})
	if err != nil {
		return Diary{}, err
	}
	return diary, nil
}

func normalizeTags(tags []string) ([]string, error) {
	var normalized []string
	for _, tag := range tags {
		tag = strings.TrimSpace(tag)
		if tag == "" {
			continue
		}
		if strings.ContainsAny(tag, "\r\n") {
			return nil, errors.New("标签请写在一行内")
		}
		if !slices.ContainsFunc(normalized, func(existing string) bool { return strings.EqualFold(existing, tag) }) {
			normalized = append(normalized, tag)
		}
	}
	return normalized, nil
}

func (s *DiaryService) MergeNotes(date string, ids []string) (Daybook, error) {
	if err := validateDate(date); err != nil {
		return Daybook{}, err
	}
	return s.mergeNotes(ids, func(Note) string { return date })
}

func (s *DiaryService) MergeNotesByCreatedDate(ids []string) (Daybook, error) {
	return s.mergeNotes(ids, func(note Note) string {
		if note.CreatedAt.IsZero() {
			return ""
		}
		return note.CreatedAt.Format(time.DateOnly)
	})
}

func (s *DiaryService) mergeNotes(ids []string, destination func(Note) string) (Daybook, error) {
	selected := make(map[string]bool, len(ids))
	for _, id := range ids {
		selected[id] = true
	}
	if len(selected) == 0 {
		return Daybook{}, errors.New("请先选择随手记")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.loadError != nil {
		return Daybook{}, s.loadError
	}
	next := s.copyData()
	groups := make(map[string][]string)
	count := 0
	for i, note := range next.Notes {
		if !selected[note.ID] {
			continue
		}
		if note.TrashedAt != nil {
			return Daybook{}, errors.New("请先恢复回收站中的随手记，再加入日记")
		}
		if note.DiaryDate != "" {
			return Daybook{}, errors.New("选中的随手记已经整理过")
		}
		date := destination(note)
		if err := validateDate(date); err != nil {
			return Daybook{}, err
		}
		next.Notes[i].DiaryDate = date
		groups[date] = append(groups[date], note.Text)
		count++
	}
	if count != len(selected) {
		return Daybook{}, errors.New("找不到选中的随手记")
	}
	// Walk existing diaries once even when each note belongs to a different day.
	diaries := make(map[string]noteMerge, len(groups))
	for i := range next.Diaries {
		diary := &next.Diaries[i]
		texts, ok := groups[diary.Date]
		if !ok {
			continue
		}
		oldBody := diary.Body
		diary.Body = strings.Join(texts, "\n\n")
		if strings.TrimSpace(oldBody) != "" {
			diary.Body = oldBody + "\n\n" + diary.Body
		}
		diaries[diary.Date] = noteMerge{oldBody: oldBody, newBody: diary.Body}
		delete(groups, diary.Date)
	}
	dates := make([]string, 0, len(groups))
	for date := range groups {
		dates = append(dates, date)
	}
	slices.Sort(dates)
	for _, date := range dates {
		body := strings.Join(groups[date], "\n\n")
		next.Diaries = append(next.Diaries, Diary{Date: date, Body: body})
		diaries[date] = noteMerge{newBody: body}
	}
	if err := s.persist(next); err != nil {
		return Daybook{}, err
	}
	s.lastMerge = &noteBatchMerge{diaries: diaries, ids: selected}
	return s.data.currentView(), nil
}

func (s *DiaryService) UndoMerge() (Daybook, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	merge := s.lastMerge
	if merge == nil {
		return Daybook{}, errors.New("没有可撤销的整理")
	}
	next := s.copyData()
	restored := 0
	kept := next.Diaries[:0]
	for _, diary := range next.Diaries {
		if entry, ok := merge.diaries[diary.Date]; ok {
			if diary.Body != entry.newBody {
				return Daybook{}, errors.New("有日记的正文已修改，请在正文中手动调整")
			}
			restored++
			diary.Body = entry.oldBody
			if !diary.hasText() {
				if diary.Mood == "" {
					continue
				}
				diary.Favorite = false
			}
		}
		kept = append(kept, diary)
	}
	if restored != len(merge.diaries) {
		return Daybook{}, errors.New("有日记的正文已修改，请在正文中手动调整")
	}
	clear(next.Diaries[len(kept):])
	next.Diaries = kept
	for i, note := range next.Notes {
		if merge.ids[note.ID] {
			next.Notes[i].DiaryDate = ""
		}
	}
	if err := s.persist(next); err != nil {
		return Daybook{}, err
	}
	s.lastMerge = nil
	return s.data.currentView(), nil
}

func (s *DiaryService) copyData() Daybook {
	return Daybook{
		Notes:     slices.Clone(s.data.Notes),
		Diaries:   slices.Clone(s.data.Diaries),
		History:   slices.Clip(s.data.History),
		NoteDraft: s.data.NoteDraft,
	}
}

func (book Daybook) currentView() Daybook {
	book.History = nil
	return book
}

var errUnchanged = errors.New("no change")

func (s *DiaryService) changeNotes(apply func(*Daybook) error) (Daybook, error) {
	return s.change(func(next *Daybook) error {
		next.Notes = slices.Clone(next.Notes)
		return apply(next)
	})
}

// Published slices are immutable: a Wails response or export may still be reading
// the previous snapshot. Clone only the slice being edited, before modifying it.
func (s *DiaryService) change(apply func(*Daybook) error) (Daybook, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.loadError != nil {
		return Daybook{}, s.loadError
	}
	next := s.data
	if err := apply(&next); err != nil {
		if err == errUnchanged {
			return s.data.currentView(), nil
		}
		return Daybook{}, err
	}
	if err := s.persist(next); err != nil {
		return Daybook{}, err
	}
	return s.data.currentView(), nil
}

func (s *DiaryService) persist(next Daybook) error {
	if err := writeDaybook(s.path, next); err != nil {
		return fmt.Errorf("无法保存到 %s：%w", s.path, err)
	}
	s.data = next
	s.pendingImport = nil
	return nil
}

func writeDaybook(path string, data Daybook) error {
	return writeAtomically(path, func(file *os.File) error {
		encoder := json.NewEncoder(file)
		encoder.SetEscapeHTML(false)
		return encoder.Encode(data)
	})
}

func writeAtomically(path string, write func(*os.File) error) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	file, err := os.CreateTemp(dir, ".daybook-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	writeErr := write(file)
	if writeErr == nil {
		writeErr = file.Sync()
	}
	closeErr := file.Close()
	if err := errors.Join(writeErr, closeErr); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}

func validateDate(date string) error {
	parsed, err := time.Parse(time.DateOnly, date)
	if err != nil || parsed.Year() < 1 {
		return errors.New("请选择有效的日期")
	}
	return nil
}

func findDiary(book Daybook, date string) Diary {
	for _, diary := range book.Diaries {
		if diary.Date == date {
			return diary
		}
	}
	return Diary{Date: date}
}

func (diary Diary) hasText() bool {
	return strings.TrimSpace(diary.Title) != "" || strings.TrimSpace(diary.Body) != ""
}

func setDiary(book *Daybook, diary Diary) Diary {
	book.Diaries = slices.Clone(book.Diaries)
	index := slices.IndexFunc(book.Diaries, func(existing Diary) bool { return existing.Date == diary.Date })
	if !diary.hasText() {
		diary.Favorite = false
		if diary.Mood == "" {
			if index >= 0 {
				book.Diaries = slices.Delete(book.Diaries, index, index+1)
			}
			diary.Tags = nil
			return diary
		}
	}
	if index >= 0 {
		book.Diaries[index] = diary
	} else {
		book.Diaries = append(book.Diaries, diary)
	}
	return diary
}
