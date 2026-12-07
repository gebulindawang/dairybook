export function findEditorMatch(field, pattern) {
  if (!pattern) return false;
  pattern.lastIndex = 0;
  const match = pattern.exec(field.value);
  if (!match) return false;

  const start = match.index;
  const end = start + match[0].length;
  field.focus({ preventScroll: true });
  field.setSelectionRange(start, end);
  if (field.tagName === "TEXTAREA") revealLine(field, start, end);
  return true;
}

function revealLine(field, start, end) {
  const style = getComputedStyle(field);
  const mirror = document.createElement("div");
  mirror.style.cssText = "position:fixed;visibility:hidden;inset:0 auto auto -100vw;white-space:pre-wrap;overflow-wrap:break-word;box-sizing:border-box;";
  mirror.style.width = field.clientWidth + "px";
  for (const property of ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "tabSize", "padding"]) {
    mirror.style[property] = style[property];
  }
  mirror.setAttribute("aria-hidden", "true");
  const target = document.createElement("span");
  target.textContent = field.value.slice(start, end);
  mirror.append(field.value.slice(0, start), target, field.value.slice(end));
  document.body.append(mirror);
  const offset = target.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
  mirror.remove();

  if (field.scrollHeight > field.clientHeight + 1) {
    field.scrollTop = offset - field.clientHeight * .34;
    return;
  }
  const scroll = field.closest(".diary-scroll");
  if (!scroll) return;
  const line = field.getBoundingClientRect().top + offset;
  const viewport = scroll.getBoundingClientRect();
  if (line < viewport.top || line > viewport.bottom - parseFloat(style.lineHeight)) {
    scroll.scrollTop += line - viewport.top - scroll.clientHeight * .34;
  }
}
