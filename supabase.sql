-- 在 Supabase SQL Editor 中完整执行本文件。

create extension if not exists pgcrypto;

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 255),
  file_path text not null unique,
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  mime_type text,
  note text check (note is null or char_length(note) <= 200),
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

alter table public.documents enable row level security;

create or replace function public.is_document_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

revoke all on function public.is_document_admin() from public;
grant execute on function public.is_document_admin() to authenticated;

drop policy if exists "admins can read document metadata" on public.documents;
create policy "admins can read document metadata"
on public.documents for select to authenticated
using (public.is_document_admin());

drop policy if exists "admins can insert document metadata" on public.documents;
create policy "admins can insert document metadata"
on public.documents for insert to authenticated
with check (public.is_document_admin() and uploaded_by = auth.uid());

drop policy if exists "admins can delete document metadata" on public.documents;
create policy "admins can delete document metadata"
on public.documents for delete to authenticated
using (public.is_document_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  20971520, jarray[
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/octet-stream'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "admins can read document files" on storage.objects;
create policy "admins can read document files"
on storage.objects for select to authenticated
using (bucket_id = 'documents' and public.is_document_admin());

drop policy if exists "admins can upload document files" on storage.objects;
create policy "admins can upload document files"
on storage.objects for insert to authenticated
with check (bucket_id = 'documents' and public.is_document_admin());

drop policy if exists "admins can delete document files" on storage.objects;
create policy "admins can delete document files"
on storage.objects for delete to authenticated
using (bucket_id = 'documents' and public.is_document_admin());
