'use client';
/**
 * "Nội quy & Quy định" (docs/11 §1, §5, §6): the rules a hired Tutor works under. Static: the
 * numbers are the owner's decisions of 2026-12-01; the API applies them.
 */
import { formatMoney } from '@/lib/format';
import { RANK_LABEL, RANK_RATE_PER_HOUR, type TutorRank } from '@/lib/tutors';

const RANKS: TutorRank[] = ['C', 'TC', 'TT'];

export default function RulesPage() {
  return (
    <>
      <h1>Nội quy &amp; Quy định</h1>
      <p className="hint">
        Áp dụng cho mọi gia sư đã được trung tâm nhận. Vi phạm được đếm cộng dồn mọi thời gian,
        riêng theo từng loại. Mọi khoản phạt chỉ trừ vào lương sau khi Quản trị viên bác giải trình
        hoặc quá 3 ngày bạn không gửi giải trình.
      </p>

      <section className="card" style={{ marginTop: '1rem' }} aria-labelledby="rules-rank">
        <h2 id="rules-rank" style={{ marginTop: 0 }}>
          1. Cấp độ và tiền công
        </h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Cấp độ</th>
                <th>Mã</th>
                <th className="num">Tiền công</th>
              </tr>
            </thead>
            <tbody>
              {RANKS.map((r) => (
                <tr key={r}>
                  <td>{RANK_LABEL[r]}</td>
                  <td>{r}</td>
                  <td className="num">{formatMoney(RANK_RATE_PER_HOUR[r])} / giờ</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul>
          <li>
            Tiền công một buổi = đơn giá × số giờ <strong>theo lịch</strong> (giờ kết thúc − giờ bắt
            đầu), không theo giờ bấm Bắt đầu / Kết thúc.
          </li>
          <li>Lên cấp thì đơn giá mới áp dụng từ tháng sau; cấp độ không bao giờ giảm.</li>
          <li>
            Một lớp có thể có đơn giá riêng do Quản trị viên đặt khi đề xuất bạn; đơn giá đó giữ
            nguyên khi bạn lên cấp. Buổi học thử trả theo cấp độ × giờ, ghi “Phí học thử”.
          </li>
          <li>
            Mã gia sư <code>GS.&lt;cấp độ&gt;.&lt;5 số&gt;</code>: lên cấp chỉ đổi phần cấp độ, 5
            chữ số giữ nguyên.
          </li>
        </ul>
      </section>

      <section className="card" style={{ marginTop: '1rem' }} aria-labelledby="rules-kinds">
        <h2 id="rules-kinds" style={{ marginTop: 0 }}>
          2. Các loại vi phạm
        </h2>
        <h3>Vi phạm nhẹ (hệ thống tự phát hiện)</h3>
        <ul>
          <li>Bắt đầu buổi học muộn từ 15 phút trở lên.</li>
          <li>Kết thúc buổi học sớm hơn lịch.</li>
          <li>Không ghi nội dung buổi học trong 24 giờ sau buổi.</li>
          <li>Bài tập chưa chấm 7 ngày sau hạn nộp.</li>
          <li>Xin nghỉ hoặc hủy buổi dưới 3 giờ trước giờ học.</li>
        </ul>
        <h3>Vi phạm nặng (Giáo vụ hoặc Quản trị viên ghi nhận)</h3>
        <ul>
          <li>Tự ý nghỉ dạy (nghỉ không phép).</li>
          <li>Thái độ, đạo đức không phù hợp.</li>
          <li>Bỏ lớp; nghỉ việc không báo trước.</li>
        </ul>
        <p className="hint">
          Bạn được gửi giải trình cho từng vi phạm; chỉ Quản trị viên chấp nhận hoặc bác giải trình.
          Vi phạm có giải trình được chấp nhận không bị phạt và không tính khi xét lên cấp.
        </p>
      </section>

      <section className="card" style={{ marginTop: '1rem' }} aria-labelledby="rules-penalty">
        <h2 id="rules-penalty" style={{ marginTop: 0 }}>
          3. Mức phạt
        </h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Loại</th>
                <th>Lần 1</th>
                <th>Lần 2</th>
                <th>Lần 3</th>
                <th>Lần 4</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Nhẹ</td>
                <td>Cảnh cáo, {formatMoney(0)} (vẫn ghi là vi phạm)</td>
                <td>{formatMoney(25_000)}</td>
                <td>{formatMoney(25_000)}</td>
                <td>Cho thôi việc</td>
              </tr>
              <tr>
                <td>Nghỉ có xin phép (trước giờ học ít nhất 3 giờ)</td>
                <td>{formatMoney(0)}</td>
                <td>{formatMoney(50_000)}</td>
                <td>{formatMoney(100_000)}</td>
                <td>Lần thứ 4 trong tháng tính là nghỉ không phép</td>
              </tr>
              <tr>
                <td>Nghỉ không phép (nặng)</td>
                <td>{formatMoney(200_000)}</td>
                <td>{formatMoney(400_000)}</td>
                <td>Cho thôi việc</td>
                <td>—</td>
              </tr>
              <tr>
                <td>Nặng khác</td>
                <td colSpan={4}>Ghi là vi phạm nặng; Quản trị viên quyết định cho thôi việc</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul>
          <li>Nghỉ có xin phép: tối đa 3 lần mỗi tháng, đếm lại từ đầu mỗi tháng.</li>
          <li>
            Tiền phạt trừ vào lương <strong>của tháng xảy ra vi phạm</strong>, khi Quản trị viên bác
            giải trình hoặc quá 3 ngày không có giải trình.
          </li>
          <li>
            Chạm mức cho thôi việc: Quản trị viên xem xét và xác nhận; việc vô hiệu hóa tài khoản và
            chuyển lớp đang dạy không bao giờ tự động.
          </li>
        </ul>
      </section>

      <section className="card" style={{ marginTop: '1rem' }} aria-labelledby="rules-up">
        <h2 id="rules-up" style={{ marginTop: 0 }}>
          4. Điều kiện lên cấp
        </h2>
        <p>Hệ thống tự xét, Quản trị viên duyệt. Cần đủ cả bốn điều kiện trong khoảng xét:</p>
        <ol>
          <li>
            Thâm niên: 3 tháng để lên Tiêu chuẩn (C → TC), 4 tháng để lên Tiên tiến (TC → TT), tính
            từ lần đổi cấp trước (hoặc ngày được nhận).
          </li>
          <li>Điểm đánh giá trung bình từ 4,5 trở lên với ít nhất 5 đánh giá đã duyệt.</li>
          <li>
            Không có vi phạm nào (vi phạm có giải trình được chấp nhận và lần nghỉ có xin phép đầu
            tiên trong tháng không tính).
          </li>
          <li>Trách nhiệm: mọi buổi đều có điểm danh, nội dung buổi và bài tập đã chấm.</li>
        </ol>
        <p className="hint">Được duyệt: lên một cấp, đổi tiền tố mã, đơn giá mới từ tháng sau.</p>
      </section>
    </>
  );
}
