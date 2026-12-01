'use client';
/**
 * A Staff member's or Admin's own contact card (docs/11 S1): name, phone and province, shown in
 * the "Người dùng" list and found by its search. Tutors keep theirs in their profile, Parents on
 * the family page.
 */
import { useState } from 'react';
import {
  isVnPhone,
  PHONE_HINT,
  PhoneInput,
  phoneDigits,
  ProvinceSelect,
} from '@/components/contact-fields';
import { ActionButton, ErrorBox, Field, Loaded, Notice, PageHead, useLoad } from '@/components/ui';
import { api, describeError } from '@/lib/api';
import type { UserView } from '@/lib/types';

export default function AccountPage() {
  const me = useLoad(() => api.get<UserView>('/users/me'));
  return (
    <>
      <PageHead
        title="Thông tin liên hệ"
        sub="Họ tên, số điện thoại và tỉnh/thành của tài khoản. Không bắt buộc với Giáo vụ và quản trị viên."
      />
      <Loaded state={me}>{(u) => <ContactForm user={u} onSaved={me.setData} />}</Loaded>
    </>
  );
}

function ContactForm({ user, onSaved }: { user: UserView; onSaved: (u: UserView) => void }) {
  const [fullName, setFullName] = useState(user.fullName ?? '');
  const [phone, setPhone] = useState(user.phone ?? '');
  const [provinceCode, setProvinceCode] = useState<number | null>(user.provinceCode ?? null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="card stack"
      onSubmit={(e) => e.preventDefault()}
      aria-label="Thông tin liên hệ"
    >
      {saved && <Notice tone="success">Đã lưu.</Notice>}
      <ErrorBox error={error} />
      <p className="hint">Email đăng nhập: {user.email}</p>
      <div className="grid">
        <Field label="Họ và tên">
          <input value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} />
        </Field>
        <Field label="Số điện thoại" hint={PHONE_HINT}>
          <PhoneInput value={phone} onChange={setPhone} />
        </Field>
        <Field label="Tỉnh/thành">
          <ProvinceSelect value={provinceCode} onChange={setProvinceCode} />
        </Field>
      </div>
      <div className="row">
        <ActionButton
          type="submit"
          busyLabel="Đang lưu…"
          onClick={async () => {
            setError('');
            setSaved(false);
            if (phone.trim() && !isVnPhone(phone))
              return setError(`Số điện thoại chưa đúng. ${PHONE_HINT}.`);
            try {
              const { data } = await api.patch<UserView>('/users/me', {
                fullName: fullName.trim() || null,
                phone: phone.trim() ? phoneDigits(phone) : null,
                provinceCode,
              });
              onSaved(data);
              setSaved(true);
            } catch (err) {
              setError(describeError(err));
            }
          }}
        >
          Lưu
        </ActionButton>
      </div>
    </form>
  );
}
