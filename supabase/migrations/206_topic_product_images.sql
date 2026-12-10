-- 206: Ảnh sản phẩm của chủ đề (chốt 10/12/2026).
-- • program_topics.product_images: tối đa 6 đường dẫn tệp trong kho riêng tư "learning-files" (058), thư mục <đơn vị KDI>/topic-products/.
--   Ảnh đầu là ảnh đại diện. KDI thêm / xoá / đổi thứ tự ngay, không cần ban hành lại (ảnh minh hoạ, không phải nội dung dạy).
-- • Quyền xem ảnh như nội dung chủ đề (201): KDI tất cả; nhân sự trường, Sở / Phòng chỉ chủ đề thuộc gói đang dùng.

alter table program_topics add column if not exists product_images text[] not null default '{}';
alter table program_topics drop constraint if exists program_topics_product_images_chk;
alter table program_topics add constraint program_topics_product_images_chk check (coalesce(array_length(product_images, 1), 0) <= 6);
comment on column program_topics.product_images is '206: ảnh sản phẩm (đường dẫn trong learning-files), tối đa 6, ảnh đầu là đại diện';

create or replace function public.learning_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (public.is_staff() and public.learning_file_org(p_name) in (select public.my_org_tree()))
    or (public.is_student() and public.learning_file_org(p_name) = public.my_org_id())
    or exists (select 1 from library_items i where i.kind = 'material' and i.status = 'published' and i.content->>'path' = p_name
                and (public.library_visible(i.id)
                     or (public.is_student() and (i.scope = 'public'
                          or (i.scope = 'children' and i.owner_org_id in (select public.my_ancestor_orgs()))
                          or (i.scope = 'selected' and exists (select 1 from library_targets t where t.item_id = i.id and t.org_id in (select public.my_scope_orgs())))))))
    or exists (select 1 from library_item_versions v join library_items i on i.id = v.item_id
                where v.content->>'path' = p_name and public.library_visible(i.id))
    or exists (select 1 from course_lessons l where l.path = p_name and public.course_visible(l.course_id))
    or exists (select 1 from course_lessons l join library_items i on i.id = l.library_item_id
                where i.content->>'path' = p_name and i.status = 'published' and public.course_visible(l.course_id))
    -- 106: tài liệu tập huấn (nội dung của chương trình tập huấn đã phát hành), chỉ nhân sự (giáo viên, cán bộ)
    or (public.is_staff() and exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                where p.status = 'published' and u.detail->'docs' @> jsonb_build_array(jsonb_build_object('file', p_name))))
    -- 164: tệp nội dung chủ đề của khung chương trình KDI; 184: nhân sự trường chỉ tải chủ đề thuộc gói đang dùng
    or (public.is_staff() and exists (select 1 from program_topic_items x where x.file_path = p_name) and public.topic_file_allowed(p_name))
    -- 206: ảnh sản phẩm của chủ đề, cùng quyền với nội dung chủ đề (201: KDI tất cả; trường, Sở chủ đề thuộc gói đang dùng)
    or (public.is_staff() and exists (select 1 from program_topics t where p_name = any(t.product_images) and public.topic_content_allowed(t.id))), false)
$$;

notify pgrst, 'reload schema';
