-- 250 (22/12/2026): Phân hệ 2 · Chứng chỉ ngoài tải tệp minh chứng (chốt 22/12).
-- • Mỗi chứng chỉ ngoài giữ tối đa 5 tệp (ảnh, PDF, ≤ 10 MB) trong kho riêng "cert-files"; vẫn giữ ô link (file_url) cho ai đã có link.
-- • Đường dẫn tệp: <teacher_id>/<ngẫu nhiên>-<tên tệp>. Tải lên / xoá: chính giáo viên hoặc người làm đào tạo của trường (như quyền sửa chứng chỉ).
--   Mở tệp: ai đọc được chứng chỉ có tệp đó (giáo viên, trường, Sở theo cây, KDI xác nhận).
-- Chạy lại nhiều lần được, không chèn dữ liệu mẫu.

alter table public.external_certificates
  add column if not exists files jsonb not null default '[]';   -- [{path, name, size, mime}]
do $$ begin
  alter table public.external_certificates add constraint external_certificates_files_max check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 5);
exception when duplicate_object then null; end $$;

-- Giáo viên của đường dẫn tệp (null nếu sai dạng)
create or replace function public.cert_file_teacher(p_name text) returns uuid
language sql immutable set search_path = public as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;

create or replace function public.cert_file_writable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from teachers t where t.id = public.cert_file_teacher(p_name)
                   and (t.id = public.my_teacher_id() or public.training_can_write(t.org_id)))
$$;

create or replace function public.cert_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.cert_file_writable(p_name)
      or exists (select 1 from external_certificates c
                  where c.teacher_id = public.cert_file_teacher(p_name)
                    and c.files @> jsonb_build_array(jsonb_build_object('path', p_name))
                    and (public.can_view_teacher(c.teacher_id) or public.ext_cert_kdi_can()))
$$;
revoke all on function public.cert_file_writable(text), public.cert_file_readable(text) from public, anon;
grant execute on function public.cert_file_writable(text), public.cert_file_readable(text) to authenticated;

do $st$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('cert-files', 'cert-files', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  begin
    execute $p$drop policy if exists cert_files_read on storage.objects$p$;
    execute $p$create policy cert_files_read on storage.objects for select to authenticated
      using (bucket_id = 'cert-files' and public.cert_file_readable(name))$p$;
    execute $p$drop policy if exists cert_files_insert on storage.objects$p$;
    execute $p$create policy cert_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'cert-files' and public.cert_file_writable(name))$p$;
    execute $p$drop policy if exists cert_files_delete on storage.objects$p$;
    execute $p$create policy cert_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'cert-files' and public.cert_file_writable(name))$p$;
  exception when insufficient_privilege then
    raise warning 'Không tạo được chính sách cho storage.objects — tạo lại bằng SQL Editor với quyền chủ bảng';
  end;
end $st$;
