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
        return {
          me: { id: me.id, name: me.name, admin: !!me.admin },
          clients: me.admin ? db.users.filter(u => !u.admin).map(u => ({ id: u.id, name: u.name, locked: false })) : [],
          tasks: db.tasks.filter(t => me.admin || t.owner_id === me.id),
        };
      },
      todo_save() {
        const status = a.p_high ? "high" : "list";
        const data = { title: a.p_title.trim(), details: a.p_details.trim(), due: a.p_due };
        if (!data.title) return err("bad_task");
        if (!a.p_id) {
          db.tasks.push({ id: uid(), owner_id: (me.admin && a.p_owner) || me.id, ...data, status, created_at: new Date().toISOString(), done_at: null });
        } else {
          if (!task || !(me.admin || (task.owner_id === me.id && early(task)))) return err("not_allowed");
          Object.assign(task, data, early(task) ? { status } : {});
        }
        return { ok: true };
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
    localStorage.setItem(KEY, JSON.stringify(db));
    return res;
  };
})();
