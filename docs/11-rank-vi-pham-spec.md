# 11. Spec rank gia sư, vi phạm, scan chứng chỉ và form chọn sẵn

> Trạng thái: **đã chốt với chủ dự án 2026-12-01**, chưa cài đặt. Theo dõi ở issue #97 (các phần việc #98–#107, mục 8). Quyết định tóm tắt ở [ADR-0011](adr/0011-tutor-rank-and-violations.md).
> Thuật ngữ chuẩn nằm trong [GLOSSARY.md](../GLOSSARY.md) (mục "Rank và vi phạm"). "Gia sư" là `Tutor`.

Bốn yêu cầu của chủ dự án:

1. Giảm thao tác nhập tay: mọi trường có giá trị chọn sẵn và mặc định; chỉ khi chọn **"Khác"** mới cho gõ tay.
2. Lấy thông tin chứng chỉ của gia sư bằng cách **scan** ảnh / PDF rồi trích các trường cần thiết.
3. **Công gia sư theo rank**: rank càng cao, đơn giá mỗi giờ càng cao; lên rank theo số buổi được đánh giá tốt.
4. **Quy định và vi phạm**: mỗi loại lỗi tối đa 3 lần với mức phạt tăng dần; quá 3 lần thì dừng hợp tác; buổi có vi phạm không được tính lên rank.

## 1. Quyết định đã chốt

| # | Quyết định | Nguồn |
|---|---|---|
| R1 | **Công buổi = đơn giá rank mỗi giờ × số giờ của buổi** (`endsAt − startsAt`). Thay hẳn `PayRate` theo lớp do Admin đặt: không phụ thuộc môn, khối, sĩ số, hình thức. Buổi 2 giờ ở rank 1 = 100.000 đ | Chủ dự án |
| R2 | **13 rank**: rank 1 = 50.000 đ/giờ, mỗi rank +25.000 đ, rank 13 = 350.000 đ/giờ. Lên một rank mỗi **25 buổi tốt** (rank *n* cần 25 × (*n* − 1) buổi tốt; rank 13 cần 300) | Chủ dự án (thêm rank 13) |
| R3 | **Buổi tốt**: buổi đã dạy (`COMPLETED`), gia đình đã xác nhận (`CLEARED`), có ít nhất một điểm sao và **trung bình sao của buổi ≥ 4**, và **không có vi phạm đã xác nhận** gắn với buổi. Buổi không ai chấm sao thì không tính | Chủ dự án |
| R4 | **Chấm sao từng buổi**: bỏ giới hạn một lần mỗi học sinh – gia sư – tháng (BR-TU-05 cũ). Mỗi xác nhận buổi (mỗi học sinh, mỗi buổi) có thể kèm một điểm 1–5. Lớp nhóm: lấy trung bình các lượt chấm của buổi | Chủ dự án |
| R5 | Rank **không bao giờ giảm**. Gia sư đang có được **tính lại từ lịch sử** (buổi tốt theo R3 trên dữ liệu đã có) | Chủ dự án |
| R6 | **Sáu loại vi phạm** (mục 4.1), phát hiện bằng nút **Vào lớp / Bắt đầu / Kết thúc** trong app và báo cáo của gia đình | Chủ dự án |
| R7 | Đếm **theo từng loại vi phạm**, suốt thời gian hợp tác: lần 1 nhắc nhở; lần 2 không trả công buổi vi phạm; lần 3 không trả công buổi vi phạm + **trừ 100.000 đ** vào lần nhận lương kế tiếp; quá 3 lần: thông báo **dừng hợp tác** | Chủ dự án |
| R8 | "Không công" là **chỉ buổi vi phạm** được tính 0 đ, không phải cả lớp | Chủ dự án |
| R9 | Hệ thống tạo vi phạm ở trạng thái **chờ duyệt**; gia sư được **giải trình**; **Giáo vụ xác nhận** thì mới tính lần và áp phạt. Quá 3 lần: gia sư nhận thông báo, **Admin** quyết định tạm ngưng (`SUSPENDED`) | Chủ dự án |
| R10 | Ngưỡng: đi trễ **quá 10 phút**; kết thúc sớm **hơn 15 phút**; vào lớp mà **quá 15 phút** chưa bắt đầu; tóm tắt buổi **quá 7 ngày** sau khi buổi kết thúc; bài nộp chưa chấm **quá 7 ngày** sau hạn nộp; gia sư hủy buổi **dưới 3 giờ** trước giờ bắt đầu | Chủ dự án |
| R11 | Scan chứng chỉ bằng **Claude API (vision)**. Kết quả chỉ **điền sẵn form**; gia sư kiểm tra, sửa rồi mới gửi như hiện nay | Chủ dự án |
| R12 | **Mọi form trong app** (mọi vai trò) theo mẫu chọn sẵn + mặc định + "Khác" | Chủ dự án |

### Giả định (chưa hỏi riêng; đổi được trước khi cài)

| # | Giả định |
|---|---|
| G1 | Lương kỳ sau ít hơn 100.000 đ thì phần còn lại **trừ dồn** sang các kỳ tiếp theo, không bao giờ làm kỳ lương âm |
| G2 | Buổi **học thử** cũng trả theo rank (thay "đủ đơn giá của đề xuất", C3). Bỏ đơn giá công khi đề xuất gia sư (`PAY_RATE_REQUIRED` không còn) |
| G3 | Từ lần thứ 4 trở đi của một loại lỗi, mỗi lần vẫn áp phạt như lần 3 cho tới khi Admin quyết định |
| G4 | Gia đình hủy buổi, hoặc gia sư hủy từ 3 giờ trở lên trước giờ học: **không** là vi phạm. Hủy sát giờ không có công sẵn, nên "không công" ở lần 2 không đổi gì; lần 3 vẫn trừ 100.000 đ |
| G5 | Điểm sao **không kèm nhận xét** tự được duyệt; có nhận xét thì chờ Giáo vụ duyệt như hiện nay (để Giáo vụ không phải duyệt từng buổi). Rank chỉ tính điểm đã duyệt; điểm bị từ chối không tính |
| G6 | Danh bạ gia sư vẫn hiện điểm trung bình và nhận xét đã duyệt, nay gom từ điểm từng buổi. **Rank không công khai** với gia đình (chỉ gia sư, Giáo vụ, Admin thấy) |
| G7 | Vi phạm được xác nhận **sau khi** buổi đã được tính là buổi tốt thì buổi bị trừ khỏi số buổi tốt; rank đã đạt vẫn giữ (R5) |
| G8 | Gia sư không bấm "Kết thúc" thì không có dữ liệu để phát hiện kết thúc sớm; gia đình vẫn báo cáo được |

## 2. Hiện có và chỗ phải đổi

| Phần | Hiện có | Đổi |
|---|---|---|
| Đơn giá công | `PayRate(classId, effectiveFrom, amount)` ở billing, Admin đặt theo lớp; học thử lấy `trialPay` của đề xuất | Bỏ: công tính từ rank của gia sư tại thời điểm dạy và thời lượng buổi |
| Công từng buổi | `WorkItem.rate` = đơn giá buổi, `amount` = rate khi có người có mặt | `rate` = đơn giá giờ theo rank, thêm `minutes`, `rank`; `amount` = rate × giờ, hoặc 0 khi bị phạt |
| Đánh giá | `TutorRating` một lần mỗi học sinh – gia sư – tháng, gửi kèm xác nhận buổi | Mỗi xác nhận một điểm, bỏ unique theo tháng |
| Bắt đầu buổi | `POST /sessions/{id}/start` (SCHEDULED → IN_PROGRESS từ 15 phút trước giờ) | Ghi thêm `startedAt`; thêm `join` và `end` |
| Link lớp | Link Meet / Zoom ở academic-service, gia sư mở trực tiếp | Nút "Vào lớp" gọi `join` rồi mở link; lớp `OFFLINE` là nút "Đã tới lớp" |
| Hủy buổi | Gia sư / trung tâm hủy, `cancelReason` | Ghi `cancelledBy`, `cancelledAt` để phát hiện hủy sát giờ |
| Chứng chỉ | Gia sư gõ tay loại, tên, nơi cấp, nước, số, điểm, ngày | Thêm nút "Scan" điền sẵn |

## 3. Rank và công (R1–R5)

### 3.1 Dữ liệu (schedule-service)

schedule-service có đủ dữ liệu để quyết định buổi tốt: trạng thái buổi, xác nhận, điểm sao, vi phạm. Vì vậy rank nằm ở đây.

- `SessionRating`: điểm 1–5 của một xác nhận buổi (đổi từ `TutorRating`, giữ bảng, bỏ `@@unique([studentId, tutorId, month])`, thêm unique `confirmationId` như cũ).
- `TutorRank(tutorId, rank, goodSessions, updatedAt)` và `TutorRankChange(tutorId, from, to, at, sessionId)` (lịch sử, để công biết rank tại thời điểm dạy).
- `GoodSession(sessionId, tutorId, countedAt)`: buổi đang được tính; xóa khi có vi phạm xác nhận sau (G7).

### 3.2 Khi nào một buổi được đánh giá

Một buổi được xét khi **mọi** xác nhận của buổi đã đóng (CONFIRMED / AUTO_CONFIRMED / DISMISSED / UPHELD) **và** đã qua mốc tóm tắt (7 ngày sau `endsAt`, để vi phạm tóm tắt trễ kịp phát hiện). Job mỗi giờ xét các buổi đủ điều kiện:

- Có vi phạm `CONFIRMED` hoặc `PENDING` gắn với buổi → chưa tính (PENDING bị bác thì xét lại).
- Trung bình điểm đã duyệt ≥ 4 → thêm `GoodSession`, tăng `goodSessions`; nếu đủ mốc thì `rank + 1`, ghi `TutorRankChange`, phát `TutorRankChanged { tutorId, rank, ratePerHour, effectiveAt }`.

Bài tập chưa chấm (hạn + 7 ngày) có thể đến muộn hơn: vi phạm xác nhận sau đó chỉ trừ `goodSessions` (G7).

### 3.3 Bậc lương

`RANK_RATES` trong `@tms/contracts`: `[50_000, 75_000, …, 350_000]` (13 mức), một nơi duy nhất cho cả backend và frontend. Đổi bậc lương là đổi hằng số này (kèm migration nếu cần áp lại); chưa có màn hình chỉnh.

### 3.4 Tính công (billing-service)

- billing giữ bản sao `TutorRankHistory` từ `TutorRankChanged`, và thời lượng buổi từ `SessionChanged` (`startsAt`, `endsAt`).
- `WorkItem` của buổi: `rank` = rank của gia sư tại `startsAt`, `rate` = `RANK_RATES[rank − 1]`, `minutes` = thời lượng, `amount = round(rate × minutes / 60)` khi có người có mặt (BR-PY-01 giữ nguyên), 0 khi bị phạt (mục 4.4).
- Buổi học thử: như buổi thường (G2). Bỏ `PUT /learning-requests/{id}/matches/{matchId}/pay-rate`, `PUT /billing/payroll/rates`, `ClassCreated.trialPay`, lỗi `PAY_RATE_REQUIRED`.
- Dữ liệu cũ: `WorkItem` đã vào kỳ lương (`payoutId` có) giữ nguyên. `WorkItem` chưa vào kỳ nào được tính lại theo rank khi migration chạy (lần đầu tính rank cho gia sư cũ, R5). Bảng `pay_rates` giữ lại một thời gian để đối chiếu, không đọc nữa.

### 3.5 Màn hình

- Gia sư (`/tutor/pay` và trang chủ): rank hiện tại, đơn giá/giờ, số buổi tốt, còn bao nhiêu buổi tới rank sau, danh sách buổi gần đây (tốt / không đủ sao / chưa chấm / có vi phạm).
- Giáo vụ, Admin: cột rank trong danh sách gia sư, trang chi tiết gia sư có lịch sử rank.
- Gia đình: màn xác nhận buổi có ô chấm sao (mặc định để trống; R12: chọn số sao, nhận xét là tùy chọn).

## 4. Vi phạm (R6–R10)

### 4.1 Loại vi phạm

| Mã | Tên | Phát hiện | Gắn với buổi |
|---|---|---|---|
| `LATE_START` | Đi trễ | `startedAt > startsAt + 10 phút`; hoặc gia đình báo | Buổi đó |
| `EARLY_END` | Kết thúc sớm | `endedAt < endsAt − 15 phút`; hoặc gia đình báo | Buổi đó |
| `IDLE_AFTER_JOIN` | Vào lớp không bắt đầu | Có `joinedAt`, và `startedAt` trống hoặc `> joinedAt + 15 phút` | Buổi đó |
| `LATE_NOTES` | Tóm tắt buổi quá hạn | Buổi `COMPLETED`, `notesAt` trống hoặc `> endsAt + 7 ngày` (job) | Buổi đó |
| `UNGRADED_HOMEWORK` | Không chấm bài | Bài nộp `SUBMITTED` / `LATE` chưa chấm khi `dueAt + 7 ngày` (academic-service phát `HomeworkGradingOverdue`) | Buổi bài tập được giao (`Assignment.sessionId`); không có thì buổi gần nhất trước `dueAt` |
| `LATE_CANCEL` | Hủy sát giờ | Gia sư hủy khi `startsAt − cancelledAt < 3 giờ` | Buổi đó |

Một buổi có nhiều bài chưa chấm chỉ sinh **một** `UNGRADED_HOMEWORK` cho mỗi bài tập. Mỗi (buổi, loại) tối đa một vi phạm.

### 4.2 Nút trong app (schedule-service)

- `POST /sessions/{id}/join`: gia sư của buổi, từ 15 phút trước giờ tới hết buổi; ghi `joinedAt` lần đầu. Frontend mở link phòng học (đã có trên trang chủ gia sư, từ academic-service) ngay trong lần bấm rồi mới gọi API, nên schedule-service không phải gọi sang academic-service. Lớp `OFFLINE`: nhãn "Đã tới lớp".
- `POST /sessions/{id}/start` (đã có): ghi thêm `startedAt`. Buổi đã điểm danh trước khi bấm Bắt đầu vẫn được ghi `startedAt` trong khung giờ.
- `POST /sessions/{id}/end`: từ `IN_PROGRESS`, ghi `endedAt`. Không làm buổi `COMPLETED` (điểm danh vẫn là bước hoàn tất như cũ).
- Hủy buổi ghi `cancelledBy` (role + id) và `cancelledAt`.

### 4.3 Vòng đời một vi phạm

`Violation(id, tutorId, sessionId, classId, type, source: SYSTEM | FAMILY | STAFF, detail, status, strike?, penalty?, explanation?, decidedBy?, decidedAt?, createdAt)` ở schedule-service.

1. **PENDING**: hệ thống, gia đình (chọn loại từ danh sách khi xác nhận / phản ánh buổi) hoặc Giáo vụ tạo. Gia sư nhận thông báo, gửi **giải trình** (chọn lý do có sẵn + "Khác").
2. Giáo vụ **xác nhận** (`CONFIRMED`) hoặc **bác** (`DISMISSED`, kèm lý do). Không tự xác nhận theo thời gian.
3. Khi xác nhận: `strike` = số vi phạm `CONFIRMED` cùng loại của gia sư (tính cả vi phạm này), `penalty` theo bảng 4.4. Phát `ViolationConfirmed { violationId, tutorId, sessionId, type, strike, penalty }`.
4. Giáo vụ có thể **hủy xác nhận** khi xác nhận nhầm (`REVOKED`): phát `ViolationRevoked`, billing hoàn lại phạt (dòng điều chỉnh), số lần của loại đó tính lại. Mọi bước ghi Change record (ADR-0005).

### 4.4 Mức phạt

| Lần (cùng loại) | `penalty` | Billing |
|---|---|---|
| 1 | `WARNING` | Không đổi công. Gia sư nhận email + thông báo nhắc nhở |
| 2 | `UNPAID_SESSION` | `WorkItem` của buổi → 0 đ; đã vào kỳ lương thì dòng `ADJUSTMENT` âm ở kỳ sau |
| 3 trở lên | `UNPAID_SESSION_AND_FINE` | Như lần 2 + `Deduction(tutorId, amount 100.000, violationId)` trừ vào kỳ lương kế tiếp, trừ dồn nếu chưa đủ (G1, G3) |
| 4 trở lên | thêm `TERMINATION_NOTICE` | Gia sư nhận thông báo dừng hợp tác; gia sư xuất hiện trong mục "Cần quyết định" của Admin; Admin tạm ngưng (`SUSPENDED`, luồng có sẵn) hoặc giữ lại |

Kỳ lương (`PayrollRun`) cộng các `Deduction` chưa trừ của gia sư vào payout, không cho payout âm; phần thiếu chuyển sang kỳ sau. Phiếu công của gia sư hiện từng khoản trừ và vi phạm tương ứng.

### 4.5 Màn hình

- Gia sư: nút Vào lớp / Bắt đầu / Kết thúc trên buổi hôm nay; trang **Vi phạm** (mỗi loại: số lần, lần gần nhất, mức phạt tiếp theo; vi phạm đang chờ có nút giải trình).
- Gia đình: trong xác nhận buổi, "Báo vấn đề" chọn từ danh sách (đi trễ, kết thúc sớm, …).
- Giáo vụ: hàng đợi **Vi phạm chờ duyệt** trên `/staff` (số lượng như các ô khác), trang chi tiết có dữ liệu thời gian (giờ học, joinedAt, startedAt, endedAt, notesAt) và giải trình.
- Admin: thêm mục "Gia sư cần quyết định" (vượt 3 lần) trên `/admin/overview`.

## 5. Scan chứng chỉ (R11)

- `POST /tutors/me/credentials/scan` (tutor-service, chỉ gia sư; Giáo vụ / Admin khi nhập thay): nhận một ảnh (JPEG / PNG / WebP) hoặc PDF ≤ 5 MB, gọi Claude, trả về các trường gợi ý: `kind`, `title`, `issuer`, `country`, `number`, `score`, `issuedOn`, `expiresOn`, `holderName`, kèm `confidence` từng trường. **Không lưu** gì: gia sư vẫn tải file và gửi credential như cũ (cùng file được giữ lại trên form, không phải chọn lại).
- Gọi `@anthropic-ai/sdk`, `client.messages.create` với ảnh base64 (hoặc `document` cho PDF), **structured output** (`output_config.format` theo JSON schema các trường trên), `effort: "low"`. Model đặt bằng `CREDENTIAL_SCAN_MODEL`, mặc định `claude-opus-5-5`; có thể chuyển sang `claude-haiku-5-5` để rẻ hơn nếu kiểm tra thấy đủ chính xác. Chi phí ước tính với Opus 5.5: khoảng 2.000 token vào + 1.000 token ra mỗi lần, ≈ 0,03 USD (~700 đ).
- Prompt hướng dẫn nhận diện IELTS, TOEIC, TOEFL, VSTEP, JLPT, HSK, TOPIK, bằng tốt nghiệp, bảng điểm, thẻ sinh viên Việt Nam; ngày theo `YYYY-MM-DD`; trường không đọc được để `null`, không đoán.
- Kết quả bị từ chối (`stop_reason: "refusal"`), lỗi API, hết hạn mức → 502 `SCAN_FAILED`, form vẫn nhập tay được. Không có `ANTHROPIC_API_KEY` → 503 `SCAN_UNAVAILABLE`, frontend ẩn nút.
- Giới hạn **20 lần scan mỗi gia sư mỗi ngày** (đếm trong DB) để chặn lạm dụng chi phí.
- Dữ liệu cá nhân: trước lần scan đầu, form hiện thông báo ảnh được gửi tới Anthropic để đọc và không được lưu lại ở hệ thống; ghi vào [docs/04](04-tich-hop-ben-ngoai.md) như một tích hợp ngoài mới. Không ghi ảnh hay kết quả vào log.

## 6. Form chọn sẵn (R12)

- Component dùng chung `SelectOrOther` (frontend): danh sách giá trị, giá trị mặc định, mục cuối "Khác" mở ô gõ tay; giá trị gửi lên API vẫn là chuỗi / enum như cũ nên backend không đổi, trừ chỗ cần thêm danh mục.
- Danh mục dùng chung đặt ở `@tms/contracts` (`catalogs`): môn học, khối, chương trình, loại / tên chứng chỉ phổ biến và nơi cấp, ngân hàng (đã có), lý do xin nghỉ, lý do phản ánh, lý do hủy buổi, lý do giải trình vi phạm, khung giờ học thường gặp, thời lượng buổi (60 / 90 / 120 phút).
- Mặc định hợp lý: ngày hôm nay hoặc buổi kế tiếp, giờ của lịch lớp, thời lượng 120 phút, quốc gia `VN`, thang điểm 10, hình thức theo lớp, người nộp thay = người đang đăng nhập.
- Ô bắt buộc gõ tay giữ lại: họ tên, giới thiệu bản thân, nội dung tóm tắt buổi, nhận xét, số hiệu chứng chỉ, nội dung bài tập.
- Làm theo nhóm vai trò (mục 8): gia sư, gia đình, Giáo vụ / Admin. Mỗi nhóm có bảng kiểm kê form → trường → loại điều khiển → mặc định trong PR.

## 7. Event và quyền mới

| Event | Routing key | Từ | Payload | Tới |
|---|---|---|---|---|
| `TutorRankChanged` | `tutor.rank-changed` | Schedule | tutorId, rank, ratePerHour, goodSessions, effectiveAt | Billing (đơn giá), Tutor (hiện cho gia sư / trung tâm) |
| `ViolationConfirmed` | `violation.confirmed` | Schedule | violationId, tutorId, sessionId, classId, type, strike, penalty | Billing (phạt), Identity (email nhắc nhở / dừng hợp tác) |
| `ViolationRevoked` | `violation.revoked` | Schedule | violationId, tutorId, sessionId | Billing (hoàn phạt) |
| `HomeworkGradingOverdue` | `homework.grading-overdue` | Academic | assignmentId, classId, tutorId, sessionId?, dueAt, ungradedCount | Schedule (tạo vi phạm) |

`SessionChanged` thêm `startedAt`, `endedAt` (không bắt buộc). Quyền: chỉ Giáo vụ / Admin xác nhận, bác, hủy vi phạm; gia sư chỉ thấy vi phạm của mình; gia đình chỉ tạo báo cáo cho buổi của em; rank và vi phạm không trả cho gia đình (G6). Ma trận cập nhật ở [docs/02 §2b](02-cac-service.md).

## 8. Các phần việc (mỗi phần một PR)

| Phase | Nội dung | Phụ thuộc |
|---|---|---|
| K0 | Spec này, ADR-0011, GLOSSARY | |
| K1 (#98) | Nút Vào lớp / Bắt đầu / Kết thúc, `joinedAt` / `startedAt` / `endedAt`, `cancelledBy` / `cancelledAt` (schedule + frontend) | K0 |
| K2 (#99) | Vi phạm: phát hiện 6 loại, báo cáo của gia đình, giải trình, Giáo vụ duyệt, `ViolationConfirmed` / `Revoked` (schedule, academic, frontend) | K1 |
| K3 (#100) | Chấm sao từng buổi, buổi tốt, rank, `TutorRankChanged`, tính lại từ lịch sử (schedule, tutor, frontend) | K2 |
| K4 (#101) | Công theo rank: bỏ `PayRate`, thời lượng buổi, học thử theo rank (billing, class, frontend) | K3 |
| K5 (#102) | Phạt vào lương: buổi 0 đ, `Deduction` 100.000 đ trừ dồn, thông báo, Admin quyết định dừng hợp tác (billing, identity, frontend) | K2, K4 |
| K6 (#103) | Scan chứng chỉ bằng Claude (tutor-service, frontend, docs/04) | K0 |
| K7 (#104) | Form chọn sẵn: `SelectOrOther`, danh mục chung, form của gia sư | K0 |
| K8 (#105) | Form chọn sẵn: form của học sinh / phụ huynh | K7 |
| K9 (#106) | Form chọn sẵn: form của Giáo vụ / Admin | K7 |
| K10 (#107) | Seed demo (rank, vi phạm ở các mức), e2e, docs/09, deploy VPS (backup trước) | K1–K9 |

Mỗi PR chỉ merge khi build, lint, format, unit, integration của service bị đổi, e2e và test trình duyệt đều xanh, như các phase trước.
