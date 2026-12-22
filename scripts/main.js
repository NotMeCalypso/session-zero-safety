/* Session Zero Safety Tools — Foundry VTT v14 */

const ID = "session-zero-safety";
const CH = `module.${ID}`;
const { ApplicationV2, DialogV2 } = foundry.applications.api;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ESC[c]);
const nl2br = s => esc(s).replace(/\n/g, "<br>");
const rid = () => foundry.utils.randomID(8);
const clone = o => structuredClone(o);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const cap = (x, n) => String(x ?? "").trim().slice(0, n);
const uName = id => game.users.get(id)?.name ?? "";
const uColor = id => String(game.users.get(id)?.color ?? "#888888");

const TYPE_LABEL = { text: "Text", list: "List", matrix: "Matrix" };

const matrixDefaults = () => ({
  xName: "Comfort", xLeft: "Uncomfortable", xRight: "Comfortable",
  yName: "Interest", yTop: "Interested", yBottom: "Not interested",
  tl: "Curious but wary", tr: "Yes, please", bl: "Hard no", br: "Fine, not needed",
  fontSize: 14, wrap: true
});

function newTool(type, name) {
  const t = { id: rid(), type, name: name || `New ${TYPE_LABEL[type].toLowerCase()} tool`, content: "", inPlan: true, enabled: true, items: [] };
  if (type === "matrix") t.matrix = matrixDefaults();
  return t;
}

function defaultLibrary() {
  return [
    { id: "x-card", type: "text", name: "X-Card", inPlan: true, enabled: true, items: [],
      content: "If anything in the game makes you uncomfortable, tap the X-Card, say \"X\", or type X in chat. You do not need to explain. We will skip, rewind or change the scene, and play on." },
    { id: "lines", type: "list", name: "Lines", inPlan: true, enabled: true, items: [],
      content: "Lines are things that will not appear in our game at all. Add anything that should stay off the table." },
    { id: "veils", type: "list", name: "Veils", inPlan: true, enabled: true, items: [],
      content: "Veils are things that can exist in the story but will happen off-screen or be handled briefly, without detail. Add anything that should stay behind a veil." },
    { id: "script-change", type: "text", name: "Script Change", inPlan: true, enabled: true, items: [],
      content: "Anyone can use these at any time, no explanation needed:\n\nPause: stop for a moment.\nRewind: go back and replay the last moment differently.\nFast forward: skip past the current moment." },
    { id: "open-door", type: "text", name: "Open Door", inPlan: true, enabled: true, items: [],
      content: "You can step away from the table at any time, for any reason, and come back whenever you are ready. You never need to explain. You can also message the GM privately at any time." },
    { id: "comfort-matrix", type: "matrix", name: "Comfort Matrix", inPlan: true, enabled: true, items: [], matrix: matrixDefaults(),
      content: "Add topics and place them on the matrix. Anyone can add an item and drag any item to where it belongs." }
  ];
}

const Lib = {
  get() { return clone(game.settings.get(ID, "library")?.tools ?? defaultLibrary()); },
  set(tools) { return game.settings.set(ID, "library", { tools }); }
};

/* Apply an editor patch to a tool (shared by setup and live session) */
function applyToolPatch(t, p, { items = false } = {}) {
  if (p.name !== undefined) t.name = cap(p.name, 80) || t.name;
  if (p.content !== undefined) t.content = String(p.content).slice(0, 6000);
  if (items && t.type === "list" && p.itemsText !== undefined) {
    t.items = String(p.itemsText).split("\n").map(l => cap(l, 200)).filter(Boolean).map(text => ({ id: rid(), text, by: null }));
  }
  if (t.type === "matrix" && p.matrix) {
    t.matrix ??= matrixDefaults();
    for (const k of ["xName", "xLeft", "xRight", "yName", "yTop", "yBottom", "tl", "tr", "bl", "br"]) {
      if (p.matrix[k] !== undefined) t.matrix[k] = cap(p.matrix[k], 60);
    }
    if (p.matrix.fontSize !== undefined) t.matrix.fontSize = clamp(Number(p.matrix.fontSize) || 14, 8, 48);
    if (p.matrix.wrap !== undefined) t.matrix.wrap = !!p.matrix.wrap;
  }
}

function editorHTML(t, { showItems = false } = {}) {
  let h = `<div class="szs-editor">
    <label>Name<input type="text" data-f="name" value="${esc(t.name)}"></label>
    <label>Content shown to everyone<textarea rows="6" data-f="content">${esc(t.content)}</textarea></label>`;
  if (t.type === "list" && showItems) {
    h += `<label>Starting items (one per line)<textarea rows="4" data-f="itemsText">${esc((t.items || []).map(i => i.text).join("\n"))}</textarea></label>`;
  }
  if (t.type === "matrix") {
    const m = t.matrix ?? matrixDefaults();
    const f = (k, label) => `<label>${label}<input type="text" data-f="matrix.${k}" value="${esc(m[k])}"></label>`;
    h += `<fieldset><legend>Horizontal axis</legend>${f("xName", "Axis name")}${f("xLeft", "Left end")}${f("xRight", "Right end")}</fieldset>
      <fieldset><legend>Vertical axis</legend>${f("yName", "Axis name")}${f("yTop", "Top end")}${f("yBottom", "Bottom end")}</fieldset>
      <fieldset><legend>Corners</legend>${f("tl", "Top left")}${f("tr", "Top right")}${f("bl", "Bottom left")}${f("br", "Bottom right")}</fieldset>
      <fieldset><legend>Text</legend>
        <label>Font size (px)<input type="number" min="8" max="48" data-f="matrix.fontSize" value="${esc(m.fontSize)}"></label>
        <label class="szs-check"><input type="checkbox" data-f="matrix.wrap" ${m.wrap ? "checked" : ""}> Wrap item text</label>
      </fieldset>`;
  }
  return h + "</div>";
}

function collectEditor(root) {
  const patch = {};
  root.querySelectorAll("[data-f]").forEach(el => {
    const v = el.type === "checkbox" ? el.checked : el.value;
    foundry.utils.setProperty(patch, el.dataset.f, v);
  });
  return patch;
}

/* Re-render helper that keeps typed text, focus and scroll */
function swapHTML(content, html) {
  const keep = {};
  content.querySelectorAll("[data-keep]").forEach(e => { keep[e.dataset.keep] = e.value; });
  const act = document.activeElement;
  const fKey = content.contains(act) ? act?.dataset?.keep : null;
  const sel = fKey && act.selectionStart != null ? [act.selectionStart, act.selectionEnd] : null;
  const scrolls = [...content.querySelectorAll("[data-scroll]")].map(e => e.scrollTop);
  content.innerHTML = html;
  content.querySelectorAll("[data-keep]").forEach(e => {
    const k = e.dataset.keep;
    if (k in keep && (k !== "message" || k === fKey)) e.value = keep[k];
    if (k === fKey) { e.focus(); if (sel) { try { e.setSelectionRange(...sel); } catch { /* ignore */ } } }
  });
  content.querySelectorAll("[data-scroll]").forEach((e, i) => { if (scrolls[i] != null) e.scrollTop = scrolls[i]; });
}

/* ------------------------------------------------------------------ */
/* Session controller (GM is authoritative)                            */
/* ------------------------------------------------------------------ */
const Session = {
  state: null,
  win: null,

  isActiveGM() { return game.users.activeGM?.id === game.user.id; },
  nav(s) { return [...s.order.filter(id => s.tools[id]?.enabled), "final"]; },
  roster(s) {
    return game.users.filter(u => !u.isGM && (u.active || Object.values(s.confirms).some(c => c[u.id])));
  },

  init() {
    game.socket.on(CH, d => this.onSocket(d));
    if (game.user.isGM) {
      const saved = game.settings.get(ID, "session");
      if (saved?.state?.active) {
        this.state = saved.state;
        this.state.finishing = false;
        this.broadcast();
      }
    } else {
      game.socket.emit(CH, { type: "request", userId: game.user.id });
    }
  },

  onSocket(d) {
    if (d.type === "state") {
      if (d.to && d.to !== game.user.id) return;
      this.receive(d.state);
    } else if (d.type === "action") {
      if (this.isActiveGM()) this.apply(d.action, d.data ?? {}, d.userId);
    } else if (d.type === "request") {
      if (this.isActiveGM() && this.state?.active) this.broadcast(d.userId);
    }
  },

  receive(state) {
    const prev = this.state;
    if (state?.active) {
      this.state = state;
      if (!prev?.active || prev.launchId !== state.launchId) this.openWindow();
      else this.win?.refresh();
    } else {
      this.state = null;
      if (prev?.active) {
        this.win?.close();
        ui.notifications.info("Session zero safety tools have finished.");
      }
    }
  },

  broadcast(toId) {
    if (!game.user.isGM) return;
    const s = this.state;
    const targets = toId ? [game.users.get(toId)] : game.users.filter(u => u.active && u.id !== game.user.id);
    for (const u of targets) {
      if (!u) continue;
      const payload = s?.active
        ? { ...s, pending: u.isGM ? s.pending : s.pending.filter(p => p.userId === u.id) }
        : { active: false };
      game.socket.emit(CH, { type: "state", to: u.id, state: payload }, { recipients: [u.id] });
    }
  },

  save() {
    if (!game.user.isGM) return;
    game.settings.set(ID, "session", this.state?.active ? { state: this.state } : {});
  },

  openWindow() {
    this.win ??= new SessionWindow();
    this.win.render({ force: true });
  },

  open() {
    if (game.user.isGM) {
      if (this.state?.active) this.openWindow();
      else new SetupWindow().render({ force: true });
    } else if (this.state?.active) this.openWindow();
    else ui.notifications.info("No session zero safety session is running right now.");
  },

  async launch() {
    if (!game.user.isGM) return false;
    const lib = Lib.get().filter(t => t.inPlan);
    if (!lib.length) { ui.notifications.warn("Select at least one safety tool first."); return false; }
    if (this.state?.active) {
      const ok = await DialogV2.confirm({ window: { title: "Replace running session?" }, content: "<p>A session is already running. Launching again discards it.</p>" });
      if (!ok) return false;
    }
    const tools = {};
    for (const t of lib) tools[t.id] = { ...clone(t), enabled: true };
    this.state = {
      active: true, launchId: rid(), order: lib.map(t => t.id), tools, current: lib[0].id,
      confirms: {}, ready: {}, pending: [], message: "", saveBack: true
    };
    this.save();
    this.broadcast();
    this.openWindow();
    return true;
  },

  dispatch(action, data = {}) {
    if (this.isActiveGM()) this.apply(action, data, game.user.id);
    else if (game.users.activeGM) game.socket.emit(CH, { type: "action", action, data, userId: game.user.id });
    else ui.notifications.warn("A GM must be online for this to work.");
  },

  addItem(t, text, by) {
    if (t.type === "list") t.items.push({ id: rid(), text, by });
    else if (t.type === "matrix") {
      t.items.push({ id: rid(), text, by, x: clamp(0.5 + (Math.random() - 0.5) * 0.25, 0.1, 0.9), y: clamp(0.5 + (Math.random() - 0.5) * 0.25, 0.1, 0.9), scale: 1 });
    }
  },

  allReady(s) {
    if (s.pending.length) return false;
    const users = game.users.filter(u => u.active);
    return users.length > 0 && users.every(u => s.ready[u.id]);
  },

  apply(action, d, userId) {
    const s = this.state;
    const user = game.users.get(userId);
    if (!s?.active || !user) return;
    const gm = user.isGM;
    const t = d.toolId ? s.tools[d.toolId] : null;

    switch (action) {
      case "goto":
        if (!gm) return;
        if (d.to === "final" || s.tools[d.to]?.enabled) { s.current = d.to; s.ready = {}; }
        break;
      case "next":
      case "prev": {
        if (!gm) return;
        const nav = this.nav(s);
        const n = nav[nav.indexOf(s.current) + (action === "next" ? 1 : -1)];
        if (n) { s.current = n; s.ready = {}; }
        break;
      }
      case "confirm": {
        if (gm || !t) return;
        const c = (s.confirms[t.id] ??= {});
        if (c[userId]) delete c[userId]; else c[userId] = true;
        break;
      }
      case "ready":
        if (s.ready[userId]) delete s.ready[userId]; else s.ready[userId] = true;
        break;
      case "itemAdd": {
        const text = cap(d.text, 200);
        if (!t || !text) return;
        this.addItem(t, text, userId);
        break;
      }
      case "review": {
        const text = cap(d.text, 200);
        if (!t || !text) return;
        s.pending.push({ id: rid(), toolId: t.id, text, userId });
        s.ready = {};
        break;
      }
      case "approve": {
        if (!gm) return;
        const i = s.pending.findIndex(p => p.id === d.id);
        if (i < 0) return;
        const p = s.pending[i];
        s.pending.splice(i, 1);
        const text = cap(d.text ?? p.text, 200);
        if (s.tools[p.toolId] && text) this.addItem(s.tools[p.toolId], text, p.userId);
        break;
      }
      case "reject": {
        if (!gm) return;
        s.pending = s.pending.filter(p => p.id !== d.id);
        break;
      }
      case "itemRemove": {
        if (!t) return;
        const i = t.items.findIndex(x => x.id === d.itemId);
        if (i < 0 || (!gm && t.items[i].by !== userId)) return;
        t.items.splice(i, 1);
        break;
      }
      case "itemEdit": {
        const it = t?.items.find(x => x.id === d.itemId);
        const text = cap(d.text, 200);
        if (!gm || !it || !text) return;
        it.text = text;
        break;
      }
      case "listMove": {
        if (!gm || !t) return;
        const i = t.items.findIndex(x => x.id === d.itemId);
        const j = i + (d.dir < 0 ? -1 : 1);
        if (i < 0 || j < 0 || j >= t.items.length) return;
        [t.items[i], t.items[j]] = [t.items[j], t.items[i]];
        break;
      }
      case "listReorder": {
        if (!gm || !t) return;
        const i = t.items.findIndex(x => x.id === d.itemId);
        if (i < 0) return;
        const [it] = t.items.splice(i, 1);
        const b = d.beforeId ? t.items.findIndex(x => x.id === d.beforeId) : -1;
        if (b < 0) t.items.push(it); else t.items.splice(b, 0, it);
        break;
      }
      case "itemMove": {
        const it = t?.items.find(x => x.id === d.itemId);
        if (!it || t.type !== "matrix") return;
        it.x = clamp(Number(d.x) || 0, 0.02, 0.98);
        it.y = clamp(Number(d.y) || 0, 0.02, 0.98);
        break;
      }
      case "itemScale": {
        const it = t?.items.find(x => x.id === d.itemId);
        if (!it) return;
        it.scale = clamp(Math.round(((it.scale ?? 1) + Number(d.delta || 0)) * 100) / 100, 0.5, 3);
        break;
      }
      case "matrixSettings": {
        if (!gm || t?.type !== "matrix") return;
        t.matrix ??= matrixDefaults();
        if (d.fontDelta) t.matrix.fontSize = clamp(t.matrix.fontSize + d.fontDelta, 8, 48);
        if (d.wrap !== undefined) t.matrix.wrap = !!d.wrap;
        break;
      }
      case "toolUpdate":
        if (!gm || !t) return;
        applyToolPatch(t, d.patch ?? {});
        break;
      case "toolAdd": {
        if (!gm) return;
        const nt = newTool(["text", "list", "matrix"].includes(d.type) ? d.type : "text", cap(d.name, 80));
        s.tools[nt.id] = nt;
        const at = s.order.indexOf(s.current);
        if (at < 0) s.order.push(nt.id); else s.order.splice(at + 1, 0, nt.id);
        s.current = nt.id;
        s.ready = {};
        break;
      }
      case "toolToggle": {
        if (!gm || !t) return;
        const old = this.nav(s);
        t.enabled = !t.enabled;
        const now = this.nav(s);
        if (!now.includes(s.current)) {
          s.current = old.slice(old.indexOf(s.current) + 1).find(x => now.includes(x)) ?? "final";
        }
        break;
      }
      case "message":
        if (!gm) return;
        s.message = String(d.text ?? "").slice(0, 4000);
        break;
      case "saveBack":
        if (!gm) return;
        s.saveBack = !!d.value;
        break;
      case "end":
        if (!gm || s.pending.length) return;
        this.finish();
        return;
      case "abort":
        if (!gm) return;
        this.abort();
        return;
      default:
        return;
    }
    this.afterChange(action);
  },

  afterChange(action) {
    this.save();
    this.broadcast();
    if (action !== "message") this.win?.refresh();
    const s = this.state;
    if (s?.active && s.current === "final" && ["ready", "approve", "reject"].includes(action) && this.allReady(s)) this.finish();
  },

  async abort() {
    this.state = null;
    this.save();
    this.broadcast();
    this.win?.close();
  },

  async finish() {
    const s = this.state;
    if (!s || s.finishing) return;
    s.finishing = true;
    let journal = null;
    try { journal = await createJournal(s); } catch (e) { console.error(`${ID} | journal failed`, e); ui.notifications.error("Could not create the journal."); s.finishing = false; return; }
    if (s.saveBack) { try { await saveBackToLibrary(s); } catch (e) { console.error(e); } }
    this.state = null;
    this.save();
    this.broadcast();
    this.win?.close();
    ui.notifications.info("Session zero safety tools finished. Journal created.");
    journal?.sheet?.render(true);
  }
};

/* ------------------------------------------------------------------ */
/* Save-back and journal                                               */
/* ------------------------------------------------------------------ */
async function saveBackToLibrary(s) {
  const lib = Lib.get();
  for (const id of s.order) {
    const t = s.tools[id];
    const patch = { name: t.name, content: t.content, matrix: t.matrix };
    let tgt = lib.find(x => x.id === id);
    if (!tgt) { tgt = { id, type: t.type, name: t.name, content: t.content, items: [], inPlan: true, enabled: true }; if (t.type === "matrix") tgt.matrix = matrixDefaults(); lib.push(tgt); }
    applyToolPatch(tgt, patch);
    tgt.inPlan = !!t.enabled;
  }
  await Lib.set(lib);
}

function confirmedLine(s, t) {
  const names = Object.keys(s.confirms[t.id] ?? {}).map(uName).filter(Boolean);
  return `<p><em>Confirmed by: ${names.length ? esc(names.join(", ")) : "no one"}</em></p>`;
}

function matrixJournalHTML(t) {
  const m = t.matrix ?? matrixDefaults();
  const items = t.items.map(i => `<div style="position:absolute;left:${(i.x * 100).toFixed(1)}%;top:${(i.y * 100).toFixed(1)}%;transform:translate(-50%,-50%);font-size:${(m.fontSize * (i.scale ?? 1)).toFixed(0)}px;border:1px solid #888;border-radius:4px;padding:2px 6px;background:rgba(128,128,128,0.25);${m.wrap ? "max-width:30%;" : "white-space:nowrap;"}">${esc(i.text)}</div>`).join("");
  const corner = (txt, pos) => `<div style="position:absolute;${pos}font-size:12px;opacity:0.6;padding:4px;">${esc(txt)}</div>`;
  return `<p><strong>Horizontal:</strong> ${esc(m.xName)} (${esc(m.xLeft)} to ${esc(m.xRight)})<br><strong>Vertical:</strong> ${esc(m.yName)} (${esc(m.yBottom)} to ${esc(m.yTop)})</p>
  <div style="position:relative;height:440px;border:2px solid #888;margin:8px 0;">
    <div style="position:absolute;left:50%;top:0;bottom:0;border-left:1px dashed #888;"></div>
    <div style="position:absolute;top:50%;left:0;right:0;border-top:1px dashed #888;"></div>
    ${corner(m.tl, "left:0;top:0;")}${corner(m.tr, "right:0;top:0;text-align:right;")}${corner(m.bl, "left:0;bottom:0;")}${corner(m.br, "right:0;bottom:0;text-align:right;")}
    ${items}
  </div>`;
}

async function createJournal(s) {
  const date = new Date().toISOString().slice(0, 10);
  const roster = Session.roster(s).map(u => u.name);
  const tools = s.order.map(id => s.tools[id]).filter(t => t?.enabled);
  const page = (name, content) => ({ name, type: "text", text: { format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML, content } });
  const pages = [];
  pages.push(page("Summary", `<h1>Session Zero Safety Tools</h1><p>${esc(date)}</p>
    <p><strong>Players:</strong> ${roster.length ? esc(roster.join(", ")) : "none"}</p>
    <h2>Message from the GM</h2><p>${s.message ? nl2br(s.message) : "<em>No message.</em>"}</p>
    <h2>Tools covered</h2><ul>${tools.map(t => `<li>${esc(t.name)}</li>`).join("")}</ul>`));
  for (const t of tools) {
    let body = t.content ? `<p>${nl2br(t.content)}</p>` : "";
    if (t.type === "list") body += t.items.length ? `<ul>${t.items.map(i => `<li>${esc(i.text)}</li>`).join("")}</ul>` : "<p><em>No items.</em></p>";
    if (t.type === "matrix") body += matrixJournalHTML(t) + (t.items.length ? `<ul>${t.items.map(i => `<li>${esc(i.text)}</li>`).join("")}</ul>` : "<p><em>No items.</em></p>");
    pages.push(page(t.name, `<h2>${esc(t.name)}</h2>${body}${confirmedLine(s, t)}`));
  }
  return JournalEntry.create({
    name: `Session Zero Safety Tools - ${date}`,
    pages,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER }
  });
}

/* ------------------------------------------------------------------ */
/* Session window                                                      */
/* ------------------------------------------------------------------ */
class SessionWindow extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "szs-session",
    classes: ["szs"],
    window: { title: "Session Zero - Safety Tools", icon: "fa-solid fa-shield-heart", resizable: true },
    position: { width: 1040, height: 700 }
  };

  viewId = null;
  editing = false;
  editItem = null;
  selected = null;
  _dragging = false;
  _dirty = false;
  _msgTimer = null;

  refresh() {
    if (this._dragging) { this._dirty = true; return; }
    this.render({ force: true });
  }

  async _renderHTML() { return this.buildHTML(); }
  _replaceHTML(result, content) { swapHTML(content, result); }
  _onClose() { if (Session.win === this) Session.win = null; }

  _onFirstRender() {
    const el = this.element;
    el.addEventListener("click", ev => this.onClick(ev));
    el.addEventListener("keydown", ev => this.onKey(ev));
    el.addEventListener("input", ev => this.onInput(ev));
    el.addEventListener("pointerdown", ev => this.onPointerDown(ev));
    el.addEventListener("dragstart", ev => this.onDragStart(ev));
    el.addEventListener("dragover", ev => { if (ev.target.closest(".szs-list")) ev.preventDefault(); });
    el.addEventListener("drop", ev => this.onDrop(ev));
  }

  /* ---------- state helpers ---------- */
  pageId() {
    const s = Session.state;
    const nav = Session.nav(s);
    if (!game.user.isGM && this.viewId && nav.includes(this.viewId) && nav.indexOf(this.viewId) < nav.indexOf(s.current)) return this.viewId;
    this.viewId = null;
    return s.current;
  }

  /* ---------- HTML ---------- */
  buildHTML() {
    const s = Session.state;
    if (!s?.active) return "<p>No active session.</p>";
    const isGM = game.user.isGM;
    const nav = Session.nav(s);
    const cur = this.pageId();
    const live = cur === s.current;
    const idx = nav.indexOf(cur);
    const liveIdx = nav.indexOf(s.current);
    const tool = s.tools[cur];

    let controls;
    if (isGM) {
      controls = `<div class="szs-row">
          <button type="button" data-act="prev" ${idx <= 0 ? "disabled" : ""}><i class="fa-solid fa-chevron-left"></i> Back</button>
          <button type="button" class="szs-primary" data-act="next" ${idx >= nav.length - 1 ? "disabled" : ""}>${idx === nav.length - 2 ? "Wrap-up" : "Next"} <i class="fa-solid fa-chevron-right"></i></button>
        </div>
        <div class="szs-row">
          ${tool ? `<button type="button" data-act="toggle-edit" class="${this.editing ? "szs-on" : ""}" title="Edit this tool"><i class="fa-solid fa-pen"></i> Edit</button>
          <button type="button" data-act="toggle-tool" data-tool="${cur}" title="Disable this tool"><i class="fa-solid fa-ban"></i> Disable</button>` : ""}
          <button type="button" data-act="add-tool" title="Add a tool now"><i class="fa-solid fa-plus"></i> Tool</button>
        </div>
        <div class="szs-row"><button type="button" data-act="abort" class="szs-quiet">Cancel session</button></div>`;
    } else {
      controls = `<div class="szs-row">
          <button type="button" data-act="pprev" ${idx <= 0 ? "disabled" : ""}><i class="fa-solid fa-chevron-left"></i> Earlier</button>
          <button type="button" data-act="pnext" ${idx >= liveIdx ? "disabled" : ""}>Later <i class="fa-solid fa-chevron-right"></i></button>
        </div>
        ${live ? `<p class="szs-hint">Following the GM.</p>` : `<button type="button" class="szs-primary" data-act="live">Return to the GM's page</button>`}`;
    }

    const roster = Session.roster(s);
    const listItems = (isGM ? s.order : nav.filter(x => x !== "final")).map(id => {
      const t = s.tools[id];
      if (!t) return "";
      if (!t.enabled) {
        return `<li class="szs-off"><span>${esc(t.name)}</span><button type="button" data-act="toggle-tool" data-tool="${id}" title="Enable">Enable</button></li>`;
      }
      const reach = nav.indexOf(id) <= liveIdx;
      const mine = !isGM && s.confirms[id]?.[game.user.id];
      const count = isGM ? `<span class="szs-count">${Object.keys(s.confirms[id] ?? {}).length}/${roster.length}</span>` : (mine ? `<i class="fa-solid fa-check szs-ok"></i>` : "");
      return `<li class="${id === cur ? "szs-cur" : ""}"><button type="button" data-act="goto" data-to="${id}" ${reach || isGM ? "" : "disabled"}>${id === s.current ? "<i class='fa-solid fa-circle szs-live'></i> " : ""}${esc(t.name)}</button>${count}</li>`;
    }).join("");
    const finalRow = `<li class="${cur === "final" ? "szs-cur" : ""}"><button type="button" data-act="goto" data-to="final" ${nav.indexOf("final") <= liveIdx || isGM ? "" : "disabled"}>${s.current === "final" ? "<i class='fa-solid fa-circle szs-live'></i> " : ""}Wrap-up</button></li>`;

    const main = cur === "final" ? this.finalHTML(s) : this.toolHTML(s, tool, live);

    return `<div class="szs-layout">
      <aside class="szs-left">
        <section class="szs-controls"><h3>Controls <span>${idx + 1} / ${nav.length}</span></h3>${controls}</section>
        <section class="szs-tools" data-scroll><h3>Safety tools</h3><ol>${listItems}${finalRow}</ol></section>
      </aside>
      <main class="szs-main" data-scroll>${main}</main>
    </div>`;
  }

  toolHTML(s, t, live) {
    const isGM = game.user.isGM;
    let h = `<div class="szs-page"><header><h2>${esc(t.name)}</h2>${live ? "" : `<span class="szs-badge">Earlier page</span>`}</header>`;
    if (isGM && this.editing) {
      h += `${editorHTML(t)}<div class="szs-row"><button type="button" class="szs-primary" data-act="save-tool">Save changes</button><button type="button" data-act="cancel-edit">Cancel</button></div>`;
    } else if (t.content) {
      h += `<div class="szs-text">${nl2br(t.content)}</div>`;
    }
    if (t.type === "list") h += this.listHTML(s, t);
    if (t.type === "matrix") h += this.matrixHTML(s, t);
    h += this.confirmHTML(s, t);
    return h + "</div>";
  }

  addRowHTML(t) {
    return `<div class="szs-addrow">
      <input type="text" maxlength="200" placeholder="Add an item" data-keep="add-${t.id}">
      <button type="button" class="szs-primary" data-act="add" data-tool="${t.id}">Add</button>
      <button type="button" data-act="review" data-tool="${t.id}" title="Send this privately to the GM, who can review it first">Add to review</button>
    </div>`;
  }

  pendingHTML(s, t) {
    const isGM = game.user.isGM;
    const list = s.pending.filter(p => p.toolId === t.id && (isGM || p.userId === game.user.id));
    if (!list.length) return "";
    if (isGM) {
      return `<div class="szs-pending"><h4>Waiting for your review</h4><ul>${list.map(p => `<li>
        <input type="text" maxlength="200" data-keep="pend-${p.id}" value="${esc(p.text)}"><small>${esc(uName(p.userId))}</small>
        <button type="button" class="szs-primary" data-act="approve" data-id="${p.id}">Add</button>
        <button type="button" data-act="reject" data-id="${p.id}">Remove</button></li>`).join("")}</ul></div>`;
    }
    return `<div class="szs-pending"><h4>Sent to the GM for review</h4><ul>${list.map(p => `<li>${esc(p.text)}</li>`).join("")}</ul></div>`;
  }

  listHTML(s, t) {
    const isGM = game.user.isGM;
    const rows = t.items.map(it => {
      const editing = isGM && this.editItem === it.id;
      const canRemove = isGM || it.by === game.user.id;
      const who = it.by ? `<small class="szs-by" style="color:${uColor(it.by)}">${esc(uName(it.by))}</small>` : "";
      let body;
      if (editing) {
        body = `<input type="text" maxlength="200" data-keep="edit" value="${esc(it.text)}" data-itemid="${it.id}">
          <button type="button" class="szs-primary" data-act="item-save" data-tool="${t.id}" data-item="${it.id}">Save</button>
          <button type="button" data-act="item-cancel">Cancel</button>`;
      } else {
        body = `<span class="szs-itext">${esc(it.text)}</span>${who}
          ${isGM ? `<button type="button" data-act="up" data-tool="${t.id}" data-item="${it.id}" title="Move up"><i class="fa-solid fa-arrow-up"></i></button>
          <button type="button" data-act="down" data-tool="${t.id}" data-item="${it.id}" title="Move down"><i class="fa-solid fa-arrow-down"></i></button>
          <button type="button" data-act="item-edit" data-item="${it.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>` : ""}
          ${canRemove ? `<button type="button" data-act="item-remove" data-tool="${t.id}" data-item="${it.id}" title="Remove"><i class="fa-solid fa-xmark"></i></button>` : ""}`;
      }
      return `<li data-tool="${t.id}" data-item="${it.id}" ${isGM && !editing ? 'draggable="true"' : ""}>${isGM ? `<i class="fa-solid fa-grip-vertical szs-grip"></i>` : ""}${body}</li>`;
    }).join("");
    return `<div class="szs-listwrap"><ul class="szs-list" data-tool="${t.id}">${rows || `<li class="szs-empty">Nothing here yet.</li>`}</ul>
      ${this.addRowHTML(t)}${this.pendingHTML(s, t)}</div>`;
  }

  matrixHTML(s, t) {
    const isGM = game.user.isGM;
    const m = t.matrix ?? matrixDefaults();
    const items = t.items.map(it => {
      const sel = this.selected === it.id;
      const canRemove = isGM || it.by === game.user.id;
      const editing = isGM && this.editItem === it.id;
      const size = (m.fontSize * (it.scale ?? 1)).toFixed(1);
      const style = `left:${(it.x * 100).toFixed(2)}%;top:${(it.y * 100).toFixed(2)}%;font-size:${size}px;border-color:${uColor(it.by)};`;
      let tools = "";
      if (sel) {
        tools = `<div class="szs-mtools">
          <button type="button" data-act="scale-" data-tool="${t.id}" data-item="${it.id}" title="Smaller text">A-</button>
          <button type="button" data-act="scale+" data-tool="${t.id}" data-item="${it.id}" title="Bigger text">A+</button>
          ${isGM ? `<button type="button" data-act="item-edit" data-item="${it.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>` : ""}
          ${canRemove ? `<button type="button" data-act="item-remove" data-tool="${t.id}" data-item="${it.id}" title="Remove"><i class="fa-solid fa-xmark"></i></button>` : ""}
        </div>`;
      }
      const text = editing
        ? `<input type="text" maxlength="200" data-keep="edit" value="${esc(it.text)}"><button type="button" data-act="item-save" data-tool="${t.id}" data-item="${it.id}"><i class="fa-solid fa-check"></i></button>`
        : `<span class="szs-mtext">${esc(it.text)}</span>`;
      return `<div class="szs-mitem ${sel ? "szs-sel" : ""} ${m.wrap ? "szs-wrap" : ""}" data-tool="${t.id}" data-item="${it.id}" style="${style}">${text}${tools}</div>`;
    }).join("");
    const gmBar = isGM ? `<div class="szs-mbar">
        <span>All text</span>
        <button type="button" data-act="font-" data-tool="${t.id}" title="Smaller text">A-</button>
        <span class="szs-fs">${m.fontSize}px</span>
        <button type="button" data-act="font+" data-tool="${t.id}" title="Bigger text">A+</button>
        <button type="button" data-act="wrap" data-tool="${t.id}" class="${m.wrap ? "szs-on" : ""}">Wrap text: ${m.wrap ? "on" : "off"}</button>
      </div>` : "";
    return `<div class="szs-matrix">
      ${gmBar}
      <div class="szs-mgrid">
        <div class="szs-yaxis"><span>${esc(m.yTop)}</span><b>${esc(m.yName)}</b><span>${esc(m.yBottom)}</span></div>
        <div class="szs-mboard" data-tool="${t.id}">
          <div class="szs-cross-v"></div><div class="szs-cross-h"></div>
          <span class="szs-corner szs-tl">${esc(m.tl)}</span><span class="szs-corner szs-tr">${esc(m.tr)}</span>
          <span class="szs-corner szs-bl">${esc(m.bl)}</span><span class="szs-corner szs-br">${esc(m.br)}</span>
          ${items}
        </div>
        <div></div>
        <div class="szs-xaxis"><span>${esc(m.xLeft)}</span><b>${esc(m.xName)}</b><span>${esc(m.xRight)}</span></div>
      </div>
      ${this.addRowHTML(t)}${this.pendingHTML(s, t)}
    </div>`;
  }

  confirmHTML(s, t) {
    if (game.user.isGM) {
      const roster = Session.roster(s);
      const chips = roster.map(u => {
        const ok = s.confirms[t.id]?.[u.id];
        return `<span class="szs-chip ${ok ? "szs-yes" : "szs-no"} ${u.active ? "" : "szs-offline"}">${esc(u.name)} ${ok ? "&#10003;" : "&hellip;"}</span>`;
      }).join("");
      return `<footer class="szs-confirm"><strong>Confirmed</strong> ${chips || "<em>No players connected</em>"}</footer>`;
    }
    const mine = s.confirms[t.id]?.[game.user.id];
    return `<footer class="szs-confirm"><button type="button" class="szs-bigbtn ${mine ? "szs-yes" : "szs-primary"}" data-act="confirm" data-tool="${t.id}">${mine ? "&#10003; Confirmed (click to undo)" : "Confirm"}</button></footer>`;
  }

  finalHTML(s) {
    const isGM = game.user.isGM;
    let h = `<div class="szs-page"><header><h2>Wrap-up</h2></header>`;
    if (isGM) {
      h += `<label class="szs-block">Message for everyone<textarea rows="5" data-keep="message" placeholder="Anything you want to say before we finish.">${esc(s.message)}</textarea></label>`;
    } else {
      h += `<div class="szs-text">${s.message ? nl2br(s.message) : "<em>The GM has not left a message yet.</em>"}</div>`;
    }
    const allPending = s.pending;
    if (isGM) {
      h += allPending.length
        ? `<div class="szs-pending"><h4>Changes waiting for your approval (${allPending.length})</h4><ul>${allPending.map(p => `<li>
            <input type="text" maxlength="200" data-keep="pend-${p.id}" value="${esc(p.text)}"><small>${esc(s.tools[p.toolId]?.name ?? "")} - ${esc(uName(p.userId))}</small>
            <button type="button" class="szs-primary" data-act="approve" data-id="${p.id}">Add</button>
            <button type="button" data-act="reject" data-id="${p.id}">Remove</button></li>`).join("")}</ul></div>`
        : `<p class="szs-hint">No changes are waiting for approval.</p>`;
    } else if (allPending.length) {
      h += `<div class="szs-pending"><h4>Waiting for the GM to review</h4><ul>${allPending.map(p => `<li>${esc(p.text)} <small>(${esc(s.tools[p.toolId]?.name ?? "")})</small></li>`).join("")}</ul></div>`;
    }
    h += `<p class="szs-hint">Use the list on the left to look back at any earlier tool. When all changes are approved and everyone is ready, the session ends and a journal with everything is created.</p>`;
    const users = game.users.filter(u => u.active);
    const mine = s.ready[game.user.id];
    h += `<footer class="szs-confirm"><strong>Ready</strong> ${users.map(u => `<span class="szs-chip ${s.ready[u.id] ? "szs-yes" : "szs-no"}">${esc(u.name)} ${s.ready[u.id] ? "&#10003;" : "&hellip;"}</span>`).join("")}
      <button type="button" class="szs-bigbtn ${mine ? "szs-yes" : "szs-primary"}" data-act="ready">${mine ? "&#10003; I am ready (click to undo)" : "I am ready"}</button></footer>`;
    if (isGM) {
      h += `<div class="szs-row szs-endrow">
        <label class="szs-check"><input type="checkbox" data-act="saveback" ${s.saveBack ? "checked" : ""}> Keep my edits in my saved tool library</label>
        <button type="button" data-act="end" ${s.pending.length ? "disabled title='Resolve pending changes first'" : ""}>End now and create journal</button></div>`;
    }
    return h + "</div>";
  }

  /* ---------- events ---------- */
  async onClick(ev) {
    const b = ev.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const s = Session.state;
    if (!s) return;
    const d = b.dataset;
    const nav = Session.nav(s);
    const val = sel => this.element.querySelector(sel)?.value ?? "";
    switch (d.act) {
      case "prev": case "next": Session.dispatch(d.act); break;
      case "pprev": case "pnext": {
        const i = nav.indexOf(this.pageId()) + (d.act === "pnext" ? 1 : -1);
        const t = nav[i];
        if (t) this.viewId = t === s.current ? null : t;
        this.refresh();
        break;
      }
      case "live": this.viewId = null; this.refresh(); break;
      case "goto":
        if (game.user.isGM) Session.dispatch("goto", { to: d.to });
        else { this.viewId = d.to === s.current ? null : d.to; this.refresh(); }
        break;
      case "confirm": Session.dispatch("confirm", { toolId: d.tool }); break;
      case "ready": Session.dispatch("ready"); break;
      case "add": case "review": {
        const input = this.element.querySelector(`[data-keep="add-${d.tool}"]`);
        const text = input?.value.trim();
        if (!text) return;
        input.value = "";
        Session.dispatch(d.act === "add" ? "itemAdd" : "review", { toolId: d.tool, text });
        break;
      }
      case "item-remove": Session.dispatch("itemRemove", { toolId: d.tool, itemId: d.item }); break;
      case "item-edit": this.editItem = d.item; this.refresh(); break;
      case "item-cancel": this.editItem = null; this.refresh(); break;
      case "item-save": {
        const text = val('[data-keep="edit"]');
        this.editItem = null;
        Session.dispatch("itemEdit", { toolId: d.tool, itemId: d.item, text });
        break;
      }
      case "up": case "down": Session.dispatch("listMove", { toolId: d.tool, itemId: d.item, dir: d.act === "up" ? -1 : 1 }); break;
      case "approve": Session.dispatch("approve", { id: d.id, text: val(`[data-keep="pend-${d.id}"]`) }); break;
      case "reject": Session.dispatch("reject", { id: d.id }); break;
      case "scale+": case "scale-": Session.dispatch("itemScale", { toolId: d.tool, itemId: d.item, delta: d.act === "scale+" ? 0.15 : -0.15 }); break;
      case "font+": case "font-": Session.dispatch("matrixSettings", { toolId: d.tool, fontDelta: d.act === "font+" ? 1 : -1 }); break;
      case "wrap": Session.dispatch("matrixSettings", { toolId: d.tool, wrap: !s.tools[d.tool].matrix.wrap }); break;
      case "toggle-edit": this.editing = !this.editing; this.refresh(); break;
      case "cancel-edit": this.editing = false; this.refresh(); break;
      case "save-tool": {
        const root = this.element.querySelector(".szs-editor");
        this.editing = false;
        Session.dispatch("toolUpdate", { toolId: this.pageId(), patch: collectEditor(root) });
        break;
      }
      case "toggle-tool": Session.dispatch("toolToggle", { toolId: d.tool }); break;
      case "add-tool": {
        const res = await DialogV2.prompt({
          window: { title: "Add a safety tool" },
          content: `<div class="szs-form"><label>Name<input name="name" type="text" autofocus></label>
            <label>Type<select name="type"><option value="text">Text (read and confirm)</option><option value="list">List (lines and veils style)</option><option value="matrix">Matrix (free placement)</option></select></label></div>`,
          ok: { label: "Add tool", callback: (e, btn) => ({ name: btn.form.elements.name.value, type: btn.form.elements.type.value }) },
          rejectClose: false
        });
        if (res) { this.editing = true; Session.dispatch("toolAdd", res); }
        break;
      }
      case "saveback": Session.dispatch("saveBack", { value: b.checked }); break;
      case "end": {
        const everyone = Session.allReady(s);
        const ok = everyone || await DialogV2.confirm({ window: { title: "End now?" }, content: "<p>Not everyone has clicked ready. End the session and create the journal anyway?</p>" });
        if (ok) Session.dispatch("end");
        break;
      }
      case "abort": {
        const ok = await DialogV2.confirm({ window: { title: "Cancel session?" }, content: "<p>This closes the session for everyone and does <strong>not</strong> create a journal.</p>" });
        if (ok) Session.dispatch("abort");
        break;
      }
    }
  }

  onKey(ev) {
    const row = ev.target.closest(".szs-addrow");
    if (ev.key === "Enter" && !ev.shiftKey) {
      if (row && ev.target.tagName === "INPUT") { ev.preventDefault(); row.querySelector('[data-act="add"]').click(); }
      else if (ev.target.matches('[data-keep="edit"]')) { ev.preventDefault(); ev.target.closest("li, .szs-mitem").querySelector('[data-act="item-save"]').click(); }
      else if (ev.target.dataset.keep?.startsWith("pend-")) { ev.preventDefault(); ev.target.closest("li").querySelector('[data-act="approve"]').click(); }
    } else if (ev.key === "Escape" && ev.target.matches('[data-keep="edit"]')) {
      ev.stopPropagation(); this.editItem = null; this.refresh();
    }
  }

  onInput(ev) {
    if (ev.target.dataset.keep !== "message") return;
    clearTimeout(this._msgTimer);
    const text = ev.target.value;
    this._msgTimer = setTimeout(() => Session.dispatch("message", { text }), 400);
  }

  onPointerDown(ev) {
    const el = ev.target.closest(".szs-mitem");
    if (!el || ev.target.closest("button,input") || ev.button !== 0) return;
    const board = el.closest(".szs-mboard");
    const rect = board.getBoundingClientRect();
    const { tool: toolId, item: itemId } = el.dataset;
    const start = { x: ev.clientX, y: ev.clientY };
    let moved = false, pos = null;
    this._dragging = true;
    this._dirty = false;
    el.setPointerCapture?.(ev.pointerId);
    const move = e => {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true;
      if (!moved) return;
      pos = { x: clamp((e.clientX - rect.left) / rect.width, 0.02, 0.98), y: clamp((e.clientY - rect.top) / rect.height, 0.02, 0.98) };
      el.style.left = `${pos.x * 100}%`;
      el.style.top = `${pos.y * 100}%`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      this._dragging = false;
      if (moved && pos) {
        const it = Session.state?.tools[toolId]?.items.find(i => i.id === itemId);
        if (it) { it.x = pos.x; it.y = pos.y; }
        this.selected = itemId;
        Session.dispatch("itemMove", { toolId, itemId, ...pos });
        this.refresh();
      } else {
        this.selected = this.selected === itemId ? null : itemId;
        this.refresh();
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  onDragStart(ev) {
    const li = ev.target.closest("li[data-item]");
    if (!li) return;
    this._dragItem = { tool: li.dataset.tool, item: li.dataset.item };
    ev.dataTransfer.effectAllowed = "move";
    ev.dataTransfer.setData("text/plain", li.dataset.item);
  }

  onDrop(ev) {
    const list = ev.target.closest(".szs-list");
    if (!list || !this._dragItem) return;
    ev.preventDefault();
    const { tool, item } = this._dragItem;
    this._dragItem = null;
    if (list.dataset.tool !== tool) return;
    const li = ev.target.closest("li[data-item]");
    let beforeId = null;
    if (li) {
      const r = li.getBoundingClientRect();
      beforeId = ev.clientY < r.top + r.height / 2 ? li.dataset.item : (li.nextElementSibling?.dataset.item ?? null);
    }
    if (beforeId === item) return;
    Session.dispatch("listReorder", { toolId: tool, itemId: item, beforeId });
  }
}

/* ------------------------------------------------------------------ */
/* Setup window (GM)                                                   */
/* ------------------------------------------------------------------ */
class SetupWindow extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "szs-setup",
    classes: ["szs", "szs-setup"],
    window: { title: "Safety Tools Setup", icon: "fa-solid fa-shield-heart", resizable: true },
    position: { width: 920, height: 660 }
  };

  sel = null;

  async _renderHTML() {
    const tools = Lib.get();
    if (!tools.find(t => t.id === this.sel)) this.sel = tools[0]?.id ?? null;
    const selTool = tools.find(t => t.id === this.sel);
    const planCount = tools.filter(t => t.inPlan).length;
    let n = 0;
    const rows = tools.map((t, i) => `<li class="${t.id === this.sel ? "szs-cur" : ""}">
        <input type="checkbox" data-act="plan" data-tool="${t.id}" ${t.inPlan ? "checked" : ""} title="Include in the session">
        <button type="button" class="szs-name" data-act="select" data-tool="${t.id}">${t.inPlan ? `<span class="szs-num">${++n}.</span> ` : ""}${esc(t.name)} <small>${TYPE_LABEL[t.type]}</small></button>
        <button type="button" data-act="mv" data-dir="-1" data-tool="${t.id}" ${i === 0 ? "disabled" : ""} title="Move up"><i class="fa-solid fa-arrow-up"></i></button>
        <button type="button" data-act="mv" data-dir="1" data-tool="${t.id}" ${i === tools.length - 1 ? "disabled" : ""} title="Move down"><i class="fa-solid fa-arrow-down"></i></button>
      </li>`).join("");
    const running = Session.state?.active;
    return `<div class="szs-layout">
      <aside class="szs-left">
        <section class="szs-tools" data-scroll><h3>Your safety tools</h3>
          <p class="szs-hint">Tick the tools to use. The order here is the order players see them.</p>
          <ol class="szs-setuplist">${rows}</ol>
        </section>
        <section class="szs-controls">
          <div class="szs-row"><button type="button" data-act="new" data-type="text">+ Text</button><button type="button" data-act="new" data-type="list">+ List</button><button type="button" data-act="new" data-type="matrix">+ Matrix</button></div>
          <div class="szs-row"><button type="button" class="szs-quiet" data-act="defaults">Restore defaults</button></div>
        </section>
      </aside>
      <main class="szs-main" data-scroll>
        <div class="szs-page">
          ${selTool ? `<header><h2>${esc(selTool.name)}</h2><span class="szs-badge">${TYPE_LABEL[selTool.type]}</span></header>
            ${editorHTML(selTool, { showItems: true })}
            <div class="szs-row"><button type="button" class="szs-primary" data-act="save">Save tool</button><button type="button" class="szs-quiet" data-act="delete">Delete tool</button></div>`
          : `<p class="szs-empty">No tools yet. Add one on the left.</p>`}
          <footer class="szs-confirm">
            <button type="button" class="szs-bigbtn szs-primary" data-act="launch" ${planCount ? "" : "disabled"}>Launch for players (${planCount} tool${planCount === 1 ? "" : "s"})</button>
            ${running ? `<button type="button" class="szs-bigbtn" data-act="resume">Open running session</button>` : ""}
          </footer>
        </div>
      </main>
    </div>`;
  }

  _replaceHTML(result, content) { swapHTML(content, result); }

  _onFirstRender() {
    this.element.addEventListener("click", ev => this.onClick(ev));
  }

  async onClick(ev) {
    const b = ev.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const d = b.dataset;
    const lib = Lib.get();
    const t = lib.find(x => x.id === d.tool);
    switch (d.act) {
      case "select": this.sel = d.tool; this.render({ force: true }); break;
      case "plan": if (t) { t.inPlan = b.checked; await Lib.set(lib); this.render({ force: true }); } break;
      case "mv": {
        const i = lib.findIndex(x => x.id === d.tool), j = i + Number(d.dir);
        if (i < 0 || j < 0 || j >= lib.length) return;
        [lib[i], lib[j]] = [lib[j], lib[i]];
        await Lib.set(lib); this.render({ force: true }); break;
      }
      case "new": {
        const nt = newTool(d.type);
        lib.push(nt); this.sel = nt.id;
        await Lib.set(lib); this.render({ force: true }); break;
      }
      case "save": {
        const cur = lib.find(x => x.id === this.sel);
        if (!cur) return;
        applyToolPatch(cur, collectEditor(this.element.querySelector(".szs-editor")), { items: true });
        await Lib.set(lib);
        ui.notifications.info(`Saved "${cur.name}".`);
        this.render({ force: true }); break;
      }
      case "delete": {
        const cur = lib.find(x => x.id === this.sel);
        if (!cur) return;
        const ok = await DialogV2.confirm({ window: { title: "Delete tool?" }, content: `<p>Delete <strong>${esc(cur.name)}</strong> from your library?</p>` });
        if (!ok) return;
        await Lib.set(lib.filter(x => x.id !== cur.id));
        this.render({ force: true }); break;
      }
      case "defaults": {
        const ok = await DialogV2.confirm({ window: { title: "Restore defaults?" }, content: "<p>This replaces your whole tool library with the built-in tools.</p>" });
        if (!ok) return;
        await Lib.set(defaultLibrary());
        this.render({ force: true }); break;
      }
      case "launch": if (await Session.launch()) this.close(); break;
      case "resume": Session.openWindow(); this.close(); break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
Hooks.once("init", () => {
  game.settings.register(ID, "library", { scope: "world", config: false, type: Object, default: { tools: defaultLibrary() } });
  game.settings.register(ID, "session", { scope: "client", config: false, type: Object, default: {} });
  game.keybindings.register(ID, "open", {
    name: "Open Session Zero Safety Tools",
    editable: [],
    onDown: () => { Session.open(); return true; }
  });
  game.modules.get(ID).api = { open: () => Session.open(), setup: () => game.user.isGM && new SetupWindow().render({ force: true }) };
});

Hooks.once("ready", () => Session.init());

Hooks.on("renderSettings", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector(".szs-open")) return;
  const sec = document.createElement("section");
  sec.className = "szs-settings-section";
  sec.innerHTML = `<h4 class="divider">Session Zero</h4><button type="button" class="szs-open"><i class="fa-solid fa-shield-heart"></i> Safety Tools</button>`;
  sec.querySelector("button").addEventListener("click", () => Session.open());
  root.append(sec);
});
