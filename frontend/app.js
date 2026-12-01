import { Call, Events } from "/wails/runtime.js";

const $ = (id) => document.getElementById(id);
// Wails reflects the package name of services in the executable as "main".
const call = (method, ...args) =>
  Call.ByName("main.DiaryService." + method, ...args);

const title = $("diary-title");
const body = $("diary-body");
const noteInput = $("note-text");
const mergeDialog = $("merge-dialog");
const editDialog = $("edit-dialog");
const dateFormatter = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const weekdayFormatter = new Intl.DateTimeFormat("zh-CN", { weekday: "long" });
const timeFormatter = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const calendarFormatter = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long" });

let book = { notes: [], diaries: [] };
let activeDate = dateKey(new Date());
let visibleMonth = fromKey(activeDate);
visibleMonth.setDate(1);
let savedDiary = { title: "", body: "" };
let selected = new Set();
let showingArchived = false;
let editingNote = "";
let undoDate = "";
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
  const date = new Date();
  date.setDate(date.getDate() - 1);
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

function renderNotes() {
  $("pending-count").textContent = book.notes.filter((note) => !note.diaryDate).length;
  $("pending-tab").setAttribute("aria-pressed", String(!showingArchived));
  $("archived-tab").setAttribute("aria-pressed", String(showingArchived));
  const notes = book.notes.filter((note) => Boolean(note.diaryDate) === showingArchived).reverse();
  const cards = notes.map((note) => {
    const card = el("article", "note-card");
    const header = el("div", "note-header");
    if (!showingArchived) {
      const checkbox = el("input", "note-checkbox");
      checkbox.type = "checkbox";
      checkbox.dataset.note = note.id;
      checkbox.checked = selected.has(note.id);
      checkbox.setAttribute("aria-label", "选择随手记 " + note.text.slice(0, 28));
      header.append(checkbox);
    }
    header.append(el("time", "note-time", noteTime(note.createdAt)));
    const edit = el("button", "note-edit", "编辑");
    edit.type = "button";
    edit.dataset.edit = note.id;
    header.append(edit);
    card.append(header, el("p", "note-content", note.text));
    if (note.diaryDate) {
      const link = el("button", "archive-link", "查看 " + dateFormatter.format(fromKey(note.diaryDate)) + " 日记 ↗");
      link.type = "button";
      link.dataset.date = note.diaryDate;
      card.append(link);
    }
    return card;
  });
  if (!cards.length) {
    const empty = el("div", "notes-empty");
    empty.append(
      el("span", "empty-icon"),
      el("strong", "", showingArchived ? "还没有已整理的随手记" : "还没有待整理的随手记"),
      el("p", "", showingArchived ? "加入日记的原记录会留在这里。" : "先记下一句话，之后再挑选要写进日记的片段。"),
    );
    cards.push(empty);
  }
  $("note-list").replaceChildren(...cards);
  updateControls();
}

function updateControls() {
  const unavailable = busy || closing || !loaded;
  title.readOnly = unavailable;
  body.readOnly = unavailable;
  noteInput.readOnly = unavailable;
  $("save-note").disabled = unavailable || !noteInput.value.trim();
  $("save-diary").disabled = unavailable;
  $("open-merge").disabled = unavailable || selected.size === 0 || showingArchived;
  $("selection-count").textContent = showingArchived
    ? "已整理的原记录"
    : selected.size ? "已选 " + selected.size + " 条" : "勾选要加入的随手记";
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

function showToast(message, undo = false) {
  clearTimeout(toastTimer);
  $("toast-message").textContent = message;
  $("toast").hidden = false;
  $("undo-merge").hidden = !undo;
  if (!undo) toastTimer = setTimeout(hideToast, 6500);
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
  $("toast").hidden = true;
}

function selectNoteTab(archived) {
  showingArchived = archived;
  selected.clear();
  renderNotes();
}

title.addEventListener("input", scheduleSave);
body.addEventListener("input", scheduleSave);
noteInput.addEventListener("input", updateControls);
$("save-diary").addEventListener("click", () => runAction(() => {}));
$("today").addEventListener("click", () => openDate(today()));
for (const [id, delta] of [["previous-month", -1], ["next-month", 1]]) {
  $(id).addEventListener("click", () => {
    visibleMonth.setMonth(visibleMonth.getMonth() + delta);
    renderCalendar();
  });
}
for (const id of ["calendar-days", "recent-diaries", "note-list"]) {
  $(id).addEventListener("click", (event) => {
    const button = event.target.closest("button[data-date]");
    if (button) openDate(button.dataset.date, id === "calendar-days");
  });
}
$("pending-tab").addEventListener("click", () => selectNoteTab(false));
$("archived-tab").addEventListener("click", () => selectNoteTab(true));
$("note-list").addEventListener("change", (event) => {
  const checkbox = event.target.closest("input[data-note]");
  if (!checkbox) return;
  if (checkbox.checked) selected.add(checkbox.dataset.note);
  else selected.delete(checkbox.dataset.note);
  updateControls();
});
$("note-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-edit]");
  if (!button || busy || closing || !loaded) return;
  const note = book.notes.find(({ id }) => id === button.dataset.edit);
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
    updateBook(await call("AddNote", noteInput.value));
    noteInput.value = "";
    showingArchived = false;
    renderNotes();
    noteInput.focus();
  });
});
$("edit-form").addEventListener("submit", (event) => {
  event.preventDefault();
  $("edit-error").hidden = true;
  runAction(async () => {
    updateBook(await call("EditNote", editingNote, $("edit-text").value));
    editDialog.close();
    renderNotes();
    showToast("已更新随手记");
  });
});
$("cancel-edit").addEventListener("click", () => editDialog.close());

$("open-merge").addEventListener("click", () => {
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
  const date = $("merge-date").value;
  const ids = [...selected];
  runAction(async () => {
    updateBook(await call("MergeNotes", date, ids));
    mergeDialog.close();
    selected.clear();
    undoDate = date;
    renderDiary(date);
    renderNotes();
    body.scrollTop = body.scrollHeight;
    showToast("已加入 " + dateFormatter.format(fromKey(date)) + " 的日记", true);
  });
});
$("undo-merge").addEventListener("click", () => runAction(async () => {
  updateBook(await call("UndoMerge"));
  if (activeDate === undoDate) renderDiary(activeDate);
  else {
    renderCalendar();
    renderRecent();
  }
  undoDate = "";
  renderNotes();
  showToast("已撤销，原随手记已恢复到待整理");
}));
$("close-toast").addEventListener("click", hideToast);
document.addEventListener("keydown", (event) => {
  if (!event.ctrlKey || event.isComposing || mergeDialog.open || editDialog.open) return;
  if (event.key.toLowerCase() === "s") {
    event.preventDefault();
    runAction(() => {});
  } else if (event.key === "Enter" && document.activeElement === noteInput) {
    event.preventDefault();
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

renderDiary(activeDate);
renderNotes();
try {
  updateBook(await call("Load"));
  loaded = true;
  title.disabled = body.disabled = noteInput.disabled = false;
  renderDiary(activeDate);
  renderNotes();
  await call("FrontendReady");
} catch (error) {
  $("save-state").textContent = "无法打开日记";
  showError(error);
}
