// 품목·기관 입력 검증 규칙
import { Validator } from './validate.js';
import { HttpError } from './http.js';

export function validateProduct(body) {
  return new Validator(body)
    .text('name', { required: true, max: 200, label: '품목명' })
    .text('std_code', { max: 20, label: '표준코드' })
    .oneOf('type', ['rx', 'otc'], { required: true, label: '구분' })
    .text('spec', { max: 100, label: '규격' })
    .text('lot_no', { max: 50, label: '제조번호(Lot)' })
    .date('expiry_date', { label: '유효기한' })
    .int('stock', { required: true, min: 0, label: '재고' })
    .int('max_per_request', { min: 1, label: '1회 최대 신청수량' })
    .bool01('is_open', { fallback: 1 })
    .done();
}

export function validateInstitution(body) {
  return new Validator(body)
    .text('name', { required: true, max: 200, label: '기관명' })
    .bizNo('biz_no')
    .text('address', { max: 300, label: '주소' })
    .oneOf('status', ['active', 'suspended'], { label: '상태', fallback: 'active' })
    .done();
}

/** biz_no UNIQUE 위반을 409로 변환 */
export function duplicateBizNo(e) {
  const msg = String(e?.message);
  if (/UNIQUE/i.test(msg) && /biz_no/i.test(msg)) {
    return new HttpError(409, 'DUPLICATE_BIZ_NO', '이미 등록된 사업자등록번호입니다.', {
      biz_no: '이미 등록된 사업자등록번호입니다.',
    });
  }
  return e;
}

export function validateUser(body, { requireLoginId }) {
  const v = new Validator(body);
  if (requireLoginId) {
    const id = typeof body.login_id === 'string' ? body.login_id.trim() : '';
    if (!/^[A-Za-z0-9_.-]{4,30}$/.test(id)) {
      v.errors.login_id = '아이디는 영문·숫자·_ . - 로 4~30자여야 합니다.';
    } else {
      v.out.login_id = id;
    }
  }
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const digits = phone.replace(/\D/g, '');
  if (!/^[0-9+\-() ]+$/.test(phone) || digits.length < 9 || digits.length > 13) {
    v.errors.phone = '연락처를 확인해 주세요. (예: 010-1234-5678)';
  } else {
    v.out.phone = phone;
  }
  v.bool01('can_request_rx', { fallback: 0 });
  v.bool01('is_active', { fallback: 1 });
  return v.done();
}

/** login_id UNIQUE 위반을 409로 변환 */
export function duplicateLoginId(e) {
  const msg = String(e?.message);
  if (/UNIQUE/i.test(msg) && /login_id/i.test(msg)) {
    return new HttpError(409, 'DUPLICATE_LOGIN_ID', '이미 사용 중인 아이디입니다.', {
      login_id: '이미 사용 중인 아이디입니다.',
    });
  }
  return e;
}
