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
    logoLine: "M7.4 8.6h8.2", logoTick: "M10.6 18.4l5.4 5.4L24.6 8.6",
    grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", user: "M12 4a4 4 0 100 8 4 4 0 000-8zM4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5",
    image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9h.01", left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7",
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
  // একটা কাজের লাইন আর তার পাশ দিয়ে ওঠা টিক, মিলে "T"। একই আঁকা icons/ আর favicon এও আছে
  function logo() {
    const line = icon("logoLine"), tick = line.firstChild.cloneNode();
    tick.setAttribute("d", PATHS.logoTick); line.append(tick);
    line.setAttribute("viewBox", "0 0 32 32");
    return h("div", { class: "logo" }, h("span", { class: "mark" }, line), APP_NAME);
  }
  const colorOf = id => "h" + [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
  const avatar = (id, name) => h("span", { class: "avatar " + colorOf(id), "aria-hidden": "true" }, [...name.trim()][0] || "?");
  function toast(msg) {
    // popover হিসেবে দেখাই, নইলে খোলা ফর্মের নিচে ঢাকা পড়ে
    const top = "showPopover" in $toast;
    if (top) { $toast.popover = "manual"; if ($toast.matches(":popover-open")) $toast.hidePopover(); $toast.showPopover(); }
    $toast.textContent = msg; $toast.className = "show";
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { $toast.className = ""; if (top) $toast.hidePopover(); }, 4000);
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
    thumbs.clear(); full.clear(); wanted.clear(); loading.clear(); markDrop(null);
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

  // ---------- images ----------
  const JPEG = "data:image/jpeg;base64,", MAX_IMAGES = 6;
  const thumbs = new Map(), full = new Map(), wanted = new Set(), loading = new Set();

  // বড় ছবি ব্রাউজারেই ছোট করি, যাতে দ্রুত যায় আর ডাটাবেস না ভরে
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const w = img.naturalWidth, hgt = img.naturalHeight;
      if (!w || !hgt) throw new Error("empty image");
      const draw = (scale, quality) => {
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(hgt * scale));
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL("image/jpeg", quality);
        if (!out.startsWith(JPEG)) throw new Error("encode failed");
        return out.slice(JPEG.length);
      };
      // মোট pixel ধরে সীমা, তাই লম্বা স্ক্রিনশটের লেখাও পড়া যায়
      let scale = Math.min(1, Math.sqrt(4e6 / (w * hgt)), 6000 / Math.max(w, hgt)), out = draw(scale, .86);
      for (let i = 0; out.length > 1.2e6 && i < 6; i++) out = draw(scale *= .8, .78);
      let small = Math.min(1, 420 / Math.min(w, hgt), 900 / Math.max(w, hgt)), thumb = draw(small, .72);
      for (let i = 0; thumb.length > 8e4 && i < 6; i++) thumb = draw(small *= .75, .65);
      return { data: out, thumb };
    } finally { URL.revokeObjectURL(url); }
  }

  function thumbImg(id) {
    const img = h("img", { alt: "", draggable: "false", "data-thumb": id });
    if (thumbs.has(id)) img.src = JPEG + thumbs.get(id);
    else if (!loading.has(id)) { if (!wanted.size) setTimeout(loadThumbs); wanted.add(id); }
    return img;
  }
  async function loadThumbs() {
    const ids = [...wanted]; wanted.clear();
    ids.forEach(id => loading.add(id));
    for (let i = 0; i < ids.length; i += 40) {
      const part = ids.slice(i, i + 40), res = await rpc("todo_thumbs", { p_ids: part });
      part.forEach(id => loading.delete(id));
      if (!data) return;
      for (const [id, b64] of Object.entries(res.thumbs || {})) {
        thumbs.set(id, b64);
        document.querySelectorAll(`img[data-thumb="${id}"]`).forEach(el => el.src = JPEG + b64);
      }
    }
  }

  // বোর্ডের যেকোনো জায়গায় ছবি ছাড়লে নতুন কাজ, কোনো কার্ডের ওপর ছাড়লে সেই কাজে যোগ হয়
  const hasFiles = e => !dragId && e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  const editable = t => data.me.admin || t.status === "list" || t.status === "high";
  const cardUnder = e => {
    const t = data?.tasks.find(x => x.id === e.target.closest?.(".card")?.dataset.id);
    return t && editable(t) ? t : null;
  };
  function markDrop(e) {
    const dialog = document.querySelector("dialog"), can = !!e && data?.images && (!dialog || !!dialog.addFiles);
    document.querySelectorAll(".file-over").forEach(el => el.classList.remove("file-over"));
    document.body.classList.toggle("file-drag", !!can && !dialog);
    if (!can) return;
    if (dialog) dialog.classList.add("file-over");
    else if (cardUnder(e)) e.target.closest(".card").classList.add("file-over");
  }
  function takeFiles(list, e) {
    const files = [...list].filter(f => f.type.startsWith("image/")), dialog = document.querySelector("dialog");
    if (!data?.images || (dialog && !dialog.addFiles)) return;
    if (!files.length) return toast(L.errors.bad_image);
    if (dialog) dialog.addFiles(files); else taskDialog(e ? cardUnder(e) : null, false, files);
  }
  // লগইন পেজেও আটকাই, নইলে ছবি ছাড়লে ব্রাউজার সাইট ছেড়ে ছবিটা খুলে ফেলে
  document.addEventListener("dragover", e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = "copy"; markDrop(e);
  });
  document.addEventListener("dragleave", e => { if (!e.relatedTarget) markDrop(null); });
  document.addEventListener("drop", e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); markDrop(null); takeFiles(e.dataTransfer.files, e);
  });
  document.addEventListener("paste", e => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.some(f => f.type.startsWith("image/")) || e.clipboardData.types.includes("text/plain")) return;
    e.preventDefault(); takeFiles(files);
  });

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
        h("div", { class: "drop-hint", "aria-hidden": "true" }, h("span", {}, icon("image"), L.dropPage)),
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
    const canEdit = editable(t);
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
        t.images?.length > 0 && h("div", { class: "shots n" + Math.min(t.images.length, 3) }, t.images.slice(0, 3).map((id, n) =>
          h("button", { class: "shot", title: L.openImage, "aria-label": `${t.title}: ${L.openImage} ${num(n + 1)}`, onclick: () => lightbox(t, n) },
            thumbImg(id), n === 2 && t.images.length > 3 && h("span", {}, "+" + num(t.images.length - 3))))),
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
  function taskDialog(t = null, high = false, files = []) {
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

    // সেভ চাপার আগে পর্যন্ত ছবি যোগ/বাদ শুধু ফর্মেই থাকে
    let taskId = t?.id || null;
    let shots = (t?.images || []).map(id => ({ id }));
    const removed = [];
    const grid = h("div", { class: "shots-edit" });
    const picker = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, id: "t-files",
      onchange: async () => { const files = [...picker.files]; picker.value = ""; await addFiles(files); } });
    const drawShots = () => grid.replaceChildren(
      ...shots.map(s => h("div", { class: "shot" }, s.id ? thumbImg(s.id) : h("img", { src: JPEG + s.thumb, alt: "", draggable: "false" }),
        h("button", { type: "button", title: L.removeImage, "aria-label": L.removeImage, onclick: () => {
          shots = shots.filter(x => x !== s); if (s.id) removed.push(s.id); drawShots();
        } }, icon("close")))),
      shots.length < MAX_IMAGES && h("button", { type: "button", class: "drop" + (shots.length ? " small" : ""), onclick: () => picker.click(), "aria-label": L.choose },
        icon("image"), !shots.length && h("span", {}, L.dropHere, h("b", {}, L.choose))) || "");
    async function addFiles(files) {
      for (const f of files) {
        if (shots.length >= MAX_IMAGES) { toast(L.errors.too_many_images); break; }
        try {
          const s = await shrink(f);
          if (shots.length < MAX_IMAGES) shots.push(s);
          drawShots();
        } catch (e) { console.warn("image", e); toast(L.errors.bad_image); }
      }
    }
    drawShots();

    async function submit() {
      const label = [...save.childNodes];
      const step = async (fn, args) => {
        version++;
        const res = await rpc(fn, args);
        if (res.error === "auth") signedOut(); else if (res.error) toast(message(res));
        return res.error ? null : res;
      };
      save.disabled = true;
      const ok = await (async () => {
        const res = await step("todo_save", { p_id: taskId, p_title: title.value, p_details: details.value,
          p_due: due.value || null, p_high: prio.checked, p_owner: owner ? owner.value : null });
        if (!res) return false;
        taskId = taskId || res.id;      // মাঝপথে ছবি আটকালে আবার চাপলে নতুন কাজ না খুলে এটাতেই যাবে
        if (owner) owner.disabled = true;
        while (removed.length) { if (!await step("todo_image_delete", { p_id: removed[0] })) return false; removed.shift(); }
        const fresh = shots.filter(s => !s.id);
        for (const [i, s] of fresh.entries()) {
          save.replaceChildren(L.uploading(num(i + 1), num(fresh.length)));
          const up = await step("todo_image_add", { p_task: taskId, p_data: s.data, p_thumb: s.thumb });
          if (!up) return false;
          thumbs.set(up.id, s.thumb); s.id = up.id;
        }
        return true;
      })();
      save.disabled = false; save.replaceChildren(...label);
      if (!data) return;                // লগআউট হয়ে গেছে
      if (ok) { d.close(); toast(t ? L.saved : L.added); }
      await refresh();
    }

    const d = openDialog(h("form", { class: "task-form", onsubmit: e => { e.preventDefault(); submit();
    } },
      h("header", {},
        h("div", {}, h("h2", { id: "t-head" }, t ? L.editTask : L.newTask),
          t ? null : h("p", { class: "muted" }, admin ? L.subNewAdmin : L.subNew)),
        h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.close() }, icon("close"))),
      h("div", { class: "fields" },
        h("div", { class: "field" }, h("label", { for: "t-title" }, L.titleLabel), title),
        h("div", { class: "field" }, h("label", { for: "t-details" }, L.details, optional()), details),
        data.images && h("div", { class: "field" }, h("label", { for: "t-files" }, L.images, optional()), picker, grid),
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
    if (data.images) d.addFiles = addFiles;
    title.focus();
    if (files.length) addFiles(files);
  }
  function lightbox(t, start) {
    let at = start;
    const img = h("img", { alt: t.title, draggable: "false" }), count = h("span", { class: "count" });
    const show = async () => {
      const id = t.images[at];
      count.textContent = t.images.length > 1 ? `${num(at + 1)} / ${num(t.images.length)}` : "";
      img.src = JPEG + (thumbs.get(id) || ""); img.classList.add("loading");
      if (!full.has(id)) {
        const res = await rpc("todo_image", { p_id: id });
        if (res.error) { if (d.open) toast(message(res)); return; }
        full.set(id, res.data);
      }
      if (t.images[at] === id) { img.src = JPEG + full.get(id); img.classList.remove("loading"); }
    };
    const go = n => { at = (at + n + t.images.length) % t.images.length; show(); };
    const many = t.images.length > 1;
    const d = openDialog(
      h("header", {}, h("h2", {}, t.title), count,
        h("button", { class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.close() }, icon("close"))),
      h("div", { class: "stage", onclick: e => { if (e.target === e.currentTarget) d.close(); } }, img),
      many && h("button", { class: "icon-btn nav prev", title: L.prev, "aria-label": L.prev, onclick: () => go(-1) }, icon("left")),
      many && h("button", { class: "icon-btn nav next", title: L.next, "aria-label": L.next, onclick: () => go(1) }, icon("right")));
    d.classList.add("lightbox");
    d.addEventListener("keydown", e => { if (many && e.key === "ArrowLeft") go(-1); if (many && e.key === "ArrowRight") go(1); });
    show();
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
