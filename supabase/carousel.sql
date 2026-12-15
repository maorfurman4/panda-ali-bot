-- Daily Instagram carousel: drafts table + public image bucket. Idempotent.
create table if not exists public.carousel_drafts (
  id bigserial primary key,
  product_id text,
  status text not null default 'waiting' check (status in ('waiting', 'published', 'skipped')),
  texts jsonb,
  caption text,
  alts jsonb,
  image_urls jsonb,
  preview_message_id bigint,
  created_at timestamptz not null default now()
);

-- RLS on with no policies: only the service key (which bypasses RLS) can touch it.
alter table public.carousel_drafts enable row level security;

insert into storage.buckets (id, name, public) values ('carousels', 'carousels', true) on conflict (id) do nothing;
