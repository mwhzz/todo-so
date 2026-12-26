(() => {
  "use strict";
  const { APP_NAME, SUPABASE_URL, SUPABASE_KEY } = window.CONFIG;
  const DEMO = !SUPABASE_URL || !SUPABASE_KEY;
  const DRAFT = "todo-draft-";             // না পাঠানো কমেন্ট, এই ডিভাইসেই থাকে
  // কোন কোম্পানির workspace: লিংকের ?w=, সেটা না থাকলে এই ডিভাইসে শেষ যেটা খোলা হয়েছে। "" মানে মূল workspace
  const SPACE_KEY = DEMO ? "todo-demo-space" : "todo-space";
  const slugOf = s => { s = (s || "").trim().toLowerCase(); return s === "main" ? "" : s; };
  const SPACE = slugOf(new URLSearchParams(location.search).get("w") ?? localStorage.getItem(SPACE_KEY));
  const tokenKey = slug => (DEMO ? "todo-demo-token" : "todo-token") + (slug ? "-" + slug : "");
  const TOKEN = tokenKey(SPACE);
  const linkOf = slug => location.origin + location.pathname + (slug ? "?w=" + slug : "");
  const remember = slug => slug ? localStorage.setItem(SPACE_KEY, slug) : localStorage.removeItem(SPACE_KEY);
  // হোম স্ক্রিনের অ্যাপ ?w= ছাড়াই খোলে, তাই মনে রাখি
  if (SPACE && !localStorage.getItem(tokenKey(""))) remember(SPACE);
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

  let data = null, snapshot = "", filter = null, company = null, query = "", allDone = false, version = 0, dragId = null, entered = false;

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
    el.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
    return el;
  }
  const PATHS = {
    plus: "M12 5v14M5 12h14", check: "M6 12.5l4 4 8-9", down: "M6 9l6 6 6-6", up: "M12 19V5M6 11l6-6 6 6",
    clock: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2", edit: "M4 20h4L19 9l-4-4L4 16v4z",
    search: "M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4", key: "M8 11a4 4 0 100 8 4 4 0 000-8zM11 12l8-8M16 7l3 3",
    logoLine: "M7.4 8.6h8.2", logoTick: "M10.6 18.4l5.4 5.4L24.6 8.6",
    grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", user: "M12 4a4 4 0 100 8 4 4 0 000-8zM4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5",
    bell: "M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 21h4",
    chat: "M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-7l-5 4v-4H5a1 1 0 01-1-1V6a1 1 0 011-1z",
    image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9h.01", left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7",
    trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5",
    download: "M12 4v11M7 11l5 5 5-5M5 20h14",
    close: "M6 6l12 12M18 6L6 18", flag: "M6 21V4h11l-2 4 2 4H6", list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
    out: "M14 4h5v16h-5M4 12h11M11 8l4 4-4 4",
    gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 100 4 2 2 0 000-4zM9 15a2 2 0 100 4 2 2 0 000-4z",
    building: "M5 20V5h9v15M14 10h5v10M3 20h18M8 9h3M8 13h3",
    box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", file: "M7 3h7l4 4v14H7zM14 3v4h4",
    copy: "M9 9h10v11H9zM15 9V4H5v11h4",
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
  // "• " দিয়ে শুরু লাইনগুলো আসল লিস্ট হিসেবে দেখায়, বাকিটা যেমন লেখা তেমনই।
  // পয়েন্টের ঠিক নিচের সাধারণ লাইন ওই পয়েন্টেরই অংশ; ফাঁকা লাইন দিলে লিস্ট শেষ
  const BULLET = "• ", isItem = /^\s*[•*-]\s+/, emptyItem = /^\s*•\s*$/;
  function rich(text) {
    const out = [];
    let ul = null, plain = [];
    const flush = () => { if (plain.join("").trim()) out.push(h("p", {}, linkify(plain.join("\n").trim()))); plain = []; };
    for (const line of text.split("\n")) {
      if (isItem.test(line)) {
        if (!ul) { flush(); out.push(ul = h("ul", {})); }
        ul.append(h("li", {}, linkify(line.replace(isItem, ""))));
      } else if (ul && line.trim()) ul.lastChild.append("\n", ...linkify(line.trim()));
      else { ul = null; plain.push(line); }
    }
    flush();
    return out;
  }
  // Enter চাপলে সাধারণ লেখাই চলে। "নতুন লিস্ট" চাপলে যে লাইনে আছি সেটা পয়েন্ট হয়, আগে থেকেই পয়েন্ট হলে নিচে নতুন পয়েন্ট
  function listArea(el) {
    let used = false;
    el.addEventListener("focus", () => used = true);
    const put = (from, to, text) => {     // execCommand এ লিখলে Ctrl+Z ঠিকমতো কাজ করে
      el.setSelectionRange(from, to);
      if (!document.execCommand(text ? "insertText" : "delete", false, text)) el.setRangeText(text, from, to, "end");
    };
    const btn = h("button", { type: "button", class: "list-btn", onmousedown: e => e.preventDefault(), onclick: () => {
      const v = el.value, a = used ? el.selectionStart : v.length, b = used ? el.selectionEnd : v.length;
      const from = a ? v.lastIndexOf("\n", a - 1) + 1 : 0, end = v.indexOf("\n", b), to = end < 0 ? v.length : end;
      const lines = v.slice(from, to).split("\n");
      el.focus();
      if (lines.length > 1) put(from, to, lines.map(l => !l.trim() || isItem.test(l) ? l : BULLET + l.trim()).join("\n"));
      else if (emptyItem.test(lines[0])) put(from, to, "");
      else if (isItem.test(lines[0])) put(to, to, "\n" + BULLET);
      else put(from, to, BULLET + lines[0].trim());
    } }, icon("list"), L.newList);
    return { btn, clean: () => el.value.split("\n").filter(l => !emptyItem.test(l)).join("\n").trim() };
  }
  // একটা কাজের লাইন আর তার পাশ দিয়ে ওঠা টিক, মিলে "T"। একই আঁকা icons/ আর favicon এও আছে
  // নিজের লোগো দিলে সেটা, না দিলে অন্য কোম্পানির নামের প্রথম অক্ষর
  function logo(sp = data?.space) {
    const own = sp && (sp.logo || sp.logo_id || !sp.home);
    if (own) return h("div", { class: "logo" }, h("span", { class: "co-logo " + (sp.logo || sp.logo_id ? "" : colorOf(sp.name)), "aria-hidden": "true" },
      sp.logo ? h("img", { src: JPEG + sp.logo, alt: "" }) : sp.logo_id ? thumbImg(sp.logo_id) : [...sp.name][0]), h("span", { class: "logo-name" }, sp.name));
    const line = icon("logoLine"), tick = line.firstChild.cloneNode();
    tick.setAttribute("d", PATHS.logoTick); line.append(tick);
    line.setAttribute("viewBox", "0 0 32 32");
    return h("div", { class: "logo" }, h("span", { class: "mark" }, line), h("span", { class: "logo-name" }, sp?.name || APP_NAME));
  }
  const colorOf = id => "h" + [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
  const photoOf = id => (id === data.me.id ? data.me : data.clients.find(c => c.id === id))?.photo_id;
  const avatar = (id, name, photo = photoOf(id)) => h("span", { class: "avatar " + (photo ? "pic" : colorOf(id)), "aria-hidden": "true" },
    photo ? thumbImg(photo) : [...name.trim()][0] || "?");
  function toast(msg, action) {
    // popover হিসেবে দেখাই, নইলে খোলা ফর্মের নিচে ঢাকা পড়ে
    const top = "showPopover" in $toast;
    const hide = () => { $toast.className = ""; toast.action = false; if (top && $toast.matches(":popover-open")) $toast.hidePopover(); };
    clearTimeout(toast.t); hide();
    if (top) { $toast.popover = "manual"; $toast.showPopover(); }
    $toast.replaceChildren(h("span", {}, msg), ...[action].flat().filter(Boolean).map(a => h("button", { type: "button", onclick: () => { hide(); a.run(); } }, a.label)));
    $toast.className = "show"; toast.action = !!action;
    toast.t = setTimeout(hide, action ? 7000 : 4000);
  }
  const appName = () => data?.space?.name || space?.name || APP_NAME;
  function message(res) {
    return res.error === "locked"
      ? L.locked(num(res.minutes))
      : L.errors[res.error] || L.errors.other;
  }

  // ---------- server ----------
  async function rpc(fn, args = {}) {
    const body = ["todo_login", "todo_space", "todo_space_new"].includes(fn) ? args : { p_token: localStorage.getItem(TOKEN) || "", ...args };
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
    const s = JSON.stringify(res), first = !data;
    if (s === snapshot) return openPending();
    const before = data && seen ? newTasks().length : null;
    snapshot = s; data = res;
    syncSeen();
    if (filter && filter !== res.me.id && !res.clients.some(c => c.id === filter)) filter = null;
    if (company && company !== "none" && companyOf(company)?.owner_id !== scopeOwner()) company = null;
    render();
    const now = newTasks().length;
    if (before !== null && now > before && !toast.action) toast(L.arrived(num(now)));
    openPending();
    if (first && pushIsOn()) subscribe(data.push.key).catch(e => console.warn("push", e));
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
    Object.keys(localStorage).filter(k => k.startsWith(DRAFT)).forEach(k => localStorage.removeItem(k));
    thumbs.clear(); full.clear(); wanted.clear(); loading.clear(); markDrop(null);
    data = null; seen = null; mine.clear(); entered = false; snapshot = ""; filter = null; company = null; query = ""; allDone = inboxAll = false;
    document.title = appName(); navigator.clearAppBadge?.().catch(() => {});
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
  const JPEG = "data:image/jpeg;base64,", MAX_IMAGES = 10;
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
      // সার্ভারে জায়গা মোট ৫০০ MB, তাই একটা ছবি প্রায় ৩০০ KB এর মধ্যে রাখি।
      // মোট pixel ধরে সীমা, তাই লম্বা স্ক্রিনশটের লেখাও পড়া যায়
      let scale = Math.min(1, Math.sqrt(2.2e6 / (w * hgt)), 5000 / Math.max(w, hgt)), out = draw(scale, .78);
      for (let i = 0; out.length > 4.2e5 && i < 7; i++) out = draw(scale *= .88, .7);
      let small = Math.min(1, 360 / Math.min(w, hgt), 760 / Math.max(w, hgt)), thumb = draw(small, .66);
      for (let i = 0; thumb.length > 5.5e4 && i < 6; i++) thumb = draw(small *= .8, .6);
      return { data: out, thumb };
    } finally { URL.revokeObjectURL(url); }
  }

  // চারকোনা ছোট ছবি। লোগো পুরোটা ধরে, আর মানুষের ছবি (cover) মাঝখান থেকে কেটে পুরো ঘর ভরে
  async function shrinkSquare(file, cover) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const c = document.createElement("canvas"), g = c.getContext("2d"), side = c.width = c.height = 256;
      const w = img.naturalWidth, t = img.naturalHeight, k = side / Math[cover ? "min" : "max"](w, t);
      if (!w || !t) throw new Error("empty image");
      g.fillStyle = "#fff"; g.fillRect(0, 0, side, side);
      g.drawImage(img, (side - w * k) / 2, (side - t * k) / 2, w * k, t * k);
      const out = c.toDataURL("image/jpeg", .8);
      if (!out.startsWith(JPEG)) throw new Error("encode failed");
      return out.slice(JPEG.length);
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
  // setup.sql এর todo_can_edit আর todo_can_run এর একই নিয়ম
  const editable = t => data.me.admin || (t.owner_id === data.me.id && (data.me.worker || t.status === "list" || t.status === "high"));
  const canRun = t => data.me.admin || (!!data.me.worker && t.assignee_id === data.me.id);
  const cardUnder = e => {
    const t = data?.tasks.find(x => x.id === e.target.closest?.(".card")?.dataset.id);
    return t && (editable(t) || data.comments) ? t : null;
  };
  const topDialog = () => [...document.querySelectorAll("dialog")].at(-1);
  function markDrop(e) {
    const dialog = topDialog(), can = !!e && data?.images && (!dialog || !!dialog.addFiles);
    document.querySelectorAll(".file-over").forEach(el => el.classList.remove("file-over"));
    document.body.classList.toggle("file-drag", !!can && !dialog);
    if (!can) return;
    if (dialog) dialog.classList.add("file-over");
    else if (cardUnder(e)) e.target.closest(".card").classList.add("file-over");
  }
  function takeFiles(list, e) {
    const dialog = topDialog(), files = [...list].filter(f => dialog?.anyFile || f.type.startsWith("image/"));
    if (!data?.images || (dialog && !dialog.addFiles)) return;
    if (!files.length) return toast(L.errors.bad_image);
    if (dialog) return dialog.addFiles(files);
    const t = e ? cardUnder(e) : null;
    if (t && !editable(t)) detailDialog(t.id, files); else taskDialog(t, false, files);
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
  function iosDialog(why) {
    const d = openDialog(h("h2", {}, L.iosTitle), why && h("p", { class: "ios-why" }, why), h("ol", { class: "steps" }, [...L.iosSteps, SPACE && L.iosSpace(SPACE)].filter(Boolean).map(s => h("li", {}, s))),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => d.close() }, L.close)));
  }
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; syncInstall(); });
  addEventListener("appinstalled", () => { installPrompt = null; syncInstall(); });
  if ("serviceWorker" in navigator && location.protocol.startsWith("http"))
    navigator.serviceWorker.register("sw.js").catch(e => console.warn("service worker", e));

  // ---------- নোটিফিকেশন ----------
  const NOTIFY = SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/notify";
  const canPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && location.protocol.startsWith("http");
  const pushFlag = () => "todo-push-" + data.me.id;
  const pushIsOn = () => !!data.push && canPush && Notification.permission === "granted" && localStorage.getItem(pushFlag()) === "on";
  // key সবার জন্য একটাই, মূল workspace এর অ্যাডমিন একবার চালু করলে বাকি সবাই পারে
  const pushOwner = () => data.me.root ?? data.me.admin;
  const pushOffered = () => !!data.push && (pushOwner() || !!data.push.key) && (canPush || (ios && !standalone));
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  async function subscribe(key) {
    const reg = await navigator.serviceWorker.ready, opts = { userVisibleOnly: true, applicationServerKey: key };
    let sub;
    try { sub = await reg.pushManager.subscribe(opts); }
    catch (e) {                          // আগের অন্য key দিয়ে নেওয়া থাকলে নতুন করে নিই
      const old = await reg.pushManager.getSubscription();
      if (!old) throw e;
      await old.unsubscribe(); sub = await reg.pushManager.subscribe(opts);
    }
    const res = await rpc("todo_push_on", { p_endpoint: sub.endpoint, p_p256dh: b64url(sub.getKey("p256dh")), p_auth: b64url(sub.getKey("auth")), p_lang: lang });
    if (res.error) throw new Error(res.error);
  }
  async function pushKey() {
    if (!pushOwner()) return data.push.key;
    // মাঝখানে key আগে থেকে থাকলে সার্ভার পুরনোটাই ফেরত দেয়
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const res = await rpc("todo_push_setup", { p_url: NOTIFY, p_apikey: SUPABASE_KEY, p_subject: location.origin,
      p_public: b64url(await crypto.subtle.exportKey("raw", pair.publicKey)), p_private: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d });
    if (res.error) throw new Error(res.error);
    return data.push.key = res.key;
  }
  async function pushOn() {
    if (!canPush) { iosDialog(L.pushIos); return false; }
    if (await Notification.requestPermission() !== "granted") { toast(L.pushDenied); return false; }
    try {
      const up = await fetch(NOTIFY, { headers: { apikey: SUPABASE_KEY } }).then(r => r.ok, () => false);
      if (!up) { toast(L.pushNotReady); return false; }
      await subscribe(await pushKey());
    } catch (e) { console.error("push", e); toast(L.pushFailed); return false; }
    localStorage.setItem(pushFlag(), "on");
    await rpc("todo_push_test");
    toast(L.pushEnabled); render();
    return true;
  }
  async function pushOff() {
    localStorage.setItem(pushFlag(), "no");
    await rpc("todo_push_off");
    const reg = await navigator.serviceWorker.ready;
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    toast(L.pushDisabled); render();
  }
  function pushBanner() {
    if (!pushOffered() || localStorage.getItem(pushFlag()) || (canPush && Notification.permission === "denied")) return false;
    const on = h("button", { class: "btn", onclick: async () => { on.disabled = true; await pushOn(); on.disabled = false; } }, L.turnOn);
    return h("div", { class: "ask" }, icon("bell"), h("p", {}, data.me.admin ? L.pushAskAdmin : data.me.worker ? L.pushAskTeam : L.pushAsk), h("div", {}, on,
      h("button", { class: "icon-btn", title: L.notNow, "aria-label": L.notNow, onclick: () => { localStorage.setItem(pushFlag(), "no"); render(); } }, icon("close"))));
  }

  // নোটিফিকেশনে চাপলে সেই কাজটাই খোলে, লগইন লাগলে লগইনের পরে
  let pending = /^#task=([\w-]+)$/.exec(location.hash)?.[1] || null;
  if (pending) history.replaceState(null, "", location.pathname + location.search);
  function openPending() {
    if (!pending || !data) return;
    const id = pending, busy = [...document.querySelectorAll("dialog")];
    if (busy.some(d => d.dirty?.())) return;      // লেখা হারাবে না; ফর্ম বন্ধ হলে পরে খোলা যাবে
    pending = null;
    busy.forEach(d => d.close());
    detailDialog(id);
  }
  navigator.serviceWorker?.addEventListener("message", e => {
    if (e.data?.type === "open" && slugOf(e.data.space) !== SPACE)
      return location.assign("?w=" + slugOf(e.data.space) + "#task=" + e.data.task);
    if (!data || dragId) return;
    if (e.data?.type === "open") { pending = e.data.task; refresh(true); }
    if (e.data?.type === "refresh") { if (topDialog()) topDialog().reload?.(); else refresh(true); }
  });

  // ---------- login ----------
  let space = null;                       // লগইন পেজে দেখানোর নাম-লোগো; পুরনো setup.sql হলে {}
  const loadSpace = async () => {
    const res = await rpc("todo_space", SPACE ? { p_slug: SPACE } : {});
    if (res.error === "network") return {};
    return space = res.error === "server" ? {} : res;
  };
  const linkRow = (...links) => h("div", { class: "login-links" }, links);
  const textLink = (label, onclick) => h("button", { type: "button", class: "link", onclick }, label);
  function hero(title, redraw, brand = logo(space?.name ? space : null)) {
    return h("section", { class: "hero" },
      h("div", { class: "login-head" }, brand, langButton(redraw)),
      h("h1", {}, title),
      h("ol", { class: "stages" }, COLUMNS.map(k => h("li", { class: k }, L.cols[k], h("small", {}, L.stages[k])))));
  }
  function noSpace() {
    const res = space;
    $app.replaceChildren(h("main", { class: "login" }, hero(L.errors[res.error], noSpace, logo(null)),
      h("div", { class: "login-box" }, h("p", {}, res.error === "paused" ? L.pausedHelp : L.noSpaceHelp(SPACE)),
        h("button", { class: "btn primary", onclick: spaceDialog }, L.otherSpace),
        res.signup && textLink(L.makeSpace, showSignup),
        textLink(L.goHome, () => { remember(""); location.assign("?w="); }))));
  }
  // লিংক বা শুধু কোড, দুটোই নেয়
  function spaceDialog() {
    const code = h("input", { id: "w-code", required: true, autocomplete: "off", autocapitalize: "none", spellcheck: "false", placeholder: "acme" });
    const d = openDialog(h("form", { onsubmit: e => {
      e.preventDefault();
      const v = code.value.trim(), at = /[?&]w=([^&#\s]*)/.exec(v);
      const slug = slugOf(at ? at[1] : v.includes("/") ? "" : v);
      remember(slug); location.assign("?w=" + encodeURIComponent(slug));
    } }, h("h2", {}, L.otherSpace), h("label", { for: "w-code" }, L.spaceCode), code,
      h("div", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: () => d.close() }, L.cancel), h("button", { class: "btn primary" }, L.open))));
  }
  function showSignup(old) {
    const input = (id, props) => h("input", { id, required: true, autocomplete: "off", value: old?.[id] || "", ...props });
    const name = input("s-name", { maxlength: 60, placeholder: L.spacePh }), slug = input("s-slug", { maxlength: 30, autocapitalize: "none", spellcheck: "false", placeholder: "acme" });
    const admin = input("s-admin", { maxlength: 40, autocomplete: "username" }), pass = input("s-pass", { type: "password", maxlength: 72, minlength: 10, autocomplete: "new-password" });
    const error = h("p", { class: "error", role: "alert" }), submit = h("button", { class: "btn primary" }, L.createSpace), link = h("small", { class: "muted" });
    const tidy = v => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 30);
    let typed = !!slug.value;             // লিংকটা নিজে না লিখলে নাম থেকে বানাই
    const sync = () => link.textContent = linkOf(slug.value.replace(/-+$/, "") || "…").replace(/^https?:\/\//, "");
    name.addEventListener("input", () => { if (!typed) { slug.value = tidy(name.value).replace(/-+$/, ""); sync(); } });
    slug.addEventListener("input", () => { slug.value = tidy(slug.value); typed = !!slug.value; sync(); });
    const now = () => ({ "s-name": name.value, "s-slug": slug.value, "s-admin": admin.value, "s-pass": pass.value });
    sync();
    $app.replaceChildren(h("main", { class: "login" }, hero(L.signupTitle, () => showSignup(now()), logo(null)),
      h("form", { class: "login-box", onsubmit: async e => {
        e.preventDefault(); error.textContent = ""; submit.disabled = true;
        const res = await rpc("todo_space_new", { p_name: name.value, p_slug: slug.value.replace(/-+$/, ""), p_admin: admin.value, p_password: pass.value });
        submit.disabled = false;
        if (res.error) { error.textContent = message(res); return; }
        localStorage.setItem(tokenKey(res.slug), res.token); remember(res.slug); location.assign("?w=" + res.slug);
      } },
        h("label", { for: "s-name" }, L.spaceName), name,
        h("label", { for: "s-slug" }, L.spaceLink), slug, link,
        h("label", { for: "s-admin" }, L.yourName), admin,
        h("label", { for: "s-pass" }, L.newPassword.replace(/^New p/, "P")), pass,
        error, submit, h("p", { class: "hint" }, L.signupHint), textLink(L.haveSpace, () => space?.error ? noSpace() : showLogin()))));
    name.focus();
  }
  function showLogin(admin = false, name = "") {
    if (space?.error) return noSpace();
    if (!space) loadSpace().then(got => {
      if (data || !got.name && !got.error || !document.querySelector("#pin")) return;
      if (got.error) return noSpace();
      const n = document.querySelector("#name"), p = document.querySelector("#pin"), pin = p.value, onPin = document.activeElement === p;
      showLogin(p.maxLength > 4, n.value);          // লেখা আর কার্সর যেখানে ছিল সেখানেই থাকে
      const next = document.querySelector("#pin"); next.value = pin; if (onPin) next.focus();
    });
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
      const res = await rpc("todo_login", { p_name: nameIn.value, p_pin: pin, p_create: create, ...(SPACE && { p_space: SPACE }) });
      submit.disabled = false;
      if (res.token) { localStorage.setItem(TOKEN, res.token); remember(SPACE); return refresh(); }
      if (res.error === "no_user" && !admin) {
        fresh.replaceChildren(
          h("p", {}, L.noUser(nameIn.value.trim())),
          h("button", { type: "button", class: "btn", onclick: () => login(true) }, L.startNew));
        fresh.hidden = false;
        return;
      }
      error.textContent = res.error === "no_user" || (admin && res.error === "join_closed") || (admin && res.error === "wrong_pin")
        ? L.badLogin : message(res);
    }
    $app.replaceChildren(h("main", { class: "login" },
      hero(admin ? L.adminTitle : L.clientTitle, () => showLogin(admin, nameIn.value)),
      h("form", { class: "login-box", onsubmit: e => { e.preventDefault(); login(false); } },
        h("label", { for: "name" }, L.name), nameIn,
        h("label", { for: "pin" }, admin ? L.password : L.pin), pinIn,
        error, submit, fresh,
        !admin && h("p", { class: "hint" }, space?.join === false ? L.closedHint : L.firstTime),
        DEMO && h("p", { class: "demo-note" }, admin
          ? L.demoAdmin : L.demoClient),
        linkRow(textLink(admin ? L.asClient : L.asAdmin, () => showLogin(!admin, nameIn.value)),
          space?.name && textLink(L.otherSpace, spaceDialog)),
        space?.signup && h("div", { class: "own-space" }, h("p", {}, L.ownSpace), h("button", { type: "button", class: "btn", onclick: () => showSignup() }, L.makeSpace)),
        installButton())));
    nameIn.focus();
  }

  // ---------- board ----------
  // এখন বোর্ডে যা দেখানো হচ্ছে: বাছাই করা ক্লায়েন্ট, আর তার বাছাই করা কোম্পানি
  const companyOf = id => data.companies?.find(c => c.id === id);
  const team = () => data.clients.filter(c => c.worker);
  const isWorker = id => !!data.clients.find(c => c.id === id)?.worker;
  const belongs = (t, id) => !id || t.owner_id === id || t.assignee_id === id;
  // কোম্পানির সারি শুধু একজন ক্লায়েন্টের বোর্ডে মানায়; টিমের কাজে নানা জনের কোম্পানি থাকে
  const scopeOwner = () => data.me.admin ? (isWorker(filter) ? null : filter) : data.me.worker ? null : data.me.id;
  const inScope = t => belongs(t, filter) && (!company || (company === "none" ? !t.company_id : t.company_id === company));
  const openCount = id => data.tasks.filter(t => t.status !== "done" && belongs(t, id)).length;
  const ownerName = id => id === data.me.id ? L.mine : (data.clients.find(c => c.id === id) || {}).name || "";
  function visible(status) {
    const q = query.trim().toLowerCase();
    const list = data.tasks.filter(t => t.status === status && inScope(t) &&
      (!q || `${t.title} ${t.details} ${ownerName(t.owner_id)} ${t.assignee_id ? ownerName(t.assignee_id) : ""} ${companyOf(t.company_id)?.name || ""} ${(t.subs || []).map(s => s.title).join(" ")}`.toLowerCase().includes(q)));
    return status === "done" ? list.sort((a, b) => (b.done_at || "").localeCompare(a.done_at || "")) : list;
  }

  // ---------- অ্যাডমিনের কাজের সময় ----------
  // ঢাকার ফজর (সূর্য ১৮° নিচে) আর মাগরিব (সূর্যাস্ত), দিনের কত ঘণ্টায়। day: ঢাকার তারিখ, 1970 থেকে কত দিন
  function sunTimes(day) {
    const LAT = 23.81, LNG = 90.41, R = Math.PI / 180, sin = x => Math.sin(x * R), cos = x => Math.cos(x * R);
    const d = day - 10957, g = 357.529 + .98560028 * d, q = 280.459 + .98564736 * d, l = q + 1.915 * sin(g) + .02 * sin(2 * g);
    const dec = Math.asin(sin(23.439) * sin(l)) / R, ra = Math.atan2(cos(23.439) * sin(l), cos(l)) / R;
    const noon = 18 - LNG / 15 - ((q - ra + 180) % 360 - 180) / 15;
    const arc = a => Math.acos((-sin(a) - sin(LAT) * sin(dec)) / (cos(LAT) * cos(dec))) / R / 15;
    return { fajr: noon - arc(18), maghrib: noon + arc(.833) };
  }
  const PRAY = .5;                         // ফজরের ওয়াক্ত শুরুর কতক্ষণ (ঘণ্টা) পর নামাজ শেষ ধরা হবে
  function hoursNow() {
    const t = Date.now() / 36e5 + 6, day = Math.floor(t / 24), hour = t - day * 24, { fajr, maghrib } = sunTimes(day);
    const state = hour < fajr + PRAY ? "early" : hour < maghrib ? "open" : "over";
    return { state, key: day + state };
  }
  // লুকালে সময়ের অবস্থা না বদলানো পর্যন্ত লুকানো থাকে
  const HOURS_KEY = "todo-hours-hidden";
  function hoursNote() {
    const text = h("span", {}), box = h("div", { class: "hours", role: "status" }, icon("clock"), text,
      h("button", { type: "button", class: "icon-btn small", title: L.hoursHide, "aria-label": L.hoursHide,
        onclick: () => { localStorage.setItem(HOURS_KEY, hoursNow().key); draw(); } }, icon("close")));
    let shown;
    const draw = () => {
      const { state, key } = hoursNow();
      box.hidden = localStorage.getItem(HOURS_KEY) === key;
      if (shown === key) return;
      shown = key;
      box.classList.toggle("over", state !== "open");
      text.replaceChildren(h("b", {}, L.hoursTitle[state]), " ", L.hours[state]);
    };
    draw();
    drawHours = draw;
    return box;
  }
  let drawHours = () => {};
  setInterval(() => drawHours(), 30000);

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
          h(data.comments ? "button" : "span", { class: "who", title: data.comments ? `${me.name}: ${data.photos ? L.profile : me.admin ? L.accountAdmin : L.account}` : me.name,
            onclick: data.comments ? accountDialog : null }, avatar(me.id, me.name), h("span", {}, me.name)),
          h("button", { class: "icon-btn", title: L.signOut, "aria-label": L.signOut,
            onclick: async () => { await rpc("todo_logout"); signedOut(); } }, icon("out"))),
        h("div", { class: "bar" },
          h("div", { class: "heading" },
            h("h1", {}, me.admin ? (filter ? ownerName(filter) : L.all) : L.myTasks),
            h("span", { class: "muted" }, L.left(num(data.tasks.filter(t => t.status !== "done" && inScope(t)).length))),
            h("button", { class: "new-pill", hidden: true, title: L.markSeen, "aria-label": L.markSeen,
              onclick: () => markSeen(data.tasks.map(t => t.id), true) }, h("b", {}), icon("check"))),
          h("button", { class: "btn primary", onclick: () => taskDialog() }, icon("plus"), L.newTask)),
        // সাইটের মালিকের নিজের কাজের সময়, তাই শুধু মূল workspace এ
        data.space?.home !== false && hoursNote(),
        h("section", { class: "inbox", hidden: true, "aria-label": L.inbox, "aria-live": "polite" }),
        pushBanner(), starter(), companyBar(),
        h("nav", { class: "tabs", "aria-label": L.stagesNav }),
        h("div", { class: "board", onscroll: activeTab }))));
    renderBoard();
    if (entered || !phone.matches) document.querySelector(".board").scrollLeft = scroll;
    else goTo(Math.max(0, COLUMNS.findIndex(k => visible(k).length)));   // ফোনে প্রথম যে কলামে কাজ আছে
    entered = true; activeTab();
    window.scrollTo(0, pageY);
    if (searching) { search.focus(); search.setSelectionRange(caret, caret); }
  }

  // ---------- কোম্পানি ----------
  // লোগো বাছার ঘর। value: null = যেমন আছে, "" = বাদ, নইলে নতুন ছবি
  function logoPicker(id, current) {
    const picker = h("input", { type: "file", id, accept: "image/*", hidden: true, onchange: () => { const f = [...picker.files]; picker.value = ""; me.addFiles(f); } });
    const box = h("div", { class: "logo-edit" });
    const draw = () => {
      const { value } = me, has = value || (value === null && current);
      box.replaceChildren(h("button", { type: "button", class: has ? "co-logo" : "drop small", "aria-label": L.chooseLogo, onclick: () => picker.click() },
          value ? h("img", { src: JPEG + value, alt: "", draggable: "false" }) : has ? thumbImg(current) : icon("image")),
        h("button", { type: "button", class: "btn", onclick: () => picker.click() }, L.chooseLogo),
        has ? h("button", { type: "button", class: "icon-btn", title: L.removeLogo, "aria-label": L.removeLogo, onclick: () => { me.value = ""; draw(); } }, icon("close")) : "");
    };
    const me = { value: null, field: h("div", { class: "field" }, h("label", { for: id }, L.logo, h("small", {}, L.optional)), picker, box),
      addFiles: async files => {
        if (!files[0]) return;
        try { me.value = await shrinkSquare(files[0]); draw(); } catch (e) { console.warn("logo", e); toast(L.errors.bad_image); }
      } };
    draw();
    return me;
  }
  const companyLogo = c => h("span", { class: "co-logo " + (c.logo_id ? "" : colorOf(c.id)), "aria-hidden": "true" },
    c.logo_id ? thumbImg(c.logo_id) : [...c.name][0]);
  function companyBar() {
    const own = scopeOwner();
    if (!data.companies || !own) return false;
    const list = data.companies.filter(c => c.owner_id === own), mineAll = data.tasks.filter(t => t.owner_id === own && t.status !== "done");
    const pick = (id, label, extra) => h("button", { class: "co", "aria-pressed": String(company === id), "data-co": id && id !== "none" ? id : null,
      onclick: () => { company = id; render(); } }, extra, h("span", {}, label),
      h("b", {}, num(mineAll.filter(t => !id || (id === "none" ? !t.company_id : t.company_id === id)).length)));
    const now = company && companyOf(company);
    return h("section", { class: "companies", "aria-label": L.companies },
      h("div", { class: "co-row" },
        list.length > 0 && pick(null, L.allCompanies),
        list.map(c => pick(c.id, c.name, companyLogo(c))),
        list.length > 0 && data.tasks.some(t => t.owner_id === own && !t.company_id) && pick("none", L.noCompany),
        h("button", { class: "co add-co", onclick: () => companyDialog(null, own) }, icon("plus"), L.addCompany)),
      now && h("div", { class: "co-profile" }, companyLogo(now),
        h("div", {}, h("h2", {}, now.name), now.about && h("p", {}, linkify(now.about))),
        h("button", { class: "icon-btn", title: L.editCompany, "aria-label": L.editCompany, onclick: () => companyDialog(now) }, icon("edit"))));
  }
  function companyDialog(c, own) {
    const logo = logoPicker("co-file", c?.logo_id);
    const name = h("input", { id: "co-name", required: true, maxlength: 60, autocomplete: "off", value: c?.name || "", placeholder: L.companyPh });
    const about = h("textarea", { id: "co-about", rows: 4, maxlength: 2000, value: c?.about || "", placeholder: L.aboutPh });
    const save = h("button", { class: "btn primary" }, c ? L.save : L.addCompany);
    const d = openDialog(h("form", { class: "task-form", onsubmit: async e => {
      e.preventDefault(); save.disabled = true;
      const res = await rpc("todo_company_save", { p_id: c?.id || null, p_name: name.value, p_about: about.value, p_logo: logo.value, p_owner: own || null });
      save.disabled = false;
      if (res.error === "auth") return signedOut();
      if (res.error) return toast(message(res));
      if (!c) company = res.id;           // নতুন কোম্পানির বোর্ডেই নিয়ে যাই
      d.close(); toast(L.companySaved); version++; snapshot = ""; await refresh();
    } },
      h("header", {}, h("h2", { id: "co-head" }, c ? L.editCompany : L.newCompany),
        h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.tryClose() }, icon("close"))),
      h("div", { class: "fields" },
        h("div", { class: "field" }, h("label", { for: "co-name" }, L.companyName), name),
        logo.field,
        h("div", { class: "field" }, h("label", { for: "co-about" }, L.about, h("small", {}, L.optional)), about)),
      h("footer", { class: "actions" },
        c && h("button", { type: "button", class: "btn danger", onclick: async () => {
          if (!confirm(L.confirmCompany(c.name))) return;
          const res = await act("todo_company_delete", { p_id: c.id }, L.companyDeleted);
          if (!res.error) d.close();
        } }, L.delCompany),
        h("button", { type: "button", class: "btn", onclick: () => d.tryClose() }, L.cancel), save)));
    d.classList.add("task-dialog"); d.setAttribute("aria-labelledby", "co-head");
    const state = () => JSON.stringify([name.value.trim(), about.value.trim(), logo.value]), clean = state();
    guard(d, () => state() !== clean, () => save.disabled);
    d.addFiles = logo.addFiles; name.focus();
  }

  // ---------- ফোনের ট্যাব ----------
  const phone = matchMedia("(max-width: 600px)");
  const colStep = () => { const c = document.querySelectorAll(".col"); return c[1].offsetLeft - c[0].offsetLeft; };
  function goTo(i, smooth) {
    document.querySelector(".board").scrollTo({ left: i * colStep(), behavior: smooth ? "smooth" : "instant" });
  }
  function activeTab() {
    const board = document.querySelector(".board");
    if (!board?.children.length) return;
    const at = Math.round(board.scrollLeft / colStep());
    document.querySelectorAll(".tabs button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === at)));
  }

  function sidebar() {
    const row = (id, name, extra) => h("div", { class: "side-row" + (filter === id ? " on" : "") },
      h("button", { class: "side-main", "aria-pressed": String(filter === id), onclick: () => { filter = id; company = null; render(); } },
        !id ? icon("grid") : id === data.me.id ? icon("user") : avatar(id, name), h("span", {}, name),
        h("i", { class: "new-dot", "data-new-of": id || "" }), h("b", {}, num(openCount(id)))), extra);
    const people = list => list.map(c => row(c.id, c.name,
      h("button", { class: "icon-btn small", title: L.keyTitle, "aria-label": `${c.name}: ${L.keyTitle}`, onclick: () => clientDialog(c) }, icon("key"))));
    const link = (name, label, onclick) => h("div", { class: "side-row side-act" }, h("button", { class: "side-main", onclick }, icon(name), h("span", {}, label)));
    const clients = data.clients.filter(c => !c.worker);
    return h("aside", { class: "side" }, logo(),
      h("nav", { "aria-label": L.people },
        row(null, L.all), row(data.me.id, L.mine),
        // টিম কাজ করে, ক্লায়েন্ট কাজ দেয়; দুটো সবসময় আলাদা
        data.team && [h("h2", {}, L.team), people(team()), link("plus", L.addWorker, () => personDialog(true))],
        h("h2", {}, L.clients), people(clients),
        data.team ? link("plus", L.addClient, () => personDialog(false)) : !clients.length && h("p", { class: "muted" }, L.noClients),
        data.team && [h("h2", {}, L.space), link("gear", L.settings, settingsDialog), data.me.root && link("building", L.allSpaces, spacesDialog)]));
  }

  const DONE_SHOWN = 10;
  function renderBoard() {
    document.querySelector(".tabs").replaceChildren(...COLUMNS.map((k, i) =>
      h("button", { class: k, "data-key": k, onclick: () => goTo(i, true) }, h("b", {}, num(visible(k).length)), h("span", {}, L.tabs[k]))));
    document.querySelector(".board").replaceChildren(...COLUMNS.map(key => {
      const label = L.cols[key];
      const all = visible(key), long = key === "done" && !query && all.length > DONE_SHOWN;
      const tasks = long && !allDone ? all.slice(0, DONE_SHOWN) : all;
      const list = h("div", { class: "cards" }, tasks.map((t, i) => card(t, tasks[i - 1])),
        !tasks.length && h("p", { class: "empty" }, query ? L.notFound : L.empty[key]));
      const col = h("section", { class: "col " + key, "aria-label": label },
        h("h2", {}, h("i", { class: "dot" }), label, h("span", { class: "count" }, num(all.length))), list,
        long && h("button", { class: "add", onclick: () => { allDone = !allDone; render(); } }, allDone ? L.showLess : L.showAll(num(all.length))),
        (key === "list" || key === "high") &&
          h("button", { class: "add", onclick: () => taskDialog(null, key === "high") }, icon("plus"), L.add));
      if (data.me.admin || data.me.worker) dropTarget(col, list, key);
      return col;
    }));
    activeTab(); paintNew();
  }

  const cardAfter = (list, y) => [...list.querySelectorAll(".card:not(.dragging)")]
    .find(c => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });

  // আঙুল দিয়ে চেপে ধরে সরানো: কলামের ভেতরে সাজানো যায়, আবার উপরের ট্যাবে ছাড়লে সেই ধাপে যায়
  function touchDrag(el, t) {
    let timer, ghost, x, y, scroller, target = null;
    const clear = () => document.querySelectorAll(".before, .over").forEach(e => e.classList.remove("before", "over"));
    const aim = () => {
      clear(); target = null;
      const under = document.elementFromPoint(x, y), tab = under?.closest(".tabs button"), col = under?.closest(".col");
      place(!!tab);
      if (tab) { tab.classList.add("over"); target = { status: tab.dataset.key, before: null }; }
      else if (col) {
        const status = COLUMNS.find(k => col.classList.contains(k));
        const next = status === "done" ? null : cardAfter(col.querySelector(".cards"), y);
        col.classList.add("over"); next?.classList.add("before");
        target = { status, before: next?.dataset.id || null };
      }
    };
    // ট্যাবের ওপর গেলে কার্ডটা ছোট হয়ে আঙুলের নিচে নামে, যাতে ট্যাবের নাম পড়া যায়
    const place = onTab => ghost.style.transform =
      `translate(${x - ghost.x0}px, ${y - ghost.y0 + (onTab ? 46 : 0)}px) ${onTab ? "scale(.5)" : "rotate(1.5deg)"}`;
    const begin = () => {
      const r = el.getBoundingClientRect();
      dragId = t.id;
      ghost = el.cloneNode(true); ghost.classList.add("ghost", t.status); ghost.x0 = x; ghost.y0 = y;
      Object.assign(ghost.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", transformOrigin: `${x - r.left}px ${y - r.top}px` });
      document.body.append(ghost); el.classList.add("dragging"); aim();
      navigator.vibrate?.(15);
      scroller = setInterval(() => {
        const board = document.querySelector(".board");
        const dy = y > innerHeight - 90 ? 9 : y < 60 ? -9 : 0;
        const dx = phone.matches ? 0 : x > innerWidth - 50 ? 9 : x < 50 ? -9 : 0;
        if (dy || dx) { window.scrollBy(0, dy); board.scrollLeft += dx; aim(); }
      }, 16);
    };
    const end = () => {
      clearTimeout(timer); clearInterval(scroller); clear();
      ghost?.remove(); ghost = null; dragId = null; el.classList.remove("dragging");
    };
    el.addEventListener("touchstart", e => {
      const control = e.target.closest("button, select, a");
      if (e.touches.length > 1 || (control && !control.classList.contains("open"))) return end();
      ({ clientX: x, clientY: y } = e.touches[0]);
      clearTimeout(timer); timer = setTimeout(begin, 380);
    }, { passive: true });
    el.addEventListener("touchmove", e => {
      const { clientX, clientY } = e.touches[0];
      if (!ghost) { if (Math.hypot(clientX - x, clientY - y) > 8) clearTimeout(timer); return; }
      e.preventDefault(); x = clientX; y = clientY; aim();
    }, { passive: false });
    el.addEventListener("touchend", e => {
      const drop = ghost && target;
      if (ghost) e.preventDefault();      // নইলে ছাড়ার পর কার্ডটা খুলে যেত
      end();
      if (drop && drop.before !== t.id) move(t.id, drop.status, drop.before);
    });
    el.addEventListener("touchcancel", end);
    el.addEventListener("contextmenu", e => { if (ghost || timer) e.preventDefault(); });
  }

  function dropTarget(col, list, status) {
    const nextCard = y => cardAfter(list, y);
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

  function move(id, status, before = null, undoable = true) {
    // সাথে সাথে স্ক্রিনে সরাই, তারপর সার্ভারে পাঠাই
    const t = data?.tasks.find(x => x.id === id);
    if (!t) return;
    const from = t.status, at = data.tasks.indexOf(t);
    const next = data.tasks.slice(at + 1).find(x => x.status === from)?.id || null;
    data.tasks.splice(at, 1);
    t.status = status;
    t.done_at = status === "done" ? t.done_at || new Date().toISOString() : null;
    const i = data.tasks.findIndex(x => x.id === before);
    data.tasks.splice(i < 0 ? data.tasks.length : i, 0, t);
    snapshot = ""; markSeen([id]); render();
    if (undoable && from !== status)
      toast(L.moved(L.cols[status]), [status === "done" && data.delivery && !t.delivered_at && { label: L.addDelivery, run: () => deliverDialog(id) },
        { label: L.undo, run: () => move(id, from, next, false) }]);
    return act("todo_move", { p_id: id, p_status: status, p_before: before });
  }

  // গোল চিহ্নে চাপলে নিজে থেকে কিছু হয় না; মেনু থেকে যেটা বাছা হয় সেটাই হয়
  let pressed = null;                     // মেনু খোলা অবস্থায় একই চিহ্নে চাপলে শুধু বন্ধ হবে, আবার খুলবে না
  function statusMenu(btn, t) {
    const find = () => document.querySelector(`.card[data-id="${t.id}"] .tick`);
    optionMenu(btn, { id: t.id, title: t.title, find, now: t.status, options: COLUMNS.map(k => [k, k, L.cols[k]]), pick: k => {
      move(t.id, k);
      find()?.closest(".card").classList.add("landed");
      find()?.focus({ preventScroll: true });
    } });
  }
  // options: [মান, রঙের class, লেখা, গোল চিহ্নের বদলে যা বসবে]; find: বোর্ড নতুন করে আঁকা হলে একই চিহ্নটা আবার খুঁজে দেয়
  function optionMenu(btn, { id, title, find, now, options, pick, label = L.setStatus }) {
    if (pressed === id) { pressed = null; return; }
    const old = document.querySelector(".status-menu");
    if (old) { const same = old.dataset.for === id; old.close(); if (same) return; }
    btn.setAttribute("aria-expanded", "true");
    const same = () => btn.isConnected ? btn : find();
    const choose = k => { menu.close(); if (k === now) same()?.focus({ preventScroll: true }); else pick(k); };
    const menu = h("div", { class: "status-menu", popover: "manual", role: "menu", "aria-label": `${title}: ${label}`, "data-for": id },
      options.map(([k, look, text, lead], i) => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(k === now), class: look, style: `--i:${i}`, onclick: () => choose(k) },
        lead || h("i", { class: "dot" }), h("span", {}, text), k === now && icon("check"))));
    const outside = e => {
      if (menu.contains(e.target)) return;
      if (btn.contains(e.target)) {
        pressed = id;
        for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => setTimeout(() => pressed = null, 400), { once: true });
      }
      menu.close();
    };
    const keys = e => {
      const all = [...menu.children], at = all.indexOf(document.activeElement), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); all[(at + step + all.length) % all.length].focus(); }
      else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); menu.close(); same()?.focus(); }
    };
    // চাপার সময় সামান্য নড়াচড়ায় বন্ধ হয় না, সত্যি স্ক্রল করলে হয়
    const anchor = () => same()?.getBoundingClientRect();
    const away = e => { const at = anchor(); if (e.type === "resize" || !at || Math.hypot(at.left - r.left, at.top - r.top) > 24) menu.close(); };
    menu.close = () => {
      if (menu.closed) return;
      menu.closed = true; btn.removeAttribute("aria-expanded");
      document.removeEventListener("pointerdown", outside, true); removeEventListener("scroll", away, true); removeEventListener("resize", away);
      menu.classList.add("closing"); menu.classList.remove("status-menu"); menu.inert = true;
      setTimeout(() => menu.remove(), 140);
    };
    menu.addEventListener("keydown", keys);
    (btn.closest("dialog") || document.body).append(menu); menu.showPopover();   // খোলা dialog এর বাইরে থাকলে চাপ দেওয়া যেত না
    // নিচে জায়গা না থাকলে উপরে খোলে
    const r = btn.getBoundingClientRect(), w = menu.offsetWidth, tall = menu.offsetHeight, up = r.bottom + 8 + tall > innerHeight - 8;
    menu.style.left = Math.max(8, Math.min(r.left - 8, innerWidth - w - 8)) + "px";
    menu.style.top = Math.max(8, up ? r.top - tall - 8 : r.bottom + 8) + "px";
    menu.classList.toggle("up", up);
    (menu.querySelector("[aria-checked=true]") || menu.firstChild).focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true); addEventListener("scroll", away, true); addEventListener("resize", away);
  }

  // ---------- নতুন কী এসেছে ----------
  // প্রতি কাজের শেষ দেখা অবস্থা [status, কমেন্ট, ছবি, জমা] এই ডিভাইসেই থাকে
  let seen = null;
  const mine = new Set();                 // আমি নিজে এইমাত্র বদলেছি, তাই "নতুন" না
  const seenKey = () => `todo-seen-${DEMO ? "demo-" : ""}${data.me.id}`;
  const stateOf = t => [t.status, t.comments || 0, t.images?.length || 0, t.delivered_at || ""];
  function whatsNew(t) {
    const old = seen?.[t.id], { me } = data;
    if (seen && !old && (me.admin || me.worker) && t.owner_id !== me.id) return "new";
    if (t.unread > 0) return "comment";                  // সার্ভার জানে, তাই নতুন ফোনেও ঠিক থাকে
    if (!old) return null;
    if (t.delivered_at && t.delivered_at !== old[3]) return "delivery";
    if (t.unread == null && (t.comments || 0) > old[1] && t.last_by !== me.id) return "comment";
    if ((t.images?.length || 0) > old[2]) return "image";
    return (!me.admin || t.assignee_id) && t.status !== old[0] ? "status" : null;      // অ্যাডমিনের জন্য শুধু টিম সরালে
  }
  function syncSeen() {
    if (!seen) {
      try { seen = JSON.parse(localStorage.getItem(seenKey())); } catch { /* নষ্ট হলে নতুন করে শুরু */ }
      if (!seen) seen = Object.fromEntries(data.tasks.map(t => [t.id, stateOf(t)]));
    }
    const next = {};
    for (const t of data.tasks) {
      if (mine.has(t.id) || !whatsNew(t)) next[t.id] = stateOf(t);
      else if (seen[t.id]) next[t.id] = seen[t.id];
    }
    mine.clear(); seen = next; saveSeen();
  }
  function saveSeen() { try { localStorage.setItem(seenKey(), JSON.stringify(seen)); } catch { /* জায়গা নেই */ } }
  function markSeen(ids, tell) {
    if (!seen) return;
    version++;                            // পথে থাকা পুরনো উত্তর এসে আবার "নতুন" না বানায়
    data.tasks.filter(t => ids.includes(t.id)).forEach(t => {
      seen[t.id] = stateOf(t);
      if (t.unread > 0) { t.unread = 0; if (tell) rpc("todo_comment_list", { p_task: t.id }); }
    });
    saveSeen(); paintNew();
  }
  const newTasks = () => data.tasks.filter(whatsNew);
  // পুরো পেজ আবার না এঁকে শুধু চিহ্নগুলো বদলাই, নইলে চাপার মাঝখানে বাটন বদলে যেত
  function paintNew() {
    const fresh = newTasks(), of = new Map(fresh.map(t => [t.id, whatsNew(t)]));
    document.querySelectorAll(".card").forEach(c => {
      const why = of.get(c.dataset.id), b = c.querySelector(".fresh-tag");
      b.hidden = !why; b.dataset.why = why || ""; b.title = b.textContent = why ? L.fresh[why] : "";
    });
    document.querySelectorAll("[data-new-of]").forEach(el =>
      el.classList.toggle("has-new", fresh.some(t => belongs(t, el.dataset.newOf))));
    document.querySelectorAll(".tabs button").forEach(el =>
      el.classList.toggle("has-new", fresh.some(t => t.status === el.dataset.key && inScope(t))));
    document.querySelectorAll("[data-co]").forEach(el => el.classList.toggle("has-new", fresh.some(t => t.company_id === el.dataset.co)));
    paintInbox();
    const pill = document.querySelector(".new-pill");
    if (pill) { pill.hidden = !fresh.length; pill.querySelector("b").textContent = L.newCount(num(fresh.length)); }
    document.title = (fresh.length ? `(${fresh.length}) ` : "") + appName();
    if (navigator.setAppBadge) (fresh.length ? navigator.setAppBadge(fresh.length) : navigator.clearAppBadge()).catch(() => {});
  }

  // না-পড়া মেসেজ বোর্ডের সবার উপরে, লেখাসহ। চাপলে সোজা সেই কথায় যায়
  const INBOX_SHOWN = 3;
  let inboxAll = false;
  function paintInbox() {
    const box = document.querySelector(".inbox");
    if (!box) return;
    const at = t => t.last?.at || "", list = data.tasks.filter(t => whatsNew(t) === "comment" || t.unread > 0).sort((a, b) => at(b).localeCompare(at(a)));
    const day = iso => { const d = new Date(iso); return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString(L.locale, { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString(L.locale, { day: "numeric", month: "short" }); };
    const key = JSON.stringify([lang, inboxAll, list.map(t => [t.id, t.title, t.unread, t.last])]);
    if (box.dataset.key === key) return;
    box.dataset.key = key; box.hidden = !list.length;
    box.replaceChildren(...(inboxAll ? list : list.slice(0, INBOX_SHOWN)).map(t => {
      const m = t.last;
      return h("button", { class: "mail", onclick: () => detailDialog(t.id, [], true) },
        m ? avatar(m.id, m.name, m.photo_id) : icon("chat"),
        h("span", { class: "mail-text" }, h("b", {}, m ? m.name : L.fresh.comment), m && h("span", {}, m.text || L.inboxPhoto), h("small", {}, t.title)),
        t.unread > 1 && h("i", { class: "mail-n" }, num(t.unread)), m && h("time", {}, day(m.at)));
    }), list.length > INBOX_SHOWN && !inboxAll ? h("button", { class: "mail-more", onclick: () => { inboxAll = true; paintInbox(); } }, L.inboxMore(num(list.length - INBOX_SHOWN))) : "");
  }

  function companyTag(t) {
    const c = companyOf(t.company_id);
    return c && h("span", { class: "owner co-tag" }, companyLogo(c), c.name);
  }
  const coarse = matchMedia("(pointer: coarse)").matches;
  // ---------- সাব-কাজ ----------
  const subCount = subs => `${num(subs.filter(s => s.done).length)}/${num(subs.length)}`;
  // লেখার ঘর। Enter চাপলে যোগ হয়, কয়েক লাইন পেস্ট করলে প্রতি লাইনে একটা
  function subInput(add) {
    const input = h("input", { id: "sub-new", maxlength: 200, autocomplete: "off", enterkeyhint: "done", placeholder: L.subPh, "aria-label": L.addSub });
    const go = async names => {
      names = names.map(x => x.trim().slice(0, 200)).filter(Boolean);
      if (names.length && !input.readOnly) { input.readOnly = true; if (await add(names) !== false) input.value = ""; input.readOnly = false; }
      input.focus();
    };
    input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go([input.value]); } });
    input.addEventListener("paste", e => {
      const text = e.clipboardData?.getData("text/plain") || "";
      if (/\n/.test(text.trim())) { e.preventDefault(); go((input.value + text).split(/\r?\n/)); }
    });
    return { input, row: h("div", { class: "sub-add" }, input,
      h("button", { type: "button", class: "btn", title: L.addSub, "aria-label": L.addSub, onclick: () => go([input.value]) }, icon("plus"))) };
  }
  const subRow = (s, { toggle, remove }) => h("li", { class: s.done ? "done" : "" },
    toggle ? h("button", { type: "button", class: "tick", "data-sub": s.id, "aria-haspopup": "menu", title: L.setStatus, "aria-label": `${s.title}: ${s.done ? L.subDone : L.subUndone}`, onclick: toggle }, icon("check"))
      : h("span", { class: "tick" }, icon("check")),
    h("span", {}, linkify(s.title)),
    remove && h("button", { type: "button", class: "icon-btn small", title: L.removeSub, "aria-label": `${L.removeSub}: ${s.title}`, onclick: remove }, icon("close")));

  function card(t, prev) {
    const { admin, worker } = data.me, done = t.status === "done", runs = canRun(t);
    const canEdit = editable(t);
    const today = isoDay();
    const late = t.due && !done && t.due < today;
    const el = h("article", { class: "card" + (done ? " is-done" : ""), "data-id": t.id, draggable: runs && !coarse ? "true" : null,
      onclick: e => { if (!e.target.closest("button, select, a")) detailDialog(t.id); } },
      runs
        ? h("button", { class: "tick", title: L.setStatus, "aria-label": `${t.title}: ${L.setStatus}`, "aria-haspopup": "menu",
            onclick: e => statusMenu(e.currentTarget, t) }, icon("check"))
        : h("span", { class: "tick" }, icon("check")),
      h("div", { class: "body" },
        h("span", { class: "fresh-tag", hidden: true }),
        h("h3", {}, h("button", { class: "open", title: L.openTask, onclick: () => detailDialog(t.id) }, t.title)),
        t.details && h("div", { class: "details clamp" }, rich(t.details)),
        t.images?.length > 0 && h("div", { class: "shots n" + Math.min(t.images.length, 3) }, t.images.slice(0, 3).map((id, n) =>
          h("button", { class: "shot", title: L.openImage, "aria-label": `${t.title}: ${L.openImage} ${num(n + 1)}`, onclick: () => lightbox(t, n) },
            thumbImg(id), n === 2 && t.images.length > 3 && h("span", {}, "+" + num(t.images.length - 3))))),
        h("div", { class: "meta" },
          !company && companyTag(t),
          t.due && h("span", { class: "due" + (late ? " late" : "") }, icon("clock"),
          dayText(t.due) + (late ? " · " + L.late : t.due === today && !done ? " · " + L.today : "")),
          t.subs?.length > 0 && h("button", { class: "talk sub-count", title: L.subs, "aria-label": `${t.title}: ${L.subs} ${subCount(t.subs)}`, onclick: () => detailDialog(t.id) },
            h("i", { class: "prog" }, h("i", { style: `width:${100 * t.subs.filter(s => s.done).length / t.subs.length}%` })), subCount(t.subs)),
          t.delivered_at && h("button", { class: "talk delivered", title: L.delivery, "aria-label": `${t.title}: ${L.delivery}`, onclick: () => detailDialog(t.id) }, icon("box"), L.delivery),
          t.comments > 0 && h("button", { class: "talk", title: L.comments, "aria-label": `${t.title}: ${L.comments} ${num(t.comments)}`, onclick: () => detailDialog(t.id, [], true) }, icon("chat"), num(t.comments)),
          // এক ক্লায়েন্টের বোর্ডে নাম বারবার লেখার মানে নেই; কোম্পানির নাম থাকলে শুধু মুখ
          (admin || worker) && (!filter || isWorker(filter)) && data.tasks.some(x => x.owner_id !== t.owner_id) && h("span", { class: "owner" + (companyOf(t.company_id) ? " face" : ""), title: ownerName(t.owner_id) },
            avatar(t.owner_id, t.owner_id === data.me.id ? data.me.name : ownerName(t.owner_id)), h("span", {}, ownerName(t.owner_id))),
          admin && t.assignee_id && t.assignee_id !== filter && h("span", { class: "owner assignee", title: L.assignedTo(ownerName(t.assignee_id)) },
            icon("right"), avatar(t.assignee_id, ownerName(t.assignee_id)), h("span", {}, ownerName(t.assignee_id)))),
        canEdit && h("div", { class: "tools" },
          admin && prev && !done && h("button", { class: "icon-btn small", title: L.moveUp, "aria-label": `${t.title}: ${L.moveUp}`,
            onclick: () => move(t.id, t.status, prev.id) }, icon("up")),
          h("button", { class: "icon-btn small", title: L.edit, "aria-label": `${t.title}: ${L.edit}`, onclick: () => taskDialog(t) }, icon("edit")))));
    if (runs && coarse) touchDrag(el, t);
    else if (runs) {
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
  // না সেভ করা লেখা থাকলে বন্ধ করার আগে জিজ্ঞেস করে
  function guard(d, dirty, busy = () => false) {
    d.dirty = dirty;
    d.tryClose = () => { if (!busy() && (!dirty() || confirm(L.discard))) d.close(); };
    d.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); d.tryClose(); } });
    d.addEventListener("cancel", e => { if (e.target === d) { e.preventDefault(); d.tryClose(); } });   // Android এর back
  }
  addEventListener("beforeunload", e => { if ([...document.querySelectorAll("dialog")].some(d => d.dirty?.())) e.preventDefault(); });

  // কাজের পুরোটা: বিবরণ, ছবি আর কমেন্ট
  function detailDialog(id, files = [], toTalk = false) {
    const task = () => data?.tasks.find(x => x.id === id);
    let t = task(), changed = false, sending = false, last = "";
    if (!t) return;
    const readUpTo = t.unread > 0 ? t.comments - t.unread : seen?.[id]?.[1] ?? null;      // আগেরবার পর্যন্ত কয়টা কমেন্ট দেখা ছিল
    markSeen([id]);
    const pics = h("div"), talkHead = h("h3", {}, L.comments), talk = h("div", { class: "talks", "aria-live": "polite" });
    const picker = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, id: "d-files",
      onchange: () => { const f = [...picker.files]; picker.value = ""; addFiles(f); } });
    const text = h("textarea", { id: "d-comment", rows: 1, maxlength: 2000, placeholder: L.commentPh, "aria-label": L.commentPh });
    const send = h("button", { class: "primary", title: L.send, "aria-label": L.send }, icon("up"));
    const canAdd = data.images && (editable(t) || data.comments);

    // ওঠার সময়ও ছবিটা দেখা যায়, ওপরে ঘুরন্ত চিহ্নসহ
    let rising = [];
    const picHead = h("div", { class: "label-row" });
    const drawPics = () => {
      const ids = t.images || [], total = ids.length + rising.length;
      picHead.replaceChildren(h("h3", {}, L.images, total ? h("small", {}, num(total)) : ""),
        canAdd && total < MAX_IMAGES ? h("button", { type: "button", class: "list-btn", onclick: () => picker.click() }, icon("plus"), L.addImage) : "");
      pics.className = "shots-edit gallery n" + Math.min(total, 3);
      pics.replaceChildren(...ids.map((pic, n) => h("button", { type: "button", class: "shot", title: L.openImage,
        "aria-label": `${L.openImage} ${num(n + 1)}`, onclick: () => lightbox(t, n, () => { t = task() || t; if (d.open) drawPics(); }) }, thumbImg(pic))),
        ...rising.map(s => h("div", { class: "shot rising", role: "status", "aria-label": L.uploadingOne }, h("img", { src: JPEG + s.thumb, alt: "", draggable: "false" }))));
    };
    async function addFiles(list) {
      const ready = [];
      for (const f of list) {
        if ((t.images || []).length + rising.length >= MAX_IMAGES) { toast(L.errors.too_many_images); break; }
        try { const s = await shrink(f); rising.push(s); ready.push(s); drawPics(); } catch (e) { console.warn("image", e); toast(L.errors.bad_image); }
      }
      if (ready.length) pics.lastElementChild.scrollIntoView({ block: "nearest", behavior: "smooth" });
      for (const s of ready) {
        mine.add(id);
        const res = await act("todo_image_add", { p_task: id, p_data: s.data, p_thumb: s.thumb });
        if (res.id) thumbs.set(res.id, s.thumb);
        rising = rising.filter(x => x !== s);
        if (!data) return;
        t = task() || t; if (d.open) drawPics();
        if (res.error) { rising = rising.filter(x => !ready.includes(x)); if (d.open) drawPics(); break; }
      }
    }
    // সাব-কাজ: যোগ সবাই করতে পারে, টিক দেয় অ্যাডমিন বা যার হাতে কাজটা
    const subList = h("ul", { class: "subs" }), subHead = h("h3", {});
    const drawSubs = () => {
      const subs = t.subs || [];
      subHead.replaceChildren(L.subs, subs.length ? h("small", {}, subCount(subs)) : "");
      subList.replaceChildren(...subs.map(s => subRow(s, {
        toggle: canRun(t) && (e => optionMenu(e.currentTarget, { id: s.id, title: s.title, now: !!s.done,
          find: () => subList.querySelector(`[data-sub="${s.id}"]`), options: [[false, "list", L.subUndone], [true, "done", L.subDone]], pick: () => tickSub(s) })),
        remove: editable(t) && (async () => { await act("todo_sub_delete", { p_id: s.id }); syncSubs(); }),
      })));
    };
    async function tickSub(s) {
      s.done = !s.done; drawSubs();
      const btn = subList.querySelector(`[data-sub="${s.id}"]`);
      btn?.closest("li").classList.add("landed"); btn?.focus();
      const res = await act("todo_sub_done", { p_id: s.id, p_done: s.done });
      if (res.error) s.done = !s.done;
      syncSubs();
    }
    function syncSubs() {
      if (!d.open || !data) return;
      const at = [...subList.querySelectorAll("button")].indexOf(document.activeElement);
      t = task() || t; drawSubs();
      if (at >= 0) subList.querySelectorAll("button")[at]?.focus();
    }
    const subNew = subInput(async names => {
      const res = await act("todo_sub_add", { p_task: id, p_titles: names });
      syncSubs();
      return !res.error;
    });
    const clock = iso => new Date(iso).toLocaleTimeString(L.locale, { hour: "numeric", minute: "2-digit" });
    const dayOf = iso => { const x = new Date(iso); return isoDay(Math.round((new Date(x).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5)); };
    const dayName = day => day === isoDay() ? L.today : day === isoDay(-1) ? L.yesterday : dayText(day);
    // একজনের পরপর কমেন্ট একসাথে থাকে: নাম শুরুতে একবার, ছবি আর সময় শেষে একবার
    let fresh = null;                     // খোলার সময় যেটা থেকে নতুন, তার ওপরে দাগ
    function drawTalk(list, seenAt) {
      const near = (a, b) => a && b && a.author_id === b.author_id && b.id !== fresh && dayOf(a.created_at) === dayOf(b.created_at) && Math.abs(new Date(a.created_at) - new Date(b.created_at)) < 3e5;
      const shown = list.filter(c => c.image).map(c => c.image), lastMine = list.findLast(c => c.author_id === data.me.id);
      const act = (name, label, run) => h("button", { type: "button", title: label, "aria-label": label, onclick: e => { e.stopPropagation(); run(); } }, icon(name));
      talk.replaceChildren(...list.flatMap((c, i) => {
        const me = c.author_id === data.me.id, day = dayOf(c.created_at), top = !near(list[i - 1], c), end = !list[i + 1] || !near(c, list[i + 1]);
        const status = c === lastMine && (t.assignee_id || t.owner_id !== (data.me.admin ? data.me.id : null)) && data.chat ? (seenAt && new Date(seenAt) >= new Date(c.created_at) ? L.seenBy : L.sent) : "";
        const foot = [c.edited && L.edited, end && clock(c.created_at), status].filter(Boolean).join(" · ");
        const row = h("div", { class: "say" + (me ? " me" : "") + (top ? " lead" : "") + (end ? " end" : "") },
          !me && (end ? avatar(c.author_id, c.name, c.photo_id) : h("span", { class: "gap" })),
          h("div", { class: "msg" }, !me && top && h("b", {}, c.name),
            h("div", { class: "bubble" + (c.image ? " has-pic" : "") },
              c.image && h("button", { type: "button", class: "pic", title: L.openImage, "aria-label": L.openImage,
                onclick: () => lightbox({ ...t, images: shown, chat: true }, shown.indexOf(c.image)) }, thumbImg(c.image)),
              c.body && h("p", {}, linkify(c.body)),
              me && h("span", { class: "acts" },
                data.chat && act("edit", L.editComment, () => startEdit(c)),
                act("trash", L.deleteComment, async () => {
                  if (!confirm(L.confirmComment)) return;
                  const r = await rpc("todo_comment_delete", { p_id: c.id });
                  if (r.error) toast(message(r)); if (editing?.id === c.id) stopEdit(); changed = true; load();
                }))),
            foot && h("small", {}, foot)));
        // ফোনে hover নেই, তাই নিজের কমেন্টে চাপলে এডিট আর মোছার চিহ্ন আসে
        if (me) row.addEventListener("click", e => { if (!e.target.closest("a, button")) { const on = row.classList.contains("open"); talk.querySelector(".open")?.classList.remove("open"); row.classList.toggle("open", !on); } });
        return [i && dayOf(list[i - 1].created_at) === day ? "" : h("div", { class: "day" }, h("span", {}, dayName(day))),
          c.id === fresh ? h("div", { class: "day unread" }, h("span", {}, L.newBelow)) : "", row];
      }), ...(list.length ? [] : [h("div", { class: "talk-empty" }, icon("chat"), h("p", {}, L.noComments))]));
    }

    // ---- লেখার ঘর: ছবি, এডিট, জমা থাকা লেখা
    let clips = [], editing = null;
    const extra = h("div", { class: "extra" }), atEnd = () => body.scrollHeight - body.scrollTop - body.clientHeight < 90;
    const jump = h("button", { type: "button", class: "jump", hidden: true, onclick: () => { body.scrollTo({ top: body.scrollHeight, behavior: "smooth" }); jump.hidden = true; } }, L.jump);
    const clipPicker = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, id: "d-clips",
      onchange: () => { const f = [...clipPicker.files]; clipPicker.value = ""; attach(f); } });
    const drawExtra = () => {
      send.classList.toggle("ready", clips.length > 0);
      extra.replaceChildren(...(editing ? [h("div", { class: "edit-note" }, icon("edit"), h("span", {}, L.editing), h("button", { type: "button", title: L.cancel, "aria-label": L.cancel, onclick: stopEdit }, icon("close")))] : []),
        ...clips.map(s => h("div", { class: "clip" }, h("img", { src: JPEG + s.thumb, alt: "", draggable: "false" }),
          h("button", { type: "button", title: L.removeImage, "aria-label": L.removeImage, onclick: () => { clips = clips.filter(x => x !== s); drawExtra(); text.focus(); } }, icon("close")))));
    };
    async function attach(files) {
      if (editing) stopEdit();
      for (const f of files) {
        if (clips.length >= MAX_IMAGES) { toast(L.errors.too_many_images); break; }
        try { clips.push(await shrink(f)); drawExtra(); } catch (e) { console.warn("image", e); toast(L.errors.bad_image); }
      }
      text.focus();
    }
    const draft = v => { if (v.trim()) localStorage.setItem(DRAFT + id, v); else localStorage.removeItem(DRAFT + id); };
    function startEdit(c) {
      editing = c; clips = []; text.value = c.body; fit(); drawExtra();
      text.focus(); text.setSelectionRange(c.body.length, c.body.length);
    }
    function stopEdit() {
      if (!editing) return;
      editing = null; text.value = localStorage.getItem(DRAFT + id) || ""; fit(); drawExtra();
    }

    async function load() {
      const res = await rpc("todo_comment_list", { p_task: id });
      if (!d.open) return;
      if (res.error) { if (res.error === "auth") signedOut(); else if (!last) toast(message(res)); return; }
      const now = JSON.stringify([res.comments, res.seen]), list = res.comments;
      if (now === last || sending) return;
      const first = !last, before = count, stay = atEnd(), from = readUpTo === null ? null : list[readUpTo];
      last = now; count = list.length;
      if (first && from && list.slice(readUpTo).every(c => c.author_id !== data.me.id)) fresh = from.id;
      talkHead.replaceChildren(L.comments, count ? h("small", {}, num(count)) : "");
      drawTalk(list, res.seen);
      // দেখা অবস্থায় যে কমেন্ট এলো সেটাও দেখা হয়ে গেছে
      if (t.comments !== count) { changed = true; mine.add(id); }
      // খোলার সময় নতুন কমেন্ট থাকলে সেখানে, নইলে কাজটাই আগে; পরে শুধু নিচে থাকলেই নিচে নামে
      if (first) { if (fresh || toTalk) (talk.querySelector(".unread") || talkHead).scrollIntoView({ block: "start" }); if (toTalk && !fresh) body.scrollTop = body.scrollHeight; }
      else if (count > before) { if (stay) body.scrollTop = body.scrollHeight; else jump.hidden = false; }
    }
    let count = 0;
    async function post() {
      const written = text.value, said = written.trim(), pics = clips;
      if (sending || (!said && !pics.length && !editing)) return text.focus();
      if (editing) {
        if (said === editing.body) return stopEdit();
        sending = true;
        const res = await rpc("todo_comment_edit", { p_id: editing.id, p_body: said });
        sending = false;
        if (res.error === "auth") return signedOut();
        if (res.error) return toast(message(res));
        stopEdit(); await load(); return text.focus();
      }
      // সাথে সাথে দেখাই, না গেলে ঘরে ফিরিয়ে দিই। কয়েকটা ছবি হলে প্রতিটা আলাদা কমেন্ট, লেখাটা প্রথমটার সাথে
      const queue = (pics.length ? pics : [null]).map((s, i) => ({ s, body: i ? "" : said }));
      for (const q of queue) q.row = h("div", { class: "say me lead end wait" }, h("div", { class: "msg" },
        h("div", { class: "bubble" + (q.s ? " has-pic" : "") }, q.s && h("span", { class: "pic" }, h("img", { src: JPEG + q.s.thumb, alt: "" })), q.body && h("p", {}, q.body)), h("small", {}, L.sending)));
      talk.querySelector(".talk-empty")?.remove();
      talk.append(...queue.map(q => q.row)); body.scrollTop = body.scrollHeight;
      text.value = ""; clips = []; draft(""); fit(); drawExtra(); sending = true;
      let res = {};
      while (queue.length) {
        const { s, body: b } = queue[0];
        res = await rpc("todo_comment_add", { p_task: id, p_body: b, ...(s && { p_data: s.data, p_thumb: s.thumb }) });
        if (res.error) break;
        changed = true; queue.shift();
      }
      sending = false;
      if (res.error === "auth") return signedOut();
      if (!data) return;
      if (res.error) {
        text.value = [queue[0].body, text.value].filter(Boolean).join("\n"); draft(text.value);
        clips = [...queue.map(q => q.s).filter(Boolean), ...clips]; fit(); drawExtra(); toast(message(res));
      }
      if (!d.open) return;
      last = last || "-"; const old = last; last += " "; await load();
      if (last === old + " ") talk.querySelectorAll(".wait").forEach(e => e.remove());
      body.scrollTop = body.scrollHeight; jump.hidden = true; text.focus();
    }
    // লেখার সাথে ঘরটা বড় হয়; নতুন ব্রাউজারে CSS নিজেই করে
    const fit = () => { if (!CSS.supports("field-sizing", "content")) { text.style.height = "auto"; text.style.height = Math.min(text.scrollHeight, 140) + "px"; } };
    text.addEventListener("input", () => { fit(); if (!editing) draft(text.value); });
    text.value = localStorage.getItem(DRAFT + id) || "";

    const owner = (data.me.admin || data.me.worker) && ownerName(t.owner_id), runs = canRun(t);
    // অ্যাডমিন বা যার হাতে কাজটা, খুলে রেখেই ধাপ বদলাতে পারে
    const stageTag = h(runs ? "button" : "span", { type: runs ? "button" : null, title: runs ? L.setStatus : null, "aria-haspopup": runs ? "menu" : null,
      onclick: runs ? () => optionMenu(stageTag, { id: "stage-" + id, title: t.title, find: () => stageTag, now: t.status,
        options: COLUMNS.map(k => [k, k, L.cols[k]]), pick: k => { move(id, k); t = task() || t; drawStage(); stageTag.focus({ preventScroll: true }); } }) : null });
    const drawStage = () => { stageTag.className = "stage-tag " + t.status; stageTag.replaceChildren(h("i", { class: "dot" }), L.cols[t.status], runs ? icon("down") : ""); };
    // কাজটা টিমের কার হাতে, শুধু অ্যাডমিন বদলায়
    const helpers = data.me.admin && data.team ? team() : [];
    const assignTag = helpers.length > 0 && h("button", { type: "button", class: "stage-tag", title: L.assign, "aria-haspopup": "menu", onclick: () => optionMenu(assignTag, {
      id: "who-" + id, title: t.title, label: L.assign, find: () => assignTag, now: t.assignee_id || null,
      options: [[null, "", L.unassigned, icon("user")], ...helpers.map(c => [c.id, "", c.name, avatar(c.id, c.name)])],
      pick: async k => { mine.add(id); await act("todo_assign", { p_id: id, p_user: k }, k ? L.assignedTo(ownerName(k)) : L.unassigned); if (!data || !d.open) return; t = task() || t; drawAssign(); assignTag.focus({ preventScroll: true }); } }) });
    const drawAssign = () => assignTag && assignTag.replaceChildren(t.assignee_id ? avatar(t.assignee_id, ownerName(t.assignee_id)) : icon("user"), t.assignee_id ? ownerName(t.assignee_id) : L.assign, icon("down"));
    drawAssign();
    drawStage();
    // জমা দেওয়া কাজ সবার উপরে, কারণ কাজ শেষ হলে ক্লায়েন্ট এটার জন্যই আসে
    const parcel = h("section", { class: "parcel", "aria-label": L.delivery });
    const drawParcel = () => {
      const edit = () => deliverDialog(id, () => { if (!data || !d.open) return; t = task() || t; drawParcel(); drawStage(); });
      parcel.hidden = !data.delivery || !(t.delivered_at || t.files?.length || runs);
      parcel.classList.toggle("none", !t.delivered_at && !t.files?.length);
      parcel.replaceChildren(...(parcel.classList.contains("none") ? [h("button", { type: "button", class: "drop", onclick: edit }, icon("box"), L.addDelivery)] : [
        h("div", { class: "label-row" }, h("h3", {}, icon("box"), L.delivery, t.delivered_at ? h("small", {}, dayName(dayOf(t.delivered_at))) : ""), runs && h("button", { type: "button", class: "list-btn", onclick: edit }, icon("edit"), L.edit)),
        t.result && h("div", { class: "details full" }, rich(t.result)),
        t.files?.length > 0 && h("ul", { class: "files" }, t.files.map(f => fileRow(f, h("button", { type: "button", class: "icon-btn", title: L.download, "aria-label": `${L.download}: ${f.name}`, onclick: e => download(f, e.currentTarget) }, icon("download")))))].filter(Boolean)));
    };
    const body = h("div", { class: "fields" },
      h("div", { class: "meta" }, stageTag,
        companyTag(t), owner && h("span", { class: "owner" }, avatar(t.owner_id, t.owner_id === data.me.id ? data.me.name : owner), owner), assignTag,
        t.due && h("span", { class: "due" }, icon("clock"), dayText(t.due))),
      parcel,
      t.details && h("div", { class: "details full" }, rich(t.details)),
      data.images && (canAdd || t.images?.length > 0) && h("div", { class: "field" }, picker, picHead, pics),
      data.subs && h("div", { class: "field" }, subHead, subList, subNew.row),
      data.comments && h("div", { class: "field talk-field" }, talkHead, talk));
    const d = openDialog(h("form", { class: "task-form", onsubmit: e => { e.preventDefault(); post(); } },
      h("header", {}, h("h2", { id: "d-head" }, t.title),
        h("div", { class: "head-tools" },
          editable(t) && h("button", { type: "button", class: "icon-btn", title: L.edit, "aria-label": L.edit, onclick: () => {
            if (d.dirty() && !confirm(L.discard)) return;
            subNew.input.value = ""; clips = []; stopEdit(); d.close(); taskDialog(task() || t);
          } }, icon("edit")),
          h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.tryClose() }, icon("close")))),
      body, data.comments && h("footer", { class: "actions compose" }, jump, extra, h("div", { class: "composer" },
        canAdd && h("button", { type: "button", class: "attach", title: L.attach, "aria-label": L.attach, onclick: () => data.chat ? clipPicker.click() : picker.click() }, icon("image")), clipPicker, text, send))));
    d.classList.add("task-dialog", "detail"); d.setAttribute("aria-labelledby", "d-head");
    // না পাঠানো লেখা নিজে থেকেই জমা থাকে, তাই শুধু ছবি বা এডিট বাকি থাকলে জিজ্ঞেস করে
    guard(d, () => clips.length > 0 || (editing && text.value.trim() !== editing.body) || !!subNew.input.value.trim(), () => sending);
    // লেখার ঘরে থাকা অবস্থায় পেস্ট করলে বা ছাড়লে কমেন্টের সাথেই যায়
    if (canAdd) d.addFiles = list => data.chat && document.activeElement === text ? attach(list) : addFiles(list);
    // কম্পিউটারে Enter চাপলে যায়, Shift+Enter এ নতুন লাইন; ফোনে Enter এ নতুন লাইন, পাঠাতে বাটন
    text.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.isComposing && !e.shiftKey && (!coarse || e.ctrlKey || e.metaKey)) { e.preventDefault(); post(); }
      if (e.key === "Escape" && editing) { e.preventDefault(); e.stopPropagation(); stopEdit(); }
    });
    body.addEventListener("scroll", () => { if (atEnd()) jump.hidden = true; });
    d.reload = () => { if (data.comments) load(); };
    drawPics(); drawSubs(); drawParcel();
    const poll = data.comments && setInterval(() => { if (!document.hidden) load(); }, 5000);
    d.addEventListener("close", () => { clearInterval(poll); if (changed && data) { mine.add(id); refresh(true); } });
    if (data.comments) load();
    if (files.length) addFiles(files);
  }

  // ---------- কাজ জমা দেওয়া ----------
  const MAX_FILE = 5 * 1048576, MAX_FILES = 10;
  const sizeText = n => n < 1048576 ? `${num(Math.max(1, Math.round(n / 1024)))} KB` : `${num((n / 1048576).toFixed(1))} MB`;
  const fileRow = (f, button) => h("li", {}, h("span", { class: "file-pic" }, f.thumb ? h("img", { src: JPEG + f.thumb, alt: "" }) : f.pic ? thumbImg(f.id) : icon("file")),
    h("span", { class: "file-name" }, f.name, h("small", {}, sizeText(f.size))), button);
  async function download(f, btn) {
    btn.disabled = true;
    const res = await rpc("todo_file", { p_id: f.id });
    btn.disabled = false;
    if (res.error) return toast(message(res));
    // সবসময় ফাইল হিসেবে নামে, ব্রাউজারে খোলে না; তাই ভেতরে script থাকলেও চলে না
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(res.data), c => c.charCodeAt(0))], { type: "application/octet-stream" }));
    h("a", { href: url, download: f.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function deliverDialog(id, after) {
    const t = data?.tasks.find(x => x.id === id);
    if (!t) return;
    const note = h("textarea", { id: "v-note", rows: 5, maxlength: 4000, placeholder: L.deliverPh, value: t.result || "" }), list = listArea(note);
    let files = [...(t.files || [])], sent = false;
    const removed = [], rows = h("ul", { class: "files" });
    const picker = h("input", { type: "file", id: "v-files", multiple: true, hidden: true, onchange: () => { const f = [...picker.files]; picker.value = ""; addFiles(f); } });
    const draw = () => rows.replaceChildren(...files.map(f => fileRow(f, h("button", { type: "button", class: "icon-btn", title: L.removeFile, "aria-label": `${L.removeFile}: ${f.name}`, onclick: () => {
      files = files.filter(x => x !== f); if (f.id) removed.push(f.id); draw();
    } }, icon("close")))));
    async function addFiles(picked) {
      for (const f of picked) {
        if (files.length >= MAX_FILES) { toast(L.errors.too_many_files); break; }
        if (f.size > MAX_FILE) { toast(L.errors.big_file); continue; }
        try {
          const url = await new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok(rd.result); rd.onerror = () => no(rd.error); rd.readAsDataURL(f); });
          const body = url.slice(url.indexOf(",") + 1);
          if (!f.size || !body) throw new Error("empty file");
          const thumb = f.type.startsWith("image/") ? await shrink(f).then(x => x.thumb, () => null) : null;
          if (files.length < MAX_FILES) files.push({ name: f.name, size: f.size, data: body, thumb });
          draw();
        } catch (e) { console.warn("file", e); toast(L.errors.bad_file); }
      }
    }
    const done = toggle("v-done", true, L.markDone, L.markDoneHelp), save = h("button", { class: "btn primary" }, t.delivered_at ? L.save : L.deliver);
    const d = openDialog(h("form", { class: "task-form", onsubmit: async e => {
      e.preventDefault();
      if (!list.clean() && !files.length && !t.delivered_at) { toast(L.errors.empty_delivery); return note.focus(); }
      const label = [...save.childNodes];
      const step = async (fn, args) => { version++; const res = await rpc(fn, args); if (res.error === "auth") signedOut(); else if (res.error) toast(message(res)); return res.error ? null : res; };
      save.disabled = true;
      const ok = await (async () => {
        while (removed.length) { if (!await step("todo_file_delete", { p_id: removed[0] })) return false; sent = true; removed.shift(); }
        const fresh = files.filter(f => !f.id);
        for (const [i, f] of fresh.entries()) {
          save.replaceChildren(L.uploadingFile(num(i + 1), num(fresh.length)));
          const up = await step("todo_file_add", { p_task: id, p_name: f.name, p_data: f.data, p_thumb: f.thumb });
          if (!up) return false;
          f.id = up.id; f.data = null; sent = true;      // মাঝপথে আটকালে আবার চাপলে বাকিগুলোই যায়
        }
        // আগে ধাপ, শেষে জমা: তাই ক্লায়েন্টের ফোনে "জমা হয়েছে" খবরটাই থাকে
        if (t.status !== "done" && done.box.checked && !await step("todo_move", { p_id: id, p_status: "done", p_before: null })) return false;
        return !!await step("todo_deliver", { p_task: id, p_note: list.clean() });
      })();
      save.disabled = false; save.replaceChildren(...label);
      if (!data) return;
      mine.add(id); snapshot = "";
      if (ok) { d.close(); toast(t.delivered_at ? L.saved : L.delivered); }
      await refresh(); after?.();
    } },
      h("header", {}, h("div", {}, h("h2", { id: "v-head" }, L.addDelivery), h("p", { class: "muted" }, t.title)),
        h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.tryClose() }, icon("close"))),
      h("div", { class: "fields" },
        h("div", { class: "field" }, h("div", { class: "label-row" }, h("label", { for: "v-note" }, L.details), list.btn), note),
        h("div", { class: "field" }, h("label", { for: "v-files" }, L.files), picker, rows,
          h("button", { type: "button", class: "drop", onclick: () => picker.click() }, icon("file"), h("span", {}, L.dropFiles, h("b", {}, L.chooseFiles))), h("small", {}, L.fileLimit)),
        t.status !== "done" && done.el),
      h("footer", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: () => d.tryClose() }, L.cancel), save)));
    d.classList.add("task-dialog"); d.setAttribute("aria-labelledby", "v-head");
    const state = () => JSON.stringify([list.clean(), files.map(f => f.id || f.name), removed]), clean = state();
    guard(d, () => state() !== clean, () => save.disabled);
    d.addEventListener("close", () => { if (sent && data) { mine.add(id); refresh(true).then(() => after?.()); } });
    d.addFiles = addFiles; d.anyFile = true; draw(); note.focus();
  }

  // ফ্রি ডাটাবেসের ৫০০ MB এর কতটা গেছে, শুধু অ্যাডমিন দেখে
  function storageSection() {
    const max = data.storage_max || 500, mb = data.storage / 1048576, part = Math.min(100, 100 * mb / max), full = part > 65;
    return h("section", { class: "storage" + (full ? " full" : "") },
      h("div", {}, h("b", {}, L.storage), h("span", { class: "muted" }, L.storageUsed(num(mb < 10 ? mb.toFixed(1) : Math.round(mb)), num(max)))),
      h("i", { class: "prog" }, h("i", { style: `width:${Math.max(1, part)}%` })),
      h("p", { class: "muted" }, full ? L.storageFull : L.storageNote));
  }
  function pushSection() {
    const box = h("section", { class: "push-set" });
    const run = fn => async e => { e.currentTarget.disabled = true; await fn(); draw(); };
    const draw = () => {
      const on = pushIsOn();
      box.replaceChildren(h("div", {}, h("b", {}, L.pushTitle), h("span", { class: "muted" }, on ? L.pushOn : L.pushOff)),
        h("div", { class: "actions" },
          on && h("button", { type: "button", class: "btn", onclick: run(async () => { const r = await rpc("todo_push_test"); toast(r.error ? message(r) : L.pushSent); }) }, L.pushTest),
          h("button", { type: "button", class: on ? "btn" : "btn primary", onclick: run(on ? pushOff : pushOn) }, on ? L.turnOff : L.turnOn)));
    };
    draw();
    return box;
  }
  // ছবি বাছলেই সেভ হয়ে যায়, আলাদা Save লাগে না
  function photoSection(id, name) {
    const picker = h("input", { type: "file", accept: "image/*", hidden: true, class: "photo-file",
      onchange: () => { const f = [...picker.files]; picker.value = ""; box.addFiles(f); } });
    const row = h("div", { class: "photo-row" }), box = h("section", { class: "photo-set", "aria-label": L.photo }, picker, row);
    let busy = false;
    const draw = () => row.replaceChildren(
      h("button", { type: "button", class: "photo-pick", disabled: busy, "aria-label": L.choosePhoto, onclick: () => picker.click() }, avatar(id, name), h("i", {}, icon("image"))),
      h("div", { class: "photo-btns" },
        h("button", { type: "button", class: "btn", disabled: busy, onclick: () => picker.click() }, photoOf(id) ? L.changePhoto : L.choosePhoto),
        photoOf(id) ? h("button", { type: "button", class: "btn ghost", disabled: busy, onclick: () => save("") }, L.removePhoto) : ""));
    async function save(photo) {
      busy = true; draw();
      await act("todo_photo", { p_photo: photo, p_user: id }, photo ? L.photoSaved : L.photoRemoved);
      busy = false;
      if (data) draw();
    }
    box.addFiles = async files => {
      if (busy || !files[0]) return;
      let photo;
      try { photo = await shrinkSquare(files[0], true); } catch (e) { console.warn("photo", e); return toast(L.errors.bad_image); }
      await save(photo);
    };
    draw();
    return box;
  }
  function accountDialog() {
    const { admin } = data.me;
    const field = (id, auto) => h("input", admin
      ? { id, type: "password", autocomplete: auto, required: true, maxlength: 72 }
      : { id, type: "password", inputmode: "numeric", autocomplete: auto, required: true, maxlength: 4, class: "pin" });
    const old = field("a-old", "current-password"), next = field("a-new", "new-password"), error = h("p", { class: "error", role: "alert" });
    const value = el => admin ? el.value : digits(el.value.trim());
    const save = h("button", { class: "btn primary" }, L.save);
    const photo = data.photos && photoSection(data.me.id, data.me.name);
    const d = openDialog(photo && h("h2", {}, data.me.name), photo, h("form", { onsubmit: async e => {
      e.preventDefault(); error.textContent = ""; save.disabled = true;
      const res = await rpc("todo_set_pin", { p_old: value(old), p_new: value(next) });
      save.disabled = false;
      if (res.error === "auth") return signedOut();
      if (res.error) { error.textContent = admin && res.error === "wrong_pin" ? L.badLogin : message(res); return; }
      d.close(); toast(L.pinChanged);
    } },
      h(photo ? "h3" : "h2", {}, admin ? L.accountAdmin : L.account),
      h("input", { type: "text", autocomplete: "username", value: data.me.name, hidden: true }),
      h("label", { for: "a-old" }, admin ? L.oldPassword : L.oldPin), old,
      h("label", { for: "a-new" }, admin ? L.newPassword : L.newPin), next, error,
      h("div", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: () => d.close() }, L.cancel), save)),
      pushOffered() && pushSection(), admin && data.storage != null && storageSection());
    if (photo) d.addFiles = photo.addFiles; else old.focus();
  }

  function taskDialog(t = null, high = false, files = []) {
    const admin = data.me.admin, early = !t || t.status === "list" || t.status === "high";
    const title = h("input", { id: "t-title", class: "t-title", required: true, maxlength: 200, autocomplete: "off", value: t?.title || "", placeholder: L.titlePh });
    const details = h("textarea", { id: "t-details", rows: 4, maxlength: 4000, placeholder: L.detailsPh, value: t?.details || "" });
    const list = listArea(details);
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
      [data.me, ...data.clients.filter(c => !c.worker)].map(c => h("option", { value: c.id, selected: c.id === filter }, ownerName(c.id))));
    const doer = t ? t.assignee_id || "" : isWorker(filter) ? filter : "";
    const assign = admin && data.team && team().length > 0 && h("select", { id: "t-assign" },
      h("option", { value: "" }, L.unassigned), team().map(c => h("option", { value: c.id, selected: c.id === doer }, c.name)));
    // কোম্পানির তালিকা বাছাই করা ক্লায়েন্ট অনুযায়ী বদলায়
    const co = h("select", { id: "t-company", onchange: () => coPick = co.value });
    let coPick = t ? t.company_id || "" : company && company !== "none" ? company : "";
    const coField = h("div", { class: "field" }, h("label", { for: "t-company" }, L.company), co);
    const syncCompany = () => {
      const own = t ? t.owner_id : owner ? owner.value : data.me.id, list = (data.companies || []).filter(c => c.owner_id === own);
      if (!list.some(c => c.id === coPick)) coPick = "";
      co.replaceChildren(h("option", { value: "" }, L.noCompany), ...list.map(c => h("option", { value: c.id, selected: c.id === coPick }, c.name)));
      coField.hidden = !list.length;
    };
    if (owner) owner.addEventListener("change", syncCompany);
    syncCompany();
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

    // নতুন কাজের সাথেই সাব-কাজ লেখা যায়; পুরনো কাজে সেগুলো কাজটা খুললে পাওয়া যায়
    let subs = [];
    const subList = h("ul", { class: "subs" });
    const drawSubs = () => subList.replaceChildren(...subs.map(s => subRow(s, { remove: () => { subs = subs.filter(x => x !== s); drawSubs(); subNew.input.focus(); } })));
    const subNew = subInput(names => {
      if (subs.length + names.length > 50) { toast(L.errors.too_many_subs); return false; }
      subs.push(...names.map(title => ({ title }))); drawSubs();
    });

    async function submit() {
      const label = [...save.childNodes];
      const step = async (fn, args) => {
        version++;
        const res = await rpc(fn, args);
        if (res.error === "auth") signedOut(); else if (res.error) toast(message(res));
        return res.error ? null : res;
      };
      save.disabled = true; mine.clear();
      const ok = await (async () => {
        const res = await step("todo_save", { p_id: taskId, p_title: title.value, p_details: list.clean(),
          p_due: due.value || null, p_high: prio.checked, p_owner: owner ? owner.value : null,
          ...(data.companies && { p_company: co.value || null }), ...(assign && !taskId && { p_assignee: assign.value || null }) });
        if (!res) return false;
        if (assign && t && assign.value !== doer && !await step("todo_assign", { p_id: t.id, p_user: assign.value || null })) return false;
        taskId = taskId || res.id; mine.add(taskId);      // মাঝপথে ছবি আটকালে আবার চাপলে নতুন কাজ না খুলে এটাতেই যাবে
        if (owner) owner.disabled = true;
        if (assign && !t) assign.disabled = true;
        const names = [...subs.map(s => s.title), subNew.input.value.trim()].filter(Boolean);
        if (names.length) {
          if (!await step("todo_sub_add", { p_task: taskId, p_titles: names })) return false;
          subs = []; subNew.input.value = ""; drawSubs();
        }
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
      if (taskId) mine.add(taskId);
      await refresh();
    }

    const d = openDialog(h("form", { class: "task-form", onsubmit: e => { e.preventDefault(); submit();
    } },
      h("header", {},
        h("div", {}, h("h2", { id: "t-head" }, t ? L.editTask : L.newTask),
          t ? null : h("p", { class: "muted" }, admin ? L.subNewAdmin : data.me.worker ? L.subNewTeam : L.subNew)),
        h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.tryClose() }, icon("close"))),
      h("div", { class: "fields" },
        h("div", { class: "field" }, h("label", { for: "t-title" }, L.titleLabel), title),
        owner && h("div", { class: "field" }, h("label", { for: "t-owner" }, L.owner), owner), coField,
        assign && h("div", { class: "field" }, h("label", { for: "t-assign" }, L.assign, optional()), assign),
        h("div", { class: "field" }, h("div", { class: "label-row" }, h("label", { for: "t-details" }, L.details, optional()), list.btn), details),
        data.subs && !t && h("div", { class: "field" }, h("label", { for: "sub-new" }, L.subs, optional()), subList, subNew.row),
        data.images && h("div", { class: "field" }, h("label", { for: "t-files" }, L.images, optional()), picker, grid),
        early && h("fieldset", { class: "field" }, h("legend", {}, L.priority),
          h("div", { class: "options" },
            option(radio("t-normal", !isHigh), "normal", "list", L.normal, L.normalSub),
            option(prio, "high", "flag", L.high, L.highSub))),
        h("div", { class: "field" }, h("label", { for: "t-due" }, L.due, optional()),
          h("div", { class: "due-row" }, quick, h("div", { class: "date" }, due, clear)))),
      h("footer", { class: "actions" },
        t && h("button", { type: "button", class: "btn danger", onclick: async () => {
          if (!confirm(L.confirmTask(t.title))) return;
          const res = await act("todo_delete", { p_id: t.id }, L.deleted);
          if (!res.error) d.close();
        } }, L.del),
        h("button", { type: "button", class: "btn", onclick: () => d.tryClose() }, L.cancel), save)));
    d.classList.add("task-dialog"); d.setAttribute("aria-labelledby", "t-head");
    const state = () => JSON.stringify([title.value.trim(), list.clean(), due.value, prio.checked, co.value, assign && assign.value, subs, subNew.input.value.trim(), shots.map(s => s.id || "new"), removed]);
    const clean = state();
    guard(d, () => state() !== clean, () => save.disabled);
    if (data.images) d.addFiles = addFiles;
    title.focus();
    if (files.length) addFiles(files);
  }
  function lightbox(t, start, onChange) {
    let at = start, swiped = false, from = null;
    const img = h("img", { alt: t.title, draggable: "false" }), count = h("span", { class: "count" }), strip = h("div", { class: "strip" });
    const save = h("a", { class: "icon-btn", title: L.download, "aria-label": L.download }, icon("download"));
    const stage = h("div", { class: "stage" }, img);
    const nav = (n, name, look, label) => h("button", { class: "icon-btn nav " + look, title: label, "aria-label": label, onclick: () => go(n) }, icon(name));
    const prev = nav(-1, "left", "prev", L.prev), next = nav(1, "right", "next", L.next);
    const zoom = on => { stage.classList.toggle("zoomed", on); if (!on) img.style.width = ""; };
    const show = async () => {
      const id = t.images[at], many = t.images.length > 1;
      zoom(false);
      count.textContent = many ? `${num(at + 1)} / ${num(t.images.length)}` : "";
      prev.hidden = next.hidden = strip.hidden = !many;
      [...strip.children].forEach((b, i) => b.setAttribute("aria-current", String(i === at)));
      strip.children[at]?.scrollIntoView({ block: "nearest", inline: "center" });
      img.src = JPEG + (thumbs.get(id) || ""); img.classList.add("loading"); save.removeAttribute("href");
      if (!full.has(id)) {
        const res = await rpc("todo_image", { p_id: id });
        if (res.error) { if (d.open) toast(message(res)); return; }
        full.set(id, res.data);
      }
      if (t.images[at] === id) {
        img.src = JPEG + full.get(id); img.classList.remove("loading");
        save.href = img.src; save.download = `${t.title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60)} ${at + 1}.jpg`;
      }
    };
    const drawStrip = () => strip.replaceChildren(...t.images.map((id, n) => h("button", { type: "button", "aria-label": `${L.openImage} ${num(n + 1)}`, onclick: () => { at = n; show(); } }, thumbImg(id))));
    const go = n => { if (t.images.length > 1) { at = (at + n + t.images.length) % t.images.length; show(); } };
    async function remove() {
      if (!confirm(L.confirmImage)) return;
      const res = await act("todo_image_delete", { p_id: t.images[at] }, L.imageRemoved);
      if (res.error || !data) return;
      t = data.tasks.find(x => x.id === t.id) || { ...t, images: [] };
      onChange?.();
      if (!d.open) return;
      if (!t.images.length) return d.close();
      at = Math.min(at, t.images.length - 1); drawStrip(); show();
    }
    // ছবিতে চাপলে ওই জায়গাটাই বড় হয়, আবার চাপলে আগের মতো; আঙুলে টানলে পরের ছবি
    stage.addEventListener("click", e => {
      if (swiped) { swiped = false; return; }
      if (e.target !== img) return d.close();
      if (stage.classList.contains("zoomed")) return zoom(false);
      if (img.classList.contains("loading")) return;
      const r = img.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      zoom(true); img.style.width = Math.max(r.width * 2, Math.min(img.naturalWidth, r.width * 4)) + "px";
      stage.scrollTo(x * img.offsetWidth - stage.clientWidth / 2, y * img.offsetHeight - stage.clientHeight / 2);
    });
    stage.addEventListener("pointerdown", e => { swiped = false; from = e.pointerType === "touch" && e.isPrimary && !stage.classList.contains("zoomed") ? [e.clientX, e.clientY] : null; });
    stage.addEventListener("pointerup", e => {
      if (!from) return;
      const x = e.clientX - from[0], y = e.clientY - from[1]; from = null;
      if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y) * 1.5) { swiped = true; setTimeout(() => swiped = false, 80); go(x < 0 ? 1 : -1); }
    });
    stage.addEventListener("pointercancel", () => from = null);
    const d = openDialog(
      h("header", {}, h("h2", {}, t.title), count, save,
        !t.chat && editable(t) && h("button", { class: "icon-btn", title: L.removeImage, "aria-label": L.removeImage, onclick: remove }, icon("trash")),
        h("button", { class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.close() }, icon("close"))),
      stage, strip, prev, next);
    d.classList.add("lightbox");
    d.addEventListener("keydown", e => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); });
    drawStrip(); show();
  }
  // ---------- মানুষ আর workspace ----------
  // ভূমিকা বাছা: টিম না ক্লায়েন্ট
  function rolePicker(worker) {
    const radio = (id, on) => { const r = h("input", { id, type: "radio", name: "role" }); r.checked = on; return r; };
    const doer = radio("r-team", worker), giver = radio("r-client", !worker), note = h("p", { class: "muted" });
    const draw = () => note.textContent = doer.checked ? L.teamHelp : L.clientHelp;
    doer.addEventListener("change", draw); giver.addEventListener("change", draw); draw();
    const option = (r, name, label) => h("label", { class: "option" }, r, icon(name), h("span", {}, label));
    return { worker: () => doer.checked, el: h("fieldset", { class: "field role" }, h("legend", {}, L.role),
      h("div", { class: "options" }, option(doer, "check", L.team), option(giver, "user", L.client)), note) };
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast(L.copied); }
    catch { prompt(L.copy, text); }       // clipboard বন্ধ থাকলে হাতে কপি করা যায়
  }
  const copyRow = (label, text, show = text) => h("div", { class: "copy-row" }, h("span", {}, show.replace(/^https?:\/\//, "")),
    h("button", { type: "button", class: "btn", onclick: () => copy(text) }, icon("copy"), label));
  const spaceUrl = () => linkOf(data.space.home ? "" : data.space.slug);

  // নতুন বোর্ডে শুরু করার পথ দেখায়; মানুষ বা কাজ এলে নিজে থেকে চলে যায়
  function starter() {
    if (!data.team || !data.me.admin || data.clients.length || data.tasks.length) return false;
    const step = (title, text, ...act) => h("li", {}, h("div", {}, h("b", {}, title), h("p", { class: "muted" }, text)), act);
    return h("section", { class: "starter", "aria-label": L.startTitle }, h("h2", {}, L.startTitle), h("ol", {},
      step(L.team, L.teamHelp, h("button", { class: "btn", onclick: () => personDialog(true) }, icon("plus"), L.addWorker)),
      step(L.clients, L.startClients, h("button", { class: "btn", onclick: () => copy(spaceUrl()) }, icon("copy"), L.copyLink)),
      step(L.settings, L.startSettings, h("button", { class: "btn", onclick: settingsDialog }, icon("gear"), L.open))));
  }

  function personDialog(worker) {
    const name = h("input", { id: "p-name", required: true, maxlength: 40, autocomplete: "off" });
    const pin = h("input", { id: "p-pin", inputmode: "numeric", maxlength: 4, class: "pin", autocomplete: "off", required: true });
    const error = h("p", { class: "error", role: "alert" }), role = rolePicker(worker), save = h("button", { class: "btn primary" }, L.addPerson);
    const d = openDialog(h("form", { onsubmit: async e => {
      e.preventDefault(); error.textContent = ""; save.disabled = true;
      const who = name.value.trim(), code = digits(pin.value.trim());
      const res = await rpc("todo_person", { p_id: null, p_worker: role.worker(), p_name: who, p_pin: code });
      save.disabled = false;
      if (res.error === "auth") return signedOut();
      if (res.error) { error.textContent = message(res); return; }
      const invite = L.invite(data.space.name, spaceUrl(), who, code);
      d.dirty = () => false;
      d.replaceChildren(h("h2", {}, L.personAdded(who)), h("p", { class: "muted" }, L.sendInvite), h("pre", { class: "invite" }, invite),
        h("div", { class: "actions" }, h("button", { class: "btn", onclick: () => d.close() }, L.close),
          h("button", { class: "btn primary", onclick: () => copy(invite) }, icon("copy"), L.copyInvite)));
      await refresh(true);
    } }, h("h2", {}, L.addPerson), role.el,
      h("label", { for: "p-name" }, L.name), name, h("label", { for: "p-pin" }, L.pin), pin, error,
      h("div", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: () => d.tryClose() }, L.cancel), save)));
    guard(d, () => !!(name.value.trim() || pin.value.trim()), () => save.disabled);
    name.focus();
  }

  function clientDialog(c) {
    const pin = h("input", { id: "c-pin", inputmode: "numeric", maxlength: 4, class: "pin", autocomplete: "off", required: true });
    const photo = data.photos && photoSection(c.id, c.name), role = data.team && rolePicker(c.worker);
    // ভূমিকা বাছলেই সেভ হয়
    role && role.el.addEventListener("change", async () => {
      const busy = !role.worker() && data.tasks.some(t => t.assignee_id === c.id), back = () => { d.close(); clientDialog(c); };
      if (busy && !confirm(L.confirmRole(c.name))) return back();
      const res = await act("todo_person", { p_id: c.id, p_worker: role.worker() }, L.saved);
      if (!data) return;
      if (res.error) back(); else { d.close(); clientDialog(data.clients.find(x => x.id === c.id) || c); }
    });
    const d = openDialog(photo && h("h2", {}, c.name), photo, role && role.el, h("form", { onsubmit: async e => {
      e.preventDefault();
      const res = await act("todo_client", { p_id: c.id, p_pin: digits(pin.value.trim()) }, L.pinSet);
      if (!res.error) d.close();
    } },
      !photo && h("h2", {}, c.name),
      c.locked && h("p", { class: "error" }, L.lockedNote),
      h("label", { for: "c-pin" }, L.newPin), pin,
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn danger", onclick: async () => {
          if (!confirm(c.worker ? L.confirmWorker(c.name) : L.confirmClient(c.name))) return;
          const res = await act("todo_client", { p_id: c.id, p_delete: true }, c.worker ? L.workerRemoved : L.clientDeleted);
          if (!res.error) d.close();
        } }, c.worker ? L.delWorker : L.delClient),
        h("button", { type: "button", class: "btn", onclick: () => d.close() }, L.cancel),
        h("button", { class: "btn primary" }, L.changePin))));
    if (photo) d.addFiles = photo.addFiles;
  }

  const toggle = (id, on, label, help) => {
    const box = h("input", { id, type: "checkbox" }); box.checked = on;
    return { box, el: h("label", { class: "switch", for: id }, h("span", {}, label, h("small", {}, help)), box, h("i", {})) };
  };
  function settingsDialog() {
    const sp = data.space, name = h("input", { id: "w-name", required: true, maxlength: 60, autocomplete: "off", value: sp.name });
    const logo = logoPicker("w-logo", sp.logo_id), join = toggle("w-join", sp.join, L.openJoin, L.openJoinHelp), save = h("button", { class: "btn primary" }, L.save);
    const d = openDialog(h("form", { class: "task-form", onsubmit: async e => {
      e.preventDefault(); save.disabled = true;
      const res = await act("todo_space_save", { p_name: name.value, p_join: join.box.checked, p_logo: logo.value }, L.saved);
      save.disabled = false;
      if (!res.error) d.close();
    } },
      h("header", {}, h("h2", { id: "w-head" }, L.settings), h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.tryClose() }, icon("close"))),
      h("div", { class: "fields" },
        h("div", { class: "field" }, h("label", {}, L.shareLink), copyRow(L.copy, spaceUrl()), h("small", {}, L.shareHelp)),
        h("div", { class: "field" }, h("label", { for: "w-name" }, L.spaceName), name),
        logo.field, join.el),
      h("footer", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: () => d.tryClose() }, L.cancel), save)));
    d.classList.add("task-dialog"); d.setAttribute("aria-labelledby", "w-head");
    const state = () => JSON.stringify([name.value.trim(), join.box.checked, logo.value]), clean = state();
    guard(d, () => state() !== clean, () => save.disabled);
    d.addFiles = logo.addFiles;
  }

  // মূল workspace এর অ্যাডমিন দেখে কারা কারা ব্যবহার করছে; তাদের কাজ বা কমেন্ট দেখা যায় না
  function spacesDialog() {
    const box = h("div", { class: "fields" });
    const d = openDialog(h("div", { class: "task-form" }, h("header", {}, h("div", {}, h("h2", { id: "w-all" }, L.allSpaces), h("p", { class: "muted" }, L.allSpacesHelp)),
      h("button", { type: "button", class: "icon-btn", title: L.close, "aria-label": L.close, onclick: () => d.close() }, icon("close"))), box));
    d.classList.add("task-dialog"); d.setAttribute("aria-labelledby", "w-all");
    const run = async (fn, args, ok) => { const res = await rpc(fn, args); if (res.error === "auth") return signedOut(); toast(res.error ? message(res) : ok); if (d.open) draw(); };
    async function draw() {
      const res = await rpc("todo_spaces_list");
      if (!d.open) return;
      if (res.error) { if (res.error === "auth") signedOut(); else toast(message(res)); return; }
      const open = toggle("w-signup", res.signup, L.openSignup, L.openSignupHelp);
      open.box.addEventListener("change", () => run("todo_space_save", { p_name: data.space.name, p_join: data.space.join, p_signup: open.box.checked }, L.saved));
      box.replaceChildren(open.el, res.spaces.length ? h("ul", { class: "spaces" }, res.spaces.map(w => h("li", {},
        h("div", {}, h("b", {}, w.name, w.paused && h("small", {}, L.paused)), h("span", { class: "muted" }, linkOf(w.slug).replace(/^https?:\/\//, "")),
          h("span", { class: "muted" }, L.spaceStats(num(w.people), num(w.tasks), num((w.bytes / 1048576).toFixed(1))))),
        h("div", {}, h("button", { type: "button", class: "btn", onclick: () => run("todo_space_admin", { p_id: w.id, p_paused: !w.paused }, L.saved) }, w.paused ? L.resume : L.pause),
          h("button", { type: "button", class: "icon-btn", title: L.del, "aria-label": `${w.name}: ${L.del}`, onclick: () => {
            if (confirm(L.confirmSpace(w.name))) run("todo_space_admin", { p_id: w.id, p_delete: true }, L.deleted);
          } }, icon("trash")))))) : h("p", { class: "muted" }, L.noSpaces),
        h("div", { class: "field" }, h("label", {}, L.signupLink), copyRow(L.copy, linkOf("") + "#new")));
    }
    draw();
  }

  // ---------- start ----------
  document.title = APP_NAME; document.documentElement.lang = lang;
  const idle = () => data && !dragId && !document.querySelector(".status-menu") && !document.querySelector("dialog") && document.activeElement?.tagName !== "SELECT";
  // ট্যাব পেছনে থাকলেও মিনিটে একবার দেখি, যাতে ট্যাবের নামে (১) এর মতো সংখ্যা আসে
  let tick = 0;
  setInterval(() => { if (idle() && (!document.hidden || ++tick % 8 === 0)) refresh(true); }, 8000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && idle()) refresh(true); });
  // …/#new সোজা নতুন workspace খোলার পাতায় নেয়
  if (location.hash === "#new") {
    history.replaceState(null, "", location.pathname + location.search);
    loadSpace().then(got => got.signup ? showSignup() : localStorage.getItem(TOKEN) ? refresh() : showLogin());
  } else if (localStorage.getItem(TOKEN)) refresh(); else showLogin();
})();
