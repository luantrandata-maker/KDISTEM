-- 242 (21/12/2026): Phân hệ 2 · Chỉ KDI mở đợt đào tạo, trường chọn giáo viên là ghi danh (chốt 21/12).
--  • Xoá hết đợt đào tạo cũ (dữ liệu thử): ghi danh, lịch, kết quả, chứng nhận của các đợt đó đi theo (on delete cascade).
--  • Chỉ đơn vị KDI (is_platform) tạo / sửa / xoá đợt: training_plans_manage chỉ áp cho đợt của KDI.
--    Không sửa training_can_write vì Đợt đánh giá năng lực (assessment_rounds) còn dùng chung.
--    training_can_open(p_org): giao diện dùng để hiện nút Tạo đợt / Lập kế hoạch đào tạo.
--  • Trường "Chốt danh sách" là ghi danh luôn, không chờ KDI duyệt: mọi chỗ đặt trạng thái 'submitted'
--    (trường chốt, KDI thêm giáo viên, KDI nhập số lượng) đều thành 'approved' (trigger training_plan_orgs_final).
--    KDI vẫn Trả lại được (training_plan_review với p_approve = false).
--  • Thông báo: trường chốt → báo KDI; danh sách được chốt → báo từng giáo viên có tên; trả lại → báo trường.

-- 1. Xoá đợt cũ. Tắt trigger chặn xoá trên các bảng nối với đợt (cả bảng nối gián tiếp) trong lúc xoá.
do $$
declare t regclass; ts regclass[];
begin
  with recursive dep(tbl) as (
    select 'public.training_plans'::regclass
    union
    select c.conrelid::regclass from pg_constraint c join dep on c.confrelid = dep.tbl where c.contype = 'f'
  ) select array_agg(tbl) into ts from dep;
  foreach t in array ts loop execute format('alter table %s disable trigger user', t); end loop;
  delete from public.training_plans;
  foreach t in array ts loop execute format('alter table %s enable trigger user', t); end loop;
end $$;

-- 2. Chỉ KDI tạo / sửa đợt
create or replace function public.training_can_open(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.training_can_write(p_org) and exists (select 1 from organizations o where o.id = p_org and o.is_platform), false)
$$;
revoke all on function public.training_can_open(uuid) from public, anon;
grant execute on function public.training_can_open(uuid) to authenticated;

drop policy if exists training_plans_manage on training_plans;
create policy training_plans_manage on training_plans for all to authenticated
  using (public.training_can_open(org_id)) with check (public.training_can_open(org_id));

-- 3. Chốt danh sách = ghi danh, không còn bước chờ duyệt
create or replace function public.training_plan_orgs_final() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'submitted' then
    new.status := 'approved';
    new.submitted_at := coalesce(new.submitted_at, now());
    new.decided_at := now();
    new.decided_by := auth.uid();
    new.note := null;
  end if;
  return new;
end $$;
drop trigger if exists training_plan_orgs_final on training_plan_orgs;
create trigger training_plan_orgs_final before insert or update of status on training_plan_orgs
  for each row execute function public.training_plan_orgs_final();

create or replace function public.notify_training_list() returns trigger
language plpgsql security definer set search_path = public as $$
declare p training_plans; v_school text; v_n int; u uuid;
begin
  select * into p from training_plans where id = new.plan_id;
  if p.id is null then return null; end if;
  if new.status = 'approved' then
    -- Trường tự chốt thì báo KDI (KDI tự thêm giáo viên thì không báo chính KDI)
    if not exists (select 1 from organizations o where o.id = public.my_org_id() and o.is_platform) and not public.is_platform_admin() then
      select name into v_school from organizations where id = new.org_id;
      if public.training_org_mode(new.plan_id, new.org_id) = 'count' then v_n := new.headcount;
      else select count(*) into v_n from training_enrollments e join teachers t on t.id = e.teacher_id where e.plan_id = new.plan_id and t.org_id = new.org_id; end if;
      for u in select k.id from public.topic_kdi_staff() k loop
        perform public.notify_user(u, p.org_id, 'training_submitted', left('Trường đã chốt danh sách: ' || p.name, 200),
          left(coalesce(v_school, 'Trường') || ' đã chốt ' || coalesce(v_n, 0) || ' giáo viên tham gia đợt.', 1000), 'Kế hoạch & lịch đào tạo', 'platform', p.id, true);
      end loop;
    end if;
    perform public.notify_user(t.profile_id, t.org_id, 'training_approved', left('Được ghi danh đợt đào tạo: ' || p.name, 200),
      left('Trường đã chốt danh sách' || coalesce(', bắt đầu ' || to_char(p.starts_on, 'DD/MM/YYYY'), '') || '. Xem lịch ở mục Lịch tập huấn.', 1000),
      'Lịch tập huấn', 'teacher', p.id)
      from training_enrollments e join teachers t on t.id = e.teacher_id
     where e.plan_id = new.plan_id and t.org_id = new.org_id and t.profile_id is not null;
  else
    perform public.notify_staff(new.org_id, 'training', 'training_returned', left('Danh sách đào tạo bị trả lại: ' || p.name, 200),
      left(coalesce('Lý do: ' || nullif(btrim(new.note), '') || '. ', '') || 'Sửa danh sách rồi chốt lại.', 1000), 'Kế hoạch đào tạo', p.id);
  end if;
  return null;
end $$;
revoke all on function public.notify_training_list() from public, anon, authenticated;
drop trigger if exists notify_training_list on training_plan_orgs;
create trigger notify_training_list after update of status on training_plan_orgs
  for each row when (new.status is distinct from old.status and new.status in ('approved', 'returned')) execute function public.notify_training_list();
