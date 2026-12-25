// ডেমো মোড: Supabase কনফিগার না করা পর্যন্ত setup.sql এর একই ফাংশনগুলো ব্রাউজারেই চালায়।
window.demoRpc = (() => {
  const KEY = "todo-demo-en";
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
  const norm = s => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const seed = () => {
    const now = Date.now(), day = n => {
      const d = new Date(now + n * 864e5);
      return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    };
    const t = (id, owner_id, title, details, status, due = null) =>
      ({ id, owner_id, title, details, status, due, created_at: new Date(now).toISOString(), done_at: status === "done" ? new Date(now).toISOString() : null });
    return {
      users: [
        { id: "a", name: "admin", secret: "admin12345", admin: true },
        { id: "c1", name: "Rahim", secret: "1234" },
        { id: "c2", name: "Nadia", secret: "1234" },
      ],
      sessions: {},
      tasks: [
        t("t1", "c1", "Change the logo colour", "Blue instead of green", "high", day(1)),
        t("t2", "c2", "Facebook banner", "Reference: https://example.com/banner", "list", day(5)),
        t("t3", "c1", "Menu card design", "Two pages, A4 size", "doing", day(2)),
        t("t4", "c2", "Business card", "", "done"),
      ],
    };
  };
  const err = error => ({ error });

  return async (fn, a) => {
    const db = JSON.parse(localStorage.getItem(KEY)) || seed();
    db.images ||= []; db.comments ||= [];
    db.subs ||= db.tasks.some(t => t.id === "t3") ? [["s1", "Front page", true], ["s2", "Back page", false], ["s3", "Print-ready PDF", false]]
      .map(([id, title, done]) => ({ id, task_id: "t3", title, done })) : [];
    db.companies ||= db.users.some(u => u.id === "c1") ? [
      { id: "co1", owner_id: "c1", name: "Rahim Foods", about: "Restaurant and catering.\nBrand colour: blue. https://example.com", logo_id: null },
      { id: "co2", owner_id: "c1", name: "Rahim Travels", about: "", logo_id: null }] : [];
    const me = db.users.find(u => u.id === db.sessions[a.p_token]);
    const task = db.tasks.find(t => t.id === a.p_id);
    const early = t => t.status === "list" || t.status === "high";
    const fns = {
      todo_login() {
        const k = norm(a.p_name);
        let u = db.users.find(x => norm(x.name) === k);
        if (k.length < 2 || k.length > 40) return err("bad_name");
        if (!u && !a.p_create) return err("no_user");
        if (u && a.p_create) return err("name_taken");
        if (!u) {
          if (!/^\d{3,4}$/.test(a.p_pin)) return err("bad_pin");
          db.users.push(u = { id: uid(), name: a.p_name.trim(), secret: a.p_pin });
        } else if (u.secret !== a.p_pin) return err("wrong_pin");
        const token = uid();
        db.sessions[token] = u.id;
        return { token };
      },
      todo_logout() { delete db.sessions[a.p_token]; return { ok: true }; },
      todo_board() {
        const inbox = id => {
          const all = db.comments.filter(c => c.task_id === id), c = all.filter(c => c.author_id !== me.id).at(-1), u = c && db.users.find(u => u.id === c.author_id);
          const since = db.seen?.[id]?.[me.id] || all.filter(c => c.author_id === me.id).at(-1)?.created_at || "";
          return { unread: all.filter(c => c.author_id !== me.id && c.created_at > since).length,
            last: c ? { id: c.author_id, name: u?.name || "", photo_id: u?.photo_id || null, text: c.body.slice(0, 160), at: c.created_at } : null };
        };
        return {
          images: true, comments: true, photos: true, subs: true, chat: true, storage: me.admin ? localStorage.getItem(KEY)?.length || 0 : null,
          me: { id: me.id, name: me.name, admin: !!me.admin, photo_id: me.photo_id || null },
          clients: me.admin ? db.users.filter(u => !u.admin).map(u => ({ id: u.id, name: u.name, photo_id: u.photo_id || null, locked: false })) : [],
          companies: db.companies.filter(c => me.admin || c.owner_id === me.id).map(({ logo, ...c }) => c),
          tasks: db.tasks.filter(t => me.admin || t.owner_id === me.id)
            .map(t => ({ ...t, images: db.images.filter(i => i.task_id === t.id && !i.comment_id).map(i => i.id),
              subs: db.subs.filter(s => s.task_id === t.id),
              comments: db.comments.filter(c => c.task_id === t.id).length,
              last_by: db.comments.filter(c => c.task_id === t.id).at(-1)?.author_id || null, ...inbox(t.id) })),
        };
      },
      todo_save() {
        const status = a.p_high ? "high" : "list";
        const data = { title: a.p_title.trim(), details: a.p_details.trim(), due: a.p_due, company_id: a.p_company || null };
        if (!data.title) return err("bad_task");
        let id = a.p_id;
        if (!id) {
          db.tasks.push({ id: id = uid(), owner_id: (me.admin && a.p_owner) || me.id, ...data, status, created_at: new Date().toISOString(), done_at: null });
        } else {
          if (!task || !(me.admin || (task.owner_id === me.id && early(task)))) return err("not_allowed");
          Object.assign(task, data, early(task) ? { status } : {});
        }
        return { ok: true, id };
      },
      todo_move() {
        if (!me.admin || !task) return err("not_allowed");
        db.tasks.splice(db.tasks.indexOf(task), 1);
        task.status = a.p_status;
        task.done_at = a.p_status === "done" ? task.done_at || new Date().toISOString() : null;
        const i = db.tasks.findIndex(t => t.id === a.p_before);
        db.tasks.splice(i < 0 ? db.tasks.length : i, 0, task);
        return { ok: true };
      },
      todo_delete() {
        if (!task || !(me.admin || (task.owner_id === me.id && early(task)))) return err("not_allowed");
        db.tasks.splice(db.tasks.indexOf(task), 1);
        return { ok: true };
      },
      todo_image_add() {
        const t = db.tasks.find(x => x.id === a.p_task);
        if (!t || !(me.admin || t.owner_id === me.id)) return err("not_allowed");
        if (db.images.filter(i => i.task_id === t.id && !i.comment_id).length >= 10) return err("too_many_images");
        const id = uid();
        db.images.push({ id, task_id: t.id, data: a.p_data, thumb: a.p_thumb });
        return { ok: true, id };
      },
      todo_image_delete() { db.images = db.images.filter(i => i.id !== a.p_id); return { ok: true }; },
      todo_image() { const i = db.images.find(x => x.id === a.p_id); return i ? { data: i.data } : err("not_allowed"); },
      todo_thumbs() { return { thumbs: Object.fromEntries([...db.companies.map(c => ({ id: c.logo_id, thumb: c.logo })), ...db.users.map(u => ({ id: u.photo_id, thumb: u.photo })), ...db.images].filter(i => a.p_ids.includes(i.id)).map(i => [i.id, i.thumb])) }; },
      todo_photo() {
        if (a.p_user && a.p_user !== me.id && !me.admin) return err("not_allowed");
        Object.assign(db.users.find(u => u.id === (a.p_user || me.id)), { photo: a.p_photo, photo_id: a.p_photo ? uid() : null });
        return { ok: true };
      },
      todo_company_save() {
        const own = (me.admin && a.p_owner) || me.id, name = a.p_name.trim();
        let c = db.companies.find(x => x.id === a.p_id);
        if (!name) return err("bad_company");
        if (db.companies.some(x => x !== c && x.owner_id === (c?.owner_id || own) && norm(x.name) === norm(name))) return err("company_taken");
        if (!c) db.companies.push(c = { id: uid(), owner_id: own, logo_id: null });
        Object.assign(c, { name, about: a.p_about.trim() });
        if (a.p_logo != null) Object.assign(c, { logo: a.p_logo, logo_id: a.p_logo ? uid() : null });
        return { ok: true, id: c.id };
      },
      todo_company_delete() {
        db.companies = db.companies.filter(c => c.id !== a.p_id);
        db.tasks.forEach(t => { if (t.company_id === a.p_id) t.company_id = null; });
        return { ok: true };
      },
      todo_sub_add() {
        const names = a.p_titles.map(x => x.trim()).filter(Boolean);
        if (!names.length) return err("bad_sub");
        if (db.subs.filter(s => s.task_id === a.p_task).length + names.length > 50) return err("too_many_subs");
        db.subs.push(...names.map(title => ({ id: uid(), task_id: a.p_task, title, done: false })));
        return { ok: true };
      },
      todo_sub_done() {
        if (!me.admin) return err("not_allowed");
        db.subs.find(s => s.id === a.p_id).done = a.p_done;
        return { ok: true };
      },
      todo_sub_delete() { db.subs = db.subs.filter(s => s.id !== a.p_id); return { ok: true }; },
      todo_comment_list() {
        const seen = (db.seen ||= {})[a.p_task] ||= {};
        seen[me.id] = new Date().toISOString();
        return { seen: Object.entries(seen).filter(([u]) => u !== me.id).map(x => x[1]).sort().at(-1) || null, comments: db.comments.filter(c => c.task_id === a.p_task)
          .map(c => { const u = db.users.find(u => u.id === c.author_id); return { ...c, name: u?.name || "", photo_id: u?.photo_id || null, image: db.images.find(i => i.comment_id === c.id)?.id || null }; }) };
      },
      todo_comment_add() {
        if (!a.p_body.trim() && !a.p_data) return err("bad_comment");
        const cid = uid();
        if (a.p_data) db.images.push({ id: uid(), task_id: a.p_task, comment_id: cid, data: a.p_data, thumb: a.p_thumb });
        db.comments.push({ id: cid, task_id: a.p_task, author_id: me.id, body: a.p_body.trim(), created_at: new Date().toISOString() });
        return { ok: true };
      },
      todo_comment_edit() {
        const c = db.comments.find(c => c.id === a.p_id && c.author_id === me.id);
        if (!c) return err("not_allowed");
        if (!a.p_body.trim() && !db.images.some(i => i.comment_id === c.id)) return err("bad_comment");
        Object.assign(c, { body: a.p_body.trim(), edited: true });
        return { ok: true };
      },
      todo_comment_delete() { db.images = db.images.filter(i => i.comment_id !== a.p_id); db.comments = db.comments.filter(c => c.id !== a.p_id || c.author_id !== me.id); return { ok: true }; },
      todo_set_pin() {
        if (me.admin ? a.p_new.length < 10 : !/^\d{3,4}$/.test(a.p_new)) return err(me.admin ? "bad_password" : "bad_pin");
        if (me.secret !== a.p_old) return err("wrong_pin");
        me.secret = a.p_new;
        return { ok: true };
      },
      todo_client() {
        if (!me.admin) return err("not_allowed");
        if (a.p_delete) {
          db.users = db.users.filter(u => u.id !== a.p_id);
          db.tasks = db.tasks.filter(t => t.owner_id !== a.p_id);
        } else {
          if (!/^\d{3,4}$/.test(a.p_pin)) return err("bad_pin");
          db.users.find(u => u.id === a.p_id).secret = a.p_pin;
        }
        return { ok: true };
      },
    };
    if (!me && fn !== "todo_login" && fn !== "todo_logout") return err("auth");
    const res = fns[fn]();
    db.images = db.images.filter(i => db.tasks.some(t => t.id === i.task_id));
    db.comments = db.comments.filter(c => db.tasks.some(t => t.id === c.task_id));
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { return err("images_full"); }   // ব্রাউজারে জায়গা মাত্র ৫ MB
    return res;
  };
})();
