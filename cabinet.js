(() => {
  "use strict";

  /* ---------- constants & helpers ---------- */
  const DB_KEY = "jd-cabinet-v1";
  const THEME_KEY = "jd-theme";
  const ROLE_KEY = "jd-cab-role";
  const WORKER_KEY = "jd-cab-worker";
  const TABS = ["dashboard", "journal", "employees", "settings"];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC_MAP[c]);

  const num = (v, fallback = 0) => {
    const n = Number(String(v ?? "").replace(",", "."));
    return Number.isFinite(n) ? n : fallback;
  };

  const nfMoney = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const nfVol = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const nfInt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

  const money = (n) => `${nfMoney.format(Number(n) || 0)} ₽`;
  const volume = (n) => `${nfVol.format(Number(n) || 0)} м³`;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  const pad = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayIso = () => isoDate(new Date());

  function monthBounds(offset = 0) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
    return [isoDate(start), isoDate(end)];
  }

  function yearBounds() {
    const y = new Date().getFullYear();
    return [`${y}-01-01`, `${y}-12-31`];
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const [y, m, d] = String(iso).split("-");
    return y && m && d ? `${d}.${m}.${y}` : String(iso);
  }

  function uid() {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
      }
    } catch (e) {}
    return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }

  function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  /* ---------- data ---------- */
  function defaultWorkTypes() {
    return [
      { id: "wt-valka", name: "Валка", unit: "м³", price: 0 },
      { id: "wt-trelevka", name: "Трелёвка", unit: "м³", price: 0 },
      { id: "wt-pogruzka", name: "Погрузка", unit: "м³", price: 0 },
      { id: "wt-remont", name: "Ремонт", unit: "час", price: 0 },
      { id: "wt-prochee", name: "Прочие работы", unit: "шт", price: 0 },
    ];
  }

  function defaultDb() {
    return {
      version: 1,
      settings: { defaultRate: 75, masterPin: "" },
      employees: [],
      objects: [],
      workTypes: defaultWorkTypes(),
      entries: [],
    };
  }

  function normalizeEntry(e, baseRate) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || "")) ? e.date : todayIso();
    const createdAt = e.createdAt || new Date().toISOString();
    return {
      id: e.id || uid(),
      date,
      employeeId: String(e.employeeId || ""),
      objectId: String(e.objectId || ""),
      volume: num(e.volume, 0),
      rate: num(e.rate, baseRate),
      works: Array.isArray(e.works)
        ? e.works
            .filter(Boolean)
            .map((w) => ({
              typeId: String(w.typeId || ""),
              qty: num(w.qty, 0),
              price: num(w.price, 0),
            }))
            .filter((w) => w.typeId)
        : [],
      note: String(e.note || ""),
      createdAt,
      updatedAt: e.updatedAt || createdAt,
    };
  }

  function normalizeDb(raw) {
    const base = defaultDb();
    if (!raw || typeof raw !== "object") return base;
    const settings = Object.assign({}, base.settings, raw.settings || {});
    settings.defaultRate = num(settings.defaultRate, base.settings.defaultRate);
    settings.masterPin = String(settings.masterPin || "");
    return {
      version: 1,
      settings,
      employees: Array.isArray(raw.employees)
        ? raw.employees.filter(Boolean).map((e) => ({
            id: e.id || uid(),
            name: String(e.name || ""),
            role: String(e.role || ""),
            rate: num(e.rate, settings.defaultRate),
            active: e.active !== false,
          }))
        : [],
      objects: Array.isArray(raw.objects)
        ? raw.objects.filter(Boolean).map((o) => ({
            id: o.id || uid(),
            name: String(o.name || ""),
            note: String(o.note || ""),
          }))
        : [],
      workTypes: Array.isArray(raw.workTypes)
        ? raw.workTypes.filter(Boolean).map((t) => ({
            id: t.id || uid(),
            name: String(t.name || ""),
            unit: String(t.unit || "шт"),
            price: num(t.price, 0),
          }))
        : base.workTypes,
      entries: Array.isArray(raw.entries)
        ? raw.entries.filter(Boolean).map((e) => normalizeEntry(e, settings.defaultRate))
        : [],
    };
  }

  function loadDb() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (!raw) return defaultDb();
      return normalizeDb(JSON.parse(raw));
    } catch (e) {
      return defaultDb();
    }
  }

  let db = loadDb();

  function saveDb() {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
      return true;
    } catch (e) {
      toast("Не удалось сохранить данные: хранилище переполнено или недоступно");
      return false;
    }
  }

  /* ---------- ui state ---------- */
  const ui = {
    tab: "dashboard",
    period: "month",
    from: "",
    to: "",
    employee: "",
    object: "",
    search: "",
    role: "master",
    workerId: "",
  };

  try {
    const role = localStorage.getItem(ROLE_KEY);
    if (role === "worker" || role === "master") ui.role = role;
    ui.workerId = localStorage.getItem(WORKER_KEY) || "";
  } catch (e) {}

  /* ---------- elements ---------- */
  const view = $("#view");
  const nav = $("#nav");
  const modal = $("#modal");
  const rolePill = $("#rolePill");
  const themeBtn = $("#themeBtn");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  let toastTimer = null;
  function toast(msg) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  /* ---------- theme ---------- */
  function syncTheme() {
    const light = document.documentElement.dataset.theme === "light";
    if (themeMeta) themeMeta.setAttribute("content", light ? "#eef2ea" : "#0d120e");
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (e) {}
    syncTheme();
  }

  /* ---------- lookups ---------- */
  const activeEmployees = () => db.employees.filter((e) => e.active !== false);
  const findEmployee = (id) => db.employees.find((e) => e.id === id) || null;
  const findObject = (id) => db.objects.find((o) => o.id === id) || null;
  const findWorkType = (id) => db.workTypes.find((t) => t.id === id) || null;

  const empName = (id) => {
    const e = findEmployee(id);
    return e ? e.name : "Неизвестный сотрудник";
  };
  const objName = (id) => {
    if (!id) return "Без объекта";
    const o = findObject(id);
    return o ? o.name : "Удалённый объект";
  };

  function currentWorker() {
    const e = findEmployee(ui.workerId);
    return e && e.active !== false ? e : null;
  }
  function isWorker() {
    return ui.role === "worker" && !!currentWorker();
  }

  /* ---------- period ---------- */
  function periodRange() {
    switch (ui.period) {
      case "prev":
        return monthBounds(-1);
      case "year":
        return yearBounds();
      case "all":
        return ["0000-01-01", "9999-12-31"];
      case "custom":
        return [ui.from || "0000-01-01", ui.to || "9999-12-31"];
      case "month":
      default:
        return monthBounds(0);
    }
  }

  function periodLabel() {
    switch (ui.period) {
      case "prev":
        return "Прошлый месяц";
      case "year":
        return "Этот год";
      case "all":
        return "Всё время";
      case "custom":
        return ui.from && ui.to ? `${formatDate(ui.from)} — ${formatDate(ui.to)}` : "Свой период";
      case "month":
      default:
        return "Текущий месяц";
    }
  }

  function periodControl() {
    const options = [
      ["month", "Текущий месяц"],
      ["prev", "Прошлый месяц"],
      ["year", "Этот год"],
      ["all", "Всё время"],
      ["custom", "Свой период"],
    ];
    return `<select id="periodSelect" title="Период">${options
      .map(([v, label]) => `<option value="${v}" ${ui.period === v ? "selected" : ""}>${label}</option>`)
      .join("")}</select>${
      ui.period === "custom"
        ? `<input type="date" id="periodFrom" value="${esc(ui.from)}" title="С даты">
           <input type="date" id="periodTo" value="${esc(ui.to)}" title="По дату">`
        : ""
    }`;
  }

  function employeeFilter() {
    const rows = db.employees
      .slice()
      .sort((a, b) => Number(b.active !== false) - Number(a.active !== false) || a.name.localeCompare(b.name, "ru"))
      .map(
        (e) =>
          `<option value="${esc(e.id)}" ${ui.employee === e.id ? "selected" : ""}>${esc(e.name)}${
            e.active === false ? " (неактивен)" : ""
          }</option>`
      )
      .join("");
    return `<select id="empFilter" title="Сотрудник"><option value="">Все сотрудники</option>${rows}</select>`;
  }

  function objectFilter() {
    const rows = db.objects
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "ru"))
      .map(
        (o) => `<option value="${esc(o.id)}" ${ui.object === o.id ? "selected" : ""}>${esc(o.name)}</option>`
      )
      .join("");
    return `<select id="objectFilter" title="Объект"><option value="">Все объекты</option>${rows}</select>`;
  }

  /* ---------- entries ---------- */
  function worksOf(e) {
    return (e.works || []).map((w) => {
      const t = findWorkType(w.typeId);
      return {
        name: t ? t.name : "Работа",
        unit: t ? t.unit : "",
        qty: w.qty,
        price: w.price,
        sum: w.qty * w.price,
      };
    });
  }

  function entryVolumeRevenue(e) {
    return (Number(e.volume) || 0) * (Number(e.rate) || 0);
  }

  function entryWorksRevenue(e) {
    return (e.works || []).reduce((sum, w) => sum + (Number(w.qty) || 0) * (Number(w.price) || 0), 0);
  }

  function entryTotal(e) {
    return entryVolumeRevenue(e) + entryWorksRevenue(e);
  }

  function worksText(e) {
    return worksOf(e)
      .map((w) => `${w.name}: ${nfVol.format(w.qty)} ${w.unit} × ${money(w.price)} = ${money(w.sum)}`)
      .join("; ");
  }

  function byDateDesc(a, b) {
    return (
      String(b.date || "").localeCompare(String(a.date || "")) ||
      String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
    );
  }

  function filteredEntries(opts = {}) {
    let list = db.entries.slice();
    if (isWorker()) {
      const worker = currentWorker();
      list = list.filter((e) => e.employeeId === worker.id);
    } else if (opts.employeeFilter && ui.employee) {
      list = list.filter((e) => e.employeeId === ui.employee);
    }
    if (opts.objectFilter && ui.object) {
      list = list.filter((e) => (e.objectId || "") === ui.object);
    }
    const [from, to] = periodRange();
    list = list.filter((e) => e.date >= from && e.date <= to);
    if (opts.search && ui.search) {
      const q = ui.search.toLowerCase();
      list = list.filter((e) =>
        [empName(e.employeeId), objName(e.objectId), e.note, worksText(e)]
          .join(" ")
          .toLowerCase()
          .includes(q)
      );
    }
    return list;
  }

  function sumEntries(list) {
    const out = { volume: 0, volumeRevenue: 0, worksRevenue: 0, total: 0, count: list.length };
    for (const e of list) {
      out.volume += Number(e.volume) || 0;
      out.volumeRevenue += entryVolumeRevenue(e);
      out.worksRevenue += entryWorksRevenue(e);
      out.total += entryTotal(e);
    }
    return out;
  }

  /* ---------- nav / role ---------- */
  function persistRole() {
    try {
      localStorage.setItem(ROLE_KEY, ui.role);
      localStorage.setItem(WORKER_KEY, ui.workerId || "");
    } catch (e) {}
  }

  function ensureRole() {
    if (ui.role === "worker" && !currentWorker()) {
      ui.role = "master";
      ui.workerId = "";
      persistRole();
    }
    if (!TABS.includes(ui.tab)) ui.tab = "dashboard";
    if (isWorker() && (ui.tab === "employees" || ui.tab === "settings")) ui.tab = "dashboard";
  }

  function setTab(tab) {
    if (!TABS.includes(tab)) return;
    if (isWorker() && (tab === "employees" || tab === "settings")) tab = "dashboard";
    ui.tab = tab;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateHeader() {
    const worker = currentWorker();
    const workerMode = isWorker();
    rolePill.textContent = workerMode ? worker.name : "Мастер";
    rolePill.classList.toggle("worker", workerMode);
    rolePill.title = `Сменить режим (сейчас: ${workerMode ? worker.name : "мастер"})`;

    $$("#nav button").forEach((btn) => {
      const tab = btn.dataset.tab;
      btn.hidden = workerMode && (tab === "employees" || tab === "settings");
      btn.classList.toggle("active", tab === ui.tab);
      if (tab === "dashboard") btn.textContent = workerMode ? "Мой кабинет" : "Обзор";
      if (tab === "journal") btn.textContent = workerMode ? "Мои записи" : "Журнал";
    });
  }

  /* ---------- render ---------- */
  function render() {
    ensureRole();
    updateHeader();
    const html =
      ui.tab === "journal"
        ? viewJournal()
        : ui.tab === "employees"
        ? viewEmployees()
        : ui.tab === "settings"
        ? viewSettings()
        : viewDashboard();
    view.innerHTML = html;
    bindView();
  }

  function bindView() {
    const period = $("#periodSelect", view);
    if (period) {
      period.value = ui.period;
      period.onchange = () => {
        ui.period = period.value;
        if (ui.period === "custom") {
          const [a, b] = monthBounds(0);
          if (!ui.from) ui.from = a;
          if (!ui.to) ui.to = b;
        }
        render();
      };
    }

    const from = $("#periodFrom", view);
    if (from) {
      from.onchange = () => {
        ui.from = from.value;
        render();
      };
    }
    const to = $("#periodTo", view);
    if (to) {
      to.onchange = () => {
        ui.to = to.value;
        render();
      };
    }

    const emp = $("#empFilter", view);
    if (emp) {
      emp.onchange = () => {
        ui.employee = emp.value;
        render();
      };
    }

    const obj = $("#objectFilter", view);
    if (obj) {
      obj.onchange = () => {
        ui.object = obj.value;
        render();
      };
    }

    const search = $("#journalSearch", view);
    if (search) {
      search.value = ui.search;
      let timer = null;
      search.oninput = () => {
        ui.search = search.value;
        clearTimeout(timer);
        timer = setTimeout(() => {
          render();
          const el = $("#journalSearch", view);
          if (el) {
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
          }
        }, 280);
      };
    }

    const file = $("#importFile", view);
    if (file) file.onchange = onImportFile;
  }

  /* ---------- dashboard ---------- */
  function viewDashboard() {
    const workerMode = isWorker();
    const worker = currentWorker();
    const list = filteredEntries();
    const totals = sumEntries(list);
    const title = workerMode ? `Кабинет: ${esc(worker.name)}` : "Обзор";

    if (!db.employees.length) {
      return `<div class="cab-head"><div><h2>${title}</h2><p>Текущий месяц</p></div></div>
        <div class="cab-empty">
          <b>Начните с сотрудников</b>
          Добавьте работника и укажите ставку за куб. Затем вносите объёмы и дополнительные работы.
          <button class="btn" data-action="add-employee">Добавить сотрудника</button>
        </div>
        <div class="settings-grid" style="margin-top:14px">
          <section class="cab-panel">
            <h3>Как это работает</h3>
            <p class="form-hint">Основная выручка: объём леса × ставка (по умолчанию ${money(
              db.settings.defaultRate
            )}/м³). Дополнительные работы добавляются к записи отдельными строками.</p>
          </section>
        </div>`;
    }

    return `<div class="cab-head">
        <div><h2>${title}</h2><p>${esc(periodLabel())} · ${nfInt.format(list.length)} записей</p></div>
        <div class="cab-head-actions">
          ${periodControl()}
          ${workerMode ? "" : `<button class="btn" data-action="add-entry">+ Запись</button>`}
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><span>Объём</span><b>${volume(totals.volume)}</b><small>за выбранный период</small></div>
        <div class="kpi accent"><span>${workerMode ? "Начислено" : "Выручка"}</span><b>${money(
      totals.total
    )}</b><small>${money(totals.volumeRevenue)} за объём + ${money(totals.worksRevenue)} работы</small></div>
        <div class="kpi"><span>Доп. работы</span><b>${money(totals.worksRevenue)}</b><small>сумма по строкам работ</small></div>
        <div class="kpi"><span>Записей</span><b>${nfInt.format(totals.count)}</b><small>${
      workerMode ? "в вашем кабинете" : "за выбранный период"
    }</small></div>
      </div>

      <div class="cab-grid">
        ${
          workerMode
            ? ""
            : `<section class="cab-panel"><h3>По сотрудникам</h3>${byEmployeeHtml(list)}</section>`
        }
        <section class="cab-panel"><h3>По объектам</h3>${byObjectHtml(list)}</section>
      </div>

      <section class="cab-panel">
        <h3>Последние записи</h3>
        ${recentHtml(list)}
      </section>`;
  }

  function byEmployeeHtml(list) {
    if (!list.length) return `<div class="cab-empty">Пока нет записей за выбранный период.</div>`;
    const map = new Map();
    for (const e of list) {
      let row = map.get(e.employeeId);
      if (!row) {
        row = { id: e.employeeId, volume: 0, volumeRevenue: 0, works: 0, total: 0, count: 0 };
        map.set(e.employeeId, row);
      }
      row.volume += Number(e.volume) || 0;
      row.volumeRevenue += entryVolumeRevenue(e);
      row.works += entryWorksRevenue(e);
      row.total += entryTotal(e);
      row.count += 1;
    }
    const rows = [...map.values()].sort((a, b) => b.total - a.total);
    const grand = rows.reduce((s, r) => s + r.total, 0) || 1;
    return `<table class="cab-table">
      <thead><tr><th>Сотрудник</th><th class="num">Объём</th><th class="num">За объём</th><th class="num">Работы</th><th class="num">Итого</th><th class="num">Доля</th></tr></thead>
      <tbody>${rows
        .map(
          (r) => `<tr>
            <td data-label="Сотрудник">${esc(empName(r.id))}</td>
            <td class="num" data-label="Объём">${volume(r.volume)}</td>
            <td class="num" data-label="За объём">${money(r.volumeRevenue)}</td>
            <td class="num" data-label="Работы">${money(r.works)}</td>
            <td class="num total" data-label="Итого">${money(r.total)}</td>
            <td class="num" data-label="Доля">${nfInt.format((r.total / grand) * 100)}%</td>
          </tr>`
        )
        .join("")}</tbody>
    </table>`;
  }

  function byObjectHtml(list) {
    if (!list.length) return `<div class="cab-empty">Пока нет записей за выбранный период.</div>`;
    const map = new Map();
    for (const e of list) {
      const key = e.objectId || "";
      let row = map.get(key);
      if (!row) {
        row = { id: key, volume: 0, total: 0, count: 0 };
        map.set(key, row);
      }
      row.volume += Number(e.volume) || 0;
      row.total += entryTotal(e);
      row.count += 1;
    }
    const rows = [...map.values()].sort((a, b) => b.total - a.total);
    return `<table class="cab-table">
      <thead><tr><th>Объект</th><th class="num">Объём</th><th class="num">Записей</th><th class="num">Итого</th></tr></thead>
      <tbody>${rows
        .map(
          (r) => `<tr>
            <td data-label="Объект">${esc(objName(r.id))}</td>
            <td class="num" data-label="Объём">${volume(r.volume)}</td>
            <td class="num" data-label="Записей">${nfInt.format(r.count)}</td>
            <td class="num total" data-label="Итого">${money(r.total)}</td>
          </tr>`
        )
        .join("")}</tbody>
    </table>`;
  }

  function recentHtml(list) {
    if (!list.length) return `<div class="cab-empty">Записей пока нет. Добавьте первый объём или работу.</div>`;
    const rows = list.slice().sort(byDateDesc).slice(0, 6);
    const workerMode = isWorker();
    return `<table class="cab-table">
      <thead><tr><th>Дата</th>${workerMode ? "" : "<th>Сотрудник</th>"}<th>Объект</th><th class="num">Объём</th><th class="num">Итого</th></tr></thead>
      <tbody>${rows
        .map(
          (e) => `<tr>
            <td data-label="Дата">${formatDate(e.date)}</td>
            ${workerMode ? "" : `<td data-label="Сотрудник">${esc(empName(e.employeeId))}</td>`}
            <td data-label="Объект">${esc(objName(e.objectId))}</td>
            <td class="num" data-label="Объём">${volume(e.volume)}</td>
            <td class="num total" data-label="Итого">${money(entryTotal(e))}</td>
          </tr>`
        )
        .join("")}</tbody>
    </table>`;
  }

  /* ---------- journal ---------- */
  function viewJournal() {
    const workerMode = isWorker();
    const list = filteredEntries({ employeeFilter: true, objectFilter: true, search: true }).sort(byDateDesc);
    const totals = sumEntries(list);
    return `<div class="cab-head">
        <div><h2>${workerMode ? "Мои записи" : "Журнал"}</h2><p>${esc(periodLabel())} · ${nfInt.format(
      list.length
    )} записей</p></div>
        <div class="cab-head-actions">
          ${workerMode ? "" : `<button class="btn" data-action="add-entry">+ Запись</button>`}
        </div>
      </div>

      <div class="cab-toolbar">
        ${periodControl()}
        ${workerMode ? "" : employeeFilter()}
        ${objectFilter()}
        <div class="cab-search"><span aria-hidden="true">⌕</span><input id="journalSearch" type="search" placeholder="Поиск по сотруднику, объекту, работе…" autocomplete="off"></div>
      </div>

      <section class="cab-panel">
        <h3>Записи</h3>
        <p class="panel-sub">Объём: ${volume(totals.volume)} · Итого: ${money(totals.total)}</p>
        ${
          list.length
            ? `<table class="cab-table">
          <thead><tr>
            <th>Дата</th>${workerMode ? "" : "<th>Сотрудник</th>"}<th>Объект</th>
            <th class="num">Объём</th><th class="num">Ставка, ₽/м³</th><th class="num">Работы</th><th class="num">Итого</th>
            <th>Примечание</th>${workerMode ? "" : '<th class="row-actions"></th>'}
          </tr></thead>
          <tbody>${list
            .map((e) => {
              const works = entryWorksRevenue(e);
              const wt = worksText(e);
              return `<tr>
                <td data-label="Дата">${formatDate(e.date)}</td>
                ${workerMode ? "" : `<td data-label="Сотрудник">${esc(empName(e.employeeId))}</td>`}
                <td data-label="Объект">${esc(objName(e.objectId))}</td>
                <td class="num" data-label="Объём">${volume(e.volume)}</td>
                <td class="num" data-label="Ставка">${money(e.rate)}</td>
                <td class="num" data-label="Работы" title="${esc(wt)}">${works ? money(works) : "—"}</td>
                <td class="num total" data-label="Итого">${money(entryTotal(e))}</td>
                <td data-label="Примечание">${esc(e.note || "—")}</td>
                ${
                  workerMode
                    ? ""
                    : `<td class="row-actions" data-label="">
                        <button type="button" data-action="edit-entry" data-id="${esc(e.id)}" title="Изменить" aria-label="Изменить запись">✎</button>
                        <button type="button" class="danger" data-action="delete-entry" data-id="${esc(
                          e.id
                        )}" title="Удалить" aria-label="Удалить запись">✕</button>
                      </td>`
                }
              </tr>`;
            })
            .join("")}</tbody>
        </table>`
            : `<div class="cab-empty">Пока нет записей за выбранный период.${
                workerMode ? "" : '<br><button class="btn" data-action="add-entry">Добавить запись</button>'
              }</div>`
        }
      </section>`;
  }

  /* ---------- employees ---------- */
  function viewEmployees() {
    const [from, to] = monthBounds(0);
    const monthEntries = db.entries.filter((e) => e.date >= from && e.date <= to);
    const totalsByEmp = new Map();
    for (const e of monthEntries) {
      const row = totalsByEmp.get(e.employeeId) || { volume: 0, total: 0, count: 0 };
      row.volume += Number(e.volume) || 0;
      row.total += entryTotal(e);
      row.count += 1;
      totalsByEmp.set(e.employeeId, row);
    }
    const rows = db.employees
      .slice()
      .sort((a, b) => Number(b.active !== false) - Number(a.active !== false) || a.name.localeCompare(b.name, "ru"));

    return `<div class="cab-head">
        <div><h2>Сотрудники</h2><p>${rows.length} человек · ставка по умолчанию ${money(
      db.settings.defaultRate
    )}/м³</p></div>
        <div class="cab-head-actions"><button class="btn" data-action="add-employee">+ Сотрудник</button></div>
      </div>
      <section class="cab-panel">
        <h3>Список</h3>
        ${
          rows.length
            ? `<table class="cab-table">
          <thead><tr><th>Сотрудник</th><th>Должность</th><th class="num">Ставка</th><th class="num">Объём за месяц</th><th class="num">Начислено</th><th>Статус</th><th class="row-actions"></th></tr></thead>
          <tbody>${rows
            .map((e) => {
              const t = totalsByEmp.get(e.id) || { volume: 0, total: 0, count: 0 };
              return `<tr>
                <td data-label="Сотрудник">${esc(e.name)}</td>
                <td data-label="Должность">${esc(e.role || "—")}</td>
                <td class="num" data-label="Ставка">${money(e.rate)}/м³</td>
                <td class="num" data-label="Объём за месяц">${volume(t.volume)}</td>
                <td class="num total" data-label="Начислено">${money(t.total)}</td>
                <td data-label="Статус"><span class="badge ${e.active === false ? "red" : "green"}">${
                  e.active === false ? "неактивен" : "активен"
                }</span></td>
                <td class="row-actions" data-label="">
                  <button type="button" data-action="edit-employee" data-id="${esc(e.id)}" title="Изменить" aria-label="Изменить сотрудника">✎</button>
                </td>
              </tr>`;
            })
            .join("")}</tbody>
        </table>`
            : `<div class="cab-empty">Сотрудников пока нет. Добавьте первого.<br><button class="btn" data-action="add-employee">Добавить сотрудника</button></div>`
        }
      </section>`;
  }

  /* ---------- settings ---------- */
  function viewSettings() {
    const objects = db.objects
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "ru"))
      .map(
        (o) => `<div class="list-row">
          <span class="grow">${esc(o.name)}${
          o.note ? ` <span class="muted">· ${esc(o.note)}</span>` : ""
        }</span>
          <button type="button" data-action="edit-object" data-id="${esc(o.id)}" title="Изменить" aria-label="Изменить объект">✎</button>
          <button type="button" class="danger" data-action="remove-object" data-id="${esc(
            o.id
          )}" title="Удалить" aria-label="Удалить объект">✕</button>
        </div>`
      )
      .join("");

    const workTypes = db.workTypes
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "ru"))
      .map(
        (t) => `<div class="list-row">
          <span class="grow">${esc(t.name)} <span class="muted">· ${esc(t.unit)}</span></span>
          <span class="muted">${money(t.price)}</span>
          <button type="button" data-action="edit-worktype" data-id="${esc(t.id)}" title="Изменить" aria-label="Изменить вид работ">✎</button>
          <button type="button" class="danger" data-action="remove-worktype" data-id="${esc(
            t.id
          )}" title="Удалить" aria-label="Удалить вид работ">✕</button>
        </div>`
      )
      .join("");

    return `<div class="cab-head">
        <div><h2>Настройки</h2><p>Ставки, объекты, работы и резервные копии</p></div>
      </div>
      <div class="settings-grid">
        <section class="cab-panel">
          <h3>Основные</h3>
          <div class="form-row">
            <label>Ставка по умолчанию, ₽/м³<input id="defaultRate" type="number" min="0" step="0.01" value="${esc(
              db.settings.defaultRate
            )}"></label>
            <label>PIN мастера<input id="masterPin" type="password" inputmode="numeric" autocomplete="off" value="${esc(
              db.settings.masterPin
            )}" placeholder="Не задан"></label>
          </div>
          <p class="form-hint">PIN запрашивается при переходе из режима работника в режим мастера. Это локальная защита от случайного входа, а не полноценная безопасность.</p>
          <div class="settings-actions" style="margin-top:10px"><button class="btn" data-action="save-settings">Сохранить</button></div>
        </section>

        <section class="cab-panel">
          <h3>Объекты</h3>
          ${
            objects
              ? `<div class="list-rows">${objects}</div>`
              : `<div class="cab-empty">Объектов пока нет.</div>`
          }
          <button class="btn ghost" type="button" data-action="add-object">+ Добавить объект</button>
        </section>

        <section class="cab-panel">
          <h3>Виды работ</h3>
          <p class="panel-sub">Дополнительные работы к записи: цена подставляется в форму, но её можно изменить.</p>
          ${
            workTypes
              ? `<div class="list-rows">${workTypes}</div>`
              : `<div class="cab-empty">Видов работ пока нет.</div>`
          }
          <button class="btn ghost" type="button" data-action="add-worktype">+ Добавить работу</button>
        </section>

        <section class="cab-panel">
          <h3>Данные</h3>
          <div class="settings-actions">
            <button class="btn ghost" type="button" data-action="export-json">Скачать резервную копию</button>
            <button class="btn ghost" type="button" data-action="export-csv">Экспорт CSV</button>
            <label class="btn ghost file-btn">Загрузить копию<input type="file" id="importFile" accept="application/json,.json"></label>
            <button class="btn ghost" type="button" data-action="reset-data" style="color:var(--danger);border-color:var(--danger)">Очистить всё</button>
          </div>
          <p class="form-hint" style="margin-top:8px">Данные хранятся только на этом устройстве в localStorage. Делайте резервную копию перед сменой телефона или очисткой браузера.</p>
        </section>
      </div>`;
  }

  /* ---------- modals ---------- */
  function openModal({ title, body, submit = "Сохранить", onSubmit, after }) {
    if (modal.open) modal.close();
    modal.innerHTML = `<form id="modalForm" class="cab-form" novalidate>
      <div class="cab-modal-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="icon-btn" data-close aria-label="Закрыть">✕</button>
      </div>
      <div class="cab-modal-body">
        ${body}
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-close>Отмена</button>
          <button type="submit" class="btn">${esc(submit)}</button>
        </div>
      </div>
    </form>`;
    modal.showModal();
    $$("[data-close]", modal).forEach((btn) => btn.addEventListener("click", () => modal.close()));
    const form = $("#modalForm", modal);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (onSubmit && onSubmit(new FormData(form), form) === false) return;
      modal.close();
    });
    if (after) after(modal);
  }

  function empOptions(selectedId) {
    return db.employees
      .slice()
      .sort((a, b) => Number(b.active !== false) - Number(a.active !== false) || a.name.localeCompare(b.name, "ru"))
      .map(
        (e) =>
          `<option value="${esc(e.id)}" ${selectedId === e.id ? "selected" : ""}>${esc(e.name)}${
            e.active === false ? " (неактивен)" : ""
          }</option>`
      )
      .join("");
  }

  function openRoleDialog() {
    if (!db.employees.length) {
      toast("Сначала добавьте сотрудника");
      if (ui.role !== "master") {
        ui.role = "master";
        ui.workerId = "";
        persistRole();
        render();
      }
      openEmployeeDialog();
      return;
    }
    const worker = currentWorker();
    const body = `<div class="role-choice">
        <label class="role-card"><input type="radio" name="role" value="master" ${
          ui.role === "master" ? "checked" : ""
        }> <b>Мастер</b><small>Видит всё, добавляет записи, сотрудников и настройки.</small></label>
        <label class="role-card"><input type="radio" name="role" value="worker" ${
          ui.role === "worker" ? "checked" : ""
        }> <b>Работник</b><small>Видит только свои объёмы и начисления.</small></label>
      </div>
      <label id="roleWorkerWrap">Сотрудник<select name="workerId" id="roleWorker">${empOptions(
        worker ? worker.id : (activeEmployees()[0] || {}).id
      )}</select></label>
      <label id="pinWrap">PIN мастера<input name="pin" type="password" inputmode="numeric" autocomplete="off" placeholder="Введите PIN"></label>`;

    openModal({
      title: "Режим работы",
      body,
      submit: "Переключить",
      onSubmit: (fd) => {
        const role = String(fd.get("role") || "master");
        if (role === "master" && db.settings.masterPin && ui.role !== "master") {
          if (String(fd.get("pin") || "") !== db.settings.masterPin) {
            toast("Неверный PIN");
            return false;
          }
        }
        if (role === "worker") {
          const id = String(fd.get("workerId") || "");
          if (!db.employees.some((e) => e.id === id && e.active !== false)) {
            toast("Выберите активного сотрудника");
            return false;
          }
          ui.workerId = id;
        }
        ui.role = role;
        persistRole();
        if (role === "worker") {
          ui.tab = "dashboard";
          render();
        } else {
          render();
        }
        toast(role === "master" ? "Режим мастера" : "Режим работника");
      },
      after: (dlg) => {
        const pinWrap = $("#pinWrap", dlg);
        const workerWrap = $("#roleWorkerWrap", dlg);
        const sync = () => {
          const role = ($("input[name=role]:checked", dlg) || {}).value || "master";
          workerWrap.hidden = role !== "worker";
          pinWrap.hidden = !(role === "master" && db.settings.masterPin && ui.role !== "master");
        };
        $$("input[name=role]", dlg).forEach((el) => (el.onchange = sync));
        sync();
      },
    });
  }

  function openEmployeeDialog(id) {
    if (isWorker()) return;
    const emp = id ? findEmployee(id) : null;
    const body = `<label>Имя / позывной<input name="name" type="text" value="${esc(
      emp ? emp.name : ""
    )}" placeholder="Например, Иван" autocomplete="off"></label>
      <div class="form-row">
        <label>Должность<input name="role" type="text" value="${esc(
          emp ? emp.role : ""
        )}" placeholder="Оператор, водитель…" autocomplete="off"></label>
        <label>Ставка, ₽/м³<input name="rate" type="number" min="0" step="0.01" value="${esc(
          emp ? emp.rate : db.settings.defaultRate
        )}"></label>
      </div>
      <label class="form-check"><input name="active" type="checkbox" ${
        !emp || emp.active !== false ? "checked" : ""
      }> Активен</label>`;

    openModal({
      title: emp ? "Сотрудник" : "Новый сотрудник",
      body,
      onSubmit: (fd) => {
        const name = String(fd.get("name") || "").trim();
        if (!name) {
          toast("Введите имя сотрудника");
          return false;
        }
        const rate = num(fd.get("rate"), db.settings.defaultRate);
        if (rate < 0) {
          toast("Ставка не может быть отрицательной");
          return false;
        }
        const data = {
          name,
          role: String(fd.get("role") || "").trim(),
          rate,
          active: fd.get("active") === "on",
        };
        if (emp) Object.assign(emp, data);
        else db.employees.push(Object.assign({ id: uid() }, data));
        saveDb();
        ensureRole();
        render();
        toast(emp ? "Сотрудник обновлён" : "Сотрудник добавлен");
      },
    });
  }

  function openObjectDialog(id) {
    if (isWorker()) return;
    const obj = id ? findObject(id) : null;
    const body = `<label>Название<input name="name" type="text" value="${esc(
      obj ? obj.name : ""
    )}" placeholder="Лесосека, делянка, объект…" autocomplete="off"></label>
      <label>Примечание<input name="note" type="text" value="${esc(
        obj ? obj.note : ""
      )}" placeholder="Необязательно" autocomplete="off"></label>`;
    openModal({
      title: obj ? "Объект" : "Новый объект",
      body,
      onSubmit: (fd) => {
        const name = String(fd.get("name") || "").trim();
        if (!name) {
          toast("Введите название объекта");
          return false;
        }
        const data = { name, note: String(fd.get("note") || "").trim() };
        if (obj) Object.assign(obj, data);
        else db.objects.push(Object.assign({ id: uid() }, data));
        saveDb();
        render();
        toast(obj ? "Объект обновлён" : "Объект добавлен");
      },
    });
  }

  function openWorkTypeDialog(id) {
    if (isWorker()) return;
    const wt = id ? findWorkType(id) : null;
    const units = ["м³", "шт", "час", "км", "рейс"];
    const body = `<div class="form-row three">
        <label>Название<input name="name" type="text" value="${esc(
          wt ? wt.name : ""
        )}" placeholder="Например, погрузка" autocomplete="off"></label>
        <label>Единица<input name="unit" type="text" list="unitOptions" value="${esc(
          wt ? wt.unit : "шт"
        )}" autocomplete="off"></label>
        <label>Цена, ₽<input name="price" type="number" min="0" step="0.01" value="${esc(
          wt ? wt.price : 0
        )}"></label>
      </div>
      <datalist id="unitOptions">${units.map((u) => `<option value="${esc(u)}"></option>`).join("")}</datalist>`;
    openModal({
      title: wt ? "Вид работ" : "Новый вид работ",
      body,
      onSubmit: (fd) => {
        const name = String(fd.get("name") || "").trim();
        if (!name) {
          toast("Введите название работы");
          return false;
        }
        const price = num(fd.get("price"), 0);
        if (price < 0) {
          toast("Цена не может быть отрицательной");
          return false;
        }
        const data = { name, unit: String(fd.get("unit") || "шт").trim() || "шт", price };
        if (wt) Object.assign(wt, data);
        else db.workTypes.push(Object.assign({ id: uid() }, data));
        saveDb();
        render();
        toast(wt ? "Вид работ обновлён" : "Вид работ добавлен");
      },
    });
  }

  function workRowHtml(w = {}) {
    const selected = w.typeId || "";
    const qty = w.qty != null ? w.qty : 1;
    const price = w.price != null ? w.price : (findWorkType(selected) || {}).price || 0;
    return `<div class="work-row">
      <select class="work-type" aria-label="Работа">
        <option value="">— выберите работу —</option>
        ${db.workTypes
          .map(
            (t) =>
              `<option value="${esc(t.id)}" ${selected === t.id ? "selected" : ""}>${esc(t.name)} (${esc(
                t.unit
              )})</option>`
          )
          .join("")}
      </select>
      <input class="work-qty" type="number" min="0" step="0.01" value="${esc(qty)}" placeholder="Кол-во" aria-label="Количество">
      <input class="work-price" type="number" min="0" step="0.01" value="${esc(price)}" placeholder="Цена" aria-label="Цена">
      <output class="work-sum">0 ₽</output>
      <button type="button" class="remove-work" title="Удалить работу" aria-label="Удалить работу">✕</button>
    </div>`;
  }

  function openEntryDialog(id) {
    if (isWorker()) {
      toast("Режим работника: только просмотр");
      return;
    }
    if (!activeEmployees().length) {
      toast("Сначала добавьте сотрудника");
      openEmployeeDialog();
      return;
    }
    const entry = id ? db.entries.find((e) => e.id === id) : null;
    const firstEmp = activeEmployees()[0];
    const employeeId = entry ? entry.employeeId : firstEmp.id;
    const emp = findEmployee(employeeId) || firstEmp;
    const rate = entry ? entry.rate : emp.rate || db.settings.defaultRate;
    const works = entry ? entry.works || [] : [];
    const workRows = works.length ? works.map(workRowHtml).join("") : workRowHtml();

    const body = `<div class="form-row">
        <label>Дата<input name="date" type="date" value="${esc(entry ? entry.date : todayIso())}"></label>
        <label>Сотрудник<select name="employeeId" id="entryEmployee">${empOptions(employeeId)}</select></label>
      </div>
      <div class="form-row">
        <label>Объект<select name="objectId">${`<option value="">— без объекта —</option>${db.objects
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name, "ru"))
          .map(
            (o) =>
              `<option value="${esc(o.id)}" ${
                entry && entry.objectId === o.id ? "selected" : ""
              }>${esc(o.name)}</option>`
          )
          .join("")}`}</select></label>
        <label>Объём, м³<input name="volume" id="entryVolume" type="number" min="0" step="0.01" value="${esc(
          entry ? entry.volume : ""
        )}" placeholder="0"></label>
      </div>
      <label>Ставка, ₽/м³<input name="rate" id="entryRate" type="number" min="0" step="0.01" value="${esc(
        rate
      )}"></label>
      <div class="works-editor">
        <div class="works-head"><span>Дополнительные работы</span><button type="button" id="addWorkRow">+ работа</button></div>
        <div id="workRows">${workRows}</div>
        ${
          db.workTypes.length
            ? ""
            : `<p class="form-hint">Видов работ пока нет — добавьте их в настройках.</p>`
        }
      </div>
      <label>Примечание<textarea name="note" placeholder="Необязательно">${esc(
        entry ? entry.note : ""
      )}</textarea></label>
      <div class="entry-total" id="entryTotal"></div>`;

    openModal({
      title: entry ? "Изменить запись" : "Новая запись",
      body,
      submit: entry ? "Сохранить" : "Добавить",
      onSubmit: (fd, form) => {
        const employeeId = String(fd.get("employeeId") || "");
        if (!findEmployee(employeeId)) {
          toast("Выберите сотрудника");
          return false;
        }
        const date = String(fd.get("date") || "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          toast("Укажите дату");
          return false;
        }
        const volumeVal = num(fd.get("volume"), 0);
        const rateVal = num(fd.get("rate"), 0);
        if (volumeVal < 0 || rateVal < 0) {
          toast("Объём и ставка не могут быть отрицательными");
          return false;
        }
        const works = $$(".work-row", form)
          .map((row) => ({
            typeId: row.querySelector(".work-type").value,
            qty: num(row.querySelector(".work-qty").value, 0),
            price: num(row.querySelector(".work-price").value, 0),
          }))
          .filter((w) => w.typeId && w.qty > 0);
        const worksTotal = works.reduce((sum, w) => sum + w.qty * w.price, 0);
        if (volumeVal <= 0 && worksTotal <= 0) {
          toast("Укажите объём или добавьте работу");
          return false;
        }
        const data = {
          date,
          employeeId,
          objectId: String(fd.get("objectId") || ""),
          volume: volumeVal,
          rate: rateVal,
          works,
          note: String(fd.get("note") || "").trim(),
          updatedAt: new Date().toISOString(),
        };
        if (entry) Object.assign(entry, data);
        else
          db.entries.push(
            Object.assign({ id: uid(), createdAt: new Date().toISOString() }, data)
          );
        saveDb();
        render();
        toast(entry ? "Запись обновлена" : "Запись добавлена");
      },
      after: (dlg) => {
        const form = $("#modalForm", dlg);
        const volumeEl = $("#entryVolume", form);
        const rateEl = $("#entryRate", form);
        const totalEl = $("#entryTotal", form);
        const rowsEl = $("#workRows", form);

        const recalc = () => {
          const vol = num(volumeEl.value, 0);
          const rateVal = num(rateEl.value, 0);
          let worksTotal = 0;
          $$(".work-row", rowsEl).forEach((row) => {
            const sum = num(row.querySelector(".work-qty").value, 0) * num(row.querySelector(".work-price").value, 0);
            row.querySelector(".work-sum").textContent = money(sum);
            worksTotal += sum;
          });
          const volumeRevenue = vol * rateVal;
          totalEl.innerHTML = `<span class="sum-line">Объём: ${volume(vol)} × ${money(
            rateVal
          )} = <b>${money(volumeRevenue)}</b></span>
            <span class="sum-line">Работы: <b>${money(worksTotal)}</b></span>
            <span class="sum-line grand">Итого: <b>${money(volumeRevenue + worksTotal)}</b></span>`;
        };

        form.addEventListener("input", recalc);
        form.addEventListener("change", (e) => {
          if (e.target.classList.contains("work-type")) {
            const row = e.target.closest(".work-row");
            const wt = findWorkType(e.target.value);
            if (wt) {
              row.querySelector(".work-price").value = wt.price || 0;
              const qtyEl = row.querySelector(".work-qty");
              if (!qtyEl.value || num(qtyEl.value, 0) === 0) qtyEl.value = 1;
            }
            recalc();
          }
        });

        $("#addWorkRow", form).onclick = () => {
          rowsEl.insertAdjacentHTML("beforeend", workRowHtml());
          recalc();
        };

        form.addEventListener("click", (e) => {
          const btn = e.target.closest(".remove-work");
          if (!btn) return;
          const rows = $$(".work-row", rowsEl);
          if (rows.length === 1) {
            rows[0].querySelector(".work-type").value = "";
            rows[0].querySelector(".work-qty").value = 1;
            rows[0].querySelector(".work-price").value = 0;
          } else {
            btn.closest(".work-row").remove();
          }
          recalc();
        });

        $("#entryEmployee", form).addEventListener("change", (e) => {
          const emp2 = findEmployee(e.target.value);
          if (emp2) rateEl.value = emp2.rate || db.settings.defaultRate;
          recalc();
        });

        recalc();
      },
    });
  }

  /* ---------- actions ---------- */
  function exportJson() {
    downloadBlob(
      JSON.stringify(db, null, 2),
      `jd-cabinet-backup-${todayIso()}.json`,
      "application/json;charset=utf-8"
    );
    toast("Резервная копия скачана");
  }

  function csvCell(value) {
    const s = String(value ?? "");
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCsv() {
    const rows = [
      [
        "Дата",
        "Сотрудник",
        "Объект",
        "Объём, м³",
        "Ставка, ₽/м³",
        "За объём, ₽",
        "Доп. работы, ₽",
        "Итого, ₽",
        "Работы",
        "Примечание",
      ],
    ];
    for (const e of db.entries.slice().sort(byDateDesc)) {
      const works = worksOf(e);
      rows.push([
        formatDate(e.date),
        empName(e.employeeId),
        objName(e.objectId),
        String(round2(e.volume)).replace(".", ","),
        String(round2(e.rate)).replace(".", ","),
        String(round2(entryVolumeRevenue(e))).replace(".", ","),
        String(round2(entryWorksRevenue(e))).replace(".", ","),
        String(round2(entryTotal(e))).replace(".", ","),
        works.map((w) => `${w.name} ${w.qty} ${w.unit} × ${w.price}`).join("; "),
        e.note || "",
      ]);
    }
    const csv = "\uFEFF" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
    downloadBlob(csv, `jd-cabinet-${todayIso()}.csv`, "text/csv;charset=utf-8");
    toast("CSV скачан");
  }

  function onImportFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result));
        if (!raw || !Array.isArray(raw.employees) || !Array.isArray(raw.entries)) {
          throw new Error("bad shape");
        }
        if (!confirm("Заменить все данные кабинета данными из файла?")) return;
        db = normalizeDb(raw);
        saveDb();
        ensureRole();
        render();
        toast("Данные загружены");
      } catch (err) {
        toast("Не удалось прочитать файл резервной копии");
      }
    };
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  }

  function removeObject(id) {
    const used = db.entries.some((e) => e.objectId === id);
    if (used) {
      toast("Объект используется в записях — удалить нельзя");
      return;
    }
    if (!confirm("Удалить объект?")) return;
    db.objects = db.objects.filter((o) => o.id !== id);
    if (ui.object === id) ui.object = "";
    saveDb();
    render();
    toast("Объект удалён");
  }

  function removeWorkType(id) {
    const used = db.entries.some((e) => (e.works || []).some((w) => w.typeId === id));
    if (used) {
      toast("Вид работ используется в записях — удалить нельзя");
      return;
    }
    if (!confirm("Удалить вид работ?")) return;
    db.workTypes = db.workTypes.filter((t) => t.id !== id);
    saveDb();
    render();
    toast("Вид работ удалён");
  }

  function saveSettings() {
    const rateEl = $("#defaultRate", view);
    const pinEl = $("#masterPin", view);
    if (!rateEl) return;
    const rate = num(rateEl.value, db.settings.defaultRate);
    if (rate < 0) {
      toast("Ставка не может быть отрицательной");
      return;
    }
    db.settings.defaultRate = rate;
    if (pinEl) db.settings.masterPin = pinEl.value.trim();
    saveDb();
    toast("Настройки сохранены");
    render();
  }

  function resetData() {
    if (!confirm("Удалить все записи, сотрудников, объекты и настройки? Это действие нельзя отменить.")) return;
    db = defaultDb();
    saveDb();
    ui.role = "master";
    ui.workerId = "";
    ui.tab = "dashboard";
    ui.period = "month";
    ui.employee = "";
    ui.object = "";
    ui.search = "";
    persistRole();
    render();
    toast("Данные очищены");
  }

  function onViewClick(e) {
    const btn = e.target.closest("[data-action]");
    if (!btn || !view.contains(btn)) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    switch (action) {
      case "add-entry":
        openEntryDialog();
        break;
      case "edit-entry":
        openEntryDialog(id);
        break;
      case "delete-entry": {
        const entry = db.entries.find((x) => x.id === id);
        if (!entry) break;
        if (!confirm("Удалить запись?")) break;
        db.entries = db.entries.filter((x) => x.id !== id);
        saveDb();
        render();
        toast("Запись удалена");
        break;
      }
      case "add-employee":
        openEmployeeDialog();
        break;
      case "edit-employee":
        openEmployeeDialog(id);
        break;
      case "add-object":
        openObjectDialog();
        break;
      case "edit-object":
        openObjectDialog(id);
        break;
      case "remove-object":
        removeObject(id);
        break;
      case "add-worktype":
        openWorkTypeDialog();
        break;
      case "edit-worktype":
        openWorkTypeDialog(id);
        break;
      case "remove-worktype":
        removeWorkType(id);
        break;
      case "save-settings":
        saveSettings();
        break;
      case "export-json":
        exportJson();
        break;
      case "export-csv":
        exportCsv();
        break;
      case "reset-data":
        resetData();
        break;
      default:
        break;
    }
  }

  /* ---------- init ---------- */
  function init() {
    syncTheme();
    themeBtn.addEventListener("click", toggleTheme);
    rolePill.addEventListener("click", openRoleDialog);
    $$("#nav button").forEach((btn) => btn.addEventListener("click", () => setTab(btn.dataset.tab)));
    view.addEventListener("click", onViewClick);
    ensureRole();
    render();
  }

  init();
})();
