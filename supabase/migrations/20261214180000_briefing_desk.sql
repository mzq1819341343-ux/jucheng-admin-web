-- 草案，不要在正式库执行。
-- 应用前要另备只允许老板读写的策略。下面没有对登录用户开放策略，
-- 未执行时后台不会假装已经存住，页面会写明换电脑看不到。
-- 只有环境变量 BRIEFING_DB_WRITE=1 且这两张表已经存在时，服务端才会写入。

create table if not exists public.briefing_settings (
  id text primary key,
  slots jsonb not null,
  alerts jsonb not null,
  group_name text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.briefing_runs (
  id text primary key,
  item_id text not null,
  item text not null,
  run_date date not null,
  planned text not null,
  actual text not null,
  ok boolean not null,
  delivered boolean not null default false,
  looked boolean not null,
  reason text not null default '',
  note text not null default '',
  body text not null default '',
  next_at text not null,
  mode text not null,
  duration_ms integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.briefing_settings enable row level security;
alter table public.briefing_runs enable row level security;
