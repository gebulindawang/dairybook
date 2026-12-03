import { Call, Events } from "/wails/runtime.js";
import { changeNoteTab, nodGoblin, pressButton, turnDiary, turnMonth } from "./diary-motion.js";
import { animateMerge, animateNotes, cancelNoteMotion, captureNotes } from "./note-motion.js";

const $ = (id) => document.getElementById(id);
// Wails reflects the package name of services in the executable as "main".
const call = (method, ...args) =>
  Call.ByName("main.DiaryService." + method, ...args);

const title = $("diary-title");
const body = $("diary-body");
const noteInput = $("note-text");
const mergeDialog = $("merge-dialog");
const editDialog = $("edit-dialog");
const searchDialog = $("search-dialog");
const searchInput = $("search-input");
const dateFormatter = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const weekdayFormatter = new Intl.DateTimeFormat("zh-CN", { weekday: "long" });
const timeFormatter = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const calendarFormatter = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long" });

let book = { notes: [], diaries: [] };
let activeDate = dateKey(new Date());
let visibleMonth = fromKey(activeDate);
visibleMonth.setDate(1);
let savedDiary = { title: "", body: "" };
const selected = new Set();
const noteTabs = { pending: "pending-tab", archived: "archived-tab", trash: "trash-tab" };
const notesPreference = "daybook.notes-open";
const noteDraftKey = "daybook.note-draft";
let noteView = "pending";
let editingNote = "";
let toastAction = null;
let searchHits = [];
let searchSelection = -1;
let loaded = false;
let busy = false;
let closing = false;
let saveTimer;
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
  return book.diaries.find((diary) => diary.date === date) ?? { date, title: "", body: "" };
}

function updateBook(data) {
  book = { notes: data.notes ?? [], diaries: data.diaries ?? [] };
}

function renderCalendar() {
  $("month-label").textContent = calendarFormatter.format(visibleMonth);
  const start = new Date(visibleMonth);
  start.setDate(1 - ((start.getDay() + 6) % 7));
  const written = new Set(book.diaries.map((diary) => diary.date));
  const days = [];
  for (let i = 0; i < 42; i++) {
    const key = dateKey(start);
    const button = el("button", "day", String(start.getDate()));
    button.type = "button";
    button.dataset.date = key;
    button.classList.toggle("outside", start.getMonth() !== visibleMonth.getMonth());
    button.classList.toggle("has-diary", written.has(key));
    button.setAttribute("aria-label", calendarDayLabel(start, written.has(key)));
    button.setAttribute("aria-pressed", String(key === activeDate));
    if (key === today()) button.classList.add("current");
    days.push(button);
    start.setDate(start.getDate() + 1);
  }
  $("calendar-days").replaceChildren(...days);
}

function calendarDayLabel(date, hasDiary) {
  const label = date.getFullYear() + "年" + dateFormatter.format(date);
  return hasDiary ? label + "，有日记" : label;
}

function renderRecent() {
  const recent = [...book.diaries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const items = recent.map((diary) => {
    const button = el("button", "recent-item");
    button.type = "button";
    button.dataset.date = diary.date;
    if (diary.date === activeDate) button.setAttribute("aria-current", "true");
    const label = diary.title.trim() || diary.body.trim().split("\n")[0] || "无标题日记";
    button.append(el("span", "recent-title", label), el("span", "recent-date", dateFormatter.format(fromKey(diary.date))));
    return button;
  });
  $("recent-diaries").replaceChildren(...(items.length ? items : [el("p", "recent-empty", "写过的日记会出现在这里")]));
}

function renderDiary(date) {
  const previousDate = activeDate;
  const previousMonth = visibleMonth.getTime();
  if (date !== previousDate) cancelNoteMotion();
  activeDate = date;
  const current = fromKey(date);
  visibleMonth = new Date(current);
  visibleMonth.setDate(1);
  savedDiary = diaryFor(date);
  title.value = savedDiary.title;
  body.value = savedDiary.body;
  $("banner-weekday").textContent = current.getFullYear() + " 年 · " + weekdayFormatter.format(current);
  $("banner-date").textContent = dateFormatter.format(current);
  $("today-tag").hidden = date !== today();
  body.placeholder = date === today() ? "今天想记下什么？" : "那天发生了什么？";
  $("save-state").textContent = loaded ? (savedDiary.title || savedDiary.body ? "已保存" : "空白日记") : "正在打开…";
  renderCharacterCount();
  renderCalendar();
  renderRecent();
  renderNotes();
  if (loaded && date !== previousDate) turnDiary(date > previousDate);
  if (loaded && visibleMonth.getTime() !== previousMonth) turnMonth(visibleMonth.getTime() > previousMonth);
}

function renderCharacterCount() {
  $("character-count").textContent = [...body.value.replace(/\s/g, "")].length + " 字";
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

function renderNotes() {
  const list = $("note-list");
  const previousScroll = list.dataset.view === noteView ? list.scrollTop : 0;
  list.dataset.view = noteView;
  $("pending-count").textContent = book.notes.filter((note) => viewForNote(note) === "pending").length;
  for (const [name, id] of Object.entries(noteTabs)) {
    $(id).setAttribute("aria-pressed", String(name === noteView));
  }
  const notes = book.notes.filter((note) => viewForNote(note) === noteView).reverse();
  const cards = notes.map((note) => {
    const card = el("article", "note-card");
    card.dataset.noteId = note.id;
    const header = el("div", "note-header");
    if (noteView === "pending") {
      const checkbox = el("input", "note-checkbox");
      checkbox.type = "checkbox";
      checkbox.dataset.note = note.id;
      checkbox.checked = selected.has(note.id);
      checkbox.setAttribute("aria-label", "选择随手记 " + note.text.slice(0, 28));
      header.append(checkbox);
    }
    const recorded = el("time", "note-time", noteTime(note.createdAt));
    recorded.dateTime = note.createdAt;
    header.append(recorded);
    card.append(header, el("p", "note-content", note.text));
    const actions = el("div", "note-actions");
    if (noteView === "trash") {
      actions.append(noteButton("恢复", "restore"));
    } else {
      if (noteView === "pending") {
        const target = dateFormatter.format(fromKey(activeDate));
        actions.append(noteButton("加入本篇", "attach", "加入 " + target + " 的日记"));
      }
      actions.append(noteButton("编辑", "edit"), noteButton("移到回收站", "trash"));
    }
    if (noteView === "archived") {
      const link = el("button", "archive-link", "查看 " + dateFormatter.format(fromKey(note.diaryDate)) + " 日记 ↗");
      link.type = "button";
      link.dataset.date = note.diaryDate;
      actions.prepend(link);
    }
    card.append(actions);
    return card;
  });
  if (!cards.length) {
    const empty = el("div", "notes-empty");
    const messages = {
      pending: ["还没有待整理的随手记", "写下一句后，就可以把它加入打开的日记。"],
      archived: ["还没有已整理的随手记", "加入日记的原记录会留在这里。"],
      trash: ["回收站是空的", "移到这里的随手记可以恢复。"],
    };
    empty.append(
      el("span", "empty-icon"),
      el("strong", "", messages[noteView][0]),
      el("p", "", messages[noteView][1]),
    );
    cards.push(empty);
  }
  list.replaceChildren(...cards);
  list.scrollTop = previousScroll;
  updateControls();
}

function updateControls() {
  const unavailable = busy || closing || !loaded;
  title.readOnly = unavailable;
  body.readOnly = unavailable;
  noteInput.readOnly = unavailable;
  $("save-note").disabled = unavailable || !noteInput.value.trim();
  $("save-diary").disabled = unavailable;
  const canMerge = noteView === "pending" && selected.size > 0 && !unavailable;
  $("open-merge").disabled = !canMerge;
  $("choose-merge-date").disabled = !canMerge;
  $("open-search").disabled = !loaded || closing;
  $("quick-note").disabled = unavailable;
  $("merge-target").textContent = "加入 " + dateFormatter.format(fromKey(activeDate));
  $("selection-count").textContent = noteView === "pending"
    ? (selected.size ? "已选 " + selected.size + " 条" : "勾选可批量加入")
    : (noteView === "trash" ? "可恢复到原位置" : "已整理的原记录");
  $("merge-controls").hidden = noteView !== "pending";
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
  $("save-state").textContent = "正在保存…";
  let diary;
  try {
    diary = await call("SaveDiary", date, newTitle, newBody);
  } catch (error) {
    $("save-state").textContent = "保存失败";
    throw error;
  }
  savedDiary = diary;
  book.diaries = book.diaries.filter((entry) => entry.date !== date);
  if (diary.title.trim() || diary.body.trim()) book.diaries.push(diary);
  const changedDuringSave = title.value !== newTitle || body.value !== newBody;
  $("save-state").textContent = changedDuringSave ? "待保存" : "已保存";
  renderCalendar();
  renderRecent();
}

function scheduleSave() {
  renderCharacterCount();
  const changed = title.value !== savedDiary.title || body.value !== savedDiary.body;
  $("save-state").textContent = changed ? "待保存" : "已保存";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => enqueue(flushDiary).catch(showError), 450);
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
  if (date === activeDate && visibleMonth.getMonth() === fromKey(date).getMonth()
    && visibleMonth.getFullYear() === fromKey(date).getFullYear()) return;
  runAction(() => {
    renderDiary(date);
    if (restoreCalendarFocus) {
      $("calendar-days").querySelector('[aria-pressed="true"]')?.focus();
    }
  });
}

function showToast(message, action = null) {
  clearTimeout(toastTimer);
  toastAction = action;
  $("toast-message").textContent = message;
  $("toast").hidden = false;
  $("undo-merge").hidden = action?.type !== "merge";
  $("restore-toast").hidden = action?.type !== "trash";
  if (!action) toastTimer = setTimeout(hideToast, 6500);
}

function showError(error) {
  const message = error?.message || String(error);
  const target = mergeDialog.open ? $("merge-error") : editDialog.open ? $("edit-error") : null;
  if (!target) {
    showToast(message);
    return;
  }
  target.textContent = message;
  target.hidden = false;
}

function hideToast() {
  toastAction = null;
  $("toast").hidden = true;
}

function selectNoteTab(view) {
  const previous = noteView;
  if (previous !== view) {
    selected.clear();
    cancelNoteMotion();
  }
  noteView = view;
  renderNotes();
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
  const pane = $("notes-pane");
  const hidden = !open;
  if (pane.hidden !== hidden) cancelNoteMotion();
  pane.inert = hidden;
  pane.hidden = hidden;
  $("toggle-notes").setAttribute("aria-expanded", String(open));
  writeLocal(notesPreference, open ? "open" : "closed");
}

function focusQuickNote() {
  if (busy || closing || !loaded) return;
  setNotesOpen(true);
  selectNoteTab("pending");
  noteInput.focus();
}

async function applyNoteChange(method, ...args) {
  const result = await call(method, ...args);
  const before = captureNotes();
  updateBook(result);
  return before;
}

function attachNotes(date, ids) {
  return runAction(async () => {
    const before = await applyNoteChange("MergeNotes", date, ids);
    if (mergeDialog.open) mergeDialog.close();
    for (const id of ids) selected.delete(id);
    renderDiary(date);
    body.scrollTop = body.scrollHeight;
    animateNotes(before, { kind: "merge", ids });
    animateMerge(before, ids);
    nodGoblin();
    showToast("已将 " + ids.length + " 条随手记加入 " + dateFormatter.format(fromKey(date)), { type: "merge", date, ids });
  });
}

function trashNote(id) {
  return runAction(async () => {
    const before = await applyNoteChange("TrashNote", id);
    selected.delete(id);
    renderNotes();
    animateNotes(before, { kind: "trash", ids: [id] });
    showToast("随手记已移到回收站", { type: "trash", id });
  });
}

function restoreNote(id) {
  return runAction(async () => {
    const before = await applyNoteChange("RestoreNote", id);
    renderNotes();
    animateNotes(before, { kind: "restore", ids: [id] });
    showToast("已恢复随手记");
  });
}

function searchTerms() {
  return searchInput.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

function searchItems(terms) {
  if (!terms.length) return [];
  const draft = { date: activeDate, title: title.value, body: body.value };
  const diaries = book.diaries.filter((diary) => diary.date !== activeDate);
  if (draft.title.trim() || draft.body.trim()) diaries.push(draft);
  const items = diaries.map((diary) => ({
    type: "diary",
    date: diary.date,
    order: fromKey(diary.date).getTime(),
    heading: diary.title.trim() || "无标题日记",
    content: diary.body,
  }));
  for (const note of book.notes) {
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
  return items.filter((item) => {
    const date = fromKey(item.date);
    const searchable = [item.heading, item.content, item.date, calendarDayLabel(date, false)].join(" ").toLocaleLowerCase();
    return terms.every((term) => searchable.includes(term));
  }).sort((a, b) => b.order - a.order);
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
  const parts = text.split(pattern);
  for (const [index, part] of parts.entries()) {
    node.append(index % 2 === 0 ? part : el("mark", "", part));
  }
  return node;
}

function renderSearch() {
  const terms = searchTerms();
  const matches = searchItems(terms);
  searchHits = matches.slice(0, 50);
  searchSelection = -1;
  $("search-summary").textContent = !terms.length
    ? "输入关键词后，可用方向键选择，按 Enter 打开"
    : !matches.length ? "没有匹配的记录"
      : matches.length > searchHits.length ? "显示 " + matches.length + " 条结果中的前 50 条" : "找到 " + matches.length + " 条记录";
  const escapedTerms = terms.map((term) => term.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp("(" + escapedTerms.join("|") + ")", "giu");
  const rows = searchHits.map((item, index) => {
    const button = el("button", "search-result");
    const label = item.type === "diary" ? "日记" : (item.view === "archived" ? "已整理" : "待整理");
    button.type = "button";
    button.dataset.searchIndex = index;
    button.append(
      searchResultText("search-result-title", item.heading, pattern),
      el("span", "search-result-meta", label + " · " + calendarDayLabel(fromKey(item.date), false)),
    );
    const preview = previewText(item.content, terms);
    if (preview) button.append(searchResultText("search-result-preview", preview, pattern));
    return button;
  });
  $("search-results").replaceChildren(...rows);
}

function openSearch() {
  if (closing || !loaded) return;
  if (!searchDialog.open) searchDialog.showModal();
  renderSearch();
  searchInput.focus();
  searchInput.select();
}

function openSearchResult(index) {
  const item = searchHits[index];
  if (!item || busy || closing) return;
  searchDialog.close();
  runAction(() => {
    if (item.type === "diary") {
      renderDiary(item.date);
      body.focus();
      return;
    }
    setNotesOpen(true);
    selectNoteTab(item.view);
    const card = [...$("note-list").children].find((node) => node.dataset.noteId === item.id);
    if (!card) return;
    card.classList.add("note-highlight");
    card.scrollIntoView({ block: "nearest" });
    card.querySelector("button")?.focus({ preventScroll: true });
    setTimeout(() => card.classList.remove("note-highlight"), 2500);
  });
}

function moveSearchSelection(delta) {
  if (!searchHits.length) return;
  const rows = $("search-results").children;
  rows[searchSelection]?.removeAttribute("aria-current");
  searchSelection = searchSelection < 0 && delta < 0
    ? rows.length - 1
    : (searchSelection + delta + rows.length) % rows.length;
  rows[searchSelection].setAttribute("aria-current", "true");
  rows[searchSelection].scrollIntoView({ block: "nearest" });
}

title.addEventListener("input", scheduleSave);
body.addEventListener("input", scheduleSave);
noteInput.value = readLocal(noteDraftKey) ?? "";
noteInput.addEventListener("input", () => {
  writeLocal(noteDraftKey, noteInput.value);
  updateControls();
});
$("save-diary").addEventListener("click", () => runAction(() => {}));
$("today").addEventListener("click", () => openDate(today()));
$("previous-day").addEventListener("click", () => openDate(offsetDate(activeDate, -1)));
$("next-day").addEventListener("click", () => openDate(offsetDate(activeDate, 1)));
$("quick-note").addEventListener("click", focusQuickNote);
$("toggle-notes").addEventListener("click", () => setNotesOpen($("notes-pane").hidden));
$("close-notes").addEventListener("click", () => {
  setNotesOpen(false);
  $("toggle-notes").focus();
});
$("open-search").addEventListener("click", openSearch);
$("close-search").addEventListener("click", () => searchDialog.close());
searchInput.addEventListener("input", renderSearch);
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
    openSearchResult(Math.max(0, searchSelection));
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
    turnMonth(delta > 0);
  });
}
for (const id of ["calendar-days", "recent-diaries", "note-list"]) {
  $(id).addEventListener("click", (event) => {
    const button = event.target.closest("button[data-date]");
    if (button) openDate(button.dataset.date, id === "calendar-days");
  });
}
for (const [view, id] of Object.entries(noteTabs)) {
  $(id).addEventListener("click", () => selectNoteTab(view));
}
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
  const id = button.closest("[data-note-id]").dataset.noteId;
  const action = button.dataset.noteAction;
  if (action === "attach") {
    attachNotes(activeDate, [id]);
    return;
  }
  if (action === "trash") {
    trashNote(id);
    return;
  }
  if (action === "restore") {
    restoreNote(id);
    return;
  }
  const note = book.notes.find((entry) => entry.id === id);
  if (!note) return;
  editingNote = note.id;
  $("edit-error").hidden = true;
  $("edit-text").value = note.text;
  editDialog.showModal();
  $("edit-text").focus();
});
$("note-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!noteInput.value.trim()) return;
  runAction(async () => {
    const before = await applyNoteChange("AddNote", noteInput.value);
    noteInput.value = "";
    writeLocal(noteDraftKey, "");
    selectNoteTab("pending");
    $("note-list").scrollTop = 0;
    animateNotes(before, { kind: "add", ids: [book.notes.at(-1).id] });
    noteInput.focus();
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
$("choose-merge-date").addEventListener("click", () => {
  $("merge-error").hidden = true;
  $("merge-description").textContent = selected.size + " 条随手记将按记录顺序追加到日记正文。";
  $("merge-date").value = activeDate;
  mergeDialog.showModal();
});
$("merge-today").addEventListener("click", () => { $("merge-date").value = today(); });
$("merge-yesterday").addEventListener("click", () => { $("merge-date").value = yesterday(); });
$("cancel-merge").addEventListener("click", () => mergeDialog.close());
$("merge-form").addEventListener("submit", (event) => {
  event.preventDefault();
  $("merge-error").hidden = true;
  attachNotes($("merge-date").value, [...selected]);
});
$("undo-merge").addEventListener("click", () => {
  const action = toastAction;
  if (action?.type !== "merge") return;
  runAction(async () => {
    const before = await applyNoteChange("UndoMerge");
    if (activeDate === action.date) renderDiary(activeDate);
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
  if (toastAction?.type === "trash") restoreNote(toastAction.id);
});
$("close-toast").addEventListener("click", hideToast);
document.addEventListener("keydown", (event) => {
  if (!event.ctrlKey || event.isComposing || mergeDialog.open || editDialog.open) return;
  const key = event.key.toLowerCase();
  if (key === "f") {
    event.preventDefault();
    pressButton($("open-search"));
    openSearch();
    return;
  }
  if (searchDialog.open) return;
  if (key === "n") {
    event.preventDefault();
    pressButton($("quick-note"));
    focusQuickNote();
  } else if (key === "s") {
    event.preventDefault();
    pressButton($("save-diary"));
    runAction(() => {});
  } else if (event.key === "Enter" && document.activeElement === noteInput) {
    event.preventDefault();
    pressButton($("save-note"));
    $("note-form").requestSubmit();
  }
});

Events.On("daybook:close", async () => {
  if (closing) return;
  closing = true;
  updateControls();
  try {
    await enqueue(flushDiary);
    await call("CloseWindow");
  } catch (error) {
    closing = false;
    updateControls();
    showError(error);
  }
});

setNotesOpen(readLocal(notesPreference) !== "closed");
renderDiary(activeDate);
try {
  updateBook(await call("Load"));
  loaded = true;
  title.disabled = body.disabled = noteInput.disabled = false;
  renderDiary(activeDate);
  await call("FrontendReady");
  document.querySelector(".shell").classList.add("motion-ready");
} catch (error) {
  $("save-state").textContent = "无法打开日记";
  showError(error);
}
