# 11. Spec cấp độ (rank), mã định danh, tuyển dụng và vi phạm của gia sư

> Trạng thái: chủ dự án chốt ngày 2026-12-01, thay toàn bộ bản nháp trước (13 rank, lên rank sau mỗi 25 buổi tốt). Làm theo 5 giai đoạn S1–S5 ở mục 9; **S1 xong** (mục 10). Nút Vào lớp / Bắt đầu / Kết thúc của gia sư và giờ hủy buổi (PR #109) là dữ liệu gốc để phát hiện bắt đầu muộn, kết thúc sớm.
>
> Thuật ngữ chuẩn nằm trong [GLOSSARY.md](../GLOSSARY.md). Mỗi tính năng mới ghi ba ý: **là gì**, **vì sao**, **người dùng được gì**.

## 1. Cấp độ (rank) và tiền công theo giờ

| Cấp độ | Mã | Tiền công |
| --- | --- | --- |
| Cơ bản | `C` | 50.000 VND / giờ |
| Tiêu chuẩn | `TC` | 70.000 VND / giờ |
| Tiên tiến | `TT` | 85.000 VND / giờ |

- Tiền công một buổi = đơn giá × số giờ **theo lịch** (`endTime − startTime`), không theo giờ bấm Bắt đầu / Kết thúc.
- Đơn giá mới áp dụng **từ tháng sau**, không tính lại các tháng trước.
- Mọi gia sư hiện có bắt đầu ở `C`. Admin nâng tay được (và qua hàng chờ lên rank, mục 6). Rank không bao giờ giảm.
- Đơn giá Admin gõ ở "Đề xuất gia sư" (tự điền theo rank của gia sư, sửa được) là **giá riêng của lớp đó**: giữ nguyên khi rank đổi. Lớp không có giá riêng theo rank (đổi rank thì từ tháng sau). Bỏ đơn giá học thử riêng của Admin: buổi học thử trả theo rank × giờ, ghi "Phí học thử".

## 2. Mã định danh

- Gia sư: `GS.<C|TC|TT>.<YY><XXX>`; `YY` = 2 số cuối năm được nhận (hoặc năm được xác minh với gia sư cũ), `XXX` = 3 số ngẫu nhiên 000–999. Lên rank chỉ đổi tiền tố, 5 chữ số giữ nguyên; lưu lịch sử mã.
- Học sinh: `HS.<YY><XXX>`, `YY` = năm tạo hồ sơ.
- Ràng buộc UNIQUE trong database, sinh ngẫu nhiên có thử lại; điền cho dữ liệu cũ và dữ liệu mẫu. Hết 1000 mã của một năm → báo lỗi rõ ràng.

## 3. Trang trả công

Mỗi dòng là một lớp: Tên lớp, Loại (Chính thức / Phí học thử), gia sư (Mã GS + cấp độ), số buổi + tổng giờ, đơn giá (VND / giờ), tổng tiền công, doanh thu (học phí phát sinh = hóa đơn đã phát hành; thực thu = tiền đã nhận), phần của trung tâm = thực thu − tiền công. Admin không còn gõ tiền công từng lớp.

## 4. Tuyển dụng

1. Gia sư gửi hồ sơ + CV (loại minh chứng mới `CV`, PDF hoặc ảnh) + minh chứng.
2. Admin duyệt vòng CV.
3. Một email mời **phỏng vấn và dạy thử**: ngày giờ phỏng vấn, ngày giờ dạy thử, địa điểm (mặc định địa chỉ trung tâm, hoặc link online), môn dạy thử, ghi chú.
4. Admin ghi kết quả phỏng vấn và kết quả dạy thử riêng (Đạt / Không đạt + ghi chú).
5. Nhận (rank `C`, sinh mã) hoặc từ chối (email từ chối).

Gia sư đã `VERIFIED` coi như đã nhận (`C` + mã). Gia sư đã nhận có thêm menu "Nội quy & Quy định" và "Vi phạm của tôi".

## 5. Vi phạm

**Tự phát hiện**: bắt đầu muộn từ 15 phút; kết thúc sớm; không ghi nội dung buổi trong 24 giờ sau buổi; bài tập chưa chấm 7 ngày sau hạn nộp; xin nghỉ / hủy buổi dưới 3 giờ trước giờ học.

**Ghi tay** (Giáo vụ hoặc Admin): thái độ / đạo đức, bỏ lớp, nghỉ việc, tự ý nghỉ dạy (nghỉ không phép). Chỉ Admin chấp nhận / bác giải trình của gia sư.

Đếm **cộng dồn mọi thời gian, theo từng loại vi phạm**:

| Loại | Lần 1 | Lần 2 | Lần 3 | Lần 4 |
| --- | --- | --- | --- | --- |
| Nhẹ | Cảnh cáo, 0 VND (vẫn ghi là vi phạm) | 25.000 VND | 25.000 VND | Cho thôi việc |
| Nghỉ có xin phép (≥ 3 giờ trước), tối đa 3 lần / tháng, đặt lại mỗi tháng | 0 VND | 50.000 VND | 100.000 VND | Lần thứ 4 trong tháng = nghỉ không phép |
| Nghỉ không phép (nặng) | 200.000 VND | 400.000 VND | Cho thôi việc | |
| Nặng khác | Ghi là nặng, Admin quyết định cho thôi việc | | | |

- Tiền phạt trừ vào lương **của tháng đó** khi Admin bác giải trình hoặc quá 3 ngày không có giải trình.
- Chạm mức cho thôi việc → cảnh báo nổi bật; Admin xác nhận vô hiệu hóa và chuyển các lớp đang mở (BR-CL-08); không bao giờ tự động.

## 6. Hàng chờ lên rank

Tự xét đủ điều kiện, Admin duyệt:

- Thâm niên 3 tháng cho `C → TC`, 4 tháng cho `TC → TT`, tính từ lần đổi rank trước (hoặc ngày nhận).
- Điểm đánh giá trung bình ≥ 4,5 với ít nhất 5 đánh giá đã duyệt trong khoảng đó.
- 0 vi phạm trong khoảng đó (vi phạm có giải trình được Admin chấp nhận không tính).
- Trách nhiệm: mọi buổi trong khoảng đó có điểm danh, nội dung buổi và bài tập đã chấm.

Duyệt → rank + 1, đổi tiền tố mã, đơn giá mới từ tháng sau.

## 7. Đánh giá

Giữ đánh giá có duyệt như hiện nay, cho phép **chỉ chấm sao**: nhận xét không bắt buộc (ví dụ 5 sao, không nhận xét).

## 8. Màn Admin, liên hệ, tìm kiếm, quyền riêng tư

- "Xem thông tin" = trang `/admin/tutors/[id]`, **chỉ xem**, có nút "Lên rank" và "Vô hiệu hóa": thông tin cá nhân, Mã GS, cấp độ, minh chứng và tệp, môn, khu vực, giờ rảnh, lớp đang dạy, đánh giá, lịch sử duyệt, vi phạm, tài khoản ngân hàng **che số** (••••1234).
- Trang Người dùng: cột "Mã định danh" (GS… cho gia sư, HS… cho học sinh, — với vai trò khác) và "Xem thông tin" theo vai trò (học sinh: mã, tên, ngày sinh, SĐT, email, tỉnh, trường, khối, phụ huynh liên kết, lớp, ghi chú; phụ huynh: tên, SĐT, email, tỉnh, con liên kết, trạng thái tài khoản; Giáo vụ / Admin: tài khoản, SĐT, email, tỉnh, vai trò, trạng thái). Giáo vụ dùng được "Xem thông tin" nhưng không bao giờ thấy tiền công hay ngân hàng.
- Số điện thoại **bắt buộc** với gia sư và phụ huynh, không bắt buộc với học sinh, Giáo vụ, Admin; tỉnh / thành **bắt buộc** với gia sư, không bắt buộc với người khác. Số điện thoại = số di động Việt Nam, 10 chữ số.
- Ô tìm kiếm các danh sách của Admin: tìm ở server, chờ 300 ms sau phím cuối, đặt góc trên bên phải **ngoài bảng**, cùng hàng với bộ lọc (bộ lọc bên trái).
- API cho gia sư không còn trả liên hệ của gia đình (email học sinh, SĐT / email phụ huynh, `payerContact`, ghi chú): chỉ Admin / Giáo vụ.
- Toàn app: tiền hiển thị "50.000 VND" (giao diện, email hóa đơn, biểu đồ, thẻ VietQR); một ô nhập tiền chung chèn dấu chấm khi gõ, hiện "VND", gửi số nguyên sạch, dùng cho **mọi** ô nhập tiền. Gọi "Gia sư" thay "Giáo viên" ở giao diện, email, tài liệu, GLOSSARY; giữ "Giáo vụ" (STAFF) và loại hồ sơ "Giáo viên đang dạy ở trường".

## 9. Kế hoạch giai đoạn

| Giai đoạn | Nội dung |
| --- | --- |
| **S1** (xong) | Sửa "Tải tệp"; định dạng tiền + `CurrencyInput`; đổi "Giáo viên" → "Gia sư"; SĐT + tỉnh / thành; tìm kiếm và cột mới ở các danh sách Admin; bỏ liên hệ gia đình khỏi API của gia sư; tài liệu này |
| S2 | Rank `C` / `TC` / `TT` và tiền công theo giờ; mã `GS` / `HS` (lịch sử mã, điền dữ liệu cũ); giá riêng của lớp ở "Đề xuất gia sư", bỏ đơn giá học thử riêng; trang trả công mới (doanh thu, phần trung tâm); cột "Mã định danh"; "Xem thông tin" gia sư (`/admin/tutors/[id]`) và các vai trò khác, nút "Lên rank" tay |
| S3 | Tuyển dụng: minh chứng `CV`, vòng CV, email mời phỏng vấn + dạy thử, kết quả hai vòng, nhận / từ chối; menu "Nội quy & Quy định"; đánh giá chỉ chấm sao |
| S4 | Vi phạm: tự phát hiện, ghi tay, giải trình, mức phạt và trừ lương tháng đó, cảnh báo cho thôi việc; menu "Vi phạm của tôi" |
| S5 | Hàng chờ lên rank tự xét điều kiện, Admin duyệt; nút "Lên rank" ở "Xem thông tin" dùng hàng chờ |

## 10. S1: các tính năng đã làm

### 10.1 Sửa nút "Tải tệp" minh chứng

- **Là gì**: nút "Tải tệp" ở màn Duyệt gia sư tải đúng tệp, đúng tên. Gateway cho trình duyệt đọc header `content-disposition` (CORS `exposedHeaders`); `downloadFile` gắn thẻ `<a>` vào trang trước khi bấm rồi gỡ và thu hồi URL. Test mới tải một tệp nhị phân qua gateway và so từng byte.
- **Vì sao**: trước đây tên tệp không đọc được qua CORS và một số trình duyệt không mở tải xuống từ thẻ `<a>` chưa gắn vào trang.
- **Người dùng được gì**: Admin / Giáo vụ mở được bằng cấp, chứng chỉ của gia sư khi duyệt.

### 10.2 Tiền "50.000 VND" và ô nhập tiền chung

- **Là gì**: `formatMoney` / `<Money/>` hiện "1.500.000 VND" ở mọi màn, email hóa đơn và thẻ VietQR; `CurrencyInput` chèn dấu chấm khi gõ, hiện "VND" trong ô, gửi số nguyên sạch; dùng ở bảng học phí, học phí lớp, ghi nhận thanh toán, trả công, ngân sách yêu cầu học, đơn giá ở "Đề xuất gia sư", học phí gợi ý của gia sư, bộ lọc học phí.
- **Vì sao**: "₫" và "đ" lẫn lộn, số dài khó đọc khi gõ.
- **Người dùng được gì**: một cách viết tiền duy nhất, gõ số tiền không nhầm số 0.

### 10.3 "Gia sư" thay "Giáo viên"

- **Là gì**: giao diện, email mời và tài liệu gọi người dạy là "gia sư"; giữ "Giáo vụ" và loại hồ sơ "Giáo viên đang dạy ở trường".
- **Vì sao**: mô hình trung tâm gia sư; tránh nhầm với giáo viên ở trường.
- **Người dùng được gì**: một tên gọi thống nhất.

### 10.4 Số điện thoại và tỉnh / thành

- **Là gì**: gia sư khai SĐT + tỉnh / thành trong hồ sơ (bắt buộc để gửi duyệt); phụ huynh khai SĐT (bắt buộc) và tỉnh (không bắt buộc) ở trang Gia đình; học sinh có SĐT, tỉnh không bắt buộc (Giáo vụ / Admin nhập); Giáo vụ và Admin tự điền ở menu "Thông tin liên hệ" (`PATCH /users/me`). Mọi SĐT là số di động Việt Nam 10 chữ số (`VnPhone` trong `@tms/contracts`: bỏ dấu cách, chấm, gạch; `+84` → `0`). identity-service giữ một bản sao trên tài khoản qua `TutorContactChanged` (tutor-service) và `FamilyContactChanged` (student-service), cả hai được phát bù cho dữ liệu cũ trong migration.
- **Vì sao**: trung tâm cần gọi được gia sư và gia đình, lọc theo địa bàn.
- **Người dùng được gì**: danh sách của Admin có Họ và tên, SĐT, Tỉnh/thành cho mọi người dùng.

### 10.5 Danh sách Admin: tìm kiếm và cột mới

- **Là gì**: ô tìm kiếm ở server (chờ 300 ms) góc trên bên phải, cùng hàng với bộ lọc: trang Gia sư và Người dùng tìm theo tên, SĐT, tỉnh (không dấu cũng được), email (`GET /users?q=`), thêm cột Họ và tên, Số điện thoại, Tỉnh/thành trước Email; Duyệt gia sư tìm theo tên, SĐT, tỉnh (`GET /tutors?q=`) và email (tài khoản khớp `GET /users?q=` được gửi kèm `orIds`), email của từng dòng lấy đúng theo các dòng đang hiện (`GET /users?ids=`), cột Gia sư → Số điện thoại → Loại → Trạng thái → Email → Gửi lúc → Mục chờ duyệt; Yêu cầu học tìm theo tên học sinh, môn (`GET /learning-requests?q=`), cột Số điện thoại cạnh Học sinh (học sinh không có SĐT thì lấy SĐT phụ huynh chính, `GET /students/contacts`, mỗi lần tối đa 100 học sinh; không tải được thì trang báo).
- **Vì sao**: danh sách dài, trước chỉ lọc theo trạng thái.
- **Người dùng được gì**: tìm một người trong vài phím, gọi ngay từ bảng.

### 10.6 Gia sư không còn nhận liên hệ của gia đình

- **Là gì**: API học sinh cho gia sư (`relation = 'tutor'`) bỏ email học sinh, SĐT / email phụ huynh, `payerContact`, ghi chú; giữ loại người thanh toán. Gia sư sửa liên hệ phụ huynh (`PATCH /parents/{id}`) cũng không nhận lại SĐT / email. Chỉ Admin / Giáo vụ nhận đủ. Form của gia sư không gửi các trường đó nữa.
- **Vì sao**: trung tâm là đầu mối liên lạc với gia đình (docs/08 G11).
- **Người dùng được gì**: gia đình yên tâm thông tin liên hệ không đi ra ngoài trung tâm.
