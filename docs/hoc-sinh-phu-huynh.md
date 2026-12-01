# Phân tích nghiệp vụ: Học sinh và Học sinh ↔ Phụ huynh


> Đối chiếu với `main` tại commit `fb83a36` (PR #116, 2026-12-02), gồm docs/01, 02, 08, 10, 11, GLOSSARY, ADR-0004, ADR-0010 và mã nguồn `student-service` (`family/`, `students/`), `class-service` (`enrollments/`, `discovery/`). Các quyết định và phần đã làm ở giai đoạn **S6** (nhánh `feat/family-rules-s6`) ghi ở §3.1, §7, §9.
> Thuật ngữ theo [GLOSSARY.md](../GLOSSARY.md). Mã quy tắc BR-xx theo [docs/01 §7](01-nghiep-vu.md).

## 0. Cách đọc

- **Phạm vi:** mọi thứ học sinh làm, và mọi thứ xảy ra giữa học sinh và phụ huynh: tài khoản, liên kết gia đình, tuổi và người thanh toán, "Xem như con", hồ sơ người học, tìm kiếm, đề xuất cho phụ huynh, yêu cầu học phía gia đình, lớp học trực tuyến phía học sinh, xin nghỉ, xác nhận buổi, học phí phía gia đình.
- **Ngoài phạm vi:** KYC gia sư, ghép gia sư phía Giáo vụ, chi trả công gia sư. Chỉ nhắc khi chạm tới gia đình.
- **Ký hiệu trạng thái:**
  - ✅ đã có trên `main`, khớp đề xuất.
  - ⚠️ đã có nhưng khác đề xuất (có lý do).
  - ❌ chưa có hoặc có lỗ hổng.
  - ❓ cần Thuận / chủ dự án chốt.
- **Mức chắc chắn:** các mục ❌ trong §7 đến từ việc đọc mã nguồn, **chưa chạy thử**. Test case đánh dấu "Nghi lỗi" là giả thuyết cần chạy để xác nhận.

## 1. Tóm tắt

1. Phần lớn đề xuất cho học sinh và phụ huynh **đã được cài** trên `main` (phase P2–P8 của [docs/08](08-trung-tam-spec.md)):
   - học sinh tự đăng ký;
   - mã liên kết gia đình hai chiều;
   - quy tắc dưới / từ 18 tuổi;
   - "Xem như con";
   - hồ sơ người học và khảo sát đầu vào;
   - tìm kiếm, yêu thích, đề xuất cho phụ huynh;
   - yêu cầu học và học thử;
   - bài tập và nộp bài;
   - xin nghỉ, xác nhận buổi trong 48 giờ.
2. Bản đề xuất và `main` khác nhau ở 4 điểm, đều là quyết định đã chốt (§3):
   - đăng nhập Google **hoặc** email đã xác minh, không chỉ Google;
   - không tự khớp tài khoản theo Gmail;
   - không thu CCCD;
   - không lưu số thẻ.
3. Tài liệu này góp thêm ba phần:
   - mô tả nghiệp vụ đầy đủ theo từng luồng (§4–§6);
   - **10 lỗ hổng / ca biên** (§7). Đáng chú ý nhất là **G1** (học sinh tự làm "phụ huynh giả") và **G2** (học sinh tự đăng ký lúc 17 tuổi, sang 18 tuổi thì không ai trả được hóa đơn);
   - **bộ test case** chi tiết (§8) và câu hỏi cần chốt (§9).
4. **S6 (2026-12-02) đã chốt toàn bộ câu hỏi §9 và đã làm code cho:** A1 (gia sư không sửa học sinh / phụ huynh), G1 / Q1a (Giáo vụ duyệt phụ huynh, `PARENT_NOT_VERIFIED`), G2 / Q2b (`PAYER_REQUIRED` và nút "Tôi tự thanh toán"), G3 / Q3 (màn đăng ký hỏi mã của phụ huynh trước), G4 / Q4 (phụ huynh chính mời phụ huynh thứ hai), G6 / Q10a (kiểm tra lại lớp còn trong catalog khi phụ huynh đồng ý). Các mục còn lại đã chốt nhưng **để sau** (§9).

## 2. Tác nhân và các dạng học sinh

### 2.1 Tác nhân

| Tác nhân | Định nghĩa | Ghi chú |
|---|---|---|
| Học sinh (`STUDENT`) | Tài khoản vai trò STUDENT gắn với **đúng một** hồ sơ `Student` (`students.user_id`) | Một hồ sơ `Student` có thể chưa có tài khoản (con nhỏ) |
| Phụ huynh chính (`isPrimary = true`) | Phụ huynh đầu tiên được liên kết, hoặc do trung tâm chỉ định | Mỗi học sinh đúng 1 người (partial unique index). Là **người thanh toán** khi `payer = PRIMARY_PARENT` |
| Phụ huynh phụ | Các phụ huynh liên kết sau | Xem lịch, điểm, nhận xét; **không** xem học phí, không duyệt đề xuất, không xác nhận buổi |
| Người thanh toán (Payer) | `PRIMARY_PARENT` hoặc `SELF` | Đủ 18 tuổi **không** tự đổi Payer (BR-ST-05) |
| Giáo vụ / Admin | Thao tác thay gia đình khi cần | Đổi phụ huynh chính, bỏ liên kết, ghi nhận đơn thay |

### 2.2 Sáu dạng học sinh cần test

Mỗi test case ở §8 ghi rõ dạng nào. Phần lớn lỗi nằm ở chỗ chuyển giữa các dạng.

| Mã | Dạng | Tài khoản | Tuổi | Phụ huynh chính | Payer |
|---|---|:-:|:-:|:-:|---|
| **S1** | Học sinh tự đăng ký, chưa liên kết | Có | < 18 | Không | `PRIMARY_PARENT` (đang chờ) |
| **S2** | Học sinh tự đăng ký, đã liên kết | Có | < 18 | Có | `PRIMARY_PARENT` |
| **S3** | Con nhỏ do phụ huynh tạo, chưa có tài khoản | Không | < 18 | Có | `PRIMARY_PARENT` |
| **S4** | Con do phụ huynh tạo, sau đó nhận hồ sơ bằng mã | Có | < 18 | Có | `PRIMARY_PARENT` |
| **S5** | Người lớn tự học (sinh viên, người đi làm) | Có | ≥ 18 | Không | `SELF` |
| **S6** | Người lớn có phụ huynh liên kết | Có | ≥ 18 | Có | `PRIMARY_PARENT` hoặc `SELF` |

Còn hai dạng chuyển tiếp: **S1 → 18 tuổi** (xem G2) và **S2 → 18 tuổi** (vẫn `PRIMARY_PARENT`, chỉ Giáo vụ đổi sang `SELF`).

## 3. Đối chiếu đề xuất với `main`

| # | Đề xuất | Hiện trạng | Trạng thái |
|---|---|---|:-:|
| 1 | Chỉ đăng nhập Google cho cả 4 vai trò | Google **hoặc** email + mật khẩu, **bắt buộc email đã xác minh** (ADR-0004 bản 2026-11-27, docs/08 C1). Emulator có "Email Google (giả lập)" cho E2E | ⚠️ Quyết định của chủ dự án |
| 2 | Onboarding chọn vai trò STUDENT / PARENT / TUTOR | `POST /auth/register`. Học sinh khai thêm `fullName`, `dob` (3–100 tuổi) thì có ngay hồ sơ `Student` | ✅ |
| 3 | Không ai tự chọn ADMIN | ADMIN chỉ đến từ `ADMIN_EMAILS`; chọn ADMIN / STAFF → 400 | ✅ |
| 4 | Học sinh tạo tài khoản riêng | `students.self_registered` | ✅ |
| 5 | Phụ huynh khai **Gmail của con** để con đăng nhập là **tự khớp** | **Không** tự khớp theo email (ADR-0004). Phụ huynh nhập email của con thì hệ thống **gửi mã / link** tới email đó; con vẫn phải mở link hoặc nhập mã | ⚠️ Cố ý, chống chiếm hồ sơ |
| 6 | Mã liên kết gia đình 6 số có thời hạn | 6 số, 72 giờ, một lần, lưu HMAC, giới hạn nhập sai (BR-ST-10) | ✅ |
| 7 | Học sinh nhập Gmail phụ huynh hoặc gửi mã / link mời giám hộ | `STUDENT_INVITES_GUARDIAN`, gửi mã qua email | ✅ |
| 8 | Dưới 18 tuổi bắt buộc có phụ huynh chính trước khi ghi danh có thu phí | 422 `GUARDIAN_REQUIRED` (BR-ST-11). Học thử miễn phí thì không cần | ✅ |
| 9 | Từ 18 tuổi tự là Payer | `SELF` khi tự đăng ký lúc ≥ 18 | ✅ (có ca biên G2) |
| 10 | Con nhỏ chưa có Gmail: phụ huynh "Xem giao diện học tập của con", nộp bài hộ | "Xem như con", ghi `actedBy` | ✅ |
| 11 | Gắn Gmail của bé về sau, giữ lịch sử | Con nhập mã `PARENT_INVITES_CHILD`; lịch sử gắn `Student.id` nên giữ nguyên | ✅ |
| 12 | Hồ sơ người học (trường, khối, chương trình, học lực, mục tiêu, khu vực, giờ rảnh) | `LearningProfile` | ✅ |
| 13 | Bài kiểm tra đầu vào | `PlacementSurvey`: **tự đánh giá**, không chấm tự động | ⚠️ Đơn giản hơn đề xuất |
| 14 | Học sinh lưu yêu thích, "Gửi đề xuất cho phụ huynh" | `Favourite`, `ParentProposal` (BR-CL-09) | ✅ |
| 15 | Phụ huynh gửi phiếu yêu cầu, học thử 1–2 buổi, đổi gia sư trên cùng yêu cầu | `LearningRequest`, lớp `TRIAL` (BR-CL-10, BR-CL-11) | ✅ |
| 16 | Học sinh xem tài liệu, nộp bài (ảnh, PDF, audio, văn bản), xem trạng thái | academic-service, 5 trạng thái bài nộp | ✅ |
| 17 | Xin nghỉ; học sinh tự gửi thì phụ huynh xác nhận | `LeaveRequest`, `PENDING_PARENT` cho học sinh dưới 18 (BR-SC-11) | ✅ |
| 18 | Xác nhận hoàn thành buổi, phản ánh trong 48 giờ, quá hạn tự xác nhận | `SessionConfirmation` (BR-SC-12) | ✅ |
| 19 | Thống kê chuyên cần, hoàn thành bài tập, biểu đồ điểm, báo cáo tháng | Trang Tiến trình, Bảng điểm (chưa gửi email) | ✅ |

### 3.1 Quyết định S6 về chỗ tài liệu và code lệch nhau (A1–A3)

| # | Chỗ lệch | Quyết định (chủ dự án giao, 2026-12-02) | Trạng thái |
|---|---|---|:-:|
| A1 | Gia sư được sửa thông tin học sinh, thêm / bỏ / đổi phụ huynh chính và sửa liên hệ phụ huynh (`PATCH /students/{id}`, `POST` / `DELETE /students/{id}/parents`, `POST /parents`, `PATCH /parents/{id}`), trong khi trung tâm giữ liên lạc gia đình (docs/11 S1) | **Bỏ quyền của gia sư**: 5 endpoint trên chỉ còn ADMIN, STAFF (gia sư → 403). Trang học sinh của gia sư bỏ nút "Sửa thông tin". Gia sư vẫn thêm học sinh (`POST /students`) và đổi trạng thái học sinh theo BR-ST-09. FAM-19, G9, BR-ST-09 (docs/01) đã sửa theo | ✅ Đã làm |
| A2 | Tài liệu cũ ghi phiếu yêu cầu học có "phường/xã" | **Chỉ sửa tài liệu cho khớp code**, không đổi schema: phiếu có `provinceCode` (tỉnh/thành) và `wardCode` (phường/xã, chỉ khi đã chọn tỉnh; học online thì không có cả hai); địa chỉ chi tiết ghi tự do ở "Ghi chú cho trung tâm" (`note`). Lưu ý: chủ dự án muốn tỉnh/thành **bắt buộc** với học trực tiếp, nhưng code hiện để **tùy chọn** (API và giao diện); bắt buộc hóa để sau | ⚠️ Tài liệu đã khớp code; bắt buộc tỉnh/thành để sau |
| A3 | Cách cấp mã học sinh chưa được ghi ở tài liệu gia đình | **Giữ nguyên code**: mã `HS.<YY><XXX>` cấp **ngay khi tạo hồ sơ** (học sinh tự đăng ký, phụ huynh thêm con, trung tâm / gia sư thêm học sinh). `YY` = 2 số cuối của năm tạo hồ sơ (giờ Việt Nam), `XXX` = 3 số ngẫu nhiên 000–999 chưa dùng trong năm đó (DB `UNIQUE`, thử lại khi trùng). Mã **không bao giờ đổi**, kể cả khi con nhận hồ sơ do phụ huynh tạo. Hết 1000 mã của một năm → lỗi `STUDENT_CODES_EXHAUSTED` (hồ sơ không tạo được). Rủi ro: mỗi hồ sơ tạo ra (kể cả hồ sơ trùng ở G3, hồ sơ tạo nhầm) tiêu một mã vĩnh viễn; trung tâm nhỏ khó chạm 1000/năm nhưng không thu hồi được mã. Mở rộng (4 số, thu hồi mã của hồ sơ ẩn danh) để sau | ✅ Ghi tài liệu, code giữ nguyên |

## 4. Quy tắc nghiệp vụ (tổng hợp cho phần gia đình)

Mã `BR-xx` là quy tắc đã có trong docs/01. Mã `FAM-xx` do tài liệu này đặt để gom và để test case tham chiếu. Mục nào có ❓ là đề xuất mới, chưa có trong code.

### 4.1 Tài khoản và đăng ký

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-01 | Mỗi tài khoản đúng 1 vai trò. Không đổi STUDENT ↔ PARENT bằng giao diện gia đình | BR-AU-01 |
| FAM-02 | Chỉ nhận token Google hoặc `password` có `email_verified = true`. Email chưa xác minh thì không gọi được API | ADR-0004 |
| FAM-03 | Học sinh đăng ký phải có họ tên (1–100 ký tự) và ngày sinh hợp lý (3–100 tuổi). Thiếu thì hoàn tất bằng `POST /students/me`. Đã có hồ sơ → 409 | docs/02 §3, §4 |
| FAM-04 | Tự đăng ký **không bao giờ** gắn vào hồ sơ do người khác tạo, kể cả trùng email | ADR-0004 |
| FAM-05 | Phụ huynh phải khai họ tên + số điện thoại (`PUT /parents/me`) trước khi thêm con hay nhập mã. Thiếu → 422 `PARENT_PROFILE_REQUIRED` | docs/02 §4 |
| FAM-06 | Phụ huynh tự khai hồ sơ ở trạng thái **chờ duyệt** (`PENDING`). Giáo vụ / Admin duyệt hoặc từ chối (kèm lý do) ở trang "Duyệt phụ huynh". Bị từ chối mà lưu lại thông tin thì quay về chờ duyệt. Phụ huynh do trung tâm / gia sư nhập và phụ huynh có trước S6 là `VERIFIED` | BR-ST-12 (S6, Q1a) |
| FAM-07 | Màn `/register` của học sinh hỏi "Bạn có mã mời từ phụ huynh?" **trước** khi khai họ tên, ngày sinh. Có mã → đăng ký không kèm hồ sơ rồi vào trang nhập mã (UC-F03); chưa có → khai hồ sơ như cũ | S6, Q3 |

### 4.2 Liên kết gia đình

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-10 | Liên kết **chỉ** qua mã liên kết gia đình: 6 chữ số, 72 giờ, dùng 1 lần, chỉ lưu HMAC | BR-ST-10 |
| FAM-11 | Chiều `PARENT_INVITES_CHILD`: chỉ phụ huynh của em sinh được, và chỉ khi hồ sơ **chưa có** tài khoản (có rồi → 409 `FAMILY_CHILD_HAS_ACCOUNT`). Con nhập mã thì hồ sơ thành của con | family.service |
| FAM-12 | Chiều `STUDENT_INVITES_GUARDIAN`: **chính học sinh** sinh được; từ S6 **phụ huynh chính** cũng sinh được (`direction: STUDENT_INVITES_GUARDIAN`) để mời phụ huynh thứ hai, và người nhập mã đó **luôn là phụ huynh phụ** (phụ huynh phụ sinh → 403 `PRIMARY_PARENT_ONLY`). Phụ huynh nhập mã là xác nhận. Mã của học sinh: người đầu tiên thành phụ huynh chính, người sau là phụ huynh phụ | family.service, Q4 |
| FAM-13 | Mã mới thu hồi mã cũ **cùng học sinh, cùng chiều**. Sinh mã đồng thời thì chỉ còn 1 mã dùng được (khóa dòng `FOR UPDATE`) | BR-ST-10 |
| FAM-14 | Nhập kèm `linkId` (mở link email): sai 5 lần thì **khóa mã đó**, nhập đúng sau đó vẫn bị từ chối | BR-ST-10 |
| FAM-15 | Nhập không kèm link: mỗi tài khoản sai tối đa 5 lần / giờ, lần sau 429. Mã của chiều kia cũng tính là sai, trả `FAMILY_CODE_INVALID` (không lộ là mã đang dùng được) | BR-ST-10 |
| FAM-16 | `inspect` (xem mã của ai trước khi xác nhận) cũng bị đếm lần sai | docs/02 §4 |
| FAM-17 | Tài khoản học sinh đã có hồ sơ thì không nhận hồ sơ khác (409 `FAMILY_ALREADY_HAS_PROFILE`). Phụ huynh đã liên kết thì 409 `FAMILY_ALREADY_LINKED` | family.service |
| FAM-18 | Mỗi lần tạo, dùng, khóa mã và mỗi lần liên kết đều ghi Change record | BR-ST-10 |
| FAM-19 | Thêm / đổi phụ huynh chính, bỏ liên kết phụ huynh, sửa thông tin học sinh và liên hệ phụ huynh: **chỉ Giáo vụ / Admin** (từ S6, A1; gia sư → 403). Không bỏ được phụ huynh chính | BR-ST-09, docs/02 §4 |

### 4.3 Tuổi và người thanh toán

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-20 | Tuổi tính theo **ngày ở Việt Nam** (`Asia/Ho_Chi_Minh`). Sinh nhật 18 là ngày đủ 18 | BR-SYS-02, `rules.ts` |
| FAM-21 | Dưới 18 + chưa có phụ huynh chính → ghi danh lớp **có thu phí** bị 422 `GUARDIAN_REQUIRED`. Học thử không cần | BR-ST-11 |
| FAM-21a | Phụ huynh chính là người thanh toán nhưng **chưa được duyệt** → ghi danh lớp có thu phí bị 422 `PARENT_NOT_VERIFIED`. Học thử không cần | BR-ST-12 (S6, Q1a) |
| FAM-21b | Từ 18 tuổi, `payer = PRIMARY_PARENT` nhưng **chưa có** phụ huynh liên kết → 422 `PAYER_REQUIRED`. Chính học sinh bấm "Tôi tự thanh toán" (`POST /students/me/self-pay`) để chuyển `SELF`, có Change record `student.self-pay`. Không bao giờ đổi ngầm | BR-ST-13 (S6, Q2b) |
| FAM-22 | Tự đăng ký lúc < 18 → `payer = PRIMARY_PARENT` (chờ phụ huynh). Lúc ≥ 18 → `SELF` | students.service |
| FAM-23 | Đủ 18 tuổi không tự đổi Payer khi đã có phụ huynh chính: muốn đổi phải nhờ Giáo vụ (422 `ASK_THE_CENTRE`). Ngoại lệ duy nhất: FAM-21b | BR-ST-05, BR-ST-13 |
| FAM-24 | Payer `SELF` phải có email | `rules.ts` |

### 4.4 Ai xem, ai làm gì

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-30 | Phụ huynh (chính hoặc phụ) xem lịch, chuyên cần, điểm, nhận xét, tài liệu, bài tập của **con mình** | BR-ST-06 |
| FAM-31 | Chỉ **phụ huynh chính** (khi là Payer) xem và thanh toán học phí, liên hệ các phụ huynh khác | BR-ST-06 |
| FAM-32 | Học sinh dưới 18 **đọc** hóa đơn của mình, không ghi nhận / đảo / hủy / gửi | BR-BI-11 |
| FAM-33 | Học sinh không xem `note` của gia sư trong hồ sơ | BR-ST-07 |
| FAM-34 | Người không liên quan nhận **404** (không phải 403) để không lộ hồ sơ tồn tại | docs/02 §4 |
| FAM-35 | Dữ liệu buổi nhóm chỉ hiện phần của em, không lộ bạn cùng lớp | BR-SC-10, BR-AC-03 |
| FAM-36 | Gia đình không thấy email / SĐT gia sư, đơn giá công. Gia sư học thử không thấy liên lạc gia đình | BR-TU-07, BR-CL-11, C10 |

### 4.5 "Xem như con"

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-40 | Phụ huynh dùng các màn học tập của con: hồ sơ người học, khảo sát, bài tập, tài liệu, tiến trình, nộp bài | docs/08 §3.1 |
| FAM-41 | Mọi thao tác ghi `actedBy = <phụ huynh>`. Gia sư thấy bài do phụ huynh nộp thay | academic `assignments.service` |
| FAM-42 | Con nhận hồ sơ (mã `PARENT_INVITES_CHILD`) thì lịch sử giữ nguyên, phụ huynh vẫn là phụ huynh | docs/08 §3.1 |
| FAM-43 | Khi con **đã có tài khoản**, phụ huynh **vẫn** nộp bài thay được, có ghi `actedBy` và gia sư thấy "phụ huynh nộp thay" (đã chốt Q5, giữ nguyên code) | §9 Q5 |

### 4.6 Tìm kiếm, đề xuất, yêu cầu học (phía gia đình)

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-50 | Khách chưa đăng nhập xem catalog, danh bạ, bảng học phí (chỉ trường công khai, giới hạn theo IP) | docs/10 2.5 |
| FAM-51 | Yêu thích chỉ lưu được lớp đang trong catalog / gia sư `VERIFIED`. Lớp đóng sau đó vẫn nằm trong danh sách, ghi ngừng nhận | GLOSSARY |
| FAM-52 | Đề xuất cho phụ huynh: chỉ học sinh **< 18 đã có phụ huynh chính**. ≥ 18 → 422 `NOT_A_MINOR`; chưa có phụ huynh → 422 `GUARDIAN_REQUIRED`. Mỗi đề xuất giống hệt chỉ 1 bản đang chờ | BR-CL-09 |
| FAM-53 | Cả hai phụ huynh thấy đề xuất; chỉ **phụ huynh chính** đồng ý (tạo `LearningRequest SUBMITTED` trong cùng transaction) hoặc từ chối **kèm lý do bắt buộc**. Lúc đồng ý, hệ thống kiểm tra lại lớp còn trong catalog (422 `CLASS_NOT_LISTED`) và gia sư còn `VERIFIED` (422 `TUTOR_NOT_LISTED`); đề xuất vẫn chờ để phụ huynh từ chối | BR-CL-09, S6 Q10a |
| FAM-54 | Yêu cầu học: phụ huynh chính, học sinh ≥ 18, Giáo vụ / Admin gửi. Học sinh < 18 → 422 `ASK_A_PARENT`. Phụ huynh phụ → 403. Mỗi học sinh 1 yêu cầu đang mở cho mỗi môn (409) | BR-CL-10 |
| FAM-55 | Chọn gia sư trong 1–3 đề xuất: phụ huynh chính hoặc học sinh ≥ 18 | BR-CL-10 |
| FAM-56 | Sau học thử (ít nhất 1 buổi đã điểm danh), gia đình chấm mức phù hợp 1–5. Chưa học → 409 `TRIAL_NOT_HELD` | BR-CL-11 |
| FAM-57 | Gia đình không thấy lý do nội bộ khi trung tâm đổi gia sư | BR-CL-10 |

### 4.7 Lớp học trực tuyến (phía học sinh)

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-60 | Link phòng học chỉ hiện cho gia đình từ **15 phút trước** giờ học đến hết buổi. Học sinh đã rút thì không nhận | BR-AC-02 |
| FAM-61 | Nộp bài: văn bản và / hoặc tối đa 5 tệp, mỗi tệp ≤ 5 MB (ảnh, PDF, Office, âm thanh theo byte đầu, không nhận video) | BR-AC-03, P5 |
| FAM-62 | Trạng thái: `NOT_SUBMITTED` → `SUBMITTED` (đúng hạn) / `LATE` (sau hạn, chỉ khi `allowLate`; không thì 422) → `RETURNED` (nộp lại được kể cả sau hạn) → `GRADED` (khóa) | docs/01 §3.5 |
| FAM-63 | Học sinh đã rút: vẫn xem bài cũ của mình, không nộp mới, không thấy gì đăng sau lúc rút | BR-AC-03 |

### 4.8 Xin nghỉ

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-70 | Gửi trước giờ bắt đầu, buổi `SCHEDULED`, em có trong danh sách lớp ngày đó. Mỗi buổi 1 đơn còn hiệu lực (409 `LEAVE_EXISTS`) | BR-SC-11 |
| FAM-71 | Gửi **≥ 24 giờ** trước → `EXCUSED` (không thu phí). **< 24 giờ** → nhận đơn nhưng ghi `ABSENT` (thu theo `chargeAbsent`). Mốc tính **từ lúc gửi** | C4, C5 |
| FAM-72 | Học sinh < 18 tự gửi → `PENDING_PARENT`. Phụ huynh chính đồng ý / từ chối trước giờ học. Tới giờ chưa đồng ý → tính như báo < 24 giờ. Từ chối → coi như không có đơn | BR-SC-11 |
| FAM-73 | Rút đơn trước giờ học: người gửi, hoặc phụ huynh chính (mọi đơn trong gia đình). Phụ huynh phụ / học sinh rút đơn người khác → 403 `NOT_YOUR_REQUEST` | BR-SC-11 |
| FAM-74 | Em vẫn đến lớp dù có đơn: gia sư chọn có mặt / đi trễ thì giữ nguyên | BR-SC-11 |

### 4.9 Xác nhận buổi, phản ánh, đánh giá gia sư

| Mã | Quy tắc | Nguồn |
|---|---|---|
| FAM-80 | Khung xác nhận mở khi buổi có **điểm danh và tóm tắt sau buổi**. Hạn 48 giờ từ lúc có đủ cả hai | BR-SC-12 |
| FAM-81 | Chỉ **học sinh ≥ 18** hoặc **phụ huynh chính** xác nhận / phản ánh. Người khác → 403 `NOT_THE_CONFIRMER`. Quá hạn → 422 `CONFIRMATION_CLOSED`, hệ thống `AUTO_CONFIRMED` | BR-SC-12 |
| FAM-82 | Phản ánh bắt buộc lý do. Giáo vụ `UPHOLD` (có thể sửa điểm danh) hoặc `DISMISS`, kèm ghi chú gia đình thấy | BR-SC-12 |
| FAM-83 | Gia sư đổi trạng thái điểm danh sau khi khung đã mở → xác nhận về `PENDING`, hạn 48 giờ mới | BR-SC-12 |
| FAM-84 | Đánh giá gia sư 1–5 kèm xác nhận, chỉ khi em **có mặt**, mỗi cặp học sinh – gia sư – tháng 1 lần (409 `RATING_LIMIT`). Công khai sau khi Giáo vụ duyệt, không có tên học sinh | BR-TU-05 |

## 5. Vòng đời (state)

**Mã liên kết gia đình (`FamilyLink`):** không có cột trạng thái, suy ra từ các mốc thời gian.

```
           tạo mã
             │
             ▼
          LIVE ──nhập đúng──────────▶ USED (usedAt)
           │ │
           │ └──mã mới cùng chiều───▶ REVOKED (revokedAt)
           │
           ├──quá 72 giờ────────────▶ EXPIRED
           └──sai 5 lần (có linkId)─▶ LOCKED (lockedAt)
```

**Đề xuất cho phụ huynh (`ParentProposal`):** `PENDING → APPROVED` (tạo `LearningRequest`) hoặc `PENDING → DECLINED` (kèm lý do). Không có trạng thái hết hạn hay học sinh rút lại (G6).

**Đơn xin nghỉ (`LeaveRequest`):**

```
học sinh < 18 tự gửi ──▶ PENDING_PARENT ──đồng ý──▶ ACCEPTED
                              │
                              └──từ chối──▶ REJECTED
còn lại ────────────────▶ ACCEPTED
PENDING_PARENT / ACCEPTED ──rút trước giờ học──▶ CANCELLED
```

**Xác nhận buổi (`SessionConfirmation`):**

```
PENDING ──xác nhận──────▶ CONFIRMED
   │
   ├──48 giờ trôi qua───▶ AUTO_CONFIRMED
   └──phản ánh──────────▶ DISPUTED ──Giáo vụ──▶ UPHELD | DISMISSED
```

Gia sư sửa điểm danh trong hạn thì `CONFIRMED` / `AUTO_CONFIRMED` quay về `PENDING`.

## 6. Luồng nghiệp vụ chi tiết

Mỗi luồng ghi tác nhân, điều kiện trước, luồng chính, luồng rẽ (A) và lỗi (E). Mã test ở §8.

### UC-F01. Học sinh tự đăng ký

- **Tác nhân:** người dùng mới.
- **Điều kiện trước:** có tài khoản Google, hoặc email đã xác minh.

**Luồng chính:**
1. Đăng nhập lần đầu, chọn "Học sinh".
2. Khai họ tên, ngày sinh (tùy chọn thêm trường, khối).
3. Identity gán claim `role = STUDENT`, phát `UserRegistered` có `fullName`, `dob`.
4. student-service tạo `Student` với `self_registered = true`, `payer` theo tuổi (FAM-22).
5. Vào trang chủ học sinh. Nếu < 18, có thông báo "cần liên kết phụ huynh để đăng ký lớp có phí".

**Luồng rẽ và lỗi:**
- **A1:** event đến chậm hoặc thiếu hồ sơ → màn hoàn tất `POST /students/me`.
- **E1:** chọn ADMIN / STAFF → 400.
- **E2:** ngày sinh ngoài 3–100 tuổi → 400.
- **E3:** email chưa xác minh → giữ ở màn "kiểm tra hộp thư".

**Kết quả:** có hồ sơ `Student` gắn đúng tài khoản. Không gắn vào hồ sơ trùng email (FAM-04).

### UC-F02. Học sinh mời phụ huynh (chiều học sinh → phụ huynh)

- **Tác nhân:** học sinh dạng S1 / S2 / S5.

**Luồng chính:**
1. Học sinh vào "Gia đình", bấm "Mời phụ huynh", tùy chọn nhập email phụ huynh.
2. Hệ thống sinh mã 6 số (hiện **một lần**), `linkId`, hạn 72 giờ. Có email thì gửi link `/family/link?id=...` kèm mã.
3. Phụ huynh đăng nhập, chọn vai trò "Phụ huynh", khai họ tên + SĐT.
4. Phụ huynh mở link (hoặc nhập mã), xem "mã của học sinh X" (`inspect`), bấm xác nhận.
5. Người đầu tiên thành phụ huynh chính (Payer của em < 18). Phát `StudentUpdated`, ghi Change record.

**Luồng rẽ:**
- **A1:** học sinh đã có phụ huynh chính → người xác nhận thành phụ huynh phụ.
- **A2:** học sinh sinh mã mới → mã cũ `REVOKED`.

**Lỗi:**
- **E1:** phụ huynh chưa khai hồ sơ → 422 `PARENT_PROFILE_REQUIRED`.
- **E2:** sai mã → 422 `FAMILY_CODE_INVALID` kèm `attemptsLeft`.
- **E3:** sai 5 lần có `linkId` → `FAMILY_CODE_LOCKED`.
- **E4:** sai 5 lần không link → 429 `FAMILY_CODE_TOO_MANY_TRIES`.
- **E5:** mã hết hạn / đã dùng / bị thay → 410 `FAMILY_CODE_EXPIRED`.
- **E6:** đã là phụ huynh của em → 409 `FAMILY_ALREADY_LINKED`.
- **E7:** tài khoản học sinh nhập mã chiều này → `FAMILY_CODE_INVALID` (không link) hoặc `FAMILY_CODE_WRONG_ROLE` (có link).

### UC-F03. Phụ huynh tạo hồ sơ con, rồi con nhận hồ sơ (chiều phụ huynh → con)

- **Tác nhân:** phụ huynh, sau đó là con.

**Luồng chính:**
1. Phụ huynh khai hồ sơ của mình, bấm "Thêm con" (họ tên, ngày sinh, trường, khối).
2. Hệ thống tạo `Student` (payer `PRIMARY_PARENT`), phụ huynh là phụ huynh chính. Con là dạng S3.
3. Phụ huynh dùng "Xem như con" cho các màn học tập (UC-F04).
4. Khi con có Gmail: phụ huynh bấm "Tạo mã cho con", tùy chọn nhập email của con.
5. Con đăng nhập, chọn "Học sinh". Nếu con khai họ tên, ngày sinh ở đây thì đã có hồ sơ riêng: xem E1.
6. Con nhập mã hoặc mở link → hồ sơ thành của con (S4), lịch sử giữ nguyên.

**Lỗi:**
- **E1:** tài khoản con đã có hồ sơ (đã tự đăng ký) → 409 `FAMILY_ALREADY_HAS_PROFILE`. Đây là chỗ sinh hồ sơ trùng (G3).
- **E2:** hồ sơ đã có tài khoản → 409 `FAMILY_CHILD_HAS_ACCOUNT`.

**Giao diện (đã làm ở S6, Q3):** màn `/register`, sau khi chọn "Tôi là học sinh", hỏi **"Bạn có mã mời từ phụ huynh?"** trước khi khai họ tên, ngày sinh. "Có" → tạo tài khoản học sinh không kèm hồ sơ rồi vào trang Gia đình để nhập mã (bước 6); "Chưa có" → khai hồ sơ như UC-F01. Nhờ vậy con không còn vô tình tạo hồ sơ thứ hai (E1, G3). Công cụ gộp hồ sơ trùng cho Giáo vụ: để sau.

### UC-F04. "Xem như con"

- **Tác nhân:** phụ huynh của con dạng S3 (hoặc S4, xem FAM-43).
- **Luồng chính:** phụ huynh chọn con (hoặc "Tất cả") → mở Bài tập / Tài liệu / Tiến trình / Hồ sơ học tập → làm thay. Mỗi ghi chép có `actedBy`.
- **Kiểm tra:** gia sư thấy bài nộp ghi "phụ huynh nộp thay". Hai phụ huynh cùng nộp thay thì bài sau thay bài trước (khi chưa chấm).

### UC-F05. Học sinh đề xuất lớp / gia sư cho phụ huynh

- **Tác nhân:** học sinh S2 / S4.

**Luồng chính:**
1. Tìm lớp / gia sư, lưu yêu thích, bấm "Gửi đề xuất cho phụ huynh" (kèm lời nhắn).
2. Cả hai phụ huynh thấy đề xuất.
3. Phụ huynh chính đồng ý → `LearningRequest SUBMITTED` cho trung tâm. Hoặc từ chối kèm lý do; học sinh thấy lý do.

**Lỗi:**
- **E1:** học sinh S1 → 422 `GUARDIAN_REQUIRED`.
- **E2:** học sinh S5 / S6 → 422 `NOT_A_MINOR`.
- **E3:** gửi trùng đề xuất đang chờ → 409.
- **E4:** phụ huynh phụ bấm đồng ý → 403.

### UC-F06. Gia đình gửi yêu cầu học, chọn gia sư, học thử, chấm mức phù hợp

- **Tác nhân:** phụ huynh chính hoặc học sinh S5 / S6.

**Luồng chính:**
1. Điền phiếu (môn, khối, mục tiêu, hình thức; học trực tiếp thì tỉnh/thành và phường/xã, cả hai tùy chọn trong code, phường/xã chỉ chọn được sau tỉnh/thành; địa chỉ chi tiết ghi ở "Ghi chú cho trung tâm"; lịch mong muốn, yêu cầu về gia sư, ngân sách), đính kèm khảo sát đầu vào (A2).
2. Theo dõi trạng thái: `SUBMITTED → MATCHING → PROPOSED`.
3. Xem 1–3 hồ sơ gia sư công khai, chọn một.
4. Giáo vụ xếp học thử (≤ 2 buổi, miễn phí). Gia đình học thử.
5. Gia đình chấm mức phù hợp 1–5. Giáo vụ ghi danh chính thức (hóa đơn ghi danh, `AWAITING_PAYMENT`), hoặc đổi gia sư.

**Lỗi:**
- **E1:** học sinh < 18 gửi → 422 `ASK_A_PARENT`.
- **E2:** phụ huynh phụ gửi → 403.
- **E3:** đã có yêu cầu đang mở cùng môn → 409.
- **E4:** chấm khi chưa học buổi nào → 409 `TRIAL_NOT_HELD`.
- **E5:** ghi danh chính thức học sinh S1 vào lớp có phí → 422 `GUARDIAN_REQUIRED`.
- **E6:** phụ huynh chính tự đăng ký chưa được duyệt → 422 `PARENT_NOT_VERIFIED` (Giáo vụ duyệt ở "Duyệt phụ huynh" rồi ghi danh lại).
- **E7:** học sinh ≥ 18 chưa có người thanh toán → 422 `PAYER_REQUIRED` (em bấm "Tôi tự thanh toán").

### UC-F07. Học sinh học, nộp bài

- **Tác nhân:** học sinh có trong roster (hoặc phụ huynh "Xem như con").
- **Luồng chính:** trang chủ có việc cần làm theo hạn → mở bài → nộp văn bản / tệp → xem trạng thái → nhận điểm, nhận xét, tệp chữa → làm lại nếu `RETURNED`.
- **Lỗi:**
  - tệp > 5 MB, quá 5 tệp, hoặc video → 4xx;
  - sau hạn với `allowLate = false` → 422;
  - nộp khi đã `GRADED` → từ chối;
  - học sinh lớp khác → 404.

### UC-F08. Xin nghỉ

- **Tác nhân:** học sinh, phụ huynh chính / phụ.
- **Luồng chính:** chọn buổi `SCHEDULED` sắp tới → nhập lý do → gửi → hệ thống báo trước "≥ 24 giờ: nghỉ có phép" hoặc "< 24 giờ: vẫn tính phí".
- **Luồng rẽ:** học sinh < 18 tự gửi → `PENDING_PARENT` → phụ huynh chính đồng ý / từ chối.
- **Lỗi:** sau giờ bắt đầu → 422 `SESSION_STARTED`; đã có đơn → 409 `LEAVE_EXISTS`; rút đơn người khác → 403.

### UC-F09. Xác nhận buổi, phản ánh, đánh giá gia sư

- **Tác nhân:** phụ huynh chính hoặc học sinh ≥ 18.
- **Luồng chính:** sau buổi (đã điểm danh + có tóm tắt) → "Xác nhận buổi học" → xác nhận (tùy chọn chấm sao gia sư) **hoặc** phản ánh kèm lý do → theo dõi kết quả xử lý của Giáo vụ.
- **Lỗi:** quá 48 giờ → 422; người không có quyền → 403 `NOT_THE_CONFIRMER`; chấm lần 2 trong tháng → 409 `RATING_LIMIT`.

### UC-F10. Học phí phía gia đình

- **Tác nhân:** Payer; học sinh < 18 (chỉ đọc).
- **Luồng chính:** xem hóa đơn (kể cả đã trả), chi tiết dòng phí, VietQR tài khoản trung tâm, gửi hóa đơn qua email (≤ 3 lần / giờ / hóa đơn).
- **Lỗi:** phụ huynh phụ → không thấy; học sinh < 18 bấm gửi email → từ chối; gia sư → 403.

## 7. Lỗ hổng và ca biên chưa xử lý

Xếp theo mức ảnh hưởng. Cột **S6** ghi kết quả sau khi chủ dự án chốt (2026-12-02): ✅ đã xử lý trong code, 📌 đã chốt nhưng để sau.

| # | Vấn đề | Vì sao quan trọng | Đề xuất | Mức | S6 |
|---|---|---|---|:-:|---|
| **G1** | **Phụ huynh giả.** Học sinh < 18 tạo thêm một tài khoản Google thứ hai, đăng ký vai trò PARENT, rồi tự nhập mã mời giám hộ của mình. Tài khoản đó thành phụ huynh chính, tức là Payer, và mở khóa ghi danh có phí. Hiện không có bước nào kiểm tra người nhận mã có thật là cha mẹ | Đây chính là ràng buộc BR-ST-11 muốn bảo vệ. Rủi ro pháp lý (giao kết thay cha mẹ) và nợ khó đòi | Chọn một: (a) Giáo vụ **duyệt phụ huynh chính** của học sinh < 18 trước lần ghi danh có phí đầu tiên (ví dụ gọi điện số đã khai). (b) Bắt phụ huynh xác minh SĐT bằng OTP. (c) Chấp nhận rủi ro, ghi vào điều khoản. Mình nghiêng về (a) vì không thêm dịch vụ ngoài | Cao | ✅ **Đã xử lý (a)**: phụ huynh tự đăng ký ở `PENDING`; Giáo vụ / Admin duyệt hoặc từ chối kèm lý do ở trang "Duyệt phụ huynh" (`/admin/parents`); chưa duyệt thì ghi danh có phí → 422 `PARENT_NOT_VERIFIED`. Migration coi mọi phụ huynh đang có là đã duyệt |
| **G2** | **Tự đăng ký lúc 17 tuổi rồi sang 18 tuổi, chưa từng liên kết phụ huynh.** `payer` vẫn là `PRIMARY_PARENT` (FAM-23 không tự đổi) nhưng không có phụ huynh chính. Đủ 18 thì `guardianRequired = false`, nên ghi danh có phí **lọt qua**. Sau đó `isPayer` của chính em là `false` (chỉ `true` khi `payer = SELF`), còn `minor = false` nên em cũng không còn quyền đọc. Kết quả: hóa đơn tồn tại nhưng **không ai trong gia đình xem hay trả được trong app**. Email hóa đơn thì vẫn rơi về em, vì `payerContact` lấy chính học sinh khi không có phụ huynh | Lỗi tiền thật. Nghi lỗi, đọc từ `students.service.ts` dòng 40, 247, 421–423, **chưa chạy thử** | Khi `payer = PRIMARY_PARENT` mà không có phụ huynh chính và em đã ≥ 18: hoặc tự chuyển `SELF` (ngoại lệ có ghi Change record cho FAM-23, chỉ áp dụng khi chưa từng có phụ huynh), hoặc chặn ghi danh có phí bằng lỗi riêng (ví dụ `PAYER_REQUIRED`) và cho em tự chọn "tôi tự thanh toán" | Cao | ✅ **Đã xử lý (phương án 2)**: 422 `PAYER_REQUIRED`; trang Gia đình của em có nút "Tôi tự thanh toán" (`POST /students/me/self-pay`, Change record). Không đổi dữ liệu ngầm |
| **G3** | **Hồ sơ trùng.** Phụ huynh tạo hồ sơ con (S3), con lại tự đăng ký (S1): có 2 `Student` cho cùng một em. Con không nhận được hồ sơ của phụ huynh nữa (409 `FAMILY_ALREADY_HAS_PROFILE`). Lối thoát hiện có: con sinh mã mời giám hộ, phụ huynh nhận. Nhưng hồ sơ S3 cũ vẫn còn, có thể đã có ghi danh và hóa đơn | Báo cáo, hóa đơn, chuyên cần bị chia đôi | (a) Giáo vụ có công cụ **gộp hồ sơ** (chuyển ghi danh, bài nộp; Change record). (b) Ở `/register`, hỏi "Phụ huynh đã tạo hồ sơ cho bạn chưa? Nhập mã" **trước** khi khai họ tên, ngày sinh. (b) rẻ hơn và chặn được phần lớn trường hợp | Trung bình | ✅ **Đã xử lý (b)**: `/register` hỏi mã của phụ huynh trước. 📌 Công cụ gộp hồ sơ (a): để sau |
| **G4** | **Phụ huynh không mời được phụ huynh thứ hai** khi con chưa có tài khoản (S3). Chỉ học sinh sinh được mã mời giám hộ (FAM-12), còn phụ huynh chỉ sinh được mã cho con | Gia đình bố mẹ cùng theo dõi con nhỏ là trường hợp phổ biến | Cho **phụ huynh chính** sinh mã `STUDENT_INVITES_GUARDIAN` (đổi tên thành "mời giám hộ"), người nhận luôn là phụ huynh phụ | Trung bình | ✅ **Đã xử lý**: "Mời phụ huynh thứ hai" ở trang Gia đình của phụ huynh chính; người nhập luôn là phụ huynh phụ |
| **G5** | **Gia đình không tự quản lý liên kết:** không tự gỡ phụ huynh phụ, không chuyển phụ huynh chính (ví dụ ly hôn, đổi người trả tiền), học sinh ≥ 18 không tự chuyển sang `SELF`. Tất cả phải nhờ Giáo vụ / gia sư (FAM-19, FAM-23) | Chấp nhận được cho MVP, nhưng phải có quy trình nói rõ cho gia đình | Giữ nguyên, thêm nút "Yêu cầu trung tâm đổi" tạo việc trên bảng điều khiển Giáo vụ. Học sinh ≥ 18 tự chuyển `SELF` cần có email | Thấp | 📌 Chốt Q11: nút "Yêu cầu trung tâm sửa" tạo việc trong hàng chờ Giáo vụ, để sau. Riêng "Tôi tự thanh toán" khi chưa có phụ huynh đã làm (G2) |
| **G6** | **Đề xuất cho phụ huynh không hết hạn và không rút lại được.** `ProposalStatus` chỉ có `PENDING / APPROVED / DECLINED`. Lớp rời catalog (đóng, hết chỗ) thì đề xuất vẫn chờ, phụ huynh đồng ý thì sinh yêu cầu học cho lớp không còn nhận | Rác trên màn phụ huynh, yêu cầu học vô nghĩa cho Giáo vụ | Thêm `WITHDRAWN` (học sinh rút) và `EXPIRED` (lớp rời catalog hoặc quá N ngày). Khi phụ huynh đồng ý, kiểm tra lại lớp còn trong catalog. Cần kiểm tra code xem đã kiểm tra lại chưa | Thấp | ✅ **Đã xử lý (a)**: đồng ý khi lớp đã rời catalog → 422 `CLASS_NOT_LISTED` (gia sư không còn `VERIFIED` → `TUTOR_NOT_LISTED`). 📌 (b) `WITHDRAWN` / `EXPIRED`: để sau |
| **G7** | **Học sinh ≥ 18 có phụ huynh (S6): quyền riêng tư.** Phụ huynh vẫn xem toàn bộ điểm, chuyên cần, lý do xin nghỉ của một người đã trưởng thành; em không tự gỡ được phụ huynh | Người lớn có quyền với dữ liệu của mình | ❓ Cho học sinh ≥ 18 tự gỡ phụ huynh **phụ**. Gỡ phụ huynh chính chỉ khi đã chuyển `SELF` | Thấp | 📌 Chốt Q6: học sinh ≥ 18 được tự gỡ phụ huynh phụ; để sau |
| **G8** | **S6 có cả em lẫn phụ huynh chính cùng xác nhận được buổi** (FAM-81 ghi "học sinh ≥ 18 **hoặc** phụ huynh chính"). Hai người trả lời khác nhau thì người trước thắng | Phản ánh của một người bị chặn vì người kia đã xác nhận | ❓ Chốt người xác nhận là Payer. Đơn giản và khớp với việc ai trả tiền | Thấp | 📌 Chốt Q7: với S6, Payer xác nhận buổi; để sau |
| **G9** | **Sai ngày sinh.** Gia đình không tự sửa `dob` (PATCH chỉ dành cho gia sư / Giáo vụ / Admin). Ngày sinh quyết định toàn bộ quy tắc tuổi | Một lần gõ nhầm năm là sai Payer, sai quyền xác nhận | Gia đình gửi yêu cầu sửa, Giáo vụ duyệt (giống G5). Không cho tự sửa `dob` trực tiếp, vì học sinh < 18 có thể khai thành 18 để né BR-ST-11 | Thấp | Từ S6 (A1) chỉ Giáo vụ / Admin sửa `dob` (gia sư cũng không). 📌 Nút "Yêu cầu trung tâm sửa" (Q11): để sau |
| **G10** | **Dữ liệu trẻ em khi tự đăng ký.** Học sinh từ 3 tuổi tự tạo tài khoản và khai họ tên, ngày sinh **trước khi** có cha mẹ đồng ý. Nghị định 13/2023 (Điều 20) yêu cầu cha mẹ đồng ý khi xử lý dữ liệu cá nhân của trẻ em; Luật Bảo vệ dữ liệu cá nhân 2025 cũng có quy định riêng cho trẻ em. Riêng Google không cho tạo tài khoản thường dưới 13 tuổi | Rủi ro pháp lý, cần người có chuyên môn xác nhận, mình không khẳng định chi tiết điều luật | Nâng tuổi tự đăng ký tối thiểu (ví dụ 13). Dưới mức đó chỉ phụ huynh tạo hồ sơ (S3). Hiện quy tắc là 3–100 tuổi | ❓ | 📌 Chốt Q8: tự đăng ký từ 13 tuổi, dưới 13 phụ huynh tạo hồ sơ; code vẫn 3–100, để sau |

## 8. Test case

**Quy ước:**
- **Lớp test:** API (integration ở service), E2E (`tests/e2e`, qua gateway), UI (Playwright `frontend/e2e`).
- **Ưu tiên:** P1 = phải có trước demo; P2 = nên có; P3 = khi còn thời gian.
- **Ghi chú "Có sẵn"**: đã có test cùng ý trong `tests/e2e/src/family.e2e.spec.ts` hoặc `discovery.e2e.spec.ts` (chỉ đối chiếu theo tên test). Mình **chưa** dò hết integration test của từng service, nên không ghi "có sẵn" thì nghĩa là "chưa đối chiếu", không phải "chưa có".
- **Ngày sinh tương đối:** mọi test tuổi tính `dob` từ ngày chạy theo giờ Việt Nam. Ví dụ "17 tuổi 364 ngày" là `today - 18 năm + 1 ngày`. Không gõ cứng năm.
- **Môi trường:** Firebase Auth Emulator (`demo-tms`), tài khoản Google giả lập. Không dùng project thật.

### 8.1 Đăng ký và tài khoản (UC-F01)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-REG-01 | Học sinh < 18 tự đăng ký | Tài khoản Google mới | Chọn Học sinh, dob = 15 tuổi | 201; `Student.selfRegistered = true`, `payer = PRIMARY_PARENT`, `guardianRequired = true`; trang chủ nhắc liên kết phụ huynh | E2E + UI | P1 |
| TC-REG-02 | Học sinh ≥ 18 tự đăng ký | Tài khoản mới | dob = 20 tuổi | `payer = SELF`, `guardianRequired = false` | E2E | P1 |
| TC-REG-03 | Biên 18 tuổi: sinh nhật đúng hôm nay | | dob = hôm nay − 18 năm | Coi là đủ 18: `payer = SELF` | API | P1 |
| TC-REG-04 | Biên 18 tuổi: còn 1 ngày | | dob = hôm nay − 18 năm + 1 ngày | Dưới 18: `payer = PRIMARY_PARENT` | API | P1 |
| TC-REG-05 | Biên múi giờ | Chạy lúc 23:30 UTC (06:30 sáng hôm sau ở VN) | dob = (ngày VN) − 18 năm | Tính theo ngày VN, không theo ngày UTC | API | P2 |
| TC-REG-06 | Chọn ADMIN / STAFF khi đăng ký | | Gửi `role = ADMIN`, rồi `STAFF` | 400 cả hai | API | P1 |
| TC-REG-07 | Ngày sinh ngoài khoảng | | dob = 2 tuổi; dob = 101 tuổi; dob ở tương lai | 400 | API | P2 |
| TC-REG-08 | Vai trò khác gửi `profile` | | PARENT gửi kèm `fullName`, `dob` | 400 | API | P3 |
| TC-REG-09 | Email chưa xác minh | Tài khoản `password` chưa bấm link | Gọi API bất kỳ | Gateway từ chối; UI giữ ở "kiểm tra hộp thư" | E2E + UI | P1 |
| TC-REG-10 | Hoàn tất hồ sơ thiếu | Học sinh đăng ký không có `profile` | `POST /students/me` | 201; gọi lần 2 → 409 | API | P2 |
| TC-REG-11 | Không tự gắn theo email | Gia sư đã tạo hồ sơ cho `hs@x.com` | `hs@x.com` tự đăng ký là học sinh | Tạo hồ sơ **mới**; hồ sơ của gia sư giữ `userId = null` | E2E | P1 |
| TC-REG-12 | Phụ huynh chưa khai hồ sơ | PARENT mới | `POST /parents/me/children` hoặc `/family/codes/accept` | 422 `PARENT_PROFILE_REQUIRED` | API | P2 |
| TC-REG-13 | Đăng nhập lại bằng cách khác cùng email | Đã đăng ký bằng Google | Đăng nhập bằng email + mật khẩu (đã xác minh) cùng email | Nối vào cùng `users.id`, giữ vai trò | E2E | P2 |

### 8.2 Liên kết gia đình (UC-F02, UC-F03)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-LNK-01 | Học sinh mời phụ huynh, phụ huynh xác nhận | S1 | HS sinh mã → PH nhập mã | PH thành phụ huynh chính; `guardianRequired = false`; Change record `student.add-parent`; mã `usedAt` có giá trị | E2E | P1 · Có sẵn |
| TC-LNK-02 | Phụ huynh thứ hai thành phụ huynh phụ | S2 | HS sinh mã mới → PH2 nhập | PH2 `isPrimary = false`; PH1 vẫn chính | E2E | P1 |
| TC-LNK-03 | Phụ huynh tạo con, con nhận hồ sơ | PH có hồ sơ | PH thêm con → sinh mã cho con → con (STUDENT mới, **chưa khai hồ sơ**) nhập mã | Hồ sơ có `userId` của con; ghi danh, bài nộp cũ giữ nguyên | E2E | P1 · Có sẵn |
| TC-LNK-04 | Gửi mã qua email | | Sinh mã kèm `email` | `emailSent = true`; Mailpit có thư chứa link `/family/link?id=<linkId>` và mã | E2E | P2 |
| TC-LNK-05 | Mã chỉ hiện một lần | | Sinh mã, gọi lại API đọc mã | Không có API nào trả lại mã; DB chỉ có HMAC | API | P2 |
| TC-LNK-06 | Mã mới thu hồi mã cũ | Mã A còn sống | Sinh mã B cùng chiều → nhập A | 410 `FAMILY_CODE_EXPIRED`; B dùng được | API | P1 |
| TC-LNK-07 | Mã khác chiều không thu hồi nhau | S4 hoặc S2 | PH sinh mã cho con (nếu được) và HS sinh mã giám hộ | Hai mã cùng sống, mỗi mã đúng chiều | API | P3 |
| TC-LNK-08 | Sinh mã đồng thời | | Gửi 5 request sinh mã cùng lúc | Đúng 1 mã còn dùng được, 4 mã `revokedAt` | API | P2 |
| TC-LNK-09 | Mã hết hạn | Mã tạo cách đây > 72 giờ (chỉnh `expiresAt` trong test) | Nhập mã | 410 | API | P1 |
| TC-LNK-10 | Mã đã dùng | Mã đã được nhận | Người khác nhập lại | 410 | API | P1 |
| TC-LNK-11 | Sai 5 lần có `linkId` thì khóa | | Nhập sai 5 lần kèm `linkId` → nhập đúng | Lần 1–4: 422 `attemptsLeft` 4…1; lần 5: `FAMILY_CODE_LOCKED`; nhập đúng sau đó vẫn `LOCKED` | API | P1 |
| TC-LNK-12 | Sai 5 lần không link thì chặn theo tài khoản | | Nhập 6 mã sai liên tiếp | Lần 6 → 429 `FAMILY_CODE_TOO_MANY_TRIES`; sau 1 giờ nhập được lại | API | P1 |
| TC-LNK-13 | Gửi dồn không vượt giới hạn | | Gửi song song 20 mã sai | Tối đa 5 lần được xét; còn lại 429 | API | P2 |
| TC-LNK-14 | Mã đúng nhưng sai chiều, không link | Mã `PARENT_INVITES_CHILD` | Tài khoản PARENT khác nhập mã đó | `FAMILY_CODE_INVALID` và bị đếm (không lộ mã đang sống) | API | P2 |
| TC-LNK-15 | Mã đúng nhưng sai chiều, có link | Như trên | Nhập kèm `linkId` | `FAMILY_CODE_WRONG_ROLE` | API | P3 |
| TC-LNK-16 | `inspect` cũng bị đếm | | `inspect` sai 5 lần không link | Lần 6 → 429 | API | P2 |
| TC-LNK-17 | `inspect` trả đúng thông tin | Mã hợp lệ | `inspect` | Tên học sinh, tên người mời, hạn; **không** trả mã hay dữ liệu khác của học sinh | API | P2 |
| TC-LNK-18 | Đã là phụ huynh | PH đã liên kết | HS sinh mã mới → PH nhập | 409 `FAMILY_ALREADY_LINKED`; mã **không** bị tiêu | API | P2 |
| TC-LNK-19 | Con đã có hồ sơ riêng | Con đã tự đăng ký (S1) | Nhập mã PH tạo | 409 `FAMILY_ALREADY_HAS_PROFILE`; mã không bị đếm sai, không bị tiêu | API | P1 (G3) |
| TC-LNK-20 | Hồ sơ đã có tài khoản | S4 | PH sinh mã cho con | 409 `FAMILY_CHILD_HAS_ACCOUNT` | API | P2 |
| TC-LNK-21 | Người ngoài sinh mã | PH không liên quan | `POST /family/codes` với `studentId` của em khác | 404 | API | P1 |
| TC-LNK-22 | Học sinh sinh mã cho người khác | HS A | `POST /family/codes` với `studentId` của HS B | 404 | API | P1 |
| TC-LNK-23 | Tài khoản TUTOR nhập mã | | TUTOR gọi `/family/codes/accept` | 403 (vai trò) | API | P2 |
| TC-LNK-24 | Hồ sơ đã ẩn danh | Học sinh đã ẩn danh | Nhập mã cũ còn hạn | `FAMILY_CODE_INVALID` | API | P3 |
| TC-LNK-25 | Change record đủ | | Tạo, nhập sai đến khóa, nhập đúng | Có đủ `family-link.create`, khóa, `student.add-parent`; `sentTo` đánh dấu dữ liệu cá nhân | API | P2 |
| TC-LNK-26 | **Phụ huynh giả (G1)** | S1, 15 tuổi | HS tạo tài khoản Google thứ 2, đăng ký PARENT, nhập mã của chính mình → ghi danh lớp có phí | **Sau S6:** liên kết được nhưng ghi danh có phí → 422 `PARENT_NOT_VERIFIED`; phụ huynh hiện ở "Duyệt phụ huynh"; Giáo vụ duyệt rồi mới ghi danh được | API (student-service `family.int.spec.ts`, class-service `enrollments.int.spec.ts`) + E2E (`family.e2e.spec.ts`) | P1 (G1) · **Có sẵn** |
| TC-LNK-27 | Phụ huynh mời phụ huynh thứ hai (G4) | S3 | PH chính tạo "Mời phụ huynh thứ hai" → PH2 nhập mã | **Sau S6:** `inspect` trả `asSecondary: true`; PH2 vào làm phụ huynh **phụ**, PH chính giữ nguyên; phụ huynh phụ tạo mã loại này → 403 `PRIMARY_PARENT_ONLY` | API | P2 (G4) · **Có sẵn** (`family.int.spec.ts`) |
| TC-LNK-29 | Hàng chờ "Duyệt phụ huynh" | PH tự đăng ký `PENDING` | Giáo vụ tìm theo SĐT; từ chối không lý do; từ chối có lý do; PH sửa thông tin; duyệt; duyệt lại | Thấy PH kèm con; không lý do → 400; có lý do → `REJECTED`, PH thấy lý do; sửa → `PENDING`; duyệt → `VERIFIED`, hết chặn; duyệt lại → 409; gia sư mở hàng chờ → 403 | API | P1 · **Có sẵn** (`family.int.spec.ts`) |
| TC-LNK-30 | Migration không chặn dữ liệu cũ | DB có phụ huynh trước S6 | Chạy migration `20261203000000_parent_verification` | Mọi phụ huynh cũ `VERIFIED`; phụ huynh mới tự đăng ký mặc định `PENDING` | API | P2 |
| TC-LNK-31 | Đăng ký học sinh có mã của phụ huynh (Q3) | PH đã tạo hồ sơ con và mã | Tài khoản mới chọn "Tôi là học sinh" → "Có, tôi có mã từ phụ huynh" → nhập mã | Không có hồ sơ thứ hai; hồ sơ của PH thành của con | UI | P2 (G3) |
| TC-LNK-28 | UI trang `/family/link` | Link trong email | Mở link khi **chưa** đăng nhập | Bắt đăng nhập, quay về đúng link, điền sẵn `linkId` | UI | P2 |

### 8.3 Tuổi, người thanh toán, ghi danh có phí

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-AGE-01 | S1 ghi danh lớp có phí | S1, 17 tuổi | Giáo vụ ghi danh lớp `MONTHLY` | 422 `GUARDIAN_REQUIRED`; không có ghi danh, event, hóa đơn | E2E | P1 · Có sẵn |
| TC-AGE-02 | S2 ghi danh lớp có phí | S2 | Như trên | 201 `AWAITING_PAYMENT`; hóa đơn ghi danh về phụ huynh chính | E2E | P1 · Có sẵn |
| TC-AGE-03 | S5 ghi danh lớp có phí | S5 | Như trên | 201; Payer = em; em xem và gửi được hóa đơn | E2E | P1 · Có sẵn |
| TC-AGE-04 | S1 học thử | S1 | Giáo vụ xếp học thử | Được (không cần phụ huynh); không có hóa đơn | E2E | P1 |
| TC-AGE-05 | **G2: tự đăng ký lúc 17, sang 18 chưa liên kết** | S1, dob = 17 tuổi | Đăng ký → sửa `dob` trực tiếp trong DB của test thành ≥ 18 → ghi danh lớp `MONTHLY` → em bấm "Tôi tự thanh toán" → ghi danh lại | **Sau S6:** ghi danh → 422 `PAYER_REQUIRED`; "Tôi tự thanh toán" → `payer = SELF`, Change record `student.self-pay`; ghi danh được, em là người thanh toán. Bấm lại → 409; dưới 18 bấm → 422 | API | P1 (G2) · **Có sẵn** (`family.int.spec.ts`, `enrollments.int.spec.ts`) |
| TC-AGE-05b | ≥ 18 đã có phụ huynh chính bấm "Tôi tự thanh toán" | S6, `payer = PRIMARY_PARENT` | `POST /students/me/self-pay` | 422 `ASK_THE_CENTRE` (BR-ST-05) | API | P2 · **Có sẵn** |
| TC-AGE-06 | S2 sang 18 tuổi | S2 | Qua sinh nhật 18 | Payer vẫn phụ huynh chính (FAM-23); em không còn quyền đọc hóa đơn chỉ đọc (`minor = false`) | API | P2 |
| TC-AGE-07 | Payer `SELF` cần email | Người lớn không có email trong hồ sơ | Giáo vụ đổi `payer = SELF` | 422 | API | P3 |
| TC-AGE-08 | Phụ huynh tạo con ≥ 18 | PH | Thêm con dob = 19 tuổi | `payer = PRIMARY_PARENT` (theo `addChild`); ❓ có nên mặc định `SELF`? | API | P3 |

### 8.4 Quyền xem trong gia đình

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-PRM-01 | Phụ huynh chính xem chi tiết con | S2 | `GET /students/{id}` | Có `payer`, `payerContact`, liên hệ các phụ huynh; **không** có `note` | API | P1 |
| TC-PRM-02 | Phụ huynh phụ xem chi tiết con | S2 có PH2 | Như trên | Không có học phí, không có liên hệ phụ huynh khác, không có `note` | API | P1 |
| TC-PRM-03 | Phụ huynh xem học sinh không phải con | | `GET /students/{otherId}` | **404** (không phải 403) | API | P1 |
| TC-PRM-04 | Học sinh xem học sinh khác | | Như trên | 404 | API | P1 |
| TC-PRM-05 | Phụ huynh phụ mở hóa đơn | | `GET /billing/students/{id}/invoices` | 403 hoặc 404 theo ma trận; menu Học phí không hiện | API + UI | P1 |
| TC-PRM-06 | Học sinh < 18 đọc hóa đơn | S2 | Mở Học phí → bấm "Gửi qua email" / "Ghi nhận" | Đọc được; các nút ghi không hiện; gọi API thẳng → 403 | API + UI | P1 |
| TC-PRM-07 | Buổi nhóm không lộ bạn | Lớp nhóm 3 em | PH em A xem lịch, chuyên cần, bài tập | Chỉ dữ liệu của A; không có tên B, C | API | P1 |
| TC-PRM-08 | Danh bạ không lộ liên lạc gia sư | | `GET /tutors/directory/{id}` (khách, HS, PH) | JSON không có email, SĐT, file, số hiệu, GPA, đơn giá công | API | P1 · Có sẵn |
| TC-PRM-09 | Phụ huynh nhiều con, chọn "Tất cả" | PH có 2 con | Mở Hoạt động, Lịch | Gộp đúng 2 em, mỗi mục ghi tên em | UI | P2 |
| TC-PRM-10 | Lý do xin nghỉ không lộ ra dòng thời gian | Có đơn xin nghỉ | Gia đình, gia sư lớp khác xem dòng thời gian | Không có lý do xin nghỉ / phản ánh (BR-AC-04) | API | P2 |
| TC-PRM-11 | Gia sư không sửa học sinh / phụ huynh (A1) | Gia sư đang dạy em (một mình) | `PATCH /students/{id}`, `POST` / `DELETE /students/{id}/parents`, `POST /parents`, `PATCH /parents/{id}` | 403 cả năm; Giáo vụ làm được; gia sư vẫn đổi trạng thái theo BR-ST-09 | API | P1 · **Có sẵn** (`students.int.spec.ts`, `tutor-access.int.spec.ts`) |

### 8.5 Xem như con (UC-F04)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-ACT-01 | Phụ huynh nộp bài thay con | S3 trong lớp có bài tập | PH nộp ảnh | `SUBMITTED`, `actedBy = PH`; gia sư thấy "phụ huynh nộp thay" | E2E + UI | P1 |
| TC-ACT-02 | Phụ huynh sửa hồ sơ người học thay con | S3 | `PUT /students/{id}/learning-profile` | 200, ghi `actedBy` | API | P2 |
| TC-ACT-03 | Phụ huynh phụ cũng xem như con được | S3 có PH2 | PH2 nộp bài | Được, `actedBy = PH2` (❓ có muốn chỉ phụ huynh chính?) | API | P3 |
| TC-ACT-04 | Lịch sử giữ khi con nhận hồ sơ | S3 có bài đã chấm, đã điểm danh | Con nhận hồ sơ (TC-LNK-03) | Con thấy đủ bài cũ, điểm, chuyên cần | E2E | P1 |
| TC-ACT-05 | Con đã có tài khoản, phụ huynh vẫn nộp thay (FAM-43) | S4 | PH nộp bài | Được, ghi `actedBy` (đã chốt Q5) | API | P3 |
| TC-ACT-06 | Phụ huynh không xem được con nhà khác qua "Xem như con" | | Đổi `studentId` trên URL | 404 | API + UI | P1 |

### 8.6 Hồ sơ người học và khảo sát

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-PRF-01 | Học sinh lưu hồ sơ người học | | Lưu trường, khối, `MOET`, mục tiêu, phường/xã, `ONLINE`, 3 khung giờ rảnh | 200; đọc lại đúng | API | P1 |
| TC-PRF-02 | Khu vực nước ngoài | | `ABROAD` + quốc gia + múi giờ `Europe/Berlin` | 200; múi giờ không hợp lệ → 400 | API | P2 |
| TC-PRF-03 | Gia sư đang dạy đọc, không sửa | Gia sư có ghi danh với em | GET → 200; PUT → 403 | | API | P1 |
| TC-PRF-04 | Gia sư không dạy em | | GET | 404 | API | P1 |
| TC-PRF-05 | Gia sư học thử không đọc | Chỉ có lớp `TRIAL` với em | GET | 404 (học thử không thành "đang dạy") | API | P2 |
| TC-PRF-06 | Khảo sát đầu vào lưu nguyên | | Gửi khảo sát Toán (tự đánh giá 2, điểm gần nhất 6,5, phần yếu) | Lưu nguyên, không có điểm tự chấm | API | P2 |
| TC-PRF-07 | Khớp lịch trên catalog | Hồ sơ có giờ rảnh T2, T4 19:00–21:00 | Mở catalog | Lớp T2 19:00 hiện "Khớp 1/2"; sắp xếp theo mức khớp | E2E + UI | P2 |

### 8.7 Tìm kiếm, yêu thích, đề xuất cho phụ huynh (UC-F05)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-DSC-01 | Khách xem catalog, danh bạ | Chưa đăng nhập | Mở `/search` | Thấy lớp, gia sư, học phí dự kiến; bấm "Yêu thích" → mời đăng nhập | UI | P1 |
| TC-DSC-02 | Lưu yêu thích | HS | Lưu 1 lớp, 1 gia sư | Hiện trong Yêu thích | API | P2 |
| TC-DSC-03 | Lớp đóng sau khi lưu | Lớp đã lưu | Đóng lớp | Vẫn trong danh sách, ghi "ngừng nhận học sinh" | API | P3 |
| TC-DSC-04 | S2 gửi đề xuất, phụ huynh chính đồng ý | S2 | HS gửi đề xuất → PH chính đồng ý | `APPROVED`; có `LearningRequest SUBMITTED` | E2E | P1 · Có sẵn |
| TC-DSC-05 | Phụ huynh chính từ chối | S2 | Từ chối không lý do → có lý do | Không lý do → 400; có lý do → `DECLINED`, HS thấy lý do | API + UI | P1 |
| TC-DSC-06 | Phụ huynh phụ không duyệt | S2 có PH2 | PH2 thấy đề xuất, bấm đồng ý | Thấy được; đồng ý → 403 | API | P1 |
| TC-DSC-07 | S1 gửi đề xuất | S1 | Gửi | 422 `GUARDIAN_REQUIRED` | API | P1 |
| TC-DSC-08 | S5 gửi đề xuất | S5 | Gửi | 422 `NOT_A_MINOR`; UI dẫn sang gửi yêu cầu học | API + UI | P1 |
| TC-DSC-09 | Đề xuất trùng | Đã có đề xuất đang chờ cùng lớp | Gửi lại | 409 | API | P2 |
| TC-DSC-10 | Lớp đóng khi đề xuất đang chờ (G6) | Đề xuất `PENDING` | Đóng lớp → PH chính đồng ý | **Sau S6:** 422 `CLASS_NOT_LISTED`; đề xuất vẫn `PENDING`; không có yêu cầu học | API | P2 (G6) · **Có sẵn** (`discovery.int.spec.ts`) |
| TC-DSC-11 | Đồng ý và tạo yêu cầu học trong cùng transaction | | Làm class-service lỗi giữa chừng (test) | Không có trạng thái `APPROVED` mà thiếu yêu cầu học | API | P3 |

### 8.8 Yêu cầu học và học thử, phía gia đình (UC-F06)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-REQ-01 | Phụ huynh chính gửi phiếu kèm khảo sát | S2 | Gửi phiếu | `SUBMITTED`; khảo sát có `learningRequestId` | E2E | P1 |
| TC-REQ-02 | Học sinh < 18 gửi phiếu | S2 | Gửi | 422 `ASK_A_PARENT` | API | P1 |
| TC-REQ-03 | Phụ huynh phụ gửi phiếu | | Gửi | 403 | API | P1 |
| TC-REQ-04 | Trùng môn đang mở | Có yêu cầu Toán `MATCHING` | Gửi yêu cầu Toán nữa | 409; môn khác thì được | API | P2 |
| TC-REQ-05 | Gia đình chọn gia sư | `PROPOSED` 3 đề xuất | PH chính chọn 1 | Đề xuất đó `CHOSEN`, 2 cái còn lại `NOT_CHOSEN` | API | P1 |
| TC-REQ-06 | Học sinh < 18 chọn gia sư | | HS bấm chọn | 403 | API | P2 |
| TC-REQ-07 | Gia đình không thấy đơn giá công, lý do nội bộ | Giáo vụ đổi gia sư kèm lý do | PH xem yêu cầu | Không có đơn giá, không có lý do đổi | API | P1 |
| TC-REQ-08 | Chấm phù hợp trước khi học | `TRIAL_SCHEDULED` | Gửi 1–5 | 409 `TRIAL_NOT_HELD` | API | P2 |
| TC-REQ-09 | Học thử không có hóa đơn | Học thử xong | Xem Học phí | Không có hóa đơn nào cho lớp `TRIAL` | E2E | P1 · Có sẵn (matching) |
| TC-REQ-10 | Gia đình hủy yêu cầu | `MATCHING` | Hủy kèm lý do | `CANCELLED`; lớp học thử (nếu có) đóng, buổi tương lai hủy | API | P2 |
| TC-REQ-11 | Gia sư học thử không thấy liên lạc | Học thử | Gia sư xem yêu cầu | Phường/xã, không SĐT, email, ngân sách, ghi chú gia đình | API | P1 |

### 8.9 Lớp học trực tuyến, phía học sinh (UC-F07)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-LMS-01 | Nộp đúng hạn | Bài hạn ngày mai | Nộp văn bản + 2 ảnh | `SUBMITTED` | API | P1 |
| TC-LMS-02 | Nộp muộn được phép | `allowLate = true`, quá hạn | Nộp | `LATE` | API | P1 |
| TC-LMS-03 | Nộp muộn không được phép | `allowLate = false`, quá hạn | Nộp | 422 | API | P1 |
| TC-LMS-04 | Làm lại sau khi trả bài | `RETURNED`, đã quá hạn | Nộp lại | Nhận; trạng thái sau nộp theo quy định | API | P2 |
| TC-LMS-05 | Nộp sau khi đã chấm | `GRADED` | Nộp | Từ chối | API | P1 |
| TC-LMS-06 | Giới hạn tệp | | 6 tệp; 1 tệp 5,1 MB; 1 tệp `.mp4` đổi đuôi `.pdf` | Từ chối cả 3 (kiểm tra theo byte đầu) | API | P1 |
| TC-LMS-07 | Link phòng học theo giờ | Buổi online 19:00–20:30 | Gọi lúc 18:40, 18:46, 20:31 | 18:40 không có link; 18:46 có; sau buổi không có | API | P1 |
| TC-LMS-08 | Học sinh đã rút | Rút khỏi lớp hôm qua | Xem bài cũ; xem tài liệu đăng hôm nay; nộp bài mới | Xem được bài cũ; không thấy tài liệu mới; nộp → từ chối; không có link | API | P1 |
| TC-LMS-09 | Học sinh lớp khác | | Mở bài tập của lớp khác | 404 | API | P1 |
| TC-LMS-10 | Không thấy bài bạn cùng lớp | Lớp nhóm | `GET` bài nộp | Chỉ bài của mình | API | P1 |
| TC-LMS-11 | Báo cáo tháng | Tháng có 8 buổi (6 có mặt, 1 trễ, 1 vắng), 4 bài (3 đúng hạn) | Mở Tiến trình | Chuyên cần 87,5% (7/8), đúng hạn 75%; điểm thang 10; xu hướng so tháng trước | API + UI | P2 |

### 8.10 Xin nghỉ (UC-F08)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-LV-01 | Phụ huynh báo nghỉ ≥ 24 giờ | Buổi sau 30 giờ | Gửi đơn → gia sư điểm danh "vắng" | Đơn `ACCEPTED`, `late = false`; điểm danh `EXCUSED`; không phí, không công cho em | E2E | P1 |
| TC-LV-02 | Phụ huynh báo nghỉ < 24 giờ | Buổi sau 3 giờ | Như trên | `late = true`; điểm danh `ABSENT`; thu phí theo `chargeAbsent`; không công cho em | E2E | P1 · Có sẵn (attendance-pay) |
| TC-LV-03 | Biên 24 giờ | Buổi sau đúng 24 giờ 0 phút; và 23 giờ 59 phút | Gửi đơn | 24:00 → `late = false`; 23:59 → `late = true` | API | P1 |
| TC-LV-04 | Học sinh < 18 tự gửi, phụ huynh chính đồng ý | S2, buổi sau 48 giờ | HS gửi lúc T; PH đồng ý lúc T+30 giờ (còn 18 giờ) | `PENDING_PARENT` → `ACCEPTED`; mốc 24 giờ tính từ **T** → `EXCUSED` | API | P1 |
| TC-LV-05 | Phụ huynh chưa trả lời tới giờ học | S2 | HS gửi đơn ≥ 24 giờ; PH không làm gì; gia sư điểm danh vắng | Tính như báo < 24 giờ → `ABSENT` | API | P1 |
| TC-LV-06 | Phụ huynh từ chối | S2 | PH từ chối; em không đến | Coi như không có đơn; gia sư chọn trạng thái | API | P2 |
| TC-LV-07 | Phụ huynh phụ trả lời đơn của con | S2 có PH2 | PH2 đồng ý | 403 `PRIMARY_PARENT_ONLY` | API | P1 |
| TC-LV-08 | Học sinh ≥ 18 tự gửi | S5 | Gửi | `ACCEPTED` ngay | API | P2 |
| TC-LV-09 | Gửi sau giờ bắt đầu | Buổi đang diễn ra | Gửi | 422 `SESSION_STARTED` | API | P1 |
| TC-LV-10 | Hai đơn cùng buổi | Có đơn còn hiệu lực | PH2 gửi tiếp | 409 `LEAVE_EXISTS` | API | P2 |
| TC-LV-11 | Rút đơn | Đơn của HS | PH2 rút → 403; PH chính rút → OK; HS rút đơn của mình → OK | | API | P2 |
| TC-LV-12 | Em vẫn đến lớp | Có đơn `ACCEPTED` | Gia sư chọn `PRESENT` | Giữ `PRESENT`, tính phí bình thường | API | P2 |
| TC-LV-13 | Người ngoài gia đình gửi đơn | | PH khác gửi đơn cho em | 404 | API | P1 |
| TC-LV-14 | Học sinh không thuộc lớp ngày đó | Em vào lớp từ tuần sau | Gửi đơn buổi tuần này | 404 | API | P3 |
| TC-LV-15 | Học sinh sang 18 tuổi khi đơn đang chờ | S2, đơn `PENDING_PARENT`, mai sinh nhật 18 | Qua sinh nhật, trước giờ học | ❓ Đơn vẫn chờ phụ huynh hay tự `ACCEPTED`? Ghi lại kết quả thật để chốt | API | P3 |

### 8.11 Xác nhận buổi, phản ánh, đánh giá (UC-F09)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-CF-01 | Khung mở khi có đủ điểm danh + tóm tắt | | Gia sư điểm danh; chưa có tóm tắt → chưa có xác nhận; ghi tóm tắt → có | Hạn = lúc có tóm tắt + 48 giờ | E2E | P1 |
| TC-CF-02 | Phụ huynh chính xác nhận kèm đánh giá | S2, em có mặt | Xác nhận, 5 sao + nhận xét | `CONFIRMED`; đánh giá `PENDING` chờ Giáo vụ; công `CLEARED` | E2E | P1 |
| TC-CF-03 | Học sinh < 18 xác nhận | S2 | Bấm xác nhận | 403 `NOT_THE_CONFIRMER`; UI không hiện nút | API + UI | P1 |
| TC-CF-04 | Phụ huynh phụ xác nhận | | Như trên | 403 | API | P1 |
| TC-CF-05 | Học sinh ≥ 18 xác nhận | S5 | Xác nhận | `CONFIRMED` | API | P1 |
| TC-CF-06 | Tự xác nhận sau 48 giờ | | Chạy job sau hạn | `AUTO_CONFIRMED`; xác nhận sau đó → 422 `CONFIRMATION_CLOSED` | API | P1 |
| TC-CF-07 | Phản ánh giữ công | | PH chính phản ánh (có lý do) | `DISPUTED`; công `DISPUTED`; Giáo vụ thấy trên bảng điều khiển | E2E | P1 · Có sẵn (attendance-pay) |
| TC-CF-08 | Phản ánh không lý do | | Gửi rỗng | 400 | API | P2 |
| TC-CF-09 | Giáo vụ chấp nhận phản ánh, sửa điểm danh | `DISPUTED`, em bị ghi `ABSENT` | `UPHOLD` + `EXCUSED` + ghi chú | `UPHELD`; `AttendanceCorrected`; phí điều chỉnh; gia đình thấy ghi chú | E2E | P1 |
| TC-CF-10 | Giáo vụ bác bỏ | | `DISMISS` + ghi chú | `DISMISSED`; công `CLEARED` | API | P2 |
| TC-CF-11 | Gia sư sửa điểm danh sau khi gia đình xác nhận | `CONFIRMED` | Gia sư đổi `PRESENT → LATE` trong hạn 48 giờ | Xác nhận về `PENDING`, hạn mới; chỉ sửa ghi chú thì không đổi | API | P1 |
| TC-CF-12 | Gia sư sửa khi đã bị phản ánh | `DISPUTED` | Gia sư lưu phiếu đổi trạng thái em | 409 `ATTENDANCE_UNDER_REVIEW` | API | P1 |
| TC-CF-13 | Đánh giá 2 lần trong tháng | Đã đánh giá gia sư X tháng này | Xác nhận buổi khác kèm đánh giá | 409 `RATING_LIMIT`; xác nhận không kèm đánh giá vẫn được | API | P2 |
| TC-CF-14 | Đánh giá khi em vắng | Em `ABSENT` | Xác nhận kèm đánh giá | Không cho đánh giá | API | P2 |
| TC-CF-15 | Công khai không có tên học sinh | Giáo vụ duyệt | Xem danh bạ | Điểm trung bình cập nhật; nhận xét không có tên / id học sinh | API | P1 |
| TC-CF-16 | S6: em và phụ huynh chính cùng trả lời (G8) | S6 | Em xác nhận → PH chính phản ánh | **Hiện tại:** PH bị 409 (đã trả lời). Ghi lại để chốt G8 | API | P3 |

### 8.12 Học phí phía gia đình (UC-F10)

| ID | Tiêu đề | Tiền điều kiện | Bước | Kết quả mong đợi | Lớp | Ưu tiên |
|---|---|---|---|---|---|:-:|
| TC-BIL-01 | Payer xem mọi hóa đơn đã phát hành | Có hóa đơn `PAID`, `ISSUED` | Mở Học phí | Thấy cả hai; không thấy `DRAFT` | API | P1 |
| TC-BIL-02 | VietQR về tài khoản trung tâm | Hóa đơn còn nợ | Mở chi tiết | QR của `BILLING_BANK_*`, số tiền = còn nợ, nội dung có mã hóa đơn | API | P1 |
| TC-BIL-03 | Gửi hóa đơn qua email | Payer | Gửi 4 lần trong 1 giờ | 3 lần đầu OK (Mailpit có thư), lần 4 bị chặn | API | P2 |
| TC-BIL-04 | Học sinh < 18 gửi email hóa đơn | S2 | Gửi | Từ chối | API | P2 |
| TC-BIL-05 | Đổi phụ huynh chính khi có hóa đơn đang nợ | Giáo vụ đổi PH chính | PH cũ, PH mới xem hóa đơn | PH mới thấy; PH cũ không; email hóa đơn gửi PH mới | API | P2 |
| TC-BIL-06 | Phụ huynh nhiều con | PH là chính của 2 con | Mở Học phí, chọn từng con | Đúng hóa đơn từng em | UI | P2 |

### 8.13 Kịch bản đầu cuối nên quay video demo

1. **"Học sinh chủ động":**
   - Học sinh 15 tuổi tự đăng ký Google, tìm gia sư, lưu yêu thích.
   - Bị chặn khi cần phụ huynh, nên sinh mã mời phụ huynh.
   - Phụ huynh đăng nhập, nhập mã, duyệt đề xuất của con.
   - Giáo vụ ghép gia sư, xếp học thử, rồi ghi danh chính thức.
   - Phụ huynh trả hóa đơn ghi danh bằng VietQR, Giáo vụ ghi nhận.
   - Học sinh vào lớp, nộp bài, nhận điểm.
2. **"Con nhỏ":**
   - Phụ huynh tạo hồ sơ con 8 tuổi, nộp bài thay con ("Xem như con").
   - Một năm sau con có Gmail, nhận hồ sơ bằng mã, thấy đủ lịch sử.
3. **"Báo nghỉ và phản ánh":**
   - Con tự xin nghỉ trước 30 giờ, phụ huynh đồng ý: nghỉ có phép.
   - Báo nghỉ sát giờ lần sau: vẫn tính phí.
   - Phụ huynh phản ánh một buổi bị ghi sai, Giáo vụ sửa, phí được điều chỉnh.

## 9. Câu hỏi cần chốt

Tất cả đã **chốt** ngày 2026-12-02 (chủ dự án giao cho nhóm chọn, ưu tiên không phá chương trình).

| # | Câu hỏi | Quyết định | Trạng thái |
|---|---|---|---|
| Q1 | G1: xác minh phụ huynh chính của học sinh < 18 bằng cách nào? | (a) Giáo vụ / Admin duyệt phụ huynh chính trước lần ghi danh **có phí** đầu tiên của con (422 `PARENT_NOT_VERIFIED`); trang "Duyệt phụ huynh"; mọi phụ huynh đang có coi như đã duyệt | ✅ Đã làm |
| Q2 | G2: học sinh tự đăng ký sang 18 tuổi mà chưa có phụ huynh thì Payer là ai? | (b) Chặn ghi danh có phí bằng 422 `PAYER_REQUIRED`; chính em bấm "Tôi tự thanh toán" để chuyển `SELF` (Change record). Không đổi dữ liệu ngầm | ✅ Đã làm |
| Q3 | G3: có làm công cụ gộp hồ sơ không, hay chỉ sửa màn đăng ký để nhập mã trước? | Sửa màn đăng ký: hỏi "Bạn có mã mời từ phụ huynh?" trước họ tên, ngày sinh. Công cụ gộp hồ sơ: để sau | ✅ Đã làm (gộp hồ sơ 📌 để sau) |
| Q4 | G4: cho phụ huynh chính mời phụ huynh thứ hai? | Có; người nhận luôn là phụ huynh phụ | ✅ Đã làm |
| Q5 | FAM-43: con đã có tài khoản thì phụ huynh còn nộp bài thay được không? | Giữ nguyên: được, ghi `actedBy`, gia sư thấy "phụ huynh nộp thay" | ✅ Giữ nguyên code |
| Q6 | G7: học sinh ≥ 18 có được tự gỡ phụ huynh phụ không? | Có | 📌 Đã chốt, chưa làm code |
| Q7 | G8: với S6, ai là người xác nhận buổi? | Payer | 📌 Đã chốt, chưa làm code |
| Q8 | G10: tuổi tối thiểu được tự đăng ký? | 13 tuổi; dưới 13 phụ huynh tạo hồ sơ | 📌 Đã chốt, chưa làm code (code vẫn 3–100) |
| Q9 | TC-LV-15: đơn `PENDING_PARENT` khi em vừa đủ 18? | Xử lý theo tuổi **lúc gửi đơn**: vẫn chờ phụ huynh chính | 📌 Đã chốt, chưa làm code (cần chạy TC-LV-15 để biết code đang làm gì) |
| Q10 | G6: đề xuất cho phụ huynh có hết hạn không? | (a) Khi phụ huynh đồng ý, kiểm tra lại lớp còn trong catalog, không còn thì báo lỗi rõ ràng. (b) Trạng thái `WITHDRAWN` / `EXPIRED`: để sau | ✅ (a) đã làm · 📌 (b) để sau |
| Q11 | G5, G9: gia đình muốn đổi phụ huynh chính, sửa ngày sinh...? | Nút "Yêu cầu trung tâm sửa" tạo việc trong hàng chờ Giáo vụ | 📌 Đã chốt, chưa làm code |

## 10. Đề xuất thứ tự làm

**Đã xong ở S6 (2026-12-02):**
1. ~~Chạy kiểm tra TC-AGE-05 (G2) và TC-LNK-26 (G1)~~: đã viết thành test integration (student-service, class-service) và sửa cả hai lỗ hổng mức Cao (Q1a, Q2b).
2. ~~Chốt Q1–Q11~~: xem §9.
3. ~~Làm Q3, Q4, Q10a và A1~~.

**Còn lại, theo thứ tự đề xuất:**
1. Chạy bộ E2E đầy đủ (`pnpm test:e2e:host`) sau khi gộp S6: các test `family`, `matching`, `timgiasu` đã thêm bước Giáo vụ duyệt phụ huynh nhưng chưa chạy lại trong S6 (chế độ kiểm thử nhẹ).
2. Viết các test P1 còn thiếu ở §8 (phần lớn là API integration ở student, schedule, class), đặc biệt §8.10 (xin nghỉ) và §8.11 (xác nhận buổi).
3. Q11 (nút "Yêu cầu trung tâm sửa" + hàng chờ Giáo vụ), Q6 (học sinh ≥ 18 tự gỡ phụ huynh phụ), Q7 (Payer xác nhận buổi ở dạng S6).
4. Q8 (tuổi tự đăng ký tối thiểu 13), Q9 (chạy TC-LV-15 rồi sửa theo tuổi lúc gửi đơn), Q10b (`WITHDRAWN` / `EXPIRED`), công cụ gộp hồ sơ (G3a), tỉnh/thành bắt buộc trên phiếu yêu cầu học (A2).
5. Các mục P2 / P3 khi còn thời gian.

Phần mình (Trung Tâm) nhận được ngay: viết test UI Playwright cho §8.2, §8.4, §8.10 và §8.11.
