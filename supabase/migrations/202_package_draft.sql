-- 202: Gói STEM có trạng thái "Đang tạo" (chốt 10/12/2026).
-- • Ba trạng thái: Đang tạo (draft) → Đang dùng (active) → Ngừng dùng (không active, không draft).
-- • Gói mới (kể cả sao chép) mặc định Đang tạo. Gói Đang tạo: chỉ KDI thấy, không gán cho trường, không nâng cấp / gia hạn đổi sang.
-- • KDI bấm "Đưa vào dùng" khi soạn xong: draft = false, active = true. Đã ra khỏi Đang tạo thì không quay lại được.
-- • Gói hiện có giữ nguyên (draft = false). Cần chạy sau 201.

alter table program_packages add column if not exists draft boolean not null default false;
comment on column program_packages.draft is '202: Đang tạo (chỉ KDI thấy, chưa gán cho trường được); Đưa vào dùng thì thành false';
alter table program_packages drop constraint if exists program_packages_draft;
alter table program_packages add constraint program_packages_draft check (not (draft and active));

-- Luật chuyển trạng thái: bật active thì hết Đang tạo; không đưa gói đã dùng / ngừng về Đang tạo
create or replace function public.program_package_draft_rule() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.active then new.draft := false; end if;
  if new.draft then new.active := false; end if;
  if tg_op = 'UPDATE' and new.draft and not old.draft then
    raise exception 'Gói đã đưa vào dùng, không chuyển về Đang tạo được' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists program_packages_draft_rule on program_packages;
create trigger program_packages_draft_rule before insert or update on program_packages
  for each row execute function public.program_package_draft_rule();

-- Gói Đang tạo chỉ KDI đọc được
drop policy if exists program_packages_read on public.program_packages;
create policy program_packages_read on public.program_packages for select to authenticated
  using (not draft or public.is_platform_admin());

-- Không gán gói Đang tạo cho trường (gán mới, nâng cấp, gia hạn đổi gói đều đi qua school_packages)
create or replace function public.school_package_not_draft() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from program_packages p where p.id = new.package_id and p.draft) then
    raise exception 'Gói đang tạo, chưa gán cho trường được. KDI cần bấm "Đưa vào dùng" trước.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists school_packages_not_draft on school_packages;
create trigger school_packages_not_draft before insert or update of package_id on school_packages
  for each row execute function public.school_package_not_draft();

notify pgrst, 'reload schema';
