// permissions.html?perm=<p1,p2>&tool=<tool id>&tab=<tab id>
//
// Content scripts cannot request permissions, so a tool that needs one of the
// manifest's optional_permissions opens this page (through the background's
// "openPermissionPage" route). The page says which tool asked and why, and
// calls chrome.permissions.request only when the user clicks Allow. When the
// permission is granted it tells the original tab, which restarts the tool.
(() => {
  const Catalog = window.InspectrCatalog;
  const params = new URLSearchParams(location.search);
  const allowed = new Set(Catalog.OPTIONAL_PERMISSIONS);
  const perms = (params.get("perm") || "").split(",").map((p) => p.trim()).filter((p, i, a) => allowed.has(p) && a.indexOf(p) === i);
  const toolId = /^[a-z0-9-]{1,40}$/.test(params.get("tool") || "") ? params.get("tool") : "";
  const tool = toolId ? Catalog.getToolMeta(toolId) : null;
  const tabId = /^\d{1,10}$/.test(params.get("tab") || "") ? Number(params.get("tab")) : null;

  const $ = (id) => document.getElementById(id);
  const title = $("perm-title");
  const lead = $("perm-lead");
  const list = $("perm-list");
  const allow = $("perm-allow");
  const back = $("perm-back");
  const remove = $("perm-remove");
  const status = $("perm-status");

  function setStatus(text, kind = "") {
    status.textContent = text;
    status.className = `status ${kind}`;
  }

  if (!perms.length) {
    title.textContent = "Nothing to allow";
    lead.textContent = "This link does not name a permission Inspectr can ask for.";
    allow.hidden = true;
    return;
  }

  const toolName = tool ? tool.name : "An Inspectr tool";
  document.title = `${toolName}: allow access - Inspectr`;
  title.textContent = `${toolName} needs your OK`;
  lead.textContent = tool && tool.description ? tool.description : "This tool needs one more permission to work.";
  for (const p of perms) {
    const info = Catalog.PERMISSION_INFO[p] || { label: p, why: "" };
    const card = document.createElement("div");
    card.className = "card";
    const h = document.createElement("h2");
    h.textContent = info.label;
    const d = document.createElement("p");
    d.textContent = info.why;
    card.append(h, d);
    list.appendChild(card);
  }
  allow.textContent = perms.length > 1 ? "Allow these permissions" : `Allow ${Catalog.PERMISSION_INFO[perms[0]].label.toLowerCase()} access`;

  function returnToTab() {
    if (tabId === null) { window.close(); return; }
    chrome.tabs.update(tabId, { active: true }, () => {
      void chrome.runtime.lastError;
      window.close();
    });
  }

  function notifyTab() {
    if (tabId === null || !toolId) return;
    chrome.tabs.sendMessage(tabId, { action: "permission-granted", tool: toolId, permissions: perms }, () => void chrome.runtime.lastError);
  }

  function showGranted(already) {
    allow.hidden = true;
    remove.hidden = false;
    back.classList.add("primary");
    setStatus(already ? "Already allowed. You can go back to the page." : "Allowed. The tool is starting on your page.", "ok");
  }

  chrome.permissions.contains({ permissions: perms }, (has) => {
    if (has) showGranted(true);
  });

  allow.addEventListener("click", () => {
    // Must run straight from the click (user gesture).
    chrome.permissions.request({ permissions: perms }, (granted) => {
      if (chrome.runtime.lastError) {
        setStatus(`Chrome refused the request: ${chrome.runtime.lastError.message}`, "err");
        return;
      }
      if (!granted) {
        setStatus("Not allowed. The tool stays off; you can try again any time.", "err");
        return;
      }
      showGranted(false);
      notifyTab();
      setTimeout(returnToTab, 900);
    });
  });

  remove.addEventListener("click", () => {
    chrome.permissions.remove({ permissions: perms }, (removed) => {
      if (chrome.runtime.lastError || !removed) {
        setStatus("Couldn't remove the permission.", "err");
        return;
      }
      remove.hidden = true;
      allow.hidden = false;
      back.classList.remove("primary");
      setStatus("Access removed.", "ok");
    });
  });

  back.addEventListener("click", returnToTab);
})();
