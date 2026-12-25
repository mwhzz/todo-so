(() => {
  "use strict";
  const { APP_NAME, SUPABASE_URL, SUPABASE_KEY } = window.CONFIG;
  const DEMO = !SUPABASE_URL || !SUPABASE_KEY;
  const TOKEN = DEMO ? "todo-demo-token" : "todo-token";
  const COLUMNS = [
    ["list", "লিস্ট", "নতুন কাজ এখানে জমা হবে"],
    ["high", "হাই প্রায়োরিটি", "জরুরি কোনো কাজ নেই"],
    ["doing", "প্রসেসিং", "এখন কোনো কাজ চলছে না"],
    ["done", "কমপ্লিট", "শেষ হওয়া কাজ এখানে থাকবে"],
  ];
  const ERRORS = {
    bad_name: "নাম ২ থেকে ৪০ অক্ষরের মধ্যে দিন।",
    bad_pin: "PIN ৩ বা ৪ সংখ্যার হতে হবে।",
    wrong_pin: "PIN মেলেনি। আবার চেষ্টা করুন।",
    name_taken: "এই নামে আগেই একজন আছেন। নামের সাথে অন্য কিছু যোগ করুন।",
    full: "আর নতুন অ্যাকাউন্ট খোলা যাচ্ছে না। অ্যাডমিনকে জানান।",
    too_many: "অনেক কাজ জমে আছে। আগেরগুলো শেষ হলে নতুন দিন।",
    bad_task: "কাজের নাম দিন (সর্বোচ্চ ২০০ অক্ষর)।",
    not_allowed: "কাজটা আর বদলানো যাচ্ছে না। হয়তো এটা শুরু হয়ে গেছে।",
    network: "সংযোগ পাওয়া যাচ্ছে না। ইন্টারনেট দেখে আবার চেষ্টা করুন।",
  };

  const $app = document.getElementById("app");
  const $toast = document.getElementById("toast");
  const bn = n => Number(n).toLocaleString("bn-BD");
  const digits = s => s.replace(/[০-৯]/g, d => "০১২৩৪৫৬৭৮৯".indexOf(d));
  const dayFmt = new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short" });

  let data = null, snapshot = "", filter = null, query = "", version = 0, dragId = null;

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
  function toast(msg) {
    $toast.textContent = msg; $toast.className = "show";
    clearTimeout(toast.t); toast.t = setTimeout(() => $toast.className = "", 4000);
  }
  function message(res) {
    return res.error === "locked"
      ? `অনেকবার ভুল PIN দেওয়া হয়েছে। ${bn(res.minutes)} মিনিট পরে চেষ্টা করুন।`
      : ERRORS[res.error] || "কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।";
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
    data = null; snapshot = ""; filter = null; query = "";
    document.querySelectorAll("dialog").forEach(d => d.remove());
    showLogin();
  }
  function showRetry(msg) {
    $app.replaceChildren(h("main", { class: "login" }, h("div", { class: "login-box" }, logo(), h("p", {}, msg),
      h("button", { class: "btn primary", onclick: () => refresh() }, "আবার চেষ্টা করুন"))));
  }

  // ---------- login ----------
  function showLogin(admin = false, name = "") {
    const error = h("p", { class: "error", role: "alert" });
    const nameIn = h("input", { id: "name", autocomplete: "username", required: true, maxlength: 40, value: name });
    const pinIn = h("input", admin
      ? { id: "pin", type: "password", autocomplete: "current-password", required: true, maxlength: 72 }
      : { id: "pin", type: "password", inputmode: "numeric", autocomplete: "current-password", required: true, maxlength: 4, class: "pin" });
    const submit = h("button", { class: "btn primary" }, "ঢুকুন");
    const fresh = h("div", { class: "fresh", hidden: true });

    async function login(create) {
      const pin = admin ? pinIn.value : digits(pinIn.value.trim());
      error.textContent = ""; fresh.hidden = true;
      if (!admin && !/^\d{3,4}$/.test(pin)) { error.textContent = ERRORS.bad_pin; pinIn.focus(); return; }
      submit.disabled = true;
      const res = await rpc("todo_login", { p_name: nameIn.value, p_pin: pin, p_create: create });
      submit.disabled = false;
      if (res.token) { localStorage.setItem(TOKEN, res.token); return refresh(); }
      if (res.error === "no_user" && !admin) {
        fresh.replaceChildren(
          h("p", {}, `“${nameIn.value.trim()}” নামে কেউ নেই। প্রথমবার এলে এই নাম আর PIN দিয়েই শুরু করুন। আগে এসে থাকলে নামের বানান দেখুন।`),
          h("button", { type: "button", class: "btn", onclick: () => login(true) }, "নতুন হিসেবে শুরু করুন"));
        fresh.hidden = false;
        return;
      }
      error.textContent = res.error === "no_user" || (admin && res.error === "wrong_pin")
        ? "নাম বা পাসওয়ার্ড মেলেনি।" : message(res);
    }
    $app.replaceChildren(h("main", { class: "login" },
      h("form", { class: "login-box", onsubmit: e => { e.preventDefault(); login(false); } },
        logo(),
        h("h1", {}, admin ? "অ্যাডমিন লগইন" : "আপনার কাজ দিন, অগ্রগতি দেখুন"),
        h("label", { for: "name" }, "নাম"), nameIn,
        h("label", { for: "pin" }, admin ? "পাসওয়ার্ড" : "PIN (৩ বা ৪ সংখ্যা)"), pinIn,
        error, submit, fresh,
        !admin && h("p", { class: "hint" }, "প্রথমবার? পছন্দমতো একটা PIN দিন, পরে এই নাম আর PIN দিয়েই ঢুকবেন।"),
        DEMO && h("p", { class: "demo-note" }, admin
          ? "ডেমো: নাম admin, পাসওয়ার্ড admin12345" : "ডেমো: নাম রহিম, PIN 1234"),
        h("button", { type: "button", class: "link", onclick: () => showLogin(!admin, nameIn.value) },
          admin ? "ক্লায়েন্ট হিসেবে ঢুকুন" : "আমি অ্যাডমিন"))));
    nameIn.focus();
  }

  // ---------- board ----------
  const openCount = id => data.tasks.filter(t => t.status !== "done" && (!id || t.owner_id === id)).length;
  const ownerName = id => id === data.me.id ? "আমার নিজের" : (data.clients.find(c => c.id === id) || {}).name || "";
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
    const search = h("input", { id: "search", type: "search", placeholder: "কাজ খুঁজুন", "aria-label": "কাজ খুঁজুন", value: query,
      oninput: e => { query = e.target.value; renderBoard(); } });

    $app.replaceChildren(h("div", { class: me.admin ? "shell admin" : "shell" },
      me.admin && sidebar(),
      h("main", { class: "main" },
        DEMO && h("div", { class: "demo-bar" }, "ডেমো মোড: ডাটা শুধু এই ব্রাউজারে আছে, ক্লায়েন্টের কাজ আপনার কাছে আসবে না। README দেখে Supabase যোগ করুন।"),
        h("header", { class: "top" },
          !me.admin && logo(),
          h("div", { class: "search" }, icon("search"), search),
          h("span", { class: "who" }, me.name),
          h("button", { class: "icon-btn", title: "লগআউট", "aria-label": "লগআউট",
            onclick: async () => { await rpc("todo_logout"); signedOut(); } }, icon("out"))),
        h("div", { class: "bar" },
          h("h1", {}, me.admin ? (filter ? ownerName(filter) : "সব কাজ") : "আমার কাজ"),
          h("span", { class: "muted" }, `${bn(openCount(filter))}টি বাকি`),
          h("button", { class: "btn primary", onclick: () => taskDialog() }, icon("plus"), "নতুন কাজ")),
        h("div", { class: "board" }))));
    renderBoard();
    document.querySelector(".board").scrollLeft = scroll;
    window.scrollTo(0, pageY);
    if (searching) { search.focus(); search.setSelectionRange(caret, caret); }
  }

  function sidebar() {
    const row = (id, name, extra) => h("div", { class: "side-row" + (filter === id ? " on" : "") },
      h("button", { class: "side-main", "aria-pressed": String(filter === id), onclick: () => { filter = id; render(); } },
        h("i", { class: "gem " + (id ? colorOf(id) : "") }), h("span", {}, name),
        h("b", {}, bn(openCount(id)))), extra);
    return h("aside", { class: "side" }, logo(),
      h("nav", { "aria-label": "ক্লায়েন্ট" },
        row(null, "সব কাজ"), row(data.me.id, "আমার নিজের"),
        h("h2", {}, "ক্লায়েন্ট"),
        data.clients.map(c => row(c.id, c.name,
          h("button", { class: "icon-btn small", title: "PIN বদলান বা মুছুন", "aria-label": `${c.name}: PIN বদলান বা মুছুন`,
            onclick: () => clientDialog(c) }, icon("key")))),
        !data.clients.length && h("p", { class: "muted" }, "এখনো কেউ নেই। সাইটের লিংকটা ক্লায়েন্টকে পাঠান।")));
  }

  function renderBoard() {
    document.querySelector(".board").replaceChildren(...COLUMNS.map(([key, label, empty]) => {
      const tasks = visible(key);
      const list = h("div", { class: "cards" }, tasks.map((t, i) => card(t, tasks[i - 1])),
        !tasks.length && h("p", { class: "empty" }, query ? "কিছু পাওয়া যায়নি" : empty));
      const col = h("section", { class: "col " + key, "aria-label": label },
        h("h2", {}, h("i", { class: "dot" }), label, h("span", { class: "count" }, bn(tasks.length))), list,
        (key === "list" || key === "high") &&
          h("button", { class: "add", onclick: () => taskDialog(null, key === "high") }, icon("plus"), "কাজ যোগ করুন"));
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

  function card(t, prev) {
    const { admin } = data.me, done = t.status === "done";
    const canEdit = admin || t.status === "list" || t.status === "high";
    const now = new Date(), today = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const late = t.due && !done && t.due < today;
    const el = h("article", { class: "card" + (done ? " is-done" : ""), "data-id": t.id, draggable: admin ? "true" : null },
      admin
        ? h("button", { class: "tick", title: done ? "আবার চালু করুন" : "কমপ্লিট করুন", "aria-label": `${t.title}: ${done ? "আবার চালু করুন" : "কমপ্লিট করুন"}`,
            onclick: () => move(t.id, done ? "doing" : "done") }, icon("check"))
        : h("span", { class: "tick" }, icon("check")),
      h("div", { class: "body" },
        h("h3", {}, t.title),
        t.details && h("p", { class: "details" }, linkify(t.details)),
        admin && h("span", { class: "owner" }, h("i", { class: "gem " + colorOf(t.owner_id) }), ownerName(t.owner_id)),
        t.due && h("span", { class: "due" + (late ? " late" : "") }, icon("clock"),
          dayFmt.format(new Date(t.due + "T00:00")) + (late ? " · সময় পেরিয়েছে" : t.due === today && !done ? " · আজ" : "")),
        canEdit && h("div", { class: "tools" },
          admin && h("select", { "aria-label": `${t.title}: কোথায় সরাবেন`, onchange: e => move(t.id, e.target.value) },
            COLUMNS.map(([k, l]) => h("option", { value: k, selected: k === t.status }, l))),
          admin && prev && !done && h("button", { class: "icon-btn small", title: "এক ধাপ আগে নিন", "aria-label": `${t.title}: এক ধাপ আগে নিন`,
            onclick: () => move(t.id, t.status, prev.id) }, icon("up")),
          h("button", { class: "icon-btn small", title: "এডিট", "aria-label": `${t.title}: এডিট`, onclick: () => taskDialog(t) }, icon("edit")))));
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
    const title = h("input", { id: "t-title", required: true, maxlength: 200, value: t?.title || "", placeholder: "যেমন: ফেসবুক ব্যানার ডিজাইন" });
    const details = h("textarea", { id: "t-details", rows: 4, maxlength: 4000, placeholder: "কী লাগবে, রেফারেন্স লিংক ইত্যাদি", value: t?.details || "" });
    const due = h("input", { id: "t-due", type: "date", value: t?.due || "" });
    const prio = h("input", { id: "t-high", type: "checkbox" });
    prio.checked = t ? t.status === "high" : high;
    const owner = admin && !t && h("select", { id: "t-owner" },
      [data.me, ...data.clients].map(c => h("option", { value: c.id, selected: c.id === filter }, ownerName(c.id))));
    const save = h("button", { class: "btn primary" }, t ? "সেভ করুন" : "যোগ করুন");
    const d = openDialog(h("form", { onsubmit: async e => {
      e.preventDefault(); save.disabled = true;
      const res = await act("todo_save", { p_id: t?.id || null, p_title: title.value, p_details: details.value,
        p_due: due.value || null, p_high: prio.checked, p_owner: owner ? owner.value : null }, t ? "সেভ হয়েছে" : "কাজ যোগ হয়েছে");
      save.disabled = false;
      if (!res.error) d.close();
    } },
      h("h2", {}, t ? "কাজ এডিট" : "নতুন কাজ"),
      h("label", { for: "t-title" }, "কাজের নাম"), title,
      h("label", { for: "t-details" }, "বিস্তারিত (না দিলেও চলে)"), details,
      owner && [h("label", { for: "t-owner" }, "কার কাজ"), owner],
      h("label", { for: "t-due" }, "কবের মধ্যে লাগবে (না দিলেও চলে)"), due,
      early && h("label", { class: "check" }, prio, "হাই প্রায়োরিটি, এটা জরুরি"),
      h("div", { class: "actions" },
        t && h("button", { type: "button", class: "btn danger", onclick: async () => {
          if (!confirm(`“${t.title}” মুছে ফেলবেন?`)) return;
          const res = await act("todo_delete", { p_id: t.id }, "মুছে ফেলা হয়েছে");
          if (!res.error) d.close();
        } }, "মুছুন"),
        h("button", { type: "button", class: "btn", onclick: () => d.close() }, "বাতিল"), save)));
    title.focus();
  }
  function clientDialog(c) {
    const pin = h("input", { id: "c-pin", inputmode: "numeric", maxlength: 4, class: "pin", autocomplete: "off", required: true });
    const d = openDialog(h("form", { onsubmit: async e => {
      e.preventDefault();
      const res = await act("todo_client", { p_id: c.id, p_pin: digits(pin.value.trim()) }, "নতুন PIN সেট হয়েছে");
      if (!res.error) d.close();
    } },
      h("h2", {}, c.name),
      c.locked && h("p", { class: "error" }, "ভুল PIN এর কারণে লক হয়ে আছে। নতুন PIN দিলে খুলে যাবে।"),
      h("label", { for: "c-pin" }, "নতুন PIN (৩ বা ৪ সংখ্যা)"), pin,
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn danger", onclick: async () => {
          if (!confirm(`${c.name} এবং তার সব কাজ মুছে যাবে। আর ফেরানো যাবে না। মুছবেন?`)) return;
          const res = await act("todo_client", { p_id: c.id, p_delete: true }, "ক্লায়েন্ট মুছে ফেলা হয়েছে");
          if (!res.error) d.close();
        } }, "ক্লায়েন্ট মুছুন"),
        h("button", { type: "button", class: "btn", onclick: () => d.close() }, "বাতিল"),
        h("button", { class: "btn primary" }, "PIN বদলান"))));
  }

  // ---------- start ----------
  document.title = APP_NAME;
  const idle = () => data && !document.hidden && !dragId && !document.querySelector("dialog") && document.activeElement?.tagName !== "SELECT";
  setInterval(() => { if (idle()) refresh(true); }, 15000);
  document.addEventListener("visibilitychange", () => { if (idle()) refresh(true); });
  if (localStorage.getItem(TOKEN)) refresh(); else showLogin();
})();
