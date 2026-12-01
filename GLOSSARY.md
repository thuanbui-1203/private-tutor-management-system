# Tutor Management System – Thuật ngữ

Hệ thống giúp gia sư độc lập và trung tâm dạy kèm nhỏ quản lý học sinh, lớp học, lịch học, điểm danh, điểm số và học phí.

**Quy ước:** mỗi khái niệm có một **thuật ngữ tiếng Anh dùng trong code** (tên class, bảng, event, API) và một **thuật ngữ tiếng Việt dùng trong tài liệu**. Mục _Tránh dùng_ liệt kê các từ dễ gây nhầm, không dùng cho khái niệm đó ở cả code lẫn tài liệu.

## Thuật ngữ

### Con người

**Tutor** – Gia sư:
Người dạy các lớp và sở hữu dữ liệu của mình. Admin có dạy thì được xem như gia sư đối với các lớp họ sở hữu.
_Tránh dùng_: Teacher, instructor; "giáo viên" (từ 2026-12-01 giao diện, email và tài liệu đều gọi là "gia sư"; "giáo viên đang dạy ở trường" chỉ là một loại hồ sơ gia sư, `TEACHER`)

**Admin** – Quản trị viên:
Chủ trung tâm, xem được mọi dữ liệu và quản lý gia sư. Là vai trò riêng, khác Tutor; mỗi người chỉ giữ đúng một vai trò.
_Tránh dùng_: Owner, manager, chủ

**Staff** – Giáo vụ (`STAFF`):
Nhân viên vận hành trung tâm thay Admin: duyệt hồ sơ gia sư, quản lý học sinh, lớp, lịch, điểm danh, hóa đơn và ghi nhận thanh toán của mọi gia sư. Không dạy, không chi lương, không xem số tài khoản ngân hàng đầy đủ, nhật ký kiểm toán hay doanh thu, không phân quyền. Chỉ Admin cấp hoặc thu hồi vai trò này; không ai tự chọn khi đăng ký ([docs/08 C2](docs/08-trung-tam-spec.md)).
_Tránh dùng_: Operator, coordinator, nhân viên, quản lý

**Parent** – Phụ huynh:
Người giám hộ gắn với một học sinh. Một học sinh có thể có nhiều phụ huynh, đúng một người là phụ huynh chính (Payer); chỉ phụ huynh chính xem được học phí. Phụ huynh chính mời được phụ huynh thứ hai bằng mã liên kết gia đình; người nhận luôn là phụ huynh phụ ([docs/hoc-sinh-phu-huynh.md](docs/hoc-sinh-phu-huynh.md) Q4).
_Tránh dùng_: Guardian

**Parent verification** – Duyệt phụ huynh (`ParentVerification`: `PENDING`, `VERIFIED`, `REJECTED`):
Bước Giáo vụ / Admin xác minh một phụ huynh **tự đăng ký** đúng là người nhà của học sinh (ví dụ gọi vào số điện thoại đã khai), trên trang "Duyệt phụ huynh". Khi phụ huynh chính là người thanh toán mà chưa được duyệt, con chưa được ghi danh lớp có thu phí (`PARENT_NOT_VERIFIED`, BR-ST-12). Từ chối phải ghi lý do; phụ huynh sửa thông tin thì quay lại hàng chờ. Phụ huynh do trung tâm hoặc gia sư nhập, và mọi phụ huynh có trước S6, đã được duyệt sẵn. Chặn trường hợp học sinh tự tạo tài khoản thứ hai làm "phụ huynh giả".
_Tránh dùng_: KYC phụ huynh, xác thực phụ huynh

**Invitation** – Lời mời:
Đường link dùng một lần, hiệu lực 7 ngày, giúp học sinh hoặc phụ huynh kích hoạt tài khoản và tự đặt mật khẩu. Gửi lại sẽ thu hồi link cũ. Đây là token riêng của hệ thống, không phải email kích hoạt của Firebase.
_Tránh dùng_: Activation email, signup link

**Student** – Học sinh:
Người học của **trung tâm**, ghi danh vào một hoặc nhiều lớp, có thể với nhiều gia sư; không thuộc riêng gia sư nào (không có `tutorId`, [docs/08 C9](docs/08-trung-tam-spec.md)). Mặc định mọi học sinh đều có tài khoản; học sinh dưới 18 tuổi phải có thông tin người giám hộ.
_Tránh dùng_: Pupil, child, "con" (trừ khi nói từ góc nhìn phụ huynh), "học sinh của gia sư X"

**Contact card** – Thẻ liên hệ:
Họ tên, số điện thoại (số di động Việt Nam 10 chữ số) và tỉnh / thành của một tài khoản ([docs/11 S1](docs/11-rank-vi-pham-spec.md)). Gia sư khai trong hồ sơ (bắt buộc SĐT và tỉnh để gửi duyệt), phụ huynh và học sinh ở student-service (phụ huynh bắt buộc SĐT), Giáo vụ / Admin ở "Thông tin liên hệ"; identity-service giữ bản sao trên tài khoản cho danh sách và ô tìm kiếm của Admin. Gia sư không bao giờ nhận thẻ liên hệ của gia đình.
_Tránh dùng_: hồ sơ liên lạc, profile

**Tutor of a Student** – Gia sư dạy học sinh (`TutorStudent`):
Quan hệ suy ra từ ghi danh: gia sư có lớp mà học sinh đã được ghi danh (`StudentEnrolled`), kể cả lớp em đã rời, hoặc gia sư đã tự thêm học sinh đó để ghi danh vào lớp mình. Chỉ quan hệ này cho gia sư xem hồ sơ học sinh; Admin và Giáo vụ xem mọi học sinh. Xem không có nghĩa là sửa: thông tin học sinh và phụ huynh chỉ Giáo vụ / Admin sửa (từ S6); gia sư chỉ đổi trạng thái học sinh khi không có gia sư nào khác **đang dạy** em (ghi danh còn hiệu lực, hỏi class-service lúc sửa) và mình đang dạy em hoặc đã thêm em (BR-ST-09).
_Tránh dùng_: chủ sở hữu học sinh, owner

**Payer** – Người thanh toán:
Người duy nhất của mỗi học sinh nhận và thanh toán hóa đơn. Với học sinh chưa đủ 18 tuổi là phụ huynh chính; với người học đã trưởng thành là chính học sinh đó. Học sinh tự đăng ký lúc dưới 18, sang 18 mà chưa có phụ huynh liên kết thì chưa có người thanh toán (`PAYER_REQUIRED`): em bấm **"Tôi tự thanh toán"** để thành người thanh toán (`SELF`), hệ thống không tự đổi (BR-ST-13). Học sinh dưới 18 tuổi vẫn **xem** được hóa đơn của chính mình (chỉ đọc, kể cả VietQR) nhưng không phải người thanh toán ([docs/10](docs/10-giao-dien.md)).
_Tránh dùng_: Bill-to, customer, khách hàng

**Anonymisation** – Ẩn danh:
Xóa tên, thông tin liên lạc và ghi chú của học sinh đã nghỉ khi có yêu cầu, sau khi mọi hóa đơn đã tất toán. Số liệu tiền được giữ lại với mã giả danh.
_Tránh dùng_: Deletion, GDPR delete, xóa học sinh

### Lớp và buổi học

**Class** – Lớp:
Một lớp nhóm (hoặc 1-1) dạy một môn, kèm chính sách học phí.
_Tránh dùng_: Course, khóa học

**Session** – Buổi học:
Một lần học có ngày giờ cụ thể của một lớp.
_Tránh dùng_: Lesson, meeting, "tiết"

**Schedule** – Lịch lặp:
Mẫu lặp hằng tuần, bất biến, dùng để sinh các buổi học của lớp. Muốn đổi thì kết thúc lịch cũ và tạo lịch mới.
_Tránh dùng_: Timetable, recurring session, thời khóa biểu

**Missed session** – Buổi bị bỏ lỡ (`MISSED`):
Buổi học chưa được điểm danh sau 24 giờ kể từ giờ kết thúc. Vẫn điểm danh được đến 48 giờ sau giờ kết thúc; quá hạn thì khóa và không tính phí.
_Tránh dùng_: Skipped session, buổi vắng

**Makeup session** – Buổi bù:
Buổi học thay cho một buổi đã hủy và liên kết về buổi gốc (`makeup_of`).
_Tránh dùng_: Replacement class, lớp thay thế

**Enrollment** – Ghi danh:
Việc một học sinh thuộc một lớp, với trạng thái `PENDING`, `AWAITING_PAYMENT`, `ACTIVE`, `PAUSED`, `WITHDRAWN` hoặc `REJECTED`. `PENDING`, `AWAITING_PAYMENT` và `ACTIVE` đều giữ chỗ.
_Tránh dùng_: Registration, đăng ký lớp

**Awaiting payment** – Chờ thanh toán (`AWAITING_PAYMENT`):
Trạng thái ghi danh của học sinh vào lớp học phí theo tháng khi chưa trả hóa đơn ghi danh. Sau 7 ngày chuyển `WITHDRAWN` (lý do `UNPAID`). Lớp học phí theo buổi không có trạng thái này.
_Tránh dùng_: Unpaid enrollment, deposit pending, nợ cọc

**Roster** – Danh sách lớp (roster):
Các học sinh có ghi danh `ACTIVE` hoặc `AWAITING_PAYMENT` trong một lớp, dùng để biết ai sẽ có mặt ở các buổi học. Học sinh chờ thanh toán vẫn đi học trong 7 ngày đó.
_Tránh dùng_: Class list, attendance list, danh sách điểm danh

### Điểm danh

**Attendance** – Điểm danh:
Bản ghi cho biết học sinh có mặt ở buổi học hay không: `PRESENT`, `LATE`, `EXCUSED` hoặc `ABSENT`.

**Excused absence** – Vắng có phép (`EXCUSED`):
Vắng đã báo trước: đơn xin nghỉ gửi từ 24 giờ trở lên trước giờ học (docs/08 C5), hoặc gia sư chọn khi gia đình báo trực tiếp mà không có đơn. Không thu phí, không tính công.
_Tránh dùng_: Approved absence, nghỉ được duyệt

**Leave request** – Đơn xin nghỉ (`LeaveRequest`):
Học sinh, phụ huynh (hoặc Giáo vụ ghi nhận thay) báo em sẽ nghỉ một buổi, gửi trước giờ học. Từ 24 giờ trở lên thì em vắng có phép; dưới 24 giờ vẫn nhận đơn nhưng là vắng không phép (thu phí theo lớp, gia sư không được công cho em). Học sinh dưới 18 tự gửi thì chờ phụ huynh chính đồng ý (`PENDING_PARENT`); tới giờ học chưa đồng ý thì tính như báo muộn ([docs/08 §5.2](docs/08-trung-tam-spec.md)).
_Tránh dùng_: Absence request, xin phép (không kèm "đơn")

**Session confirmation** – Xác nhận buổi học (`SessionConfirmation`):
Sau khi gia sư điểm danh và ghi nội dung buổi, học sinh từ 18 tuổi hoặc phụ huynh chính xác nhận buổi đã diễn ra đúng như ghi, trong 48 giờ; quá hạn thì tự xác nhận (`AUTO_CONFIRMED`). Công của buổi chỉ được chi khi mọi xác nhận của buổi đã xong (`SessionReviewChanged` `CLEARED`).
_Tránh dùng_: Sign-off, nghiệm thu

**Dispute** – Phản ánh:
Gia đình báo buổi học có sai sót (thay cho xác nhận), kèm lý do. Phản ánh mở giữ công của buổi lại cho tới khi Giáo vụ xử lý: đúng (`UPHELD`, có thể sửa điểm danh theo luồng có sẵn) hoặc bác bỏ (`DISMISSED`).
_Tránh dùng_: Complaint, khiếu nại (dùng cho việc khác của trung tâm)

**Tutor rating** – Đánh giá gia sư (`TutorRating`):
1–5 sao và nhận xét **không bắt buộc** (chỉ chấm sao cũng được), gửi kèm lúc xác nhận buổi mà em có mặt, mỗi học sinh – gia sư tối đa một lần mỗi tháng. Giáo vụ duyệt trước khi công khai trên danh bạ gia sư, không kèm tên học sinh.
_Tránh dùng_: Review (đã dùng cho việc duyệt hồ sơ gia sư), feedback

### Học phí

**Invoice** – Hóa đơn:
Yêu cầu thanh toán gửi tới người thanh toán của học sinh, gồm các dòng phí gắn với gia sư. Có hai loại: hóa đơn tháng và hóa đơn ghi danh.
_Tránh dùng_: Bill, phiếu thu

**Monthly invoice** – Hóa đơn tháng:
Hóa đơn định kỳ cho một học sinh trong một tháng. Mỗi học sinh mỗi tháng có tối đa một hóa đơn tháng chưa `VOID`; hóa đơn đã `VOID` có thể được thay thế.
_Tránh dùng_: Statement, sao kê

**Enrollment invoice** – Hóa đơn ghi danh:
Hóa đơn phát hành ngay khi ghi danh vào lớp học phí theo tháng, chỉ gồm phí kỳ đầu tính theo tỉ lệ. Hóa đơn tháng sau đó bỏ qua các dòng đã thu theo cách này.
_Tránh dùng_: Deposit, first invoice, tiền cọc

**Payment** – Thanh toán:
Bản ghi bất biến về số tiền đã nhận cho một hóa đơn, không bao giờ vượt số còn nợ. Trạng thái hóa đơn được suy ra từ các khoản thanh toán và bút toán đảo.
_Tránh dùng_: Receipt, transaction, giao dịch

**Reversal** – Bút toán đảo:
Một khoản thanh toán dùng để hủy một khoản thanh toán đã ghi sai trước đó.
_Tránh dùng_: Refund, payment edit, hoàn tiền

**Adjustment** – Dòng điều chỉnh:
Dòng trên hóa đơn còn mở kế tiếp để sửa một khoản phí trên hóa đơn đã phát hành, ví dụ sau khi sửa điểm danh. Hóa đơn đã phát hành không bao giờ bị sửa.
_Tránh dùng_: Credit note, refund line

**Per-session fee** – Học phí theo buổi (`PER_SESSION`):
Học phí tính cho mỗi buổi học có mặt hoặc phải tính phí, kể cả buổi bù.

**Monthly fee** – Học phí theo tháng (`MONTHLY`):
Học phí trọn gói của tháng, không phụ thuộc số buổi. Buổi bù và buổi bị hủy không làm thay đổi nó.
_Tránh dùng_: Package fee, subscription, gói đăng ký

### Nhật ký và dữ liệu nhạy cảm

**Access record** – Bản ghi truy cập:
Một dòng cho mỗi request đi qua API Gateway, kể cả request bị gateway từ chối: ai (nếu biết), vai trò, IP, method, đường dẫn, tên các tham số query, mã trạng thái, thời gian xử lý, correlation id. Không bao giờ chứa nội dung request, giá trị header, giá trị query hay token. Lưu ở audit-service ([ADR-0005](docs/adr/0005-audit-log.md)).
_Tránh dùng_: Request log, access log của nginx

**Change record** – Bản ghi thay đổi:
Một dòng cho mỗi thay đổi nghiệp vụ, do service sở hữu dữ liệu ghi trong cùng transaction với thay đổi: hành động (`student.update`), đối tượng, người thực hiện (hoặc SYSTEM), các trường đã đổi. Dữ liệu cá nhân chỉ ghi là "đã đổi" (`[personal]`), không ghi giá trị. Chỉ được thêm, không sửa, không xóa.
_Tránh dùng_: History, version, lịch sử chỉnh sửa

**Audit trail** – Nhật ký kiểm toán:
Toàn bộ Access record và Change record. Admin xem được; tra theo correlation id để thấy một request và mọi thay đổi nó gây ra.
_Tránh dùng_: Log (log kỹ thuật của service là thứ khác)

**Consent** – Sự đồng ý:
Việc người dùng chủ động cho phép hệ thống lưu một loại dữ liệu nhạy cảm cho một mục đích nêu rõ, gắn với phiên bản điều khoản. Rút lại được bất cứ lúc nào; bản ghi đồng ý (thời điểm đồng ý, thời điểm rút) được giữ làm bằng chứng ([ADR-0006](docs/adr/0006-bank-details-with-consent.md)).
_Tránh dùng_: Agreement, terms accepted

**Bank account** – Tài khoản ngân hàng:
Tài khoản nhận lương của gia sư (trung tâm chuyển tiền công qua Payout; **không** dùng cho VietQR học phí, học phí luôn về tài khoản trung tâm, docs/08 C10) hoặc tài khoản của người thanh toán (để trung tâm hoàn tiền, chỉ Admin xem số đầy đủ). Chỉ lưu khi có Consent; số tài khoản được mã hóa.
_Tránh dùng_: Payment method, ví

**Masking** – Che dữ liệu:
Thay dữ liệu đầy đủ bằng phần đủ để nhận ra mà không dùng lại được, ví dụ số tài khoản thành `••••1234`. Khi người dùng rút Consent, số tài khoản đầy đủ bị xóa, chỉ còn bản đã che.
_Tránh dùng_: Hashing, ẩn danh (Anonymisation là việc khác)

### Mô hình trung tâm ([docs/08](docs/08-trung-tam-spec.md), [ADR-0010](docs/adr/0010-centre-model.md))

Các thuật ngữ dưới đây được cài đặt dần theo phase P2–P7 của docs/08; tên trong code đã chốt từ bây giờ. P1 (học sinh thuộc trung tâm, "Gia sư dạy học sinh") đã cài đặt, xem mục Student ở trên. P2 (liên kết gia đình, hồ sơ người học, khảo sát đầu vào, "Xem như con", học sinh tự đăng ký) đã cài đặt. P3 (catalog lớp, danh bạ gia sư, lịch trống thực tế, yêu thích, đề xuất cho phụ huynh, yêu cầu học tạo từ đề xuất) đã cài đặt. P4 (yêu cầu học, đề xuất gia sư, học thử) đã cài đặt. P5 (lớp học trực tuyến: nội dung buổi, tài liệu, bài tập, bài nộp, tiến trình) đã cài đặt. P6 (xin nghỉ, xác nhận buổi, phản ánh, đánh giá gia sư) đã cài đặt. P7 (bảng điều khiển trung tâm, dữ liệu mẫu) đã cài đặt.

**Self-registered student** – Học sinh tự đăng ký (`Student.selfRegistered`):
Học sinh tự tạo tài khoản, chọn vai trò học sinh và khai họ tên, ngày sinh: hệ thống tạo hồ sơ `Student` của trung tâm gắn với đúng tài khoản đó, không gắn với hồ sơ người khác đã nhập cùng email. Dưới 18 tuổi thì chưa ghi danh được lớp có thu phí cho đến khi có phụ huynh chính (BR-ST-11).
_Tránh dùng_: Học sinh tự do, học sinh vãng lai

**Family link** – Liên kết gia đình (`FamilyLink`):
Việc gắn một tài khoản phụ huynh với hồ sơ một học sinh (hoặc tài khoản học sinh với hồ sơ phụ huynh đã tạo cho em), chỉ thành khi bên kia nhập đúng **mã liên kết gia đình**: 6 chữ số, dùng một lần, hiệu lực 72 giờ, chỉ lưu bản băm, mở link email mà sai 5 lần thì khóa mã, chỉ nhập mã thì mỗi tài khoản sai tối đa 5 lần mỗi giờ, mã mới thu hồi mã cũ (BR-ST-10). Mã có thể gửi kèm email (link `/family/link`). Phụ huynh đầu tiên được liên kết là phụ huynh chính. Tự đăng ký cùng email không bao giờ tự liên kết.
_Tránh dùng_: Guardian binding, kết bạn, ghép tài khoản

**Acting as the child** – Xem như con (`actedBy`):
Chế độ của phụ huynh có con chưa có tài khoản riêng: phụ huynh dùng các màn học tập của con (hồ sơ người học, khảo sát, bài tập, tài liệu, tiến trình) thay con, kể cả nộp bài. Mọi thao tác ghi `actedBy` là phụ huynh. Khi con có tài khoản (nhập mã), lịch sử giữ nguyên vì gắn với `Student.id`.
_Tránh dùng_: Đăng nhập hộ, impersonate

**Learning profile** – Hồ sơ người học (`LearningProfile`):
Thông tin học tập của một học sinh mà trung tâm dùng để ghép gia sư: trường, khối, chương trình (`MOET`, `SPECIALIZED`, `INTERNATIONAL`, `BILINGUAL`), học lực theo môn, mục tiêu, khu vực (phường/xã, hoặc quốc gia + múi giờ IANA), hình thức mong muốn (`OFFLINE`, `ONLINE`, `HYBRID`), khung giờ rảnh theo thứ. Học sinh hoặc phụ huynh sửa; gia sư đang dạy em chỉ xem; Giáo vụ xem và sửa.
_Tránh dùng_: Student profile (là hồ sơ `Student`), học bạ

**Placement survey** – Khảo sát đầu vào (`PlacementSurvey`):
Bảng hỏi ngắn theo môn (tự đánh giá 1–5, điểm gần nhất, phần còn yếu, mục tiêu), lưu nguyên như đã trả lời; sẽ gắn với một yêu cầu học ở P4. Không chấm điểm tự động.
_Tránh dùng_: Placement test, bài kiểm tra đầu vào

**Class catalog** – Lớp đang tuyển sinh (catalog, `GET /classes/catalog`):
Các lớp `OPEN` của gia sư `VERIFIED` còn chỗ, kèm khối, hình thức (`OFFLINE` / `ONLINE`), nơi học, học phí niêm yết và lịch học trong tuần (lấy từ các buổi sắp tới). Gia đình chỉ thấy học phí niêm yết, không thấy đơn giá công của gia sư (docs/08 C10).
_Tránh dùng_: Marketplace, chợ lớp, danh sách lớp (là `/classes` của gia sư)

**Tutor directory** – Danh bạ gia sư (`GET /tutors/directory`):
Hồ sơ công khai của các gia sư `VERIFIED`: tên hiển thị, loại, trường, môn × khối đã duyệt, chứng chỉ đã duyệt kèm nhãn "Đã xác minh bởi Trung tâm", khu vực, lịch trống thực tế, thống kê. Không bao giờ có email, số điện thoại, file, số hiệu văn bằng (BR-TU-07).
_Tránh dùng_: Hồ sơ gia sư (là bản đầy đủ gia sư và Admin thấy), tìm gia sư tự do

**Real free slots** – Lịch trống thực tế (`freeSlots`):
Khung giờ dạy theo thứ của gia sư trong 4 tuần tới, trừ các buổi `SCHEDULED` đã xếp. Tutor-service tính từ bản sao buổi học nhận qua `SessionChanged`, không gọi schedule-service.
_Tránh dùng_: Giờ rảnh (là khung giờ gia sư tự khai, `availability`), lịch trống (không kèm "thực tế")

**Favourite** – Yêu thích (`Favourite`):
Lớp hoặc gia sư một tài khoản học sinh / phụ huynh lưu lại để xem sau. Chỉ lưu được thứ đang tìm thấy (lớp trong catalog, gia sư đã xác minh); lớp đóng sau đó vẫn nằm trong danh sách, ghi là ngừng nhận học sinh.
_Tránh dùng_: Bookmark, theo dõi, quan tâm

**Proposal to parents** – Đề xuất cho phụ huynh (`ParentProposal`):
Học sinh dưới 18 tuổi gửi một lớp hoặc một gia sư mình thích cho phụ huynh. Phụ huynh chính đồng ý thì hệ thống tạo yêu cầu học `SUBMITTED`; không đồng ý thì phải ghi lý do (BR-CL-09). Từ 18 tuổi học sinh tự gửi yêu cầu học.
_Tránh dùng_: Proposal (một mình: dễ nhầm với đề xuất gia sư của Giáo vụ ở P4), xin phép, yêu cầu học (là bước sau)

**Learning request** – Yêu cầu học (`LearningRequest`):
Đề nghị học của một gia đình gửi trung tâm: chọn lớp có sẵn, chỉ định gia sư, hoặc điền phiếu (môn, khối, mục tiêu, hình thức, phường/xã, lịch mong muốn, yêu cầu về gia sư, ngân sách, kèm khảo sát đầu vào). Phụ huynh chính, học sinh từ 18 tuổi, hoặc Giáo vụ (thay gia đình) gửi; P3 cũng tạo yêu cầu học khi phụ huynh chính đồng ý một đề xuất của con. Giáo vụ nhận xử lý rồi gửi 1–3 đề xuất gia sư; trạng thái `SUBMITTED → MATCHING → PROPOSED → TRIAL_SCHEDULED → TRIAL_DONE → ENROLLED`, hoặc `CANCELLED`; đổi gia sư thì quay lại `MATCHING` trên cùng yêu cầu. Mỗi bước ghi người làm và thời điểm (`LearningRequestStep`).
_Tránh dùng_: Order, booking, đơn hàng, đăng ký lớp (là Enrollment)

**Tutor match** – Đề xuất gia sư (`LearningMatch`):
Một gia sư `VERIFIED` Giáo vụ đề xuất cho một yêu cầu học, có thể kèm **đơn giá công riêng theo giờ** của phân công đó (`payRate`, VND/giờ, chỉ gia sư đó và trung tâm thấy, C10). Ô đơn giá tự điền theo cấp độ của gia sư; chỉ khi **Admin** sửa khác đi mới thành đơn giá riêng của lớp chính thức mà học sinh vào sau đó (`ClassPayRateSet`), giữ nguyên khi cấp độ đổi; Giáo vụ không đặt lương. `PROPOSED → CHOSEN` (gia đình chọn; các đề xuất khác `NOT_CHOSEN`) → `ENROLLED`, hoặc `ENDED` khi đổi gia sư / hủy yêu cầu. Gia sư được đề xuất chỉ thấy nhu cầu ở mức phường/xã, không thấy liên lạc của gia đình hay ngân sách, và chỉ khi đề xuất của mình còn hiệu lực (`PROPOSED`, `CHOSEN`, `ENROLLED`).
_Tránh dùng_: Proposal (một mình: dễ nhầm với đề xuất cho phụ huynh), offer, ứng tuyển

**Trial** – Học thử:
Tối đa 2 buổi cho mỗi lần ghép gia sư, trong một lớp tạm `Class.kind = TRIAL` (1-1, `PER_SESSION` 0 đồng, không vào catalog) với các buổi `Session.kind = TRIAL`. Miễn phí cho gia đình (không có hóa đơn); trung tâm trả gia sư **Phí học thử** = đơn giá cấp độ × số giờ theo lịch (docs/11 §1). Không cần phụ huynh chính. Sau ít nhất một buổi đã điểm danh, gia sư nộp **đánh giá đầu vào và lộ trình**, học sinh và phụ huynh gửi **mức độ phù hợp** 1–5 kèm nhận xét (`TrialFeedback`). Ghi danh chính thức hoặc đổi gia sư thì lớp học thử đóng.
_Tránh dùng_: Demo class, buổi dùng thử

**Session kind** – Loại buổi học (`Session.kind`):
`REGULAR` (buổi thường), `TRIAL` (buổi học thử) hoặc `MAKEUP` (buổi bù cho buổi đã hủy / bỏ lỡ). Buổi dời giữ loại của buổi gốc.
_Tránh dùng_: Session type

**Online classroom** – Lớp học trực tuyến (academic-service):
Phần học tập của một lớp: nội dung từng buổi, link phòng học, tài liệu, bài tập, bài nộp, điểm và tiến trình (docs/08 §5.1). Gia sư của lớp, Giáo vụ và Admin thấy cả lớp; học sinh và phụ huynh chỉ thấy phần của em; người ngoài lớp nhận 404 (BR-AC-03).
_Tránh dùng_: LMS, Google Classroom, phòng học (là link Meet / Zoom)

**Session note** – Nội dung buổi (`SessionNote`):
Gia sư ghi cho một buổi: chủ đề, tóm tắt sau buổi, dặn dò, và link phòng học riêng của buổi (ghi đè link của lớp). Là "nội dung buổi" mà xác nhận buổi và tính công ở P6 đòi hỏi.
_Tránh dùng_: Nhật ký buổi, feedback (là nhận xét bài làm), biên bản

**Meeting link** – Link phòng học (`meetingUrl`):
Link Google Meet hoặc Zoom (`https`, `meet.google.com`, `zoom.us`, `*.zoom.us`; BR-AC-02) của lớp hoặc của một buổi. Học sinh và phụ huynh nhận link theo từng buổi, từ 15 phút trước giờ học đến hết buổi, và không nhận nữa khi em đã rút khỏi lớp. Bấm link không phải điểm danh.
_Tránh dùng_: Phòng học (một mình), link học

**Material** – Tài liệu (`Material`):
Một tệp (tối đa 5 MB, lưu qua `FileStorage`) hoặc một link https (Drive, YouTube...) gia sư đưa cho lớp, gắn với lớp hoặc một buổi.
_Tránh dùng_: Học liệu, resource

**Assignment** – Bài tập (`Assignment`):
Việc gia sư giao cho cả lớp: tiêu đề, hướng dẫn, tệp đề, hạn nộp (`dueAt`), có nhận bài muộn không (`allowLate`), thang điểm (`maxScore`, mặc định 10).
_Tránh dùng_: Homework (chỉ là loại điểm `HOMEWORK`), bài kiểm tra (là `TEST`), dặn dò (là phần của nội dung buổi)

**Submission** – Bài nộp (`Submission`):
Bài làm của một học sinh cho một bài tập: văn bản và / hoặc tối đa 5 tệp (mỗi tệp tối đa 5 MB). Trạng thái: `NOT_SUBMITTED` (chưa nộp, không có dòng), `SUBMITTED` (nộp đúng hạn), `LATE` (nộp sau hạn, chỉ khi bài nhận nộp muộn hoặc gia sư đã trả lại), `RETURNED` (gia sư trả lại để làm lại), `GRADED` (đã chấm: điểm, nhận xét, tệp chữa). "Nộp đúng hạn" tính theo lần nộp đầu.
_Tránh dùng_: Bài làm (khi nói về trạng thái), hand-in

**Progress report** – Tiến trình / Báo cáo tháng:
Trang học sinh và phụ huynh xem (chưa gửi email): tỷ lệ chuyên cần (có mặt + đi muộn trên số buổi đã điểm danh, từ event điểm danh), tỷ lệ nộp đúng hạn, điểm quy về thang 10 và xu hướng so với tháng trước, nội dung các buổi trong tháng. Gia sư chỉ xem được qua các lớp mình dạy.
_Tránh dùng_: Học bạ, bảng điểm (là file của gia sư ở tutor-service), sổ liên lạc

**Leave request** – Đơn xin nghỉ (`LeaveRequest`):
Học sinh hoặc phụ huynh báo nghỉ một buổi trước giờ học. Từ 24 giờ trở lên thì điểm danh tự ghi `EXCUSED` (không thu phí, không tính công); dưới 24 giờ thì tính như vắng không phép (`ABSENT`: thu phí theo `chargeAbsent`, gia sư không được công cho học sinh đó). Học sinh dưới 18 tự gửi thì phụ huynh chính phải xác nhận. Rút đơn: người gửi hoặc phụ huynh chính.
_Tránh dùng_: Absence request, xin phép (không kèm thời hạn)

**Session confirmation** – Xác nhận buổi học (`SessionConfirmation`):
Sau khi gia sư điểm danh và ghi nội dung buổi, học sinh từ 18 tuổi hoặc phụ huynh chính xác nhận hoàn thành hoặc gửi phản ánh trong 48 giờ; quá hạn thì tự xác nhận. Buổi đang có phản ánh mở thì công dạy chưa đủ điều kiện chi trả cho đến khi Giáo vụ xử lý. Gia sư đổi trạng thái điểm danh của học sinh sau đó thì gia đình xác nhận lại (hạn 48 giờ mới); học sinh đã bị phản ánh thì chỉ Giáo vụ sửa điểm danh.
_Tránh dùng_: Sign-off, review (đánh giá gia sư là việc khác), nghiệm thu

**Centre console** – Bảng điều khiển trung tâm:
Trang chủ của Giáo vụ (`/staff`) và Admin (`/admin/overview`): số yêu cầu học chờ ghép gia sư, buổi học thử sắp tới, phản ánh đang mở, hóa đơn quá hạn (kèm số tiền còn phải thu), hồ sơ gia sư và đánh giá gia sư chờ duyệt, mỗi mục dẫn tới màn xử lý. Mỗi service tự đếm phần của mình; bảng chỉ đếm và dẫn đường (BR-AU-04, docs/08 P7).
_Tránh dùng_: Dashboard (một mình: dễ nhầm với dashboard Grafana), báo cáo

### TimGiaSu: tìm kiếm công khai và màn hình mới ([docs/10](docs/10-giao-dien.md))

**Guest** – Khách (chưa đăng nhập):
Người mở trang công khai mà chưa đăng nhập. Chỉ đọc được bảng học phí niêm yết, catalog lớp và danh bạ gia sư (`GET /price-list`, `/classes/catalog`, `/tutors/directory[/{id}]`), chỉ các trường công khai, bị giới hạn số lần gọi theo IP (`RATE_LIMIT_GUEST_PER_MINUTE`). Bấm "Đăng ký học" hay "Gửi yêu cầu" thì phải đăng nhập.
_Tránh dùng_: Anonymous user (trong tài liệu), khách hàng (là gia đình đã có tài khoản)

**Price list** – Bảng học phí niêm yết (`PriceListEntry`):
Bảng giá của trung tâm do Admin đặt: môn × khoảng khối × hình thức (`ONLINE` / `OFFLINE`) × loại phí (`PER_SESSION` / `MONTHLY`) → số tiền, có ngày áp dụng (`effectiveFrom`). Dòng đang áp dụng của một khóa là dòng có ngày áp dụng gần nhất không sau hôm nay. Giáo vụ chỉ xem. Không phải đơn giá công của gia sư (`PayRate`) và không thay học phí niêm yết của từng lớp.
_Tránh dùng_: Biểu phí, giá gia sư, đơn giá

**Estimated fee** – Học phí dự kiến:
Số tiền mỗi buổi lấy từ bảng học phí niêm yết cho một môn đã duyệt của gia sư (theo khối và hình thức đang tìm), hiện trong danh bạ gia sư. Là giá niêm yết của trung tâm, không phải học phí đề xuất của gia sư (`suggestedFee`, không bao giờ công khai) hay công của gia sư.
_Tránh dùng_: Giá của gia sư, học phí đề xuất

**Schedule match** – Khớp lịch ("Khớp x/y khung giờ"):
So khung giờ rảnh hằng tuần của học sinh (hồ sơ người học, hoặc gửi thẳng) với lịch của lớp hoặc lịch trống thực tế của gia sư. Với lớp: x trên y khung giờ hằng tuần của lớp nằm gọn trong giờ rảnh của em. Với gia sư: x trên y khung giờ rảnh của em có giờ trống thực tế của gia sư cùng thứ, trùng ít nhất 1 giờ (hoặc cả khung nếu ngắn hơn), trong 4 tuần tới. Sắp xếp theo mức khớp đúng trên mọi trang.
_Tránh dùng_: Độ phù hợp (là `fit` của học thử), trùng lịch (BR-SC-01)

**Activity timeline** – Dòng thời gian hoạt động (`ActivityItem`):
Một danh sách, mới nhất trước, những gì xảy ra trong các lớp của một học sinh: buổi đã học (kèm điểm danh của em), nội dung buổi, tài liệu mới, bài tập được giao, bài đã chấm hoặc trả lại, đơn xin nghỉ và trạng thái, xác nhận buổi. Lọc theo lớp; đã xem / chưa xem tính riêng cho từng tài khoản đang xem (học sinh, mỗi phụ huynh). Không bao giờ có lý do xin nghỉ, lý do phản ánh hay dữ liệu của bạn cùng lớp.
_Tránh dùng_: Feed, newsfeed, thông báo (là huy hiệu, bên dưới)

**Notification badge** – Huy hiệu thông báo:
Con số trên biểu tượng thông báo: với gia đình là số mục chưa xem trên dòng thời gian của từng em; với gia sư là số bài chờ chấm, đơn xin nghỉ mới của các buổi sắp tới và phản ánh đang mở (`GET /academic/notifications/badge`). Không có chat hay diễn đàn (liên hệ trực tiếp gia sư sẽ đưa giao dịch ra ngoài trung tâm).
_Tránh dùng_: Tin nhắn, inbox

**Grades page** – Bảng điểm (trang học tập):
Theo từng lớp, các bài đã chấm của một học sinh kèm điểm, điểm quy về thang 10 và điểm trung bình; gia sư xem cả lớp (mỗi em một dòng). Khác "bảng điểm từng môn" của gia sư ở tutor-service (`transcript_entries`, minh chứng học lực của gia sư).
_Tránh dùng_: Học bạ, sổ điểm

**Tutor home** – Trang chủ gia sư:
Một lần gọi (`GET /academic/tutor/home`) cho những gì gia sư cần trước tiên: buổi học hôm nay (link vào lớp, điểm danh, nội dung buổi đã ghi chưa), bài chờ chấm, đơn xin nghỉ mới và phản ánh, thẻ từng lớp; công tháng này ở `GET /billing/payroll/work/summary`.
_Tránh dùng_: Dashboard gia sư (dễ nhầm với bảng điều khiển trung tâm)

**Invoice e-mail** – Gửi hóa đơn qua email:
Người thanh toán, Giáo vụ hoặc Admin gửi một hóa đơn đã phát hành tới email của người thanh toán: các dòng phí, tổng, đã trả, còn phải đóng, hạn, và ảnh VietQR về tài khoản trung tâm khi còn nợ. Tối đa 3 lần mỗi hóa đơn mỗi giờ; mỗi lần là một Change record. Học sinh dưới 18 xem hóa đơn của mình nhưng không gửi.
_Tránh dùng_: Xuất PDF, tải hóa đơn

### Cấp độ, mã định danh và tiền công theo giờ ([docs/11](docs/11-rank-vi-pham-spec.md))

**Tutor rank** – Cấp độ gia sư (`TutorProfile.rank`):
`C` Cơ bản, `TC` Tiêu chuẩn, `TT` Tiên tiến. Gia sư được nhận bắt đầu ở `C`; chỉ Admin nâng (từng cấp một), không bao giờ hạ. Mỗi cấp có một **đơn giá giờ** (50.000 / 70.000 / 85.000 VND/giờ); cấp mới trả từ **tháng sau**.
_Tránh dùng_: Hạng, level, bậc lương

**Tutor code** – Mã GS:
`GS.<cấp độ>.<YY><XXX>`: YY = hai số cuối năm được nhận, XXX = ba số ngẫu nhiên còn trống của năm đó (UNIQUE). Lên cấp chỉ đổi tiền tố, 5 chữ số giữ nguyên; mọi mã cũ lưu ở lịch sử mã (`tutor_code_history`).
_Tránh dùng_: Mã nhân viên, ID gia sư

**Student code** – Mã HS:
`HS.<YY><XXX>`: YY = năm tạo hồ sơ học sinh. Cùng với mã GS là cột **Mã định danh** ở trang Người dùng (dấu "—" với vai trò khác).
_Tránh dùng_: Mã học viên, số báo danh

**Hire** – Nhận gia sư:
Bước cuối của tuyển dụng: Admin xác minh (`VERIFY`) hồ sơ của một ứng viên đã **đạt cả phỏng vấn và dạy thử**; gia sư có cấp độ `C`, mã GS và email báo nhận. Gia sư đã `VERIFIED` trước khi có tuyển dụng được coi là đã nhận (YY = năm được xác minh). `VERIFY` sau đó (môn, minh chứng mới) chỉ là duyệt lại, Giáo vụ làm được.
_Tránh dùng_: Tuyển (là cả quy trình tuyển dụng)

**Recruitment** – Tuyển dụng:
Quy trình từ hồ sơ ứng tuyển đến khi nhận hoặc từ chối (`recruitments`, docs/11 §4): `APPLIED` (Chờ duyệt CV) → `CV_PASSED` (Đạt vòng CV) → `INVITED` (Đã mời phỏng vấn và dạy thử) → `HIRED` (Đã nhận) hoặc `REJECTED` (Không nhận). Mọi bước do **Admin** làm; hồ sơ giữ trạng thái `SUBMITTED` suốt quá trình.
_Tránh dùng_: Duyệt hồ sơ (là việc xem từng minh chứng và môn)

**Applicant** – Ứng viên:
Gia sư đã gửi hồ sơ nhưng chưa được nhận. Cần **CV** (loại minh chứng `CV`, PDF hoặc ảnh, không bao giờ hiện ở danh bạ) để gửi hồ sơ.

**CV round** – Vòng CV:
Admin xem CV và hồ sơ rồi bấm "Đạt vòng CV". Không đạt: từ chối kèm lý do (gia sư nhận email).

**Interview and trial invitation** – Email mời phỏng vấn và dạy thử:
**Một** email cho cả hai vòng: ngày giờ phỏng vấn, ngày giờ dạy thử, địa điểm (mặc định địa chỉ trung tâm `CENTRE_ADDRESS`, hoặc link khi trực tuyến), môn dạy thử, ghi chú. Gửi lại được với lịch mới khi chưa ghi kết quả nào. Gia sư cũng thấy lời mời ở trang Hồ sơ.
_Tránh dùng_: Lịch hẹn, buổi học thử (là buổi thử của học sinh, docs/08 §4.2)

**Round result** – Kết quả vòng:
Đạt / Không đạt kèm ghi chú, ghi riêng cho phỏng vấn và cho dạy thử. Chỉ nhận được khi cả hai Đạt.

**Rules page** – Nội quy & Quy định:
Trang của gia sư đã được nhận: cấp độ và tiền công, các loại vi phạm, bảng mức phạt, nghỉ có xin phép tối đa 3 lần / tháng, điều kiện lên cấp. Cùng với "Vi phạm của tôi" chỉ hiện trong menu của gia sư đã nhận.

**Hourly pay** – Tiền công theo giờ:
Tiền công một buổi = đơn giá (VND/giờ) × số giờ **theo lịch** của buổi (`endTime − startTime`), không theo giờ bấm Bắt đầu / Kết thúc. Đơn giá là **đơn giá riêng của lớp** nếu Admin đã đặt ở "Đề xuất gia sư", ngược lại là đơn giá cấp độ của gia sư trong tháng của buổi. Công đã chi không bao giờ tính lại.
_Tránh dùng_: Lương cứng, mức công mỗi buổi (cách tính cũ)

**Class pay override** – Đơn giá riêng của lớp:
Đơn giá giờ Admin gõ khác đơn giá cấp độ khi đề xuất gia sư; thành đơn giá của lớp chính thức từ ngày học sinh vào lớp (`ClassPayRateSet`) và giữ nguyên khi gia sư lên cấp. Chỉ áp dụng cho **đúng gia sư được đặt giá**: lớp chuyển sang gia sư khác (BR-CL-08) thì gia sư mới nhận đơn giá cấp độ của mình. Không áp dụng cho buổi học thử.

**Trial fee** – Phí học thử:
Tiền công của buổi học thử: đơn giá cấp độ × số giờ, ghi "Phí học thử" ở trang trả công. Gia đình không trả gì.

**Centre share** – Phần của trung tâm:
Ở trang trả công theo lớp: **thực thu** (phần đã thu của các dòng học phí của tháng, theo tỉ lệ đã trả của từng hóa đơn) trừ **tiền công** của tháng. **Học phí phát sinh** là tổng các dòng phí của hóa đơn đã phát hành cho tháng đó.
_Tránh dùng_: Lợi nhuận (chưa trừ chi phí khác)

**Up rank queue** – Hàng chờ lên cấp ("Duyệt Up Rank", [docs/11 §6](docs/11-rank-vi-pham-spec.md)):
Hệ thống tự xét, Admin duyệt. Tính từ lần đổi cấp gần nhất (hoặc ngày nhận): **thâm niên** 3 tháng cho `C → TC`, 4 tháng cho `TC → TT`; **đánh giá** trung bình ≥ 4,5 trên ít nhất 5 đánh giá đã duyệt; **0 vi phạm** (không tính vi phạm được chấp nhận giải trình và lần nghỉ có phép miễn phí); **trách nhiệm**: mọi buổi đã dạy có điểm danh, nội dung buổi và bài tập được chấm đúng hạn. Duyệt → lên một cấp, đổi tiền tố mã, đơn giá mới từ tháng sau.
_Tránh dùng_: Thăng hạng, xét lương

### Vi phạm của gia sư ([docs/11 §5](docs/11-rank-vi-pham-spec.md))

**Violation** – Vi phạm (`tutor_violations`):
Một lần gia sư đã nhận làm sai nội quy, có **loại**, **mức độ** (nhẹ / nghỉ có phép / nặng), **lần** (đếm cộng dồn theo loại, không tính vi phạm được chấp nhận giải trình; nghỉ có phép đếm theo tháng), **mức phạt / hình thức** và **trạng thái**. Hệ thống tự phát hiện năm loại (bắt đầu muộn từ 15 phút, kết thúc sớm, không ghi nội dung buổi trong 24 giờ, bài tập chưa chấm 7 ngày sau hạn, hủy buổi dưới 3 giờ trước giờ học); Giáo vụ / Admin ghi tay các loại còn lại (thái độ / đạo đức, bỏ lớp, nghỉ việc, tự ý nghỉ dạy).
_Tránh dùng_: Lỗi, kỷ luật (là quyết định cho thôi việc)

**Paid leave** – Nghỉ có xin phép:
Gia sư hủy buổi từ 3 giờ trước giờ học. Tối đa 3 lần mỗi tháng (lần 1 không phạt, lần 2 50.000 VND, lần 3 100.000 VND); lần thứ 4 trong cùng tháng tính là **nghỉ không phép**. Hủy dưới 3 giờ là vi phạm nhẹ "hủy muộn".

**Unexcused absence** – Tự ý nghỉ dạy (nghỉ không phép):
Vi phạm nặng: lần 1 phạt 200.000 VND, lần 2 400.000 VND, lần 3 cho thôi việc.

**Explanation** – Giải trình:
Lời gia sư trình bày về một vi phạm, gửi một lần trong **3 ngày**. Chỉ **Admin** chấp nhận (không phạt, không tính lần) hoặc không chấp nhận (phạt). Trạng thái: Chờ giải trình → Chờ duyệt → Đã chấp nhận / Không chấp nhận; quá 3 ngày không giải trình → **Tự động trừ**.

**Penalty** – Tiền phạt:
Số tiền trừ vào tiền công của **tháng xảy ra vi phạm** (dòng `PENALTY` âm ở trang trả công), khi Admin không chấp nhận giải trình hoặc quá 3 ngày không giải trình. Tiền phạt nhiều hơn tiền công thì phần chưa trừ chờ kỳ sau.
_Tránh dùng_: Khấu trừ lương (không có lương cứng)

**Dismissal alert** – Cảnh báo cho thôi việc:
Cảnh báo nổi bật ở "Quản lý vi phạm" khi một vi phạm chạm mức cho thôi việc (vi phạm nhẹ lần 4, nghỉ không phép lần 3) hoặc là vi phạm nặng khác (Admin quyết định). **Không bao giờ tự động**: Admin chuyển các lớp đang mở sang gia sư khác (BR-CL-08), vô hiệu hóa tài khoản rồi xác nhận; hoặc giữ lại gia sư.

**Class transfer** – Chuyển lớp:
Admin chuyển một lớp đang mở sang gia sư `VERIFIED` khác (`POST /classes/{id}/transfer`, `ClassTutorChanged`): lịch tuần còn mở, các buổi chưa dạy và lớp học trực tuyến đi theo; buổi đã dạy vẫn trả công cho gia sư cũ.
_Tránh dùng_: Đổi gia sư (là việc của yêu cầu học, khi học thử chưa hợp)
