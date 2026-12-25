-- ============================================================
--  Supabase > SQL Editor এ পুরোটা পেস্ট করে নিচের ২টা জিনিস বদলে Run দিন।
--  (বদলাবেন Supabase এর ভেতরে। এই ফাইলে আসল পাসওয়ার্ড লিখে GitHub এ দেবেন না!)
--  আবার Run দিলে ডাটা মুছবে না। অ্যাডমিন আগে থেকে থাকলে CHANGE-ME রেখেই Run দেওয়া যায়,
--  তাতে পুরনো পাসওয়ার্ডই থাকবে। নতুন পাসওয়ার্ড লিখলে সেটা বসবে।
-- ============================================================
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.todo_users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_key text not null unique,
  secret text not null,
  is_admin boolean not null default false,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.todo_sessions (
  token_hash text primary key,
  user_id uuid not null references public.todo_users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists public.todo_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.todo_users(id) on delete cascade,
  title text not null,
  details text not null default '',
  due date,
  status text not null default 'list' check (status in ('list','high','doing','done')),
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists todo_tasks_owner on public.todo_tasks(owner_id);
-- ছবি ব্রাউজারে ছোট করে JPEG হিসেবে আসে; thumb হলো বোর্ডে দেখানোর ছোট কপি
create table if not exists public.todo_images (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.todo_tasks(id) on delete cascade,
  data bytea not null,
  thumb bytea not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.todo_images alter column data set storage external;
create index if not exists todo_images_task on public.todo_images(task_id);
create table if not exists public.todo_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.todo_tasks(id) on delete cascade,
  author_id uuid not null references public.todo_users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists todo_comments_task on public.todo_comments(task_id, created_at);

-- টেবিলে সরাসরি কারও ঢোকার অনুমতি নেই; সব কাজ নিচের ফাংশন দিয়ে হয়
alter table public.todo_users enable row level security;
alter table public.todo_sessions enable row level security;
alter table public.todo_tasks enable row level security;
alter table public.todo_images enable row level security;
alter table public.todo_comments enable row level security;
revoke all on public.todo_users, public.todo_sessions, public.todo_tasks, public.todo_images, public.todo_comments from public, anon, authenticated;

-- ---------- ভেতরের helper ----------
create or replace function public.todo_key(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(normalize(coalesce(p,''), NFC)), '\s+', ' ', 'g'))
$$;

create or replace function public.todo_hash(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p,''), 'UTF8')), 'hex')
$$;

create or replace function public.todo_me(p_token text) returns public.todo_users
language sql stable security definer set search_path = '' as $$
  select u.* from public.todo_sessions s join public.todo_users u on u.id = s.user_id
  where s.token_hash = public.todo_hash(p_token) and s.expires_at > now()
$$;

-- ---------- ওয়েবসাইট যেগুলো ব্যবহার করে ----------
-- ভুল হলে raise না করে {error} ফেরত দেয়, নইলে ভুল PIN গোনার হিসাবটাও rollback হয়ে যেত
create or replace function public.todo_login(p_name text, p_pin text, p_create boolean default false)
returns json language plpgsql security definer set search_path = '' as $$
declare
  u public.todo_users;
  k text := public.todo_key(p_name);
  tok text;
begin
  if length(k) < 2 or length(k) > 40 then return json_build_object('error','bad_name'); end if;
  if length(coalesce(p_pin,'')) > 72 then return json_build_object('error','wrong_pin'); end if;

  select * into u from public.todo_users where name_key = k for update;

  if u.id is null then
    if not p_create then return json_build_object('error','no_user'); end if;
    if coalesce(p_pin,'') !~ '^[0-9]{3,4}$' then return json_build_object('error','bad_pin'); end if;
    if (select count(*) from public.todo_users) >= 200 then return json_build_object('error','full'); end if;
    insert into public.todo_users(name, name_key, secret)
      values (regexp_replace(btrim(p_name), '\s+', ' ', 'g'), k,
              extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
      on conflict (name_key) do nothing returning * into u;
    if u.id is null then return json_build_object('error','name_taken'); end if;
  else
    if p_create then return json_build_object('error','name_taken'); end if;
    if u.locked_until > now() then
      return json_build_object('error','locked',
        'minutes', ceil(extract(epoch from u.locked_until - now()) / 60));
    end if;
    if u.secret <> extensions.crypt(coalesce(p_pin,''), u.secret) then
      -- প্রতি ৫ বার ভুলে লক: ১৫ মিনিট, ৩০, ৬০ ... সর্বোচ্চ ২৪ ঘণ্টা।
      -- অ্যাডমিন লক হয় না (নইলে যে কেউ আপনাকে আটকে দিতে পারত), তাই তার পাসওয়ার্ড বড় হতে হবে
      update public.todo_users set fails = fails + 1,
        locked_until = case when not is_admin and (fails + 1) % 5 = 0
          then now() + least(interval '24 hours',
                 interval '15 minutes' * power(2, least((fails + 1) / 5 - 1, 10)))
          else locked_until end
        where id = u.id;
      return json_build_object('error','wrong_pin');
    end if;
    update public.todo_users set fails = 0, locked_until = null where id = u.id;
  end if;

  delete from public.todo_sessions where expires_at < now();
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.todo_sessions values (public.todo_hash(tok), u.id, now() + interval '60 days');
  return json_build_object('token', tok);
end $$;

create or replace function public.todo_logout(p_token text)
returns json language plpgsql security definer set search_path = '' as $$
begin
  delete from public.todo_sessions where token_hash = public.todo_hash(p_token);
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_board(p_token text)
returns json language plpgsql stable security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  return json_build_object(
    'images', true,
    'comments', true,
    'me', json_build_object('id', me.id, 'name', me.name, 'admin', me.is_admin),
    'clients', case when me.is_admin then (
      select coalesce(json_agg(json_build_object('id', id, 'name', name,
               'locked', coalesce(locked_until > now(), false)) order by created_at), '[]'::json)
      from public.todo_users where not is_admin) else '[]'::json end,
    'tasks', (
      select coalesce(json_agg(json_build_object('id', id, 'owner_id', owner_id, 'title', title,
               'details', details, 'due', due, 'status', status, 'created_at', created_at,
               'done_at', done_at, 'images', (
                 select coalesce(json_agg(i.id order by i.created_at), '[]'::json)
                 from public.todo_images i where i.task_id = todo_tasks.id),
               'comments', (select count(*) from public.todo_comments c where c.task_id = todo_tasks.id),
               'last_by', (select c.author_id from public.todo_comments c where c.task_id = todo_tasks.id
                           order by c.created_at desc limit 1)) order by position, created_at), '[]'::json)
      from public.todo_tasks where me.is_admin or owner_id = me.id));
end $$;

create or replace function public.todo_save(p_token text, p_id uuid, p_title text, p_details text,
  p_due date, p_high boolean, p_owner uuid default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  own uuid;
  st text := case when p_high then 'high' else 'list' end;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if length(btrim(coalesce(p_title,''))) not between 1 and 200 or length(coalesce(p_details,'')) > 4000 then
    return json_build_object('error','bad_task');
  end if;
  perform pg_advisory_xact_lock(748201);

  if p_id is null then
    own := case when me.is_admin then coalesce(p_owner, me.id) else me.id end;
    if not exists (select 1 from public.todo_users where id = own) then
      return json_build_object('error','not_allowed');
    end if;
    if not me.is_admin and
       (select count(*) from public.todo_tasks where owner_id = own and status <> 'done') >= 200 then
      return json_build_object('error','too_many');
    end if;
    insert into public.todo_tasks(owner_id, title, details, due, status, position)
      values (own, btrim(p_title), btrim(coalesce(p_details,'')), p_due, st,
        (select coalesce(max(position), 0) + 1 from public.todo_tasks where status = st))
      returning id into p_id;
  else
    select * into t from public.todo_tasks where id = p_id;
    if t.id is null or not (me.is_admin or (t.owner_id = me.id and t.status in ('list','high'))) then
      return json_build_object('error','not_allowed');
    end if;
    if t.status in ('doing','done') then st := t.status; end if;
    update public.todo_tasks set title = btrim(p_title), details = btrim(coalesce(p_details,'')),
      due = p_due, status = st,
      position = case when st = t.status then position else
        (select coalesce(max(x.position), 0) + 1 from public.todo_tasks x where x.status = st) end
      where id = p_id;
  end if;
  return json_build_object('ok', true, 'id', p_id);
end $$;

-- p_before: যে কাজটার ঠিক আগে বসবে; null হলে কলামের শেষে
create or replace function public.todo_move(p_token text, p_id uuid, p_status text, p_before uuid default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  pos double precision;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not me.is_admin or p_status is null or p_status not in ('list','high','doing','done') then
    return json_build_object('error','not_allowed');
  end if;
  perform pg_advisory_xact_lock(748201);
  select position - 0.5 into pos from public.todo_tasks
    where id = p_before and status = p_status and id <> p_id;
  if pos is null then
    select coalesce(max(position), 0) + 1 into pos from public.todo_tasks where status = p_status;
  end if;
  update public.todo_tasks set position = pos, status = p_status,
    done_at = case when p_status = 'done' then coalesce(done_at, now()) end
    where id = p_id;
  update public.todo_tasks t set position = r.n
    from (select id, row_number() over (order by position, created_at) n
          from public.todo_tasks where status = p_status) r
    where t.id = r.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_tasks where id = p_id
    and (me.is_admin or (owner_id = me.id and status in ('list','high')));
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

-- ---------- ছবি ----------
create or replace function public.todo_image_add(p_token text, p_task uuid, p_data text, p_thumb text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  d bytea;
  th bytea;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if p_data is null or p_thumb is null or length(p_data) > 1700000 or length(p_thumb) > 90000 then
    return json_build_object('error','bad_image');
  end if;
  begin
    d := decode(p_data, 'base64'); th := decode(p_thumb, 'base64');
  exception when others then return json_build_object('error','bad_image');
  end;
  -- শুধু JPEG
  if substring(d from 1 for 3) <> '\xffd8ff'::bytea or substring(th from 1 for 3) <> '\xffd8ff'::bytea then
    return json_build_object('error','bad_image');
  end if;
  perform pg_advisory_xact_lock(748202);
  -- কাজ শুরু হয়ে গেলেও ক্লায়েন্ট ছবি যোগ করতে পারে (বাদ দিতে পারে না)
  select * into t from public.todo_tasks where id = p_task;
  if t.id is null or not (me.is_admin or t.owner_id = me.id) then
    return json_build_object('error','not_allowed');
  end if;
  if (select count(*) from public.todo_images where task_id = p_task) >= 10 then
    return json_build_object('error','too_many_images');
  end if;
  -- ফ্রি ডাটাবেস ৫০০ MB: মোট ৩৫০ MB আর প্রতি ক্লায়েন্ট ৬০ MB পর্যন্ত
  if (select coalesce(sum(octet_length(data)), 0) from public.todo_images) > 350000000
     or (not me.is_admin and (select coalesce(sum(octet_length(i.data)), 0) from public.todo_images i
         join public.todo_tasks x on x.id = i.task_id where x.owner_id = me.id) > 60000000) then
    return json_build_object('error','images_full');
  end if;
  insert into public.todo_images(task_id, data, thumb) values (p_task, d, th) returning id into p_task;
  return json_build_object('ok', true, 'id', p_task);
end $$;

create or replace function public.todo_image_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_images i using public.todo_tasks t where i.id = p_id and t.id = i.task_id
    and (me.is_admin or (t.owner_id = me.id and t.status in ('list','high')));
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_image(p_token text, p_id uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  d bytea;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select i.data into d from public.todo_images i join public.todo_tasks t on t.id = i.task_id
    where i.id = p_id and (me.is_admin or t.owner_id = me.id);
  if d is null then return json_build_object('error','not_allowed'); end if;
  return json_build_object('data', replace(encode(d, 'base64'), chr(10), ''));
end $$;

create or replace function public.todo_thumbs(p_token text, p_ids uuid[])
returns json language plpgsql stable security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  return json_build_object('thumbs', (
    select coalesce(json_object_agg(i.id, replace(encode(i.thumb, 'base64'), chr(10), '')), '{}'::json)
    from public.todo_images i join public.todo_tasks t on t.id = i.task_id
    where i.id = any(p_ids[1:60]) and (me.is_admin or t.owner_id = me.id)));
end $$;

-- ---------- কমেন্ট ----------
create or replace function public.todo_comment_list(p_token text, p_task uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not exists (select 1 from public.todo_tasks where id = p_task and (me.is_admin or owner_id = me.id)) then
    return json_build_object('error','not_allowed');
  end if;
  return json_build_object('comments', (
    select coalesce(json_agg(json_build_object('id', c.id, 'author_id', c.author_id, 'name', u.name,
             'body', c.body, 'created_at', c.created_at) order by c.created_at), '[]'::json)
    from public.todo_comments c join public.todo_users u on u.id = c.author_id where c.task_id = p_task));
end $$;

create or replace function public.todo_comment_add(p_token text, p_task uuid, p_body text)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if length(btrim(coalesce(p_body,''))) not between 1 and 2000 then return json_build_object('error','bad_comment'); end if;
  if not exists (select 1 from public.todo_tasks where id = p_task and (me.is_admin or owner_id = me.id)) then
    return json_build_object('error','not_allowed');
  end if;
  if (select count(*) from public.todo_comments where task_id = p_task) >= 300 then
    return json_build_object('error','too_many_comments');
  end if;
  insert into public.todo_comments(task_id, author_id, body) values (p_task, me.id, btrim(p_body));
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_comment_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_comments where id = p_id and author_id = me.id;
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

-- নিজের PIN / পাসওয়ার্ড বদল। পুরনোটা todo_login দিয়েই যাচাই হয়, তাই ভুলের হিসাব আর লকও একই থাকে
create or replace function public.todo_set_pin(p_token text, p_old text, p_new text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  r json;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if me.is_admin and (length(coalesce(p_new,'')) not between 10 and 72 or octet_length(p_new) > 72 or p_new = p_old) then
    return json_build_object('error','bad_password');
  end if;
  if not me.is_admin and coalesce(p_new,'') !~ '^[0-9]{3,4}$' then return json_build_object('error','bad_pin'); end if;
  r := public.todo_login(me.name, p_old);
  if r->>'error' is not null then return r; end if;
  update public.todo_users set secret = extensions.crypt(p_new,
    extensions.gen_salt('bf', case when me.is_admin then 10 else 8 end)) where id = me.id;
  delete from public.todo_sessions where user_id = me.id and token_hash <> public.todo_hash(p_token);
  return json_build_object('ok', true);
end $$;

-- p_pin দিলে নতুন PIN সেট হয় ও লক খোলে; p_delete = true হলে ক্লায়েন্ট ও তার সব কাজ মুছে যায়
create or replace function public.todo_client(p_token text, p_id uuid, p_pin text default null, p_delete boolean default false)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not me.is_admin then return json_build_object('error','not_allowed'); end if;
  if p_delete then
    delete from public.todo_users where id = p_id and not is_admin;
  else
    if coalesce(p_pin,'') !~ '^[0-9]{3,4}$' then return json_build_object('error','bad_pin'); end if;
    update public.todo_users set secret = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
      fails = 0, locked_until = null where id = p_id and not is_admin;
    delete from public.todo_sessions s using public.todo_users u
      where s.user_id = u.id and u.id = p_id and not u.is_admin;
  end if;
  return json_build_object('ok', true);
end $$;

revoke execute on function public.todo_key(text), public.todo_hash(text), public.todo_me(text)
  from public, anon, authenticated;
grant usage on schema public to anon;
grant execute on function
  public.todo_login(text,text,boolean), public.todo_logout(text), public.todo_board(text),
  public.todo_save(text,uuid,text,text,date,boolean,uuid), public.todo_move(text,uuid,text,uuid),
  public.todo_image_add(text,uuid,text,text), public.todo_image_delete(text,uuid),
  public.todo_comment_list(text,uuid), public.todo_comment_add(text,uuid,text),
  public.todo_comment_delete(text,uuid), public.todo_set_pin(text,text,text),
  public.todo_image(text,uuid), public.todo_thumbs(text,uuid[]),
  public.todo_delete(text,uuid), public.todo_client(text,uuid,text,boolean)
  to anon;

-- ============================================================
--  👇 শুধু এই ২ লাইন বদলান
-- ============================================================
do $$
declare
  admin_name     text := 'admin';               -- আপনার নাম
  admin_password text := 'CHANGE-ME';           -- কমপক্ষে ১০ অক্ষরের পাসওয়ার্ড
begin
  if admin_password = 'CHANGE-ME' and exists (select 1 from public.todo_users where is_admin) then
    return;   -- আগের অ্যাডমিন যেমন আছে থাক
  end if;
  if admin_password = 'CHANGE-ME' or length(admin_password) not between 10 and 72 then
    raise exception 'admin_password বদলান: ১০ অক্ষর বা তার বেশি দিন, তারপর আবার Run দিন';
  end if;
  if exists (select 1 from public.todo_users where name_key = public.todo_key(admin_name) and not is_admin) then
    raise exception 'এই নামে একজন ক্লায়েন্ট আছে, অন্য অ্যাডমিন নাম দিন';
  end if;
  if exists (select 1 from public.todo_users where is_admin) then
    update public.todo_users set name = admin_name, name_key = public.todo_key(admin_name),
      secret = extensions.crypt(admin_password, extensions.gen_salt('bf', 10)) where is_admin;
    delete from public.todo_sessions s using public.todo_users u where u.id = s.user_id and u.is_admin;
  else
    insert into public.todo_users(name, name_key, secret, is_admin) values
      (admin_name, public.todo_key(admin_name),
       extensions.crypt(admin_password, extensions.gen_salt('bf', 10)), true);
  end if;
end $$;

notify pgrst, 'reload schema';
select 'সব ঠিক আছে ✅' as result;
