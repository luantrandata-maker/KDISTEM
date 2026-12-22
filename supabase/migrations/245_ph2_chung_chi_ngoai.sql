-- 245 (21/12/2026): Phân hệ 2 · Chứng chỉ ngoài (chốt 21/12). Giáo viên đã học STEM ở đơn vị khác:
--  • Giáo viên hoặc trường thêm chứng chỉ (tên, nơi cấp, số, ngày cấp, hạn, link minh chứng).
--  • Trường xác nhận và chọn loại chương trình + cấp học giáo viên được dạy; hạn để trống = không thời hạn.
--  • KDI xác nhận thêm nếu bật ở Quy trình phê duyệt (mặc định tắt).
--  • Chứng chỉ đã chấp nhận, còn hạn tính là Đạt chuẩn ở teacher_training_state_do (như chứng nhận của KDI).
create table if not exists external_cert_settings (
  id int primary key default 1 check (id = 1),
  kdi_confirm boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
insert into external_cert_settings (id) values (1) on conflict (id) do nothing;
alter table external_cert_settings enable row level security;
drop policy if exists external_cert_settings_read on external_cert_settings;
create policy external_cert_settings_read on external_cert_settings for select to authenticated using (true);
grant select on external_cert_settings to authenticated;

-- KDI xác nhận chứng chỉ ngoài: người làm đào tạo của KDI
create or replace function public.ext_cert_kdi_can() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_platform_admin() or public.training_can_write(public.platform_org_id()), false)
$$;
revoke all on function public.ext_cert_kdi_can() from public, anon;
grant execute on function public.ext_cert_kdi_can() to authenticated;

create or replace function public.ext_cert_setting_save(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.ext_cert_kdi_can() then raise exception 'Chỉ KDI đổi được thiết lập này' using errcode = '42501'; end if;
  if not p_on and exists (select 1 from external_certificates where status = 'await_kdi') then
    update external_certificates set status = 'approved', kdi_at = now(), kdi_by = auth.uid(), note = coalesce(note, 'KDI tắt bước xác nhận') where status = 'await_kdi';
  end if;
  update external_cert_settings set kdi_confirm = p_on, updated_at = now(), updated_by = auth.uid() where id = 1;
end $$;

create table if not exists external_certificates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  teacher_id uuid not null references teachers(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 300),
  issuer text not null check (length(btrim(issuer)) between 1 and 300),
  cert_no text check (cert_no is null or length(cert_no) <= 100),
  issued_on date,
  expires_on date,
  file_url text check (file_url is null or length(file_url) <= 1000),
  ct_codes text[] not null default '{}',
  levels text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'await_kdi', 'approved', 'rejected')),
  note text check (note is null or length(note) <= 1000),
  school_by uuid references profiles(id) on delete set null, school_at timestamptz,
  kdi_by uuid references profiles(id) on delete set null, kdi_at timestamptz,
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (expires_on is null or issued_on is null or expires_on >= issued_on)
);
create index if not exists external_certificates_teacher on external_certificates (teacher_id);
create index if not exists external_certificates_org on external_certificates (org_id, status);
alter table external_certificates enable row level security;

drop policy if exists external_certificates_read on external_certificates;
create policy external_certificates_read on external_certificates for select to authenticated
  using ((select public.can_view_teacher(teacher_id)) or (select public.ext_cert_kdi_can())
         or (public.is_staff() and org_id = public.my_org_id() and public.training_can_write(org_id)));
-- Thêm / sửa / xoá khi còn chờ trường xác nhận: chính giáo viên, hoặc người làm đào tạo của trường
drop policy if exists external_certificates_write on external_certificates;
create policy external_certificates_write on external_certificates for all to authenticated
  using (status = 'pending' and (teacher_id = public.my_teacher_id() or public.training_can_write(org_id)))
  with check (status = 'pending' and exists (select 1 from teachers t where t.id = teacher_id and t.org_id = external_certificates.org_id)
              and (teacher_id = public.my_teacher_id() or public.training_can_write(org_id)));
grant select, insert, update, delete on external_certificates to authenticated;

create or replace function public.ext_cert_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('app.ext_cert', true), '') = 'on' then return new; end if;   -- đổi qua hàm xác nhận
  new.status := 'pending'; new.school_by := null; new.school_at := null; new.kdi_by := null; new.kdi_at := null;
  new.ct_codes := '{}'; new.levels := '{}';
  if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now(); end if;
  return new;
end $$;
drop trigger if exists ext_cert_guard on external_certificates;
create trigger ext_cert_guard before insert or update on external_certificates for each row execute function public.ext_cert_guard();

-- Trường xác nhận: chọn loại chương trình, cấp học, hạn; hoặc không chấp nhận (lý do)
create or replace function public.ext_cert_school_decide(p_id uuid, p_ok boolean, p_ct_codes text[] default '{}', p_levels text[] default '{}',
                                                        p_expires date default null, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare x external_certificates; v_kdi boolean; v_st text;
begin
  select * into x from external_certificates where id = p_id for update;
  if x.id is null then raise exception 'Không tìm thấy chứng chỉ' using errcode = '22023'; end if;
  if not (public.is_platform_admin() or (public.training_can_write(x.org_id) and x.org_id = public.my_org_id())) then
    raise exception 'Chỉ trường của giáo viên xác nhận được' using errcode = '42501';
  end if;
  if p_ok and cardinality(coalesce(p_ct_codes, '{}')) = 0 then raise exception 'Chọn ít nhất một loại chương trình giáo viên được dạy' using errcode = '22023'; end if;
  if not p_ok and nullif(btrim(p_note), '') is null then raise exception 'Nhập lý do không chấp nhận' using errcode = '22023'; end if;
  if p_ok and p_expires is not null and x.issued_on is not null and p_expires < x.issued_on then raise exception 'Hạn phải sau ngày cấp' using errcode = '22023'; end if;
  select kdi_confirm into v_kdi from external_cert_settings where id = 1;
  v_st := case when not p_ok then 'rejected' when coalesce(v_kdi, false) then 'await_kdi' else 'approved' end;
  perform set_config('app.ext_cert', 'on', true);
  update external_certificates set status = v_st, ct_codes = case when p_ok then p_ct_codes else '{}' end, levels = case when p_ok then coalesce(p_levels, '{}') else '{}' end,
         expires_on = case when p_ok then p_expires else expires_on end, note = left(nullif(btrim(p_note), ''), 1000),
         school_by = auth.uid(), school_at = now(), kdi_by = null, kdi_at = null where id = p_id;
  perform set_config('app.ext_cert', 'off', true);
  return v_st;
end $$;

-- KDI xác nhận (khi bật)
create or replace function public.ext_cert_kdi_decide(p_id uuid, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare x external_certificates;
begin
  if not public.ext_cert_kdi_can() then raise exception 'Chỉ KDI xác nhận được' using errcode = '42501'; end if;
  select * into x from external_certificates where id = p_id for update;
  if x.id is null or x.status <> 'await_kdi' then raise exception 'Chứng chỉ không chờ KDI xác nhận' using errcode = '22023'; end if;
  if not p_ok and nullif(btrim(p_note), '') is null then raise exception 'Nhập lý do không chấp nhận' using errcode = '22023'; end if;
  perform set_config('app.ext_cert', 'on', true);
  update external_certificates set status = case when p_ok then 'approved' else 'rejected' end, note = coalesce(left(nullif(btrim(p_note), ''), 1000), note),
         kdi_by = auth.uid(), kdi_at = now() where id = p_id;
  perform set_config('app.ext_cert', 'off', true);
end $$;

-- Trường mở lại để sửa (về chờ xác nhận)
create or replace function public.ext_cert_reopen(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x external_certificates;
begin
  select * into x from external_certificates where id = p_id for update;
  if x.id is null then raise exception 'Không tìm thấy chứng chỉ' using errcode = '22023'; end if;
  if not (public.is_platform_admin() or (public.training_can_write(x.org_id) and x.org_id = public.my_org_id())) then
    raise exception 'Chỉ trường của giáo viên mở lại được' using errcode = '42501';
  end if;
  perform set_config('app.ext_cert', 'on', true);
  update external_certificates set status = 'pending', school_by = null, school_at = null, kdi_by = null, kdi_at = null where id = p_id;
  perform set_config('app.ext_cert', 'off', true);
end $$;
revoke all on function public.ext_cert_setting_save(boolean), public.ext_cert_school_decide(uuid, boolean, text[], text[], date, text),
  public.ext_cert_kdi_decide(uuid, boolean, text), public.ext_cert_reopen(uuid) from public, anon;
grant execute on function public.ext_cert_setting_save(boolean), public.ext_cert_school_decide(uuid, boolean, text[], text[], date, text),
  public.ext_cert_kdi_decide(uuid, boolean, text), public.ext_cert_reopen(uuid) to authenticated;

-- Đạt chuẩn tính cả chứng chỉ ngoài đã chấp nhận (thêm một nhánh vào ev, còn lại như 227)
create or replace function public.teacher_training_state_do(p_year text, p_org uuid default null)
returns table (org_id uuid, class_id uuid, class_name text, grade int, track_code text, teacher_id uuid, teacher_name text,
               state text, program_title text, plan_id uuid, plan_name text, cert_code text, expires_on date)
language sql stable security definer set search_path = public as $$
  with cls as materialized (   -- lớp của năm học
    select c.id, c.org_id, c.name, c.grade from classes c join organizations o on o.id = c.org_id and o.type = 'school'
      left join academic_years y on y.id = c.year_id
     where (p_org is null or c.org_id = p_org) and (c.year_id is null or y.name = p_year)),
  trk as materialized (        -- loại chương trình trường đang dạy theo khối (gói STEM đang dùng)
    select distinct sp.org_id, x.grade, x.track_code from school_packages sp join package_contents pc on pc.id = sp.content_id
      cross join lateral jsonb_to_recordset(pc.items) as x(track_code text, grade int, topics uuid[])
     where (p_org is null or sp.org_id = p_org) and p_year between sp.school_year and coalesce(sp.to_year, sp.school_year)
       and sp.stop_reason is null and (sp.ends_on is null or sp.ends_on > current_date) and x.grade = any(sp.grades) and cardinality(x.topics) > 0),
  tas as materialized (        -- phân công ghi rõ loại chương trình
    select distinct a.class_id, a.teacher_id, trk.track_code as track from teaching_assignments a join cls on cls.id = a.class_id
      join trk on trk.org_id = cls.org_id and trk.grade = cls.grade and trk.track_code = a.subject),
  asg as materialized (        -- lịch STEM ở Thời khoá biểu: chỉ bù cho loại chưa có ai được phân công rõ, giáo viên chưa được phân công rõ ở lớp đó
    select * from tas
    union
    select e.class_id, e.teacher_id, trk.track_code from timetable_entries e join cls on cls.id = e.class_id
      join trk on trk.org_id = cls.org_id and trk.grade = cls.grade
     where e.kind = 'stem' and e.teacher_id is not null
       and not exists (select 1 from tas where tas.class_id = e.class_id and (tas.teacher_id = e.teacher_id or tas.track = trk.track_code))),
  ev as materialized (         -- bằng chứng đào tạo của giáo viên theo từng chương trình của đợt
    select c.teacher_id, g.ct_codes, g.levels, g.title, p.id as plan_id, p.name as plan_name, c.code, c.expires_on,
           case when c.expires_on is null or c.expires_on >= current_date then 'ok' else 'expired' end as st
      from certificates c join training_plans p on p.id = c.plan_id join training_plan_items i on i.plan_id = p.id join training_programs g on g.id = i.program_id
     where c.status = 'issued' and c.teacher_id in (select asg.teacher_id from asg)
    union all
    select r.teacher_id, g.ct_codes, g.levels, g.title, p.id, p.name, null, null, case r.result when 'pass' then 'await' else 'failed' end
      from training_results r join training_plans p on p.id = r.plan_id join training_plan_items i on i.plan_id = p.id join training_programs g on g.id = i.program_id
     where r.result in ('pass', 'fail') and r.teacher_id in (select asg.teacher_id from asg)
       and not exists (select 1 from certificates c where c.plan_id = r.plan_id and c.teacher_id = r.teacher_id and c.status in ('issued', 'revoked'))
    union all
    select e.teacher_id, g.ct_codes, g.levels, g.title, p.id, p.name, null, null, 'learning'
      from training_enrollments e join training_plans p on p.id = e.plan_id join training_plan_items i on i.plan_id = p.id join training_programs g on g.id = i.program_id
     where p.pub_status = 'published' and p.closed_at is null and p.status <> 'done' and (p.ends_on is null or p.ends_on >= current_date - 90)   -- học xong chờ kết quả vẫn tính
       and e.teacher_id in (select asg.teacher_id from asg)
       and not exists (select 1 from training_results r where r.plan_id = e.plan_id and r.teacher_id = e.teacher_id and r.result in ('pass', 'fail'))
    union all   -- 245: chứng chỉ ngoài đã được chấp nhận (trường xác nhận, KDI xác nhận nếu bật) tính như chứng nhận của KDI
    select x.teacher_id, x.ct_codes, x.levels, x.title, null::uuid, 'Chứng chỉ ngoài · ' || x.issuer, x.cert_no, x.expires_on,
           case when x.expires_on is null or x.expires_on >= current_date then 'ok' else 'expired' end
      from external_certificates x where x.status = 'approved' and x.teacher_id in (select asg.teacher_id from asg)),
  lv as (select code, grade_from, grade_to from edu_levels)
  select cls.org_id, cls.id, cls.name, cls.grade, asg.track, t.id, t.full_name,
         coalesce(b.st, case when exists (select 1 from training_programs g where g.status = 'published' and asg.track = any(g.ct_codes)
                                and (cardinality(g.levels) = 0 or exists (select 1 from lv where cls.grade between lv.grade_from and lv.grade_to and lv.code = any(g.levels))))
                             then 'none' else 'noprog' end),
         b.title, b.plan_id, b.plan_name, b.code, b.expires_on
    from asg join cls on cls.id = asg.class_id join teachers t on t.id = asg.teacher_id and coalesce(t.status, 'active') = 'active'
    left join lateral (
      select ev.* from ev where ev.teacher_id = t.id and asg.track = any(ev.ct_codes)
         and (cardinality(ev.levels) = 0 or exists (select 1 from lv where cls.grade between lv.grade_from and lv.grade_to and lv.code = any(ev.levels)))
       order by array_position(array['ok', 'await', 'learning', 'expired', 'failed'], ev.st), ev.expires_on desc nulls first, ev.plan_name limit 1) b on true
$$;
revoke all on function public.teacher_training_state_do(text, uuid) from public, anon, authenticated;
notify pgrst, 'reload schema';
