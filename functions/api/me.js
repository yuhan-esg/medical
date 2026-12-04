// GET /api/me   로그인한 담당자 정보
import { json } from '../../src/lib/http.js';

export async function onRequestGet({ data }) {
  const s = data.session;
  return json({
    user: {
      login_id: s.login_id,
      phone: s.phone,
      can_request_rx: !!s.can_request_rx,
      must_change_password: !!s.must_change_password,
    },
    institution: { id: s.institution_id, name: s.institution_name },
  });
}
