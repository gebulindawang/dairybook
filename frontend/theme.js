(() => {
  const key = "daybook.appearance";
  const system = matchMedia("(prefers-color-scheme: dark)");
  let preference = "system";
  try {
    const stored = localStorage.getItem(key);
    if (stored === "light" || stored === "dark") preference = stored;
  } catch {
    // The system appearance also works when storage is unavailable.
  }

  function applyAppearance() {
    const dark = preference === "dark" || (preference === "system" && system.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }

  applyAppearance();
  system.addEventListener("change", applyAppearance);
  document.addEventListener("DOMContentLoaded", () => {
    for (const option of document.querySelectorAll('input[name="appearance"]')) {
      option.checked = option.value === preference;
      option.addEventListener("change", () => {
        if (!option.checked) return;
        preference = option.value;
        applyAppearance();
        try {
          localStorage.setItem(key, preference);
        } catch {
          // Keep the selected appearance for this session.
        }
      });
    }
  });
})();
