-- 214: Làm mới dữ liệu đào tạo Phân hệ 2 (chốt 12/12/2026, PR A). Chạy MỘT LẦN trên CSDL thật — ngoại lệ có chủ đích của quy tắc
-- "không chèn dữ liệu mẫu trong migration" (README › Dữ liệu mẫu & chạy migration tự động).
--  1. Xoá mọi đợt / kế hoạch đào tạo và dữ liệu đi kèm (GV tham gia, buổi, điểm danh, kết quả, chứng nhận…: xoá theo khoá ngoại cascade).
--     Giữ chương trình đào tạo, học liệu, đề kiểm tra, mẫu chứng chỉ.
--  2. Chọn MỘT trường đang dùng gói STEM (phân hệ 1) năm học hiện tại, nhiều giáo viên nhất; điền:
--     gói đào tạo mẫu 3 mô-đun (+ danh mục năng lực nếu trống) và 3 đợt: đã kết thúc ghi danh sách có kết quả + chứng nhận,
--     đang triển khai ghi danh sách chưa có kết quả, đã kết thúc ghi số lượng.
-- CSDL không có trường dùng gói (CSDL dựng mới, kiểm tra CLEAN) hoặc CSDL kiểm thử (cờ app.seed_demo=on, để bộ kiểm thử không đổi):
-- không làm gì. Các trigger kiểm tra quyền (auth.uid) tạm tắt trong lúc chạy vì migration không có người đăng nhập.

do $$
declare
  t text;
  v_tabs text[];
  v_org uuid; v_org_name text; v_kdi uuid; v_tpl uuid; v_year text; v_y int;
  v_prog uuid; m1 uuid; m2 uuid; m3 uuid;
  p1 uuid; p2 uuid; p3 uuid;
  v_t uuid[]; i int; v_seq int; v_cy text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY');
begin
  if coalesce(current_setting('app.seed_demo', true), '') = 'on' then return; end if;
  v_y := case when extract(month from now() at time zone 'Asia/Ho_Chi_Minh') >= 8 then extract(year from now() at time zone 'Asia/Ho_Chi_Minh')::int
              else extract(year from now() at time zone 'Asia/Ho_Chi_Minh')::int - 1 end;
  v_year := v_y || '-' || (v_y + 1);
  -- Trường: đang dùng gói năm học hiện tại (chưa dừng), nhiều GV đang dạy nhất; không có thì trường dùng gói gần nhất
  select o.id, o.name into v_org, v_org_name
    from organizations o
    join school_packages sp on sp.org_id = o.id
   where o.type = 'school'
   order by (v_year between sp.school_year and coalesce(sp.to_year, sp.school_year) and sp.stop_reason is null) desc,
            (select count(*) from teachers x where x.org_id = o.id and x.status = 'active') desc, sp.school_year desc, o.name
   limit 1;
  select id into v_kdi from organizations where is_platform limit 1;
  if v_org is null or v_kdi is null then raise notice '214: không có trường dùng gói STEM, bỏ qua'; return; end if;
  select array_agg(id order by full_name) into v_t from (select id, full_name from teachers where org_id = v_org and status = 'active' order by full_name limit 8) x;
  if coalesce(cardinality(v_t), 0) = 0 then raise notice '214: trường % chưa có giáo viên, bỏ qua', v_org_name; return; end if;

  -- Tạm tắt trigger người dùng của các bảng liên quan (kiểm tra quyền, khoá đợt đã kết thúc, thông báo)
  select array_agg(distinct r::text) into v_tabs from (
    select conrelid::regclass r from pg_constraint where contype = 'f' and confrelid = 'training_plans'::regclass
    union select conrelid::regclass from pg_constraint where contype = 'f' and confrelid in ('training_sessions'::regclass, 'certificates'::regclass, 'training_enrollments'::regclass)
    union select unnest(array['training_plans', 'training_programs', 'training_program_units', 'training_competency_codes']::regclass[])) s;
  foreach t in array v_tabs loop execute format('alter table %s disable trigger user', t); end loop;

  -- 1. Xoá dữ liệu đợt cũ
  delete from training_plans;

  -- 2a. Danh mục năng lực (chỉ thêm khi còn trống)
  if not exists (select 1 from training_competency_codes) then
    insert into training_competency_codes (code, name, grp, seq) values
      ('A1.1', 'Hiểu khái niệm và mục tiêu giáo dục STEM', 'A · Kiến thức STEM', 1),
      ('A1.2', 'Nắm chương trình STEM của gói đang dạy', 'A · Kiến thức STEM', 2),
      ('B1.1', 'Thiết kế bài học STEM theo chủ đề', 'B · Thiết kế bài học', 3),
      ('B1.2', 'Sử dụng bộ kit và thiết bị STEM an toàn', 'B · Thiết kế bài học', 4),
      ('C1.1', 'Tổ chức hoạt động trải nghiệm cho học sinh', 'C · Tổ chức và đánh giá', 5),
      ('C1.2', 'Đánh giá sản phẩm và năng lực học sinh', 'C · Tổ chức và đánh giá', 6);
  end if;

  -- 2b. Gói đào tạo mẫu: 3 mô-đun, mỗi mô-đun 2 nội dung, tổng 30 giờ
  v_prog := gen_random_uuid();
  insert into training_programs (id, org_id, code, title, description, mode, status, version_no, family_id, published_at, is_package, pass_attendance, pass_score, target_level, created_by)
  values (v_prog, v_kdi, 'GDT-STEM-CB', 'Gói đào tạo giáo viên STEM cơ bản',
          'Bồi dưỡng giáo viên dạy gói STEM: kiến thức STEM, thiết kế và tổ chức bài học, sử dụng bộ kit và đánh giá sản phẩm.',
          'hybrid', 'published', 1, v_prog, now(), true, 80, 5, 3, null);
  m1 := gen_random_uuid(); m2 := gen_random_uuid(); m3 := gen_random_uuid();
  insert into training_program_units (id, program_id, parent_id, kind, seq, title, hours, competency_codes, min_req) values
    (m1, v_prog, null, 'subject', 1, 'Tổng quan giáo dục STEM', 0, array['A1.1', 'A1.2'], 'Tham dự ≥ 80% thời lượng'),
    (m2, v_prog, null, 'subject', 2, 'Thiết kế và tổ chức bài học STEM', 0, array['B1.1', 'C1.1'], 'Nộp 1 kế hoạch bài dạy theo chủ đề của gói'),
    (m3, v_prog, null, 'subject', 3, 'Sử dụng bộ kit và đánh giá sản phẩm', 0, array['B1.2', 'C1.2'], 'Hoàn thành 1 sản phẩm thực hành với bộ kit');
  insert into training_program_units (program_id, parent_id, kind, seq, title, hours) values
    (v_prog, m1, 'content', 1, 'Giáo dục STEM trong chương trình phổ thông', 4),
    (v_prog, m1, 'content', 2, 'Gói STEM và các loại chương trình', 4),
    (v_prog, m2, 'content', 1, 'Thiết kế bài học STEM theo quy trình', 6),
    (v_prog, m2, 'content', 2, 'Tổ chức hoạt động nhóm và trải nghiệm', 6),
    (v_prog, m3, 'content', 1, 'Thực hành với bộ kit STEM', 5),
    (v_prog, m3, 'content', 2, 'Đánh giá sản phẩm học sinh theo tiêu chí', 5);

  -- 2c. Đợt 1: đã kết thúc, ghi danh sách, nhập tay; mọi GV có giờ, điểm từng mô-đun; GV cuối Chưa đạt; Đạt có chứng nhận đã cấp
  p1 := gen_random_uuid();
  insert into training_plans (id, org_id, name, plan_code, mode, status, pub_status, published_at, year_name, term, hours, starts_on, ends_on,
                              record_mode, result_source, location, closed_at, close_note, created_by)
  values (p1, v_kdi, 'Đợt 1 · Đào tạo STEM cơ bản hè ' || v_y, 'DT-' || v_y || '-01', 'hybrid', 'done', 'published', now(), (v_y - 1) || '-' || v_y, 'summer', 30,
          make_date(v_y, 7, 6), make_date(v_y, 7, 17), 'list', 'manual', v_org_name, make_date(v_y, 7, 20), 'Hoàn thành đợt hè', null);
  insert into training_plan_items (plan_id, program_id, seq, quota) values (p1, v_prog, 1, 10);
  insert into training_plan_orgs (plan_id, org_id, quota, status, assigned_at, submitted_at, decided_at) values (p1, v_org, 10, 'approved', make_date(v_y, 6, 1), make_date(v_y, 6, 10), make_date(v_y, 6, 12));
  select coalesce(max(substring(code from '^CCTH-' || v_cy || '-(\d+)$')::int), 0) into v_seq from certificates where code like 'CCTH-' || v_cy || '-%';
  select id into v_tpl from certificate_templates order by is_default desc nulls last, created_at limit 1;
  for i in 1 .. cardinality(v_t) loop
    insert into training_enrollments (org_id, plan_id, teacher_id, source, completed) values (v_org, p1, v_t[i], 'admin', true);
    insert into training_unit_results (plan_id, teacher_id, unit_id, hours, score, passed) values
      (p1, v_t[i], m1, 8, 7 + (i % 3), true),
      (p1, v_t[i], m2, case when i = cardinality(v_t) and i > 1 then 6 else 12 end, case when i = cardinality(v_t) and i > 1 then 4 else 6.5 + (i % 4) * 0.5 end, not (i = cardinality(v_t) and i > 1)),
      (p1, v_t[i], m3, case when i = cardinality(v_t) and i > 1 then 4 else 10 end, case when i = cardinality(v_t) and i > 1 then 4.5 else 7 + (i % 2) end, not (i = cardinality(v_t) and i > 1));
    if i = cardinality(v_t) and i > 1 then
      insert into training_results (plan_id, teacher_id, result, source, score, total_score, reason, decided_at)
      values (p1, v_t[i], 'fail', 'manual', 4.5, 4.5, 'Chưa đủ thời lượng mô-đun 2, 3', make_date(v_y, 7, 20));
    else
      v_seq := v_seq + 1;
      insert into training_results (plan_id, teacher_id, result, source, score, total_score, cert_no, decided_at)
      values (p1, v_t[i], 'pass', 'manual', 7.5 + (i % 3) * 0.5, 7.5 + (i % 3) * 0.5, 'CCTH-' || v_cy || '-' || lpad(v_seq::text, 5, '0'), make_date(v_y, 7, 20));
      insert into certificates (org_id, teacher_id, plan_id, code, issued_on, status, template_id, hours, program_titles, total_score)
      values (v_org, v_t[i], p1, 'CCTH-' || v_cy || '-' || lpad(v_seq::text, 5, '0'), make_date(v_y, 7, 22), 'issued', v_tpl, 30,
              'Gói đào tạo giáo viên STEM cơ bản', 7.5 + (i % 3) * 0.5);
    end if;
  end loop;

  -- 2d. Đợt 2: đang triển khai, ghi danh sách, chưa có kết quả
  p2 := gen_random_uuid();
  insert into training_plans (id, org_id, name, plan_code, mode, status, pub_status, published_at, year_name, term, hours, starts_on, ends_on,
                              record_mode, result_source, location, created_by)
  values (p2, v_kdi, 'Đợt 2 · Bồi dưỡng STEM học kỳ I', 'DT-' || v_y || '-02', 'hybrid', 'ongoing', 'published', now(), v_year, 'hk1', 30,
          current_date - 14, current_date + 30, 'list', 'manual', v_org_name, null);
  insert into training_plan_items (plan_id, program_id, seq, quota) values (p2, v_prog, 1, 8);
  insert into training_plan_orgs (plan_id, org_id, quota, status, assigned_at, submitted_at, decided_at) values (p2, v_org, 8, 'approved', current_date - 30, current_date - 25, current_date - 21);
  for i in 1 .. least(6, cardinality(v_t)) loop
    insert into training_enrollments (org_id, plan_id, teacher_id, source) values (v_org, p2, v_t[i], 'school');
  end loop;

  -- 2e. Đợt 3: đã kết thúc, trường ghi số lượng: 20 GV, số đạt từng mô-đun, 16 chứng nhận
  p3 := gen_random_uuid();
  insert into training_plans (id, org_id, name, plan_code, mode, status, pub_status, published_at, year_name, term, hours, starts_on, ends_on,
                              record_mode, result_source, location, closed_at, close_note, created_by)
  values (p3, v_kdi, 'Đợt 3 · Tập huấn đại trà (ghi số lượng)', 'DT-' || v_y || '-03', 'offline', 'done', 'published', now(), v_year, 'hk1', 30,
          make_date(v_y, 9, 14), make_date(v_y, 9, 26), 'count', 'manual', v_org_name, make_date(v_y, 9, 28), 'Trường ghi số lượng', null);
  insert into training_plan_items (plan_id, program_id, seq, quota) values (p3, v_prog, 1, 20);
  insert into training_plan_orgs (plan_id, org_id, quota, status, headcount, cert_count, assigned_at, submitted_at, decided_at)
  values (p3, v_org, 20, 'approved', 20, 16, make_date(v_y, 9, 1), make_date(v_y, 9, 5), make_date(v_y, 9, 7));
  insert into training_unit_counts (plan_id, org_id, unit_id, deployed, teachers, hours, passed) values
    (p3, v_org, m1, true, 20, 8, 19), (p3, v_org, m2, true, 20, 12, 17), (p3, v_org, m3, true, 18, 10, 16);

  foreach t in array v_tabs loop execute format('alter table %s enable trigger user', t); end loop;
  raise notice '214: đã điền dữ liệu đào tạo mẫu cho trường % (% giáo viên)', v_org_name, cardinality(v_t);
end $$;
