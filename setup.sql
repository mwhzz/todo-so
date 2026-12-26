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
-- প্রোফাইলের ছবি। ছবি বদলালে photo_id ও বদলায়, তাই ব্রাউজার পুরনোটা দেখায় না
alter table public.todo_users add column if not exists photo bytea;
alter table public.todo_users add column if not exists photo_id uuid;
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
-- প্রতিটা কোম্পানির আলাদা workspace: নিজের লিংক, মানুষ, কাজ। এক workspace অন্যটার কিছু দেখে না।
-- home হলো আপনার নিজেরটা (লিংকে কিছু লাগে না); আগের সব মানুষ আর কাজ এটাতেই থাকে
create table if not exists public.todo_spaces (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'),
  name text not null,
  home boolean not null default false,
  open_join boolean not null default true,     -- লিংক পেলে যে কেউ নিজে থেকে ঢুকতে পারে কি না
  paused boolean not null default false,
  signup boolean not null default true,        -- শুধু home এ মানে আছে: নতুন workspace খোলা যায় কি না
  logo bytea,
  logo_id uuid,
  created_at timestamptz not null default clock_timestamp()
);
create unique index if not exists todo_spaces_home on public.todo_spaces(home) where home;
insert into public.todo_spaces(slug, name, home)
  select 'main', 'Todo', true where not exists (select 1 from public.todo_spaces where home);
alter table public.todo_users add column if not exists space_id uuid references public.todo_spaces(id) on delete cascade;
alter table public.todo_users add column if not exists is_worker boolean not null default false;
update public.todo_users set space_id = (select id from public.todo_spaces where home) where space_id is null;
alter table public.todo_users alter column space_id set not null;
-- একই নাম আলাদা workspace এ থাকতে পারে
alter table public.todo_users drop constraint if exists todo_users_name_key_key;
create unique index if not exists todo_users_space_name on public.todo_users(space_id, name_key);
alter table public.todo_tasks add column if not exists space_id uuid references public.todo_spaces(id) on delete cascade;
alter table public.todo_tasks add column if not exists assignee_id uuid references public.todo_users(id) on delete set null;
update public.todo_tasks t set space_id = u.space_id from public.todo_users u where u.id = t.owner_id and t.space_id is null;
alter table public.todo_tasks alter column space_id set not null;
create index if not exists todo_tasks_space on public.todo_tasks(space_id, status);
create index if not exists todo_tasks_assignee on public.todo_tasks(assignee_id);
-- এক ক্লায়েন্টের একাধিক কোম্পানি। logo বদলালে logo_id ও বদলায়, তাই ব্রাউজার পুরনোটা দেখায় না
create table if not exists public.todo_companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.todo_users(id) on delete cascade,
  name text not null,
  name_key text not null,
  about text not null default '',
  logo bytea,
  logo_id uuid unique,
  created_at timestamptz not null default clock_timestamp(),
  unique (owner_id, name_key)
);
alter table public.todo_tasks add column if not exists company_id uuid references public.todo_companies(id) on delete set null;
create index if not exists todo_tasks_company on public.todo_tasks(company_id);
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
alter table public.todo_comments add column if not exists edited_at timestamptz;
-- টিমের কেউ চলে গেলেও তার কমেন্ট নামসহ থেকে যায়
alter table public.todo_comments add column if not exists author_name text;
alter table public.todo_comments alter column author_id drop not null;
alter table public.todo_comments drop constraint if exists todo_comments_author_id_fkey;
alter table public.todo_comments add constraint todo_comments_author_id_fkey
  foreign key (author_id) references public.todo_users(id) on delete set null;
-- কমেন্টের সাথের ছবি; কমেন্ট মুছলে ছবিও মুছে যায়
alter table public.todo_images add column if not exists comment_id uuid references public.todo_comments(id) on delete cascade;
create index if not exists todo_images_comment on public.todo_images(comment_id);
-- কাজ জমা দেওয়া: লেখা কাজের সাথেই থাকে, ফাইল যেমন আছে তেমনই (ছোট করা হয় না)
alter table public.todo_tasks add column if not exists result text not null default '';
alter table public.todo_tasks add column if not exists delivered_at timestamptz;
create table if not exists public.todo_files (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.todo_tasks(id) on delete cascade,
  name text not null,
  data bytea not null,
  thumb bytea,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.todo_files alter column data set storage external;
create index if not exists todo_files_task on public.todo_files(task_id);
-- কে কোন কাজের কমেন্ট শেষ কখন দেখেছে
create table if not exists public.todo_seen (
  task_id uuid not null references public.todo_tasks(id) on delete cascade,
  user_id uuid not null references public.todo_users(id) on delete cascade,
  seen_at timestamptz not null,
  primary key (task_id, user_id)
);
-- কাজের ভেতরের ছোট ছোট কাজ
create table if not exists public.todo_subs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.todo_tasks(id) on delete cascade,
  title text not null,
  done boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists todo_subs_task on public.todo_subs(task_id, position);
-- নোটিফিকেশন। session মুছলে (লগআউট, PIN বদল) সেই ফোনে নোটিফিকেশনও বন্ধ হয়
create table if not exists public.todo_push_config (
  one boolean primary key default true check (one),
  url text not null, apikey text not null, subject text not null,
  public_key text not null, private_key text not null
);
create table if not exists public.todo_push_subs (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null references public.todo_sessions(token_hash) on delete cascade,
  endpoint text not null unique,
  p256dh text not null, auth text not null, lang text not null default 'en',
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.todo_push_log (request_id bigint primary key, created_at timestamptz not null default now());
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'pg_net চালু হয়নি, নোটিফিকেশন ছাড়া বাকি সব চলবে: %', sqlerrm;
end $$;

-- টেবিলে সরাসরি কারও ঢোকার অনুমতি নেই; সব কাজ নিচের ফাংশন দিয়ে হয়
alter table public.todo_users enable row level security;
alter table public.todo_spaces enable row level security;
alter table public.todo_files enable row level security;
revoke all on public.todo_files from public, anon, authenticated;
revoke all on public.todo_spaces from public, anon, authenticated;
alter table public.todo_sessions enable row level security;
alter table public.todo_tasks enable row level security;
alter table public.todo_images enable row level security;
alter table public.todo_comments enable row level security;
alter table public.todo_companies enable row level security;
revoke all on public.todo_companies from public, anon, authenticated;
alter table public.todo_seen enable row level security;
revoke all on public.todo_seen from public, anon, authenticated;
alter table public.todo_subs enable row level security;
revoke all on public.todo_subs from public, anon, authenticated;
alter table public.todo_push_config enable row level security;
alter table public.todo_push_subs enable row level security;
alter table public.todo_push_log enable row level security;
revoke all on public.todo_push_config, public.todo_push_subs, public.todo_push_log from public, anon, authenticated;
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
    join public.todo_spaces w on w.id = u.space_id
  where s.token_hash = public.todo_hash(p_token) and s.expires_at > now() and not w.paused
$$;

-- কে কী পারে, সব নিয়ম এই কয়টা ফাংশনেই। প্রতিটা আগে workspace মেলায়
-- দেখা: অ্যাডমিন সব, বাকিরা নিজের দেওয়া কাজ, টিম তাকে দেওয়া কাজও
create or replace function public.todo_can(me public.todo_users, t public.todo_tasks) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(t.space_id = me.space_id and
    (me.is_admin or t.owner_id = me.id or (me.is_worker and t.assignee_id = me.id)), false)
$$;
-- লেখা বদলানো বা মোছা: ক্লায়েন্ট কাজ শুরু হওয়ার আগে পর্যন্ত, টিম নিজের খোলা কাজ যেকোনো সময়
create or replace function public.todo_can_edit(me public.todo_users, t public.todo_tasks) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(t.space_id = me.space_id and
    (me.is_admin or (t.owner_id = me.id and (me.is_worker or t.status in ('list','high')))), false)
$$;
-- ধাপ বদলানো আর টিক দেওয়া
create or replace function public.todo_can_run(me public.todo_users, t public.todo_tasks) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(t.space_id = me.space_id and
    (me.is_admin or (me.is_worker and t.assignee_id = me.id)), false)
$$;
create or replace function public.todo_is_root(me public.todo_users) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(me.is_admin and exists (select 1 from public.todo_spaces where id = me.space_id and home), false)
$$;
-- একটা কাজের খবর কাদের পাওয়ার কথা, যে করল সে বাদে
create or replace function public.todo_watch(me public.todo_users, t public.todo_tasks) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(u.id), '{}') from public.todo_users u
  where u.space_id = t.space_id and u.id <> me.id and (u.is_admin or u.id in (t.owner_id, t.assignee_id))
$$;

drop function if exists public.todo_push(uuid,uuid,jsonb,text);
-- নোটিফিকেশনে যেকোনো সমস্যা হলেও আসল কাজ (সেভ, কমেন্ট) আটকায় না
create or replace function public.todo_push(p_to uuid[], p_data jsonb, p_only text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.todo_push_config;
  s jsonb;
begin
  select * into c from public.todo_push_config;
  if c.url is null then return; end if;
  begin
    -- আগের পাঠানোয় যে ফোনগুলো আর নেই বলে জানা গেছে সেগুলো বাদ
    delete from public.todo_push_subs where id::text in (
      select jsonb_array_elements_text(case when r.status_code = 200 then r.content::jsonb -> 'gone' else '[]'::jsonb end)
      from public.todo_push_log l join net._http_response r on r.id = l.request_id);
    delete from public.todo_push_log l where l.created_at < now() - interval '1 day'
      or exists (select 1 from net._http_response r where r.id = l.request_id);
  exception when others then raise warning 'todo_push cleanup: %', sqlerrm;
  end;
  p_data := p_data || jsonb_build_object('company', (select o.name from public.todo_tasks x
    join public.todo_companies o on o.id = x.company_id where x.id::text = p_data->>'task'),
    'space', (select w.slug from public.todo_users u join public.todo_spaces w on w.id = u.space_id
      where u.id = p_to[1] and not w.home));
  select jsonb_agg(jsonb_build_object('id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'lang', p.lang))
    into s
    from public.todo_push_subs p join public.todo_sessions e on e.token_hash = p.token_hash
      join public.todo_users u on u.id = e.user_id
    where e.expires_at > now() and case when p_only is not null then p.token_hash = p_only
      else u.id = any(p_to) end;
  if s is null then return; end if;
  insert into public.todo_push_log(request_id) values (net.http_post(
    url := c.url,
    body := jsonb_build_object('subs', s, 'data', p_data,
      'vapid', jsonb_build_object('public', c.public_key, 'private', c.private_key, 'subject', c.subject)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', c.apikey),
    timeout_milliseconds := 15000)) on conflict do nothing;
exception when others then raise warning 'todo_push: %', sqlerrm;
end $$;

create or replace function public.todo_session(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from public.todo_sessions where expires_at < now();
  insert into public.todo_sessions values (public.todo_hash(tok), p_user, now() + interval '60 days');
  return tok;
end $$;

-- এক workspace এ কতজন: আপনারটায় ২০০, অন্যদেরটায় ৬০
create or replace function public.todo_full(w public.todo_spaces) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) >= case when w.home then 200 else 60 end from public.todo_users where space_id = w.id
$$;
create or replace function public.todo_space_bytes(p_space uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select ((select coalesce(sum(octet_length(i.data)), 0) from public.todo_images i
      join public.todo_tasks t on t.id = i.task_id where t.space_id = p_space)
    + (select coalesce(sum(octet_length(f.data)), 0) from public.todo_files f
      join public.todo_tasks t on t.id = f.task_id where t.space_id = p_space))::bigint
$$;
-- ফ্রি ডাটাবেস ৫০০ MB: ছবি আর ফাইল মিলে মোট ৩৫০ MB, আর অন্যদের প্রতিটা workspace ৫০ MB পর্যন্ত।
-- মোট ২৫০ MB পেরোলে অন্য workspace আর কিছু রাখতে পারে না, যাতে home এর জন্য জায়গা থাকে
create or replace function public.todo_room(p_space uuid, p_add bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare total bigint;
begin
  select p_add + (select coalesce(sum(octet_length(data)), 0) from public.todo_images)
    + (select coalesce(sum(octet_length(data)), 0) from public.todo_files) into total;
  return total <= 350000000 and (exists (select 1 from public.todo_spaces where id = p_space and home)
    or (total <= 250000000 and p_add + public.todo_space_bytes(p_space) <= 50000000));
end $$;
-- base64 থেকে ছোট JPEG; ঠিক না হলে null
create or replace function public.todo_jpeg(p text) returns bytea
language plpgsql immutable set search_path = '' as $$
declare d bytea;
begin
  if length(p) > 90000 then return null; end if;
  d := decode(p, 'base64');
  return case when substring(d from 1 for 3) = '\xffd8ff'::bytea then d end;
exception when others then return null;
end $$;

-- ---------- ওয়েবসাইট যেগুলো ব্যবহার করে ----------
-- ভুল হলে raise না করে {error} ফেরত দেয়, নইলে ভুল PIN গোনার হিসাবটাও rollback হয়ে যেত
-- p_space: কোন workspace; null হলে home
drop function if exists public.todo_login(text,text,boolean);
create or replace function public.todo_login(p_name text, p_pin text, p_create boolean default false, p_space text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  u public.todo_users;
  w public.todo_spaces;
  k text := public.todo_key(p_name);
begin
  select * into w from public.todo_spaces where case when p_space is null then home else slug = lower(p_space) end;
  if w.id is null then return json_build_object('error','no_space'); end if;
  if w.paused then return json_build_object('error','paused'); end if;
  if length(k) < 2 or length(k) > 40 then return json_build_object('error','bad_name'); end if;
  if length(coalesce(p_pin,'')) > 72 then return json_build_object('error','wrong_pin'); end if;

  select * into u from public.todo_users where space_id = w.id and name_key = k for update;

  if u.id is null then
    if not p_create then return json_build_object('error', case when w.open_join then 'no_user' else 'join_closed' end); end if;
    if not w.open_join then return json_build_object('error','join_closed'); end if;
    if coalesce(p_pin,'') !~ '^[0-9]{3,4}$' then return json_build_object('error','bad_pin'); end if;
    if public.todo_full(w) then return json_build_object('error','full'); end if;
    insert into public.todo_users(space_id, name, name_key, secret)
      values (w.id, regexp_replace(btrim(p_name), '\s+', ' ', 'g'), k,
              extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
      on conflict (space_id, name_key) do nothing returning * into u;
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

  return json_build_object('token', public.todo_session(u.id));
end $$;

create or replace function public.todo_logout(p_token text)
returns json language plpgsql security definer set search_path = '' as $$
begin
  delete from public.todo_sessions where token_hash = public.todo_hash(p_token);
  return json_build_object('ok', true);
end $$;

-- কোম্পানির নাম-লোগো: নিজেরটা, অ্যাডমিন হলে workspace এর সব, টিম হলে তার হাতে থাকা কাজেরগুলো
create or replace function public.todo_sees_company(me public.todo_users, o public.todo_companies) returns boolean
language sql stable security definer set search_path = '' as $$
  select o.owner_id = me.id
    or (me.is_admin and exists (select 1 from public.todo_users u where u.id = o.owner_id and u.space_id = me.space_id))
    or (me.is_worker and exists (select 1 from public.todo_tasks t where t.company_id = o.id and t.assignee_id = me.id))
$$;

create or replace function public.todo_board(p_token text)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  w public.todo_spaces;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select * into w from public.todo_spaces where id = me.space_id;
  return json_build_object(
    'team', true,
    'delivery', true,
    'space', json_build_object('name', w.name, 'slug', w.slug, 'home', w.home, 'logo_id', w.logo_id, 'join', w.open_join),
    'images', true,
    'comments', true,
    'photos', true,
    'subs', true,
    'chat', true,
    'storage', case when not me.is_admin then null when w.home then pg_database_size(current_database()) else public.todo_space_bytes(w.id) end,
    'storage_max', case when w.home then 500 else 50 end,
    'push', json_build_object('key', (select public_key from public.todo_push_config)),
    'me', json_build_object('id', me.id, 'name', me.name, 'admin', me.is_admin, 'worker', me.is_worker, 'root', me.is_admin and w.home, 'photo_id', me.photo_id),
    -- অ্যাডমিন সবাইকে দেখে; টিম শুধু যাদের কাজ তার হাতে আছে
    'clients', case when me.is_admin or me.is_worker then (
      select coalesce(json_agg(json_build_object('id', u.id, 'name', u.name, 'photo_id', u.photo_id, 'worker', u.is_worker,
               'locked', me.is_admin and coalesce(u.locked_until > now(), false)) order by u.created_at), '[]'::json)
      from public.todo_users u where u.space_id = me.space_id and u.id <> me.id and (me.is_admin
        or exists (select 1 from public.todo_tasks x where x.owner_id = u.id and x.assignee_id = me.id))) else '[]'::json end,
    'companies', (
      select coalesce(json_agg(json_build_object('id', o.id, 'owner_id', o.owner_id, 'name', o.name,
               'about', o.about, 'logo_id', o.logo_id) order by o.created_at), '[]'::json)
      from public.todo_companies o where public.todo_sees_company(me, o)),
    'tasks', (
      select coalesce(json_agg(json_build_object('id', id, 'company_id', company_id, 'owner_id', owner_id, 'title', title,
               'assignee_id', case when me.is_admin or me.is_worker then assignee_id end,
               'details', details, 'due', due, 'status', status, 'created_at', created_at,
               'done_at', done_at, 'result', result, 'delivered_at', delivered_at, 'files', (
                 select coalesce(json_agg(json_build_object('id', f.id, 'name', f.name, 'size', octet_length(f.data), 'pic', f.thumb is not null) order by f.created_at), '[]'::json)
                 from public.todo_files f where f.task_id = todo_tasks.id),
               'images', (
                 select coalesce(json_agg(i.id order by i.created_at), '[]'::json)
                 from public.todo_images i where i.task_id = todo_tasks.id and i.comment_id is null),
               'subs', (
                 select coalesce(json_agg(json_build_object('id', b.id, 'title', b.title, 'done', b.done) order by b.position), '[]'::json)
                 from public.todo_subs b where b.task_id = todo_tasks.id),
               'comments', (select count(*) from public.todo_comments c where c.task_id = todo_tasks.id),
               'last_by', (select c.author_id from public.todo_comments c where c.task_id = todo_tasks.id
                           order by c.created_at desc limit 1),
               -- অন্যজনের কয়টা মেসেজ এখনো পড়া হয়নি, আর শেষটা কী
               'unread', (select count(*) from public.todo_comments c where c.task_id = todo_tasks.id and c.author_id is distinct from me.id
                 and c.created_at > coalesce(
                   (select s.seen_at from public.todo_seen s where s.task_id = todo_tasks.id and s.user_id = me.id),
                   (select max(m.created_at) from public.todo_comments m where m.task_id = todo_tasks.id and m.author_id = me.id),
                   '-infinity')),
               'last', (select json_build_object('id', coalesce(u.id::text, 'gone'), 'name', coalesce(u.name, c.author_name, ''), 'photo_id', u.photo_id, 'text', left(c.body, 160), 'at', c.created_at)
                 from public.todo_comments c left join public.todo_users u on u.id = c.author_id
                 where c.task_id = todo_tasks.id and c.author_id is distinct from me.id order by c.created_at desc limit 1)) order by position, created_at), '[]'::json)
      from public.todo_tasks where space_id = me.space_id and public.todo_can(me, todo_tasks)));
end $$;

drop function if exists public.todo_save(text,uuid,text,text,date,boolean,uuid);
drop function if exists public.todo_save(text,uuid,text,text,date,boolean,uuid,uuid);
-- p_assignee শুধু নতুন কাজে লাগে; পরে বদলাতে todo_assign
create or replace function public.todo_save(p_token text, p_id uuid, p_title text, p_details text,
  p_due date, p_high boolean, p_owner uuid default null, p_company uuid default null, p_assignee uuid default null)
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
    if not exists (select 1 from public.todo_users where id = own and space_id = me.space_id) then
      return json_build_object('error','not_allowed');
    end if;
    if not me.is_admin then p_assignee := case when me.is_worker then me.id end;
    elsif p_assignee is not null and not exists (select 1 from public.todo_users
        where id = p_assignee and space_id = me.space_id and is_worker) then
      return json_build_object('error','not_allowed');
    end if;
    if not me.is_admin and
       (select count(*) from public.todo_tasks where owner_id = own and status <> 'done') >= 200 then
      return json_build_object('error','too_many');
    end if;
    if p_company is not null and not exists (select 1 from public.todo_companies where id = p_company and owner_id = own) then
      return json_build_object('error','not_allowed');
    end if;
    insert into public.todo_tasks(space_id, owner_id, assignee_id, company_id, title, details, due, status, position)
      values (me.space_id, own, p_assignee, p_company, btrim(p_title), btrim(coalesce(p_details,'')), p_due, st,
        (select coalesce(max(position), 0) + 1 from public.todo_tasks where status = st and space_id = me.space_id))
      returning * into t;
    p_id := t.id;
    perform public.todo_push(array_remove(public.todo_watch(me, t), t.assignee_id),
      jsonb_build_object('kind', 'new', 'who', me.name, 'title', t.title, 'task', p_id));
    if t.assignee_id <> me.id then
      perform public.todo_push(array[t.assignee_id],
        jsonb_build_object('kind', 'assigned', 'who', me.name, 'title', t.title, 'task', p_id));
    end if;
  else
    select * into t from public.todo_tasks where id = p_id;
    if not public.todo_can_edit(me, t) then
      return json_build_object('error','not_allowed');
    end if;
    if p_company is not null and not exists (select 1 from public.todo_companies where id = p_company and owner_id = t.owner_id) then
      return json_build_object('error','not_allowed');
    end if;
    if t.status in ('doing','done') then st := t.status; end if;
    update public.todo_tasks set title = btrim(p_title), details = btrim(coalesce(p_details,'')),
      due = p_due, status = st, company_id = p_company,
      position = case when st = t.status then position else
        (select coalesce(max(x.position), 0) + 1 from public.todo_tasks x where x.status = st and x.space_id = me.space_id) end
      where id = p_id;
  end if;
  return json_build_object('ok', true, 'id', p_id);
end $$;

-- p_before: যে কাজটার ঠিক আগে বসবে; null হলে কলামের শেষে
create or replace function public.todo_move(p_token text, p_id uuid, p_status text, p_before uuid default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  pos double precision;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if p_status is null or p_status not in ('list','high','doing','done') then
    return json_build_object('error','not_allowed');
  end if;
  perform pg_advisory_xact_lock(748201);
  select * into t from public.todo_tasks where id = p_id;
  if not public.todo_can_run(me, t) then return json_build_object('error','not_allowed'); end if;
  select position - 0.5 into pos from public.todo_tasks
    where id = p_before and status = p_status and id <> p_id and space_id = t.space_id;
  if pos is null then
    select coalesce(max(position), 0) + 1 into pos from public.todo_tasks where status = p_status and space_id = t.space_id;
  end if;
  update public.todo_tasks set position = pos, status = p_status,
    done_at = case when p_status = 'done' then coalesce(done_at, now()) end
    where id = p_id;
  update public.todo_tasks x set position = r.n
    from (select id, row_number() over (order by position, created_at) n
          from public.todo_tasks where status = p_status and space_id = t.space_id) r
    where x.id = r.id;
  if t.status <> p_status then
    if t.owner_id <> me.id then
      perform public.todo_push(array[t.owner_id],
        jsonb_build_object('kind', 'status', 'title', t.title, 'status', p_status, 'task', p_id));
    end if;
    perform public.todo_push(array_remove(public.todo_watch(me, t), t.owner_id),
      jsonb_build_object('kind', 'moved', 'who', me.name, 'title', t.title, 'status', p_status, 'task', p_id));
  end if;
  return json_build_object('ok', true);
end $$;

-- কাজটা টিমের কাকে দেওয়া হলো; p_user null হলে কারও কাছে না
create or replace function public.todo_assign(p_token text, p_id uuid, p_user uuid default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select * into t from public.todo_tasks where id = p_id and space_id = me.space_id for update;
  if not me.is_admin or t.id is null or (p_user is not null and not exists (
      select 1 from public.todo_users where id = p_user and space_id = me.space_id and is_worker)) then
    return json_build_object('error','not_allowed');
  end if;
  if p_user is distinct from t.assignee_id then
    update public.todo_tasks set assignee_id = p_user where id = p_id;
    if p_user is not null then
      perform public.todo_push(array[p_user],
        jsonb_build_object('kind', 'assigned', 'who', me.name, 'title', t.title, 'task', p_id));
    end if;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_tasks where id = p_id and public.todo_can_edit(me, todo_tasks);
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

-- ---------- ছবি ----------
-- ভেতরের ফাংশন: ছবি যাচাই করে রাখে। p_comment দিলে সেটা কমেন্টের ছবি
create or replace function public.todo_image_put(me public.todo_users, p_task uuid, p_data text, p_thumb text, p_comment uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare
  d bytea;
  th bytea;
  new_id uuid;
begin
  -- ব্রাউজার ছবি ছোট করেই পাঠায় (সাধারণত ৩০০ KB এর নিচে); এর বড় কিছু সার্ভার নেয় না
  if p_data is null or p_thumb is null or length(p_data) > 800000 or length(p_thumb) > 90000 then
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
  if p_comment is null and (select count(*) from public.todo_images where task_id = p_task and comment_id is null) >= 10 then
    return json_build_object('error','too_many_images');
  end if;
  -- একজন ক্লায়েন্ট সর্বোচ্চ ৬০ MB ছবি
  if not public.todo_room(me.space_id, octet_length(d))
     or (not me.is_admin and (select coalesce(sum(octet_length(i.data)), 0) from public.todo_images i
         join public.todo_tasks x on x.id = i.task_id where x.owner_id = me.id) > 60000000) then
    return json_build_object('error','images_full');
  end if;
  insert into public.todo_images(task_id, data, thumb, comment_id) values (p_task, d, th, p_comment) returning id into new_id;
  return json_build_object('ok', true, 'id', new_id);
end $$;

-- কাজ শুরু হয়ে গেলেও ক্লায়েন্ট ছবি যোগ করতে পারে (বাদ দিতে পারে না)
create or replace function public.todo_image_add(p_token text, p_task uuid, p_data text, p_thumb text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  r json;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select * into t from public.todo_tasks where id = p_task and public.todo_can(me, todo_tasks);
  if t.id is null then return json_build_object('error','not_allowed'); end if;
  r := public.todo_image_put(me, p_task, p_data, p_thumb, null);
  -- নতুন কাজের সাথের ছবিতে আলাদা নোটিফিকেশন না, শুধু পরে যোগ করলে
  if r->>'error' is null and t.created_at < now() - interval '2 minutes' then
    perform public.todo_push(public.todo_watch(me, t),
      jsonb_build_object('kind', 'image', 'who', me.name, 'title', t.title, 'task', t.id));
  end if;
  return r;
end $$;

create or replace function public.todo_image_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_images i using public.todo_tasks t where i.id = p_id and t.id = i.task_id and i.comment_id is null
    and public.todo_can_edit(me, t);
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
    where i.id = p_id and public.todo_can(me, t);
  if d is null then return json_build_object('error','not_allowed'); end if;
  return json_build_object('data', replace(encode(d, 'base64'), chr(10), ''));
end $$;

create or replace function public.todo_thumbs(p_token text, p_ids uuid[])
returns json language plpgsql stable security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  return json_build_object('thumbs', (
    select coalesce(json_object_agg(x.id, replace(encode(x.pic, 'base64'), chr(10), '')), '{}'::json) from (
      select i.id, i.thumb as pic from public.todo_images i join public.todo_tasks t on t.id = i.task_id
        where i.id = any(p_ids[1:60]) and public.todo_can(me, t)
      union all
      select f.id, f.thumb from public.todo_files f join public.todo_tasks t on t.id = f.task_id
        where f.id = any(p_ids[1:60]) and f.thumb is not null and public.todo_can(me, t)
      union all
      select o.logo_id, o.logo from public.todo_companies o
        where o.logo_id = any(p_ids[1:60]) and public.todo_sees_company(me, o)
      union all
      select w.logo_id, w.logo from public.todo_spaces w where w.logo_id = any(p_ids[1:60]) and w.id = me.space_id
      union all     -- অ্যাডমিন আর টিমের ছবি সবাই দেখে, ক্লায়েন্টের ছবি শুধু সে নিজে, অ্যাডমিন আর টিম
      select u.photo_id, u.photo from public.todo_users u
        where u.photo_id = any(p_ids[1:60]) and u.space_id = me.space_id
          and (me.is_admin or me.is_worker or u.is_admin or u.is_worker or u.id = me.id)) x));
end $$;

-- ---------- কাজ জমা ----------
-- জমা দেয় অ্যাডমিন বা যার হাতে কাজটা; কাজটা যে দেখতে পারে সে ফাইলও নামাতে পারে।
-- ফাইলগুলো আগে ওঠে, তারপর এটা ডাকলে সবাই খবর পায়। লেখা আর ফাইল কিছুই না থাকলে জমাটা উঠে যায়
create or replace function public.todo_deliver(p_token text, p_task uuid, p_note text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  n text := btrim(coalesce(p_note,''));
  has boolean;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select * into t from public.todo_tasks where id = p_task for update;
  if not public.todo_can_run(me, t) then return json_build_object('error','not_allowed'); end if;
  if length(n) > 4000 then return json_build_object('error','bad_note'); end if;
  has := n <> '' or exists (select 1 from public.todo_files where task_id = p_task);
  update public.todo_tasks set result = n, delivered_at = case when has then now() end where id = p_task;
  if has then
    perform public.todo_push(public.todo_watch(me, t),
      jsonb_build_object('kind', 'delivered', 'who', me.name, 'title', t.title, 'task', t.id));
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_file_add(p_token text, p_task uuid, p_name text, p_data text, p_thumb text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  n text := btrim(regexp_replace(coalesce(p_name,''), '[\\/:*?"<>|[:cntrl:]]+', ' ', 'g'));
  d bytea;
  new_id uuid;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select * into t from public.todo_tasks where id = p_task;
  if not public.todo_can_run(me, t) then return json_build_object('error','not_allowed'); end if;
  if length(n) not between 1 and 200 or coalesce(p_data,'') = '' then return json_build_object('error','bad_file'); end if;
  if length(p_data) > 7000000 then return json_build_object('error','big_file'); end if;     -- আসল ফাইল প্রায় ৫ MB
  begin d := decode(p_data, 'base64');
  exception when others then return json_build_object('error','bad_file');
  end;
  perform pg_advisory_xact_lock(748202);
  if (select count(*) from public.todo_files where task_id = p_task) >= 10 then return json_build_object('error','too_many_files'); end if;
  if not public.todo_room(me.space_id, octet_length(d)) then return json_build_object('error','images_full'); end if;
  insert into public.todo_files(task_id, name, data, thumb) values (p_task, n, d, public.todo_jpeg(p_thumb)) returning id into new_id;
  return json_build_object('ok', true, 'id', new_id);
end $$;

create or replace function public.todo_file_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_files f using public.todo_tasks t where f.id = p_id and t.id = f.task_id and public.todo_can_run(me, t);
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_file(p_token text, p_id uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  d bytea;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select f.data into d from public.todo_files f join public.todo_tasks t on t.id = f.task_id
    where f.id = p_id and public.todo_can(me, t);
  if d is null then return json_build_object('error','not_allowed'); end if;
  return json_build_object('data', replace(encode(d, 'base64'), chr(10), ''));
end $$;

-- ---------- প্রোফাইলের ছবি ----------
-- p_photo: নতুন JPEG (base64), খালি হলে ছবি বাদ। p_user শুধু অ্যাডমিন দিতে পারে
create or replace function public.todo_photo(p_token text, p_photo text, p_user uuid default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  d bytea;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if p_user is not null and p_user <> me.id and not me.is_admin then
    return json_build_object('error','not_allowed');
  end if;
  if coalesce(p_photo,'') <> '' then
    d := public.todo_jpeg(p_photo);
    if d is null then return json_build_object('error','bad_image'); end if;
  end if;
  update public.todo_users set photo = d, photo_id = case when d is not null then gen_random_uuid() end
    where id = coalesce(p_user, me.id) and space_id = me.space_id;
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

-- ---------- কোম্পানি ----------
-- p_logo: null হলে আগের লোগো থাকে, খালি হলে মুছে যায়, নইলে নতুন JPEG (base64)
create or replace function public.todo_company_save(p_token text, p_id uuid, p_name text, p_about text,
  p_logo text default null, p_owner uuid default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  own uuid;
  k text := public.todo_key(p_name);
  d bytea;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if length(k) not between 1 and 60 or length(coalesce(p_about,'')) > 2000 then
    return json_build_object('error','bad_company');
  end if;
  if coalesce(p_logo,'') <> '' then
    d := public.todo_jpeg(p_logo);
    if d is null then return json_build_object('error','bad_image'); end if;
  end if;
  if p_id is null then
    own := case when me.is_admin then coalesce(p_owner, me.id) else me.id end;
    if not exists (select 1 from public.todo_users where id = own and space_id = me.space_id) then return json_build_object('error','not_allowed'); end if;
  else
    select o.owner_id into own from public.todo_companies o join public.todo_users u on u.id = o.owner_id
      where o.id = p_id and (o.owner_id = me.id or (me.is_admin and u.space_id = me.space_id));
    if own is null then return json_build_object('error','not_allowed'); end if;
  end if;
  perform pg_advisory_xact_lock(748203);
  if exists (select 1 from public.todo_companies where owner_id = own and name_key = k and id is distinct from p_id) then
    return json_build_object('error','company_taken');
  end if;
  if p_id is null then
    if (select count(*) from public.todo_companies where owner_id = own) >= 30 then
      return json_build_object('error','too_many_companies');
    end if;
    insert into public.todo_companies(owner_id, name, name_key) values (own, '', k) returning id into p_id;
  end if;
  update public.todo_companies set name = regexp_replace(btrim(p_name), '\s+', ' ', 'g'), name_key = k,
    about = btrim(coalesce(p_about,'')),
    logo = case when p_logo is null then logo else d end,
    logo_id = case when p_logo is null then logo_id when d is null then null else gen_random_uuid() end
    where id = p_id;
  return json_build_object('ok', true, 'id', p_id);
end $$;

-- কোম্পানি মুছলে তার কাজগুলো থেকে যায়, শুধু কোম্পানির নাম উঠে যায়
create or replace function public.todo_company_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_companies o using public.todo_users u where o.id = p_id and u.id = o.owner_id
    and (o.owner_id = me.id or (me.is_admin and u.space_id = me.space_id));
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

-- ---------- সাব-কাজ ----------
create or replace function public.todo_sub_add(p_token text, p_task uuid, p_titles text[])
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  names text[];
  n int;
  recent boolean;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select array_agg(btrim(x) order by o) into names from unnest(p_titles) with ordinality u(x, o) where btrim(coalesce(x,'')) <> '';
  if names is null or exists (select 1 from unnest(names) x where length(x) > 200) then
    return json_build_object('error','bad_sub');
  end if;
  perform pg_advisory_xact_lock(748204);
  select * into t from public.todo_tasks where id = p_task and public.todo_can(me, todo_tasks);
  if t.id is null then return json_build_object('error','not_allowed'); end if;
  select count(*), coalesce(bool_or(created_at > now() - interval '2 minutes'), false) into n, recent
    from public.todo_subs where task_id = p_task;
  if n + cardinality(names) > 50 then return json_build_object('error','too_many_subs'); end if;
  insert into public.todo_subs(task_id, title, position)
    select p_task, x, o + (select coalesce(max(position), 0) from public.todo_subs where task_id = p_task)
    from unnest(names) with ordinality u(x, o);
  -- পরপর কয়েকটা যোগ করলে একটাই নোটিফিকেশন, আর নতুন কাজের সাথেরগুলোতে আলাদা কিছু না
  if not recent and t.created_at < now() - interval '2 minutes' then
    perform public.todo_push(public.todo_watch(me, t),
      jsonb_build_object('kind', 'sub', 'who', me.name, 'title', t.title, 'text', names[1], 'task', t.id));
  end if;
  return json_build_object('ok', true);
end $$;

-- শেষ হওয়ার টিক দেয় অ্যাডমিন, বা যাকে কাজটা দেওয়া হয়েছে
create or replace function public.todo_sub_done(p_token text, p_id uuid, p_done boolean)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  update public.todo_subs b set done = coalesce(p_done, false) from public.todo_tasks t
    where b.id = p_id and t.id = b.task_id and public.todo_can_run(me, t);
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_sub_delete(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  delete from public.todo_subs b using public.todo_tasks t where b.id = p_id and t.id = b.task_id
    and public.todo_can_edit(me, t);
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

-- ---------- কমেন্ট ----------
create or replace function public.todo_comment_list(p_token text, p_task uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not exists (select 1 from public.todo_tasks where id = p_task and public.todo_can(me, todo_tasks)) then
    return json_build_object('error','not_allowed');
  end if;
  -- নতুন কিছু থাকলেই শুধু লেখে, প্রতিবার না
  insert into public.todo_seen as s values (p_task, me.id, clock_timestamp())
    on conflict (task_id, user_id) do update set seen_at = excluded.seen_at
    where exists (select 1 from public.todo_comments c where c.task_id = p_task and c.created_at > s.seen_at);
  return json_build_object(
    'seen', (select max(s.seen_at) from public.todo_seen s join public.todo_users u on u.id = s.user_id
      where s.task_id = p_task and s.user_id <> me.id
        and (me.is_admin or me.is_worker or u.is_admin or u.is_worker)),
    'comments', (
      select coalesce(json_agg(json_build_object('id', c.id, 'author_id', coalesce(c.author_id::text, 'gone'), 'name', coalesce(u.name, c.author_name, ''), 'photo_id', u.photo_id,
               'body', c.body, 'created_at', c.created_at, 'edited', c.edited_at is not null,
               'image', (select i.id from public.todo_images i where i.comment_id = c.id limit 1)) order by c.created_at), '[]'::json)
      from public.todo_comments c left join public.todo_users u on u.id = c.author_id where c.task_id = p_task));
end $$;

drop function if exists public.todo_comment_add(text,uuid,text);
create or replace function public.todo_comment_add(p_token text, p_task uuid, p_body text, p_data text default null, p_thumb text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  t public.todo_tasks;
  b text := btrim(coalesce(p_body,''));
  new_id uuid;
  r json;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if length(b) > 2000 or (b = '' and p_data is null) then return json_build_object('error','bad_comment'); end if;
  select * into t from public.todo_tasks where id = p_task and public.todo_can(me, todo_tasks);
  if t.id is null then
    return json_build_object('error','not_allowed');
  end if;
  if (select count(*) from public.todo_comments where task_id = p_task) >= 300 then
    return json_build_object('error','too_many_comments');
  end if;
  insert into public.todo_comments(task_id, author_id, body) values (p_task, me.id, b) returning id into new_id;
  if p_data is not null then
    r := public.todo_image_put(me, p_task, p_data, p_thumb, new_id);
    if r->>'error' is not null then
      delete from public.todo_comments where id = new_id;
      return r;
    end if;
  end if;
  perform public.todo_push(public.todo_watch(me, t),
    jsonb_build_object('kind', 'comment', 'who', me.name, 'title', t.title, 'text', left(b, 160), 'task', t.id));
  return json_build_object('ok', true, 'id', new_id);
end $$;

create or replace function public.todo_comment_edit(p_token text, p_id uuid, p_body text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  b text := btrim(coalesce(p_body,''));
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if length(b) > 2000 or (b = '' and not exists (select 1 from public.todo_images where comment_id = p_id)) then
    return json_build_object('error','bad_comment');
  end if;
  update public.todo_comments set body = b, edited_at = now() where id = p_id and author_id = me.id;
  if not found then return json_build_object('error','not_allowed'); end if;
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

-- ---------- নোটিফিকেশন ----------
-- অ্যাডমিন প্রথমবার চালু করলে তার ব্রাউজার key বানিয়ে দেয়; একবার বসলে key আর বদলায় না
create or replace function public.todo_push_setup(p_token text, p_url text, p_apikey text, p_subject text, p_public text, p_private text)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  -- key আর ঠিকানা সবার জন্য একটাই, তাই শুধু home এর অ্যাডমিন বসাতে পারে
  if not public.todo_is_root(me) then return json_build_object('error','not_allowed'); end if;
  if coalesce(p_url,'') !~ '^(https://[a-z0-9-]+\.supabase\.co|http://localhost:[0-9]+)/functions/v1/notify$'
     or length(coalesce(p_public,'')) <> 87 or length(coalesce(p_private,'')) <> 43
     or coalesce(p_apikey,'') = '' or coalesce(p_subject,'') !~ '^https?://' then
    return json_build_object('error','other');
  end if;
  insert into public.todo_push_config(url, apikey, subject, public_key, private_key)
    values (p_url, p_apikey, p_subject, p_public, p_private)
    on conflict (one) do update set url = excluded.url, apikey = excluded.apikey, subject = excluded.subject;
  return json_build_object('key', (select public_key from public.todo_push_config));
end $$;

create or replace function public.todo_push_on(p_token text, p_endpoint text, p_p256dh text, p_auth text, p_lang text)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if coalesce(p_endpoint,'') !~ '^https://' or length(p_endpoint) > 1000
     or length(coalesce(p_p256dh,'')) <> 87 or length(coalesce(p_auth,'')) <> 22 then
    return json_build_object('error','other');
  end if;
  insert into public.todo_push_subs(token_hash, endpoint, p256dh, auth, lang)
    values (public.todo_hash(p_token), p_endpoint, p_p256dh, p_auth, case when p_lang = 'bn' then 'bn' else 'en' end)
    on conflict (endpoint) do update set token_hash = excluded.token_hash, p256dh = excluded.p256dh,
      auth = excluded.auth, lang = excluded.lang, created_at = clock_timestamp();
  -- একজনের সর্বোচ্চ ১০টা ডিভাইস
  delete from public.todo_push_subs where id in (
    select p.id from public.todo_push_subs p join public.todo_sessions e on e.token_hash = p.token_hash
    where e.user_id = me.id order by p.created_at desc offset 10);
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_push_off(p_token text)
returns json language plpgsql security definer set search_path = '' as $$
begin
  delete from public.todo_push_subs where token_hash = public.todo_hash(p_token);
  return json_build_object('ok', true);
end $$;

create or replace function public.todo_push_test(p_token text)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  perform public.todo_push(array[me.id], '{"kind":"test"}'::jsonb, public.todo_hash(p_token));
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
  r := public.todo_login(me.name, p_old, false, (select slug from public.todo_spaces where id = me.space_id));
  if r->>'error' is not null then return r; end if;
  update public.todo_users set secret = extensions.crypt(p_new,
    extensions.gen_salt('bf', case when me.is_admin then 10 else 8 end)) where id = me.id;
  delete from public.todo_sessions where user_id = me.id and token_hash <> public.todo_hash(p_token);
  return json_build_object('ok', true);
end $$;

-- p_pin দিলে নতুন PIN সেট হয় ও লক খোলে; p_delete = true হলে ক্লায়েন্ট ও তার সব কাজ মুছে যায়
create or replace function public.todo_client(p_token text, p_id uuid, p_pin text default null, p_delete boolean default false)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  u public.todo_users;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  select * into u from public.todo_users where id = p_id and space_id = me.space_id and not is_admin;
  if not me.is_admin or u.id is null then return json_build_object('error','not_allowed'); end if;
  if p_delete then
    -- টিমের কেউ গেলে তার খোলা কাজ অ্যাডমিনের কাছে আসে, আর তার কমেন্ট নামসহ থাকে
    update public.todo_comments set author_name = u.name where author_id = u.id;
    if u.is_worker then
      update public.todo_tasks set owner_id = me.id, company_id = null where owner_id = u.id;
    end if;
    delete from public.todo_users where id = u.id;
  else
    if coalesce(p_pin,'') !~ '^[0-9]{3,4}$' then return json_build_object('error','bad_pin'); end if;
    update public.todo_users set secret = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
      fails = 0, locked_until = null where id = u.id;
    delete from public.todo_sessions where user_id = u.id;
  end if;
  return json_build_object('ok', true);
end $$;

-- p_id null হলে নতুন মানুষ (নাম আর PIN সহ), নইলে শুধু ভূমিকা বদলায়। p_worker: true = টিম, false = ক্লায়েন্ট
create or replace function public.todo_person(p_token text, p_id uuid, p_worker boolean, p_name text default null, p_pin text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  w public.todo_spaces;
  k text := public.todo_key(p_name);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not me.is_admin then return json_build_object('error','not_allowed'); end if;
  if p_id is not null then
    update public.todo_users set is_worker = coalesce(p_worker, false) where id = p_id and space_id = me.space_id and not is_admin;
    if not found then return json_build_object('error','not_allowed'); end if;
    if not coalesce(p_worker, false) then update public.todo_tasks set assignee_id = null where assignee_id = p_id; end if;
    return json_build_object('ok', true, 'id', p_id);
  end if;
  if length(k) not between 2 and 40 then return json_build_object('error','bad_name'); end if;
  if coalesce(p_pin,'') !~ '^[0-9]{3,4}$' then return json_build_object('error','bad_pin'); end if;
  select * into w from public.todo_spaces where id = me.space_id;
  if public.todo_full(w) then return json_build_object('error','full'); end if;
  insert into public.todo_users(space_id, name, name_key, secret, is_worker)
    values (w.id, regexp_replace(btrim(p_name), '\s+', ' ', 'g'), k,
            extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), coalesce(p_worker, false))
    on conflict (space_id, name_key) do nothing returning id into p_id;
  if p_id is null then return json_build_object('error','name_taken'); end if;
  return json_build_object('ok', true, 'id', p_id);
end $$;

-- ---------- workspace ----------
-- লগইন পেজে নাম আর লোগো দেখানোর জন্য, তাই লগইন ছাড়াই পাওয়া যায়
create or replace function public.todo_space(p_slug text default null)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  w public.todo_spaces;
  can boolean := (select signup from public.todo_spaces where home) and (select count(*) from public.todo_spaces) <= 100;
begin
  select * into w from public.todo_spaces where case when p_slug is null then home else slug = lower(p_slug) end;
  if w.id is null then return json_build_object('error','no_space', 'signup', can); end if;
  if w.paused then return json_build_object('error','paused', 'signup', can); end if;
  return json_build_object('name', w.name, 'home', w.home, 'join', w.open_join, 'signup', can,
    'logo', replace(encode(w.logo, 'base64'), chr(10), ''));
end $$;

-- নতুন কোম্পানি নিজেই নিজের workspace খোলে, আর সে-ই তার অ্যাডমিন
create or replace function public.todo_space_new(p_name text, p_slug text, p_admin text, p_password text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  n text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g');
  g text := lower(btrim(coalesce(p_slug,'')));
  k text := public.todo_key(p_admin);
  sid uuid;
  uid uuid;
begin
  if length(n) not between 2 and 60 then return json_build_object('error','bad_space'); end if;
  if g !~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$' then return json_build_object('error','bad_slug'); end if;
  if length(k) not between 2 and 40 then return json_build_object('error','bad_name'); end if;
  if length(coalesce(p_password,'')) < 10 or octet_length(p_password) > 72 then return json_build_object('error','bad_password'); end if;
  perform pg_advisory_xact_lock(748205);
  if not (select signup from public.todo_spaces where home) then return json_build_object('error','signup_closed'); end if;
  -- কেউ যেন একটানা খুলে জায়গা ভরে না ফেলে
  if (select count(*) from public.todo_spaces) > 100
     or (select count(*) from public.todo_spaces where created_at > now() - interval '1 hour') >= 10 then
    return json_build_object('error','too_many_spaces');
  end if;
  insert into public.todo_spaces(slug, name) values (g, n) on conflict (slug) do nothing returning id into sid;
  if sid is null then return json_build_object('error','slug_taken'); end if;
  insert into public.todo_users(space_id, name, name_key, secret, is_admin)
    values (sid, regexp_replace(btrim(p_admin), '\s+', ' ', 'g'), k,
            extensions.crypt(p_password, extensions.gen_salt('bf', 10)), true) returning id into uid;
  return json_build_object('token', public.todo_session(uid), 'slug', g);
end $$;

-- p_logo: null হলে আগেরটাই, খালি হলে বাদ। p_signup শুধু home এর অ্যাডমিন
create or replace function public.todo_space_save(p_token text, p_name text, p_join boolean, p_logo text default null, p_signup boolean default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  me public.todo_users := public.todo_me(p_token);
  n text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g');
  d bytea;
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not me.is_admin then return json_build_object('error','not_allowed'); end if;
  if length(n) not between 2 and 60 then return json_build_object('error','bad_space'); end if;
  if coalesce(p_logo,'') <> '' then
    d := public.todo_jpeg(p_logo);
    if d is null then return json_build_object('error','bad_image'); end if;
  end if;
  update public.todo_spaces set name = n, open_join = coalesce(p_join, open_join),
    signup = case when home then coalesce(p_signup, signup) else signup end,
    logo = case when p_logo is null then logo else d end,
    logo_id = case when p_logo is null then logo_id when d is not null then gen_random_uuid() end
    where id = me.space_id;
  return json_build_object('ok', true);
end $$;

-- home এর অ্যাডমিন অন্য workspace গুলোর নাম আর হিসাব দেখে, ভেতরের কাজ বা কমেন্ট না
create or replace function public.todo_spaces_list(p_token text)
returns json language plpgsql stable security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not public.todo_is_root(me) then return json_build_object('error','not_allowed'); end if;
  return json_build_object('signup', (select signup from public.todo_spaces where home), 'spaces', (
    select coalesce(json_agg(json_build_object('id', w.id, 'name', w.name, 'slug', w.slug, 'paused', w.paused, 'created_at', w.created_at,
        'people', (select count(*) from public.todo_users u where u.space_id = w.id),
        'tasks', (select count(*) from public.todo_tasks t where t.space_id = w.id),
        'bytes', public.todo_space_bytes(w.id)) order by w.created_at desc), '[]'::json)
    from public.todo_spaces w where not w.home));
end $$;

create or replace function public.todo_space_admin(p_token text, p_id uuid, p_paused boolean default null, p_delete boolean default false)
returns json language plpgsql security definer set search_path = '' as $$
declare me public.todo_users := public.todo_me(p_token);
begin
  if me.id is null then return json_build_object('error','auth'); end if;
  if not public.todo_is_root(me) then return json_build_object('error','not_allowed'); end if;
  if p_delete then delete from public.todo_spaces where id = p_id and not home;
  else update public.todo_spaces set paused = coalesce(p_paused, paused) where id = p_id and not home;
  end if;
  if not found then return json_build_object('error','not_allowed'); end if;
  return json_build_object('ok', true);
end $$;

revoke execute on function public.todo_key(text), public.todo_hash(text), public.todo_me(text),
  public.todo_push(uuid[],jsonb,text), public.todo_image_put(public.todo_users,uuid,text,text,uuid),
  public.todo_can(public.todo_users,public.todo_tasks), public.todo_can_edit(public.todo_users,public.todo_tasks),
  public.todo_can_run(public.todo_users,public.todo_tasks), public.todo_is_root(public.todo_users),
  public.todo_watch(public.todo_users,public.todo_tasks), public.todo_sees_company(public.todo_users,public.todo_companies),
  public.todo_session(uuid), public.todo_full(public.todo_spaces), public.todo_space_bytes(uuid), public.todo_jpeg(text), public.todo_room(uuid,bigint)
  from public, anon, authenticated;
grant usage on schema public to anon;
grant execute on function
  public.todo_login(text,text,boolean,text), public.todo_logout(text), public.todo_board(text),
  public.todo_save(text,uuid,text,text,date,boolean,uuid,uuid,uuid), public.todo_move(text,uuid,text,uuid),
  public.todo_deliver(text,uuid,text), public.todo_file_add(text,uuid,text,text,text), public.todo_file_delete(text,uuid), public.todo_file(text,uuid),
  public.todo_assign(text,uuid,uuid), public.todo_person(text,uuid,boolean,text,text),
  public.todo_space(text), public.todo_space_new(text,text,text,text), public.todo_space_save(text,text,boolean,text,boolean),
  public.todo_spaces_list(text), public.todo_space_admin(text,uuid,boolean,boolean),
  public.todo_image_add(text,uuid,text,text), public.todo_image_delete(text,uuid),
  public.todo_photo(text,text,uuid),
  public.todo_sub_add(text,uuid,text[]), public.todo_sub_done(text,uuid,boolean), public.todo_sub_delete(text,uuid),
  public.todo_company_save(text,uuid,text,text,text,uuid), public.todo_company_delete(text,uuid),
  public.todo_comment_list(text,uuid), public.todo_comment_add(text,uuid,text,text,text), public.todo_comment_edit(text,uuid,text),
  public.todo_comment_delete(text,uuid), public.todo_set_pin(text,text,text),
  public.todo_push_setup(text,text,text,text,text,text), public.todo_push_on(text,text,text,text,text),
  public.todo_push_off(text), public.todo_push_test(text),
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
  hub uuid := (select id from public.todo_spaces where home);   -- শুধু আপনার workspace; অন্যদের অ্যাডমিন ছোঁয় না
begin
  if admin_password = 'CHANGE-ME' and exists (select 1 from public.todo_users where is_admin and space_id = hub) then
    return;   -- আগের অ্যাডমিন যেমন আছে থাক
  end if;
  if admin_password = 'CHANGE-ME' or length(admin_password) not between 10 and 72 then
    raise exception 'admin_password বদলান: ১০ অক্ষর বা তার বেশি দিন, তারপর আবার Run দিন';
  end if;
  if exists (select 1 from public.todo_users where space_id = hub and name_key = public.todo_key(admin_name) and not is_admin) then
    raise exception 'এই নামে একজন আগেই আছে, অন্য অ্যাডমিন নাম দিন';
  end if;
  if exists (select 1 from public.todo_users where is_admin and space_id = hub) then
    update public.todo_users set name = admin_name, name_key = public.todo_key(admin_name),
      secret = extensions.crypt(admin_password, extensions.gen_salt('bf', 10)) where is_admin and space_id = hub;
    delete from public.todo_sessions s using public.todo_users u where u.id = s.user_id and u.is_admin and u.space_id = hub;
  else
    insert into public.todo_users(space_id, name, name_key, secret, is_admin) values
      (hub, admin_name, public.todo_key(admin_name),
       extensions.crypt(admin_password, extensions.gen_salt('bf', 10)), true);
  end if;
end $$;

notify pgrst, 'reload schema';
select 'সব ঠিক আছে ✅' as result;
