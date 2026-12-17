-- 233: Vai trò "QTV CNTT" hiện tên "Quản trị trường" ở mọi trường (chốt 17/12/2026). Chỉ đổi tên hiển thị; khoá it_admin và quyền giữ nguyên.
update roles set name = 'Quản trị trường' where key = 'it_admin' and org_id is null and name = 'QTV CNTT';
