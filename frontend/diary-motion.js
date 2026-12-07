const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
const playing = new Map();
const easeOut = "cubic-bezier(.22,.75,.22,1)";

function motionEnabled() {
  return !reducedMotion.matches && !document.hidden && typeof Element.prototype.animate === "function";
}

function play(element, frames, duration, delay = 0) {
  if (!element || !motionEnabled()) return;
  playing.get(element)?.cancel();
  const animation = element.animate(frames, { duration, delay, easing: easeOut, fill: "backwards" });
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
  const sign = forward ? 1 : -1;
  play(document.querySelector(".paper"), [
    { opacity: .56, transform: "translate(" + sign * 9 + "px, 5px)" },
    { opacity: 1, transform: "none" },
  ], 265);
  play(document.querySelector(".date-copy"), [
    { opacity: .52, transform: "translateX(" + sign * 12 + "px)" },
    { opacity: 1, transform: "none" },
  ], 255);
  markCalendarDay(document.querySelector('#calendar-days .day[aria-pressed="true"]'));
}

export function markCalendarDay(day) {
  play(day, [{ scale: ".89" }, { scale: "1.06", offset: .68 }, { scale: "1" }], 230);
}

export function turnMonth(grid, forward) {
  play(grid, [
    { opacity: .46, transform: "translateX(" + (forward ? 12 : -12) + "px)" },
    { opacity: 1, transform: "none" },
  ], 220);
}

export function changeNoteTab(forward) {
  play(document.getElementById("note-list"), [
    { opacity: .65, transform: "translateX(" + (forward ? 9 : -9) + "px)" },
    { opacity: 1, transform: "none" },
  ], 165);
}

export function pressButton(button) {
  if (!button || button.disabled) return;
  play(button, [{ scale: ".94" }, { scale: "1" }], 180);
}

export function openWorkspace() {
  play(document.querySelector(".date-copy"), [
    { opacity: 0, transform: "translateY(8px)" },
    { opacity: 1, transform: "none" },
  ], 420);
  play(document.querySelector(".paper"), [
    { opacity: .4, transform: "translateY(8px)" },
    { opacity: 1, transform: "none" },
  ], 350, 45);
}

export function revealPane(pane, sheet = false) {
  play(pane, [
    { opacity: .35, transform: sheet ? "translateY(18px)" : "translateX(5px)" },
    { opacity: 1, transform: "none" },
  ], sheet ? 280 : 260, sheet ? 0 : 35);
}

export function confirmSave() {
  play(document.querySelector(".save-indicator"), [
    { scale: ".75", boxShadow: "0 0 0 0 #28816a55" },
    { scale: "1.08", boxShadow: "0 0 0 5px #28816a30", offset: .38 },
    { scale: "1", boxShadow: "0 0 0 8px #28816a00" },
  ], 510);
}

export function revealToast(toast) {
  play(toast, [
    { opacity: 0, transform: "translateY(7px) scale(.98)" },
    { opacity: 1, transform: "none" },
  ], 210);
}

export function setUpCover() {
  const cover = document.querySelector(".date-banner");
  let themeTimer;
  function updateCover() {
    const hour = new Date().getHours();
    const light = hour < 6 || hour >= 20 ? "night" : hour < 16 ? "dawn" : "blue";
    if (cover.dataset.light !== light) cover.dataset.light = light;
    clearTimeout(themeTimer);
    themeTimer = setTimeout(updateCover, 60_000);
  }
  updateCover();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) updateCover();
  });

  let frame;
  let pointer;
  function clearLight() {
    cancelAnimationFrame(frame);
    frame = undefined;
    cover.removeAttribute("data-pointer-light");
  }
  cover.addEventListener("pointermove", (event) => {
    if (!finePointer.matches || reducedMotion.matches || event.pointerType !== "mouse") return;
    pointer = event;
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      const rect = cover.getBoundingClientRect();
      cover.style.setProperty("--light-x", (pointer.clientX - rect.left) / rect.width * 100 + "%");
      cover.style.setProperty("--light-y", (pointer.clientY - rect.top) / rect.height * 100 + "%");
      cover.setAttribute("data-pointer-light", "");
    });
  }, { passive: true });
  cover.addEventListener("pointerleave", clearLight);
  reducedMotion.addEventListener("change", clearLight);
  finePointer.addEventListener("change", clearLight);
}

document.addEventListener("click", (event) => {
  if (event.detail === 0) pressButton(event.target.closest?.("button:enabled"));
}, true);
