export function createWritingTimer() {
  const dialog = document.getElementById("timer-dialog");
  const display = document.getElementById("timer-display");
  const progress = document.getElementById("timer-progress");
  const status = document.getElementById("timer-status");
  const badge = document.getElementById("timer-badge");
  const toggle = document.getElementById("toggle-timer");
  const reset = document.getElementById("reset-timer");
  const options = [...dialog.querySelectorAll("[data-timer-minutes]")];
  let duration = 15 * 60_000;
  let remaining = duration;
  let deadline = 0;
  let interval;
  let phase = "ready";
  const messages = {
    ready: "关闭计时面板后，剩余时间会继续显示在写作区底部。",
    running: "计时中",
    paused: "计时已暂停",
    complete: "写作计时已完成",
  };

  function render() {
    const seconds = Math.ceil(remaining / 1000);
    const time = String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
    display.value = time;
    progress.max = duration / 1000;
    progress.value = progress.max - seconds;
    badge.hidden = phase === "ready";
    badge.dataset.timer = phase;
    badge.textContent = phase === "complete" ? "计时完成" : time;
    badge.setAttribute("aria-label", messages[phase] + "，" + time + "，打开写作计时");
    toggle.textContent = phase === "running" ? "暂停" : phase === "paused" ? "继续" : "开始计时";
    reset.disabled = phase === "ready";
    if (status.textContent !== messages[phase]) status.textContent = messages[phase];
    for (const option of options) {
      option.disabled = phase === "running";
      option.setAttribute("aria-pressed", String(Number(option.dataset.timerMinutes) * 60_000 === duration));
    }
  }

  function stopClock() {
    clearInterval(interval);
    deadline = 0;
  }

  function tick() {
    if (!deadline) return;
    const previousSecond = Math.ceil(remaining / 1000);
    remaining = Math.max(0, deadline - Date.now());
    if (!remaining) {
      phase = "complete";
      stopClock();
    }
    if (previousSecond !== Math.ceil(remaining / 1000) || phase === "complete") render();
  }

  function setDuration(milliseconds) {
    stopClock();
    duration = milliseconds;
    remaining = duration;
    phase = "ready";
    render();
  }

  toggle.addEventListener("click", () => {
    const pauseRequested = phase === "running";
    tick();
    if (pauseRequested) {
      if (phase !== "running") return;
      stopClock();
      phase = "paused";
    } else {
      if (phase === "complete") remaining = duration;
      deadline = Date.now() + remaining;
      phase = "running";
      interval = setInterval(tick, 250);
    }
    render();
  });
  reset.addEventListener("click", () => setDuration(duration));
  for (const option of options) {
    option.addEventListener("click", () => setDuration(Number(option.dataset.timerMinutes) * 60_000));
  }
  document.getElementById("close-timer").addEventListener("click", () => dialog.close());
  document.addEventListener("visibilitychange", tick);

  function open() {
    tick();
    render();
    if (!dialog.open) dialog.showModal();
  }
  badge.addEventListener("click", open);
  return open;
}
