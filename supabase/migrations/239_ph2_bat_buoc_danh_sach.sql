-- 239 (19/12/2026): Đợt đào tạo bắt buộc ghi nhận theo danh sách giáo viên (chốt 19/12).
--  Ghi theo số lượng thì không biết giáo viên nào đạt chuẩn (227), nên:
--  • training_plans: đợt mới / đợt sửa không chọn được record_mode = 'count' (trigger); đợt cũ đang 'count' giữ nguyên, đổi về 'list' được.
--  • training_plan_org_update: không đổi một trường sang 'count'; trường đang 'count' vẫn nhập số / đổi về danh sách được.
create or replace function public.training_plan_no_count() returns trigger language plpgsql as $$
begin
  if new.record_mode = 'count' and (tg_op = 'INSERT' or old.record_mode is distinct from 'count') then
    raise exception 'Đợt đào tạo ghi nhận theo danh sách giáo viên; không còn ghi theo số lượng' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists training_plan_no_count on public.training_plans;
create trigger training_plan_no_count before insert or update of record_mode on public.training_plans
  for each row execute function public.training_plan_no_count();

create or replace function public.training_plan_org_update(p_plan uuid, p_org uuid, p_mode text default null,
                                                           p_headcount int default null, p_cert_count int default null) returns void
language plpgsql security definer set search_path = public as $$
declare o training_plan_orgs; v_mgr boolean := public.training_plan_can_manage(p_plan); v_new text; v_cur text; v_to text;
begin
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = p_org;
  if o.plan_id is null then raise exception 'Trường không thuộc đợt đào tạo này' using errcode = '22023'; end if;
  if not v_mgr and not (p_org = public.my_org_id() and public.is_staff() and (public.has_perm('training', 'edit') or public.is_authority())) then
    raise exception 'Bạn không sửa được đợt đào tạo này' using errcode = '42501';
  end if;
  if p_cert_count is not null and not v_mgr then
    raise exception 'Chỉ đơn vị tổ chức đào tạo ghi số chứng nhận' using errcode = '42501';
  end if;
  if not v_mgr and (p_mode is not null or p_headcount is not null) and o.status not in ('assigned', 'returned') then
    raise exception 'Danh sách đã gửi: nhờ đơn vị tổ chức trả lại để sửa' using errcode = '22023';
  end if;
  v_cur := public.training_org_mode(p_plan, p_org);
  v_to := v_cur;
  if p_mode is not null then
    if p_mode not in ('', 'list', 'count') then raise exception 'Cách ghi nhận không hợp lệ' using errcode = '22023'; end if;
    -- 239 (19/12): không chuyển sang ghi theo số lượng nữa (không biết giáo viên nào đạt chuẩn); bản đang ghi số lượng vẫn giữ, đổi về danh sách được
    if p_mode = 'count' and v_cur <> 'count' then
      raise exception 'Đợt đào tạo ghi nhận theo danh sách giáo viên; không còn ghi theo số lượng' using errcode = '22023'; end if;
    v_new := nullif(p_mode, '');
    v_to := coalesce(v_new, (select record_mode from training_plans where id = p_plan));
    if v_to is distinct from v_cur and public.training_org_has_results(p_plan, p_org) then
      raise exception 'Trường đã có kết quả: xoá kết quả trước khi đổi cách ghi nhận' using errcode = '22023';
    end if;
  end if;
  if p_headcount is not null and v_to <> 'count' then
    raise exception 'Trường ghi nhận theo danh sách: chọn giáo viên thay vì nhập số' using errcode = '22023';
  end if;
  update training_plan_orgs set
    record_mode = case when p_mode is null then record_mode else v_new end,
    headcount = coalesce(p_headcount, headcount),
    cert_count = coalesce(p_cert_count, cert_count),
    status = case
      when v_to is distinct from v_cur and status in ('submitted', 'approved') then 'assigned'
      when v_mgr and p_headcount is not null and status in ('assigned', 'returned') then 'submitted'
      else status end,
    submitted_at = case when v_mgr and p_headcount is not null and status in ('assigned', 'returned') then now() else submitted_at end
  where plan_id = p_plan and org_id = p_org;
end $$;
revoke all on function public.training_plan_org_update(uuid, uuid, text, int, int) from public, anon;
grant execute on function public.training_plan_org_update(uuid, uuid, text, int, int) to authenticated;
notify pgrst, 'reload schema';
