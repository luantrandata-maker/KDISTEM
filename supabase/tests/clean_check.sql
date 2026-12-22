-- Kiểm tra CSDL dựng KHÔNG bật cờ app.seed_demo (như production) không chứa dữ liệu mẫu.
-- Chỉ được phép có danh mục hệ thống ở các bảng dưới đây; bảng nào khác có dữ liệu → FAIL.
-- Thêm bảng danh mục mới thì bổ sung vào danh sách cho phép, kèm lý do.
do $$
declare
  allowed text[] := array[
    'approval_bypass',      -- loại hồ sơ đang tạm tắt duyệt (068)
    'ai_settings',          -- cấu hình trợ lý AI mặc định (052, một dòng, tắt)
    'audit_log',            -- nhật ký do chính migration ghi khi cập nhật danh mục gói
    'competencies',         -- khung năng lực HS/GV (042)
    'integrations',         -- danh mục kết nối tích hợp (K12Online, VNeID, email, Zalo, Excel)
    'lesson_templates',     -- mẫu giáo án hệ thống của KDI: 5512, STEM 5E, dự án STEM (060)
    'organizations',        -- chỉ đơn vị cung cấp KDI Education (kiểm tra riêng bên dưới)
    'role_permissions',     -- ma trận quyền mặc định
    'rubrics',              -- mẫu tiêu chí đánh giá hệ thống (041)
    'roles',                -- vai trò hệ thống
    'security_settings',    -- cấu hình bảo mật mặc định
    'topic_review_settings', -- thiết lập duyệt học liệu (198, một dòng, tắt)
    'kdi_positions',        -- 3 chức vụ KDI tạo sẵn (199)
    'ppct_review_settings', -- thiết lập duyệt phân phối (200, một dòng mặc định: BGH duyệt)
    'external_cert_settings', -- thiết lập chứng chỉ ngoài (245, một dòng mặc định: KDI không xác nhận thêm)
    'competency_settings', -- cách tính năng lực nhà giáo (249, một dòng mặc định: Đạt từ 80% tiêu chí)
    'elearning_settings',   -- quyền tạo, duyệt khoá học / đề luyện (226, một dòng mặc định: KDI và Sở tạo, BGH duyệt)
    'service_modules',      -- danh mục phân hệ PH1–PH5
    'service_plans',        -- danh mục gói dịch vụ
    'service_plans_legacy', -- bản ghi gói cũ trước 033
    'stem_tracks',          -- danh mục loại chương trình CT1–CT4 (062, 147: 4 dòng cố định)
    'material_groups',      -- danh mục nhóm vật tư mặc định Nhóm 1–3 của KDI (147)
    'program_modules',      -- danh mục học phần của khung chương trình KDI theo file bộ phận chương trình (147)
    'program_topics',       -- 10 chủ đề mẫu / khối của Bài học STEM, tên tạm để KDI sửa (148)
    'program_packages',     -- Gói STEM 1T–4T của KDI (148)
    'program_package_items', 'package_contents', 'program_package_history', 'program_package_versions', 'program_package_topic_slots',-- học phần của từng gói theo loại chương trình, khối (148)
    'subjects',             -- danh mục môn học hệ thống của KDI (064)
    'edu_levels',           -- danh mục cấp học & khối (065)
    'dist_tiers',           -- danh mục mức độ của bản phân phối (078)
    'dist_cls_levels',      -- cấp phân loại bản phân phối: Cấp học › Khối lớp › Mức độ (082)
    'dist_nodes',           -- cây phân loại dựng từ danh mục cấp học, khối, mức độ (082)
    'training_cls_levels',  -- cấp phân loại kế hoạch tập huấn: Cấp học › Cấp độ (101)
    'training_nodes',       -- cây phân loại kế hoạch tập huấn dựng từ danh mục cấp học (101)
    'certificate_templates' -- mẫu chứng chỉ tập huấn chuẩn của KDI (087, một dòng mặc định)
  ];
  r record; n bigint; bad text := '';
begin
  for r in select tablename from pg_tables where schemaname = 'public' order by tablename loop
    execute format('select count(*) from public.%I', r.tablename) into n;
    if n > 0 and not r.tablename = any(allowed) then bad := bad || format(' %s(%s)', r.tablename, n); end if;
  end loop;
  if exists (select 1 from organizations where type <> 'provider') then
    bad := bad || ' organizations(có đơn vị không phải provider)';
  end if;
  if bad <> '' then raise exception 'CLEAN FAIL: có dữ liệu mẫu trong CSDL production:%', bad; end if;
  raise notice 'CLEAN PASS';
end $$;
