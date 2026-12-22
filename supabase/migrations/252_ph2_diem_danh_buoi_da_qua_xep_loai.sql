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

create or replace function public.training_result_metrics(p_plan uuid, p_teacher uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s int; v_p int; v_ex int; v_units int; v_done int; v_tests int; v_tp int; v_avg numeric; v_tavg numeric; v_pst text; v_ps numeric;
        v_att_req int; v_score_req numeric; v_need boolean; v_att numeric; ok_att boolean; ok_tests boolean; ok_units boolean; ok_prod boolean;
        fr jsonb; v_nf int; v_final numeric; v_fmin numeric; ok_final boolean; ok_total boolean;
        s_att numeric; s_tests numeric; s_prod numeric; w_att numeric; w_tests numeric; w_final numeric; w_prod numeric; w numeric; v_total numeric;
        v_grade text; v_gpass text; v_fail text; v_req jsonb; v_low text;
begin
  select count(*), count(*) filter (where a.present), count(*) filter (where a.present is not true and a.excuse_status = 'approved')
    into v_s, v_p, v_ex
    from training_attendance a join training_sessions s on s.id = a.session_id where s.plan_id = p_plan and a.teacher_id = p_teacher;
  select count(*), count(*) filter (where public.training_unit_done(p_plan, x.unit_id, p_teacher)),
         count(*) filter (where public.training_unit_test_on(x.unit_id)),
         count(*) filter (where public.training_unit_test_on(x.unit_id) and pr.best_score >= public.training_unit_pass(x.unit_id)),
         round(avg(pr.best_score) filter (where public.training_unit_test_on(x.unit_id)), 1),
         round(avg(coalesce(pr.best_score, 0)) filter (where public.training_unit_test_on(x.unit_id)), 2)
    into v_units, v_done, v_tests, v_tp, v_avg, v_tavg
    from public.training_teacher_units(p_plan, p_teacher) x
    left join training_progress pr on pr.plan_id = p_plan and pr.unit_id = x.unit_id and pr.teacher_id = p_teacher;
  select max(g.pass_attendance), max(g.pass_score), coalesce(bool_or(g.need_product), false) into v_att_req, v_score_req, v_need
    from training_plan_items i join training_programs g on g.id = i.program_id where i.plan_id = p_plan;
  select d.status into v_pst from training_products d where d.plan_id = p_plan and d.teacher_id = p_teacher;
  select r.product_score into v_ps from training_results r where r.plan_id = p_plan and r.teacher_id = p_teacher;
  select count(*), round(avg(coalesce(public.training_final_best(p_plan, f.program_id, p_teacher), 0)), 2)
    into v_nf, v_final from public.training_final_programs(p_plan, p_teacher) f;
  fr := public.training_eval_frame(p_plan);
  v_req := coalesce(fr -> 'req', '{}'::jsonb);
  v_fail := coalesce(nullif(btrim(fr ->> 'fail_label'), ''), 'Chưa đạt');

  -- Vắng có phép không tính vào mẫu số
  v_att := case when v_s - v_ex > 0 then round(v_p * 100.0 / (v_s - v_ex), 1) end;
  ok_att := v_att is null or v_att >= coalesce((v_req ->> 'att')::numeric, 0);
  ok_tests := coalesce((v_req ->> 'tests')::boolean, true) is false or v_tp = v_tests;
  ok_units := coalesce((v_req ->> 'units')::boolean, true) is false or v_done = v_units;
  ok_prod := not v_need or (v_pst = 'accepted' and (v_ps is null or v_ps >= coalesce((v_req ->> 'product')::numeric, 5)));
  v_fmin := (v_req ->> 'final')::numeric;
  ok_final := v_nf = 0 or v_fmin is null or (select bool_and(coalesce(public.training_final_best(p_plan, f.program_id, p_teacher), -1) >= v_fmin)
                                               from public.training_final_programs(p_plan, p_teacher) f);

  -- Điểm thành phần (thang 10), chỉ tính thành phần có trong kế hoạch
  s_att := case when v_att is not null then round(v_att / 10, 2) end;
  s_tests := case when v_tests > 0 then v_tavg end;
  s_prod := case when v_need or v_ps is not null then coalesce(v_ps, 0) end;
  w_att := case when s_att is not null then coalesce((fr #>> '{weights,att}')::numeric, 0) else 0 end;
  w_tests := case when s_tests is not null then coalesce((fr #>> '{weights,tests}')::numeric, 0) else 0 end;
  w_final := case when v_nf > 0 then coalesce((fr #>> '{weights,final}')::numeric, 0) else 0 end;
  w_prod := case when s_prod is not null then coalesce((fr #>> '{weights,product}')::numeric, 0) else 0 end;
  w := w_att + w_tests + w_final + w_prod;
  -- 252: chỉ có chuyên cần (không bài kiểm tra, đề cuối khoá, sản phẩm) thì không tính tổng điểm, không xếp loại Xuất sắc / Giỏi
  if w_tests + w_final + w_prod = 0 and v_tests = 0 and v_nf = 0 and s_prod is null then w := 0; end if;
  v_total := case when w > 0 then round((w_att * coalesce(s_att, 0) + w_tests * coalesce(s_tests, 0) + w_final * coalesce(v_final, 0)
                                         + w_prod * coalesce(s_prod, 0)) / w, 2) end;
  ok_total := (v_req ->> 'total') is null or w = 0 or (v_total is not null and v_total >= (v_req ->> 'total')::numeric);

  -- Xếp loại theo tổng điểm; đạt mà dưới mức thấp nhất thì lấy mức thấp nhất
  select x ->> 'label' into v_gpass from jsonb_array_elements(coalesce(fr -> 'grades', '[]'::jsonb)) x
   where v_total is not null and (x ->> 'min')::numeric <= v_total order by (x ->> 'min')::numeric desc limit 1;
  select x ->> 'label' into v_low from jsonb_array_elements(coalesce(fr -> 'grades', '[]'::jsonb)) x order by (x ->> 'min')::numeric limit 1;
  v_gpass := case when w = 0 then 'Đạt' else coalesce(v_gpass, v_low, 'Đạt') end;
  v_grade := case when ok_att and ok_tests and ok_units and ok_prod and ok_final and ok_total then v_gpass else v_fail end;

  return jsonb_build_object('sessions', v_s, 'present', v_p, 'excused', v_ex, 'att_pct', v_att, 'att_req', coalesce((v_req ->> 'att')::numeric, 0),
    'units', v_units, 'done', v_done, 'tests', v_tests, 'tests_passed', v_tp, 'avg_score', v_avg, 'score_req', v_score_req,
    'need_product', v_need, 'product_status', v_pst,
    'finals', v_nf, 'final_score', case when v_nf > 0 then v_final end, 'final_req', v_fmin,
    'scores', jsonb_build_object('att', s_att, 'tests', s_tests, 'final', case when v_nf > 0 then v_final end, 'product', s_prod),
    'weights', jsonb_build_object('att', w_att, 'tests', w_tests, 'final', w_final, 'product', w_prod),
    'total', v_total, 'total_req', (v_req ->> 'total')::numeric, 'grade', v_grade, 'grade_if_pass', v_gpass, 'fail_label', v_fail,
    'ok_att', ok_att, 'ok_tests', ok_tests, 'ok_units', ok_units, 'ok_product', ok_prod, 'ok_final', ok_final, 'ok_total', ok_total,
    'suggest', case when ok_att and ok_tests and ok_units and ok_prod and ok_final and ok_total then 'pass' else 'fail' end);
end $$;
