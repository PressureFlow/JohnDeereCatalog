/* JD Parts Explorer — client logic */
(() => {
  "use strict";

  const DATA = window.CATALOG;
  if (!DATA) return;

  const { meta, chapters, sections, figures, parts } = DATA;

  /* ---------- indexes ---------- */
  const secByCode = Object.fromEntries(sections.map((s) => [s.code, s]));
  const chapByCode = Object.fromEntries(chapters.map((c) => [c.code, c]));
  const figById = Object.fromEntries(figures.map((f) => [f.id, f]));

  // configuration variants (booms CF572/CF585/CF510, rotators)
  const variants = DATA.variants || [];
  const varById = Object.fromEntries(variants.map((v) => [v.id, v]));
  const boomVars = variants.filter((v) => v.kind === "boom");
  const rotorVars = variants.filter((v) => v.kind === "rotor");
  const grappleVars = variants.filter((v) => v.kind === "grapple");
  const baseVars = variants.filter((v) => v.kind === "base");

  // catalog page code -> diagram info { img, code, figId, section, pages }
  const diagByPage = {};
  const partCountByImg = new Map();
  for (const fig of figures) {
    for (const d of (fig.diagrams || [])) {
      for (const pg of (d.pages || [])) {
        diagByPage[pg] = {
          img: d.img,
          code: d.code,
          figId: fig.id,
          section: fig.section,
          pages: d.pages,
        };
      }
    }
  }
  for (const p of parts) {
    const d = diagByPage[p.page] || (figById[p.fig] && figById[p.fig].diagrams && figById[p.fig].diagrams[0]);
    if (d) partCountByImg.set(d.img, (partCountByImg.get(d.img) || 0) + 1);
  }

  // precomputed search haystack (lowercase) for every part
  const hay = parts.map((p) => {
    const sec = secByCode[p.sec] || {};
    const fig = figById[p.fig] || {};
    const chap = chapByCode[sec.chapter] || {};
    const vNames = (fig.v || []).map((id) => {
      const v = varById[id];
      return v ? [v.code, v.short, v.label, v.labelEn].join(" ") : "";
    }).join(" ");
    return [
      p.pn, p.name, p.nameRu, p.notes, p.notesRu, p.page, p.qty,
      sec.name, sec.nameRu, sec.code, fig.name, fig.nameRu,
      chap.name, chap.nameRu, chap.code, vNames,
      p.k == null ? "" : String(p.k),
    ].join(" ").toLowerCase();
  });

  // part-number -> [row indexes]
  const byPn = new Map();
  parts.forEach((p, i) => {
    if (!p.pn) return;
    const arr = byPn.get(p.pn);
    if (arr) arr.push(i);
    else byPn.set(p.pn, [i]);
  });

  /* ---------- DOM ---------- */
  const $ = (id) => document.getElementById(id);
  const searchEl = $("search");
  const clearSearchEl = $("clearSearch");
  const chapterEl = $("chapter");
  const sectionEl = $("section");
  const sortEl = $("sort");
  const rowsEl = $("rows");
  const resultCountEl = $("resultCount");
  const shownCountEl = $("shownCount");
  const moreBtn = $("moreBtn");
  const emptyEl = $("empty");
  const activeFiltersEl = $("activeFilters");
  const detailEl = $("detail");
  const lightboxEl = $("lightbox");
  const diagramsPanelEl = $("diagramsPanel");
  const diagramsTitleEl = $("diagramsTitle");
  const diagramsBadgeEl = $("diagramsBadge");
  const diagramsSubEl = $("diagramsSub");
  const diagramsGridEl = $("diagramsGrid");
  const toggleDiagramsBtn = $("toggleDiagrams");
  const toastEl = $("toast");
  const configSummaryEl = $("configSummary");
  const configPanelEl = $("configPanel");
  const toggleConfigBtn = $("toggleConfig");
  const boomChipsEl = $("boomChips");
  const rotorChipsEl = $("rotorChips");
  const grappleChipsEl = $("grappleChips");
  const cfgGroups = [
    { kind: "boom", btn: $("boomInfo"), pop: $("boomPop"), vars: boomVars.concat(baseVars) },
    { kind: "rotor", btn: $("rotorInfo"), pop: $("rotorPop"), vars: rotorVars },
    { kind: "grapple", btn: $("grappleInfo"), pop: $("grapplePop"), vars: grappleVars },
  ];
  const cfgOnlyEl = $("cfgOnly");

  const CHUNK = 100;

  const state = {
    q: "",
    chapter: "",
    section: "",
    sort: "catalog",
    lang: localStorage.getItem("jd-lang") || "ru",
    diagramsOpen: localStorage.getItem("jd-diagrams-open") !== "0",
    boom: localStorage.getItem("jd-boom") || "",
    rotor: localStorage.getItem("jd-rotor") || "",
    grapple: localStorage.getItem("jd-grapple") || "",
    cfgOnly: localStorage.getItem("jd-cfg-only") === "1",
    configOpen: localStorage.getItem("jd-config-open") !== "0",
    limit: CHUNK,
    filtered: [],
    tokens: [],
  };
  if (state.boom && !varById[state.boom]) state.boom = "";
  if (state.rotor && !varById[state.rotor]) state.rotor = "";
  if (state.grapple && !varById[state.grapple]) state.grapple = "";

  /* ---------- localization ---------- */
  const isRu = () => state.lang === "ru";
  const pName = (p) => (isRu() ? p.nameRu || p.name : p.name);
  const pNotes = (p) => (isRu() ? p.notesRu || p.notes : p.notes);
  const sName = (s) => (s ? (isRu() ? s.nameRu || s.name : s.name) : "");
  const fName = (f) => (f ? (isRu() ? f.nameRu || f.name : f.name) : "");
  const cName = (c) => (c ? (isRu() ? c.nameRu || c.name : c.name) : "");
  const otherName = (p) => (isRu() ? p.name : p.nameRu || p.name);

  /* ---------- configuration variants (boom / rotator) ---------- */
  const vShort = (v) => (v ? (isRu() ? v.short : v.shortEn || v.short) : "");
  const vLabel = (v) => (v ? (isRu() ? v.label : v.labelEn || v.label) : "");
  const vDesc = (v) => (v ? (isRu() ? v.desc : v.descEn || v.desc) || "" : "");
  const selBoom = () => (state.boom ? varById[state.boom] : null);
  const selRotor = () => (state.rotor ? varById[state.rotor] : null);
  const selGrapple = () => (state.grapple ? varById[state.grapple] : null);
  const figVariantIds = (fig) => (fig && fig.v ? fig.v : []);

  function figVariantOf(fig, kind, preferredId) {
    let first = null;
    for (const id of figVariantIds(fig)) {
      const v = varById[id];
      if (!v || v.kind !== kind) continue;
      if (preferredId && v.id === preferredId) return v;
      if (!first) first = v;
    }
    return first;
  }

  function partConfigText(p) {
    const ids = figVariantIds(figById[p.fig]);
    if (!ids.length) return "";
    return ids.map((id) => vLabel(varById[id])).filter(Boolean).join(", ");
  }

  // Пометка строки: каким комплектациям принадлежит схема и как отметить её при выборе
  function variantRowState(fig) {
    const boom = figVariantOf(fig, "boom", state.boom);
    const rotor = figVariantOf(fig, "rotor", state.rotor);
    const grapple = figVariantOf(fig, "grapple", state.grapple);
    const base = figVariantOf(fig, "base");
    const chip = boom || rotor || grapple || base;
    if (!chip) return { chip: null, cls: "" };
    let cls = "";
    if (boom && state.boom) cls = state.boom === boom.id ? "cfg-match" : "cfg-other";
    else if (rotor && state.rotor) cls = state.rotor === rotor.id ? "cfg-match" : "cfg-other";
    else if (grapple && state.grapple) cls = state.grapple === grapple.id ? "cfg-match" : "cfg-other";
    return { chip, cls };
  }

  function saveCfg() {
    localStorage.setItem("jd-boom", state.boom || "");
    localStorage.setItem("jd-rotor", state.rotor || "");
    localStorage.setItem("jd-grapple", state.grapple || "");
    localStorage.setItem("jd-cfg-only", state.cfgOnly ? "1" : "0");
  }

  /* ---------- helpers ---------- */
  const nf = new Intl.NumberFormat("ru-RU");

  function escHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalize(s) {
    return String(s).toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  }

  // build a fragment with <mark> around matched tokens (safe: textContent based)
  function highlight(text, tokens) {
    const frag = document.createDocumentFragment();
    if (!tokens.length || !text) {
      frag.appendChild(document.createTextNode(text));
      return frag;
    }
    const lower = text.toLowerCase();
    const marks = [];
    for (const t of tokens) {
      if (!t) continue;
      let from = 0;
      while (true) {
        const idx = lower.indexOf(t, from);
        if (idx === -1) break;
        marks.push([idx, idx + t.length]);
        from = idx + t.length;
      }
    }
    if (!marks.length) {
      frag.appendChild(document.createTextNode(text));
      return frag;
    }
    marks.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const m of marks) {
      const last = merged[merged.length - 1];
      if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
      else merged.push(m.slice());
    }
    let pos = 0;
    for (const [a, b] of merged) {
      if (a > pos) frag.appendChild(document.createTextNode(text.slice(pos, a)));
      const mark = document.createElement("mark");
      mark.textContent = text.slice(a, b);
      frag.appendChild(mark);
      pos = b;
    }
    if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
    return frag;
  }

  function notesFragment(notes) {
    const frag = document.createDocumentFragment();
    if (!notes) return frag;
    const re = /(SEE\s+(?:ALSO\s+)?PAGE|СМ\.?\s*(?:ТАКЖЕ\s*)?СТР\.?)\s*(\d{4}-\d+[A-Z]?)/gi;
    let last = 0;
    let m;
    while ((m = re.exec(notes))) {
      if (m.index > last) frag.appendChild(document.createTextNode(notes.slice(last, m.index)));
      const page = m[2];
      const a = document.createElement("a");
      a.href = "#";
      a.className = "page-link";
      a.textContent = isRu() ? "СМ. СТР. " + page : m[0];
      a.title = "Показать позиции со страницы " + page;
      a.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        goToPage(page);
      });
      frag.appendChild(a);
      last = m.index + m[0].length;
    }
    if (last < notes.length) frag.appendChild(document.createTextNode(notes.slice(last)));
    return frag;
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Скопировано: " + text);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); toast("Скопировано: " + text); }
      catch (_) { toast("Не удалось скопировать"); }
      ta.remove();
    }
  }

  /* ---------- filtering / sorting ---------- */
  function pageSortKey(page) {
    const m = /^(\d{4})-(\d+)([A-Z]?)$/.exec(page);
    if (!m) return [9999, 999, "Z"];
    return [Number(m[1]), Number(m[2]), m[3]];
  }

  function applyFilters() {
    const q = normalize(state.q);
    state.tokens = q ? q.split(" ").filter(Boolean) : [];
    const tokens = state.tokens;

    let out = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const sec = secByCode[p.sec];
      if (state.chapter && sec.chapter !== state.chapter) continue;
      if (state.section && p.sec !== state.section) continue;
      if (state.cfgOnly && (state.boom || state.rotor || state.grapple)) {
        const ids = figVariantIds(figById[p.fig]);
        const kinds = new Set(ids.map((id) => varById[id] && varById[id].kind).filter(Boolean));
        let hide = false;
        if (state.boom && kinds.has("boom") && !ids.includes(state.boom)) hide = true;
        if (!hide && state.rotor && kinds.has("rotor") && !ids.includes(state.rotor)) hide = true;
        if (!hide && state.grapple && kinds.has("grapple") && !ids.includes(state.grapple)) hide = true;
        if (hide) continue;
      }
      if (tokens.length) {
        const h = hay[i];
        let ok = true;
        for (const t of tokens) {
          if (h.indexOf(t) === -1) { ok = false; break; }
        }
        if (!ok) continue;
      }
      out.push(i);
    }

    const exact = normalize(state.q);
    const rank = (i) => {
      if (!exact) return 0;
      const p = parts[i];
      const pn = p.pn.toLowerCase();
      if (pn === exact) return 0;
      if (pn.startsWith(exact)) return 1;
      if (pName(p).toLowerCase().startsWith(exact)) return 2;
      return 3;
    };

    const cmp = {
      catalog: (a, b) => a - b,
      pn: (a, b) => {
        const pa = parts[a].pn || "\uffff";
        const pb = parts[b].pn || "\uffff";
        return pa.localeCompare(pb, "en", { numeric: true }) || a - b;
      },
      name: (a, b) => pName(parts[a]).localeCompare(pName(parts[b]), state.lang) || a - b,
      page: (a, b) => {
        const ka = pageSortKey(parts[a].page);
        const kb = pageSortKey(parts[b].page);
        return (ka[0] - kb[0]) || (ka[1] - kb[1]) || ka[2].localeCompare(kb[2]) || a - b;
      },
    }[state.sort];

    if (exact) out.sort((a, b) => rank(a) - rank(b) || cmp(a, b));
    else out.sort(cmp);

    state.filtered = out;
    state.limit = CHUNK;
    render(true);
  }

  /* ---------- rendering ---------- */
  function render(reset) {
    const list = state.filtered;
    const total = list.length;
    const shown = Math.min(state.limit, total);

    if (reset) rowsEl.textContent = "";

    const start = rowsEl.childElementCount;
    const frag = document.createDocumentFragment();

    for (let i = start; i < shown; i++) {
      frag.appendChild(buildRow(list[i]));
    }
    rowsEl.appendChild(frag);

    resultCountEl.innerHTML = total
      ? `<b>${nf.format(total)}</b> ${plural(total, "позиция", "позиции", "позиций")}` +
        (total !== parts.length ? ` <span style="opacity:.7">из ${nf.format(parts.length)}</span>` : "")
      : "Ничего не найдено";

    shownCountEl.textContent = nf.format(shown);
    moreBtn.hidden = shown >= total;
    moreBtn.textContent = `Показать ещё ${nf.format(Math.min(CHUNK, total - shown))}`;
    emptyEl.hidden = total !== 0;
    clearSearchEl.hidden = !state.q;

    if (reset) renderDiagrams();
    renderActiveFilters();
    renderConfig();
    syncHash();
  }

  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  function buildRow(idx) {
    const p = parts[idx];
    const sec = secByCode[p.sec] || { name: "", code: "" };
    const fig = figById[p.fig] || { name: "" };
    const chap = chapByCode[sec.chapter] || { name: "" };

    const tr = document.createElement("tr");
    tr.tabIndex = 0;
    tr.dataset.idx = idx;

    const tdKey = document.createElement("td");
    tdKey.className = "col-key";
    tdKey.textContent = p.k == null ? "" : p.k;

    const tdPn = document.createElement("td");
    tdPn.className = "col-pn";
    const wrap = document.createElement("span");
    wrap.className = "pn-wrap";
    const pnSpan = document.createElement("span");
    pnSpan.className = "pn";
    if (p.pn) pnSpan.appendChild(highlight(p.pn, state.tokens));
    else pnSpan.textContent = "—";
    wrap.appendChild(pnSpan);
    if (p.pn) {
      const copyBtn = document.createElement("button");
      copyBtn.className = "copy-mini";
      copyBtn.type = "button";
      copyBtn.title = "Скопировать номер " + p.pn;
      copyBtn.textContent = "⧉";
      copyBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        copyText(p.pn);
      });
      wrap.appendChild(copyBtn);
    }
    tdPn.appendChild(wrap);

    const tdName = document.createElement("td");
    tdName.className = "col-name";
    tdName.title = otherName(p);
    tdName.appendChild(highlight(pName(p), state.tokens));

    const vst = variantRowState(fig);
    if (vst.chip) {
      const vChip = document.createElement("span");
      vChip.className = "v-chip";
      vChip.textContent = vShort(vst.chip);
      vChip.title = partConfigText(p) || vLabel(vst.chip);
      tdName.appendChild(document.createTextNode(" "));
      tdName.appendChild(vChip);
      if (vst.cls) tr.classList.add(vst.cls);
    }

    const tdQty = document.createElement("td");
    tdQty.className = "col-qty";
    tdQty.textContent = p.qty;

    const tdSec = document.createElement("td");
    tdSec.className = "col-sec sec-cell";
    const figSpan = document.createElement("span");
    figSpan.className = "fig";
    figSpan.textContent = fName(fig) || sName(sec);
    figSpan.title = fig.name || sec.name;
    const chSpan = document.createElement("span");
    chSpan.className = "chapter";
    chSpan.textContent = sec.code + " · " + cName(chap);
    tdSec.appendChild(figSpan);
    tdSec.appendChild(chSpan);

    const tdNotes = document.createElement("td");
    tdNotes.className = "col-notes";
    const noteStr = pNotes(p) || "";
    if (noteStr) {
      const notesDiv = document.createElement("div");
      notesDiv.className = "notes";
      notesDiv.title = noteStr;
      notesDiv.appendChild(notesFragment(noteStr));
      tdNotes.appendChild(notesDiv);
    }

    const tdPage = document.createElement("td");
    tdPage.className = "col-page";
    const pageWrap = document.createElement("span");
    pageWrap.className = "page-wrap";
    const pageSpan = document.createElement("span");
    pageSpan.textContent = p.page;
    pageWrap.appendChild(pageSpan);
    const diag = getPartDiagram(p);
    if (diag) {
      const dBtn = document.createElement("button");
      dBtn.type = "button";
      dBtn.className = "diag-mini";
      dBtn.title = "Открыть схему " + diag.code;
      dBtn.setAttribute("aria-label", "Открыть схему " + diag.code);
      dBtn.textContent = "◫";
      dBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openLightbox([makePartDiagramItem(p)], 0, p);
      });
      pageWrap.appendChild(dBtn);
    }
    tdPage.appendChild(pageWrap);

    tr.append(tdKey, tdPn, tdName, tdQty, tdSec, tdNotes, tdPage);

    tr.addEventListener("click", () => openDetail(idx));
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openDetail(idx);
      }
    });
    return tr;
  }

  function renderActiveFilters() {
    activeFiltersEl.textContent = "";
    const chips = [];

    if (state.q) {
      chips.push({ label: "Поиск", value: state.q, clear: () => { state.q = ""; searchEl.value = ""; } });
    }
    if (state.chapter) {
      const c = chapByCode[state.chapter];
      chips.push({
        label: "Раздел",
        value: c ? cName(c) : state.chapter,
        clear: () => { state.chapter = ""; chapterEl.value = ""; fillSections(); },
      });
    }
    if (state.section) {
      const s = secByCode[state.section];
      chips.push({
        label: "Узел",
        value: s ? sName(s) : state.section,
        clear: () => { state.section = ""; sectionEl.value = ""; },
      });
    }

    if (state.boom) {
      const v = varById[state.boom];
      chips.push({ label: "Стрела", value: vShort(v), clear: () => { state.boom = ""; saveCfg(); } });
    }
    if (state.rotor) {
      const v = varById[state.rotor];
      chips.push({ label: "Ротор", value: vShort(v), clear: () => { state.rotor = ""; saveCfg(); } });
    }
    if (state.grapple) {
      const v = varById[state.grapple];
      chips.push({ label: "Захват", value: vShort(v), clear: () => { state.grapple = ""; saveCfg(); } });
    }

    for (const chip of chips) {
      const el = document.createElement("span");
      el.className = "chip";
      const l = document.createElement("span");
      l.textContent = chip.label + ": ";
      const v = document.createElement("b");
      v.textContent = chip.value;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "✕";
      btn.title = "Убрать фильтр";
      btn.addEventListener("click", () => { chip.clear(); applyFilters(); });
      el.append(l, v, btn);
      activeFiltersEl.appendChild(el);
    }
  }

  /* ---------- configuration panel ---------- */
  function makeCfgChip(v, host, interactive) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cfg-chip" + (v.kind === "base" ? " is-base" : "");
    b.dataset.id = v.id;
    b.textContent = vShort(v);
    b.title = [vLabel(v), vDesc(v)].filter(Boolean).join(" — ")
      + (v.kind === "base" ? (isRu() ? " — есть на всех комплектациях" : " — present on every configuration") : "");
    if (interactive) b.addEventListener("click", () => toggleVariant(v));
    else b.setAttribute("aria-disabled", "true");
    host.appendChild(b);
  }

  function buildConfigChips() {
    boomChipsEl.textContent = "";
    rotorChipsEl.textContent = "";
    grappleChipsEl.textContent = "";
    boomVars.forEach((v) => makeCfgChip(v, boomChipsEl, true));
    baseVars.forEach((v) => makeCfgChip(v, boomChipsEl, false));
    rotorVars.forEach((v) => makeCfgChip(v, rotorChipsEl, true));
    grappleVars.forEach((v) => makeCfgChip(v, grappleChipsEl, true));
  }

  function toggleVariant(v) {
    const key = v.kind === "rotor" ? "rotor" : v.kind === "grapple" ? "grapple" : "boom";
    const on = state[key] !== v.id;
    state[key] = on ? v.id : "";
    saveCfg();
    toast(on ? vLabel(v) : (isRu() ? "Снято: " : "Cleared: ") + vShort(v));
    applyFilters();
  }

  let cfgPopLang = null;

  function closeCfgPops() {
    for (const g of cfgGroups) {
      g.pop.hidden = true;
      g.btn.classList.remove("is-open");
      g.btn.setAttribute("aria-expanded", "false");
    }
  }

  function renderCfgPops() {
    if (cfgPopLang === state.lang) return;
    cfgPopLang = state.lang;
    for (const g of cfgGroups) {
      g.pop.textContent = "";
      for (const v of g.vars) {
        const item = document.createElement("div");
        item.className = "cfg-pop-item";
        const name = document.createElement("b");
        name.textContent = vShort(v);
        const txt = document.createElement("span");
        txt.textContent = vDesc(v);
        item.append(name, txt);
        g.pop.appendChild(item);
      }
      g.btn.title = `${isRu() ? "Чем отличаются" : "How they differ"}: ${g.vars.map(vShort).join(", ")}`;
      g.btn.setAttribute("aria-label", g.btn.title);
    }
  }

  function syncConfigToggle() {
    configPanelEl.classList.toggle("collapsed", !state.configOpen);
    toggleConfigBtn.textContent = state.configOpen
      ? (isRu() ? "Свернуть" : "Collapse")
      : (isRu() ? "Развернуть" : "Expand");
    toggleConfigBtn.setAttribute("aria-expanded", String(state.configOpen));
  }

  function renderConfig() {
    syncConfigToggle();
    for (const el of document.querySelectorAll(".cfg-chip")) {
      const v = varById[el.dataset.id];
      if (!v) continue;
      el.textContent = vShort(v);
      el.title = [vLabel(v), vDesc(v)].filter(Boolean).join(" — ")
        + (v.kind === "base" ? (isRu() ? " — есть на всех комплектациях" : " — present on every configuration") : "");
      el.classList.toggle("is-on", v.id === state.boom || v.id === state.rotor || v.id === state.grapple);
    }

    renderCfgPops();

    const bv = selBoom();
    const rv = selRotor();
    const gv = selGrapple();
    if (bv || rv || gv) {
      const marks = [];
      if (bv) marks.push(`<span class="mark">${escHtml(vShort(bv))}</span>`);
      if (rv) marks.push(`<span class="mark">${escHtml(vShort(rv))}</span>`);
      if (gv) marks.push(`<span class="mark">${escHtml(vShort(gv))}</span>`);
      configSummaryEl.innerHTML = marks.join("");
    } else {
      configSummaryEl.innerHTML = `<span class="hint-txt">${
        isRu()
          ? "Отметьте нужные варианты — позиции будут помечены в таблице и схемах"
          : "Pick the options you need — matching rows will be marked"
      }</span>`;
    }
    cfgOnlyEl.checked = state.cfgOnly;
  }

  /* ---------- diagrams & lightbox ---------- */
  function getPartDiagram(p) {
    if (!p) return null;
    if (diagByPage[p.page]) return diagByPage[p.page];
    const fig = figById[p.fig];
    if (fig && fig.diagrams && fig.diagrams.length) {
      const d = fig.diagrams[0];
      return { img: d.img, code: d.code, figId: fig.id, section: fig.section, pages: d.pages };
    }
    return null;
  }

  function makePartDiagramItem(p) {
    const d = getPartDiagram(p);
    if (!d) return null;
    const fig = figById[p.fig] || {};
    const sec = secByCode[p.sec] || {};
    const chap = chapByCode[sec.chapter] || {};
    return {
      img: d.img,
      code: d.code,
      title: fName(fig) || sName(sec) || d.code,
      sub: `${sec.code || ""} · ${sName(sec)}${chap.code ? " · " + cName(chap) : ""}`,
      kicker: `Схема ${d.code}`,
      filterPage: (d.pages && d.pages[0]) || p.page,
      count: partCountByImg.get(d.img) || 0,
      isOverview: false,
    };
  }

  function syncDiagramsToggle() {
    diagramsPanelEl.classList.toggle("collapsed", !state.diagramsOpen);
    toggleDiagramsBtn.setAttribute("aria-expanded", String(state.diagramsOpen));
    toggleDiagramsBtn.textContent = state.diagramsOpen ? "Свернуть" : "Развернуть";
  }

  function buildDiagramsGallery() {
    const items = [];
    const seen = new Set();

    // Case 0: configuration selected (boom / rotator / grapple) -> diagrams of that variant
    const bv = selBoom();
    const rv = selRotor();
    const gv = selGrapple();
    if ((bv || rv || gv) && !state.q) {
      const wanted = [bv, rv, gv].filter(Boolean);
      const hitIds = new Set();
      const collect = (useSection) => {
        const out = [];
        const seenLocal = new Set();
        for (const fig of figures) {
          const ids = figVariantIds(fig);
          const matched = ids.filter((id) => (bv && id === bv.id) || (rv && id === rv.id) || (gv && id === gv.id));
          if (!matched.length) continue;
          if (useSection && state.section && fig.section !== state.section) continue;
          matched.forEach((id) => hitIds.add(id));
          const sec = secByCode[fig.section] || {};
          for (const d of (fig.diagrams || [])) {
            if (seenLocal.has(d.img)) continue;
            seenLocal.add(d.img);
            out.push({
              img: d.img,
              code: d.code,
              title: fName(fig) || sName(sec),
              sub: `${sec.code || ""} · ${sName(sec)}`,
              kicker: `Схема ${d.code} · ${sec.code || ""}`,
              filterPage: d.pages && d.pages[0],
              count: partCountByImg.get(d.img) || 0,
              isOverview: false,
            });
          }
        }
        return out;
      };

      let list = collect(true);
      if (!list.length && state.section) { hitIds.clear(); list = collect(false); }

      const shown = wanted.filter((v) => hitIds.has(v.id));
      return {
        badge: isRu() ? "Комплектация" : "Configuration",
        title: (shown.length ? shown : wanted).map(vShort).join(" + "),
        sub: isRu() ? `схем: ${list.length}` : `diagrams: ${list.length}`,
        gridMode: list.length === 1 ? "single" : "",
        items: list,
      };
    }

    // Case 1: Default overview (no chapter, no section, no search)
    if (!state.chapter && !state.section && !state.q) {
      const primary = meta.primaryDiagrams || [];
      primary.forEach((d, idx) => {
        items.push({
          img: d.img,
          code: d.code,
          title: `Общий обзор машины (лист ${idx + 1} из ${primary.length})`,
          sub: `${meta.machineShort || meta.machine} · Primary Pictorial Index`,
          kicker: `Обзорная схема ${d.code}`,
          isOverview: true,
        });
      });
      return {
        badge: "Обзор",
        title: "Обзорные схемы машины",
        sub: "Выберите раздел или узел в фильтрах, чтобы увидеть его схемы",
        gridMode: "compact",
        items,
      };
    }

    // Case 2: Chapter selected (without section or search) -> chapter pictorial + all figures in chapter
    if (state.chapter && !state.section && !state.q) {
      const chap = chapByCode[state.chapter] || {};
      const chDiags = chap.diagrams || [];
      chDiags.forEach((d, idx) => {
        seen.add(d.img);
        items.push({
          img: d.img,
          code: d.code,
          title: chDiags.length > 1
            ? `Обзорная схема раздела ${chap.code} (лист ${idx + 1}/${chDiags.length})`
            : `Обзорная схема раздела ${chap.code}`,
          sub: cName(chap),
          kicker: `Обзор раздела ${chap.code} · ${d.code}`,
          isOverview: true,
        });
      });

      let figCount = 0;
      for (const fig of figures) {
        const sec = secByCode[fig.section];
        if (!sec || sec.chapter !== state.chapter) continue;
        for (const d of (fig.diagrams || [])) {
          if (seen.has(d.img)) continue;
          seen.add(d.img);
          figCount++;
          items.push({
            img: d.img,
            code: d.code,
            title: fName(fig) || sName(sec),
            sub: `${sec.code} · ${sName(sec)}`,
            kicker: `Схема ${d.code} · ${sec.code}`,
            filterPage: d.pages && d.pages[0],
            count: partCountByImg.get(d.img) || 0,
            isOverview: false,
          });
        }
      }

      const subParts = [];
      if (chDiags.length) subParts.push(`обзорных: ${chDiags.length}`);
      subParts.push(`схем узлов: ${figCount}`);
      return {
        badge: `Раздел ${chap.code || state.chapter}`,
        title: cName(chap) || `Раздел ${state.chapter}`,
        sub: subParts.join(" · "),
        gridMode: items.length === 1 ? "single" : "",
        items,
      };
    }

    // Case 3: Section selected or search query active -> diagrams matching filtered rows
    const matchCounts = new Map();
    const ordered = [];
    for (const idx of state.filtered) {
      const p = parts[idx];
      const d = getPartDiagram(p);
      if (!d) continue;
      matchCounts.set(d.img, (matchCounts.get(d.img) || 0) + 1);
      if (!seen.has(d.img)) {
        seen.add(d.img);
        ordered.push({ p, d });
      }
    }

    const MAX_QUERY_DIAGS = 12;
    const totalFound = ordered.length;
    const slice = ordered.slice(0, MAX_QUERY_DIAGS);
    for (const { p, d } of slice) {
      const fig = figById[p.fig] || {};
      const sec = secByCode[p.sec] || {};
      const chap = chapByCode[sec.chapter] || {};
      items.push({
        img: d.img,
        code: d.code,
        title: fName(fig) || sName(sec) || d.code,
        sub: `${sec.code || ""} · ${sName(sec)}${chap.code ? " · " + cName(chap) : ""}`,
        kicker: `Схема ${d.code} · ${sec.code || ""}`,
        filterPage: (d.pages && d.pages[0]) || p.page,
        count: matchCounts.get(d.img) || 0,
        isOverview: false,
      });
    }

    if (state.section && !state.q) {
      const sec = secByCode[state.section] || {};
      return {
        badge: `Узел ${sec.code || state.section}`,
        title: sName(sec) || `Узел ${state.section}`,
        sub: `Схем: ${totalFound}`,
        gridMode: items.length === 1 ? "single" : "",
        items,
      };
    }

    return {
      badge: "По выборке",
      title: totalFound === 1 ? items[0].title : "Схемы по результатам поиска",
      sub: totalFound > MAX_QUERY_DIAGS
        ? `Показаны первые ${MAX_QUERY_DIAGS} из ${totalFound} схем — уточните узел или запрос`
        : `Найдено схем: ${totalFound}`,
      gridMode: items.length === 1 ? "single" : "",
      items,
    };
  }

  function renderDiagrams() {
    const { badge, title, sub, gridMode, items } = buildDiagramsGallery();
    if (!items.length) {
      diagramsPanelEl.hidden = true;
      diagramsGridEl.textContent = "";
      return;
    }

    diagramsPanelEl.hidden = false;
    diagramsBadgeEl.textContent = badge;
    diagramsTitleEl.textContent = title;
    diagramsSubEl.textContent = sub;
    syncDiagramsToggle();

    diagramsGridEl.className = "diagrams-grid" + (gridMode ? " " + gridMode : "");
    diagramsGridEl.textContent = "";

    const frag = document.createDocumentFragment();
    items.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = "diag-card" + (item.isOverview ? " is-overview" : "");

      const thumb = document.createElement("button");
      thumb.type = "button";
      thumb.className = "diag-thumb";
      thumb.title = "Увеличить схему " + item.code;
      thumb.addEventListener("click", () => openLightbox(items, idx, null));

      const img = document.createElement("img");
      img.src = "diagrams/" + item.img;
      img.alt = item.title;
      img.loading = "lazy";
      thumb.appendChild(img);

      const codePill = document.createElement("span");
      codePill.className = "diag-code-pill";
      codePill.textContent = item.code;
      thumb.appendChild(codePill);

      if (item.isOverview) {
        const ovPill = document.createElement("span");
        ovPill.className = "diag-overview-pill";
        ovPill.textContent = "Обзор";
        thumb.appendChild(ovPill);
      }

      const metaDiv = document.createElement("div");
      metaDiv.className = "diag-meta";

      const nameDiv = document.createElement("div");
      nameDiv.className = "diag-name";
      nameDiv.textContent = item.title;
      nameDiv.title = item.title;
      metaDiv.appendChild(nameDiv);

      const secDiv = document.createElement("div");
      secDiv.className = "diag-sec";
      secDiv.textContent = item.sub;
      secDiv.title = item.sub;
      metaDiv.appendChild(secDiv);

      const actionsDiv = document.createElement("div");
      actionsDiv.className = "diag-actions";

      if (item.filterPage && !(state.q && normalize(state.q) === normalize(item.filterPage))) {
        const filterBtn = document.createElement("button");
        filterBtn.type = "button";
        filterBtn.className = "diag-link";
        filterBtn.textContent = item.count ? `Детали (${item.count})` : "Показать детали";
        filterBtn.title = "Показать только позиции со страницы " + item.filterPage;
        filterBtn.addEventListener("click", () => goToPage(item.filterPage));
        actionsDiv.appendChild(filterBtn);
      } else {
        const zoomTxt = document.createElement("span");
        zoomTxt.className = "diag-zoom-txt";
        zoomTxt.textContent = item.count ? `Позиций: ${item.count}` : "Нажмите на схему";
        actionsDiv.appendChild(zoomTxt);
      }

      const openLink = document.createElement("button");
      openLink.type = "button";
      openLink.className = "diag-link";
      openLink.textContent = "⤢ Открыть";
      openLink.addEventListener("click", () => openLightbox(items, idx, null));
      actionsDiv.appendChild(openLink);

      metaDiv.appendChild(actionsDiv);
      card.append(thumb, metaDiv);
      frag.appendChild(card);
    });
    diagramsGridEl.appendChild(frag);
  }

  /* ---------- lightbox (zoom & pan) ---------- */
  const lb = {
    items: [],
    index: 0,
    part: null,
    scale: 1,
    tx: 0,
    ty: 0,
    dragging: false,
    startX: 0,
    startY: 0,
  };
  const lbStage = $("lbStage");
  const lbCanvas = $("lbCanvas");
  const lbImg = $("lbImg");

  function applyLbTransform() {
    lbImg.style.transform = `translate(${lb.tx}px, ${lb.ty}px) scale(${lb.scale})`;
    $("lbZoomReset").textContent = Math.round(lb.scale * 100) + "%";
  }

  function resetLbZoom() {
    lb.scale = 1;
    lb.tx = 0;
    lb.ty = 0;
    applyLbTransform();
  }

  function zoomLb(factor) {
    const next = Math.min(5, Math.max(1, lb.scale * factor));
    if (next === 1) {
      lb.tx = 0;
      lb.ty = 0;
    }
    lb.scale = next;
    applyLbTransform();
  }

  function renderLightboxItem() {
    const item = lb.items[lb.index];
    if (!item) return;
    $("lbKicker").textContent = item.kicker || `Схема ${item.code}`;
    $("lbTitle").textContent = `${item.code} · ${item.title}`;
    $("lbCaption").textContent = item.sub || "";

    const pill = $("lbPartPill");
    if (lb.part && lb.index === 0) {
      pill.hidden = false;
      const keyTxt = lb.part.k != null ? `Ключ № ${lb.part.k} · ` : "";
      pill.textContent = `${keyTxt}${lb.part.pn || "Без номера"} — ${pName(lb.part)}`;
    } else {
      pill.hidden = true;
    }

    const filterBtn = $("lbFilterBtn");
    if (item.filterPage) {
      filterBtn.hidden = false;
      filterBtn.onclick = () => {
        closeLightbox();
        goToPage(item.filterPage);
      };
    } else {
      filterBtn.hidden = true;
    }

    const multi = lb.items.length > 1;
    $("lbPrev").hidden = !multi || lb.index === 0;
    $("lbNext").hidden = !multi || lb.index >= lb.items.length - 1;

    lbImg.src = "diagrams/" + item.img;
    lbImg.alt = item.title;
    resetLbZoom();
  }

  function openLightbox(items, index, partContext) {
    const valid = (items || []).filter(Boolean);
    if (!valid.length) return;
    lb.items = valid;
    lb.index = Math.max(0, Math.min(index || 0, valid.length - 1));
    lb.part = partContext || null;
    renderLightboxItem();
    if (typeof lightboxEl.showModal === "function") lightboxEl.showModal();
    else lightboxEl.setAttribute("open", "");
  }

  function closeLightbox() {
    if (lightboxEl.open) lightboxEl.close();
    else lightboxEl.removeAttribute("open");
  }

  function stepLightbox(delta) {
    const next = lb.index + delta;
    if (next < 0 || next >= lb.items.length) return;
    lb.index = next;
    lb.part = null;
    renderLightboxItem();
  }

  /* ---------- detail dialog ---------- */
  function openDetail(idx) {
    const p = parts[idx];
    const sec = secByCode[p.sec] || {};
    const fig = figById[p.fig] || {};
    const chap = chapByCode[sec.chapter] || {};

    $("detailTitle").textContent = p.pn || "Без номера";
    $("detailName").textContent = pName(p);
    const origEl = $("detailOrig");
    origEl.textContent =
      p.nameRu && p.nameRu !== p.name
        ? (isRu() ? "Оригинал: " : "Русский: ") + otherName(p)
        : "";

    const diagWrap = $("detailDiagram");
    const diag = getPartDiagram(p);
    if (diag) {
      diagWrap.hidden = false;
      $("detailDiagramLabel").textContent = `Схема ${diag.code} · ${fName(fig) || sName(sec) || ""}`;
      const keyPill = $("detailKeyPill");
      if (p.k != null) {
        keyPill.hidden = false;
        keyPill.textContent = "Ключ на схеме: № " + p.k;
      } else {
        keyPill.hidden = true;
      }
      const dImg = $("detailDiagramImg");
      dImg.src = "diagrams/" + diag.img;
      dImg.alt = `Схема ${diag.code}`;
      $("detailDiagramBtn").onclick = () => openLightbox([makePartDiagramItem(p)], 0, p);
    } else {
      diagWrap.hidden = true;
    }

    const grid = $("detailGrid");
    grid.textContent = "";
    const cells = [
      ["Количество", p.qty],
      ["Ключ на схеме", p.k == null ? "—" : String(p.k)],
      ["Страница каталога", p.page],
      ["Раздел", `${sec.code || ""} · ${cName(chap)}`.trim()],
      ["Узел", sName(sec) || "—"],
      ["Схема / группа", fName(fig) || "—"],
    ];
    const cfgText = partConfigText(p);
    if (cfgText) cells.push([isRu() ? "Комплектация" : "Configuration", cfgText]);
    for (const [k, v] of cells) {
      const cell = document.createElement("div");
      cell.className = "detail-cell";
      const kk = document.createElement("div");
      kk.className = "k";
      kk.textContent = k;
      const vv = document.createElement("div");
      vv.className = "v";
      vv.textContent = v;
      cell.append(kk, vv);
      grid.appendChild(cell);
    }

    const notesWrap = $("detailNotes");
    const notesText = $("detailNotesText");
    const notesOrig = $("detailNotesOrig");
    const note = pNotes(p);
    notesWrap.hidden = !note;
    notesText.textContent = "";
    notesOrig.textContent = "";
    if (note) {
      notesText.appendChild(notesFragment(note));
      const alt = isRu() ? p.notes : p.notesRu;
      if (alt && alt !== note) {
        notesOrig.textContent = (isRu() ? "Оригинал: " : "Русский: ") + alt;
      }
    }

    const uses = p.pn ? (byPn.get(p.pn) || []) : [idx];
    $("usesCount").textContent = nf.format(uses.length);
    const list = $("usesList");
    list.textContent = "";
    uses.forEach((u, n) => {
      const q = parts[u];
      const useSec = secByCode[q.sec] || {};
      const useFig = figById[q.fig] || {};
      const row = document.createElement("button");
      row.type = "button";
      row.className = "use-row";

      const pos = document.createElement("span");
      pos.className = "pos";
      pos.textContent = n + 1;

      const where = document.createElement("span");
      where.className = "where";
      where.textContent = fName(useFig) || sName(useSec) || "—";
      where.title = pName(q);
      const small = document.createElement("small");
      small.textContent = `${useSec.code || ""} · ${cName(chapByCode[useSec.chapter] || {})}` + (q.k != null ? ` · Ключ ${q.k}` : "");
      where.appendChild(small);

      const qty = document.createElement("span");
      qty.className = "qty-badge";
      qty.textContent = "×" + q.qty;

      const pg = document.createElement("span");
      pg.className = "pg";
      pg.textContent = q.page;

      row.append(pos, where, qty, pg);
      row.addEventListener("click", () => {
        closeDetail();
        state.q = q.pn;
        searchEl.value = q.pn;
        state.chapter = "";
        state.section = "";
        chapterEl.value = "";
        fillSections();
        applyFilters();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      list.appendChild(row);
    });

    $("copyDetail").onclick = () => copyText(p.pn);

    if (typeof detailEl.showModal === "function") detailEl.showModal();
    else detailEl.setAttribute("open", "");
  }

  function closeDetail() {
    if (detailEl.open) detailEl.close();
    else detailEl.removeAttribute("open");
  }

  /* ---------- navigation helpers ---------- */
  function goToPage(page) {
    closeDetail();
    state.q = page;
    state.chapter = "";
    state.section = "";
    searchEl.value = page;
    chapterEl.value = "";
    sortEl.value = "page";
    state.sort = "page";
    fillSections();
    applyFilters();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- UI wiring ---------- */
  function fillChapters() {
    chapterEl.textContent = "";
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "Все разделы";
    chapterEl.appendChild(all);
    for (const c of chapters) {
      const o = document.createElement("option");
      o.value = c.code;
      o.textContent = `${c.code} · ${cName(c)}`;
      chapterEl.appendChild(o);
    }
    chapterEl.value = state.chapter || "";
  }

  function fillSections() {
    const current = state.section;
    sectionEl.textContent = "";
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "Все узлы";
    sectionEl.appendChild(all);

    const list = sections
      .filter((s) => !state.chapter || s.chapter === state.chapter)
      .sort((a, b) => sName(a).localeCompare(sName(b), state.lang));

    for (const s of list) {
      const o = document.createElement("option");
      o.value = s.code;
      o.textContent = `${s.code} · ${sName(s)}`;
      sectionEl.appendChild(o);
    }
    if (current && list.some((s) => s.code === current)) sectionEl.value = current;
    else state.section = "";
  }

  function syncHash() {
    const params = new URLSearchParams();
    if (state.q) params.set("q", state.q);
    if (state.chapter) params.set("ch", state.chapter);
    if (state.section) params.set("sec", state.section);
    if (state.sort !== "catalog") params.set("sort", state.sort);
    if (state.boom) params.set("boom", state.boom);
    if (state.rotor) params.set("rotor", state.rotor);
    if (state.grapple) params.set("grp", state.grapple);
    if (state.cfgOnly) params.set("cfg", "1");
    const h = params.toString();
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }

  function readHash() {
    const params = new URLSearchParams(location.hash.replace(/^#/, ""));
    state.q = params.get("q") || "";
    state.chapter = params.get("ch") || "";
    state.section = params.get("sec") || "";
    state.sort = params.get("sort") || "catalog";
    if (params.has("boom")) state.boom = params.get("boom") || "";
    if (params.has("rotor")) state.rotor = params.get("rotor") || "";
    if (params.has("grp")) state.grapple = params.get("grp") || "";
    if (params.has("cfg")) state.cfgOnly = params.get("cfg") === "1";
    if (state.boom && !varById[state.boom]) state.boom = "";
    if (state.rotor && !varById[state.rotor]) state.rotor = "";
    if (state.grapple && !varById[state.grapple]) state.grapple = "";
    saveCfg();
    searchEl.value = state.q;
    chapterEl.value = state.chapter;
    sortEl.value = state.sort;
  }

  function resetAll() {
    state.q = "";
    state.chapter = "";
    state.section = "";
    state.sort = "catalog";
    state.limit = CHUNK;
    searchEl.value = "";
    chapterEl.value = "";
    sortEl.value = "catalog";
    fillSections();
    applyFilters();
    searchEl.focus();
  }

  function exportCsv() {
    const list = state.filtered.length ? state.filtered : [];
    if (!list.length) { toast("Нет данных для экспорта"); return; }
    const head = ["Номер детали", "Наименование (RU)", "Наименование (EN)", "Кол-во", "Ключ", "Раздел", "Глава", "Страница", "Комплектация", "Примечание"];
    const lines = [head.join(";")];
    for (const idx of list) {
      const p = parts[idx];
      const sec = secByCode[p.sec] || {};
      const chap = chapByCode[sec.chapter] || {};
      const row = [
        p.pn, p.nameRu || p.name, p.name, p.qty, p.k == null ? "" : p.k,
        sName(sec), cName(chap), p.page, partConfigText(p), pNotes(p),
      ].map((v) => {
        const s = String(v).replace(/"/g, '""');
        return /[;"\n]/.test(s) ? `"${s}"` : s;
      });
      lines.push(row.join(";"));
    }
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `1110D_parts_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Экспортировано строк: " + nf.format(list.length));
  }

  /* ---------- events ---------- */
  let searchTimer = null;
  searchEl.addEventListener("input", () => {
    state.q = searchEl.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 120);
  });

  clearSearchEl.addEventListener("click", () => {
    state.q = "";
    searchEl.value = "";
    applyFilters();
    searchEl.focus();
  });

  chapterEl.addEventListener("change", () => {
    state.chapter = chapterEl.value;
    state.section = "";
    fillSections();
    applyFilters();
  });

  sectionEl.addEventListener("change", () => {
    state.section = sectionEl.value;
    applyFilters();
  });

  sortEl.addEventListener("change", () => {
    state.sort = sortEl.value;
    applyFilters();
  });

  $("resetBtn").addEventListener("click", resetAll);
  $("emptyReset").addEventListener("click", resetAll);
  $("exportBtn").addEventListener("click", exportCsv);

  moreBtn.addEventListener("click", () => {
    state.limit += CHUNK;
    render(false);
  });

  $("closeDetail").addEventListener("click", closeDetail);
  detailEl.addEventListener("click", (e) => {
    if (e.target === detailEl) closeDetail();
  });

  toggleDiagramsBtn.addEventListener("click", () => {
    state.diagramsOpen = !state.diagramsOpen;
    localStorage.setItem("jd-diagrams-open", state.diagramsOpen ? "1" : "0");
    syncDiagramsToggle();
  });

  cfgOnlyEl.addEventListener("change", () => {
    state.cfgOnly = cfgOnlyEl.checked;
    saveCfg();
    applyFilters();
  });

  toggleConfigBtn.addEventListener("click", () => {
    state.configOpen = !state.configOpen;
    localStorage.setItem("jd-config-open", state.configOpen ? "1" : "0");
    if (!state.configOpen) closeCfgPops();
    syncConfigToggle();
  });

  for (const g of cfgGroups) {
    g.btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = g.pop.hidden;
      closeCfgPops();
      if (willOpen) {
        g.pop.hidden = false;
        g.btn.classList.add("is-open");
        g.btn.setAttribute("aria-expanded", "true");
      }
    });
    g.pop.addEventListener("click", (e) => e.stopPropagation());
  }

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".config-panel")) closeCfgPops();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeCfgPops();
  });

  $("configReset").addEventListener("click", () => {
    state.boom = "";
    state.rotor = "";
    state.grapple = "";
    state.cfgOnly = false;
    closeCfgPops();
    saveCfg();
    toast(isRu() ? "Комплектация сброшена" : "Configuration cleared");
    applyFilters();
  });

  $("lbClose").addEventListener("click", closeLightbox);
  $("lbZoomIn").addEventListener("click", () => zoomLb(1.35));
  $("lbZoomOut").addEventListener("click", () => zoomLb(1 / 1.35));
  $("lbZoomReset").addEventListener("click", resetLbZoom);
  $("lbPrev").addEventListener("click", () => stepLightbox(-1));
  $("lbNext").addEventListener("click", () => stepLightbox(1));

  lightboxEl.addEventListener("click", (e) => {
    if (e.target === lightboxEl) closeLightbox();
  });

  lbStage.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomLb(e.deltaY < 0 ? 1.18 : 1 / 1.18);
  }, { passive: false });

  lbCanvas.addEventListener("dblclick", () => {
    if (lb.scale > 1.05) resetLbZoom();
    else zoomLb(2);
  });

  lbCanvas.addEventListener("pointerdown", (e) => {
    if (lb.scale <= 1.01) return;
    lb.dragging = true;
    lb.startX = e.clientX - lb.tx;
    lb.startY = e.clientY - lb.ty;
    lbCanvas.classList.add("dragging");
    lbCanvas.setPointerCapture(e.pointerId);
  });

  lbCanvas.addEventListener("pointermove", (e) => {
    if (!lb.dragging) return;
    lb.tx = e.clientX - lb.startX;
    lb.ty = e.clientY - lb.startY;
    applyLbTransform();
  });

  const stopLbDrag = () => {
    lb.dragging = false;
    lbCanvas.classList.remove("dragging");
  };
  lbCanvas.addEventListener("pointerup", stopLbDrag);
  lbCanvas.addEventListener("pointercancel", stopLbDrag);

  document.addEventListener("keydown", (e) => {
    if (lightboxEl.open) {
      if (e.key === "ArrowLeft") { e.preventDefault(); stepLightbox(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); stepLightbox(1); }
      else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomLb(1.25); }
      else if (e.key === "-") { e.preventDefault(); zoomLb(1 / 1.25); }
      else if (e.key === "0") { e.preventDefault(); resetLbZoom(); }
      else if (e.key === "Escape") { closeLightbox(); }
      return;
    }
    if (e.key === "Escape") {
      if (detailEl.open) closeDetail();
      else if (document.activeElement === searchEl) searchEl.blur();
    }
    if (e.key === "/" && document.activeElement !== searchEl) {
      const tag = (document.activeElement || {}).tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      e.preventDefault();
      searchEl.focus();
      searchEl.select();
    }
  });

  /* ---------- theme ---------- */
  const themeBtn = $("themeBtn");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  function syncThemeColor() {
    if (!themeMeta) return;
    themeMeta.setAttribute(
      "content",
      document.documentElement.dataset.theme === "light" ? "#eef2ea" : "#0d120e"
    );
  }

  const savedTheme = localStorage.getItem("jd-theme");
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  syncThemeColor();
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("jd-theme", next);
    syncThemeColor();
  });

  /* ---------- language ---------- */
  const langBtn = $("langBtn");
  function updateLangBtn() {
    langBtn.textContent = isRu() ? "RU" : "EN";
    langBtn.title = isRu()
      ? "Названия деталей по-русски (нажмите для English)"
      : "Part names in English (нажмите для русского)";
    langBtn.setAttribute("aria-label", langBtn.title);
    installBtn.textContent = isRu() ? "Установить" : "Install";
  }
  langBtn.addEventListener("click", () => {
    state.lang = isRu() ? "en" : "ru";
    localStorage.setItem("jd-lang", state.lang);
    updateLangBtn();
    closeDetail();
    fillChapters();
    fillSections();
    applyFilters();
  });

  /* ---------- PWA: install prompt & service worker ---------- */
  const installBtn = $("installBtn");
  const canServe = /^https?:$/.test(location.protocol);
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let installPrompt = null;

  window.addEventListener("beforeinstallprompt", (e) => {
    if (isStandalone()) return;
    e.preventDefault();
    installPrompt = e;
    installBtn.hidden = false;
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    installBtn.hidden = true;
    toast(isRu() ? "Приложение установлено" : "App installed");
  });

  installBtn.addEventListener("click", async () => {
    if (!installPrompt) {
      toast(isIos()
        ? (isRu() ? "Safari: «Поделиться» → «На экран „Домой“»" : "Safari: Share → Add to Home Screen")
        : (isRu() ? "Меню браузера → «Установить приложение»" : "Browser menu → Install app"));
      return;
    }
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch (e) { /* ignore */ }
    installPrompt = null;
    installBtn.hidden = true;
  });

  if (canServe && !isStandalone() && (isIos || "onbeforeinstallprompt" in window)) {
    if (isIos) installBtn.hidden = false;
  }

  if (canServe && "serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }

  /* ---------- init ---------- */
  function init() {
    $("stats").innerHTML = `
      <div class="stat"><b>${nf.format(meta.parts)}</b><span>позиций</span></div>
      <div class="stat"><b>${nf.format(meta.uniqueParts)}</b><span>артикулов</span></div>
      <div class="stat"><b>${nf.format(meta.sections)}</b><span>узлов</span></div>
      <div class="stat"><b>${nf.format(meta.diagrams || 0)}</b><span>схем</span></div>
      <div class="stat"><b>${nf.format(meta.pdfPages)}</b><span>стр. PDF</span></div>`;

    updateLangBtn();
    readHash();
    fillChapters();
    fillSections();
    buildConfigChips();
    applyFilters();
  }

  init();
})();
