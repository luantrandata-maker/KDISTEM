-- 211: Phân hệ 2 · Giáo viên tham gia đợt (chốt 12/12/2026), sau 210.
-- • Trường ghi số lượng cũng gửi duyệt như danh sách: training_plan_submit nhận trường ghi số lượng khi đã nhập số giáo viên
--   (headcount > 0, không vượt chỉ tiêu); trường ghi danh sách như cũ.
-- • training_plan_org_update: trường chỉ đổi cách ghi nhận / số giáo viên khi danh sách chưa gửi hoặc bị trả lại.
--   Đổi cách ghi nhận khi đã gửi / đã duyệt (KDI đổi) thì trường về "Chờ trường chọn GV" để gửi lại.
--   KDI nhập số giáo viên cho trường ghi số lượng thì trường thành "Chờ duyệt" (như KDI thêm giáo viên, không duyệt luôn).
-- Ghi danh của trường đổi sang số lượng vẫn giữ (không xoá), chỉ không tính khi trường ghi số lượng.

create or replace function public.training_plan_submit(p_plan uuid, p_org uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare o training_plan_orgs; v_org uuid := coalesce(p_org, public.my_org_id()); v_n int;
begin
  if not public.is_platform_admin() and not (v_org in (select public.my_org_tree()) and public.is_staff() and (public.has_perm('training', 'edit') or public.has_perm('training', 'create'))) then
    raise exception 'Bạn không gửi được danh sách của trường này' using errcode = '42501';
  end if;
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = v_org for update;
  if o.plan_id is null then raise exception 'Kế hoạch chưa gán cho trường' using errcode = '22023'; end if;
  if o.status not in ('assigned', 'returned') then raise exception 'Danh sách đã gửi rồi' using errcode = '22023'; end if;
  if public.training_org_mode(p_plan, v_org) = 'count' then
    if coalesce(o.headcount, 0) = 0 then raise exception 'Chưa nhập số giáo viên tham gia' using errcode = '22023'; end if;
    if o.quota is not null and o.headcount > o.quota then
      raise exception 'Số giáo viên % vượt chỉ tiêu % của trường', o.headcount, o.quota using errcode = '22023';
    end if;
  else
    select count(*) into v_n from training_registrations where plan_id = p_plan and org_id = v_org and status = 'pending';
    if v_n > 0 then raise exception 'Còn % đăng ký của giáo viên chưa xử lý: nhận hoặc từ chối trước khi gửi', v_n using errcode = '22023'; end if;
    select count(*) into v_n from training_enrollments e join teachers t on t.id = e.teacher_id where e.plan_id = p_plan and t.org_id = v_org;
    if v_n = 0 then raise exception 'Chưa chọn giáo viên nào' using errcode = '22023'; end if;
    if o.quota is not null and v_n > o.quota then
      raise exception 'Đã chọn % giáo viên, vượt chỉ tiêu % của trường', v_n, o.quota using errcode = '22023';
    end if;
  end if;
  update training_plan_orgs set status = 'submitted', submitted_at = now() where plan_id = p_plan and org_id = v_org;
  update training_registrations set status = 'rejected', reason = 'Hết chỗ: trường đã gửi danh sách tham gia', decided_at = now(), decided_by = auth.uid()
   where plan_id = p_plan and org_id = v_org and status = 'waitlist';
end $$;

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
