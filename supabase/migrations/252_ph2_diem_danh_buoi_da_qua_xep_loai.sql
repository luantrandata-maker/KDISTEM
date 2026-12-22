-- 252 (22/12/2026): Phân hệ 2 · sửa từ rà soát luồng đầu–cuối (chốt 22/12).
-- • Giáo viên được thêm vào đợt sau khi buổi đã diễn ra: vẫn có tên ở buổi đó (buổi đã chốt ghi Vắng, chưa chốt để trống),
--   nên chuyên cần tính đủ mọi buổi của đợt. Chạy bổ sung cho các đợt chưa kết thúc.
-- • Đợt chỉ có chuyên cần (không bài kiểm tra, đề cuối khoá, sản phẩm): không tính tổng điểm, xếp loại "Đạt" thay vì Xuất sắc 10/10.
-- Chạy lại nhiều lần được.

create or replace function public.training_enrollments_roster() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    delete from training_attendance a using training_sessions s
     where s.id = a.session_id and s.plan_id = old.plan_id and a.teacher_id = old.teacher_id
       and s.starts_at > now() and a.present is null and a.excuse_status is null
       and (tg_op = 'DELETE' or not public.training_units_in(new.units, new.exempt_units, s.unit_ids));
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    -- 252: cả buổi đã qua (trước đây bỏ qua nên GV mất buổi mà chuyên cần vẫn 100%): buổi đã chốt ghi Vắng, buổi chưa chốt để trống
    insert into training_attendance (org_id, session_id, teacher_id, present)
    select s.org_id, s.id, new.teacher_id, case when s.closed_at is not null then false end from training_sessions s
     where s.plan_id = new.plan_id
       and public.training_units_in(new.units, new.exempt_units, s.unit_ids)
    on conflict do nothing;
  end if;
  return null;
end $$;

-- Bổ sung: giáo viên đang ghi danh ở đợt chưa kết thúc mà thiếu dòng điểm danh của buổi thuộc nội dung mình học
insert into training_attendance (org_id, session_id, teacher_id, present)
select s.org_id, s.id, e.teacher_id, case when s.closed_at is not null then false end
  from training_enrollments e
  join training_plans p on p.id = e.plan_id and p.closed_at is null
  join training_sessions s on s.plan_id = e.plan_id
 where public.training_units_in(e.units, e.exempt_units, s.unit_ids)
on conflict do nothing;

-- Xếp loại: sửa trên bản đang chạy (098, 141 đã vá bằng pg_get_functiondef nên không chép lại nguyên văn 109)
do $$
declare d text; f text := 'public.training_result_metrics(uuid,uuid)';
begin
  d := pg_get_functiondef(f::regprocedure);
  if position('252: chỉ có chuyên cần' in d) = 0 then
    d := replace(d, '  v_total := case when w > 0 then round(',
      '  -- 252: chỉ có chuyên cần thì không tính tổng điểm, không xếp loại Xuất sắc / Giỏi
  if w_tests + w_final + w_prod = 0 and v_tests = 0 and v_nf = 0 and s_prod is null then w := 0; end if;
  v_total := case when w > 0 then round(');
    d := replace(d, $r$ok_total := (v_req ->> 'total') is null or (v_total$r$, $r$ok_total := (v_req ->> 'total') is null or w = 0 or (v_total$r$);
    d := replace(d, $r$v_gpass := coalesce(v_gpass, v_low, 'Đạt');$r$, $r$v_gpass := case when w = 0 then 'Đạt' else coalesce(v_gpass, v_low, 'Đạt') end;$r$);
    if position('252: chỉ có chuyên cần' in d) = 0 or position('or w = 0 or (v_total' in d) = 0 or position('when w = 0 then' in d) = 0 then
      raise exception '252: không sửa được %', f;
    end if;
    execute d;
  end if;
end $$;

notify pgrst, 'reload schema';
