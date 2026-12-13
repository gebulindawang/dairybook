package main

import (
	"crypto/rand"
	"errors"
	"slices"
	"strings"
	"time"
)

type DiaryVersion struct {
	ID      string    `json:"id"`
	Date    string    `json:"date"`
	Title   string    `json:"title"`
	Body    string    `json:"body"`
	SavedAt time.Time `json:"savedAt"`
}

func clearedDiaryText(before, after Diary) bool {
	return before.hasText() && !after.hasText() ||
		strings.TrimSpace(before.Body) != "" && strings.TrimSpace(after.Body) == ""
}

func versionsFor(book Daybook, date string) []DiaryVersion {
	versions := make([]DiaryVersion, 0)
	for _, version := range book.History {
		if version.Date == date {
			versions = append(versions, version)
		}
	}
	slices.SortStableFunc(versions, func(a, b DiaryVersion) int { return b.SavedAt.Compare(a.SavedAt) })
	return versions
}

func (s *DiaryService) DiaryVersions(date string) ([]DiaryVersion, error) {
	if err := validateDate(date); err != nil {
		return nil, err
	}
	book, err := s.snapshot()
	if err != nil {
		return nil, err
	}
	return versionsFor(book, date), nil
}

func addVersion(book *Daybook, diary Diary) bool {
	if !diary.hasText() {
		return false
	}
	for _, version := range book.History {
		if version.Date == diary.Date && version.Title == diary.Title && version.Body == diary.Body {
			return false
		}
	}
	book.History = append(slices.Clip(book.History), DiaryVersion{
		ID: rand.Text(), Date: diary.Date, Title: diary.Title, Body: diary.Body, SavedAt: time.Now(),
	})
	return true
}

func (s *DiaryService) SaveDiaryVersion(date string) ([]DiaryVersion, error) {
	if err := validateDate(date); err != nil {
		return nil, err
	}
	var versions []DiaryVersion
	_, err := s.change(func(book *Daybook) error {
		diary := findDiary(*book, date)
		if !diary.hasText() {
			return errors.New("请先写下日记，再保存版本")
		}
		added := addVersion(book, diary)
		versions = versionsFor(*book, date)
		if !added {
			return errUnchanged
		}
		return nil
	})
	return versions, err
}

func (s *DiaryService) RestoreDiaryVersion(date, id string) (Diary, error) {
	if err := validateDate(date); err != nil {
		return Diary{}, err
	}
	var diary Diary
	_, err := s.change(func(book *Daybook) error {
		index := slices.IndexFunc(book.History, func(item DiaryVersion) bool {
			return item.ID == id && item.Date == date
		})
		if index < 0 {
			return errors.New("找不到这个版本")
		}
		version := book.History[index]
		diary = findDiary(*book, date)
		addVersion(book, diary)
		diary.Title = version.Title
		diary.Body = version.Body
		diary = setDiary(book, diary)
		return nil
	})
	return diary, err
}
