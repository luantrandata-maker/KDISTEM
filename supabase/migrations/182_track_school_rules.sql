-- 182. Thiết lập cho trường theo loại chương trình (Phân hệ 1, 03/12/2026)
--  Thay hai ô bật / tắt cũ bằng các thiết lập rõ hơn; KDI đặt cho từng loại trong form Loại chương trình:
--    pick_mode       trường chọn nội dung: 'all' học đủ (không bỏ được) · 'module' tick cả học phần · 'topic' tick từng chủ đề (trong học phần)
--    min_per_module  khi pick_mode = 'topic': mỗi học phần đã chọn phải có ít nhất N chủ đề (null = không giới hạn)
--    min_total       số chủ đề tối thiểu cả năm của loại này (null = không giới hạn)
--    order_mode      thứ tự chủ đề khi xếp PPCT: 'fixed' giữ thứ tự KDI · 'in_module' trường đổi trong học phần · 'free' đổi tự do
--    week_mode       xếp tuần: 'school' trường tự xếp tuần · 'kdi' theo tuần KDI xếp (trường chỉ xem)
--  Hai cột cũ giữ lại và đồng bộ theo cột mới (các màn khác còn đọc): school_pick_topics = (pick_mode = 'topic'),
--  school_arrange_ppct = (week_mode = 'school').
--  Bỏ quy tắc cũ "không trường nào được đổi thứ tự chủ đề" (147): nay theo order_mode của từng loại.
-- Cần chạy sau 181.

alter table stem_tracks
  add column if not exists pick_mode text,
  add column if not exists min_per_module integer,
  add column if not exists min_total integer,
  add column if not exists order_mode text not null default 'fixed',
  add column if not exists week_mode text;

-- Chuyển dữ liệu cũ: đang cho chọn chủ đề → 'topic', còn lại → 'module' (như cách màn Phân phối đang chạy)
update stem_tracks set pick_mode = case when school_pick_topics then 'topic' else 'module' end where pick_mode is null;
update stem_tracks set week_mode = case when school_arrange_ppct then 'school' else 'kdi' end where week_mode is null;
alter table stem_tracks alter column pick_mode set default 'module', alter column pick_mode set not null;
alter table stem_tracks alter column week_mode set default 'school', alter column week_mode set not null;

alter table stem_tracks drop constraint if exists stem_tracks_pick_mode_check;
alter table stem_tracks add constraint stem_tracks_pick_mode_check check (pick_mode in ('all', 'module', 'topic'));
alter table stem_tracks drop constraint if exists stem_tracks_order_mode_check;
alter table stem_tracks add constraint stem_tracks_order_mode_check check (order_mode in ('fixed', 'in_module', 'free'));
alter table stem_tracks drop constraint if exists stem_tracks_week_mode_check;
alter table stem_tracks add constraint stem_tracks_week_mode_check check (week_mode in ('school', 'kdi'));
alter table stem_tracks drop constraint if exists stem_tracks_min_check;
alter table stem_tracks add constraint stem_tracks_min_check check ((min_per_module is null or min_per_module between 1 and 50) and (min_total is null or min_total between 1 and 500));

-- Đồng bộ hai cột cũ mỗi khi lưu
create or replace function public.stem_tracks_school_sync() returns trigger
language plpgsql set search_path = public as $$
begin
  new.school_pick_topics := new.pick_mode = 'topic';
  new.school_arrange_ppct := new.week_mode = 'school';
  return new;
end $$;
drop trigger if exists stem_tracks_school_sync on stem_tracks;
create trigger stem_tracks_school_sync before insert or update on stem_tracks for each row execute function public.stem_tracks_school_sync();

notify pgrst, 'reload schema';
