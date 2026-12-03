const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const rowAnimations = new Set();
const exitAnimations = new Set();
const transferAnimations = new Set();
const maxRows = 16;
const maxSlips = 3;
let overlay;

function canAnimate() {
  return !reducedMotion.matches && !document.hidden && typeof Element.prototype.animate === "function";
}

function cancel(group) {
  for (const stop of group) stop();
}

export function cancelNoteMotion() {
  cancel(rowAnimations);
  cancel(exitAnimations);
  cancel(transferAnimations);
}

reducedMotion.addEventListener("change", (event) => {
  if (event.matches) cancelNoteMotion();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancelNoteMotion();
});
window.addEventListener("resize", cancelNoteMotion);

function viewport() {
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

function intersect(rect, bounds) {
  const top = Math.max(rect.top, bounds.top);
  const left = Math.max(rect.left, bounds.left);
  const right = Math.min(rect.right, bounds.right);
  const bottom = Math.min(rect.bottom, bounds.bottom);
  if (right <= left || bottom <= top) return null;
  return { top, left, right, bottom, width: right - left, height: bottom - top };
}

function pointIn(rect, x, y) {
  return { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
}

function firstVisibleRow(children, top) {
  let first = 0;
  let end = children.length;
  while (first < end) {
    const middle = Math.floor((first + end) / 2);
    if (children[middle].getBoundingClientRect().bottom <= top) first = middle + 1;
    else end = middle;
  }
  return first;
}

export function captureNotes() {
  if (!canAnimate()) return null;
  const list = document.getElementById("note-list");
  if (!list || list.closest("[hidden], [inert]")) return null;
  const listRect = list.getBoundingClientRect();
  const bounds = intersect(listRect, viewport());
  if (!bounds) return null;

  const cards = new Map();
  const first = firstVisibleRow(list.children, bounds.top);
  const end = Math.min(list.children.length, first + maxRows);
  for (let index = first; index < end; index++) {
    const element = list.children[index];
    const id = element.dataset.noteId;
    if (!id) continue;
    const rect = element.getBoundingClientRect();
    if (rect.top >= bounds.bottom) break;
    const visible = intersect(rect, bounds);
    if (!visible) continue;
    const text = element.querySelector(".note-content")?.firstChild?.nodeValue ?? "";
    cards.set(id, { element, rect, visible, text });
  }

  const mergeButton = document.getElementById("open-merge");
  const mergeRect = mergeButton && intersect(mergeButton.getBoundingClientRect(), viewport());
  return {
    cards, bounds, listTop: listRect.top, scroll: list.scrollTop, view: list.dataset.view,
    fallback: mergeRect ? pointIn(mergeRect, .52, .5) : pointIn(bounds, .55, .55),
  };
}

function play(element, frames, timing, group, remove = false) {
  const animation = element.animate(frames, timing);
  const clean = () => {
    group.delete(stop);
    if (!remove || !element.parentNode) return;
    element.remove();
    if (overlay?.childElementCount === 0) {
      overlay.remove();
      overlay = null;
    }
  };
  const stop = () => {
    animation.cancel();
    clean();
  };
  group.add(stop);
  animation.finished.then(clean, clean);
}

function makeOverlay(className) {
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "note-motion-layer";
    overlay.setAttribute("aria-hidden", "true");
    document.body.append(overlay);
  }
  const element = document.createElement("span");
  element.className = className;
  overlay.append(element);
  return element;
}

function makeSlip(kind) {
  const slip = makeOverlay("note-motion-slip");
  slip.dataset.kind = kind;
  const fold = document.createElement("span");
  fold.className = "note-motion-fold";
  slip.append(fold);
  return slip;
}

function transform(point, rotation, scale) {
  return "translate3d(" + point.x + "px," + point.y + "px,0) rotate(" + rotation + "deg) scale(" + scale + ")";
}

function moveOrEdit(current, previous, before, after, edited) {
  const oldRowTop = previous.rect.top - before.listTop + before.scroll;
  const newRowTop = current.rect.top - after.listTop + after.scroll;
  const dx = previous.rect.left - current.rect.left;
  const dy = previous.rect.top - current.rect.top;
  const moved = Math.abs(oldRowTop - newRowTop) > .75 && Math.abs(dy) > .75
    && Math.abs(dy) < after.bounds.height;
  if (moved) {
    play(current.element, [
      { transform: "translate3d(" + dx + "px," + dy + "px,0)" },
      { transform: "translate3d(0,0,0)" },
    ], { duration: 220, easing: "cubic-bezier(.22,.73,.28,1)" }, rowAnimations);
  } else if (edited && previous.text !== current.text) {
    play(current.element, [
      { opacity: .72, transform: "translateY(1px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: 200, easing: "ease-out" }, rowAnimations);
  }
}

function animateArrival(element) {
  play(element, [
    { opacity: .18, transform: "translate3d(0,9px,0) scale(.987)" },
    { opacity: 1, transform: "translate3d(0,-1px,0) scale(1)", offset: .78 },
    { opacity: 1, transform: "translate3d(0,0,0) scale(1)" },
  ], { duration: 245, easing: "cubic-bezier(.2,.65,.32,1)" }, rowAnimations);
}

function animateDeparture(card, kind) {
  const start = pointIn(card.visible, .52, .52);
  const direction = kind === "trash" ? 1 : -1;
  const end = { x: start.x + direction * 20, y: start.y - 19 };
  play(makeSlip(kind), [
    { transform: transform(start, -6 * direction, .45), opacity: 0 },
    { transform: transform(start, 5 * direction, .70), opacity: .9, offset: .32 },
    { transform: transform(end, 17 * direction, .27), opacity: 0 },
  ], { duration: 250, easing: "cubic-bezier(.18,.53,.50,1)", fill: "both" }, exitAnimations, true);
}

export function animateNotes(before, { kind, ids = [] } = {}) {
  cancel(rowAnimations);
  cancel(exitAnimations);
  if (kind !== "merge") cancel(transferAnimations);
  if (!before || !canAnimate()) return;
  const after = captureNotes();
  if (!after) return;
  const affected = new Set(ids);
  const sameView = before.view === after.view;
  const entering = kind === "add" || kind === "restore" || kind === "undo";
  for (const [id, card] of after.cards) {
    const previous = sameView && before.cards.get(id);
    if (previous) moveOrEdit(card, previous, before, after, kind === "edit" && affected.has(id));
    else if (entering && affected.has(id)) animateArrival(card.element);
  }
  if (sameView && (kind === "trash" || kind === "restore" || kind === "undo")) {
    let count = 0;
    for (const [id, card] of before.cards) {
      if (affected.has(id) && !after.cards.has(id)) {
        animateDeparture(card, kind);
        if (++count >= maxSlips) break;
      }
    }
  }
}

function transferFrames(start, end, index) {
  const lift = Math.min(92, Math.max(33, Math.abs(start.x - end.x) * .18));
  const guide = {
    x: start.x + (end.x - start.x) * .46,
    y: Math.max(30, Math.min(start.y, end.y) - lift - index * 8),
  };
  const path = [
    [0, -13, .54, .06],
    [.18, 9, .85, .97],
    [.40, 1, 1, 1],
    [.64, -15, .91, 1],
    [.82, -12, .72, .96],
    [.94, -3, .49, .66],
    [1, 0, .24, 0],
  ];
  return path.map(([offset, angle, scale, opacity]) => {
    const previous = 1 - offset;
    const point = {
      x: previous ** 2 * start.x + 2 * previous * offset * guide.x + offset ** 2 * end.x,
      y: previous ** 2 * start.y + 2 * previous * offset * guide.y + offset ** 2 * end.y,
    };
    return { offset, opacity, transform: transform(point, angle + index * 5, scale) };
  });
}

export function animateMerge(before, ids = []) {
  cancel(transferAnimations);
  if (!before || !ids.length || !canAnimate()) return;
  const editor = document.getElementById("diary-body");
  const scroll = editor?.closest(".diary-scroll");
  if (!scroll) return;
  const area = intersect(scroll.getBoundingClientRect(), viewport());
  const writing = area && intersect(editor.getBoundingClientRect(), area);
  if (!writing || writing.height < 22) return;

  const affected = new Set(ids);
  const sources = [];
  for (const [id, card] of before.cards) {
    if (affected.has(id)) sources.push(pointIn(card.visible, .36, .52));
    if (sources.length >= maxSlips) break;
  }
  if (!sources.length && before.fallback) sources.push(before.fallback);
  const landing = pointIn(writing, .63, .60);
  let lastArrival = 0;
  sources.forEach((start, index) => {
    const end = { x: landing.x + index * 7, y: landing.y + index * 4 };
    const distance = Math.hypot(start.x - end.x, start.y - end.y);
    const duration = Math.min(490, Math.max(345, distance * .31 + 300));
    const delay = index * 49;
    play(makeSlip("merge"), transferFrames(start, end, index), {
      duration, delay, easing: "cubic-bezier(.31,.07,.38,1)", fill: "both",
    }, transferAnimations, true);
    lastArrival = Math.max(lastArrival, delay + duration);
  });
  if (lastArrival) {
    play(makeOverlay("note-motion-landing"), [
      { opacity: 0, transform: transform(landing, -9, .40) },
      { opacity: .72, transform: transform(landing, -5, .93), offset: .22 },
      { opacity: 0, transform: transform(landing, 0, 1.65) },
    ], { duration: 225, delay: lastArrival - 68, easing: "ease-out", fill: "both" }, transferAnimations, true);
  }
}
