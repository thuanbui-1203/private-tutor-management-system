# 09. Hướng dẫn demo: tài khoản mẫu, seed lên VPS, kịch bản theo vai trò

> Dữ liệu mẫu do [`scripts/seed-demo.mjs`](../scripts/seed-demo.mjs) tạo qua API Gateway, đúng như người dùng thật thao tác. Tài liệu này dùng cho buổi demo trên https://app.timgiasu.date (VPS, [docs/06](06-trien-khai-vps.md)) và trên máy (emulator, [docs/03](03-cach-chay.md)). Thuật ngữ theo [GLOSSARY.md](../GLOSSARY.md).

## 1. Mật khẩu ở đâu

- Trên VPS mọi tài khoản demo đăng nhập bằng **email + mật khẩu** (đã đánh dấu email đã xác minh, ADR-0004 bản 2026-11-27). Tất cả dùng **chung một mật khẩu ngẫu nhiên** (24 ký tự trở lên) sinh ra ở mỗi lần chạy seed, trừ khi đặt sẵn `DEMO_PASSWORD`.
- Mật khẩu chỉ được ghi vào **`dumps/demo-passwords.txt`** trên máy chạy seed (thư mục `dumps/` nằm trong `.gitignore`, không bao giờ commit) ở dòng `*@tms.demo: ...`, và in ra màn hình **một lần** khi chạy. Dòng của `admin@tms.local` (do `scripts/rotate-demo-passwords.mjs` ghi) được giữ nguyên.
- Tài liệu này và repo **không** chứa mật khẩu nào. Quên mật khẩu thì chạy lại seed (mục 3): seed chỉ đặt lại mật khẩu, không tạo trùng dữ liệu.
- Trên máy (`pnpm seed:demo`, không có `--real`) các tài khoản là tài khoản Google giả lập trên Auth Emulator, không có mật khẩu: ở trang đăng nhập nhập địa chỉ muốn đóng vai.

## 2. Tài khoản demo

**Admin** không do seed tạo: là tài khoản của chủ dự án, có trong `ADMIN_EMAILS` của `.env` trên VPS. Seed dùng một tài khoản tạm `reviewer@tms.demo` có quyền Admin để duyệt gia sư, cấp vai trò Giáo vụ và đặt đơn giá công; **cuối lần chạy tài khoản này bị vô hiệu hóa** và gỡ quyền, nên không còn Admin thừa nào.

| Email | Vai trò | Cho thấy gì |
|---|---|---|
| `giaovu@tms.demo` | Giáo vụ (`STAFF`) | Bảng điều khiển trung tâm `/staff`: yêu cầu học chờ ghép (An, Tiếng Anh), hồ sơ gia sư chờ duyệt (cô Ngọc), đánh giá gia sư chờ duyệt (An chấm thầy Dũng 5 sao), hóa đơn chờ thanh toán (Gia Bảo); ghép gia sư, xếp học thử, ghi danh, thu học phí, xử lý phản ánh. Vai trò do Admin cấp |
| `gv.hanh@tms.demo` | Gia sư (Toán) | Cô Phạm Thu Hạnh, đã xác minh. Được gia đình Linh chọn sau khi Giáo vụ đề xuất; dạy buổi học thử, ghi đánh giá đầu vào; lớp **Toán 9 – Nhóm nhỏ ôn thi vào 10** (T4 + T7 19:00): link phòng học, tài liệu, bài tập Linh đã nộp và được chấm 8,5; thấy đơn xin nghỉ **kèm lý do** của Linh trên phiếu điểm danh |
| `gv.dung@tms.demo` | Gia sư (Toán) | Thầy Lê Quốc Dũng, đã xác minh. Lớp **Toán 12 – Luyện thi THPT** (CN 08:00); buổi học hôm chạy seed đã điểm danh, có tóm tắt, An đã xác nhận; công dạy ở `/tutor/pay` |
| `gv.ngoc@tms.demo` | Gia sư (Anh) | Cô Ngô Bích Ngọc: **ứng viên** đã gửi hồ sơ + CV, **đạt vòng CV và đã được mời phỏng vấn + dạy thử** (email trong Mailpit khi chạy local), chờ Admin ghi kết quả |
| `gv.minh@tms.demo` | Gia sư (Toán) | Thầy Nguyễn Văn Minh: **Toán 9 – Ôn thi vào 10** (theo tháng, T3 + T6) và **Toán 7 – Kèm 1-1** (theo buổi) |
| `gv.lan@tms.demo` | Gia sư (Anh) | Cô Trần Thị Lan: **IELTS Foundation** (theo tháng) và **Tiếng Anh 6 – Nhóm nhỏ** (theo buổi, CN) |
| `ph.trang@tms.demo` | Phụ huynh | Đỗ Thu Trang, mẹ của Linh, **liên kết với con bằng mã gia đình**, là phụ huynh chính: gửi phiếu yêu cầu học, chọn gia sư, chấm buổi học thử, đồng ý đơn xin nghỉ của con, xem học phí và VietQR (tài khoản trung tâm) |
| `ph.hoa@tms.demo` | Phụ huynh | Nguyễn Thị Hoa, **2 con**: Khoa (tự có tài khoản, liên kết bằng mã, Toán 9 đã đóng đủ) và Hà (mẹ thêm hồ sơ, Toán 7 theo buổi) |
| `ph.nam@tms.demo` | Phụ huynh | Trần Văn Nam: Gia Bảo học Toán 9 **chưa thanh toán** (chờ thanh toán, có VietQR); quá 7 ngày không trả thì tự rút khỏi lớp |
| `ph.tuan@tms.demo` | Phụ huynh | Lê Minh Tuấn: Hoàng Phúc học Toán 9, **đã trả một phần** |
| `ph.thao@tms.demo` | Phụ huynh | Võ Thị Thảo: Đức Huy học 2 lớp (Tiếng Anh 6 theo buổi, IELTS đã đóng đủ) |
| `ph.mai@tms.demo` | Phụ huynh | Đặng Thị Mai: Bảo Ngọc học Tiếng Anh 6 |
| `hs.linh@tms.demo` | Học sinh (15 tuổi) | Đỗ Khánh Linh **tự đăng ký**: yêu cầu học đã đi hết học thử → ghi danh; bài tập đã chấm, tiến trình, đơn xin nghỉ được mẹ đồng ý |
| `hs.an@tms.demo` | Học sinh (20 tuổi) | Trần Bảo An tự đăng ký, **tự thanh toán**: đã xác nhận buổi của thầy Dũng kèm đánh giá 5 sao; yêu cầu học Tiếng Anh đang chờ ghép |
| `hs.khoa@tms.demo` | Học sinh (15 tuổi) | Nguyễn Minh Khoa: tự đăng ký, liên kết với mẹ (Hoa) bằng mã; xem lịch học, chuyên cần |
| `hs.quynhanh@tms.demo` | Học sinh (18 tuổi) | Phạm Quỳnh Anh: **tự thanh toán**, không có phụ huynh; IELTS đã đóng đủ |

Thu Hà, Gia Bảo, Hoàng Phúc, Đức Huy và Bảo Ngọc không có tài khoản riêng: xem các em bằng tài khoản phụ huynh. Hai buổi đã diễn ra là buổi học thử của Linh và buổi của An (seed hẹn 1–2 phút sau lúc chạy rồi chờ tới giờ); lịch hằng tuần bắt đầu từ ngày hôm sau.

## 3. Chạy seed lên VPS (project Firebase thật)

Chạy **trên máy của chủ dự án** (không cần ssh vào VPS), một lần sau khi deploy. Seed chỉ gọi API công khai `https://api.timgiasu.date/api`, không dùng `/internal/test`, không cần `NODE_ENV` khác `production`.

Chuẩn bị (một lần):

1. Firebase Console → Authentication → Sign-in method: bật **Email/Password** (đã bật từ #79).
2. Khóa service account của project thật: đặt file JSON vào `infra/keys/` (thư mục bị git bỏ qua) hoặc trỏ `GOOGLE_APPLICATION_CREDENTIALS` tới nó. Seed từ chối khóa của project `demo-*`.
3. Web API key: lấy từ `frontend/.env.local` (`NEXT_PUBLIC_FIREBASE_API_KEY`) hoặc đặt `FIREBASE_WEB_API_KEY`.
4. `pnpm install` đã chạy (seed mượn `firebase-admin` của identity-service).

Chạy (Git Bash):

```bash
unset FIREBASE_AUTH_EMULATOR_HOST           # --real từ chối khi biến này còn
DEMO_GATEWAY=https://api.timgiasu.date/api node scripts/seed-demo.mjs --real
# muốn tự chọn mật khẩu:  DEMO_PASSWORD='...' DEMO_GATEWAY=... node scripts/seed-demo.mjs --real
```

Seed làm gì:

- Tạo (hoặc cập nhật) tài khoản email + mật khẩu cho mọi địa chỉ `@tms.demo` bằng firebase-admin, email đánh dấu đã xác minh, rồi đăng nhập qua Identity Toolkit (`signInWithPassword`) như app.
- **Database production đã có dữ liệu cũ** của các địa chỉ này mà tài khoản Firebase không còn: phần đó được coi là đã có, mỗi tài khoản được đăng ký lại (`POST /auth/register`), Identity gắn tài khoản Firebase mới vào người dùng cũ nên vai trò và dữ liệu cũ trở lại. Không tạo trùng.
- Phần chưa có thì tạo mới như mục 2 (khoảng 3–4 phút vì phải chờ tới giờ buổi học thử).
- Cuối cùng vô hiệu hóa `reviewer@tms.demo`, kể cả khi seed dừng giữa chừng vì lỗi.
- Chạy lần hai: không tạo gì mới, chỉ đặt lại mật khẩu (mật khẩu mới trong `dumps/demo-passwords.txt`).

Không chạy được: kiểm tra thông báo lỗi. `--real refuses a local gateway`: thiếu hoặc sai `DEMO_GATEWAY`; `sign-in ...: 400 ... OPERATION_NOT_ALLOWED`: chưa bật Email/Password; `INVITED`: địa chỉ đang có lời mời chưa kích hoạt trong Identity (Admin hủy lời mời rồi chạy lại).

Trên máy, cùng mã nguồn với `--real` nhưng trên emulator: `node scripts/seed-demo.mjs --password` (test e2e `seed-demo.e2e.spec.ts` chạy cách này, ghi mật khẩu vào `DEMO_PASSWORD_FILE` riêng).

## 4. Kịch bản demo theo vai trò

Câu chuyện xuyên suốt: **gia đình gửi yêu cầu → trung tâm ghép gia sư → học thử miễn phí → ghi danh chính thức → lớp học trực tuyến → xin nghỉ / xác nhận buổi → trả học phí cho trung tâm và trả công cho gia sư**. Mở mỗi vai trò ở một cửa sổ ẩn danh riêng.

### 4.0 Giao diện TimGiaSu (không cần tài khoản)

1. Mở `/` khi chưa đăng nhập: trang chủ công khai, ô tìm kiếm lớn (môn, khối, hình thức, học phí, tỉnh / phường, giờ rảnh). Tìm "Toán", lớp 9 → `/search`: tab lớp và tab gia sư, "Học phí dự kiến" theo bảng giá niêm yết, "Khớp x/y khung giờ" khi chọn giờ rảnh.
2. Bấm "Đăng ký học" hoặc "Gửi yêu cầu" → hộp thoại mời đăng nhập; đăng nhập xong quay lại đúng bộ lọc.
3. `/price-list`: bảng học phí niêm yết (seed phần 3 tạo 11 dòng mẫu nếu trung tâm chưa có bảng giá). Danh sách màn hình mới ở [docs/10](10-giao-dien.md) mục 2.13–2.42.

### 4.1 Phụ huynh: `ph.trang@tms.demo`

1. Đăng nhập → **Gia đình**: Linh là con, Trang là phụ huynh chính (liên kết bằng mã 6 số, hai bên xác nhận).
2. **Tìm gia sư** (một mục cho cả lớp và gia sư; trang cũ `/parent/catalog`, `/parent/tutors` vẫn mở được): lọc Môn "Toán", Khối 9 → danh sách có phân trang (20 lớp mỗi trang, có tổng số). Tab **Gia sư**: hồ sơ công khai cô Hạnh (chứng chỉ "Đã xác minh bởi Trung tâm", lịch trống, đánh giá), không có số điện thoại hay email.
3. **Yêu cầu học**: yêu cầu Toán 9 đã `ENROLLED`; mở ra thấy từng bước (gửi phiếu, Giáo vụ đề xuất 2 gia sư, gia đình chọn cô Hạnh, học thử, đánh giá đầu vào, ghi danh) và điểm phù hợp gia đình đã chấm.
4. **Xin nghỉ**: đơn của Linh (gửi trước hơn 24 giờ) đã được mẹ đồng ý → buổi đó tính nghỉ có phép, không thu phí. Gửi thêm một đơn cho buổi khác để demo trực tiếp.
5. **Bài tập** / **Tiến trình**: bài tập Linh nộp, điểm 8,5 và nhận xét; báo cáo tháng in được.
6. **Học phí**: hóa đơn ghi danh đã thanh toán; một hóa đơn còn nợ thì có **VietQR về tài khoản trung tâm** (không bao giờ là tài khoản của gia sư, docs/08 C10).

### 4.2 Học sinh: `hs.linh@tms.demo` và `hs.an@tms.demo`

1. `hs.linh`: **Lịch học**, **Bài tập** (nộp bài, xem điểm), **Tiến trình**, **Xin nghỉ** (đơn do Linh gửi, dưới 18 tuổi nên chờ mẹ đồng ý), lớp học trực tuyến có link phòng học từ 15 phút trước giờ học.
2. `hs.an` (20 tuổi): **Xác nhận buổi học**: buổi của thầy Dũng đã xác nhận kèm đánh giá 5 sao; **Yêu cầu học**: Tiếng Anh đang chờ Giáo vụ ghép; **Học phí**: tự là người thanh toán.

### 4.3 Giáo vụ: `giaovu@tms.demo`

1. Đăng nhập → **Tổng quan** (`/staff`): các ô yêu cầu chờ ghép, học thử sắp tới, phản ánh, hóa đơn quá hạn / chờ thanh toán, hồ sơ gia sư và đánh giá chờ duyệt; mỗi ô có đường dẫn tới màn xử lý.
2. **Yêu cầu học** → yêu cầu Tiếng Anh của An: **Nhận xử lý** → đề xuất 1–3 gia sư đã xác minh (danh bạ có phân trang). Đơn giá công do Admin đặt (mục 4.5), Giáo vụ không đụng tới lương.
3. **Duyệt gia sư** → hồ sơ cô Ngọc: xem file minh chứng và CV, quyết định từng môn và chứng chỉ; cột **Tuyển dụng** cho biết cô đã được mời phỏng vấn. Các bước tuyển dụng và nút **Nhận gia sư** / **Từ chối** chỉ Admin làm (mục 4.5).
4. **Duyệt đánh giá** → đánh giá 5 sao của An cho thầy Dũng → duyệt, đánh giá hiện trên hồ sơ công khai (không có tên học sinh).
5. **Hóa đơn** → hóa đơn chờ thanh toán của Gia Bảo → **Ghi nhận thanh toán** (không ghi được quá số còn nợ) → hóa đơn `PAID`, ghi danh của em chuyển `ACTIVE`. VietQR trên hóa đơn là tài khoản trung tâm.
6. **Phản ánh**: khi phụ huynh phản ánh một buổi (demo trực tiếp ở mục 4.1), Giáo vụ xử lý đúng (sửa điểm danh) hoặc bác bỏ; công của buổi chờ tới lúc xử lý xong.
7. **Quản lý vi phạm** (docs/11 §5): danh sách vi phạm (vi phạm mẫu của cô Hạnh và thầy Dũng), lọc Mức độ / Trạng thái, tìm theo mã GS, tên, SĐT, email; **Ghi nhận vi phạm** bằng tay (ví dụ "Thái độ / đạo đức"). Giáo vụ không có nút xét giải trình hay cho thôi việc (chỉ Admin).

### 4.4 Gia sư: `gv.hanh@tms.demo` (và `gv.dung@tms.demo`)

1. **Lớp học** → Toán 9 – Nhóm nhỏ → **Lớp học trực tuyến**: link phòng học, tài liệu, giao bài tập mới, chấm bài.
2. **Lịch dạy** → buổi Linh xin nghỉ → **Điểm danh**: thấy đơn xin nghỉ **kèm lý do** ("Em đi thi học sinh giỏi cấp quận") và trạng thái xác nhận của gia đình; gia sư của lớp khác không mở được phiếu này (P8).
3. **Yêu cầu học**: yêu cầu cô được đề xuất (chỉ phường/xã, không có liên lạc hay ngân sách của gia đình) và đánh giá đầu vào đã nộp.
4. **Công dạy** (`/tutor/pay`): công từng buổi = đơn giá giờ theo cấp độ (cô Hạnh `C` 50.000 VND/giờ; thầy Dũng được dữ liệu mẫu nâng lên `TC`, 70.000 VND/giờ từ tháng sau) × số giờ theo lịch; buổi học thử là "Phí học thử" theo cùng cách tính (docs/11 §1). Gia sư **không** thấy hóa đơn, học phí hay thanh toán của gia đình (menu không có, mở thẳng đường dẫn thì báo không có quyền).
5. **TK nhận lương**: tài khoản ngân hàng chỉ để trung tâm chuyển tiền công, không dùng cho VietQR học phí.
6. **Nội quy & Quy định** (chỉ gia sư đã được nhận): cấp độ và tiền công, các loại vi phạm, bảng mức phạt, nghỉ có xin phép tối đa 3 lần / tháng, điều kiện lên cấp; **Vi phạm của tôi**: cô Hạnh thấy vi phạm "Bắt đầu muộn" lần 1 (cảnh cáo, 0 VND) với giải trình đã gửi, chờ Admin; thầy Dũng thấy "Tự ý nghỉ dạy" lần 1 (200.000 VND), còn 3 ngày để giải trình. Bấm Bắt đầu muộn từ 15 phút, Kết thúc trước giờ, hủy buổi (từ 3 giờ trước = nghỉ có xin phép, dưới 3 giờ = hủy muộn) cũng tự sinh vi phạm. Đăng nhập `gv.ngoc@tms.demo` thì menu không có hai mục này, trang **Hồ sơ** hiện thẻ **Tuyển dụng** với lịch phỏng vấn, dạy thử và địa điểm.
7. **Học sinh** → Đỗ Khánh Linh: điểm theo thời gian, mục tiêu, chuyên cần; phụ huynh chỉ có tên (không số điện thoại, email, người thanh toán), muốn trao đổi thì nhắn Giáo vụ ([docs/10](10-giao-dien.md) 2.34). **Tạo lớp**: không có ô học phí, lớp lấy giá niêm yết theo môn, khối, hình thức (2.35).

### 4.5 Admin: tài khoản của chủ dự án

1. **Tổng quan** (`/admin/overview`): cùng bảng điều khiển như Giáo vụ; menu có thêm Doanh thu, Trả công, TK phụ huynh, Nhật ký.
2. **Người dùng**: cột **Mã định danh** (`GS.C.…` của gia sư, `HS.…` của học sinh); thấy `giaovu@tms.demo` là Giáo vụ; cấp / thu hồi vai trò Giáo vụ (chỉ Admin); **Xem thông tin** theo vai trò (học sinh: mã, ngày sinh, trường, phụ huynh, lớp; phụ huynh: con liên kết).
3. **Gia sư** → cột **Mã GS** → **Xem thông tin** của thầy Dũng (`/admin/tutors/<id>`): mã `GS.TC.…`, cấp độ, minh chứng, lớp đang dạy, đánh giá, tài khoản ngân hàng che số; nút **Lên rank** (lên `TT`, đơn giá mới từ tháng sau) và **Vô hiệu hóa** (docs/11 §8).
4. **Duyệt gia sư** → lọc "Đã mời phỏng vấn" → hồ sơ cô Ngọc (docs/11 §4): thẻ **Tuyển dụng** có lời mời đã gửi; ghi **Kết quả phỏng vấn** và **Kết quả dạy thử** (Đạt / Không đạt + ghi chú), quyết định từng minh chứng và môn rồi **Nhận gia sư** (cấp `C`, mã `GS.C.…`, email báo nhận) hoặc **Từ chối** kèm lý do (email từ chối). Một gia sư mới tự đăng ký: **Đạt vòng CV** → form **Gửi email mời** (ngày giờ phỏng vấn, ngày giờ dạy thử, địa điểm để trống = địa chỉ trung tâm hoặc link khi trực tuyến, môn dạy thử, ghi chú). Chạy local thì xem các email ở Mailpit `http://localhost:8025`.
5. **Yêu cầu học** → "Đề xuất gia sư": mỗi gia sư hiện "Tên - Cấp độ - Môn", đơn giá công (VND/giờ) tự điền theo cấp độ; sửa thì thành đơn giá riêng của lớp chính thức. Học thử không cần đặt đơn giá.
6. **Doanh thu**: học phí đã lập hóa đơn và đã thu theo tháng của cả trung tâm.
7. **Trả công**: bảng **Tiền công theo lớp** (loại Chính thức / Phí học thử, Mã GS + cấp độ, số buổi + giờ, đơn giá, tiền công, học phí phát sinh, thực thu, phần trung tâm), rồi xem trước kỳ lương, tạo kỳ, quét QR sandbox một lần cho tổng tiền, hệ thống tự chia cho từng gia sư (docs/07 §6, docs/11 §3).
8. **Nhật ký**: ai đã làm gì (Access / Change record), tra theo correlation id.
9. **Quản lý vi phạm** (docs/11 §5): vi phạm của cô Hạnh ở "Chờ duyệt" → **Xét giải trình** → Chấp nhận (không phạt, không tính lần) hoặc Không chấp nhận kèm ghi chú (tiền phạt thành dòng "Tiền phạt vi phạm" âm ở công tháng đó). Ghi thêm 3 vi phạm "Bắt đầu muộn" cho cùng gia sư → lần 4 hiện **Cảnh báo cho thôi việc** ở đầu trang → **Xem xét**: chuyển từng lớp đang mở sang gia sư khác (**Chuyển lớp**), rồi **Vô hiệu hóa và cho thôi việc**, hoặc **Giữ lại**. Trang **Xem thông tin** của gia sư có mục Vi phạm.
10. **Duyệt Up Rank** (`/admin/uprank`, docs/11 §6, chỉ Admin): mặc định lọc "Đủ điều kiện" → cô Lan (`gv.lan@tms.demo`, `GS.C.…`): Cơ bản → Tiêu chuẩn, mã mới `GS.TC.…`, SĐT, Email, **Số tháng dạy 4/3**, đánh giá trung bình 5 ★ trên 5 đánh giá đã duyệt, **Vi phạm 0**, trách nhiệm đủ; mở "Nhận xét của phụ huynh / học sinh (5)" thấy sao và nhận xét (một đánh giá chỉ chấm sao). **Xem thông tin** mở trang của cô (mục **Điều kiện lên cấp** cùng danh sách); **Duyệt Up Rank** → cô lên `TC`, chỉ tiền tố mã đổi, đơn giá 70.000 VND/giờ từ tháng sau, cô rời danh sách "Đủ điều kiện" (thâm niên tính lại từ hôm nay, `TC → TT` cần 4 tháng). Lọc "Chưa đủ điều kiện" thấy cô Hạnh (vi phạm, chưa đủ thâm niên và đánh giá) với từng điều kiện còn thiếu. Dữ liệu của cô Lan do bước cuối của seed ghi thẳng vào database tutor-service (lùi ngày nhận 4 tháng, thêm 5 đánh giá) qua `docker exec`; chạy seed trên VPS thì đặt `DEMO_PG_CONTAINER` là tên container PostgreSQL ở đó, không có Docker thì bước này bỏ qua.
11. **Duyệt đánh giá** (Admin và Giáo vụ): đánh giá chỉ chấm sao hiện "Chỉ chấm sao, không có nhận xét." và vẫn duyệt như thường.
