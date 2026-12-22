import { useSource } from '../../components/SourceSwitch'
import { useUnitName } from '../../components/OrgScope'

/** Công tắc nguồn của Khoá học, Đề luyện, Ngân hàng câu hỏi (16/12, ngân hàng thêm 22/12): đơn vị mình | nơi khác | tất cả;
 *  mặc định Tất cả vì phần lớn nội dung là của KDI. Đơn vị không đọc được tên (ngoài cây Sở › Trường) = KDI */
export function useElSource<T extends { org_id: string }>(orgId: string | null, isSchool: boolean, kdi: boolean) {
  const unitName = useUnitName()
  return useSource<T>(x => kdi ? unitName(x.org_id) === 'KDI' : x.org_id === orgId, { init: 'all', mine: kdi ? 'Của KDI' : isSchool ? 'Của trường' : 'Của đơn vị', shared: isSchool && !kdi ? 'Kho chung' : 'Đơn vị khác' })
}
