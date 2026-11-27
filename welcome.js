// Show the user's real shortcuts (they may differ from the suggested ones if
// they clashed with another extension) and link to the shortcuts page.
chrome.commands.getAll((commands) => {
  const find = (name) => (commands || []).find((c) => c.name === name);
  const toggle = find("toggle-sidebar");
  const palette = find("open-command-palette");
  const kbd = document.getElementById("kbd-toggle");
  const paletteKbd = document.getElementById("kbd-palette");
  if (paletteKbd) {
    if (palette && palette.shortcut) paletteKbd.textContent = palette.shortcut;
    else paletteKbd.replaceWith("set a shortcut under Change keyboard shortcuts below");
  }
  if (!kbd) return;
  if (toggle && toggle.shortcut) {
    kbd.textContent = toggle.shortcut;
  } else {
    kbd.textContent = "your shortcut";
    const note = document.getElementById("shortcut-note");
    if (note) note.firstChild.textContent = "No shortcut is set yet. ";
  }
});

document.getElementById("open-shortcuts").addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});
