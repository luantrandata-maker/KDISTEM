-- 275 (25/12): người làm bài thấy bài đang chờ chấm tự luận (rà PH1, PH2).
--   Trang học của giáo viên (training_course, training_course_finals) trả thêm 'wait' = số lượt đã nộp còn chờ chấm tự luận,
--   để ghi "1 bài chờ chấm" thay vì điểm trống. Vá thêm vào hàm đang có (chỉ thêm khoá, không đổi phần khác).
do $p$ declare d text;
  v_u_old text := $o$'used', (select count(*) from training_test_attempts a where a.plan_id = p_plan and a.unit_id = x.unit_id and a.teacher_id = v_teacher and a.submitted_at is not null),$o$;
  v_f_old text := $o$'used', (select count(*) from training_final_attempts a where a.plan_id = p_plan and a.program_id = f.program_id and a.teacher_id = v_teacher and a.submitted_at is not null),$o$;
begin
  d := pg_get_functiondef('public.training_course'::regproc);
  if d !~ '''wait''' then
    if position(v_u_old in d) = 0 then raise exception 'training_course: không tìm thấy đoạn cần vá'; end if;
    execute replace(d, v_u_old, v_u_old || $n$
                  'wait', (select count(*) from training_test_attempts a where a.plan_id = p_plan and a.unit_id = x.unit_id and a.teacher_id = v_teacher and a.essay_status = 'pending'),$n$);
  end if;
  d := pg_get_functiondef('public.training_course_finals'::regproc);
  if d !~ '''wait''' then
    if position(v_f_old in d) = 0 then raise exception 'training_course_finals: không tìm thấy đoạn cần vá'; end if;
    execute replace(d, v_f_old, v_f_old || $n$
        'wait', (select count(*) from training_final_attempts a where a.plan_id = p_plan and a.program_id = f.program_id and a.teacher_id = v_teacher and a.essay_status = 'pending'),$n$);
  end if;
end $p$;
