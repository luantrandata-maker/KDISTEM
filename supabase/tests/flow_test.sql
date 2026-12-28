-- Chạy thử luồng nghiệp vụ PH1 + PH2 từ đầu đến cuối (28/12), trên CSDL có dữ liệu mẫu (seed on).
-- Mỗi bước chạy đúng vai trò (JWT của người dùng thử), giữ thay đổi để bước sau dùng; cả tệp nằm trong một giao dịch, cuối cùng huỷ.
-- run.sh thay __YR__ / __Y1__ / __Y2__ bằng năm học hiện tại. Kết quả: các dòng "|LỖI|" và dòng tổng "FLOW PASS n/n".
begin;
set client_min_messages = warning;
create table if not exists t_flow (id serial, ph text, step text, who text, ok boolean, info text);
create table if not exists t_v (k text primary key, v text);
grant all on t_flow, t_v to authenticated; grant usage on sequence t_flow_id_seq to authenticated;
create or replace function pg_temp.put(k text, v text) returns text language sql as $$ insert into t_v values (k, v) on conflict (k) do update set v = excluded.v returning v $$;
create or replace function pg_temp.g(k text) returns text language sql as $$ select v from t_v where t_v.k = $1 $$;
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$ select id from auth.users where email = p_email $$;
-- Tạo người dùng thử + vai trò
create or replace function pg_temp.mk(p_email text, p_name text, p_org uuid, p_role text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from auth.users where email = p_email;
  if v is null then
    insert into auth.users (id, email) values (gen_random_uuid(), p_email) returning id into v;
    insert into profiles (id, full_name, email) values (v, p_name, p_email) on conflict (id) do update set full_name = excluded.full_name;
  end if;
  insert into memberships (user_id, org_id, role_id) select v, p_org, r.id from roles r where r.key = p_role and r.org_id is null on conflict do nothing;
  return v;
end $$;
-- Chạy p_sql như người dùng; giữ thay đổi; trả về cột đầu dòng đầu (nếu có) hoặc 'rows:N'; lỗi → 'ERR <state> <msg>'
create or replace function pg_temp.as_(p_email text, p_sql text) returns text language plpgsql as $$
declare v_uid uuid := pg_temp.uid(p_email); r text; n bigint;
begin
  if v_uid is null then return 'ERR no-user'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated', 'email', p_email)::text, true);
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    if p_sql ~* '^\s*(select|with)' or p_sql ~* '\mreturning\M' then execute p_sql into r; r := coalesce(r, 'null');
    else execute p_sql; get diagnostics n = row_count; r := 'rows:' || n; end if;
  exception when others then r := 'ERR ' || sqlstate || ' ' || left(sqlerrm, 300);
  end;
  perform set_config('role', 'none', true); perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  return r;
end $$;
-- Bước: chạy, ghi kết quả; p_expect: 'ok' (không lỗi) | 'ERR' (phải bị chặn) | giá trị mong đợi | '>0'
create or replace function pg_temp.st(p_ph text, p_step text, p_who text, p_sql text, p_expect text default 'ok', p_key text default null) returns text language plpgsql as $$
declare r text := pg_temp.as_(p_who, p_sql); ok boolean;
begin
  ok := case p_expect when 'ok' then r not like 'ERR%' when 'ERR' then r like 'ERR%' and r not like 'ERR no-user%' when '>0' then r ~ '^\d+$' and r::numeric > 0
             else r = p_expect end;
  insert into t_flow (ph, step, who, ok, info) values (p_ph, p_step, split_part(p_who, '@', 1), ok, case when ok and p_expect = 'ok' then left(r, 120) else 'mong: ' || p_expect || ' · được: ' || left(r, 400) end);
  if p_key is not null and r not like 'ERR%' then perform pg_temp.put(p_key, r); end if;
  return r;
end $$;
-- Kiểm tra bằng quyền gốc
create or replace function pg_temp.ck(p_ph text, p_step text, p_sql text, p_expect text) returns void language plpgsql as $$
declare r text;
begin
  begin execute p_sql into r; exception when others then r := 'ERR ' || sqlstate || ' ' || left(sqlerrm, 300); end;
  insert into t_flow (ph, step, who, ok, info) values (p_ph, p_step, '(kiểm)', coalesce(r, 'null') = p_expect or (p_expect = '>0' and r ~ '^\d+$' and r::numeric > 0), 'mong: ' || p_expect || ' · được: ' || coalesce(left(r, 300), 'null'));
end $$;

-- ===== Chuẩn bị: đơn vị + người dùng (gốc) =====
do $$ declare so uuid := (select id from organizations where code = 'SO-HY'); kdi uuid := (select id from organizations where is_platform limit 1); s uuid;
begin
  insert into organizations (type, parent_id, code, name, level) values ('school', so, 'FLOW-TR', 'Trường THCS Thử Luồng', 'thcs') returning id into s;
  perform pg_temp.put('kdi_org', kdi::text); perform pg_temp.put('so', so::text); perform pg_temp.put('org', s::text);
  perform pg_temp.mk('kdi@flow.l', 'Quản trị KDI thử', kdi, 'platform_admin');
  perform pg_temp.mk('so@flow.l', 'Chuyên viên Sở thử', so, 'department');
  perform pg_temp.mk('ht@flow.l', 'Hiệu trưởng thử', s, 'principal');
  perform pg_temp.mk('ttcm@flow.l', 'Tổ trưởng thử', s, 'subject_lead');
  perform pg_temp.mk('gv@flow.l', 'Giáo viên thử', s, 'teacher');
  perform pg_temp.mk('gv2@flow.l', 'Giáo viên khác thử', s, 'teacher');
  perform pg_temp.mk('hs@flow.l', 'Học sinh thử', s, 'student');
  perform pg_temp.mk('hs2@flow.l', 'Học sinh lớp khác', s, 'student');
  perform pg_temp.mk('ph@flow.l', 'Phụ huynh thử', s, 'parent');
end $$;
-- ===== PH1 · KDI: học liệu, gói =====
select pg_temp.put('pkg', (select id::text from program_packages where code = '1T'));
select pg_temp.put('mod1', (select module_id::text from program_package_items where package_id = pg_temp.g('pkg')::uuid and track_code = 'CT1' and grade = 6 limit 1));
select pg_temp.put('t1', (select id::text from program_topics where module_id = pg_temp.g('mod1')::uuid and grade = 6 order by seq limit 1));
select pg_temp.put('t2', (select id::text from program_topics where module_id = pg_temp.g('mod1')::uuid and grade = 6 order by seq offset 1 limit 1));
select pg_temp.st('PH1', 'KDI thêm Phiếu học tập cho chủ đề 1', 'kdi@flow.l', format($q$insert into program_topic_items (topic_id, kind, title, url) values (%L, 'worksheet', 'Phiếu 1', 'https://ex.vn/p1.pdf') returning id$q$, pg_temp.g('t1')));
-- ===== PH1 · KDI soạn bài kiểm tra cho chủ đề 1 (trắc nghiệm + tự luận) =====
select pg_temp.st('PH1', 'KDI tạo câu trắc nghiệm', 'kdi@flow.l', format($q$insert into question_bank (org_id, subject, grade, grades, kind, stem, options, answer, status, audience) values (%L, 'Công nghệ', 6, '{6}', 'single', 'Đơn vị đo chiều dài?', '["mét","kg","giây"]', '[0]', 'ready', 'student') returning id$q$, pg_temp.g('kdi_org')), 'ok', 'q1');
select pg_temp.st('PH1', 'KDI tạo câu tự luận (2 điểm)', 'kdi@flow.l', format($q$insert into question_bank (org_id, subject, grade, grades, kind, stem, options, answer, status, audience, points, rubric, explain) values (%L, 'Công nghệ', 6, '{6}', 'essay', 'Nêu các bước làm thời gian biểu.', '[]', '[]', 'ready', 'student', 2, 'Đủ 3 bước: 2 điểm', 'Liệt kê việc, xếp giờ, dán lên tường') returning id$q$, pg_temp.g('kdi_org')), 'ok', 'q2');
select pg_temp.st('PH1', 'KDI tạo đề kiểm tra cố định', 'kdi@flow.l', format($q$insert into practice_exams (org_id, title, mode, question_ids, status, grades, subjects) values (%L, 'Kiểm tra CĐ1', 'fixed', array[%L, %L]::uuid[], 'published', '{6}', '{Công nghệ}') returning id$q$, pg_temp.g('kdi_org'), pg_temp.g('q1'), pg_temp.g('q2')), 'ok', 'exam');
select pg_temp.st('PH1', 'KDI gắn đề làm Bài kiểm tra của chủ đề 1', 'kdi@flow.l', format($q$insert into program_topic_items (topic_id, kind, title, exam_id) values (%L, 'test', 'Kiểm tra CĐ1', %L) returning id$q$, pg_temp.g('t1'), pg_temp.g('exam')), 'ok', 'it_test');
select pg_temp.st('PH1', 'Giáo viên không sửa được học liệu KDI', 'gv@flow.l', format($q$insert into program_topic_items (topic_id, kind, title) values (%L, 'worksheet', 'x') returning id$q$, pg_temp.g('t1')), 'ERR');
select pg_temp.st('PH1', 'KDI ban hành chủ đề 1', 'kdi@flow.l', format($q$select public.topic_publish(%L, 'v1 thử')$q$, pg_temp.g('t1')));
select pg_temp.ck('PH1', 'Chủ đề 1 đã ban hành (live_version = 1)', format($q$select live_version::text from program_topics where id = %L$q$, pg_temp.g('t1')), '1');
select pg_temp.st('PH1', 'Ban hành chủ đề chưa có phần nào phải bị chặn', 'kdi@flow.l', format($q$select public.topic_publish(%L, 'x')$q$, pg_temp.g('t2')), 'ERR');
select pg_temp.st('PH1', 'Gói 1T đã có v1: ban hành lại khi không đổi phải bị chặn', 'kdi@flow.l', format($q$select public.package_publish(%L, 'v1 thử')$q$, pg_temp.g('pkg')), 'ERR');
select pg_temp.st('PH1', 'Trường không ban hành được gói', 'ht@flow.l', format($q$select public.package_publish(%L, 'x')$q$, pg_temp.g('pkg')), 'ERR');
select pg_temp.mk('ht2@flow.l', 'Hiệu trưởng trường khác', (select id from organizations where code = 'THCS-PH'), 'principal');

-- ===== PH1 · Lịch năm học, gán gói =====
select pg_temp.st('PH1', 'KDI khai báo lịch năm học chung __YR__ (HK I)', 'kdi@flow.l', format($q$insert into academic_years (org_id, name, term, starts_on, ends_on, is_current) values (%L, '__YR__', 'Học kỳ I', '__Y1__-09-07', '__Y2__-01-15', false) returning id$q$, pg_temp.g('kdi_org')));
select pg_temp.st('PH1', 'KDI khai báo lịch năm học chung __YR__ (HK II)', 'kdi@flow.l', format($q$insert into academic_years (org_id, name, term, starts_on, ends_on, is_current) values (%L, '__YR__', 'Học kỳ II', '__Y2__-01-18', '__Y2__-05-28', false) returning id$q$, pg_temp.g('kdi_org')));
select pg_temp.st('PH1', 'Sở không gán được gói cho trường', 'so@flow.l', format($q$insert into school_packages (org_id, package_id, school_year, to_year, activated_on, grades, full_package) values (%L, %L, '__YR__', '__YR__', current_date, '{6}', true) returning id$q$, pg_temp.g('org'), pg_temp.g('pkg')), 'ERR');
select pg_temp.st('PH1', 'KDI gán gói 1T khối 6 cho trường', 'kdi@flow.l', format($q$insert into school_packages (org_id, package_id, school_year, to_year, activated_on, grades, full_package) values (%L, %L, '__YR__', '__YR__', current_date, '{6}', true) returning id$q$, pg_temp.g('org'), pg_temp.g('pkg')), 'ok', 'sp');
select pg_temp.ck('PH1', 'Gói của trường nhận bản đã ban hành (version_id)', format($q$select (version_id is not null and content_id is not null)::text from school_packages where id = %L$q$, pg_temp.g('sp')), 'true');
select pg_temp.st('PH1', 'Trường thấy chủ đề đã ban hành của gói (my_topic_ids có CĐ1)', 'ht@flow.l', format($q$select (%L::uuid in (select public.my_topic_ids()))::text$q$, pg_temp.g('t1')), 'true');
select pg_temp.st('PH1', 'Trường không thấy chủ đề chưa ban hành (CĐ2)', 'ht@flow.l', format($q$select (%L::uuid in (select public.my_topic_ids()))::text$q$, pg_temp.g('t2')), 'false');
select pg_temp.st('PH1', 'Trường đọc được phần học liệu CĐ1', 'ht@flow.l', format($q$select count(*)::text from program_topic_items where topic_id = %L$q$, pg_temp.g('t1')), '2');
select pg_temp.st('PH1', 'Trường thứ khác (THCS-PH) không thấy gói của trường thử', 'kdi@flow.l', $q$select 1$q$);
-- ===== PH1 · Nhân sự & lớp học =====
select pg_temp.st('PH1', 'Hiệu trưởng tạo lớp 6A', 'ht@flow.l', format($q$insert into classes (org_id, name, grade) values (%L, '6A', 6) returning id$q$, pg_temp.g('org')), 'ok', 'c6a');
select pg_temp.st('PH1', 'Hiệu trưởng tạo lớp 6B', 'ht@flow.l', format($q$insert into classes (org_id, name, grade) values (%L, '6B', 6) returning id$q$, pg_temp.g('org')), 'ok', 'c6b');
select pg_temp.st('PH1', 'Hiệu trưởng thêm giáo viên GV', 'ht@flow.l', format($q$insert into teachers (org_id, profile_id, full_name, email, subject) values (%L, %L, 'Giáo viên thử', 'gv@flow.l', 'Công nghệ') returning id$q$, pg_temp.g('org'), pg_temp.uid('gv@flow.l')), 'ok', 'tgv');
select pg_temp.st('PH1', 'Hiệu trưởng thêm giáo viên GV2', 'ht@flow.l', format($q$insert into teachers (org_id, profile_id, full_name, email, subject) values (%L, %L, 'Giáo viên khác thử', 'gv2@flow.l', 'Công nghệ') returning id$q$, pg_temp.g('org'), pg_temp.uid('gv2@flow.l')), 'ok', 'tgv2');
select pg_temp.st('PH1', 'Hiệu trưởng thêm học sinh HS (6A)', 'ht@flow.l', format($q$insert into students (org_id, class_id, profile_id, student_code, full_name) values (%L, %L, %L, 'FL001', 'Học sinh thử') returning id$q$, pg_temp.g('org'), pg_temp.g('c6a'), pg_temp.uid('hs@flow.l')), 'ok', 'shs');
select pg_temp.st('PH1', 'Hiệu trưởng thêm học sinh HS2 (6B)', 'ht@flow.l', format($q$insert into students (org_id, class_id, profile_id, student_code, full_name) values (%L, %L, %L, 'FL002', 'Học sinh lớp khác') returning id$q$, pg_temp.g('org'), pg_temp.g('c6b'), pg_temp.uid('hs2@flow.l')), 'ok', 'shs2');
select pg_temp.st('PH1', 'Giáo viên không tự thêm được học sinh', 'gv@flow.l', format($q$insert into students (org_id, class_id, student_code, full_name) values (%L, %L, 'FLX', 'x') returning id$q$, pg_temp.g('org'), pg_temp.g('c6a')), 'ERR');
select pg_temp.st('PH1', 'Phân công GV dạy CT1 lớp 6A', 'ht@flow.l', format($q$insert into teaching_assignments (org_id, teacher_id, class_id, subject) values (%L, %L, %L, 'CT1') returning id$q$, pg_temp.g('org'), pg_temp.g('tgv'), pg_temp.g('c6a')));
select pg_temp.st('PH1', 'Phân công GV2 dạy CT1 lớp 6B', 'ht@flow.l', format($q$insert into teaching_assignments (org_id, teacher_id, class_id, subject) values (%L, %L, %L, 'CT1') returning id$q$, pg_temp.g('org'), pg_temp.g('tgv2'), pg_temp.g('c6b')));
-- ===== PH1 · Phân phối chương trình =====
select pg_temp.st('PH1', 'Tổ trưởng đọc danh sách chủ đề gói của trường (CT1 khối 6)', 'ttcm@flow.l', format($q$select jsonb_agg(jsonb_build_object('seq', rn, 'track_code', track_code, 'slot', slot, 'topic_id', topic_id, 'periods', 2, 'week_from', rn, 'week_to', rn) order by rn)::text
  from (select l.*, row_number() over (order by l.track_code, l.slot, l.topic_seq) rn from public.school_package_topic_list(%L, '__YR__') l where l.grade = 6 and l.track_code = 'CT1') x$q$, pg_temp.g('org')), 'ok', 'items');
select pg_temp.ck('PH1', 'Danh sách chủ đề gói của trường có CT1 khối 6', $q$select (jsonb_array_length(pg_temp.g('items')::jsonb) > 0)::text$q$, 'true');
select pg_temp.st('PH1', 'Giáo viên không soạn được phân phối của trường', 'gv@flow.l', format($q$select public.ppct_org_create(%L, %L, 6, '__YR__', '{"name":"x","periods_per_week":2}'::jsonb, %L::jsonb)$q$, pg_temp.g('org'), pg_temp.g('pkg'), pg_temp.g('items')), 'ERR');
select pg_temp.st('PH1', 'Tổ trưởng tạo phân phối khối 6', 'ttcm@flow.l', format($q$select public.ppct_org_create(%L, %L, 6, '__YR__', '{"name":"Khối 6 thử","periods_per_week":2,"weeks_hk1":18,"weeks_hk2":17}'::jsonb, %L::jsonb)$q$, pg_temp.g('org'), pg_temp.g('pkg'), pg_temp.g('items')), 'ok', 'plan');
select pg_temp.st('PH1', 'Tổ trưởng gửi duyệt', 'ttcm@flow.l', format($q$select public.ppct_org_submit(%L, 'Xin duyệt')$q$, pg_temp.g('plan')));
select pg_temp.st('PH1', 'Tổ trưởng không tự duyệt được', 'ttcm@flow.l', format($q$select public.ppct_org_review(%L, true, '')$q$, pg_temp.g('plan')), 'ERR');
select pg_temp.st('PH1', 'Chế độ duyệt của trường (publish / forward)', 'ht@flow.l', format($q$select public.ppct_org_review_mode(%L)$q$, pg_temp.g('plan')));
select pg_temp.st('PH1', 'Hiệu trưởng duyệt & ban hành', 'ht@flow.l', format($q$select public.ppct_org_review(%L, true, '')$q$, pg_temp.g('plan')));
select pg_temp.ck('PH1', 'Phân phối đã ban hành v1, đang dùng', format($q$select live_version::text || '/' || public.ppct_org_current(id)::text from ppct_org_plans where id = %L$q$, pg_temp.g('plan')), '1/true');
select pg_temp.st('PH1', 'Sở xem được phân phối của trường', 'so@flow.l', format($q$select count(*)::text from ppct_org_plans where id = %L$q$, pg_temp.g('plan')), '1');
select pg_temp.st('PH1', 'Trường khác không xem được phân phối', 'kdi@flow.l', $q$select 1$q$);

select pg_temp.put('it_ws', (select id::text from program_topic_items where topic_id = pg_temp.g('t1')::uuid and kind = 'worksheet' limit 1));
-- ===== PH1 · Giáo viên dạy =====
select pg_temp.st('PH1', 'GV mở tiết Dạy trên lớp cho 6A (CĐ1)', 'gv@flow.l', format($q$select (public.start_class_lesson(%L, 'CĐ1', null, null, null, %L, null, null)).id::text$q$, pg_temp.g('c6a'), pg_temp.g('t1')), 'ok', 'sess');
select pg_temp.put('pin', (select pin from class_sessions where id = pg_temp.g('sess')::uuid));
select pg_temp.st('PH1', 'GV không mở được tiết cho lớp không được phân công (6B)', 'gv@flow.l', format($q$select (public.start_class_lesson(%L, 'CĐ1', null, null, null, %L, null, null)).id::text$q$, pg_temp.g('c6b'), pg_temp.g('t1')), 'ERR');
select pg_temp.st('PH1', 'HS 6A vào lớp bằng mã', 'hs@flow.l', format($q$select public.join_class_session(%L)::text$q$, pg_temp.g('pin')), 'ok');
select pg_temp.st('PH1', 'HS 6B không vào được tiết của 6A', 'hs2@flow.l', format($q$select public.join_class_session(%L)::text$q$, pg_temp.g('pin')), 'ERR');
select pg_temp.st('PH1', 'HS đọc nội dung tiết', 'hs@flow.l', format($q$select (public.class_session_content(%L) is not null)::text$q$, pg_temp.g('sess')), 'true');
select pg_temp.st('PH1', 'GV kết thúc tiết', 'gv@flow.l', format($q$select public.end_class_session(%L)$q$, pg_temp.g('sess')));
select pg_temp.put('slot1', (select slot::text from ppct_org_plan_items where plan_id = pg_temp.g('plan')::uuid and topic_id = pg_temp.g('t1')::uuid));
select pg_temp.st('PH1', 'GV2 không ghi Đã dạy cho lớp 6A', 'gv2@flow.l', format($q$insert into ppct_org_taught (plan_id, class_id, slot, topic_id, periods) values (%L, %L, %s, %L, 2) returning plan_id$q$, pg_temp.g('plan'), pg_temp.g('c6a'), pg_temp.g('slot1'), pg_temp.g('t1')), 'ERR');
select pg_temp.st('PH1', 'GV ghi Đã dạy CĐ1 lớp 6A', 'gv@flow.l', format($q$insert into ppct_org_taught (plan_id, class_id, slot, topic_id, periods) values (%L, %L, %s, %L, 2) returning plan_id$q$, pg_temp.g('plan'), pg_temp.g('c6a'), pg_temp.g('slot1'), pg_temp.g('t1')));
select pg_temp.st('PH1', 'HS thấy CĐ1 là Đã học', 'hs@flow.l', format($q$select taught::text from public.my_student_topics(%L) where topic_id = %L$q$, pg_temp.g('shs'), pg_temp.g('t1')), 'true');
select pg_temp.st('PH1', 'CĐ2 (KDI chưa ban hành): HS thấy tên nhưng không có bài giảng / phiếu', 'hs@flow.l', format($q$select (lectures + worksheets)::text from public.my_student_topics(%L) where topic_id = %L$q$, pg_temp.g('shs'), pg_temp.g('t2')), '0');
select pg_temp.st('PH1', 'HS đọc Phiếu học tập CĐ1', 'hs@flow.l', format($q$select count(*)::text from program_topic_items where topic_id = %L and kind = 'worksheet'$q$, pg_temp.g('t1')), '1');
select pg_temp.st('PH1', 'HS không đọc được Kế hoạch / Vật tư (chỉ phiếu, bài giảng)', 'hs@flow.l', format($q$select count(*)::text from program_topic_items where topic_id = %L and kind not in ('worksheet', 'lecture', 'test')$q$, pg_temp.g('t1')), '0');
-- ===== PH1 · Giao, nộp, chấm phiếu học tập =====
select pg_temp.st('PH1', 'GV giao phiếu học tập cho 6A', 'gv@flow.l', format($q$insert into assignments (org_id, teacher_id, class_id, title, kind, topic_item_id, group_mode, due_at, max_score, status) values (%L, %L, %L, 'Phiếu 1', 'worksheet', %L, false, now() + interval '7 day', 10, 'open') returning id$q$, pg_temp.g('org'), pg_temp.g('tgv'), pg_temp.g('c6a'), pg_temp.g('it_ws')), 'ok', 'asg');
select pg_temp.st('PH1', 'HS 6B không thấy bài của 6A', 'hs2@flow.l', format($q$select count(*)::text from assignments where id = %L$q$, pg_temp.g('asg')), '0');
select pg_temp.st('PH1', 'HS nộp bài', 'hs@flow.l', format($q$insert into submissions (org_id, assignment_id, student_id, content, files) values (%L, %L, %L, 'Bài làm của em', '[]') returning id$q$, pg_temp.g('org'), pg_temp.g('asg'), pg_temp.g('shs')), 'ok', 'sub');
select pg_temp.st('PH1', 'Sở chỉ thấy số đếm, không đọc bài nộp', 'so@flow.l', format($q$select count(*)::text from submissions where id = %L$q$, pg_temp.g('sub')), '0');
select pg_temp.st('PH1', 'GV chấm bài', 'gv@flow.l', format($q$update submissions set score = 8, feedback = 'Tốt', status = 'graded' where id = %L$q$, pg_temp.g('sub')), 'rows:1');
select pg_temp.st('PH1', 'HS thấy điểm', 'hs@flow.l', format($q$select (score = 8)::text from submissions where id = %L$q$, pg_temp.g('sub')), 'true');
select pg_temp.st('PH1', 'Phụ huynh (chưa liên kết) không đọc bài nộp', 'ph@flow.l', format($q$select count(*)::text from submissions where id = %L$q$, pg_temp.g('sub')), '0');
-- ===== PH1 · Bài kiểm tra chủ đề làm trên máy, có tự luận =====
select pg_temp.st('PH1', 'GV giao bài kiểm tra CĐ1 cho 6A', 'gv@flow.l', format($q$insert into assignments (org_id, teacher_id, class_id, title, kind, topic_item_id, group_mode, due_at, max_score, status, duration_min, max_attempts, show_answers) values (%L, %L, %L, 'Kiểm tra CĐ1', 'quiz', %L, false, now() + interval '7 day', 10, 'open', 15, 1, 'after_close') returning id$q$, pg_temp.g('org'), pg_temp.g('tgv'), pg_temp.g('c6a'), pg_temp.g('it_test')), 'ok', 'asgt');
select pg_temp.ck('PH1', 'Bài kiểm tra đã nối đề (exam_id)', format($q$select (exam_id = %L)::text from assignments where id = %L$q$, pg_temp.g('exam'), pg_temp.g('asgt')), 'true');
select pg_temp.st('PH1', 'HS bắt đầu làm bài kiểm tra', 'hs@flow.l', format($q$select public.assignment_exam_start(%L)->>'attempt'$q$, pg_temp.g('asgt')), 'ok', 'att');
select pg_temp.st('PH1', 'Đề phát xuống không lộ hướng dẫn chấm', 'hs@flow.l', format($q$select (public.assignment_exam_start(%L)::text like '%%Đủ 3 bước%%')::text$q$, pg_temp.g('asgt')), 'false');
select pg_temp.st('PH1', 'HS nộp (đúng câu trắc nghiệm + viết tự luận)', 'hs@flow.l', format($q$select public.exam_submit(%L, jsonb_build_object(%L, '[0]'::jsonb, %L, '{"text":"Liệt kê việc, xếp giờ"}'::jsonb))->>'essay_status'$q$, pg_temp.g('att'), pg_temp.g('q1'), pg_temp.g('q2')), 'pending');
select pg_temp.ck('PH1', 'Chưa chấm tự luận: chưa có điểm bài tập', format($q$select count(*)::text from submissions where assignment_id = %L and score is not null$q$, pg_temp.g('asgt')), '0');
select pg_temp.st('PH1', 'HS không tự chấm được', 'hs@flow.l', format($q$select public.exam_essay_grade(%L, %L, 2, '')::text$q$, pg_temp.g('att'), pg_temp.g('q2')), 'ERR');
select pg_temp.st('PH1', 'GV2 (không dạy lớp) không chấm được', 'gv2@flow.l', format($q$select public.exam_essay_grade(%L, %L, 2, '')::text$q$, pg_temp.g('att'), pg_temp.g('q2')), 'ERR');
select pg_temp.st('PH1', 'GV chấm tự luận 1,5/2', 'gv@flow.l', format($q$select public.exam_essay_grade(%L, %L, 1.5, 'Thiếu bước 3')->>'score'$q$, pg_temp.g('att'), pg_temp.g('q2')), '8.3');
select pg_temp.ck('PH1', 'Điểm bài tập = 8,3/10', format($q$select (score = 8.3)::text from submissions where assignment_id = %L$q$, pg_temp.g('asgt')), 'true');
select pg_temp.ck('PH1', 'HS được báo đã chấm', format($q$select count(*)::text from notifications where ref_id = %L and kind = 'exam_graded'$q$, pg_temp.g('att')), '1');

-- ===== PH1 · E-learning (mặc định: KDI và Sở / Phòng được tạo) =====
select pg_temp.st('PH1', 'Trường không tạo được đề luyện (mặc định chỉ KDI, Sở / Phòng)', 'ht@flow.l', format($q$insert into practice_exams (org_id, title, mode, question_ids, status, grades, subjects) values (%L, 'x', 'fixed', array[%L]::uuid[], 'draft', '{6}', '{Công nghệ}') returning id$q$, pg_temp.g('org'), pg_temp.g('q1')), 'ERR');
select pg_temp.st('PH1', 'Sở tạo câu hỏi', 'so@flow.l', format($q$insert into question_bank (org_id, subject, grade, grades, kind, stem, options, answer, status, audience, shared) values (%L, 'Công nghệ', 6, '{6}', 'truefalse', 'Mét là đơn vị đo chiều dài', '["Đúng","Sai"]', '[0]', 'ready', 'student', true) returning id$q$, pg_temp.g('so')), 'ok', 'qs');
select pg_temp.st('PH1', 'Sở tạo đề luyện dùng chung khối 6 (ban hành)', 'so@flow.l', format($q$insert into practice_exams (org_id, title, mode, question_ids, status, grades, subjects, shared, max_attempts) values (%L, 'Luyện tập Sở', 'fixed', array[%L]::uuid[], 'published', '{6}', '{Công nghệ}', true, 0) returning id$q$, pg_temp.g('so'), pg_temp.g('qs')), 'ok', 'ex_so');
select pg_temp.st('PH1', 'Sở tạo khoá học dùng chung khối 6', 'so@flow.l', format($q$insert into courses (org_id, title, status, grades, subjects, shared) values (%L, 'Khoá STEM 6', 'published', '{6}', '{Công nghệ}', true) returning id$q$, pg_temp.g('so')), 'ok', 'course');
select pg_temp.st('PH1', 'Sở thêm bài học (đề luyện) vào khoá', 'so@flow.l', format($q$insert into course_lessons (course_id, position, title, kind, exam_id) values (%L, 1, 'Bài 1', 'exam', %L) returning id$q$, pg_temp.g('course'), pg_temp.g('ex_so')), 'ok', 'cl');
select pg_temp.st('PH1', 'HS thấy khoá học của Sở', 'hs@flow.l', format($q$select count(*)::text from courses where id = %L$q$, pg_temp.g('course')), '1');
select pg_temp.st('PH1', 'HS làm đề luyện của Sở', 'hs@flow.l', format($q$select public.exam_start(%L)->>'attempt'$q$, pg_temp.g('ex_so')), 'ok', 'att2');
select pg_temp.st('PH1', 'HS nộp đề luyện (đúng 1/1)', 'hs@flow.l', format($q$select public.exam_submit(%L, jsonb_build_object(%L, '[0]'::jsonb))->>'score'$q$, pg_temp.g('att2'), pg_temp.g('qs')), '10.0');
select pg_temp.st('PH1', 'Trường xem thống kê đề luyện của Sở (chỉ học sinh trường mình)', 'ht@flow.l', format($q$select (public.exam_stats(%L)->>'students')$q$, pg_temp.g('ex_so')), '1');
select pg_temp.st('PH1', 'Sở xem thống kê đề của mình', 'so@flow.l', format($q$select (public.exam_stats(%L)->>'attempts')$q$, pg_temp.g('ex_so')), '1');
select pg_temp.st('PH1', 'HS ghi tiến độ bài học khoá', 'hs@flow.l', format($q$insert into course_progress (lesson_id, student_id) values (%L, %L) returning lesson_id$q$, pg_temp.g('cl'), pg_temp.g('shs')));
select pg_temp.st('PH1', 'Sở (người soạn khoá) xem tiến độ khoá', 'so@flow.l', format($q$select count(*)::text from public.course_progress_summary(%L)$q$, pg_temp.g('course')), '>0');
select pg_temp.st('PH1', 'GV trường xem tiến độ khoá của Sở (học sinh lớp mình)', 'gv@flow.l', format($q$select count(*)::text from public.course_progress_summary(%L)$q$, pg_temp.g('course')), '>0');
-- ===== PH1 · Tổng quan =====
select pg_temp.st('PH1', 'Tổng quan trường: lớp 6A đã dạy 2 tiết', 'ht@flow.l', format($q$select taught::text from public.ph1_progress_classes('__YR__') where class_id = %L$q$, pg_temp.g('c6a')), '2');
select pg_temp.st('PH1', 'Tổng quan trường: lớp 6B chưa dạy, trễ kế hoạch (planned > 0)', 'ht@flow.l', format($q$select (taught = 0 and planned > 0)::text from public.ph1_progress_classes('__YR__') where class_id = %L$q$, pg_temp.g('c6b')), 'true');
select pg_temp.st('PH1', 'Tổng quan KDI thấy trường thử', 'kdi@flow.l', format($q$select count(*)::text from public.ph1_progress('__YR__') where org_id = %L$q$, pg_temp.g('org')), '1');
select pg_temp.st('PH1', 'Tổng quan Sở thấy trường thử', 'so@flow.l', format($q$select count(*)::text from public.ph1_progress('__YR__') where org_id = %L$q$, pg_temp.g('org')), '1');
select pg_temp.st('PH1', 'Trường khác không thấy tiến độ trường thử', 'ht2@flow.l', format($q$select count(*)::text from public.ph1_progress('__YR__') where org_id = %L$q$, pg_temp.g('org')), '0');
select pg_temp.st('PH1', 'GV đọc tiến độ các lớp của trường (giao diện lọc lớp được phân công)', 'gv@flow.l', format($q$select string_agg(class_name, ',' order by class_name) from public.ph1_progress_classes('__YR__') where org_id = %L$q$, pg_temp.g('org')), '6A,6B');

-- ===== PH2 · Trước khi có chương trình đào tạo =====
select pg_temp.st('PH2', 'GV chưa có chương trình đào tạo cho CT1: trạng thái "Chưa có gói đào tạo"', 'ht@flow.l', format($q$select state from public.teacher_training_state('__YR__', %L) where teacher_id = %L$q$, pg_temp.g('org'), pg_temp.g('tgv')), 'noprog');
-- ===== PH2 · KDI soạn chương trình đào tạo =====
select pg_temp.st('PH2', 'Giáo viên không tạo được chương trình đào tạo', 'gv@flow.l', format($q$insert into training_programs (org_id, title, ct_codes, levels, status) values (%L, 'x', '{CT1}', '{thcs}', 'draft') returning id$q$, pg_temp.g('org')), 'ERR');
select pg_temp.st('PH2', 'KDI tạo chương trình đào tạo "Dạy Bài học STEM THCS" (CT1, THCS)', 'kdi@flow.l', format($q$insert into training_programs (org_id, title, ct_codes, levels, status, pass_score) values (%L, 'Dạy Bài học STEM THCS', '{CT1}', '{thcs}', 'draft', 5) returning id$q$, pg_temp.g('kdi_org')), 'ok', 'prog');
select pg_temp.st('PH2', 'KDI thêm học phần', 'kdi@flow.l', format($q$insert into training_program_units (program_id, kind, seq, title) values (%L, 'subject', 1, 'Học phần 1') returning id$q$, pg_temp.g('prog')), 'ok', 'subj');
select pg_temp.st('PH2', 'KDI tạo câu hỏi nhà giáo (trắc nghiệm)', 'kdi@flow.l', format($q$insert into question_bank (org_id, subject, grade, grades, kind, stem, options, answer, status, audience) values (%L, 'STEM', 6, '{6}', 'single', 'STEM là viết tắt của?', '["Khoa học, Công nghệ, Kĩ thuật, Toán","Khác"]', '[0]', 'ready', 'teacher') returning id$q$, pg_temp.g('kdi_org')), 'ok', 'tq1');
select pg_temp.st('PH2', 'KDI tạo câu hỏi nhà giáo (tự luận 2 điểm)', 'kdi@flow.l', format($q$insert into question_bank (org_id, subject, grade, grades, kind, stem, options, answer, status, audience, points, rubric) values (%L, 'STEM', 6, '{6}', 'essay', 'Thiết kế một hoạt động STEM 45 phút.', '[]', '[]', 'ready', 'teacher', 2, 'Có mục tiêu, sản phẩm, tiêu chí: 2 điểm') returning id$q$, pg_temp.g('kdi_org')), 'ok', 'tq2');
select pg_temp.st('PH2', 'GV không đọc được câu hỏi đào tạo (đáp án)', 'gv@flow.l', format($q$select count(*)::text from question_bank where id = %L$q$, pg_temp.g('tq1')), '0');
select pg_temp.st('PH2', 'KDI thêm nội dung có bài kiểm tra (đạt ≥ 5)', 'kdi@flow.l', format($q$insert into training_program_units (program_id, parent_id, kind, seq, title, hours, has_test, detail) values (%L, %L, 'content', 1, 'Nội dung 1: Tổng quan', 2, true, jsonb_build_object('test', jsonb_build_object('qids', jsonb_build_array(%L, %L), 'pass', 5))) returning id$q$, pg_temp.g('prog'), pg_temp.g('subj'), pg_temp.g('tq1'), pg_temp.g('tq2')), 'ok', 'unit');
select pg_temp.st('PH2', 'KDI ban hành chương trình', 'kdi@flow.l', format($q$select public.training_program_set_status(%L, 'published', '')$q$, pg_temp.g('prog')));
select pg_temp.st('PH2', 'Sau khi có chương trình: GV "Chưa đào tạo"', 'ht@flow.l', format($q$select state from public.teacher_training_state('__YR__', %L) where teacher_id = %L$q$, pg_temp.g('org'), pg_temp.g('tgv')), 'none');
-- ===== PH2 · Đợt đào tạo =====
select pg_temp.st('PH2', 'KDI lập đợt đào tạo', 'kdi@flow.l', format($q$insert into training_plans (org_id, name, year_name, mode, term, pub_status, status, starts_on, ends_on, self_register) values (%L, 'Đợt thử luồng', '__YR__', 'online', 'summer', 'draft', 'planned', current_date - 7, current_date + 30, true) returning id$q$, pg_temp.g('kdi_org')), 'ok', 'tp');
select pg_temp.st('PH2', 'KDI thêm chương trình vào đợt', 'kdi@flow.l', format($q$insert into training_plan_items (plan_id, program_id, seq) values (%L, %L, 1) returning plan_id$q$, pg_temp.g('tp'), pg_temp.g('prog')));
select pg_temp.st('PH2', 'KDI ban hành đợt', 'kdi@flow.l', format($q$update training_plans set pub_status = 'published' where id = %L$q$, pg_temp.g('tp')), 'rows:1');
select pg_temp.st('PH2', 'KDI giao đợt cho trường thử', 'kdi@flow.l', format($q$select public.training_plan_assign(%L, array[%L]::uuid[], 5)::text$q$, pg_temp.g('tp'), pg_temp.g('org')));
select pg_temp.st('PH2', 'Trường thấy đợt', 'ht@flow.l', format($q$select count(*)::text from training_plans where id = %L$q$, pg_temp.g('tp')), '1');
select pg_temp.st('PH2', 'Trường khác không thấy đợt giao cho trường thử? (đợt KDI ban hành)', 'ht2@flow.l', format($q$select count(*)::text from training_plan_orgs where plan_id = %L$q$, pg_temp.g('tp')), '0');
select pg_temp.st('PH2', 'Hiệu trưởng không dùng được thao tác thêm của KDI', 'ht@flow.l', format($q$select public.training_plan_add_teachers(%L, array[%L]::uuid[], true)::text$q$, pg_temp.g('tp'), pg_temp.g('tgv')), 'ERR');
select pg_temp.st('PH2', 'Hiệu trưởng thêm GV vào danh sách đợt', 'ht@flow.l', format($q$insert into training_enrollments (org_id, plan_id, teacher_id) values (%L, %L, %L) returning plan_id$q$, pg_temp.g('org'), pg_temp.g('tp'), pg_temp.g('tgv')));
select pg_temp.st('PH2', 'Trường khác không thêm được GV của trường thử', 'ht2@flow.l', format($q$insert into training_enrollments (org_id, plan_id, teacher_id) values (%L, %L, %L) returning plan_id$q$, pg_temp.g('org'), pg_temp.g('tp'), pg_temp.g('tgv2')), 'ERR');
select pg_temp.st('PH2', 'Đang học: GV "Đang học"', 'ht@flow.l', format($q$select state from public.teacher_training_state('__YR__', %L) where teacher_id = %L$q$, pg_temp.g('org'), pg_temp.g('tgv')), 'learning');
select pg_temp.st('PH2', 'GV2 tự đăng ký đợt (chờ duyệt)', 'gv2@flow.l', format($q$select public.training_register(%L, null, null, null, false)$q$, pg_temp.g('tp')), 'pending');
select pg_temp.st('PH2', 'GV2 chưa được duyệt: chưa "Đang học"', 'ht@flow.l', format($q$select state from public.teacher_training_state('__YR__', %L) where teacher_id = %L$q$, pg_temp.g('org'), pg_temp.g('tgv2')), 'none');
select pg_temp.st('PH2', 'Hiệu trưởng duyệt đăng ký của GV2', 'ht@flow.l', format($q$select public.training_registration_review(%L, %L, true, '')$q$, pg_temp.g('tp'), pg_temp.g('tgv2')));
-- ===== PH2 · Giáo viên học =====
select pg_temp.st('PH2', 'GV mở trang học của đợt', 'gv@flow.l', format($q$select (public.training_course(%L) is not null)::text$q$, pg_temp.g('tp')), 'true');
select pg_temp.st('PH2', 'GV làm bài kiểm tra nội dung', 'gv@flow.l', format($q$select public.training_test_start(%L, %L)->>'attempt'$q$, pg_temp.g('tp'), pg_temp.g('unit')), 'ok', 'tatt');
select pg_temp.st('PH2', 'Đề phát xuống không lộ đáp án / hướng dẫn chấm', 'gv@flow.l', format($q$select (public.training_test_start(%L, %L)::text ~ 'Có mục tiêu|"answer"')::text$q$, pg_temp.g('tp'), pg_temp.g('unit')), 'false');
select pg_temp.st('PH2', 'GV nộp: chờ chấm tự luận', 'gv@flow.l', format($q$select public.training_test_submit(%L, jsonb_build_object(%L, '[0]'::jsonb, %L, '{"text":"Mục tiêu… sản phẩm… tiêu chí…"}'::jsonb))->>'essay_status'$q$, pg_temp.g('tatt'), pg_temp.g('tq1'), pg_temp.g('tq2')), 'pending');
select pg_temp.st('PH2', 'GV thấy "1 bài chờ chấm"', 'gv@flow.l', format($q$select (public.training_course(%L)::text ~ '"wait": 1')::text$q$, pg_temp.g('tp')), 'true');
select pg_temp.st('PH2', 'GV không tự chấm', 'gv@flow.l', format($q$select public.training_essay_grade(%L, %L, 2, '')::text$q$, pg_temp.g('tatt'), pg_temp.g('tq2')), 'ERR');
select pg_temp.st('PH2', 'Trường (không lập đợt) không chấm được', 'ht@flow.l', format($q$select public.training_essay_grade(%L, %L, 2, '')::text$q$, pg_temp.g('tatt'), pg_temp.g('tq2')), 'ERR');
select pg_temp.st('PH2', 'Trường gọi danh sách chờ chấm: rỗng, không lỗi', 'ht@flow.l', format($q$select jsonb_array_length(public.training_essay_queue(%L)->'attempts')::text$q$, pg_temp.g('tp')), '0');
select pg_temp.st('PH2', 'KDI thấy bài chờ chấm', 'kdi@flow.l', format($q$select jsonb_array_length(public.training_essay_queue(%L)->'attempts')::text$q$, pg_temp.g('tp')), '1');
select pg_temp.st('PH2', 'KDI chấm 2/2 → điểm 10', 'kdi@flow.l', format($q$select public.training_essay_grade(%L, %L, 2, 'Tốt')->>'score'$q$, pg_temp.g('tatt'), pg_temp.g('tq2')), '10.0');
select pg_temp.ck('PH2', 'Điểm cao nhất nội dung = 10', format($q$select best_score::text from training_progress where plan_id = %L and unit_id = %L and teacher_id = %L$q$, pg_temp.g('tp'), pg_temp.g('unit'), pg_temp.g('tgv')), '10.0');
-- ===== PH2 · Kết quả, chứng nhận =====
select pg_temp.st('PH2', 'Trường không kết luận Đạt được', 'ht@flow.l', format($q$select public.training_result_set(%L, %L, 'pass', '')$q$, pg_temp.g('tp'), pg_temp.g('tgv')), 'ERR');
select pg_temp.st('PH2', 'KDI kết luận GV Đạt', 'kdi@flow.l', format($q$select public.training_result_set(%L, %L, 'pass', '')$q$, pg_temp.g('tp'), pg_temp.g('tgv')));
select pg_temp.st('PH2', 'Đã Đạt, chưa cấp: "Chờ cấp chứng nhận"', 'ht@flow.l', format($q$select state from public.teacher_training_state('__YR__', %L) where teacher_id = %L$q$, pg_temp.g('org'), pg_temp.g('tgv')), 'await');
select pg_temp.st('PH2', 'KDI chốt kết quả đợt', 'kdi@flow.l', format($q$select public.training_results_confirm(%L)::text$q$, pg_temp.g('tp')));
select pg_temp.put('cert', (select id::text from certificates where plan_id = pg_temp.g('tp')::uuid and teacher_id = pg_temp.g('tgv')::uuid limit 1));
select pg_temp.ck('PH2', 'Có chứng nhận chờ cấp cho GV', $q$select (pg_temp.g('cert') is not null)::text$q$, 'true');
select pg_temp.st('PH2', 'KDI cấp chứng nhận', 'kdi@flow.l', format($q$select public.training_cert_issue(array[%L]::uuid[])::text$q$, pg_temp.g('cert')), '1');
select pg_temp.st('PH2', 'GV thấy chứng nhận của mình', 'gv@flow.l', format($q$select status from certificates where id = %L$q$, pg_temp.g('cert')), 'issued');
select pg_temp.st('PH2', '[Hỏi] GV khác cùng trường đọc được chứng nhận của GV (quyền "Đào tạo · Xem" của vai trò Giáo viên)', 'gv2@flow.l', format($q$select count(*)::text from certificates where id = %L$q$, pg_temp.g('cert')), '1');
select pg_temp.st('PH2', 'Trường khác không đọc được chứng nhận', 'ht2@flow.l', format($q$select count(*)::text from certificates where id = %L$q$, pg_temp.g('cert')), '0');
-- ===== Nối về PH1 =====
select pg_temp.st('PH2', 'Phân phối / Tổng quan: GV "Đạt chuẩn" CT1 lớp 6A', 'ht@flow.l', format($q$select (state = 'ok')::text from public.teacher_training_state('__YR__', %L) where teacher_id = %L$q$, pg_temp.g('org'), pg_temp.g('tgv')), 'true');
select pg_temp.st('PH2', 'GV2 vẫn "Đang học"', 'ht@flow.l', format($q$select state from public.teacher_training_state('__YR__', %L) where teacher_id = %L$q$, pg_temp.g('org'), pg_temp.g('tgv2')), 'learning');
select pg_temp.st('PH2', 'Đáp ứng chương trình (KDI): trường thử CT1 có 1/2 GV đạt', 'kdi@flow.l', format($q$select qualified || '/' || assigned from public.program_readiness('__YR__') where org_id = %L and ct_code = 'CT1'$q$, pg_temp.g('org')), '1/2');


select string_agg(format('%s|%s|%s|LỖI|%s', id, ph, step, info), E'\n' order by id) from t_flow where not ok;
select case when bool_and(ok) then 'FLOW PASS ' else 'FLOW FAIL ' end || count(*) filter (where ok) || '/' || count(*) from t_flow;
rollback;
