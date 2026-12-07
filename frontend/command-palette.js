export function createCommandPalette(commands) {
  const dialog = document.getElementById("commands-dialog");
  const input = document.getElementById("command-input");
  const list = document.getElementById("command-list");
  const summary = document.getElementById("command-summary");
  let matches = [];
  let focused = -1;

  function select(index) {
    list.children[focused]?.setAttribute("aria-selected", "false");
    focused = index;
    const row = list.children[focused];
    if (!row) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    row.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  }

  function run(index) {
    const command = matches[index];
    if (!command || (command.available && !command.available())) return;
    dialog.close();
    command.run();
  }

  function render() {
    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    matches = commands.filter((command) => {
      const text = [command.name, command.shortcut, command.keywords].filter(Boolean).join(" ").toLowerCase();
      return (!command.available || command.available()) && terms.every((term) => text.includes(term));
    });
    list.replaceChildren(...matches.map((command, index) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "search-result";
      row.id = "command-option-" + index;
      row.tabIndex = -1;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      const label = document.createElement("span");
      label.className = "search-result-title";
      label.textContent = command.name;
      row.append(label);
      if (command.shortcut) {
        const key = document.createElement("kbd");
        key.className = "command-shortcut";
        key.textContent = command.shortcut;
        row.append(key);
      }
      row.addEventListener("click", () => run(index));
      return row;
    }));
    focused = -1;
    select(matches.length ? 0 : -1);
    summary.textContent = matches.length ? matches.length + " 项操作" : "没有匹配的操作";
  }

  document.getElementById("close-commands").addEventListener("click", () => dialog.close());
  input.addEventListener("input", render);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing || !matches.length) return;
    if (event.key === "Enter") {
      event.preventDefault();
      run(focused);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      select((focused + step + matches.length) % matches.length);
    }
  });

  return () => {
    input.value = "";
    dialog.showModal();
    render();
    input.focus();
  };
}
