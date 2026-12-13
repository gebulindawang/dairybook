(() => {
  const system = matchMedia("(prefers-color-scheme: dark)");
  const appearance = { name: "appearance", key: "daybook.appearance", values: ["system", "light", "dark"], apply: applyAppearance };
  const settings = [
    appearance,
    { name: "cover", key: "daybook.cover", values: ["forest", "lake"], apply(value) { document.documentElement.dataset.cover = value; } },
    { name: "paper", key: "daybook.paper", values: ["lined", "plain"], apply(value) { document.documentElement.dataset.paper = value; } },
    { name: "text-size", key: "daybook.text-size", values: ["standard", "small", "large"], apply: applyTextSize },
  ];

  function loadSetting(setting) {
    try {
      const stored = localStorage.getItem(setting.key);
      if (setting.values.includes(stored)) return stored;
    } catch {
      // Settings still work for the current session without storage.
    }
    return setting.values[0];
  }

  function applyAppearance(preference) {
    const dark = preference === "dark" || (preference === "system" && system.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }

  function applyTextSize(preference) {
    document.documentElement.dataset.textSize = preference;
  }

  for (const setting of settings) {
    setting.value = loadSetting(setting);
    setting.apply(setting.value);
    document.addEventListener("DOMContentLoaded", () => {
      for (const option of document.querySelectorAll('input[name="' + setting.name + '"]')) {
        option.checked = option.value === setting.value;
        option.addEventListener("change", () => {
          if (!option.checked) return;
          setting.value = option.value;
          setting.apply(setting.value);
          try {
            localStorage.setItem(setting.key, setting.value);
          } catch {
            // Keep the selected setting for this session.
          }
        });
      }
    });
  }
  system.addEventListener("change", () => applyAppearance(appearance.value));
})();
