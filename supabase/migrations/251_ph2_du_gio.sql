-- 251 (22/12/2026): Phân hệ 2 · Dự giờ (chốt 22/12): tab Dự giờ ở Đánh giá năng lực nhà giáo (trường, KDI).
-- • Mỗi buổi dự giờ một dòng: giáo viên, ngày dự, lớp, chủ đề / bài dạy, gói đào tạo đã học (tuỳ chọn), người dự, kết quả Đạt / Chưa đạt
--   (trống = đã lên lịch / chưa ghi), mức theo tiêu chí năng lực (tuỳ chọn), nhận xét, phiếu dự giờ (tệp trong kho "cert-files", 250).
-- • Trường (người làm đào tạo) và KDI ghi được; ai xem được hồ sơ giáo viên thì xem được. Kết quả chỉ để tham khảo, chưa tính vào Đạt chuẩn.
-- Chạy lại nhiều lần được, không chèn dữ liệu mẫu.

create table if not exists public.teacher_observations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  teacher_id uuid not null references teachers(id) on delete cascade,
  observed_on date not null,
  class_id uuid references classes(id) on delete set null,
  topic text check (topic is null or length(topic) <= 300),
  program_family uuid,                                   -- gói đào tạo đã học (training_programs.family_id), không đặt khoá ngoại
  observers text check (observers is null or length(observers) <= 300),
  result text check (result is null or result in ('pass', 'fail')),
  criteria jsonb not null default '{}' check (jsonb_typeof(criteria) = 'object'),   -- {mã tiêu chí: mức 1–4}
  note text check (note is null or length(note) <= 2000),
  files jsonb not null default '[]' check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 5),
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists teacher_observations_teacher on public.teacher_observations (teacher_id, observed_on desc);
create index if not exists teacher_observations_org on public.teacher_observations (org_id, observed_on desc);
alter table public.teacher_observations enable row level security;

drop policy if exists teacher_observations_read on public.teacher_observations;
create policy teacher_observations_read on public.teacher_observations for select to authenticated
  using ((select public.can_view_teacher(teacher_id)) or public.training_can_write(org_id));
drop policy if exists teacher_observations_write on public.teacher_observations;
create policy teacher_observations_write on public.teacher_observations for all to authenticated
  using (public.training_can_write(org_id))
  with check (public.training_can_write(org_id) and exists (select 1 from teachers t where t.id = teacher_id and t.org_id = teacher_observations.org_id));
grant select, insert, update, delete on public.teacher_observations to authenticated;

create or replace function public.teacher_observations_touch() returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now(); end if;
  return new;
end $$;
drop trigger if exists teacher_observations_touch on public.teacher_observations;
create trigger teacher_observations_touch before insert or update on public.teacher_observations for each row execute function public.teacher_observations_touch();

-- Phiếu dự giờ dùng chung kho "cert-files" (đường dẫn <teacher_id>/…): mở được khi đọc được buổi dự giờ có tệp đó
create or replace function public.cert_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.cert_file_writable(p_name)
      or exists (select 1 from external_certificates c
                  where c.teacher_id = public.cert_file_teacher(p_name)
                    and c.files @> jsonb_build_array(jsonb_build_object('path', p_name))
                    and (public.can_view_teacher(c.teacher_id) or public.ext_cert_kdi_can()))
      or exists (select 1 from teacher_observations o
                  where o.teacher_id = public.cert_file_teacher(p_name)
                    and o.files @> jsonb_build_array(jsonb_build_object('path', p_name))
                    and public.can_view_teacher(o.teacher_id))
$$;
