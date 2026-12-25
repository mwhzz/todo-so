(() => {
  "use strict";
  const { APP_NAME, SUPABASE_URL, SUPABASE_KEY } = window.CONFIG;
  const DEMO = !SUPABASE_URL || !SUPABASE_KEY;
  const TOKEN = DEMO ? "todo-demo-token" : "todo-token";
  const COLUMNS = ["list", "high", "doing", "done"];
  let lang = localStorage.getItem("todo-lang") === "bn" ? "bn" : "en";
  let L = window.STRINGS[lang];

  const $app = document.getElementById("app");
  const $toast = document.getElementById("toast");
  const num = n => Number(n).toLocaleString(L.locale);
  const digits = s => s.replace(/[০-৯]/g, d => "০১২৩৪৫৬৭৮৯".indexOf(d));
  const dayText = iso => new Date(iso + "T00:00").toLocaleDateString(L.locale, { day: "numeric", month: "short" });
  const isoDay = (plus = 0) => {
    const d = new Date(); d.setDate(d.getDate() + plus);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-");
  };

  let data = null, snapshot = "", filter = null, query = "", version = 0, dragId = null, entered = false;

  // ---------- helpers ----------
  // সব লেখা text node হিসেবে বসে, তাই ক্লায়েন্টের লেখা থেকে HTML/script চলতে পারে না
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat().filter(k => k != null && k !== false));
    return el;
  }
  const PATHS = {
    plus: "M12 5v14M5 12h14", check: "M6 12.5l4 4 8-9", up: "M12 19V5M6 11l6-6 6 6",
    clock: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2", edit: "M4 20h4L19 9l-4-4L4 16v4z",
    search: "M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4", key: "M8 11a4 4 0 100 8 4 4 0 000-8zM11 12l8-8M16 7l3 3",
    grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", user: "M12 4a4 4 0 100 8 4 4 0 000-8zM4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5",
    download: "M12 4v11M7 11l5 5 5-5M5 20h14",
    close: "M6 6l12 12M18 6L6 18", flag: "M6 21V4h11l-2 4 2 4H6", list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
    out: "M14 4h5v16h-5M4 12h11M11 8l4 4-4 4",
  };
  function icon(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "icon");
    const p = document.createElementNS(s.namespaceURI, "path");
    p.setAttribute("d", PATHS[name]); s.append(p);
    return s;
  }
  const linkify = text => text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) =>
    i % 2 ? h("a", { href: part, target: "_blank", rel: "noopener noreferrer" }, part) : part);
  const logo = () => h("div", { class: "logo" }, h("span", { class: "mark" }, icon("check")), APP_NAME);
  const colorOf = id => "h" + [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
  const avatar = (id, name) => h("span", { class: "avatar " + colorOf(id), "aria-hidden": "true" }, [...name.trim()][0] || "?");
  function toast(msg) {
    $toast.textContent = msg; $toast.className = "show";
    clearTimeout(toast.t); toast.t = setTimeout(() => $toast.className = "", 4000);
  }
  function message(res) {
    return res.error === "locked"
      ? L.locked(num(res.minutes))
      : L.errors[res.error] || L.errors.other;
  }

  // ---------- server ----------
  async function rpc(fn, args = {}) {
    const body = fn === "todo_login" ? args : { p_token: localStorage.getItem(TOKEN) || "", ...args };
    if (DEMO) return window.demoRpc(fn, body);
    try {
      const headers = { "Content-Type": "application/json", apikey: SUPABASE_KEY };
      if (SUPABASE_KEY.startsWith("eyJ")) headers.Authorization = "Bearer " + SUPABASE_KEY;
      const r = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`,
        { method: "POST", headers, body: JSON.stringify(body) });
      if (r.ok) return await r.json();
      console.error(fn, r.status, await r.text());
      return { error: "server" };
    } catch (e) {
      console.error(e);
      return { error: "network" };
    }
  }
  async function refresh(quiet) {
    const v = ++version;
    const res = await rpc("todo_board");
    if (v !== version) return;            // এর মধ্যে নতুন কিছু ঘটেছে, পুরনো উত্তর বাদ
    if (res.error === "auth") return signedOut();
    if (res.error) {
      if (!data) showRetry(message(res)); else if (!quiet) toast(message(res));
      return;
    }
    const s = JSON.stringify(res);
    if (s === snapshot) return;
    snapshot = s; data = res;
    if (filter && filter !== res.me.id && !res.clients.some(c => c.id === filter)) filter = null;
    render();
  }
  async function act(fn, args, ok) {
    version++;
    const res = await rpc(fn, args);
    if (res.error === "auth") { signedOut(); return res; }
    if (res.error) { toast(message(res)); snapshot = ""; } else if (ok) toast(ok);
    await refresh();
    return res;
  }
  function signedOut() {
    version++; localStorage.removeItem(TOKEN);
    data = null; entered = false; snapshot = ""; filter = null; query = "";
    document.querySelectorAll("dialog").forEach(d => d.remove());
    showLogin();
  }
  function showRetry(msg) {
    $app.replaceChildren(h("main", { class: "login" }, h("div", { class: "login-box" }, logo(), h("p", { class: "error" }, msg),
      h("button", { class: "btn primary", onclick: () => refresh() }, L.retry))));
  }

  function langButton(redraw) {
    return h("button", { type: "button", class: "lang", lang: lang === "en" ? "bn" : "en", onclick: () => {
      lang = lang === "en" ? "bn" : "en"; L = window.STRINGS[lang];
      localStorage.setItem("todo-lang", lang); document.documentElement.lang = lang;
      redraw();
    } }, L.other);
  }

  // ---------- install (PWA) ----------
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  // iPhone/iPad নিজে থেকে install prompt দেয় না, তাই নিয়মটা দেখাই (iPad নিজেকে Mac বলে পরিচয় দেয়)
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let installPrompt = null;
  const canInstall = () => !standalone && (ios || !!installPrompt);
  const syncInstall = () => document.querySelectorAll(".install").forEach(b => b.hidden = !canInstall());
  function installButton(compact) {
    return h("button", { type: "button", class: "install " + (compact ? "icon-btn" : "btn"), title: L.install, "aria-label": L.install,
      hidden: !canInstall(), onclick: async () => {
        if (!installPrompt) return iosDialog();
        const p = installPrompt; installPrompt = null;   // একটা prompt একবারই ব্যবহার করা যায়
        await p.prompt(); syncInstall();
      } }, icon("download"), !compact && L.install);
  }
  function iosDialog() {
    const d = openDialog(h("h2", {}, L.iosTitle), h("ol", { class: "steps" }, L.iosSteps.map(s => h("li", {}, s))),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => d.close() }, L.close)));
  }
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; syncInstall(); });
  addEventListener("appinstalled", () => { installPrompt = null; syncInstall(); });
  if ("serviceWorker" in navigator && location.protocol.startsWith("http"))
    navigator.serviceWorker.register("sw.js").catch(e => console.warn("service worker", e));

  // ---------- login ----------
  function showLogin(admin = false, name = "") {
    const error = h("p", { class: "error", role: "alert" });
    const nameIn = h("input", { id: "name", autocomplete: "username", required: true, maxlength: 40, value: name });
    const pinIn = h("input", admin
      ? { id: "pin", type: "password", autocomplete: "current-password", required: true, maxlength: 72 }
      : { id: "pin", type: "password", inputmode: "numeric", autocomplete: "current-password", required: true, maxlength: 4, class: "pin" });
    const submit = h("button", { class: "btn primary" }, L.signIn);
    const fresh = h("div", { class: "fresh", hidden: true });

    async function login(create) {
      const pin = admin ? pinIn.value : digits(pinIn.value.trim());
      error.textContent = ""; fresh.hidden = true;
      if (!admin && !/^\d{3,4}$/.test(pin)) { error.textContent = L.errors.bad_pin; pinIn.focus(); return; }
      submit.disabled = true;
      const res = await rpc("todo_login", { p_name: nameIn.value, p_pin: pin, p_create: create });
      submit.disabled = false;
      if (res.token) { localStorage.setItem(TOKEN, res.token); return refresh(); }
      if (res.error === "no_user" && !admin) {
        fresh.replaceChildren(
          h("p", {}, L.noUser(nameIn.value.trim())),
          h("button", { type: "button", class: "btn", onclick: () => login(true) }, L.startNew));
        fresh.hidden = false;
        return;
      }
      error.textContent = res.error === "no_user" || (admin && res.error === "wrong_pin")
        ? L.badLogin : message(res);
    }
    $app.replaceChildren(h("main", { class: "login" },
      h("section", { class: "hero" },
        h("div", { class: "login-head" }, logo(), langButton(() => showLogin(admin, nameIn.value))),
        h("h1", {}, admin ? L.adminTitle : L.clientTitle),
        h("ol", { class: "stages" }, COLUMNS.map(k => h("li", {}, L.cols[k], h("small", {}, L.stages[k]))))),
      h("form", { class: "login-box", onsubmit: e => { e.preventDefault(); login(false); } },
        h("label", { for: "name" }, L.name), nameIn,
        h("label", { for: "pin" }, admin ? L.password : L.pin), pinIn,
        error, submit, fresh,
        !admin && h("p", { class: "hint" }, L.firstTime),
        DEMO && h("p", { class: "demo-note" }, admin
          ? L.demoAdmin : L.demoClient),
        h("button", { type: "button", class: "link", onclick: () => showLogin(!admin, nameIn.value) },
          admin ? L.asClient : L.asAdmin),
        installButton())));
    nameIn.focus();
  }

  // ---------- board ----------
  const openCount = id => data.tasks.filter(t => t.status !== "done" && (!id || t.owner_id === id)).length;
  const ownerName = id => id === data.me.id ? L.mine : (data.clients.find(c => c.id === id) || {}).name || "";
  function visible(status) {
    const q = query.trim().toLowerCase();
    const list = data.tasks.filter(t => t.status === status && (!filter || t.owner_id === filter) &&
      (!q || `${t.title} ${t.details} ${ownerName(t.owner_id)}`.toLowerCase().includes(q)));
    return status === "done" ? list.sort((a, b) => (b.done_at || "").localeCompare(a.done_at || "")) : list;
  }

  function render() {
    const { me } = data;
    const scroll = document.querySelector(".board")?.scrollLeft || 0;
    const pageY = window.scrollY;
    const searching = document.activeElement?.id === "search";
    const caret = searching && document.activeElement.selectionStart;
    const search = h("input", { id: "search", type: "search", placeholder: L.search, "aria-label": L.search, value: query,
      oninput: e => { query = e.target.value; renderBoard(); } });

    $app.replaceChildren(h("div", { class: me.admin ? "shell admin" : "shell" },
      me.admin && sidebar(),
      h("main", { class: "main" },
        DEMO && h("div", { class: "demo-bar" }, L.demoBar),
        h("header", { class: "top" },
          !me.admin && logo(),
          h("div", { class: "search" }, icon("search"), search),
          installButton(true), langButton(render),
          h("span", { class: "who", title: me.name }, avatar(me.id, me.name), h("span", {}, me.name)),
          h("button", { class: "icon-btn", title: L.signOut, "aria-label": L.signOut,
            onclick: async () => { await rpc("todo_logout"); signedOut(); } }, icon("out"))),
        h("div", { class: "bar" },
          h("div", { class: "heading" },
            h("h1", {}, me.admin ? (filter ? ownerName(filter) : L.all) : L.myTasks),
            h("span", { class: "muted" }, L.left(num(openCount(filter))))),
          h("button", { class: "btn primary", onclick: () => taskDialog() }, icon("plus"), L.newTask),
          meter()),
        h("div", { class: entered ? "board" : "board enter" }))));
    entered = true;
    renderBoard();
    document.querySelector(".board").scrollLeft = scroll;
    window.scrollTo(0, pageY);
    if (searching) { search.focus(); search.setSelectionRange(caret, caret); }
  }

  // কোন ধাপে কয়টা কাজ, এক নজরে (সংখ্যাগুলো কলামেও লেখা থাকে)
  function meter() {
    return h("div", { class: "meter", "aria-hidden": "true" }, COLUMNS.map(k => {
      const n = data.tasks.filter(t => t.status === k && (!filter || t.owner_id === filter)).length;
      return n > 0 && h("i", { class: k, style: `flex-grow:${n}` });
    }));
  }

  function sidebar() {
    const row = (id, name, extra) => h("div", { class: "side-row" + (filter === id ? " on" : "") },
      h("button", { class: "side-main", "aria-pressed": String(filter === id), onclick: () => { filter = id; render(); } },
        !id ? icon("grid") : id === data.me.id ? icon("user") : avatar(id, name), h("span", {}, name),
        h("b", {}, num(openCount(id)))), extra);
    return h("aside", { class: "side" }, logo(),
      h("nav", { "aria-label": L.clients },
        row(null, L.all), row(data.me.id, L.mine),
        h("h2", {}, L.clients),
        data.clients.map(c => row(c.id, c.name,
          h("button", { class: "icon-btn small", title: L.keyTitle, "aria-label": `${c.name}: ${L.keyTitle}`,
            onclick: () => clientDialog(c) }, icon("key")))),
        !data.clients.length && h("p", { class: "muted" }, L.noClients)));
  }

  function renderBoard() {
    document.querySelector(".board").replaceChildren(...COLUMNS.map(key => {
      const label = L.cols[key];
      const tasks = visible(key);
      const list = h("div", { class: "cards" }, tasks.map((t, i) => card(t, tasks[i - 1], i)),
        !tasks.length && h("p", { class: "empty" }, query ? L.notFound : L.empty[key]));
      const col = h("section", { class: "col " + key, "aria-label": label },
        h("h2", {}, h("i", { class: "dot" }), label, h("span", { class: "count" }, num(tasks.length))), list,
        (key === "list" || key === "high") &&
          h("button", { class: "add", onclick: () => taskDialog(null, key === "high") }, icon("plus"), L.add));
      if (data.me.admin) dropTarget(col, list, key);
      return col;
    }));
  }

  function dropTarget(col, list, status) {
    const nextCard = y => [...list.querySelectorAll(".card:not(.dragging)")]
      .find(c => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    const clear = () => { col.classList.remove("over"); list.querySelectorAll(".before").forEach(c => c.classList.remove("before")); };
    col.addEventListener("dragover", e => {
      if (!dragId) return;
      e.preventDefault(); clear(); col.classList.add("over");
      if (status !== "done") nextCard(e.clientY)?.classList.add("before");
    });
    col.addEventListener("dragleave", e => { if (!col.contains(e.relatedTarget)) clear(); });
    col.addEventListener("drop", e => {
      if (!dragId) return;
      e.preventDefault(); clear();
      const before = status === "done" ? null : nextCard(e.clientY)?.dataset.id || null;
      const id = dragId; dragId = null;
      move(id, status, before);
    });
  }

  function move(id, status, before = null) {
    // সাথে সাথে স্ক্রিনে সরাই, তারপর সার্ভারে পাঠাই
    const t = data.tasks.find(x => x.id === id);
    if (!t) return;
    data.tasks.splice(data.tasks.indexOf(t), 1);
    t.status = status;
    t.done_at = status === "done" ? t.done_at || new Date().toISOString() : null;
    const i = data.tasks.findIndex(x => x.id === before);
    data.tasks.splice(i < 0 ? data.tasks.length : i, 0, t);
    snapshot = ""; render();
    return act("todo_move", { p_id: id, p_status: status, p_before: before });
  }

  function card(t, prev, i) {
    const { admin } = data.me, done = t.status === "done";
    const canEdit = admin || t.status === "list" || t.status === "high";
    const today = isoDay();
    const late = t.due && !done && t.due < today;
    const el = h("article", { class: "card" + (done ? " is-done" : ""), "data-id": t.id, style: `--i:${Math.min(i, 8)}`, draggable: admin ? "true" : null },
      admin
        ? h("button", { class: "tick", title: done ? L.reopen : L.complete, "aria-label": `${t.title}: ${done ? L.reopen : L.complete}`,
            onclick: () => move(t.id, done ? "doing" : "done") }, icon("check"))
        : h("span", { class: "tick" }, icon("check")),
      h("div", { class: "body" },
        h("h3", {}, t.title),
        t.details && h("p", { class: "details" }, linkify(t.details)),
        h("div", { class: "meta" },
          admin && h("span", { class: "owner" }, avatar(t.owner_id, t.owner_id === data.me.id ? data.me.name : ownerName(t.owner_id)), ownerName(t.owner_id)),
          t.due && h("span", { class: "due" + (late ? " late" : "") }, icon("clock"),
          dayText(t.due) + (late ? " · " + L.late : t.due === today && !done ? " · " + L.today : ""))),
        canEdit && h("div", { class: "tools" },
          admin && h("select", { "aria-label": `${t.title}: ${L.moveTo}`, onchange: e => move(t.id, e.target.value) },
            COLUMNS.map(k => h("option", { value: k, selected: k === t.status }, L.cols[k]))),
          admin && prev && !done && h("button", { class: "icon-btn small", title: L.moveUp, "aria-label": `${t.title}: ${L.moveUp}`,
            onclick: () => move(t.id, t.status, prev.id) }, icon("up")),
          h("button", { class: "icon-btn small", title: L.edit, "aria-label": `${t.title}: ${L.edit}`, onclick: () => taskDialog(t) }, icon("edit")))));
    if (admin) {
      el.addEventListener("dragstart", e => {
        dragId = t.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t.title);
        setTimeout(() => el.classList.add("dragging"));
      });
      el.addEventListener("dragend", () => { dragId = null; el.classList.remove("dragging"); });
    }
    return el;
  }

  // ---------- dialogs ----------
  function openDialog(...content) {
    const d = h("dialog", { onclose: () => d.remove() }, ...content);
    document.body.append(d); d.showModal();
    return d;
  }
  function taskDialog(t = null, high = false) {
    const admin = data.me.admin, early = !t || t.status === "list" || t.status === "high";
    const title = h("input", { id: "t-title", class: "t-title", required: true, maxlength: 200, autocomplete: "off", value: t?.title || "", placeholder: L.titlePh });
    const details = h("textarea", { id: "t-details", rows: 4, maxlength: 4000, placeholder: L.detailsPh, value: t?.details || "" });
    const optional = () => h("small", {}, L.optional);

    const due = h("input", { id: "t-due", type: "date", value: t?.due || "", oninput: () => syncDue() });
    const quick = [[L.today, 0], [L.tomorrow, 1], [L.week, 7]].map(([label, n]) =>
      h("button", { type: "button", class: "chip", "data-day": isoDay(n), onclick: () => { due.value = isoDay(n); syncDue(); } }, label));
    const clear = h("button", { type: "button", class: "icon-btn small", title: L.clear, "aria-label": L.clear,
      onclick: () => { due.value = ""; syncDue(); due.focus(); } }, icon("close"));
    const syncDue = () => {
      quick.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.day === due.value)));
      clear.hidden = !due.value;
    };
    syncDue();

    const isHigh = t ? t.status === "high" : high;
    const radio = (id, on) => { const r = h("input", { id, type: "radio", name: "priority" }); r.checked = on; return r; };
    const prio = radio("t-high", isHigh);
    const option = (input, cls, name, label, sub) => h("label", { class: "option " + cls }, input, icon(name),
      h("span", {}, label, h("small", {}, sub)));

    const owner = admin && !t && h("select", { id: "t-owner" },
      [data.me, ...data.clients].map(c => h("option", { value: c.id, selected: c.id === filter }, ownerName(c.id))));
    const save = h("button", { class: "btn primary" }, !t && icon("plus"), t ? L.save : L.add);

    const d = openDialog(h("form", { class: "task-form", onsubmit: async e => {
      e.preventDefault(); save.disabled = true;
      const res = await act("todo_save", { p_id: t?.id || null, p_title: title.value, p_details: details.value,
        p_due: due.value || null, p_high: prio.checked, p_owner: owner ? owner.value : null }, t ? L.saved : L.added);
      save.disabled = false;
      if (!res.error) d.close();
    } },
      h("header", {},
        h("div", {}, h("h2", { id: "t-head" }, t ? L.editTask : L.newTask),
          t ? null : h("p", { class: "muted" }, admin ? L.subNewAdmin : L.subNew)),
        h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.close() }, icon("close"))),
      h("div", { class: "fields" },
        h("div", { class: "field" }, h("label", { for: "t-title" }, L.titleLabel), title),
        h("div", { class: "field" }, h("label", { for: "t-details" }, L.details, optional()), details),
        early && h("fieldset", { class: "field" }, h("legend", {}, L.priority),
          h("div", { class: "options" },
            option(radio("t-normal", !isHigh), "normal", "list", L.normal, L.normalSub),
            option(prio, "high", "flag", L.high, L.highSub))),
        h("div", { class: "field" }, h("label", { for: "t-due" }, L.due, optional()),
          h("div", { class: "due-row" }, quick, h("div", { class: "date" }, due, clear))),
        owner && h("div", { class: "field" }, h("label", { for: "t-owner" }, L.owner), owner)),
      h("footer", { class: "actions" },
        t && h("button", { type: "button", class: "btn danger", onclick: async () => {
          if (!confirm(L.confirmTask(t.title))) return;
          const res = await act("todo_delete", { p_id: t.id }, L.deleted);
          if (!res.error) d.close();
        } }, L.del),
        h("button", { type: "button", class: "btn", onclick: () => d.close() }, L.cancel), save)));
    d.classList.add("task-dialog"); d.setAttribute("aria-labelledby", "t-head");
    title.focus();
  }
  function clientDialog(c) {
    const pin = h("input", { id: "c-pin", inputmode: "numeric", maxlength: 4, class: "pin", autocomplete: "off", required: true });
    const d = openDialog(h("form", { onsubmit: async e => {
      e.preventDefault();
      const res = await act("todo_client", { p_id: c.id, p_pin: digits(pin.value.trim()) }, L.pinSet);
      if (!res.error) d.close();
    } },
      h("h2", {}, c.name),
      c.locked && h("p", { class: "error" }, L.lockedNote),
      h("label", { for: "c-pin" }, L.newPin), pin,
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn danger", onclick: async () => {
          if (!confirm(L.confirmClient(c.name))) return;
          const res = await act("todo_client", { p_id: c.id, p_delete: true }, L.clientDeleted);
          if (!res.error) d.close();
        } }, L.delClient),
        h("button", { type: "button", class: "btn", onclick: () => d.close() }, L.cancel),
        h("button", { class: "btn primary" }, L.changePin))));
  }

  // ---------- start ----------
  document.title = APP_NAME; document.documentElement.lang = lang;
  const idle = () => data && !document.hidden && !dragId && !document.querySelector("dialog") && document.activeElement?.tagName !== "SELECT";
  setInterval(() => { if (idle()) refresh(true); }, 15000);
  document.addEventListener("visibilitychange", () => { if (idle()) refresh(true); });
  if (localStorage.getItem(TOKEN)) refresh(); else showLogin();
})();
