import { Call, Events } from "/wails/runtime.js";
import { createCommandPalette } from "./command-palette.js";
import { createWritingTimer } from "./writing-timer.js";
import { createPager } from "./pager.js";
import { findEditorMatch } from "./editor-search.js";
import {
  changeNoteTab, confirmSave, markCalendarDay, openWorkspace, pressButton, revealPane,
  revealToast, setUpCover, turnDiary, turnMonth,
} from "./diary-motion.js";
import { animateMerge, animateNotes, cancelNoteMotion, captureNotes } from "./note-motion.js";

const $ = (id) => document.getElementById(id);
// Wails reflects the package name of services in the executable as "main".
const call = (method, ...args) =>
  Call.ByName("main.DiaryService." + method, ...args);

const title = $("diary-title");
const body = $("diary-body");
const noteInput = $("note-text");
const noteQuery = $("note-query");
const composeDialog = $("compose-dialog");
const dateDialog = $("date-dialog");
const batchMergeDialog = $("batch-merge-dialog");
const editDialog = $("edit-dialog");
const templatesDialog = $("templates-dialog");
const moodDialog = $("mood-dialog");
const reviewDialog = $("review-dialog");
const yearReviewDialog = $("year-review-dialog");
const dataDialog = $("data-dialog");
const tagsDialog = $("tags-dialog");
const readerDialog = $("reader-dialog");
const historyDialog = $("history-dialog");
const searchDialog = $("search-dialog");
const searchInput = $("search-input");
const searchTag = $("search-tag");
const noteMenu = $("note-menu");
const notesSheet = $("notes-sheet");
const mobileLayout = matchMedia("(max-width: 760px)");
const dateFormatter = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const weekdayFormatter = new Intl.DateTimeFormat("zh-CN", { weekday: "long" });
const timeFormatter = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const calendarFormatter = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long" });
const versionFormatter = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "medium" });

const book = { notes: [], diaries: new Map() };
let diaryDates = [];
let activeDate = dateKey(new Date());
let visibleMonth = fromKey(activeDate);
visibleMonth.setDate(1);
let savedDiary = { title: "", body: "" };
const selected = new Set();
const noteTabs = { pending: "pending-tab", archived: "archived-tab", trash: "trash-tab" };
const notesPreference = "daybook.notes-open";
const noteDraftKey = "daybook.note-draft";
const writingTemplates = [
  { label: "日常", prompts: ["今天想记下的一幕", "当时的感受", "还想留住的细节"] },
  { label: "复盘", prompts: ["今天做成了什么", "有哪些地方卡住了", "下一步想试什么"] },
  { label: "感恩", prompts: ["今天让我开心的小事", "想感谢的人", "送给自己的一句话"] },
];
const moods = new Map([
  ["bright", "开心"], ["calm", "平静"], ["okay", "一般"], ["low", "低落"], ["tense", "烦躁"],
]);
let notesOpen = readLocal(notesPreference) !== "closed";
let mobileNotesOpen = false;
let focusMode = false;
let noteView = "pending";
let notesCurrentOnly = false;
let batchMode = false;
let filteredNotes = [];
const notePager = createPager($("note-pager"), 40, (index) => {
  renderNotePage(index, 0);
});
let pickerMonth;
let pickerDate = "";
let reviewMonth;
let reviewYear;
let mergeIDs = [];
let batchMergeGroups = new Map();
let editingNote = "";
let toastAction = null;
let backupPreview;
let draftTags = [];
let readerEntries = [];
let readerIndex = 0;
let readerMarkdown = false;
let diaryVersions = [];
let selectedVersion;
let templateIndex = 0;
let searchScope = "all";
let searchHits = [];
let searchSelection = -1;
let searchIndex;
const searchPager = createPager($("search-pager"), 50, (index) => {
  renderSearchPage(index);
  searchInput.focus();
});
let loaded = false;
let busy = false;
let closing = false;
let saveTimer;
let noteDraftTimer;
let savedNoteDraft = "";
let toastTimer;
let pending = Promise.resolve();

function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return String(date.getFullYear()).padStart(4, "0") + "-" + month + "-" + day;
}

function fromKey(key) {
  return new Date(key + "T12:00:00");
}

function today() {
  return dateKey(new Date());
}

function yesterday() {
  return offsetDate(today(), -1);
}

function offsetDate(key, offset) {
  const date = fromKey(key);
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function diaryFor(date) {
  return book.diaries.get(date) ?? { date, title: "", body: "" };
}

function hasDiary(diary) {
  return Boolean(hasDiaryText(diary) || diary.mood);
}

function hasDiaryText(diary) {
  return Boolean(diary.title.trim() || diary.body.trim());
}

function workingDiaries() {
  const draft = { ...savedDiary, date: activeDate, title: title.value, body: body.value };
  const diaries = [];
  for (const diary of book.diaries.values()) {
    if (diary.date !== activeDate) diaries.push(diary);
  }
  if (hasDiary(draft)) diaries.push(draft);
  return diaries;
}

function rememberDiary(diary) {
  if (diary.date === activeDate) savedDiary = diary;
  const recorded = book.diaries.has(diary.date);
  if (hasDiary(diary)) {
    book.diaries.set(diary.date, diary);
    if (!recorded) diaryDates = [...book.diaries.keys()].sort().reverse();
  } else if (recorded) {
    book.diaries.delete(diary.date);
    diaryDates = diaryDates.filter((date) => date !== diary.date);
  }
}

function updateBook(data) {
  book.notes = data.notes ?? [];
  book.diaries = new Map((data.diaries ?? []).map((diary) => [diary.date, diary]));
  diaryDates = [...book.diaries.keys()].sort().reverse();
}

function renderCalendar(focusDate) {
  $("sidebar-month").textContent = calendarFormatter.format(visibleMonth);
  renderCalendarDays($("calendar-days"), visibleMonth, activeDate, focusDate);
  updateMonthButtons(visibleMonth, "previous-month", "next-month");
  const last = new Date(visibleMonth);
  last.setMonth(last.getMonth() + 1, 0);
  const count = $("calendar-days").querySelectorAll(".has-diary:not(.outside)").length;
  $("month-count").textContent = "已记录 " + count + " 天";
  $("month-progress").max = last.getDate();
  $("month-progress").value = count;
}

function renderCalendarDays(grid, month, selectedDate, focusDate) {
  const hadFocus = grid.contains(document.activeElement);
  const wanted = focusDate || (hadFocus ? document.activeElement.dataset.date : selectedDate || activeDate);
  const monthKey = dateKey(month);
  const start = new Date(month);
  const leadingDays = (start.getDay() + 6) % 7;
  start.setDate(1 - leadingDays);
  const last = new Date(month);
  last.setMonth(last.getMonth() + 1, 0);
  const cellCount = Math.ceil((leadingDays + last.getDate()) / 7) * 7;
  const current = today();
  const days = [];
  for (let i = 0; i < cellCount; i++) {
    const key = dateKey(start);
    const button = el("button", "day", String(start.getDate()));
    button.type = "button";
    button.tabIndex = -1;
    button.disabled = start.getFullYear() < 1 || start.getFullYear() > 9999;
    button.dataset.date = key;
    button.classList.toggle("outside", start.getMonth() !== month.getMonth());
    const diary = book.diaries.get(key);
    const mood = moods.get(diary?.mood);
    button.classList.toggle("has-diary", Boolean(diary));
    if (mood) button.dataset.mood = diary.mood;
    const description = calendarDayLabel(start, Boolean(diary)) + "，" + weekdayFormatter.format(start);
    button.setAttribute("aria-label", mood ? description + "，心情" + mood : description);
    button.setAttribute("aria-pressed", String(key === selectedDate));
    if (key === current) {
      button.classList.add("current");
      button.setAttribute("aria-current", "date");
    }
    days.push(button);
    start.setDate(start.getDate() + 1);
  }
  const tabStop = days.find((day) => day.dataset.date === wanted && !day.disabled)
    ?? days.find((day) => day.dataset.date === monthKey);
  tabStop.tabIndex = 0;
  grid.replaceChildren(...days);
  if (focusDate || hadFocus) tabStop.focus({ preventScroll: true });
}

function updateMonthButtons(month, previousID, nextID) {
  $(previousID).disabled = month.getFullYear() === 1 && month.getMonth() === 0;
  $(nextID).disabled = month.getFullYear() === 9999 && month.getMonth() === 11;
}

function monthStart(date) {
  const month = fromKey(date);
  month.setDate(1);
  return month;
}

function inDateRange(key) {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= "0001-01-01";
}

function navigateCalendar(event, onMove) {
  const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const step = steps[event.key];
  const date = event.target.dataset.date;
  if (!step || !date || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const target = offsetDate(date, step);
  if (inDateRange(target)) onMove(target);
}

function calendarDayLabel(date, hasDiary) {
  const label = date.getFullYear() + "年" + dateFormatter.format(date);
  return hasDiary ? label + "，有日记" : label;
}

function renderRecent() {
  const recent = diaryDates.slice(0, 6).map(diaryFor);
  const items = recent.map((diary) => {
    const button = el("button", "recent-item");
    button.type = "button";
    button.dataset.date = diary.date;
    if (diary.date === activeDate) button.setAttribute("aria-current", "true");
    const mood = moods.get(diary.mood);
    if (mood) button.dataset.mood = diary.mood;
    const label = diary.title.trim() || diary.body.trim().split("\n", 1)[0] || (mood ? "心情 · " + mood : "无标题日记");
    button.append(el("span", "recent-title", label), el("span", "recent-date", dateFormatter.format(fromKey(diary.date))));
    if (diary.favorite) button.setAttribute("aria-label", label + "，已收藏，" + calendarDayLabel(fromKey(diary.date), false));
    return button;
  });
  $("recent-diaries").replaceChildren(...(items.length ? items : [el("p", "recent-empty", "写过的日记会出现在这里")]));
  const memoryCount = pastDiaries().length;
  const memory = $("open-memories");
  memory.hidden = memoryCount === 0;
  memory.setAttribute("aria-label", "往年此日，" + memoryCount + " 篇日记");
}

function pastDiaries() {
  const day = activeDate.slice(5);
  return diaryDates.filter((date) => date < activeDate && date.endsWith(day)).map(diaryFor);
}

function renderDiary(date) {
  const previousDate = activeDate;
  const previousMonth = visibleMonth.getTime();
  if (date !== previousDate) {
    cancelNoteMotion();
    if (noteView === "archived" && notesCurrentOnly) $("note-list").scrollTop = 0;
  }
  activeDate = date;
  const current = fromKey(date);
  visibleMonth = monthStart(date);
  savedDiary = diaryFor(date);
  title.value = savedDiary.title;
  body.value = savedDiary.body;
  $("banner-weekday").textContent = current.getFullYear() + " 年  ·  " + weekdayFormatter.format(current);
  $("banner-date").textContent = dateFormatter.format(current);
  $("today-tag").hidden = date !== today();
  if (toastAction?.type === "merge") $("view-toast").hidden = !toastAction.date || toastAction.date === date;
  body.placeholder = date === today() ? "今天想记下什么？" : "那天发生了什么？";
  const written = hasDiary(savedDiary);
  setSaveState(written ? "saved" : "idle", loaded ? (written ? "已保存" : "自动保存") : "正在打开…");
  renderCharacterCount();
  renderDiaryTags();
  renderCalendar();
  renderRecent();
  if (date === previousDate || (noteView === "archived" && notesCurrentOnly)) {
    renderNotes({ reset: date !== previousDate });
  } else {
    const target = dateFormatter.format(current);
    for (const button of $("note-list").querySelectorAll(".note-attach")) button.title = "加入 " + target + " 的日记";
    updateControls();
  }
  if (loaded && date !== previousDate) turnDiary(date > previousDate);
  if (loaded && visibleMonth.getTime() !== previousMonth) {
    turnMonth($("calendar-days"), visibleMonth.getTime() > previousMonth);
  }
}

function renderCharacterCount() {
  $("character-count").textContent = countCharacters(body.value) + " 字";
}

function countCharacters(text) {
  // Count each surrogate pair as one character, without allocating an array of code points.
  return text.replace(/\s|[\uD800-\uDBFF](?=[\uDC00-\uDFFF])/g, "").length;
}

function setSaveState(state, message) {
  $("save-diary").dataset.state = state;
  $("save-state").textContent = message;
}

function noteTime(value) {
  const date = new Date(value);
  const day = dateKey(date);
  const prefix = day === today() ? "今天" : day === yesterday() ? "昨天" : dateFormatter.format(date);
  return prefix + " " + timeFormatter.format(date);
}

function viewForNote(note) {
  if (note.trashedAt) return "trash";
  return note.diaryDate ? "archived" : "pending";
}

function noteButton(label, action, title = label) {
  const button = el("button", "note-" + action, label);
  button.type = "button";
  button.dataset.noteAction = action;
  button.title = title;
  return button;
}

function renderNotes({ reset = false, targetID } = {}) {
  const list = $("note-list");
  const samePage = !reset && list.dataset.view === noteView;
  const previousScroll = samePage ? list.scrollTop : 0;
  list.dataset.view = noteView;
  const pendingCount = book.notes.reduce((count, note) => count + (viewForNote(note) === "pending"), 0);
  $("pending-count").textContent = pendingCount;
  $("pending-count").setAttribute("aria-label", pendingCount + " 条待整理");
  for (const [name, id] of Object.entries(noteTabs)) {
    $(id).setAttribute("aria-pressed", String(name === noteView));
  }
  const terms = noteFilterTerms();
  const homeDate = noteView === "archived" && notesCurrentOnly ? activeDate : "";
  const notes = book.notes.filter((note) => viewForNote(note) === noteView &&
    (!homeDate || note.diaryDate === homeDate) && noteMatches(note.text, terms)).reverse();
  filteredNotes = notes;
  $("note-filter-summary").textContent = terms.length ? notes.length + " 条" : "";
  if (batchMode) {
    const visible = new Set(notes.map((note) => note.id));
    for (const id of selected) {
      if (!visible.has(id)) selected.delete(id);
    }
    if (!notes.length) batchMode = false;
  }
  if (noteView === "pending") notes.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const index = targetID ? notes.findIndex((note) => note.id === targetID) : (samePage ? notePager.start : 0);
  renderNotePage(index, previousScroll);
}

function renderNotePage(index, previousScroll) {
  const list = $("note-list");
  const target = dateFormatter.format(fromKey(activeDate));
  const cards = notePager.slice(filteredNotes, index).map((note) => {
    const card = el("article", "note-card");
    card.dataset.noteId = note.id;
    const header = el("div", "note-header");
    if (batchMode) {
      const checkbox = el("input", "note-checkbox");
      checkbox.type = "checkbox";
      checkbox.dataset.note = note.id;
      checkbox.checked = selected.has(note.id);
      checkbox.setAttribute("aria-label", "选择随手记 " + note.text.slice(0, 28));
      header.append(checkbox);
    }
    const recorded = el("time", "note-time", noteTime(note.createdAt));
    recorded.dateTime = note.createdAt;
    if (noteView === "pending" && note.pinned) {
      card.dataset.pinned = "true";
      header.append(el("span", "note-pin", "置顶"));
    }
    header.append(recorded);
    if (noteView !== "trash" && !batchMode) {
      const more = noteButton("", "more", "更多操作");
      more.classList.add("icon-button");
      more.setAttribute("aria-label", "更多随手记操作");
      more.setAttribute("aria-controls", "note-menu");
      header.append(more);
    }
    card.append(header, el("p", "note-content", note.text));
    if (batchMode) return card;
    const actions = el("div", "note-actions");
    if (noteView === "trash") {
      actions.append(noteButton("恢复", "restore"));
    } else if (noteView === "pending") {
      actions.append(noteButton("加入本篇", "attach", "加入 " + target + " 的日记"));
    } else {
      const link = el("button", "archive-link", "查看 " + dateFormatter.format(fromKey(note.diaryDate)) + " 日记 ↗");
      link.type = "button";
      link.dataset.date = note.diaryDate;
      actions.prepend(link);
    }
    card.append(actions);
    return card;
  });
  if (!cards.length) {
    const terms = noteFilterTerms();
    const homeDate = noteView === "archived" && notesCurrentOnly;
    const empty = el("div", "notes-empty");
    const messages = {
      pending: "没有待整理的随手记",
      archived: "没有已整理的随手记",
      trash: "回收站是空的",
    };
    const icon = el("span", "empty-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.append(document.querySelector("#notes-heading .glyph").cloneNode(true));
    const message = terms.length ? "没有匹配的随手记" : (homeDate ? "本篇没有随手记素材" : messages[noteView]);
    empty.append(icon, el("strong", "", message));
    if (noteView === "pending" && !terms.length) {
      empty.append(el("p", "", "随时记下一句话，写日记时再加入。"));
      const compose = noteButton("写一条随手记", "compose");
      compose.classList.add("button", "secondary");
      compose.setAttribute("aria-haspopup", "dialog");
      empty.append(compose);
    }
    cards.push(empty);
  }
  list.replaceChildren(...cards);
  list.scrollTop = previousScroll;
  updateControls();
}

function noteFilterTerms() {
  return noteQuery.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

function noteMatches(text, terms) {
  if (!terms.length) return true;
  const search = text.toLocaleLowerCase();
  return terms.every((term) => search.includes(term));
}

function setNoteFilter(open) {
  $("note-filter").hidden = !open;
  $("toggle-note-filter").setAttribute("aria-expanded", String(open));
  if (open) {
    noteQuery.focus();
  } else {
    noteQuery.value = "";
    renderNotes({ reset: true });
    $("toggle-note-filter").focus();
  }
}

function updateControls() {
  const unavailable = busy || closing || !loaded;
  title.readOnly = unavailable;
  body.readOnly = unavailable;
  noteInput.readOnly = unavailable;
  $("save-note").disabled = unavailable || !noteInput.value.trim();
  $("save-diary").disabled = unavailable;
  const editingBatch = batchMode;
  const canProcess = editingBatch && selected.size > 0 && !unavailable;
  const canMerge = noteView === "pending" && canProcess;
  $("open-merge").disabled = !canMerge;
  $("choose-merge-date").disabled = !canMerge;
  $("merge-by-day").disabled = !canMerge;
  $("batch-trash").disabled = !canProcess;
  $("batch-restore").disabled = !canProcess;
  $("confirm-batch-merge").disabled = unavailable;
  $("batch-mode").disabled = unavailable;
  $("select-all-notes").disabled = unavailable;
  $("open-search").disabled = !loaded || closing;
  $("open-commands").disabled = unavailable;
  $("open-favorites").disabled = !loaded || closing;
  $("open-memories").disabled = !loaded || closing;
  $("open-templates").disabled = unavailable;
  $("open-mood").disabled = unavailable;
  $("open-review").disabled = unavailable;
  $("open-data").disabled = unavailable;
  $("sidebar-settings").disabled = unavailable;
  $("open-history").disabled = unavailable;
  updateHistoryControls();
  updateTagsButton();
  updateReaderButton();
  if (dataDialog.open) updateExportControls();
  updateMoodButton();
  updateFavoriteButton();
  $("quick-note").disabled = unavailable;
  $("pick-date").disabled = unavailable;
  $("month-label").disabled = unavailable;
  $("previous-day").disabled = unavailable || activeDate === "0001-01-01";
  $("next-day").disabled = unavailable || activeDate === "9999-12-31";
  $("confirm-date").disabled = unavailable || !pickerDate;
  $("notes-target").textContent = "加入 " + dateFormatter.format(fromKey(activeDate)) + " 的日记";
  $("notes-target").hidden = noteView !== "pending";
  $("notes-current-only").hidden = noteView !== "archived";
  $("notes-current-only").setAttribute("aria-pressed", String(notesCurrentOnly));
  $("note-list-toolbar").hidden = filteredNotes.length === 0 && noteView !== "archived";
  $("batch-mode").hidden = filteredNotes.length === 0;
  $("batch-mode").textContent = editingBatch ? "取消多选" : "多选";
  $("batch-mode").setAttribute("aria-pressed", String(editingBatch));
  $("merge-controls").hidden = !editingBatch;
  $("batch-merge-actions").hidden = noteView !== "pending";
  $("batch-trash").hidden = noteView === "trash";
  $("batch-restore").hidden = noteView !== "trash";
  $("selection-count").textContent = selected.size ? "已选 " + selected.size + " 条" : "请选择随手记";
  $("select-all-notes").textContent = selected.size === filteredNotes.length ? "取消全选" : "全选";
}

function updateFavoriteButton() {
  const favorite = $("favorite-diary");
  favorite.disabled = !loaded || busy || closing || !(title.value.trim() || body.value.trim());
  favorite.setAttribute("aria-pressed", String(Boolean(savedDiary.favorite)));
  favorite.title = savedDiary.favorite ? "取消收藏" : "收藏这篇日记";
}

function updateMoodButton() {
  const button = $("open-mood");
  const mood = moods.get(savedDiary.mood);
  button.dataset.mood = mood ? savedDiary.mood : "";
  button.setAttribute("aria-label", mood ? "心情，" + mood : "记录心情");
  $("mood-label").textContent = mood || "心情";
}

function updateTagsButton() {
  const hasRecord = title.value.trim() || body.value.trim() || savedDiary.mood;
  $("open-tags").disabled = !loaded || busy || closing || !hasRecord;
}

function updateReaderButton() {
  const hasRecord = title.value.trim() || body.value.trim() || savedDiary.mood;
  $("open-reader").disabled = !loaded || busy || closing || !hasRecord;
}

function renderDiaryTags() {
  const list = $("diary-tags");
  const tags = savedDiary.tags ?? [];
  list.hidden = !tags.length;
  list.replaceChildren(...tags.map((tag) => {
    const chip = el("button", "tag-chip", tag);
    chip.type = "button";
    chip.setAttribute("aria-haspopup", "dialog");
    chip.addEventListener("click", () => openSearch("all", tag));
    return chip;
  }));
}

function renderDraftTags() {
  $("draft-tags").replaceChildren(...draftTags.map((tag, index) => {
    const chip = el("button", "tag-chip", tag);
    chip.type = "button";
    chip.setAttribute("aria-label", "移除标签 " + tag);
    const close = el("span", "", "×");
    close.setAttribute("aria-hidden", "true");
    chip.append(close);
    chip.addEventListener("click", () => {
      draftTags.splice(index, 1);
      renderDraftTags();
      $("tag-input").focus();
    });
    return chip;
  }));
}

function stageTag() {
  const input = $("tag-input");
  const tag = input.value.trim();
  if (tag && !draftTags.some((item) => tagKey(item) === tagKey(tag))) {
    draftTags.push(tag);
    renderDraftTags();
  }
  input.value = "";
}

function updateExportControls() {
  const unavailable = busy || closing || !loaded;
  const current = title.value.trim() || body.value.trim() || savedDiary.mood;
  $("export-current").disabled = unavailable || !current;
  $("export-all").disabled = unavailable || !(current || diaryDates.some((date) => date !== activeDate));
  $("export-backup").disabled = unavailable;
  $("preview-import").disabled = unavailable;
  $("apply-import").disabled = unavailable || !backupPreview || !(backupPreview.diaries || backupPreview.notes || backupPreview.versions || backupPreview.draft);
  $("cancel-import").disabled = unavailable;
}

function renderBackupPreview() {
  $("import-preview").hidden = !backupPreview;
  if (backupPreview) {
    const { diaries, notes, versions, skippedDiary, skippedNotes, skippedVersions, unlinkedNotes, draft, skippedDraft } = backupPreview;
    const lines = [
      "新增 " + diaries + " 篇日记、" + notes + " 条随手记",
      "跳过 " + skippedDiary + " 篇已有日记、" + skippedNotes + " 条已有随手记",
    ];
    if (versions || skippedVersions) lines.push("新增 " + versions + " 个版本、跳过 " + skippedVersions + " 个已有版本");
    if (unlinkedNotes) lines.push(unlinkedNotes + " 条随手记将解除与冲突日记的关联");
    if (draft) lines.push("恢复未提交的随手记草稿");
    if (skippedDraft) lines.push("保留本机的随手记草稿");
    $("import-summary").textContent = lines.join("\n");
  }
  updateExportControls();
}

function enqueue(action) {
  const work = pending.then(action);
  pending = work.catch(() => {});
  return work;
}

async function flushDiary() {
  clearTimeout(saveTimer);
  const date = activeDate;
  const newTitle = title.value;
  const newBody = body.value;
  if (newTitle === savedDiary.title && newBody === savedDiary.body) return;
  const clearedText = (hasDiaryText(savedDiary) && !(newTitle.trim() || newBody.trim())) ||
    (savedDiary.body.trim() && !newBody.trim());
  setSaveState("saving", "正在保存…");
  let diary;
  try {
    diary = await call("SaveDiary", date, newTitle, newBody);
  } catch (error) {
    setSaveState("error", "保存失败 · 点击重试");
    throw error;
  }
  rememberDiary(diary);
  const changedDuringSave = title.value !== newTitle || body.value !== newBody;
  setSaveState(changedDuringSave ? "pending" : "saved", changedDuringSave ? "待保存" : "已保存");
  if (!changedDuringSave) confirmSave();
  renderCalendar();
  renderRecent();
  updateFavoriteButton();
  renderDiaryTags();
  if (clearedText) showToast("已保留清空前的版本", { type: "history", date });
}

function scheduleSave(event) {
  if (event?.target !== title) renderCharacterCount();
  updateFavoriteButton();
  updateTagsButton();
  updateReaderButton();
  const changed = title.value !== savedDiary.title || body.value !== savedDiary.body;
  setSaveState(changed ? "pending" : "saved", changed ? "待保存" : "已保存");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => enqueue(flushDiary).catch(showError), 450);
}

async function flushNoteDraft() {
  clearTimeout(noteDraftTimer);
  const text = noteInput.value;
  if (text === savedNoteDraft) return;
  await call("SaveNoteDraft", text);
  savedNoteDraft = text;
  writeLocal(noteDraftKey, "");
}

function scheduleNoteDraft() {
  clearTimeout(noteDraftTimer);
  noteDraftTimer = setTimeout(() => enqueue(flushNoteDraft).catch(showError), 650);
}

function selectTemplate(index) {
  templateIndex = index;
  const preview = writingTemplates[index].prompts.join("\n\n\n");
  $("template-preview").textContent = preview;
  for (const [i, button] of [...$("template-options").children].entries()) {
    button.setAttribute("aria-pressed", String(i === index));
  }
}

function insertTemplate() {
  if (!loaded || busy || closing) return;
  const prompts = writingTemplates[templateIndex].prompts;
  const end = body.value.length;
  const trailingBreaks = body.value.match(/\n{1,2}$/)?.[0].length ?? 0;
  const prefix = end ? "\n".repeat(2 - trailingBreaks) : "";
  const text = prefix + prompts.join("\n\n\n") + "\n";
  body.setRangeText(text, end, end);
  templatesDialog.close();
  body.focus();
  const cursor = end + prefix.length + prompts[0].length + 1;
  body.setSelectionRange(cursor, cursor);
  scheduleSave();
}

function openReader() {
  if (busy || closing || !loaded) return;
  readerEntries = workingDiaries().sort((a, b) => a.date.localeCompare(b.date));
  readerIndex = readerEntries.findIndex((diary) => diary.date === activeDate);
  if (readerIndex < 0) return;
  renderReader();
  readerDialog.showModal();
}

function renderReader() {
  const diary = readerEntries[readerIndex];
  const date = fromKey(diary.date);
  $("reader-date").textContent = calendarDayLabel(date, false) + " · " + weekdayFormatter.format(date);
  const mood = moods.get(diary.mood);
  $("reader-title").textContent = diary.title.trim() || (diary.body.trim() ? "无标题日记" : "心情记录");
  renderReaderBody(diary);
  const tags = (diary.tags ?? []).map((tag) => el("span", "tag-chip", tag));
  if (mood) {
    const moodBadge = el("span", "tag-chip reader-mood", mood);
    moodBadge.dataset.mood = diary.mood;
    tags.unshift(moodBadge);
  }
  $("reader-meta").hidden = !tags.length;
  $("reader-meta").replaceChildren(...tags);
  const sources = book.notes.filter((note) => note.diaryDate === diary.date && viewForNote(note) === "archived").length;
  $("reader-sources").hidden = !sources;
  $("reader-sources").textContent = "查看 " + sources + " 条随手记素材";
  $("reader-previous").disabled = readerIndex === 0;
  $("reader-next").disabled = readerIndex === readerEntries.length - 1;
  $("reader-page").scrollTop = 0;
}

async function renderReaderBody(diary) {
  const content = $("reader-body");
  content.classList.remove("markdown-body");
  content.hidden = !diary.body.trim();
  content.textContent = diary.body;
  $("reader-render-error").hidden = true;
  const toggle = $("reader-markdown");
  toggle.disabled = content.hidden;
  toggle.setAttribute("aria-pressed", String(readerMarkdown));
  if (!readerMarkdown || content.hidden) return;

  const stillReading = () => readerDialog.open && readerMarkdown && readerEntries[readerIndex] === diary;
  try {
    const html = await call("RenderDiaryMarkdown", diary.body);
    if (!stillReading()) return;
    content.innerHTML = html;
    content.classList.add("markdown-body");
  } catch {
    if (stillReading()) $("reader-render-error").hidden = false;
  }
}

function moveReader(delta) {
  const next = readerIndex + delta;
  if (!readerEntries[next]) return;
  const control = document.activeElement;
  readerIndex = next;
  renderReader();
  if (control?.disabled) $("reader-page").focus({ preventScroll: true });
}

function updateHistoryControls() {
  const unavailable = busy || closing || !loaded;
  $("save-version").disabled = unavailable || !(title.value.trim() || body.value.trim());
  $("restore-version").disabled = unavailable || !selectedVersion ||
    (selectedVersion.title === title.value && selectedVersion.body === body.value);
}

function selectDiaryVersion(version) {
  selectedVersion = version;
  for (const button of $("history-versions").children) {
    button.setAttribute("aria-pressed", String(button.dataset.version === version?.id));
  }
  $("history-preview").hidden = !version;
  $("restore-version").hidden = !version;
  $("history-title").textContent = version?.title || "无标题日记";
  $("history-body").textContent = version?.body || "";
  updateHistoryControls();
}

function renderVersions(versions) {
  diaryVersions = versions;
  $("history-empty").hidden = versions.length > 0;
  $("history-versions").replaceChildren(...versions.map((version) => {
    const button = el("button", "search-result");
    button.type = "button";
    button.dataset.version = version.id;
    button.append(
      el("span", "search-result-title", version.title.trim() || "无标题日记"),
      el("time", "search-result-meta", versionFormatter.format(new Date(version.savedAt))),
    );
    return button;
  }));
  selectDiaryVersion(versions[0]);
}

async function runAction(action) {
  if (busy || closing || !loaded) return;
  busy = true;
  updateControls();
  try {
    await enqueue(async () => {
      await flushDiary();
      await action();
    });
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    updateControls();
  }
}

function openDate(date, restoreCalendarFocus = false) {
  if (!inDateRange(date)) return;
  if (date === activeDate && visibleMonth.getMonth() === fromKey(date).getMonth()
    && visibleMonth.getFullYear() === fromKey(date).getFullYear()) return;
  runAction(() => {
    renderDiary(date);
    if (restoreCalendarFocus) {
      $("calendar-days").querySelector('[aria-pressed="true"]')?.focus();
    }
  });
}

function showToast(message, action = null, kind = "success") {
  clearTimeout(toastTimer);
  toastAction = action;
  const toast = $("toast");
  toast.dataset.kind = kind;
  $("toast-message").textContent = message;
  toast.hidden = false;
  $("undo-merge").hidden = action?.type !== "merge";
  $("restore-toast").hidden = action?.type !== "trash";
  $("history-toast").hidden = action?.type !== "history";
  $("view-toast").hidden = action?.type !== "merge" || !action.date || action.date === activeDate;
  revealToast(toast);
  if (!action) toastTimer = setTimeout(hideToast, 6500);
}

function showError(error) {
  const message = error?.message || String(error);
  const targets = [
    [dateDialog, "merge-error"], [batchMergeDialog, "batch-merge-error"],
    [editDialog, "edit-error"], [composeDialog, "compose-error"],
    [moodDialog, "mood-error"], [dataDialog, "data-error"], [tagsDialog, "tags-error"], [historyDialog, "history-error"],
  ];
  const openDialog = targets.find(([dialog]) => dialog.open);
  const target = openDialog ? $(openDialog[1]) : null;
  if (!target) {
    showToast(message, null, "error");
    return;
  }
  target.textContent = message;
  target.hidden = false;
}

function hideToast() {
  toastAction = null;
  $("toast").hidden = true;
}

function selectNoteTab(view, targetID) {
  const previous = noteView;
  if (previous !== view) {
    selected.clear();
    batchMode = false;
    cancelNoteMotion();
  }
  noteView = view;
  renderNotes({ targetID });
  if (previous !== view) {
    const views = Object.keys(noteTabs);
    changeNoteTab(views.indexOf(view) > views.indexOf(previous));
  }
}

function readLocal(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // The current session can still work when WebView storage is unavailable.
  }
}

function setNotesOpen(open) {
  if (mobileLayout.matches) {
    mobileNotesOpen = open;
  } else {
    notesOpen = open;
    writeLocal(notesPreference, open ? "open" : "closed");
  }
  updateLayout();
}

function updateLayout() {
  const pane = $("notes-pane");
  const mobile = mobileLayout.matches;
  const hidden = mobile ? !mobileNotesOpen : !notesOpen || focusMode;
  const host = mobile ? notesSheet : $("workspace");
  const opening = !hidden && (pane.hidden || pane.parentElement !== host);
  if (pane.hidden !== hidden || pane.parentElement !== host) {
    cancelNoteMotion();
    if (noteMenu.matches(":popover-open")) noteMenu.hidePopover();
  }
  if (pane.parentElement !== host) host.append(pane);
  pane.inert = hidden;
  pane.hidden = hidden;
  if (mobile && !hidden) {
    if (!notesSheet.open) {
      notesSheet.append($("toast"));
      notesSheet.showModal();
    }
  } else if (notesSheet.open) {
    notesSheet.close();
    document.body.append($("toast"));
  }
  if (loaded && opening) revealPane(pane, mobile);
  $("toggle-notes").setAttribute("aria-expanded", String(!hidden));
  $("workspace").toggleAttribute("data-focus", focusMode && !mobile);
  $("focus-mode").setAttribute("aria-pressed", String(focusMode));
  $("focus-label").textContent = focusMode ? "退出专注" : "专注";
}

function setFocusMode(enabled) {
  focusMode = enabled;
  updateLayout();
  if (enabled && loaded) body.focus();
  if (!enabled && !mobileLayout.matches) revealPane(document.querySelector(".sidebar"));
}

function openComposer() {
  if (busy || closing || !loaded) return;
  if (!composeDialog.open) {
    $("compose-error").hidden = true;
    composeDialog.showModal();
  }
  noteInput.focus();
}

async function applyNoteChange(method, ...args) {
  const result = await call(method, ...args);
  const before = captureNotes();
  updateBook(result);
  return before;
}

function attachNotes(date, ids) {
  return attachGroups(new Map([[date, ids]]), "MergeNotes", date, ids);
}

function attachGroups(groups, method, ...args) {
  const dates = [...groups.keys()];
  const ids = [...groups.values()].flat();
  if (!ids.length) return;
  return runAction(async () => {
    const before = await applyNoteChange(method, ...args);
    if (dateDialog.open) dateDialog.close();
    if (batchMergeDialog.open) batchMergeDialog.close();
    clearProcessedNotes(ids);
    if (groups.has(activeDate)) {
      renderDiary(activeDate);
      body.scrollTop = body.scrollHeight;
    } else {
      renderCalendar();
      renderRecent();
      renderNotes();
    }
    animateNotes(before, { kind: "merge", ids });
    if (groups.has(activeDate)) animateMerge(before, groups.get(activeDate));
    const date = dates.length === 1 ? dates[0] : "";
    const target = date ? dateFormatter.format(fromKey(date)) : dates.length + " 天的日记";
    showToast("已将 " + ids.length + " 条随手记加入 " + target, { type: "merge", date, dates, ids });
  });
}

function previewBatchMerge() {
  if (busy || closing || !selected.size) return;
  batchMergeGroups = new Map();
  for (const note of book.notes) {
    if (!selected.has(note.id)) continue;
    const date = note.createdAt.slice(0, 10);
    const ids = batchMergeGroups.get(date) ?? [];
    ids.push(note.id);
    batchMergeGroups.set(date, ids);
  }
  const rows = [...batchMergeGroups].sort(([a], [b]) => a.localeCompare(b)).map(([date, ids]) => {
    const row = el("li");
    row.append(el("span", "", calendarDayLabel(fromKey(date), false)), el("span", "", ids.length + " 条"));
    return row;
  });
  $("batch-merge-dates").replaceChildren(...rows);
  $("batch-merge-error").hidden = true;
  batchMergeDialog.showModal();
}

function openDatePicker({ ids = [], month = monthStart(activeDate), jump = false } = {}) {
  if (!loaded || busy || closing) return;
  mergeIDs = ids;
  pickerMonth = new Date(month);
  pickerDate = ids.length ? "" : activeDate;
  $("date-heading").textContent = ids.length ? "加入哪天的日记？" : "选择日期";
  $("picker-confirmation").hidden = ids.length === 0;
  $("picker-review").hidden = ids.length > 0;
  $("merge-error").hidden = true;
  toggleDateJump(false);
  renderDatePicker();
  dateDialog.showModal();
  if (jump) toggleDateJump(true);
  else $("picker-days").querySelector('[tabindex="0"]').focus();
}

function toggleDateJump(open) {
  $("date-jump").hidden = !open;
  $("picker-jump").setAttribute("aria-expanded", String(open));
  if (open) {
    $("jump-year").value = pickerMonth.getFullYear();
    $("jump-month").value = pickerMonth.getMonth();
    $("jump-year").select();
    $("jump-year").focus();
  }
}

function renderDatePicker(focusDate) {
  const month = calendarFormatter.format(pickerMonth);
  $("picker-month").textContent = month;
  $("picker-jump").setAttribute("aria-label", month + "，跳转到年月");
  renderCalendarDays($("picker-days"), pickerMonth, pickerDate, focusDate);
  updateMonthButtons(pickerMonth, "picker-previous", "picker-next");
  $("picker-target").textContent = pickerDate
    ? mergeIDs.length + " 条随手记 → " + calendarDayLabel(fromKey(pickerDate), false)
    : "请选择日期";
  $("confirm-date").disabled = !pickerDate || busy || closing;
}

function selectPickerDate(date) {
  if (busy || closing) return;
  if (mergeIDs.length) {
    pickerDate = date;
    pickerMonth = monthStart(date);
    $("merge-error").hidden = true;
    renderDatePicker(date);
    markCalendarDay($("picker-days").querySelector('.day[aria-pressed="true"]'));
    return;
  }
  dateDialog.close();
  openDate(date);
}

function chooseMergeDate(ids) {
  if (ids.length) openDatePicker({ ids });
}

function openReview(month) {
  if (busy || closing || !loaded) return;
  reviewMonth = new Date(month);
  renderReview();
  reviewDialog.showModal();
}

function renderReview() {
  const monthKey = dateKey(reviewMonth).slice(0, 7);
  const diaries = workingDiaries().filter((diary) => diary.date.startsWith(monthKey))
    .sort((a, b) => b.date.localeCompare(a.date));
  $("review-month").textContent = calendarFormatter.format(reviewMonth);
  updateMonthButtons(reviewMonth, "review-previous", "review-next");
  $("review-recorded").textContent = diaries.length;
  $("review-written").textContent = diaries.filter(hasDiaryText).length;
  $("review-characters").textContent = diaries.reduce((total, diary) => total + countCharacters(diary.body), 0).toLocaleString("zh-CN");
  $("review-empty").hidden = diaries.length > 0;

  const moodCounts = new Map();
  for (const diary of diaries) {
    if (moods.has(diary.mood)) moodCounts.set(diary.mood, (moodCounts.get(diary.mood) || 0) + 1);
  }
  const moodTotal = [...moodCounts.values()].reduce((sum, count) => sum + count, 0);
  $("review-mood").hidden = moodTotal === 0;
  const moodRows = [];
  for (const [mood, name] of moods) {
    const count = moodCounts.get(mood);
    if (!count) continue;
    const row = el("div", "review-mood-row");
    row.dataset.mood = mood;
    const track = el("span", "review-mood-track");
    track.setAttribute("aria-hidden", "true");
    const bar = el("span", "review-mood-fill");
    bar.style.width = count / moodTotal * 100 + "%";
    track.append(bar);
    row.append(el("span", "", name), track, el("span", "", count + " 天"));
    moodRows.push(row);
  }
  $("review-mood-bars").replaceChildren(...moodRows);

  const rows = diaries.map((diary) => {
    const mood = moods.get(diary.mood);
    const name = diary.title.trim() || previewText(diary.body, []) || "心情记录";
    const button = el("button", "review-day");
    button.type = "button";
    button.dataset.date = diary.date;
    button.append(el("span", "review-day-date", fromKey(diary.date).getDate() + " 日"), el("span", "review-day-title", name));
    if (mood) {
      button.dataset.mood = diary.mood;
      button.append(el("span", "review-day-mood", mood));
    }
    return button;
  });
  $("review-days").replaceChildren(...rows);
}

function openYearReview(year) {
  if (busy || closing || !loaded) return;
  reviewYear = year;
  renderYearReview();
  yearReviewDialog.showModal();
}

function yearMonth(year, month) {
  const date = new Date();
  date.setFullYear(year, month, 1);
  date.setHours(12, 0, 0, 0);
  return date;
}

function renderYearReview() {
  const prefix = String(reviewYear).padStart(4, "0") + "-";
  const diaries = workingDiaries().filter((diary) => diary.date.startsWith(prefix))
    .sort((a, b) => a.date.localeCompare(b.date));
  const monthCounts = Array(12).fill(0);
  let longest = 0;
  let current = 0;
  let characters = 0;
  let previous = "";
  for (const diary of diaries) {
    monthCounts[fromKey(diary.date).getMonth()]++;
    current = previous && offsetDate(previous, 1) === diary.date ? current + 1 : 1;
    longest = Math.max(longest, current);
    characters += countCharacters(diary.body);
    previous = diary.date;
  }
  $("review-year").textContent = reviewYear + " 年";
  $("review-previous-year").disabled = reviewYear === 1;
  $("review-next-year").disabled = reviewYear === 9999;
  $("review-current-year").disabled = reviewYear === new Date().getFullYear();
  $("year-recorded").textContent = diaries.length;
  $("year-streak").textContent = longest;
  $("year-characters").textContent = characters.toLocaleString("zh-CN");
  const months = monthCounts.map((count, month) => {
    const button = el("button", "year-month");
    button.type = "button";
    button.dataset.month = month;
    const last = yearMonth(reviewYear, month);
    last.setMonth(last.getMonth() + 1, 0);
    const meter = el("progress", "year-month-meter");
    meter.max = last.getDate();
    meter.value = count;
    meter.setAttribute("aria-hidden", "true");
    button.append(el("strong", "", month + 1 + " 月"), meter, el("span", "year-month-count", count + " 天"));
    return button;
  });
  $("year-months").replaceChildren(...months);
}

function clearProcessedNotes(ids) {
  for (const id of ids) selected.delete(id);
  if (batchMode && selected.size === 0) batchMode = false;
}

function trashNotes(ids) {
  return runAction(async () => {
    const before = await applyNoteChange("TrashNotes", ids);
    clearProcessedNotes(ids);
    renderNotes();
    animateNotes(before, { kind: "trash", ids });
    const message = ids.length === 1 ? "随手记已移到回收站" : "已将 " + ids.length + " 条随手记移到回收站";
    showToast(message, { type: "trash", ids });
  });
}

function restoreNotes(ids) {
  return runAction(async () => {
    const before = await applyNoteChange("RestoreNotes", ids);
    clearProcessedNotes(ids);
    renderNotes();
    animateNotes(before, { kind: "restore", ids });
    showToast(ids.length === 1 ? "已恢复随手记" : "已恢复 " + ids.length + " 条随手记");
  });
}

function searchTerms() {
  return searchInput.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

function tagKey(tag) {
  return tag.toLowerCase();
}

function updateSearchTags(selectedTag) {
  const tags = new Map();
  for (const diary of workingDiaries()) {
    for (const tag of diary.tags ?? []) tags.set(tagKey(tag), tag);
  }
  const options = [...tags.entries()].sort((a, b) => a[1].localeCompare(b[1], "zh-CN")).map(([key, label]) => {
    const option = el("option", "", label);
    option.value = key;
    return option;
  });
  const all = el("option", "", "全部标签");
  all.value = "";
  searchTag.replaceChildren(all, ...options);
  searchTag.value = tags.has(selectedTag) ? selectedTag : "";
  searchTag.disabled = tags.size === 0;
}

function buildSearchIndex() {
  const favorites = searchScope === "favorites";
  const memories = searchScope === "memories";
  const tag = searchTag.value;
  const diaries = memories ? pastDiaries() : workingDiaries();
  const items = diaries.filter((diary) => {
    return (!favorites || diary.favorite) && (!tag || diary.tags?.some((label) => tagKey(label) === tag));
  }).map((diary) => ({
    type: "diary",
    date: diary.date,
    order: fromKey(diary.date).getTime(),
    heading: diary.title.trim() || (diary.body.trim() ? "无标题日记" : "心情记录"),
    content: diary.body,
    favorite: diary.favorite,
    mood: moods.get(diary.mood),
    tags: diary.tags ?? [],
  }));
  for (const note of searchScope === "all" && !tag ? book.notes : []) {
    const view = viewForNote(note);
    if (view === "trash") continue;
    const created = new Date(note.createdAt);
    items.push({
      type: "note",
      id: note.id,
      view,
      date: dateKey(created),
      order: created.getTime(),
      heading: "随手记",
      content: note.text,
    });
  }
  return items.sort((a, b) => b.order - a.order);
}

function searchItems(terms) {
  if (!terms.length && !searchTag.value && searchScope === "all") return [];
  searchIndex ??= buildSearchIndex();
  if (!terms.length) return searchIndex;
  return searchIndex.filter((item) => {
    item.searchable ??= [item.heading, item.content, item.date, calendarDayLabel(fromKey(item.date), false),
      item.mood, ...(item.tags ?? [])].join(" ").toLocaleLowerCase();
    return terms.every((term) => item.searchable.includes(term));
  });
}

function previewText(content, terms) {
  const compact = content.trim().replace(/\s+/g, " ");
  if (!compact) return "";
  const lowered = compact.toLocaleLowerCase();
  const positions = terms.map((term) => lowered.indexOf(term)).filter((index) => index >= 0);
  const start = positions.length ? Math.max(0, Math.min(...positions) - 20) : 0;
  const end = Math.min(compact.length, start + 88);
  return (start ? "…" : "") + compact.slice(start, end) + (end < compact.length ? "…" : "");
}

function searchResultText(className, text, pattern) {
  const node = el("span", className);
  if (!pattern) {
    node.textContent = text;
    return node;
  }
  const parts = text.split(pattern);
  for (const [index, part] of parts.entries()) {
    node.append(index % 2 === 0 ? part : el("mark", "", part));
  }
  return node;
}

function searchPattern(terms) {
  const escapedTerms = [...terms].sort((a, b) => b.length - a.length).map((term) => term.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&"));
  return escapedTerms.length ? new RegExp("(" + escapedTerms.join("|") + ")", "giu") : null;
}

function renderSearch() {
  const terms = searchTerms();
  searchHits = searchItems(terms);
  const context = searchScope === "memories" ? dateFormatter.format(fromKey(activeDate)) : "";
  $("search-all").setAttribute("aria-pressed", String(searchScope === "all"));
  $("search-favorites").setAttribute("aria-pressed", String(searchScope === "favorites"));
  $("search-memories").setAttribute("aria-pressed", String(searchScope === "memories"));
  $("search-summary").textContent = searchSummary(terms, searchHits.length, context);
  renderSearchPage(0);
}

function renderSearchPage(start) {
  searchSelection = -1;
  searchInput.removeAttribute("aria-activedescendant");
  const terms = searchTerms();
  const pattern = searchPattern(terms);
  const rows = searchPager.slice(searchHits, start).map((item, offset) => {
    const index = searchPager.start + offset;
    const button = el("button", "search-result");
    const label = item.type === "diary" ? (item.favorite ? "已收藏" : item.mood || "日记") : (item.view === "archived" ? "已整理" : "待整理");
    button.type = "button";
    button.dataset.searchIndex = index;
    button.id = "search-hit-" + index;
    button.tabIndex = -1;
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", "false");
    button.setAttribute("aria-posinset", index + 1);
    button.setAttribute("aria-setsize", searchHits.length);
    button.append(
      searchResultText("search-result-title", item.heading, pattern),
      el("span", "search-result-meta", label + " · " + calendarDayLabel(fromKey(item.date), false)),
    );
    const preview = previewText(item.content, terms);
    if (preview) button.append(searchResultText("search-result-preview", preview, pattern));
    return button;
  });
  $("search-results").replaceChildren(...rows);
  $("search-results").scrollTop = 0;
}

function searchSummary(terms, count, context) {
  if (!terms.length && !searchTag.value && searchScope === "all") return "输入关键词后，可用方向键选择，按 Enter 打开";
  if (!count) {
    if (terms.length || searchTag.value) return "没有匹配的记录";
    return context ? "往年的 " + context + " 没有日记" : "还没有收藏的日记";
  }
  return context ? "往年的 " + context + " · " + count + " 篇日记" : "找到 " + count + " 条记录";
}

function openSearch(scope = "all", tag = "") {
  if (busy || closing || !loaded) return;
  searchIndex = undefined;
  searchScope = scope;
  if (scope !== "all" || tag) searchInput.value = "";
  updateSearchTags(tagKey(tag));
  if (!searchDialog.open) searchDialog.showModal();
  renderSearch();
  searchInput.focus();
  searchInput.select();
}

function openSearchResult(index) {
  const item = searchHits[index];
  if (!item || busy || closing) return;
  const pattern = searchPattern(searchTerms());
  searchDialog.close();
  runAction(() => {
    if (item.type === "diary") {
      if (mobileNotesOpen) setNotesOpen(false);
      renderDiary(item.date);
      if (!findEditorMatch(body, pattern) && !findEditorMatch(title, pattern)) body.focus();
      return;
    }
    if (focusMode && !mobileLayout.matches) setFocusMode(false);
    setNotesOpen(true);
    if (!noteMatches(item.content, noteFilterTerms())) noteQuery.value = "";
    if (notesCurrentOnly && item.view === "archived" && book.notes.find((note) => note.id === item.id)?.diaryDate !== activeDate) {
      notesCurrentOnly = false;
    }
    selectNoteTab(item.view, item.id);
    const card = [...$("note-list").children].find((node) => node.dataset.noteId === item.id);
    if (!card) return;
    card.classList.add("note-highlight");
    const content = card.querySelector(".note-content");
    const text = content.textContent;
    const marked = searchResultText("", text, pattern);
    const match = marked.querySelector("mark");
    if (match) {
      content.replaceChildren(...marked.childNodes);
      match.tabIndex = -1;
      match.scrollIntoView({ block: "center" });
      match.focus({ preventScroll: true });
    } else {
      card.scrollIntoView({ block: "nearest" });
      card.querySelector("button")?.focus({ preventScroll: true });
    }
    setTimeout(() => {
      card.classList.remove("note-highlight");
      if (match && content.contains(match)) {
        const hadFocus = document.activeElement === match;
        content.textContent = text;
        if (hadFocus) card.querySelector("button")?.focus({ preventScroll: true });
      }
    }, 2500);
  });
}

function moveSearchSelection(delta) {
  if (!searchHits.length) return;
  const rows = $("search-results").children;
  rows[searchSelection - searchPager.start]?.setAttribute("aria-selected", "false");
  const next = searchSelection < 0
    ? searchPager.start + (delta < 0 ? rows.length - 1 : 0)
    : (searchSelection + delta + searchHits.length) % searchHits.length;
  if (next < searchPager.start || next >= searchPager.start + rows.length) renderSearchPage(next);
  searchSelection = next;
  const row = rows[next - searchPager.start];
  row.setAttribute("aria-selected", "true");
  searchInput.setAttribute("aria-activedescendant", row.id);
  row.scrollIntoView({ block: "nearest" });
}

title.addEventListener("input", scheduleSave);
body.addEventListener("input", scheduleSave);
noteInput.addEventListener("input", () => {
  scheduleNoteDraft();
  updateControls();
});
$("save-diary").addEventListener("click", () => runAction(() => {}));
$("today").addEventListener("click", () => openDate(today()));
$("previous-day").addEventListener("click", () => openDate(offsetDate(activeDate, -1)));
$("next-day").addEventListener("click", () => openDate(offsetDate(activeDate, 1)));
$("pick-date").addEventListener("click", () => openDatePicker());
$("month-label").addEventListener("click", () => openDatePicker({ month: visibleMonth, jump: true }));
$("quick-note").addEventListener("click", openComposer);
$("close-compose").addEventListener("click", () => composeDialog.close());
$("focus-mode").addEventListener("click", () => setFocusMode(!focusMode));
$("toggle-notes").addEventListener("click", () => {
  if (mobileLayout.matches) {
    setNotesOpen(!mobileNotesOpen);
  } else if (focusMode) {
    focusMode = false;
    setNotesOpen(true);
  } else {
    setNotesOpen(!notesOpen);
  }
});
function closeNotes() {
  setNotesOpen(false);
  $("toggle-notes").focus();
}
$("close-notes").addEventListener("click", closeNotes);
$("toggle-note-filter").addEventListener("click", () => setNoteFilter($("note-filter").hidden));
noteQuery.addEventListener("input", () => {
  renderNotes({ reset: true });
});
noteQuery.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  setNoteFilter(false);
});
notesSheet.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeNotes();
});
notesSheet.addEventListener("click", (event) => {
  if (event.target === notesSheet) closeNotes();
});
mobileLayout.addEventListener("change", () => {
  mobileNotesOpen = false;
  updateLayout();
});
$("open-search").addEventListener("click", () => openSearch());
$("open-favorites").addEventListener("click", () => openSearch("favorites"));
$("open-memories").addEventListener("click", () => openSearch("memories"));
for (const [id, scope] of [["search-all", "all"], ["search-favorites", "favorites"], ["search-memories", "memories"]]) {
  $(id).addEventListener("click", () => {
    searchIndex = undefined;
    searchScope = scope;
    renderSearch();
  });
}
$("favorite-diary").addEventListener("click", () => runAction(async () => {
  const diary = await call("SetDiaryFavorite", activeDate, !savedDiary.favorite);
  rememberDiary(diary);
  renderRecent();
}));
for (const [index, template] of writingTemplates.entries()) {
  const option = el("button", "text-button", template.label);
  option.type = "button";
  option.addEventListener("click", () => selectTemplate(index));
  $("template-options").append(option);
}
$("open-templates").addEventListener("click", () => {
  selectTemplate(templateIndex);
  templatesDialog.showModal();
});
$("close-templates").addEventListener("click", () => templatesDialog.close());
$("insert-template").addEventListener("click", insertTemplate);
function saveMood(mood) {
  if (mood === (savedDiary.mood || "")) {
    moodDialog.close();
    return;
  }
  $("mood-error").hidden = true;
  runAction(async () => {
    rememberDiary(await call("SetDiaryMood", activeDate, mood));
    renderDiaryTags();
    renderCalendar();
    renderRecent();
    setSaveState(hasDiary(savedDiary) ? "saved" : "idle", hasDiary(savedDiary) ? "已保存" : "自动保存");
    confirmSave();
    moodDialog.close();
  });
}
for (const [mood, name] of moods) {
  const option = el("button", "button secondary mood-option");
  option.type = "button";
  option.dataset.mood = mood;
  option.append(el("span", "mood-dot"), name);
  option.addEventListener("click", () => saveMood(mood));
  $("mood-options").append(option);
}
$("open-mood").addEventListener("click", () => {
  for (const button of $("mood-options").children) {
    button.setAttribute("aria-pressed", String(button.dataset.mood === savedDiary.mood));
  }
  $("clear-mood").disabled = !savedDiary.mood;
  $("mood-error").hidden = true;
  moodDialog.showModal();
});
$("close-mood").addEventListener("click", () => moodDialog.close());
$("clear-mood").addEventListener("click", () => saveMood(""));
$("sidebar-settings").addEventListener("click", () => $("open-data").click());
$("open-data").addEventListener("click", () => {
  if (backupPreview?.id) call("CancelBackupImport", backupPreview.id).catch(() => {});
  backupPreview = undefined;
  $("data-error").hidden = true;
  renderBackupPreview();
  dataDialog.showModal();
});
$("close-data").addEventListener("click", () => dataDialog.close());
function exportData(method, message, ...args) {
  return runAction(async () => {
    $("data-error").hidden = true;
    if (method === "ExportBackup") await flushNoteDraft();
    if (await call(method, ...args)) {
      dataDialog.close();
      showToast(message);
    }
  });
}
$("export-current").addEventListener("click", () => exportData("ExportMarkdown", "已导出 Markdown", activeDate));
$("export-all").addEventListener("click", () => exportData("ExportMarkdown", "已导出 Markdown", ""));
$("export-backup").addEventListener("click", () => exportData("ExportBackup", "已保存完整备份"));
$("preview-import").addEventListener("click", () => runAction(async () => {
  backupPreview = undefined;
  renderBackupPreview();
  $("data-error").hidden = true;
  await flushNoteDraft();
  backupPreview = await call("PreviewBackupImport");
  renderBackupPreview();
}));
$("cancel-import").addEventListener("click", () => {
  if (backupPreview?.id) call("CancelBackupImport", backupPreview.id).catch(() => {});
  backupPreview = undefined;
  $("data-error").hidden = true;
  renderBackupPreview();
});
$("apply-import").addEventListener("click", () => runAction(async () => {
  if (!backupPreview) return;
  $("data-error").hidden = true;
  const data = await call("ImportBackup", backupPreview.id);
  updateBook(data);
  if (backupPreview.draft) savedNoteDraft = noteInput.value = data.noteDraft ?? "";
  backupPreview = undefined;
  dataDialog.close();
  renderDiary(activeDate);
  showToast("备份已合并");
}));
$("open-tags").addEventListener("click", () => {
  draftTags = [...(savedDiary.tags ?? [])];
  $("tag-input").value = "";
  $("tags-error").hidden = true;
  renderDraftTags();
  tagsDialog.showModal();
});
$("close-tags").addEventListener("click", () => tagsDialog.close());
$("tag-form").addEventListener("submit", (event) => {
  event.preventDefault();
  stageTag();
  $("tag-input").focus();
});
$("save-tags").addEventListener("click", () => runAction(async () => {
  stageTag();
  $("tags-error").hidden = true;
  rememberDiary(await call("SetDiaryTags", activeDate, draftTags));
  tagsDialog.close();
  renderDiaryTags();
}));
$("open-reader").addEventListener("click", openReader);
$("close-reader").addEventListener("click", () => readerDialog.close());
$("reader-markdown").addEventListener("click", () => {
  readerMarkdown = !readerMarkdown;
  renderReaderBody(readerEntries[readerIndex]);
});
$("reader-previous").addEventListener("click", () => moveReader(-1));
$("reader-next").addEventListener("click", () => moveReader(1));
$("reader-sources").addEventListener("click", () => {
  const date = readerEntries[readerIndex].date;
  readerDialog.close();
  runAction(() => {
    if (date !== activeDate) renderDiary(date);
    if (focusMode && !mobileLayout.matches) setFocusMode(false);
    notesCurrentOnly = true;
    noteQuery.value = "";
    setNotesOpen(true);
    selectNoteTab("archived");
    $("notes-current-only").focus();
  });
});
$("reader-edit").addEventListener("click", () => {
  const date = readerEntries[readerIndex].date;
  readerDialog.close();
  if (date === activeDate) {
    body.focus();
    return;
  }
  runAction(() => {
    renderDiary(date);
    body.focus();
  });
});
readerDialog.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || getSelection()?.toString()) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  moveReader(event.key === "ArrowLeft" ? -1 : 1);
});
function openHistory(date = activeDate) {
  return runAction(async () => {
    if (date !== activeDate) renderDiary(date);
    $("history-error").hidden = true;
    $("history-date").textContent = calendarDayLabel(fromKey(activeDate), false);
    renderVersions(await call("DiaryVersions", activeDate));
    historyDialog.showModal();
  });
}
$("open-history").addEventListener("click", () => openHistory());
$("close-history").addEventListener("click", () => historyDialog.close());
$("history-versions").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-version]");
  if (button) selectDiaryVersion(diaryVersions.find((version) => version.id === button.dataset.version));
});
$("save-version").addEventListener("click", () => runAction(async () => {
  $("history-error").hidden = true;
  renderVersions(await call("SaveDiaryVersion", activeDate));
}));
$("restore-version").addEventListener("click", () => runAction(async () => {
  if (!selectedVersion) return;
  $("history-error").hidden = true;
  rememberDiary(await call("RestoreDiaryVersion", activeDate, selectedVersion.id));
  historyDialog.close();
  renderDiary(activeDate);
  showToast("已恢复所选版本");
}));
$("close-search").addEventListener("click", () => searchDialog.close());
searchInput.addEventListener("input", renderSearch);
searchTag.addEventListener("change", () => {
  searchIndex = undefined;
  renderSearch();
});
searchDialog.addEventListener("close", () => {
  if (searchDialog.open) return;
  searchIndex = undefined;
  searchHits = [];
  $("search-results").replaceChildren();
});
searchInput.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    searchDialog.close();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    moveSearchSelection(event.key === "ArrowDown" ? 1 : -1);
  } else if (event.key === "Enter") {
    event.preventDefault();
    openSearchResult(searchSelection < 0 ? searchPager.start : searchSelection);
  }
});
$("search-results").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-search-index]");
  if (button) openSearchResult(Number(button.dataset.searchIndex));
});
for (const [id, delta] of [["previous-month", -1], ["next-month", 1]]) {
  $(id).addEventListener("click", () => {
    visibleMonth.setMonth(visibleMonth.getMonth() + delta);
    renderCalendar();
    turnMonth($("calendar-days"), delta > 0);
  });
}
for (const id of ["calendar-days", "recent-diaries", "note-list"]) {
  $(id).addEventListener("click", (event) => {
    const button = event.target.closest("button[data-date]");
    if (!button) return;
    if (id === "note-list" && mobileNotesOpen) setNotesOpen(false);
    openDate(button.dataset.date, id === "calendar-days");
  });
}
$("calendar-days").addEventListener("keydown", (event) => navigateCalendar(event, (date) => {
  visibleMonth = monthStart(date);
  renderCalendar(date);
}));
for (const [view, id] of Object.entries(noteTabs)) {
  $(id).addEventListener("click", () => selectNoteTab(view));
}
$("batch-mode").addEventListener("click", () => {
  batchMode = !batchMode;
  selected.clear();
  renderNotes();
});
$("notes-current-only").addEventListener("click", () => {
  notesCurrentOnly = !notesCurrentOnly;
  renderNotes({ reset: true });
});
$("select-all-notes").addEventListener("click", () => {
  const check = selected.size !== filteredNotes.length;
  selected.clear();
  if (check) {
    for (const note of filteredNotes) selected.add(note.id);
  }
  for (const box of $("note-list").querySelectorAll("input[data-note]")) box.checked = check;
  updateControls();
});
$("note-list").addEventListener("change", (event) => {
  const checkbox = event.target.closest("input[data-note]");
  if (!checkbox) return;
  if (checkbox.checked) selected.add(checkbox.dataset.note);
  else selected.delete(checkbox.dataset.note);
  updateControls();
});
$("note-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-note-action]");
  if (!button || busy || closing || !loaded) return;
  const action = button.dataset.noteAction;
  if (action === "compose") {
    openComposer();
    return;
  }
  const card = button.closest("[data-note-id]");
  const id = card.dataset.noteId;
  if (action === "attach") {
    attachNotes(activeDate, [id]);
  } else if (action === "restore") {
    restoreNotes([id]);
  } else if (action === "more") {
    noteMenu.dataset.noteId = id;
    const pin = noteMenu.querySelector('[data-menu-action="pin"]');
    pin.hidden = noteView !== "pending";
    pin.textContent = card.dataset.pinned ? "取消置顶" : "置顶";
    noteMenu.querySelector('[data-menu-action="date"]').hidden = noteView !== "pending";
    const anchor = button.getBoundingClientRect();
    noteMenu.showPopover({ source: button });
    noteMenu.style.left = Math.max(8, anchor.right - noteMenu.offsetWidth) + "px";
    noteMenu.style.top = (anchor.bottom + noteMenu.offsetHeight + 8 <= innerHeight
      ? anchor.bottom + 4 : anchor.top - noteMenu.offsetHeight - 4) + "px";
    noteMenu.querySelector("button:not([hidden])").focus();
  }
});
noteMenu.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-menu-action]");
  if (!button || busy || closing || !loaded) return;
  const id = noteMenu.dataset.noteId;
  const action = button.dataset.menuAction;
  noteMenu.hidePopover();
  if (action === "date") {
    chooseMergeDate([id]);
    return;
  }
  if (action === "trash") {
    trashNotes([id]);
    return;
  }
  const note = book.notes.find((entry) => entry.id === id);
  if (!note) return;
  if (action === "pin") {
    runAction(async () => {
      const before = await applyNoteChange("SetNotePinned", id, !note.pinned);
      renderNotes();
      animateNotes(before, { kind: "pin", ids: [id] });
      if (!toastAction) showToast(note.pinned ? "已取消置顶" : "已置顶随手记");
    });
    return;
  }
  editingNote = note.id;
  $("edit-error").hidden = true;
  $("edit-text").value = note.text;
  editDialog.showModal();
  $("edit-text").focus();
});
$("note-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!noteInput.value.trim()) return;
  $("compose-error").hidden = true;
  runAction(async () => {
    const before = await applyNoteChange("AddNote", noteInput.value);
    clearTimeout(noteDraftTimer);
    savedNoteDraft = noteInput.value = "";
    writeLocal(noteDraftKey, "");
    composeDialog.close();
    renderNotes({ reset: noteView === "pending" });
    if (noteView === "pending") {
      animateNotes(before, { kind: "add", ids: [book.notes.at(-1).id] });
    }
    if (!toastAction) showToast("已保存随手记");
  });
});
$("edit-form").addEventListener("submit", (event) => {
  event.preventDefault();
  $("edit-error").hidden = true;
  runAction(async () => {
    const before = await applyNoteChange("EditNote", editingNote, $("edit-text").value);
    editDialog.close();
    renderNotes();
    animateNotes(before, { kind: "edit", ids: [editingNote] });
    showToast("已更新随手记");
  });
});
$("cancel-edit").addEventListener("click", () => editDialog.close());

$("open-merge").addEventListener("click", () => attachNotes(activeDate, [...selected]));
$("choose-merge-date").addEventListener("click", () => chooseMergeDate([...selected]));
$("merge-by-day").addEventListener("click", previewBatchMerge);
$("batch-trash").addEventListener("click", () => trashNotes([...selected]));
$("batch-restore").addEventListener("click", () => restoreNotes([...selected]));
$("close-batch-merge").addEventListener("click", () => batchMergeDialog.close());
$("confirm-batch-merge").addEventListener("click", () => {
  $("batch-merge-error").hidden = true;
  attachGroups(batchMergeGroups, "MergeNotesByCreatedDate", [...batchMergeGroups.values()].flat());
});
$("close-date").addEventListener("click", () => dateDialog.close());
$("open-review").addEventListener("click", () => openReview(visibleMonth));
$("picker-review").addEventListener("click", () => {
  dateDialog.close();
  openReview(pickerMonth);
});
$("close-review").addEventListener("click", () => reviewDialog.close());
$("open-year-review").addEventListener("click", () => {
  reviewDialog.close();
  openYearReview(reviewMonth.getFullYear());
});
$("close-year-review").addEventListener("click", () => yearReviewDialog.close());
for (const [id, shift] of [["review-previous-year", -1], ["review-next-year", 1], ["review-current-year", 0]]) {
  $(id).addEventListener("click", () => {
    reviewYear = shift ? reviewYear + shift : new Date().getFullYear();
    renderYearReview();
  });
}
$("year-months").addEventListener("click", (event) => {
  const month = event.target.closest("button[data-month]");
  if (!month) return;
  yearReviewDialog.close();
  openReview(yearMonth(reviewYear, Number(month.dataset.month)));
});
for (const [id, delta] of [["review-previous", -1], ["review-next", 1]]) {
  $(id).addEventListener("click", () => {
    reviewMonth.setMonth(reviewMonth.getMonth() + delta);
    renderReview();
    turnMonth($("review-days"), delta > 0);
  });
}
$("review-days").addEventListener("click", (event) => {
  const day = event.target.closest("button[data-date]");
  if (!day) return;
  reviewDialog.close();
  openDate(day.dataset.date);
});
$("picker-jump").addEventListener("click", () => toggleDateJump($("date-jump").hidden));
for (const [id, delta] of [["picker-previous", -1], ["picker-next", 1]]) {
  $(id).addEventListener("click", () => {
    pickerMonth.setMonth(pickerMonth.getMonth() + delta);
    toggleDateJump(false);
    renderDatePicker();
    turnMonth($("picker-days"), delta > 0);
  });
}
for (let month = 0; month < 12; month++) {
  const option = el("option", "", month + 1 + " 月");
  option.value = month;
  $("jump-month").append(option);
}
$("date-jump").addEventListener("submit", (event) => {
  event.preventDefault();
  const previousMonth = pickerMonth.getTime();
  pickerMonth.setFullYear($("jump-year").valueAsNumber, Number($("jump-month").value), 1);
  toggleDateJump(false);
  renderDatePicker(dateKey(pickerMonth));
  if (pickerMonth.getTime() !== previousMonth) turnMonth($("picker-days"), pickerMonth.getTime() > previousMonth);
});
$("picker-days").addEventListener("keydown", (event) => navigateCalendar(event, (date) => {
  pickerMonth = monthStart(date);
  renderDatePicker(date);
}));
$("picker-days").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-date]");
  if (button && !button.disabled) selectPickerDate(button.dataset.date);
});
$("picker-today").addEventListener("click", () => selectPickerDate(today()));
$("picker-yesterday").addEventListener("click", () => selectPickerDate(yesterday()));
$("confirm-date").addEventListener("click", () => {
  $("merge-error").hidden = true;
  attachNotes(pickerDate, mergeIDs);
});
$("undo-merge").addEventListener("click", () => {
  const action = toastAction;
  if (action?.type !== "merge") return;
  runAction(async () => {
    const before = await applyNoteChange("UndoMerge");
    if (action.dates.includes(activeDate)) renderDiary(activeDate);
    else {
      renderCalendar();
      renderRecent();
      renderNotes();
    }
    animateNotes(before, { kind: "undo", ids: action.ids });
    showToast("已撤销加入日记");
  });
});
$("restore-toast").addEventListener("click", () => {
  if (toastAction?.type === "trash") restoreNotes(toastAction.ids);
});
$("view-toast").addEventListener("click", () => {
  if (toastAction?.type !== "merge" || !toastAction.date) return;
  if (mobileNotesOpen) setNotesOpen(false);
  openDate(toastAction.date);
});
$("history-toast").addEventListener("click", () => {
  if (toastAction?.type !== "history") return;
  if (mobileNotesOpen) setNotesOpen(false);
  openHistory(toastAction.date);
});
$("close-toast").addEventListener("click", hideToast);
const openTimer = createWritingTimer();
const commandPalette = createCommandPalette([
  { name: "新建随手记", shortcut: "Ctrl+N", keywords: "便签 quick note", run: openComposer },
  { name: "回到今天", keywords: "日期 today", run: () => openDate(today()) },
  { name: "选择日记日期", keywords: "日历 date calendar", run: openDatePicker },
  { name: "搜索日记和随手记", shortcut: "Ctrl+F", keywords: "查找 search", run: () => openSearch() },
  { name: "打开月度回顾", keywords: "月份 统计 month", run: () => openReview(monthStart(activeDate)) },
  { name: "打开年度足迹", keywords: "年份 统计 连续 year", run: () => openYearReview(fromKey(activeDate).getFullYear()) },
  { name: "打开收藏", keywords: "星标 favorites", run: () => openSearch("favorites") },
  { name: "打开往年此日", keywords: "回忆 历史 memories", run: () => openSearch("memories") },
  { name: "阅读当前日记", keywords: "浏览 read", available: () => !$("open-reader").disabled, run: openReader },
  { name: "查看日记版本", keywords: "历史 快照 恢复 version", run: () => $("open-history").click() },
  { name: "打开写作模板", keywords: "提纲 template", run: () => $("open-templates").click() },
  { name: "打开写作计时", keywords: "倒计时 timer", run: openTimer },
  { name: "打开日记设置", keywords: "外观 主题 备份 导出 settings", run: () => $("open-data").click() },
  { name: "切换专注模式", shortcut: "Ctrl+Shift+F", keywords: "写作 focus", available: () => !mobileLayout.matches, run: () => setFocusMode(!focusMode) },
  { name: "立即保存", shortcut: "Ctrl+S", keywords: "存档 save", run: () => runAction(() => {}) },
]);
function openCommands() {
  if (busy || closing || !loaded) return;
  if (mobileNotesOpen) setNotesOpen(false);
  commandPalette();
}
$("open-commands").addEventListener("click", openCommands);
$("settings-commands").addEventListener("click", () => {
  dataDialog.close();
  openCommands();
});
$("settings-timer").addEventListener("click", () => {
  dataDialog.close();
  openTimer();
});
document.addEventListener("keydown", (event) => {
  if (event.isComposing || document.querySelector("dialog[open]:not(#notes-sheet, #compose-dialog)")) return;
  if (composeDialog.open) {
    if (event.ctrlKey && event.key === "Enter" && !$("save-note").disabled) {
      event.preventDefault();
      pressButton($("save-note"));
      $("note-form").requestSubmit();
    }
    return;
  }
  if (noteMenu.matches(":popover-open")) return;
  if (event.key === "Escape" && focusMode && !mobileLayout.matches) {
    setFocusMode(false);
    $("focus-mode").focus();
    return;
  }
  if (!event.ctrlKey || event.altKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (key === "k" && !event.shiftKey) {
    event.preventDefault();
    openCommands();
  } else if (key === "f" && event.shiftKey && !mobileLayout.matches) {
    event.preventDefault();
    setFocusMode(!focusMode);
    if (!focusMode) $("focus-mode").focus();
  } else if (key === "f") {
    event.preventDefault();
    pressButton($("open-search"));
    openSearch();
  } else if (key === "n" && !event.shiftKey) {
    event.preventDefault();
    pressButton($("quick-note"));
    openComposer();
  } else if (key === "s" && !event.shiftKey) {
    event.preventDefault();
    pressButton($("save-diary"));
    runAction(() => {});
  }
});

Events.On("daybook:close", async () => {
  if (closing) return;
  closing = true;
  updateControls();
  try {
    await enqueue(async () => {
      await flushDiary();
      await flushNoteDraft();
    });
    await call("CloseWindow");
  } catch (error) {
    closing = false;
    updateControls();
    showError(error);
  }
});

setUpCover();
updateLayout();
renderDiary(activeDate);
try {
  const data = await call("Load");
  updateBook(data);
  savedNoteDraft = data.noteDraft ?? "";
  noteInput.value = data.noteDraft ?? readLocal(noteDraftKey) ?? "";
  if (data.noteDraft != null) writeLocal(noteDraftKey, "");
  if (noteInput.value !== savedNoteDraft) scheduleNoteDraft();
  loaded = true;
  title.disabled = body.disabled = noteInput.disabled = false;
  renderDiary(activeDate);
  await call("FrontendReady");
  openWorkspace();
} catch (error) {
  setSaveState("error", "无法打开日记");
  showError(error);
}
