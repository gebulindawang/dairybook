const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const playing = new Map();
const easeOut = "cubic-bezier(.2,.72,.24,1)";

function motionEnabled() {
  return !reducedMotion.matches && !document.hidden && typeof Element.prototype.animate === "function";
}

function play(element, frames, duration) {
  if (!element || !motionEnabled()) return;
  playing.get(element)?.cancel();
  const animation = element.animate(frames, { duration, easing: easeOut });
  playing.set(element, animation);
  const release = () => {
    if (playing.get(element) === animation) playing.delete(element);
  };
  animation.finished.then(release, release);
  return animation;
}

function stopAnimations() {
  for (const animation of playing.values()) animation.cancel();
}

reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches) stopAnimations();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopAnimations();
});

export function turnDiary(forward) {
  if (!motionEnabled()) return;
  const sign = forward ? 1 : -1;
  const paper = document.querySelector(".paper");
  const fold = paper.querySelector(".page-fold");
  fold.classList.toggle("from-left", !forward);
  paper.style.transformOrigin = forward ? "left center" : "right center";
  play(paper, [
    { transform: "perspective(950px) translateX(" + sign * 9 + "px) rotateY(" + sign * 2.4 + "deg)" },
    { transform: "none" },
  ], 245);
  play(fold, [
    { opacity: 0, transform: "scale(.09)" },
    { opacity: .9, transform: "scale(1)", offset: .35 },
    { opacity: 0, transform: "scale(.02)" },
  ], 280);
  play(document.getElementById("banner-date"), [
    { opacity: .58, transform: "translateX(" + sign * 13 + "px)" },
    { opacity: 1, transform: "none" },
  ], 205);
  const day = document.querySelector('.day[aria-pressed="true"]');
  play(day, [{ scale: ".86" }, { scale: "1.045", offset: .7 }, { scale: "1" }], 200);
}

export function turnMonth(forward) {
  play(document.getElementById("calendar-days"), [
    { opacity: .55, transform: "translateX(" + (forward ? 10 : -10) + "px)" },
    { opacity: 1, transform: "none" },
  ], 175);
}

export function changeNoteTab(forward) {
  play(document.getElementById("note-list"), [
    { opacity: .65, transform: "translateX(" + (forward ? 9 : -9) + "px)" },
    { opacity: 1, transform: "none" },
  ], 165);
}

export function nodGoblin() {
  play(document.querySelector(".goblin"), [
    { transform: "none" },
    { transform: "translateY(2px) rotate(2.4deg)", offset: .35 },
    { transform: "translateY(-1px) rotate(-.7deg)", offset: .72 },
    { transform: "none" },
  ], 425);
}

export function pressButton(button) {
  if (!button || button.disabled) return;
  play(button, [{ scale: ".96" }, { scale: "1" }], 155);
}

// The ink stays inside the pressed control, even if a dialog or the pane moves.
let lastInk;
document.addEventListener("pointerdown", (event) => {
  if (!motionEnabled() || !event.isPrimary || event.button !== 0) return;
  const button = event.target.closest?.("button:enabled");
  if (!button) return;
  const rect = button.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  if (lastInk) playing.get(lastInk)?.cancel();
  const clip = document.createElement("span");
  const ink = document.createElement("span");
  clip.className = "press-ink-clip";
  clip.setAttribute("aria-hidden", "true");
  ink.className = "press-ink";
  const diameter = Math.min(150, Math.max(rect.width, rect.height) * 1.8);
  ink.style.width = diameter + "px";
  ink.style.height = diameter + "px";
  ink.style.left = (event.clientX - rect.left - diameter / 2) + "px";
  ink.style.top = (event.clientY - rect.top - diameter / 2) + "px";
  clip.append(ink);
  button.append(clip);
  lastInk = ink;
  const animation = play(ink, [
    { transform: "scale(.08)", opacity: .20 },
    { transform: "scale(.72)", opacity: .12, offset: .55 },
    { transform: "scale(1)", opacity: 0 },
  ], 285);
  const remove = () => {
    clip.remove();
    if (lastInk === ink) lastInk = null;
  };
  if (animation) animation.finished.then(remove, remove);
  else remove();
}, { capture: true, passive: true });

document.addEventListener("click", (event) => {
  if (event.detail === 0) pressButton(event.target.closest?.("button:enabled"));
}, true);
