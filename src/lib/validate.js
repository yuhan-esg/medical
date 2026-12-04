// 입력값 검증 — 실패 시 필드별 메시지를 모아 400으로 돌려줍니다.
import { HttpError } from './http.js';

export class Validator {
  constructor(body) {
    this.body = body;
    this.out = {};
    this.errors = {};
  }

  _raw(field) {
    const v = this.body[field];
    if (v === undefined || v === null) return null;
    if (typeof v === 'string') {
      const t = v.trim();
      return t === '' ? null : t;
    }
    return v;
  }

  text(field, { required = false, max = 200, label = field } = {}) {
    const v = this._raw(field);
    if (v === null) {
      if (required) this.errors[field] = `${label}은(는) 필수입니다.`;
      else this.out[field] = null;
      return this;
    }
    const s = String(v);
    if (s.length > max) this.errors[field] = `${label}은(는) ${max}자 이하여야 합니다.`;
    else this.out[field] = s;
    return this;
  }

  int(field, { required = false, min = 0, max = 1_000_000_000, label = field } = {}) {
    const v = this._raw(field);
    if (v === null) {
      if (required) this.errors[field] = `${label}은(는) 필수입니다.`;
      else this.out[field] = null;
      return this;
    }
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) {
      this.errors[field] = `${label}은(는) ${min} 이상 ${max} 이하의 정수여야 합니다.`;
    } else {
      this.out[field] = n;
    }
    return this;
  }

  oneOf(field, allowed, { required = false, label = field, fallback } = {}) {
    const v = this._raw(field);
    if (v === null) {
      if (fallback !== undefined) this.out[field] = fallback;
      else if (required) this.errors[field] = `${label}은(는) 필수입니다.`;
      else this.out[field] = null;
      return this;
    }
    if (!allowed.includes(v)) this.errors[field] = `${label} 값이 올바르지 않습니다.`;
    else this.out[field] = v;
    return this;
  }

  bool01(field, { fallback = 0 } = {}) {
    const v = this.body[field];
    if (v === undefined || v === null || v === '') this.out[field] = fallback;
    else this.out[field] = v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    return this;
  }

  date(field, { required = false, label = field } = {}) {
    const v = this._raw(field);
    if (v === null) {
      if (required) this.errors[field] = `${label}은(는) 필수입니다.`;
      else this.out[field] = null;
      return this;
    }
    const s = String(v);
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))
      && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
    if (!ok) this.errors[field] = `${label}은(는) YYYY-MM-DD 형식이어야 합니다.`;
    else this.out[field] = s;
    return this;
  }

  /** 사업자등록번호/고유번호: 하이픈 등 제거 후 숫자 10자리 */
  bizNo(field, { label = '사업자등록번호' } = {}) {
    const v = this._raw(field);
    if (v === null) {
      this.errors[field] = `${label}은(는) 필수입니다.`;
      return this;
    }
    const digits = String(v).replace(/\D/g, '');
    if (digits.length !== 10) this.errors[field] = `${label}은(는) 숫자 10자리여야 합니다.`;
    else this.out[field] = digits;
    return this;
  }

  done() {
    if (Object.keys(this.errors).length) {
      throw new HttpError(400, 'VALIDATION_FAILED', '입력값을 확인해 주세요.', this.errors);
    }
    return this.out;
  }
}
