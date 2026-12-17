// =====================================================================
// SINO ทำเบิกออนไลน์ — ส่วนที่ 2–9: ใบเบิก, ยื่นเบิก, อนุมัติ, Memo, เอกสาร, ลายเซ็น, ทำเบิกแทน, กติกาการเบิก
// ไฟล์นี้ไม่มีรหัสผ่านหรือ key (key อยู่ใน config.js)
// =====================================================================
'use strict';

const cfg = window.APP_CONFIG || {};
const $app = document.getElementById('app');
const sb = (cfg.SUPABASE_URL && cfg.SUPABASE_KEY && !cfg.SUPABASE_KEY.startsWith('วาง'))
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY)
  : null;

const S = { session: null, profile: null, settings: {}, delegates: [], refs: { cats: [], gls: [], ccs: [], levels: {} } };
const canActFor = (empId) => empId === (S.profile && S.profile.id) || S.delegates.some((d) => d.id === empId);
const svpEnd = () => (S.settings.workflow_end || 'full') === 'svp';
const BUCKET = 'receipts';

// ---------------------------------------------------------------------
// ตัวช่วย
// ---------------------------------------------------------------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const round2 = (n) => Math.round(n * 100) / 100;

const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const monthLabel = (iso) => { const [y, m] = iso.split('-').map(Number); return `${TH_MONTHS[m - 1]} ${y + 543}`; };
const bkkToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
const monthStart = (iso) => iso.slice(0, 7) + '-01';
function addMonths(iso, n) {
  let [y, m] = iso.split('-').map(Number);
  m += n;
  while (m < 1) { m += 12; y--; }
  while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, '0')}-01`;
}
const fmtDate = (iso) => { if (!iso) return '-'; const d = iso.slice(0, 10).split('-'); return `${d[2]}/${d[1]}/${+d[0] + 543}`; };
const fmtDateTime = (ts) => new Date(ts).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' });

const STATUS = {
  draft: ['ร่าง', 'draft'],
  pending_approval: ['รอ SVP อนุมัติ', 'wait'],
  svp_approved: ['SVP อนุมัติแล้ว', 'ok'],
  pending_ceo: ['รอ CEO อนุมัติ', 'wait'],
  pending_fhr: ['รอ SVP F&HR อนุมัติ Memo', 'wait'],
  pending_hr: ['รอ HR', 'wait'],
  pending_accounting: ['รอบัญชีตรวจ', 'wait'],
  pending_payment: ['รอโอนเงิน', 'wait'],
  paid: ['จ่ายแล้ว', 'ok'],
  returned: ['ส่งกลับแก้ไข', 'bad'],
  rejected: ['ไม่อนุมัติ', 'bad'],
  cancelled: ['ยกเลิก', 'draft'],
};
const chip = (st) => { const s = STATUS[st] || [st, '']; return `<span class="chip ${s[1]}">${esc(s[0])}</span>`; };
const ROUTE_LABEL = { general: 'ค่าใช้จ่ายทั่วไป', welfare: 'สวัสดิการ' };
const RECEIPT_TYPES = [
  ['tax_invoice', 'ใบกำกับภาษีเต็มรูป (ตัวจริง)'], ['e_tax', 'e-Tax Invoice'],
  ['receipt', 'ใบเสร็จรับเงิน'], ['cash_bill', 'บิลเงินสด'], ['substitute', 'ไม่มีใบเสร็จ (ใช้ใบรับรองแทน)'],
];
const PAY_METHODS = [['transfer', 'โอนเงิน'], ['card', 'บัตรเครดิต'], ['cash', 'เงินสด'], ['easypass', 'Easy Pass / M-Flow']];
const FILE_KINDS = [
  ['receipt', 'ใบเสร็จ / ใบกำกับภาษี'], ['payment_proof', 'หลักฐานการจ่าย (สลิป / Statement)'], ['substitute_form', 'ใบรับรองแทนใบเสร็จ'],
  ['entertain_form', 'บันทึกขออนุมัติเลี้ยงรับรอง'], ['memo', 'Memo ที่อนุมัติแล้ว'],
  ['map', 'แผนที่ระยะทาง'], ['statement', 'Statement บัตรเครดิต'], ['other', 'อื่นๆ'],
];
const kindLabel = (k) => (FILE_KINDS.find((x) => x[0] === k) || [k, k])[1];
const catOf = (code) => S.refs.cats.find((c) => c.code === code);
// เลี้ยงรับรอง/ของขวัญ ใช้บันทึกขออนุมัติเลี้ยงรับรอง ไม่ใช้ใบปะหน้า (ยกเว้นต่างประเทศที่ไม่ลง Job → รวมในใบสรุปต่างประเทศ)
const isEntertainSet = (it) => ['ENTERTAIN', 'GIFT'].includes(it.category_code)
  && !(it.is_overseas && !String((it.details || {}).job_ref || '').trim());
const claimTitle = (items) => {
  const names = [...new Set((items || []).map((it) => { const c = S.refs.cats.find((x) => x.code === it.category_code); return c ? c.name : it.category_code; }))];
  return names.length ? names.join(' / ') : 'ใบเบิกใหม่';
};

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}
const errMsg = (e) => (e && (e.message || e.error_description)) || 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง';

// ขั้นที่แต่ละ role ต้องดำเนินการ
const QUEUE = {
  svp: ['pending_approval'],
  ceo: ['pending_ceo'],
  hr: ['pending_hr'],
  accounting: ['pending_accounting', 'pending_payment'],
  admin: ['pending_approval', 'pending_ceo', 'pending_fhr', 'pending_hr', 'pending_accounting', 'pending_payment'],
};
function queueStatuses() {
  if (!S.profile) return [];
  if (svpEnd()) {   // เฟสแรก: ในระบบมีแค่ขั้น SVP
    if (S.profile.role === 'admin') return ['pending_approval', 'svp_approved'];
    return ['svp', 'ceo'].includes(S.profile.role) ? ['pending_approval'] : [];
  }
  const sts = [...(QUEUE[S.profile.role] || [])];
  if (S.profile.is_fhr && !sts.includes('pending_fhr')) sts.push('pending_fhr');
  return sts;
}
const isApprover = () => queueStatuses().length > 0;

function showTop(on) {
  document.getElementById('topbar').hidden = !on;
  if (!on || !S.profile) return;
  document.getElementById('who').textContent = S.profile.full_name || S.profile.email || '';
  const nav = document.getElementById('nav');
  const h = location.hash || '#/';
  const onApprove = h === '#/approve';
  const onMe = h === '#/me';
  const onHist = h === '#/history';
  nav.innerHTML = `<a href="#/" class="${onApprove || onMe || onHist || h === '#/customers' || h === '#/premos' ? '' : 'on'}">ใบเบิกของฉัน</a>
    <a href="#/history" class="${onHist ? 'on' : ''}">ประวัติ / คัดลอก</a>
    <a href="#/premos" class="${h === '#/premos' ? 'on' : ''}">Memo ล่วงหน้า</a>
    ${isApprover() ? `<a href="#/approve" class="${onApprove ? 'on' : ''}">${S.profile.role === 'admin' ? 'ใบเบิกที่ค้างอยู่' : 'รอดำเนินการ'}<span class="count" id="qcount"></span></a>` : ''}
    ${S.profile.role === 'admin' ? `<a href="#/customers" class="${h === '#/customers' ? 'on' : ''}">ลูกค้า</a>` : ''}
    <a href="#/me" class="${onMe ? 'on' : ''}">ลายเซ็น</a>`;
  if (!isApprover()) return;
  queueQuery(false).then(({ count }) => {
    const el = document.getElementById('qcount');
    if (el) el.textContent = count ? String(count) : '';
  });
}

function queueQuery(withRows) {
  const sts = queueStatuses();
  const cols = withRows
    ? 'id, ref_no, claim_month, route, project, status, total_amount, max_item_amount, memo_required, submitted_at, employee:profiles!claims_employee_id_fkey(full_name, emp_code), items:claim_items(count), memos:memos!memos_claim_id_fkey(count)'
    : 'id';
  let q = sb.from('claims')
    .select(cols, withRows ? undefined : { count: 'exact', head: true })
    .in('status', sts)
    .neq('employee_id', S.profile.id);
  if (withRows) q = q.order('submitted_at', { ascending: true });
  return q;
}

// ---------------------------------------------------------------------
// เริ่มต้น + เส้นทางหน้า
// ---------------------------------------------------------------------
async function init() {
  if (!sb) {
    $app.innerHTML = `<div class="note err">ยังไม่ได้ใส่ค่าใน <b>config.js</b> — ใส่ SUPABASE_URL และ Publishable key ก่อนใช้งาน</div>`;
    return;
  }
  const { data } = await sb.auth.getSession();
  S.session = data.session;
  sb.auth.onAuthStateChange((event, session) => {
    S.session = session;
    if (event === 'SIGNED_OUT') { S.profile = null; location.hash = '#/login'; route(); }
  });
  document.getElementById('logout').addEventListener('click', () => sb.auth.signOut());
  window.addEventListener('hashchange', route);
  route();
}

async function route() {
  const h = location.hash || '#/';
  if (!S.session) { showTop(false); return viewLogin(); }
  if (!S.profile) { const ok = await loadMe(); if (!ok) return; }
  showTop(true);
  window.scrollTo(0, 0);
  $app.classList.remove('wide');
  const m = h.match(/^#\/claim\/([0-9a-f-]{36})$/);
  if (h === '#/new') return viewNew();
  if (h === '#/me') return viewMe();
  if (h === '#/premos') return viewPreMemos();
  if (h === '#/history') return viewHistory();
  if (h === '#/customers') return S.profile.role === 'admin' ? viewCustomers() : viewHome();
  if (h === '#/approve') return isApprover() ? viewApprove() : viewHome();
  if (m) return viewClaim(m[1]);
  return viewHome();
}

async function loadMe() {
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;
  const { data: p, error } = await sb.from('profiles').select('*').eq('id', S.session.user.id).single();
  if (error || !p) {
    $app.innerHTML = `<div class="note err">ไม่พบข้อมูลพนักงานของบัญชีนี้ กรุณาแจ้ง admin</div>`;
    return false;
  }
  if (!p.active) {
    await sb.auth.signOut();
    toast('บัญชีนี้ถูกปิดใช้งาน');
    return false;
  }
  S.profile = p;
  const [cats, gls, levels, settings, delegs, ccs] = await Promise.all([
    sb.from('expense_categories').select('*').eq('active', true).order('sort_order'),
    sb.from('gl_codes').select('*').eq('active', true).order('code'),
    sb.from('position_levels').select('*'),
    sb.from('app_settings').select('key, value'),
    sb.from('delegates').select('employee:profiles!delegates_employee_id_fkey(id, full_name, level_code)').eq('delegate_id', p.id),
    sb.from('cost_centers').select('*').eq('active', true).order('code'),
  ]);
  S.refs.ccs = (ccs && ccs.data) || [];
  S.delegates = ((delegs && delegs.data) || []).map((d) => d.employee).filter(Boolean);
  S.settings = Object.fromEntries((settings.data || []).map((x) => [x.key, x.value]));
  S.refs.cats = cats.data || [];
  S.refs.gls = gls.data || [];
  S.refs.levels = Object.fromEntries((levels.data || []).map((l) => [l.code, l]));
  return true;
}

// ---------------------------------------------------------------------
// หน้าเข้าสู่ระบบ
// ---------------------------------------------------------------------
function viewLogin() {
  $app.innerHTML = `
    <div class="login">
      <p class="brand-big">SINO <span>ทำเบิกออนไลน์</span></p>
      <p class="muted">เข้าสู่ระบบด้วยอีเมลบริษัท</p>
      <form id="loginForm" class="panel" novalidate>
        <label for="email">อีเมล</label>
        <input id="email" type="email" autocomplete="username" inputmode="email" required>
        <label for="pw">รหัสผ่าน</label>
        <input id="pw" type="password" autocomplete="current-password" required>
        <div id="loginErr"></div>
        <div class="actions"><button class="btn block" type="submit">เข้าสู่ระบบ</button></div>
      </form>
      <p class="small muted center">ลืมรหัสผ่าน ติดต่อ admin ของระบบ</p>
    </div>`;
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    const { data, error } = await sb.auth.signInWithPassword({
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('pw').value,
    });
    btn.disabled = false;
    if (error) {
      // บอกสาเหตุจริง (ช่วยหาสาเหตุเวลาล็อกอินไม่ได้)
      const m = String(error.message || '');
      const msg = /invalid login credentials/i.test(m) ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
        : /email not confirmed/i.test(m) ? 'บัญชีนี้ยังไม่ได้ยืนยันอีเมล (แจ้ง admin)'
        : /fetch|network|failed to/i.test(m) ? 'เชื่อมต่อระบบไม่ได้ (ระบบอาจถูกพักไว้ แจ้ง admin)'
        : /rate|too many/i.test(m) ? 'ลองเข้าสู่ระบบหลายครั้งเกินไป รอสักครู่แล้วลองใหม่'
        : 'เข้าสู่ระบบไม่สำเร็จ';
      document.getElementById('loginErr').innerHTML = `<div class="note err">${esc(msg)}<br><span class="small muted">${esc(m)}</span></div>`;
      return;
    }
    S.session = data.session;
    location.hash = '#/';
    route();
  });
}

// ---------------------------------------------------------------------
// หน้าแรก: วงเงินเดือนนี้ + ใบเบิกของฉัน
// ---------------------------------------------------------------------
async function viewHome() {
  const uid = S.profile.id;
  const thisMonth = monthStart(bkkToday());
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;

  const [bud, claims] = await Promise.all([
    sb.rpc('budget_summary', { p_employee: uid, p_month: thisMonth }),
    sb.from('claims').select('id, ref_no, claim_month, route, project, status, total_amount, created_at, employee_id, employee:profiles!claims_employee_id_fkey(full_name), items:claim_items(category_code, details), memos:memos!memos_claim_id_fkey(count)')
      .or([`employee_id.eq.${uid}`, `created_by.eq.${uid}`,
        ...(S.delegates.length ? [`employee_id.in.(${S.delegates.map((d) => d.id).join(',')})`] : [])].join(',')).order('created_at', { ascending: false }).limit(50),
  ]);

  const names = { ENTERTAIN: 'Entertain (รวมของขวัญ)', GAS: 'Gas', PHONE: 'Phone' };
  let budHtml;
  if (!S.profile.level_code) {
    budHtml = `<p class="muted small">ยังไม่ได้กำหนดระดับตำแหน่ง จึงยังไม่แสดงวงเงิน (แจ้ง admin)</p>`;
  } else if (bud.error) {
    budHtml = `<div class="note err">${esc(errMsg(bud.error))}</div>`;
  } else {
    budHtml = `<div class="budget">` + (bud.data || []).map((b) => {
      const limit = Number(b.base_budget) + Number(b.memo_extra);
      const used = Number(b.used);
      const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : (used > 0 ? 100 : 0);
      return `<div class="budget-row">
        <div class="top"><span>${esc(names[b.budget_type] || b.budget_type)}</span>
        <span>${money(used)} / ${money(limit)}</span></div>
        <div class="meter"><i class="${used > limit ? 'over' : ''}" style="width:${pct}%"></i></div>
      </div>`;
    }).join('') + `</div>
      <p class="hint">นับเฉพาะใบเบิกที่ยื่นแล้ว · Memo ที่อนุมัติจะเพิ่มวงเงินของเดือนนั้น</p>`;
  }

  const anyDelegated = (claims.data || []).some((c) => c.employee_id !== uid);
  const rows = (claims.data || []).map((c) => {
    const its = c.items || [];
    const custs = [...new Set(its.map((it) => (it.details || {}).guest_company).filter(Boolean))];
    const what = c.project || claimTitle(its);
    const memoN = c.memos && c.memos[0] ? c.memos[0].count : 0;
    return `<tr class="link" data-href="#/claim/${c.id}" tabindex="0">
      <td class="nowrap"><span class="ref">${esc(c.ref_no)}</span></td>
      <td class="nowrap">${esc(monthLabel(c.claim_month))}</td>
      ${anyDelegated ? `<td>${esc(c.employee ? c.employee.full_name : '')}</td>` : ''}
      <td>${esc(what)}${custs.length ? `<br><span class="muted small">${esc(custs.slice(0, 3).join(', '))}${custs.length > 3 ? ` +${custs.length - 3}` : ''}</span>` : ''}</td>
      <td class="c">${its.length}</td>
      <td class="c">${memoN ? `<span class="chip wait">${memoN}</span>` : '–'}</td>
      <td class="r nowrap"><b>${money(c.total_amount)}</b></td>
      <td class="c">${chip(c.status)}</td>
    </tr>`;
  }).join('');
  const table = rows ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>ใบเบิก</th><th>เดือน</th>${anyDelegated ? '<th>เจ้าของ</th>' : ''}<th>เรื่อง / ลูกค้า</th><th>รายการ</th><th>Memo</th><th class="r">ยอดรวม</th><th>สถานะ</th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : '<section class="panel"><div class="empty">ยังไม่มีใบเบิก กด "สร้างใบเบิกใหม่" เพื่อเริ่ม</div></section>';
  $app.classList.add('wide');

  $app.innerHTML = `
    <h1>สวัสดี ${esc(S.profile.full_name || '')}</h1>
    ${S.profile.level_code ? `<section class="panel">
      <h3 style="margin-top:0">วงเงินเดือน${esc(monthLabel(thisMonth))}</h3>
      ${budHtml}
    </section>` : ''}
    <a class="btn block" href="#/new">สร้างใบเบิกใหม่</a>
    <h2>ใบเบิกของฉัน</h2>
    <p class="muted small" style="margin-top:-6px">กดที่แถวเพื่อเปิดใบเบิก</p>
    ${table}`;
  bindRowLinks($app);
}

// ---------------------------------------------------------------------
// สร้างใบเบิกใหม่
// ---------------------------------------------------------------------
function viewNew() {
  const thisMonth = monthStart(bkkToday());
  const prevMonth = addMonths(thisMonth, -1);
  $app.innerHTML = `
    <p><a href="#/" class="text-btn">‹ ใบเบิกของฉัน</a></p>
    <h1>สร้างใบเบิกใหม่</h1>
    <form id="newForm" class="panel" novalidate>
      ${S.delegates.length ? `<label for="owner">ทำเบิกให้ <span class="req">*</span></label>
      <select id="owner"><option value="${S.profile.id}">ตัวเอง (${esc(S.profile.full_name || '')})</option>
        ${S.delegates.map((d) => `<option value="${d.id}">${esc(d.full_name || '')}</option>`).join('')}</select>
      <p class="hint">ทำแทนแล้วกดยื่นแทนได้เลย ใบเบิกจะเป็นชื่อเจ้าของ และไปให้ SVP ของเจ้าของอนุมัติ</p>` : ''}

      <label for="month">เดือนที่เบิก (เดือนของใบเสร็จ) <span class="req">*</span></label>
      <select id="month">
        <option value="${thisMonth}">${esc(monthLabel(thisMonth))}</option>
        <option value="${prevMonth}">${esc(monthLabel(prevMonth))}</option>
      </select>
      <p class="hint">ยื่นเบิกของแต่ละเดือนได้ถึงวันที่ 2 ของเดือนถัดไป</p>


      <div class="actions"><button class="btn" type="submit">สร้างใบเบิก</button></div>
    </form>`;

  document.getElementById('newForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    const { data, error } = await sb.from('claims').insert({
      employee_id: document.getElementById('owner') ? document.getElementById('owner').value : S.profile.id,
      claim_month: document.getElementById('month').value,
      project: null,
      pay_to: (() => { const o = document.getElementById('owner');
        if (o && o.value !== S.profile.id) { const d = S.delegates.find((x) => x.id === o.value); return d ? d.full_name : null; }
        return S.profile.full_name || null; })(),
    }).select('id').single();
    btn.disabled = false;
    if (error) { toast(errMsg(error)); return; }
    location.hash = `#/claim/${data.id}`;
  });
}

// ---------------------------------------------------------------------
// หน้าใบเบิก (ดู / แก้ / ยื่น)
// ---------------------------------------------------------------------
async function loadClaim(id) {
  await sb.rpc('prepare_memos', { p_claim: id });   // สร้าง/อัปเดตร่าง Memo ถ้าเกินวงเงิน (เฉพาะใบที่ยังแก้ได้)
  const [c, items, atts, logs, memos] = await Promise.all([
    sb.from('claims').select('*').eq('id', id).single(),
    sb.from('claim_items').select('*').eq('claim_id', id).order('line_no'),
    sb.from('attachments').select('*').eq('claim_id', id).order('created_at'),
    sb.from('claim_logs').select('*').eq('claim_id', id).order('created_at'),
    sb.from('memos').select('*').eq('claim_id', id).order('memo_kind'),
  ]);
  if (c.error) throw c.error;
  const { data: emp } = await sb.from('profiles').select('*').eq('id', c.data.employee_id).single();
  if (emp) emp.svp = await loadSupervisorCard(emp.id);
  // Memo ล่วงหน้าที่ผูกกับใบนี้แล้ว หรือที่จะผูกตอนยื่น (ลูกค้าเดียวกัน เดือนเดียวกัน)
  let pre = [];
  {
    const cl = c.data;
    const { data: pm, error: pmErr } = await sb.from('memos').select('*').eq('is_pre', true)
      .or(`linked_claim_id.eq.${cl.id},and(linked_claim_id.is.null,status.eq.pending,employee_id.eq.${cl.employee_id},claim_month.eq.${cl.claim_month})`);
    if (!pmErr) {
      const keys = new Set((items.data || []).filter((it) => ['ENTERTAIN', 'GIFT'].includes(it.category_code))
        .map((it) => String((it.details || {}).guest_company || '').toLowerCase().replace(/\s+/g, '')).filter(Boolean));
      pre = (pm || []).filter((m) => m.linked_claim_id === cl.id
        || (['draft', 'returned'].includes(cl.status) && keys.has(String(m.customer || '').toLowerCase().replace(/\s+/g, ''))));
    }
  }
  // ชื่อผู้อนุมัติ (ใบเก่าที่ยังไม่มีชื่อเก็บไว้)
  if (c.data.approved_by && !c.data.approved_name) {
    const { data: ap } = await sb.from('profiles').select('full_name, name_en, title_en, position_title').eq('id', c.data.approved_by).single();
    if (ap) { c.data.approved_name = ap.name_en || ap.full_name; c.data.approved_title = ap.title_en || ap.position_title; }
  }
  const attList = atts.data || [];
  const urls = {};
  if (attList.length) {
    const { data: signed } = await sb.storage.from(BUCKET).createSignedUrls(attList.map((a) => a.file_path), 3600);
    (signed || []).forEach((s) => { if (s.signedUrl) urls[s.path] = s.signedUrl; });
  }
  return { claim: c.data, emp: emp || {}, memos: [...pre, ...(memos.data || [])], items: items.data || [], atts: attList, urls, logs: logs.data || [] };
}

async function viewClaim(id) {
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;
  let D;
  try { D = await loadClaim(id); } catch (e) {
    $app.innerHTML = `<div class="note err">เปิดใบเบิกไม่ได้: ${esc(errMsg(e))}</div><p><a href="#/">กลับหน้าแรก</a></p>`;
    return;
  }
  const { claim, emp, memos, items, atts, urls, logs } = D;
  const mine = canActFor(claim.employee_id) || claim.created_by === S.profile.id;
  const editable = canActFor(claim.employee_id) && ['draft', 'returned'].includes(claim.status);
  const canCancel = mine && !['draft', 'cancelled', 'paid', 'rejected'].includes(claim.status);
  const role = S.profile.role;
  const canAct = !mine && (
    (claim.status === 'pending_approval' && emp.supervisor_id === S.profile.id) ||
    (claim.status === 'pending_ceo' && role === 'ceo') ||
    (claim.status === 'pending_fhr' && S.profile.is_fhr) ||
    (claim.status === 'pending_hr' && role === 'hr') ||
    (['pending_accounting', 'pending_payment'].includes(claim.status) && role === 'accounting'));
  const canAddMemo = canActFor(claim.employee_id) && ['pending_approval', 'pending_ceo', 'pending_fhr', 'pending_hr', 'pending_accounting'].includes(claim.status);
  const claimFiles = atts.filter((a) => !a.item_id);
  if (!mine) { renderApproverView(D, canAct); return; }   // ผู้อนุมัติ: มุมมองตาราง
  const hasCover = items.some((it) => !isEntertainSet(it));   // เลี้ยงรับรอง/ของขวัญ ไม่ใช้ใบปะหน้า

  const fileLinks = (itemId) => atts.filter((a) => a.item_id === itemId).map((a) =>
    `<span><a href="${esc(urls[a.file_path] || '#')}" target="_blank" rel="noopener">${esc(kindLabel(a.kind))}</a>${
      editable ? `<button class="text-btn red" type="button" data-delatt="${a.id}" aria-label="ลบไฟล์">×</button>` : ''}</span>`).join(' ');

  const itemHtml = items.map((it) => {
    const cat = catOf(it.category_code);
    const fx = it.currency !== 'THB' ? ` · ${esc(it.currency)} ${money(it.amount_foreign)} × ${it.fx_rate} (${esc(it.fx_source)})` : '';
    return `<div class="item">
      <div class="head"><span>${it.line_no}. ${esc(cat ? cat.name : it.category_code)}${customerOf(it) ? ` · ${esc(customerOf(it))}` : ''}</span><span>${money(it.amount_thb)}</span></div>
      <div>${esc(it.description)}</div>
      ${editable && (!it.receipt_date || !atts.some((a) => a.item_id === it.id)) ? '<div class="small" style="color:var(--red)">ต้องแก้: ใส่วันที่ใบเสร็จ / ยอด และแนบใบเสร็จใหม่</div>' : ''}
      <div class="meta">ใบเสร็จ ${fmtDate(it.receipt_date)}${it.receipt_no ? ' เลขที่ ' + esc(it.receipt_no) : ''} ${it.gl_code ? ' · GL ' + esc(it.gl_code) : ''} · ${esc(it.cost_center || '')}${fx}</div>
      <div class="files">${fileLinks(it.id) || '<span class="small muted">ยังไม่มีไฟล์แนบ</span>'}</div>
      ${editable || mine ? `<div class="tools">
        ${editable ? `<button type="button" data-edit="${it.id}">แก้ไข</button>` : ''}
        <button type="button" data-copyitem="${it.id}">คัดลอก</button>
        ${editable ? `<button type="button" data-del="${it.id}" class="text-btn red">ลบรายการ</button>` : ''}</div>
      <div class="copybox" id="cb_${it.id}"></div>` : ''}
    </div>`;
  }).join('');

  const logHtml = logs.map((l) => `<li>${fmtDateTime(l.created_at)} — ${
    l.action === 'create' ? 'สร้างใบเบิก' : esc((STATUS[l.to_status] || [l.to_status])[0])}${
    l.note ? `<div class="small muted">${esc(l.note)}</div>` : ''}</li>`).join('');

  $app.innerHTML = `
    <p>${mine ? '<a href="#/" class="text-btn">‹ ใบเบิกของฉัน</a>' : '<a href="#/approve" class="text-btn">‹ รายการรอดำเนินการ</a>'}</p>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      <span class="ref">${esc(claim.ref_no)}</span>${chip(claim.status)}
    </div>
    <h1>${esc(claim.project || claimTitle(items))}</h1>
    <p class="muted small" style="margin-top:-8px">เดือน${esc(monthLabel(claim.claim_month))} · Cost center ${esc([...new Set(items.map((it) => it.cost_center).filter(Boolean))].join(', ') || (emp.cost_center || claim.cost_center))}</p>
    ${claim.employee_id !== S.profile.id ? `<p><b>${esc(emp.full_name || '-')}</b> <span class="muted small">${esc(emp.emp_code || '')} ${esc(emp.position_title || '')}</span></p>` : ''}
    ${claim.status === 'cancelled' ? `<div class="note err"><b>ยกเลิกแล้ว:</b> ${esc(claim.cancel_reason || '')}</div>` : ''}
    ${claim.status === 'rejected' && claim.return_note ? `<div class="note err"><b>ไม่อนุมัติ:</b> ${esc(claim.return_note)}</div>` : ''}

    ${claim.status === 'returned' && claim.return_note ? `<div class="note err"><b>ส่งกลับแก้ไข:</b> ${esc(claim.return_note)}</div>` : ''}
    ${claim.status === 'svp_approved' ? `<div class="note"><b>SVP อนุมัติแล้ว — จบขั้นตอนในระบบ</b><br>กด "ดาวน์โหลดเอกสาร" พิมพ์ แนบใบเสร็จตัวจริง แล้วส่งต่อตามขั้นตอนเดิม${D.memos.length || Number(claim.max_item_amount) > 10000 ? ' (มี Memo / รายการเกิน 10,000 ต้องให้ CEO และ SVP F&HR เซนต่อ)' : ''}</div>` : ''}
    ${claim.check_notes ? `<div class="note warn">${esc(claim.check_notes)}</div>` : ''}
    ${claim.status !== 'draft' ? `<div class="actions" style="margin-top:0"><button class="btn${claim.status === 'svp_approved' ? '' : ' ghost'}" type="button" id="dlDocs">ดาวน์โหลดเอกสาร (PDF)</button></div>` : ''}
    ${claim.memo_required ? `<div class="note warn">ใบนี้ต้องแนบไฟล์ Memo ที่อนุมัติครบแล้ว บัญชีจึงจะรับเรื่องได้ (แนบในหัวข้อ "ไฟล์แนบของใบเบิก")</div>` : ''}
    ${editable && memos.some((m) => !m.is_pre) ? `<div class="note warn">ใบเบิกนี้เกินวงเงิน ระบบสร้างร่าง Memo ให้แล้ว ${memos.filter((m) => !m.is_pre).length} ฉบับ (ด้านล่าง) — ตรวจข้อความ แล้วกด "ยื่นเบิก" Memo จะถูกส่งไปพร้อมใบเบิก</div>` : ''}
    ${memos.some((m) => m.is_pre) ? `<div class="note">มี Memo ล่วงหน้า ${memos.filter((m) => m.is_pre).map((m) => `${esc(m.memo_no)} (${esc(m.customer || '')})`).join(', ')} ${claim.status === 'draft' || claim.status === 'returned' ? 'จะผูกกับใบเบิกนี้ตอนยื่น' : 'ผูกกับใบเบิกนี้แล้ว'} และพิมพ์แนบในชุดเอกสารให้</div>` : ''}

    ${!hasCover ? '' : editable ? `
    <section class="panel">
      <h3 style="margin-top:0">ข้อมูลใบปะหน้า (Cheque / Cash Requisition)</h3>
      <div class="row">
        <div><label for="h_project">เรื่อง (PROJECT)</label><input id="h_project" value="${esc(claim.project || '')}"></div>
        <div><label for="h_payto">จ่ายให้ (PAY TO)</label><input id="h_payto" value="${esc(claim.pay_to || '')}"></div>
      </div>
      <div class="actions"><button class="btn ghost" type="button" id="saveHead">บันทึกหัวใบเบิก</button></div>
    </section>` : `<p class="small">จ่ายให้: ${esc(claim.pay_to || '-')}</p>`}

    ${entApproverHtml(claim, emp, items, editable)}
    <h2>รายการ</h2>
    ${itemHtml || '<div class="panel flat empty">ยังไม่มีรายการ</div>'}
    <div id="itemForm"></div>
    ${editable ? `<button class="btn ghost block" type="button" id="addItem">เพิ่มรายการ</button>` : ''}

    <div class="total"><span>รวมทั้งสิ้น</span><span>${money(claim.total_amount)} บาท</span></div>

    ${claimFiles.length || canAddMemo ? `<h2>ไฟล์แนบของใบเบิก</h2>
    <section class="panel">
      <div class="files">${claimFiles.map((a) => `<a href="${esc(urls[a.file_path] || '#')}" target="_blank" rel="noopener">${esc(kindLabel(a.kind))}: ${esc(a.file_name || '')}</a>`).join('<br>') || '<span class="small muted">ยังไม่มี</span>'}</div>
      ${canAddMemo ? `<label for="memoFile">แนบ Memo ที่อนุมัติแล้ว (PDF หรือรูป)</label>
        <input id="memoFile" type="file" accept="image/*,application/pdf">
        <div class="actions"><button class="btn ghost" type="button" id="memoUpload">อัปโหลด Memo</button></div>` : ''}
    </section>` : ''}

    ${memos.length ? `<h2>Memo ขออนุมัติ</h2>${memos.map((m) => `
      <div class="memo-wrap" data-memo="${m.id}">
        ${memoDocHTML(m, emp)}
        ${editable && m.status === 'draft' ? `<section class="panel">
          ${String(m.memo_kind || '').startsWith('ENTERTAIN:') ? `<label for="md_${m.id}">วันที่ Memo <span class="req">*</span></label>
          <input id="md_${m.id}" type="date" value="${esc(m.memo_date || '')}" ${memoMaxDate(m, items) ? `max="${memoMaxDate(m, items)}"` : ''}>
          <p class="hint">ต้องเป็นวันเดียวกับวันเลี้ยงรับรอง${memoMaxDate(m, items) ? ` (${fmtDate(memoMaxDate(m, items))})` : ''} หรือก่อนหน้า (กรณีทำเอกสารก่อน)</p>` : ''}
          <label for="mb_${m.id}">1. Background (แก้ไขได้) <span class="req">*</span></label>
          <textarea id="mb_${m.id}" rows="4">${esc(m.background || '')}</textarea>
          <label for="mr_${m.id}">2. เหตุผลเพิ่มเติม (ถ้ามี)</label>
          <textarea id="mr_${m.id}" rows="3">${esc(m.request_text || '')}</textarea>
          <div class="actions"><button class="btn ghost" type="button" data-savememo="${m.id}">บันทึกข้อความ Memo</button></div>
        </section>` : ''}
        <div class="actions"><button class="btn ghost" type="button" data-printmemo="${m.id}">พิมพ์ Memo</button></div>
      </div>`).join('')}` : ''}

    ${canAct ? decidePanel(claim, memos) : ''}
    ${mine && items.length ? `<div class="actions"><button class="btn ghost" type="button" id="copyClaim">คัดลอกทั้งใบ (สร้างใบใหม่เดือนนี้)</button></div>` : ''}
    ${canCancel ? `<div class="actions"><button class="btn danger" type="button" id="cancelClaim">ยกเลิกใบเบิกนี้</button></div>
      <p class="hint">ยกเลิกแล้วต้องสร้างใบใหม่ ระบบจะแจ้งให้ SVP เห็นพร้อมเหตุผล</p>` : ''}

    ${editable ? `<div class="actions">
      <button class="btn" type="button" id="submitClaim">ยื่นเบิก</button>
      ${claim.status === 'draft' ? `<button class="btn danger" type="button" id="deleteClaim">ลบใบเบิก</button>` : ''}
    </div>
    <p class="hint">กด "ยื่นเบิก" แล้วใบเบิกจะไปรอ SVP อนุมัติ และจะแก้ไขไม่ได้จนกว่าจะถูกส่งกลับ${svpEnd() ? ' · เมื่อ SVP อนุมัติแล้วให้ดาวน์โหลดเอกสารไปส่งต่อ' : ''}</p>` : ''}

    <h2>ประวัติ</h2>
    <ul class="log">${logHtml}</ul>`;

  if (canAct) bindDecide(claim);
  // คัดลอกรายการ: ใบที่ยังแก้ได้ → เปิดฟอร์มในใบนี้เลย / ใบที่ยื่นแล้ว → เลือกใบร่างหรือสร้างใบใหม่
  $app.querySelectorAll('[data-copyitem]').forEach((b) => b.addEventListener('click', () => {
    const it = items.find((x) => x.id === b.dataset.copyitem);
    if (editable) {
      openItemForm(D, null, copyPrefill(it));
    } else {
      showCopyTarget(it, claim.employee_id, document.getElementById('cb_' + it.id), claim.id);
    }
  }));
  const ea = document.getElementById('entApprover');
  if (ea) ea.addEventListener('change', async () => {
    const { error } = await sb.from('claims').update({ entertain_approver: ea.value }).eq('id', claim.id);
    if (error) toast(errMsg(error)); else { claim.entertain_approver = ea.value; toast('บันทึกผู้อนุมัติแล้ว'); }
  });
  const cp = document.getElementById('copyClaim');
  if (cp) cp.addEventListener('click', async (e) => {
    if (!confirm('สร้างใบเบิกใหม่ของเดือนนี้ โดยคัดลอกทุกรายการจากใบนี้?')) return;
    e.target.disabled = true;
    await copyWholeClaim(D);
    e.target.disabled = false;
  });
  if (editable && S.pendingCopy && S.pendingCopy.claimId === claim.id) {
    const pc = S.pendingCopy.prefill;
    S.pendingCopy = null;
    openItemForm(D, null, pc);
  }
  const cc = document.getElementById('cancelClaim');
  if (cc) cc.addEventListener('click', async () => {
    const reason = prompt('เหตุผลที่ยกเลิกใบเบิกนี้');
    if (reason === null) return;
    if (!reason.trim()) { toast('กรุณาระบุเหตุผล'); return; }
    const { error } = await sb.rpc('cancel_claim', { p_claim: claim.id, p_reason: reason.trim() });
    if (error) toast(errMsg(error)); else { toast('ยกเลิกใบเบิกแล้ว'); viewClaim(claim.id); }
  });
  const dl = document.getElementById('dlDocs');
  if (dl) dl.addEventListener('click', () => openClaimDocs(D));
  $app.querySelectorAll('[data-printmemo]').forEach((b) => b.addEventListener('click', () => {
    printMemo(memos.find((m) => m.id === b.dataset.printmemo), emp);
  }));
  $app.querySelectorAll('[data-savememo]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.savememo;
    const bg = document.getElementById('mb_' + id).value.trim();
    if (!bg) { toast('กรุณากรอก Background'); return; }
    const md = document.getElementById('md_' + id);
    const { error } = await sb.rpc('update_memo_text', {
      p_memo: id, p_background: bg, p_request_text: document.getElementById('mr_' + id).value,
      p_memo_date: md && md.value ? md.value : null,
    });
    if (error) toast(errMsg(error)); else { toast('บันทึก Memo แล้ว'); viewClaim(claim.id); }
  }));
  if (canAddMemo) {
    document.getElementById('memoUpload').addEventListener('click', async (e) => {
      const f = document.getElementById('memoFile').files[0];
      if (!f) { toast('เลือกไฟล์ Memo ก่อน'); return; }
      e.target.disabled = true;
      try {
        await uploadFile(claim, null, f, 'memo', 0);
        toast('แนบ Memo แล้ว');
        viewClaim(claim.id);
      } catch (err) { toast(errMsg(err)); e.target.disabled = false; }
    });
  }
  if (!editable) return;

  const sh = document.getElementById('saveHead');
  if (sh) sh.addEventListener('click', async () => {
    const { error } = await sb.from('claims').update({
      project: document.getElementById('h_project').value.trim() || null,
      pay_to: document.getElementById('h_payto').value.trim() || null,
    }).eq('id', claim.id);
    if (error) toast(errMsg(error)); else { toast('บันทึกแล้ว'); viewClaim(claim.id); }
  });

  document.getElementById('addItem').addEventListener('click', (e) => {
    e.target.hidden = true;
    openItemForm(D, null);
  });

  $app.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
    openItemForm(D, items.find((i) => i.id === b.dataset.edit));
  }));

  $app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('ลบรายการนี้และไฟล์แนบของรายการ?')) return;
    const paths = atts.filter((a) => a.item_id === b.dataset.del).map((a) => a.file_path);
    if (paths.length) await sb.storage.from(BUCKET).remove(paths);
    const { error } = await sb.from('claim_items').delete().eq('id', b.dataset.del);
    if (error) toast(errMsg(error)); else { toast('ลบรายการแล้ว'); viewClaim(claim.id); }
  }));

  $app.querySelectorAll('[data-delatt]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('ลบไฟล์นี้?')) return;
    const a = atts.find((x) => x.id === b.dataset.delatt);
    await sb.storage.from(BUCKET).remove([a.file_path]);
    const { error } = await sb.from('attachments').delete().eq('id', a.id);
    if (error) toast(errMsg(error)); else viewClaim(claim.id);
  }));

  document.getElementById('submitClaim').addEventListener('click', async (e) => {
    if (!confirm('ยืนยันยื่นเบิก? หลังยื่นแล้วจะแก้ไขไม่ได้')) return;
    e.target.disabled = true;
    const { data, error } = await sb.rpc('submit_claim', { p_claim: claim.id });
    e.target.disabled = false;
    if (error) { toast(errMsg(error)); return; }
    toast(data && data.memo_count ? `ยื่นเบิกพร้อม Memo ${data.memo_count} ฉบับแล้ว รอ SVP อนุมัติ`
      : data && data.memo_required ? 'ยื่นเบิกแล้ว — ต้องแนบไฟล์ Memo เพิ่ม' : 'ยื่นเบิกแล้ว รอ SVP อนุมัติ');
    viewClaim(claim.id);
  });

  const del = document.getElementById('deleteClaim');
  if (del) del.addEventListener('click', async () => {
    if (!confirm('ลบใบเบิกนี้ทั้งใบ?')) return;
    if (atts.length) await sb.storage.from(BUCKET).remove(atts.map((a) => a.file_path));
    const { error } = await sb.from('claims').delete().eq('id', claim.id);
    if (error) toast(errMsg(error)); else { toast('ลบใบเบิกแล้ว'); location.hash = '#/'; }
  });
}

// เลือก SVP ผู้อนุมัติในบันทึกเลี้ยงรับรอง (เฉพาะพนักงานต่ำกว่า SVP และมีรายการเลี้ยงรับรอง/ของขวัญ)
function entApproverHtml(claim, emp, items, editable) {
  const hasEnt = items.some((it) => isEntertainSet(it));
  const ownerIsSvp = emp.role === 'svp' || emp.level_code === 'SVP';
  if (!hasEnt) return '';
  if (ownerIsSvp) return '<p class="hint">บันทึกเลี้ยงรับรอง: ผู้อนุมัติคือ CEO (เจ้าของใบเบิกเป็น SVP)</p>';
  let list = [];
  try { list = JSON.parse((S.settings || {}).entertain_approvers || '[]'); } catch (_) { list = []; }
  if (!list.length) return '';
  const cur = claim.entertain_approver || list[0].key;
  if (!editable) {
    const a = list.find((x) => x.key === cur) || list[0];
    return `<p class="small">ผู้อนุมัติในบันทึกเลี้ยงรับรอง: ${esc(a.name)} (รายการเกิน 10,000 บาท = CEO)</p>`;
  }
  return `<section class="panel">
    <label for="entApprover" style="margin-top:0">ผู้อนุมัติในบันทึกเลี้ยงรับรอง</label>
    <select id="entApprover">${list.map((x) => `<option value="${esc(x.key)}" ${x.key === cur ? 'selected' : ''}>${esc(x.name)} · ${esc(x.title)}</option>`).join('')}</select>
    <p class="hint">รายการที่เกิน 10,000 บาท ระบบจะใส่ชื่อ CEO ให้อัตโนมัติ</p>
  </section>`;
}

// ---------------------------------------------------------------------
// ฟอร์มรายการ (เพิ่ม / แก้ไข) — ตามกติกาการเบิกฉบับยืนยัน
// ---------------------------------------------------------------------
// [key, label, type, required, options]
function detailFields(code) {
  switch (code) {
    case 'ENTERTAIN': return [
      ['kind', 'ประเภทค่าเลี้ยงรับรอง', 'select', true, ['อาหารและเครื่องดื่ม', 'ที่พัก', 'อื่นๆ']],
      ['venue', 'สถานที่ (ร้าน/โรงแรม)', 'text', true],
      ['event_date', 'วันที่เลี้ยงรับรอง', 'date', true],
      ['guest_company', 'บริษัทลูกค้า', 'suggest', true],
      ['guest_name', 'เพื่อรับรองคุณ', 'suggest', true],
      ['guest_from', 'มาจาก', 'suggest', false],
      ['country', 'ประเทศ', 'suggest', false],
      ['job_ref', 'Ref. Job #', 'suggest', false],
      ['purpose', 'วัตถุประสงค์ในการเลี้ยงรับรอง', 'suggest', true],
    ];
    case 'GIFT': return [
      ['guest_company', 'บริษัทลูกค้า (1 ลูกค้าต่อ 1 รายการ)', 'suggest', true],
      ['guest_name', 'ผู้รับของขวัญ', 'suggest', true],
      ['venue', 'ร้านที่ซื้อ', 'text', true],
      ['event_date', 'วันที่ให้ของขวัญ', 'date', true],
      ['job_ref', 'Ref. Job #', 'suggest', false],
      ['purpose', 'โอกาส / วัตถุประสงค์', 'suggest', true],
    ];
    // หัวข้ออื่นไม่มีแบบฟอร์มเฉพาะ (ขึ้นในใบปะหน้าเป็นรายละเอียด + ยอดเงินเท่านั้น)
    default: return [];
  }
}
const TRIP_FIELDS = [
  ['date', 'วันที่', 'date'], ['fuel', 'ค่าน้ำมัน (บาท)', 'number'], ['liters', 'จำนวน (ลิตร)', 'number'],
  ['purpose', 'เพื่อปฏิบัติงาน (จังหวัด / บริษัท)', 'text'],
  ['out_from', 'เที่ยวไป: เริ่มต้น', 'text'], ['out_to', 'เที่ยวไป: สิ้นสุด', 'text'],
  ['back_from', 'เที่ยวกลับ: เริ่มต้น', 'text'], ['back_to', 'เที่ยวกลับ: สิ้นสุด', 'text'],
  ['km', 'ระยะทางรวม (กม.)', 'number'],
];
const OVERSEAS_TRAVEL = ['TRANSPORT', 'PER_DIEM', 'HOTEL', 'TRAVEL_FOOD'];
const SAME_DAY = ['ENTERTAIN', 'GIFT'];   // วันที่ใบเสร็จ = วันที่เลี้ยงรับรอง / วันที่ให้ของขวัญ

// สิ่งที่ต้องแนบของรายการนี้ (ใช้ทั้งแสดงผลและตรวจก่อนบันทึก)
function itemNeeds(d) {
  // ไม่ใช่ใบกำกับภาษีเต็มรูป (ตัวจริง) → ต้องแนบหลักฐานการจ่ายทุกครั้ง ไม่ว่าจะจ่ายด้วยวิธีไหน
  const needProof = d.receipt_type !== 'tax_invoice';
  return {
    proof: needProof,
    map: d.category_code === 'GAS',
    company: d.category_code !== 'PHONE' && d.receipt_type !== 'substitute',
    substituteForm: d.receipt_type === 'substitute'
      || (['ENTERTAIN', 'GIFT'].includes(d.category_code) && ['receipt', 'cash_bill'].includes(d.receipt_type)),
  };
}

// ฐานข้อมูลลูกค้า (ใหม่สุดก่อน)
let customerCache = null;
async function loadCustomers() {
  if (customerCache) return customerCache;
  const { data } = await sb.from('customers').select('company, contact, city, country, last_job_ref')
    .eq('active', true).order('updated_at', { ascending: false }).limit(5000);
  customerCache = data || [];
  return customerCache;
}

// วัตถุประสงค์ที่เคยกรอก (ของเจ้าของใบเบิก) ใหม่สุดก่อน ไม่ซ้ำ
const purposeCache = {};
async function loadPurposeSuggestions(empId) {
  if (purposeCache[empId]) return purposeCache[empId];
  const { data } = await sb.from('claim_items')
    .select('details, created_at, claim:claims!inner(employee_id)')
    .eq('claim.employee_id', empId).in('category_code', ['ENTERTAIN', 'GIFT'])
    .order('created_at', { ascending: false }).limit(200);
  const seen = new Set();
  const list = [];
  (data || []).forEach((r) => {
    const t = String((r.details || {}).purpose || '').trim();
    if (t && !seen.has(t)) { seen.add(t); list.push(t); }
  });
  purposeCache[empId] = list.slice(0, 40);
  return purposeCache[empId];
}

function openItemForm(D, item, prefill) {
  const { claim, atts } = D;
  const cats = S.refs.cats;
  const box = document.getElementById('itemForm');
  const addBtn = document.getElementById('addItem');
  if (addBtn) addBtn.hidden = true;
  const have = (kind) => item && atts.some((a) => a.item_id === item.id && a.kind === kind);

  const draft = prefill ? { ...prefill, details: { ...prefill.details } } : item ? {
    category_code: item.category_code, gl_code: item.gl_code || '', cost_center: item.cost_center || '', description: item.description,
    receipt_date: item.receipt_date || '', receipt_no: item.receipt_no || '', receipt_type: item.receipt_type || 'tax_invoice',
    is_overseas: item.is_overseas, currency: item.currency, amount_foreign: item.amount_foreign ?? '',
    fx_rate: item.fx_rate ?? '', fx_source: item.fx_source || 'BOT', amount_thb: item.amount_thb,
    details: { ...(item.details || {}) },
  } : {
    category_code: cats[0] ? cats[0].code : '', gl_code: '', description: '', receipt_date: '', receipt_no: '',
    receipt_type: 'tax_invoice', is_overseas: false, currency: 'USD', amount_foreign: '', fx_rate: '',
    fx_source: 'BOT', amount_thb: '', details: { pay: 'transfer' },
  };
  if (!Array.isArray(draft.details.trips)) draft.details.trips = [];
  if (draft.category_code === 'GAS' && !draft.details.car_plate) draft.details.car_plate = (D.emp && D.emp.car_plate) || '';

  box.innerHTML = `
    <section class="panel" id="itemPanel">
      <h3 style="margin-top:0">${item ? 'แก้ไขรายการ' : prefill ? 'เพิ่มรายการ (คัดลอกจากรายการเดิม)' : 'เพิ่มรายการ'}</h3>
      ${prefill ? '<div class="note">ข้อมูลลูกค้าและรายละเอียดคัดลอกมาให้แล้ว ใส่วันที่ ยอดเงิน และแนบใบเสร็จใหม่</div>' : ''}
      <div id="ifBody"></div>
      <datalist id="dl_d_purpose"></datalist><datalist id="dl_d_guest_company"></datalist>
      <datalist id="dl_d_guest_name"></datalist><datalist id="dl_d_guest_from"></datalist>
      <datalist id="dl_d_country"></datalist><datalist id="dl_d_job_ref"></datalist>
      <div id="ifFiles"></div>
      <div id="ifWarn"></div>
      <div class="actions">
        <button class="btn" type="button" id="ifSave">บันทึกรายการ</button>
        <button class="btn ghost" type="button" id="ifCancel">ยกเลิก</button>
      </div>
    </section>`;
  const body = document.getElementById('ifBody');
  const filesBox = document.getElementById('ifFiles');
  const picked = {};   // kind -> FileList ที่เลือกไว้ (เก็บไว้เมื่อฟอร์มวาดใหม่)

  function field(id, label, type, value, req, opts) {
    const r = req ? ' <span class="req">*</span>' : '';
    if (type === 'select') {
      return `<label for="${id}">${esc(label)}${r}</label><select id="${id}">${
        opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
    }
    if (type === 'textarea') return `<label for="${id}">${esc(label)}${r}</label><textarea id="${id}">${esc(value)}</textarea>`;
    if (type === 'suggest') {
      return `<label for="${id}">${esc(label)}${r}</label><input id="${id}" type="text" list="dl_${id}" value="${esc(value)}" autocomplete="off">
        ${id === 'd_guest_company' ? '<p class="hint">พิมพ์ชื่อบริษัทแล้วเลือกจากรายการ ระบบจะเติมผู้ติดต่อ มาจาก และประเทศให้</p>' : ''}`;
    }
    const im = type === 'number' ? ' inputmode="decimal" step="any"' : '';
    return `<label for="${id}">${esc(label)}${r}</label><input id="${id}" type="${type}" value="${esc(value)}"${im}>`;
  }

  function hint() {
    const lv = S.refs.levels[D.emp && D.emp.level_code];
    const c = draft.category_code;
    if (c === 'PER_DIEM' && lv) return `<p class="hint">สิทธิ์เบี้ยเลี้ยง: ในประเทศ ${money(lv.per_diem_domestic)} / ต่างประเทศ ${money(lv.per_diem_overseas)} บาทต่อวัน</p>`;
    if (c === 'HOTEL' && lv) return `<p class="hint">ที่พักไม่เกิน: ต่างจังหวัด ${lv.hotel_domestic ? money(lv.hotel_domestic) : 'N/A'} / ต่างประเทศ ${lv.hotel_overseas ? money(lv.hotel_overseas) : 'N/A'} บาทต่อคืน</p>`;
    if (c === 'GAS') return '<p class="hint">ใช้ยอดตามใบกำกับภาษีเต็มรูปของปั๊ม และแนบแผนที่เส้นทางทุกครั้ง</p>';
    if (c === 'PHONE') return '<p class="hint">เบิกได้เดือนละครั้ง ใบกำกับเป็นชื่อพนักงานได้ · เกินวงเงิน (เช่น roaming) ต้องแนบ Memo ขออนุมัติเดินทางต่างประเทศ</p>';
    if (c === 'GIFT') return '<p class="hint">1 รายการต่อ 1 ลูกค้า · ใบเสร็จไม่ควรเกิน 2,000 บาทต่อใบ · หักจากงบ Entertain</p>';
    if (c === 'EXPRESSWAY') return '<p class="hint">ค่าทางด่วนไม่มีวงเงิน ระบบจะสร้าง Memo ให้ทุกครั้ง · ถ้าไม่มีใบกำกับภาษีเต็มรูป (เช่น Easy Pass) ต้องแนบ Statement</p>';
    if (c === 'FITNESS') return '<p class="hint">สิทธิ์ 1,200 บาท/เดือน (เกินสิทธิ์ระบบตัดยอดให้อัตโนมัติ)</p>';
    if (c === 'GLASSES') return '<p class="hint">สิทธิ์ 1,500 บาท/ปี · คอนแทคเลนส์เบิกไม่ได้ (เกินสิทธิ์ระบบตัดยอดให้อัตโนมัติ)</p>';
    return '';
  }

  function glHtml() {
    const cat = catOf(draft.category_code);
    if (!cat) return '';
    const glDefault = draft.is_overseas && OVERSEAS_TRAVEL.includes(draft.category_code) ? '710020022' : (cat.default_gl || '');
    if (!draft.gl_code) draft.gl_code = glDefault;
    if (!draft.cost_center) draft.cost_center = (D.emp && D.emp.cost_center) || '01SALESC';
    const ccList = S.refs.ccs.length ? S.refs.ccs : [{ code: draft.cost_center }];
    return `<div class="row">
      <div>${field('f_gl', 'Account Code (GL)', 'select', draft.gl_code, !!cat.gl_required,
        [['', '— ไม่ระบุ —'], ...S.refs.gls.map((g) => [g.code, `${g.code} ${g.name}`])])}</div>
      <div>${field('f_cc', 'Cost Center', 'select', draft.cost_center, true,
        ccList.map((c) => [c.code, c.name ? `${c.code} ${c.name}` : c.code]))}</div></div>`;
  }


  function render() {
    const c = draft.category_code;
    const d = draft.details;
    const lump = c === 'FITNESS' && d.lump;
    let html = '';
    html += field('f_cat', 'ประเภทค่าใช้จ่าย', 'select', c, true, cats.map((x) => [x.code, x.name]));
    html += hint();
    html += glHtml();
    if (!['ENTERTAIN', 'GIFT'].includes(c)) html += field('f_desc', 'รายละเอียด (DESCRIPTION)', 'text', draft.description, true);
    // เลี้ยงรับรอง/ของขวัญ: วันที่ใบเสร็จ = วันที่เลี้ยงรับรอง (กรอกในข้อมูลเพิ่มเติม) / เลขที่ใบเสร็จใช้เฉพาะฟิตเนสจ่ายก้อน
    if (!SAME_DAY.includes(c)) html += field('f_rdate', 'วันที่ในใบเสร็จ', 'date', draft.receipt_date, true);
    html += `<div class="row"><div>${field('f_rtype', 'ประเภทหลักฐาน', 'select', draft.receipt_type, true, RECEIPT_TYPES)}</div>
             <div>${field('f_pay', 'จ่ายโดย', 'select', d.pay || 'transfer', true, PAY_METHODS.filter((p) => p[0] !== 'easypass' || c === 'EXPRESSWAY'))}</div></div>`;
    if (itemNeeds(draft).company) {
      html += `<label class="check" style="margin-top:12px"><input type="checkbox" id="f_company" ${d.company_ok ? 'checked' : ''}> ใบเสร็จออกในนามบริษัท มีที่อยู่และเลขผู้เสียภาษีครบ <span class="req">*</span></label>`;
    }

    const df = detailFields(c);
    if (df.length) {
      html += '<h3>ข้อมูลเพิ่มเติม</h3>';
      df.forEach(([k, l, t, req, opts]) => { html += field('d_' + k, l, t, d[k] ?? '', req, opts); });
    }

    if (c === 'GAS') {
      html += '<h3>รายละเอียดเที่ยวรถ (แบบฟอร์ม Ent-Gas)</h3>';
      html += field('d_car_plate', 'เลขทะเบียนรถ', 'text', d.car_plate || '', true);
      d.trips.forEach((t, i) => {
        html += `<div class="trip"><div style="display:flex;justify-content:space-between">
          <b>เที่ยวที่ ${i + 1}</b><button class="text-btn red" type="button" data-rmtrip="${i}">ลบเที่ยวนี้</button></div>
          <div class="row">${TRIP_FIELDS.map(([k, l, ty]) => `<div>${field(`t_${i}_${k}`, l, ty, t[k] ?? '', ['date', 'purpose', 'km'].includes(k))}</div>`).join('')}</div></div>`;
      });
      html += '<button class="btn ghost" type="button" id="addTrip">เพิ่มเที่ยว</button>';
    }

    if (c === 'FITNESS') {
      html += `<label class="check" style="margin-top:16px"><input type="checkbox" id="f_lump" ${lump ? 'checked' : ''}> จ่ายเป็นก้อน (เช่น รายปี) เบิกเฉลี่ยรายเดือน</label>`;
      if (lump) {
        html += `<div class="row"><div>${field('d_lump_total', 'ยอดที่จ่ายทั้งก้อน (บาท)', 'number', d.lump_total ?? '', true)}</div>
          <div>${field('d_lump_months', 'แบ่งเบิกกี่เดือน', 'number', d.lump_months ?? '12', true)}</div></div>
          ${field('f_rno', 'เลขที่ใบเสร็จ (ใช้นับว่าเบิกไปกี่เดือนแล้ว)', 'text', draft.receipt_no, true)}
          <p class="hint">ใช้ใบเสร็จใบเดิมเบิกได้ทุกเดือนจนครบจำนวนเดือน (ใส่เลขที่ใบเสร็จให้ตรงกันทุกครั้ง)</p>`;
      }
    }

    if (!['FITNESS', 'GLASSES', 'PHONE', 'GAS', 'EXPRESSWAY'].includes(c)) {
      html += `<label class="check" style="margin-top:16px"><input type="checkbox" id="f_ovs" ${draft.is_overseas ? 'checked' : ''}> ค่าใช้จ่ายต่างประเทศ / สกุลเงินต่างประเทศ</label>`;
    }
    if (draft.is_overseas) {
      html += `<div class="row">
        <div>${field('f_cur', 'สกุลเงิน (เช่น USD)', 'text', draft.currency, true)}</div>
        <div>${field('f_famt', 'ยอดเงินสกุลต่างประเทศ', 'number', draft.amount_foreign, true)}</div>
        <div>${field('f_rate', 'อัตราแลกเปลี่ยน (บาท)', 'number', draft.fx_rate, true)}</div>
        <div>${field('f_fxsrc', 'ที่มาของอัตรา', 'select', draft.fx_source, true, [['BOT', 'BOT ณ วันที่ใช้จ่าย'], ['CARD', 'ตาม Statement บัตรเครดิต']])}</div>
      </div>
      <p class="hint">ต้องแนบไฟล์ Memo ขออนุมัติเดินทางต่างประเทศ ในหัวข้อ "ไฟล์แนบของใบเบิก" หลังยื่น${['ENTERTAIN', 'GIFT'].includes(c) ? ' · เลี้ยงลูกค้าที่ไม่ลง Job จะรวมในใบสรุปต่างประเทศ ไม่ทำบันทึกเลี้ยงรับรอง' : ''}</p>`;
    }
    const auto = c === 'GAS' || draft.is_overseas || lump;
    html += `<label for="f_amt">จำนวนเงิน (บาท) <span class="req">*</span></label>
      <input id="f_amt" type="number" inputmode="decimal" step="any" value="${esc(draft.amount_thb)}" ${auto ? 'readonly' : ''}>
      ${auto ? '<p class="hint">ระบบคำนวณให้อัตโนมัติ</p>' : ''}`;
    body.innerHTML = html;
    renderFiles();
    recalc();
    warn();
  }

  function renderFiles() {
    const n = itemNeeds(draft);
    const slots = [['receipt', 'รูปใบเสร็จ / ใบกำกับภาษี', true]];
    if (n.proof) slots.push(['payment_proof', draft.details.pay === 'easypass' ? 'Statement Easy Pass / M-Flow' : 'หลักฐานการจ่าย (สลิปโอน / Statement บัตร)', true]);
    if (n.map) slots.push(['map', 'แผนที่เส้นทาง (Google Maps)', true]);
    slots.push(['other', 'ไฟล์อื่นๆ (ถ้ามี)', false]);
    filesBox.innerHTML = '<h3>แนบไฟล์</h3>' + slots.map(([k, l, req]) => `
      <label for="file_${k}">${esc(l)}${req ? ' <span class="req">*</span>' : ''}${have(k) ? ' <span class="chip ok">แนบแล้ว</span>' : ''}</label>
      <input id="file_${k}" data-kind="${k}" type="file" accept="image/*,application/pdf" multiple>
      ${picked[k] && picked[k].length ? `<p class="hint">เลือกไว้ ${picked[k].length} ไฟล์</p>` : ''}`).join('')
      + (n.substituteForm ? '<p class="hint">ระบบจะพิมพ์ใบรับรองแทนใบเสร็จให้ในชุดเอกสาร</p>' : '');
    filesBox.querySelectorAll('input[type=file]').forEach((inp) => inp.addEventListener('change', () => {
      picked[inp.dataset.kind] = Array.from(inp.files || []);
    }));
  }

  const val = (id) => { const el = document.getElementById(id); return el ? el.value : undefined; };
  const checked = (id) => { const el = document.getElementById(id); return el ? el.checked : undefined; };

  function readForm() {
    draft.category_code = val('f_cat') ?? draft.category_code;
    draft.gl_code = val('f_gl') ?? draft.gl_code;
    draft.cost_center = val('f_cc') ?? draft.cost_center;
    draft.description = val('f_desc') ?? draft.description ?? '';
    draft.receipt_date = val('f_rdate') ?? draft.receipt_date ?? '';
    draft.receipt_no = val('f_rno') ?? (draft.category_code === 'FITNESS' && draft.details.lump ? draft.receipt_no : '');
    draft.receipt_type = val('f_rtype') ?? draft.receipt_type;
    draft.details.pay = val('f_pay') ?? draft.details.pay;
    if (checked('f_company') !== undefined) draft.details.company_ok = checked('f_company');
    if (checked('f_lump') !== undefined) draft.details.lump = checked('f_lump');
    const ovs = checked('f_ovs');
    draft.is_overseas = ovs === undefined ? false : ovs;
    if (document.getElementById('f_cur')) {
      draft.currency = (val('f_cur') || '').trim().toUpperCase();
      draft.amount_foreign = val('f_famt');
      draft.fx_rate = val('f_rate');
      draft.fx_source = val('f_fxsrc');
    }
    draft.amount_thb = val('f_amt') ?? draft.amount_thb;
    detailFields(draft.category_code).forEach(([k]) => { const v = val('d_' + k); if (v !== undefined) draft.details[k] = v; });
    if (SAME_DAY.includes(draft.category_code)) draft.receipt_date = draft.details.event_date || '';
    ['car_plate', 'lump_total', 'lump_months'].forEach((k) => { const v = val('d_' + k); if (v !== undefined) draft.details[k] = v; });
    draft.details.trips = draft.details.trips.map((t, i) => {
      const o = {};
      TRIP_FIELDS.forEach(([k]) => { const v = val(`t_${i}_${k}`); o[k] = v !== undefined ? v : t[k]; });
      return o;
    });
  }

  function recalc() {
    const amt = document.getElementById('f_amt');
    if (!amt) return;
    if (draft.category_code === 'GAS') {
      const sum = draft.details.trips.reduce((s, t, i) => s + (num(val(`t_${i}_fuel`)) || 0), 0);
      amt.value = sum ? round2(sum) : '';
    } else if (draft.category_code === 'FITNESS' && checked('f_lump')) {
      const tot = num(val('d_lump_total')); const m = num(val('d_lump_months'));
      amt.value = tot && m ? round2(tot / m) : '';
    } else if (document.getElementById('f_cur')) {
      const f = num(val('f_famt')); const r = num(val('f_rate'));
      amt.value = f && r ? round2(f * r) : '';
    }
  }

  function warn() {
    const out = [];
    const cat = catOf(val('f_cat'));
    const amt = num(val('f_amt'));
    const rdate = val('f_rdate') || val('d_event_date');
    const lump = checked('f_lump');
    if (cat && cat.max_per_receipt && amt && amt > Number(cat.max_per_receipt)) {
      out.push(`${cat.name}: ใบเสร็จเกิน ${money(cat.max_per_receipt)} บาท ต้องแจ้งหัวหน้าและบัญชีถึงสาเหตุก่อน`);
    }
    if (rdate && monthStart(rdate) !== claim.claim_month && !checked('f_ovs') && !lump) {
      out.push(`วันที่ใบเสร็จไม่อยู่ในเดือน${monthLabel(claim.claim_month)} — ต้องเบิกในเดือนของใบเสร็จ`);
    }
    if (val('f_pay') === 'cash' && val('f_rtype') !== 'tax_invoice') {
      out.push('จ่ายเงินสดต้องมีใบกำกับภาษีเต็มรูปเท่านั้น ถ้าไม่มีจะเบิกไม่ได้ (ติดต่อบัญชี)');
    }
    if (amt && amt > 10000) out.push('รายการนี้เกิน 10,000 บาท ต้องให้ CEO เซนอนุมัติในเอกสาร');
    document.getElementById('ifWarn').innerHTML = out.map((m) => `<div class="note warn">${esc(m)}</div>`).join('');
  }

  render();
  loadPurposeSuggestions(claim.employee_id).then((list) => {
    const dl = document.getElementById('dl_d_purpose');
    if (dl) dl.innerHTML = list.map((t) => `<option value="${esc(t)}"></option>`).join('');
  });
  // ฐานข้อมูลลูกค้า: รายการให้เลือก + เติมอัตโนมัติเมื่อเลือกบริษัท
  let customers = [];
  const opts = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'))
    .map((t) => `<option value="${esc(t)}"></option>`).join('');
  const setList = (id, arr) => { const el = document.getElementById(id); if (el) el.innerHTML = opts(arr); };
  const ckey = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
  function contactsFor(company) {
    const k = ckey(company);
    return k ? customers.filter((c) => ckey(c.company) === k) : customers;
  }
  function refreshCustomerLists() {
    const comp = val('d_guest_company');
    const pool = contactsFor(comp);
    setList('dl_d_guest_company', customers.map((c) => c.company));
    setList('dl_d_guest_name', pool.map((c) => c.contact));
    setList('dl_d_guest_from', pool.map((c) => c.city));
    setList('dl_d_country', customers.map((c) => c.country));
    setList('dl_d_job_ref', pool.map((c) => c.last_job_ref));
  }
  function autofillCustomer() {
    const pool = contactsFor(val('d_guest_company')).filter((c) => c.contact || c.city || c.country);
    if (!pool.length) return;
    const best = pool[0];   // ข้อมูลล่าสุดของบริษัทนี้
    const put = (id, v) => { const el = document.getElementById(id); if (el && !el.value.trim() && v) el.value = v; };
    const exact = (pool.length === 1);
    put('d_guest_name', exact ? best.contact : '');
    put('d_guest_from', best.city);
    put('d_country', best.country);
    put('d_job_ref', best.last_job_ref);
    readForm();
  }
  loadCustomers().then((list) => { customers = list; refreshCustomerLists(); });

  body.addEventListener('change', (e) => {
    const id = e.target.id;
    if (['f_cat', 'f_ovs', 'f_rtype', 'f_pay', 'f_lump'].includes(id)) {
      readForm();
      if (id === 'f_cat') { const k = catOf(draft.category_code); draft.gl_code = (k && k.default_gl) || ''; }
      if (id === 'f_ovs' && draft.is_overseas && OVERSEAS_TRAVEL.includes(draft.category_code)) draft.gl_code = '710020022';
      if (id === 'f_cat' && draft.category_code === 'GAS' && !draft.details.car_plate) draft.details.car_plate = (D.emp && D.emp.car_plate) || '';
      render();
    } else {
      if (id === 'd_guest_company') { refreshCustomerLists(); autofillCustomer(); }
      if (id === 'd_guest_name') {
        const c = customers.find((x) => ckey(x.company) === ckey(val('d_guest_company')) && ckey(x.contact) === ckey(val('d_guest_name')));
        if (c) { const f = document.getElementById('d_guest_from'); if (f && !f.value) f.value = c.city || ''; const k = document.getElementById('d_country'); if (k && !k.value) k.value = c.country || ''; }
      }
      warn();
    }
  });
  body.addEventListener('input', (e) => {
    if (e.target.id === 'd_guest_company') refreshCustomerLists();
    recalc(); warn();
  });
  body.addEventListener('click', (e) => {
    if (e.target.id === 'addTrip') { readForm(); draft.details.trips.push({}); render(); }
    if (e.target.dataset.rmtrip !== undefined) { readForm(); draft.details.trips.splice(Number(e.target.dataset.rmtrip), 1); render(); }
  });

  document.getElementById('ifCancel').addEventListener('click', () => {
    box.innerHTML = '';
    if (addBtn) addBtn.hidden = false;
  });

  document.getElementById('ifSave').addEventListener('click', async (e) => {
    readForm();
    recalc();
    draft.amount_thb = val('f_amt');
    const c = draft.category_code;
    const cat = catOf(c);
    const n = itemNeeds(draft);
    const problems = [];
    if (!c) problems.push('ประเภทค่าใช้จ่าย');
    // เลี้ยงรับรอง: ไม่ต้องกรอกรายละเอียด ระบบตั้งจากชื่อลูกค้าและสถานที่ให้
    if (c === 'ENTERTAIN') {
      draft.description = `เลี้ยงรับรองลูกค้า ${draft.details.guest_company || ''}${draft.details.venue ? ' ที่ ' + draft.details.venue : ''}`.trim();
    }
    if (c === 'GIFT') {
      draft.description = `ของขวัญลูกค้า ${draft.details.guest_company || ''}${draft.details.purpose ? ' (' + draft.details.purpose + ')' : ''}`.trim();
    }
    if (!draft.description.trim()) problems.push('รายละเอียด');
    if (!draft.receipt_date) problems.push(SAME_DAY.includes(c) ? 'วันที่เลี้ยงรับรอง / วันที่ให้ของขวัญ' : 'วันที่ในใบเสร็จ');
    const amount = num(draft.amount_thb);
    if (!amount || amount <= 0) problems.push('จำนวนเงิน');
    if (cat && cat.gl_required && !draft.gl_code) problems.push('Account Code (GL)');
    if (!draft.cost_center) problems.push('Cost Center');
    if (n.company && !draft.details.company_ok) problems.push('ยืนยันใบเสร็จในนามบริษัท');
    detailFields(c).forEach(([, l, , req], i) => {
      const k = detailFields(c)[i][0];
      if (req && !String(draft.details[k] ?? '').trim()) problems.push(l);
    });
    if (c === 'GAS') {
      if (!['tax_invoice', 'e_tax'].includes(draft.receipt_type)) problems.push('ค่าน้ำมันต้องเป็นใบกำกับภาษีเต็มรูป');
      if (!draft.details.trips.length) problems.push('เที่ยวรถอย่างน้อย 1 เที่ยว');
      draft.details.trips.forEach((t, i) => { if (!t.date || !t.purpose || !t.km) problems.push(`เที่ยวที่ ${i + 1}: วันที่ / เพื่อปฏิบัติงาน / ระยะทาง`); });
    }
    if (c === 'FITNESS' && draft.details.lump && (!num(draft.details.lump_total) || !num(draft.details.lump_months) || !(draft.receipt_no || '').trim())) {
      problems.push('ยอดก้อน / จำนวนเดือน / เลขที่ใบเสร็จ');
    }
    if (draft.details.pay === 'cash' && draft.receipt_type !== 'tax_invoice') problems.push('จ่ายเงินสดต้องเป็นใบกำกับภาษีเต็มรูป');
    if (draft.is_overseas && (!draft.currency || !num(draft.amount_foreign) || !num(draft.fx_rate))) problems.push('สกุลเงิน ยอดเงิน และอัตราแลกเปลี่ยน');
    const need = (k) => !have(k) && !(picked[k] && picked[k].length);
    if (need('receipt')) problems.push('รูปใบเสร็จ');
    if (n.proof && need('payment_proof')) problems.push('หลักฐานการจ่าย');
    if (n.map && need('map')) problems.push('แผนที่เส้นทาง');
    if (problems.length) {
      document.getElementById('ifWarn').innerHTML = `<div class="note err">กรุณากรอก / แนบ: ${esc(problems.join(', '))}</div>`;
      return;
    }

    const keep = new Set([...detailFields(c).map((f) => f[0]), 'pay', 'company_ok']);
    if (c === 'GAS') { keep.add('trips'); keep.add('car_plate'); }
    if (c === 'FITNESS' && draft.details.lump) { keep.add('lump'); keep.add('lump_total'); keep.add('lump_months'); }
    const details = {};
    Object.keys(draft.details).forEach((k) => { if (keep.has(k)) details[k] = draft.details[k]; });
    if (c === 'GIFT') details.kind = 'อื่นๆ';

    const payload = {
      claim_id: claim.id,
      category_code: c,
      gl_code: draft.gl_code || null,
      cost_center: draft.cost_center || null,
      description: draft.description.trim(),
      receipt_date: draft.receipt_date || null,
      receipt_no: (c === 'FITNESS' && draft.details.lump) ? (draft.receipt_no || '').trim() || null : null,
      receipt_type: draft.receipt_type || null,
      is_overseas: !!draft.is_overseas,
      currency: draft.is_overseas ? draft.currency : 'THB',
      amount_foreign: draft.is_overseas ? num(draft.amount_foreign) : null,
      fx_rate: draft.is_overseas ? num(draft.fx_rate) : null,
      fx_source: draft.is_overseas ? draft.fx_source : null,
      amount_thb: round2(amount),
      details,
    };

    const btn = e.target;
    btn.disabled = true;
    btn.textContent = 'กำลังบันทึก…';
    try {
      let itemId = item && item.id;
      if (itemId) {
        const { error } = await sb.from('claim_items').update(payload).eq('id', itemId);
        if (error) throw error;
      } else {
        payload.line_no = (D.items.reduce((m, i) => Math.max(m, i.line_no), 0)) + 1;
        const { data, error } = await sb.from('claim_items').insert(payload).select('id').single();
        if (error) throw error;
        itemId = data.id;
      }
      const jobs = [];
      Object.entries(picked).forEach(([kind, files]) => (files || []).forEach((f) => jobs.push([kind, f])));
      for (let i = 0; i < jobs.length; i++) {
        btn.textContent = `กำลังอัปโหลดไฟล์ ${i + 1}/${jobs.length}…`;
        await uploadFile(claim, itemId, jobs[i][1], jobs[i][0], i);
      }
      delete purposeCache[claim.employee_id];
      customerCache = null;
      toast('บันทึกรายการแล้ว');
      viewClaim(claim.id);
    } catch (err) {
      toast(errMsg(err));
      btn.disabled = false;
      btn.textContent = 'บันทึกรายการ';
    }
  });

  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------------------------------------------------------------------
// อัปโหลดไฟล์ (ย่อรูปใหญ่ก่อน เพื่อประหยัดเน็ตมือถือ)
// ---------------------------------------------------------------------
async function shrinkImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * scale);
    cv.height = Math.round(bmp.height * scale);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82));
    return blob ? new File([blob], 'receipt.jpg', { type: 'image/jpeg' }) : file;
  } catch (_) {
    return file;
  }
}

async function uploadFile(claim, itemId, file, kind, idx) {
  const f = await shrinkImage(file);
  if (f.size > 10 * 1024 * 1024) throw new Error(`ไฟล์ ${file.name} ใหญ่เกิน 10 MB`);
  const extMap = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };
  const ext = extMap[f.type] || (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  // เก็บในโฟลเดอร์ของเจ้าของใบเบิก (ผู้ทำแทนอัปโหลดได้)
  const path = `${claim.employee_id}/${claim.id}/${itemId || 'claim'}-${Date.now()}-${idx}.${ext}`;
  const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined, upsert: false });
  if (up.error) throw new Error(`อัปโหลด ${file.name} ไม่สำเร็จ: ${up.error.message}`);
  const { error } = await sb.from('attachments').insert({
    claim_id: claim.id, item_id: itemId, kind, file_path: path, file_name: file.name.slice(0, 200),
  });
  if (error) throw error;
}

// ---------------------------------------------------------------------
// หน้ารอดำเนินการ (SVP / CEO / HR / บัญชี)
// ---------------------------------------------------------------------
async function viewApprove() {
  $app.classList.add('wide');
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;
  const { data, error } = await queueQuery(true);
  if (error) { $app.innerHTML = `<div class="note err">${esc(errMsg(error))}</div>`; return; }
  const list = data || [];
  const groups = queueStatuses().map((st) => {
    const mine = list.filter((c) => c.status === st);
    const rows = mine.map((c) => `
      <tr class="link" data-href="#/claim/${c.id}" tabindex="0">
        <td><b>${esc(c.employee ? c.employee.full_name : '-')}</b></td>
        <td class="nowrap"><span class="ref">${esc(c.ref_no)}</span></td>
        <td class="nowrap">${esc(monthLabel(c.claim_month))}</td>
        <td class="c">${c.items && c.items[0] ? c.items[0].count : ''}</td>
        <td class="r nowrap"><b>${money(c.total_amount)}</b></td>
        <td class="c">${c.memos && c.memos[0] && c.memos[0].count ? `<span class="chip wait">${c.memos[0].count}</span>` : '–'}</td>
        <td class="c">${Number(c.max_item_amount) > 10000 ? '<span class="chip">เกิน 10,000</span>' : ''}</td>
        <td class="nowrap small muted">${c.submitted_at ? fmtDateTime(c.submitted_at) : ''}</td>
      </tr>`).join('');
    return `<h2>${esc(STATUS[st][0])} <span class="muted small">(${mine.length})</span></h2>
      ${rows ? `<div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>ผู้ขอเบิก</th><th>ใบเบิก</th><th>เดือน</th><th>รายการ</th><th class="r">ยอดรวม</th><th>Memo</th><th></th><th>ยื่นเมื่อ</th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<section class="panel"><div class="empty">ไม่มีรายการ</div></section>'}`;
  }).join('');
  let cancelled = '';
  if (['svp', 'admin'].includes(S.profile.role)) {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const { data: cx } = await sb.from('claims')
      .select('id, ref_no, total_amount, cancel_reason, updated_at, employee:profiles!claims_employee_id_fkey(full_name)')
      .eq('status', 'cancelled').neq('employee_id', S.profile.id).gte('updated_at', since)
      .order('updated_at', { ascending: false }).limit(20);
    if (cx && cx.length) {
      cancelled = `<h2>ใบที่ถูกยกเลิก (14 วันล่าสุด)</h2><section class="panel"><ul class="list">${cx.map((c) => `
        <li><a href="#/claim/${c.id}"><span><b>${esc(c.employee ? c.employee.full_name : '-')}</b></span>
          <span class="amt">${money(c.total_amount)}</span>
          <span class="small muted"><span class="ref">${esc(c.ref_no)}</span> เหตุผล: ${esc(c.cancel_reason || '-')}</span>
          <span>${chip('cancelled')}</span></a></li>`).join('')}</ul></section>`;
    }
  }
  $app.innerHTML = `<h1>${S.profile.role === 'admin' ? 'ใบเบิกที่ค้างอยู่' : 'รอดำเนินการ'}</h1>
    <p class="muted small" style="margin-top:-8px">กดที่แถวเพื่อเปิดใบเบิก</p>${groups}${cancelled}
    ${S.profile.role === 'admin' ? '<p class="hint">admin ดูได้อย่างเดียว การอนุมัติต้องใช้บัญชีของผู้อนุมัติแต่ละขั้น</p>' : ''}`;
  labelTables($app);
  $app.querySelectorAll('tr.link').forEach((tr) => {
    const go = () => { location.hash = tr.dataset.href; };
    tr.addEventListener('click', go);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
}

function decidePanel(claim, memos) {
  const st = claim.status;
  if (st === 'pending_payment') {
    return `<section class="panel decide" id="decide">
      <h3 style="margin-top:0">โอนเงิน</h3>
      <p class="small">ยอดโอน <b>${money(claim.total_amount)} บาท</b> ให้ ${esc(claim.pay_to || '-')}</p>
      <label for="dNote">หมายเหตุ (ถ้ามี)</label><input id="dNote" placeholder="เช่น วันที่โอน / เลขอ้างอิงการโอน">
      <div class="actions"><button class="btn" type="button" data-act="mark_paid">บันทึกว่าโอนเงินแล้ว</button></div>
    </section>`;
  }
  const isAcc = st === 'pending_accounting';
  const hasMemo = (memos || []).some((m) => m.status === 'pending');
  const title = { pending_approval: 'การอนุมัติของ SVP', pending_ceo: 'การอนุมัติของ CEO',
    pending_fhr: 'การอนุมัติ Memo ของ SVP Finance & HR',
    pending_hr: 'การตรวจของ HR', pending_accounting: 'การตรวจของฝ่ายบัญชี' }[st];
  const memoBox = (isAcc && claim.memo_required
    ? '<div class="note warn">ใบนี้ต้องมีไฟล์ Memo — ตรวจไฟล์ในหัวข้อ "ไฟล์แนบของใบเบิก" ก่อนรับเรื่อง</div>' : '')
    + (hasMemo && ['pending_approval', 'pending_ceo', 'pending_fhr'].includes(st)
      ? '<div class="note">การอนุมัติครั้งนี้ จะอนุมัติทั้งใบเบิกและ Memo ด้านบนพร้อมกัน</div>' : '')
    + (svpEnd() && st === 'pending_approval'
      ? '<div class="note">อนุมัติแล้วจบในระบบ พนักงานจะดาวน์โหลดเอกสารไปส่งต่อ CEO / SVP F&amp;HR / บัญชี ด้านนอก</div>' : '');
  return `<section class="panel decide" id="decide">
    <h3 style="margin-top:0">${esc(title)}</h3>
    ${isAcc ? '<p class="small muted">รับเรื่องเมื่อได้รับเอกสารตัวจริงครบ และตรวจถูกต้องแล้ว</p>' : ''}
    ${memoBox}
    <label for="dNote">ความเห็น / เหตุผล <span class="muted small">(ต้องใส่เมื่อส่งกลับหรือไม่อนุมัติ)</span></label>
    <textarea id="dNote"></textarea>
    <div class="actions">
      <button class="btn" type="button" data-act="approve">${isAcc ? 'ตรวจแล้ว รับเรื่อง' : st === 'pending_hr' ? 'HR ตรวจแล้ว' : 'อนุมัติ'}</button>
      <button class="btn ghost" type="button" data-act="return">ส่งกลับแก้ไข</button>
      ${isAcc ? '' : '<button class="btn danger" type="button" data-act="reject">ไม่อนุมัติ</button>'}
    </div>
  </section>`;
}

function bindDecide(claim) {
  const panel = document.getElementById('decide');
  if (!panel) return;
  const CONFIRM = { approve: 'ยืนยันดำเนินการ?', return: 'ส่งกลับให้พนักงานแก้ไข?', reject: 'ยืนยันไม่อนุมัติใบเบิกนี้?', mark_paid: 'ยืนยันว่าโอนเงินแล้ว?' };
  const DONE = { approve: 'ดำเนินการแล้ว', return: 'ส่งกลับแก้ไขแล้ว', reject: 'ไม่อนุมัติแล้ว', mark_paid: 'บันทึกการโอนเงินแล้ว' };
  panel.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    const noteEl = document.getElementById('dNote');
    const note = noteEl ? noteEl.value.trim() : '';
    if ((act === 'return' || act === 'reject') && !note) {
      toast('กรุณาใส่เหตุผลก่อน');
      noteEl.focus();
      return;
    }
    if (!confirm(CONFIRM[act])) return;
    const args = { p_claim: claim.id, p_action: act, p_note: note || null };
    panel.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    const { error } = await sb.rpc('act_on_claim', args);
    if (error) {
      toast(errMsg(error));
      panel.querySelectorAll('button').forEach((x) => { x.disabled = false; });
      return;
    }
    toast(DONE[act]);
    location.hash = '#/approve';
  }));
}

// ---------------------------------------------------------------------
// Memo (หน้าตาตามแบบฟอร์ม MEMORANDUM ของบริษัท)
// ---------------------------------------------------------------------
// วันเลี้ยงรับรองที่เร็วที่สุดของลูกค้าใน Memo (วันที่ Memo ห้ามเกินวันนี้)
function memoMaxDate(m, items) {
  const key = String(m.memo_kind || '').replace(/^ENTERTAIN:/, '');
  const norm = (it) => String((it.details || {}).guest_company || '').toLowerCase().replace(/\s+/g, '') || it.id;
  const dates = (items || []).filter((it) => ['ENTERTAIN', 'GIFT'].includes(it.category_code) && norm(it) === key)
    .map((it) => it.receipt_date).filter(Boolean).sort();
  return dates[0] || '';
}

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const memoDate = (iso) => { if (!iso) return '-'; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}-${EN_MONTHS[+m - 1]}-${y}`; };

const MEMO_TOPIC = { ENTERTAIN: 'ค่าเลี้ยงรับรอง', GAS: 'ค่าน้ำมัน', PHONE: 'ค่าโทรศัพท์', PARKING: 'ค่าที่จอดรถ', EXPRESSWAY: 'ค่าทางด่วน' };

// โครงตามไฟล์ Memo ต้นฉบับ: หัว MEMORANDUM / To-CC-From-Date-Subject / 1–4 / ตารางลงนาม 4 ช่อง
function memoDocHTML(m, emp, forPrint, sigs) {
  sigs = sigs || {};
  const st = S.settings || {};
  const topic = m.topic || MEMO_TOPIC[m.memo_kind] || (m.subject || '').replace(/^ขออนุมัติ/, '').replace(/เกินวงเงิน$/, '');
  const box = (on) => `<span class="mbox">${on ? '✓' : ''}</span>`;
  const mark = (at, label, url) => `${at && url ? `<img class="sig-img" src="${esc(url)}" alt="">` : ''}${at
    ? `<div class="sig-mark">✓ ${label}<br><span>${esc(label === 'ยื่นออนไลน์' ? fmtDate(at) : fmtDateTime(at))}</span></div>`
    : (m.status === 'draft' || forPrint ? '' : '<div class="sig-mark"><span class="muted">รออนุมัติ</span></div>')}`;
  const submitted = m.status !== 'draft' ? m.memo_date : null;
  // ร่าง: Prepared by = คนที่กำลังทำ (กรณีทำแทน) / ยื่นแล้วใช้ชื่อที่บันทึกไว้
  const maker = S.profile && S.profile.id !== emp.id ? S.profile : emp;
  const preparer = { name: maker.name_en || maker.full_name, title: maker.title_en || maker.position_title };
  return `<article class="memo-doc">
    <table class="memo-head">
      <tr class="memo-top"><td class="logo"><img src="${esc(new URL('sino-logo.png', location.href).href)}" alt="SINO Logistics Corporation"></td>
        <td class="memo-id"><div class="memo-title">MEMORANDUM</div><div class="memo-no">No. ${esc(m.memo_no || '(ออกเลขเมื่อยื่นเบิก)')}</div></td></tr>
      <tr><th>To:</th><td>${esc(m.to_name || st.memo_to_name || '')}</td></tr>
      <tr><th>CC:</th><td>${esc(m.cc || '-')}</td></tr>
      <tr><th>From:</th><td>${esc(m.from_name || emp.name_en || emp.full_name || '')}</td></tr>
      <tr><th>Date:</th><td>${m.memo_date ? memoDate(m.memo_date) : '(วันที่ยื่น)'}</td></tr>
      <tr><th>Subject:</th><td>${esc(m.subject)}</td></tr>
    </table>

    <div class="memo-sec"><b>1. Background:</b></div>
    <p class="memo-body">${esc(m.background || '')}</p>

    <div class="memo-sec"><b>2. Requests &amp; Reasons:</b></div>
    <p class="memo-body">จากที่กล่าวข้างต้น จึงขออนุมัติงบประมาณใช้จ่ายสำหรับ${esc(topic)}ที่เกินจาก Budget อีกจำนวน ทั้งสิ้น ${money(m.amount_requested)}&nbsp; บาท${m.request_text ? ' ' + esc(m.request_text) : ''}</p>
    <p class="memo-body">We request your approval for ขออนุมัติงบประมาณใช้จ่าย เกินวงเงิน.</p>

    <table class="memo-budget">
      <tr><th>3. Budget:</th><td>${box(m.budget_flag === 'budgeted')} Budgeted</td><td>${box(m.budget_flag !== 'budgeted')} Unbudgeted</td>
        <td>Account Code:</td><td>${esc(m.account_code || '')}&nbsp;&nbsp; ${esc(m.cost_center || '')}</td></tr>
      <tr><td>Budget Approved</td><td colspan="2">THB ${money(m.budget_approved)} บาท</td><td>Budget Available:</td><td>${money(m.budget_available)}</td></tr>
      <tr><td>Budget Requested</td><td colspan="2">THB ${money(m.amount_requested)} บาท</td><td>Budget Remaining:</td><td>-</td></tr>
    </table>

    <p class="memo-sec"><b>4. Recommendation:</b> ${esc(m.recommendation || 'It is our recommendation to approve')}</p>

    <table class="memo-sign">
      <tr><th>Prepared by:</th><th>Vetted by:</th><th>Supported by:</th><th>Approved by:</th></tr>
      <tr class="sig-row">
        <td>${submitted && sigs.emp ? `<img class="sig-img" src="${esc(sigs.emp)}" alt="">` : ''}</td>
        <td>${mark(m.vetted_at, 'อนุมัติออนไลน์', sigs.svp)}</td>
        <td>${mark(m.supported_at, 'อนุมัติออนไลน์')}</td>
        <td>${mark(m.approved_at, 'อนุมัติออนไลน์')}</td>
      </tr>
      <tr class="name-row">
        <td>${esc(m.prepared_name || preparer.name || '')}</td>
        <td>${esc(m.vetted_name || (emp.svp && emp.svp.name) || (emp.role === 'svp' ? (emp.name_en || emp.full_name || '') : ''))}</td>
        <td>${esc(st.memo_supported_name || m.supported_name || '')}</td>
        <td>${esc(st.memo_approved_name || m.approved_name || '')}</td>
      </tr>
      <tr class="title-row">
        <td>${esc(m.prepared_title || preparer.title || '')}</td>
        <td>${esc(m.vetted_title || (emp.svp && emp.svp.title) || (emp.role === 'svp' ? (emp.title_en || 'SVP Sales') : 'SVP Sales'))}</td>
        <td>${esc(st.memo_supported_title || m.supported_title || '')}</td>
        <td>${esc(st.memo_approved_title || m.approved_title || '')}</td>
      </tr>
    </table>
  </article>`;
}

// ชื่อ + ตำแหน่ง SVP ผู้อนุมัติของพนักงาน (ช่อง Vetted by ใน Memo)
const svpCache = {};
async function loadSupervisorCard(empId) {
  if (!empId) return null;
  if (svpCache[empId] !== undefined) return svpCache[empId];
  const { data, error } = await sb.rpc('supervisor_card', { p_employee: empId });
  svpCache[empId] = !error && data && data[0] ? data[0] : null;
  return svpCache[empId];
}

function printMemo(m, emp) {
  const w = window.open('', '_blank');
  if (!w) { toast('เบราว์เซอร์บล็อกหน้าต่างใหม่ กรุณาอนุญาต pop-up'); return; }
  const css = new URL('style.css?v=35', location.href).href;
  w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8">
    <title>${esc(m.memo_no || 'Memo')}</title>
    <link href="${DOC_FONTS}" rel="stylesheet">
    <link rel="stylesheet" href="${css}"></head>
    <body class="print-page" onload="setTimeout(function(){window.print()},400)"><section class="doc-page">${memoDocHTML(m, emp, true)}</section></body></html>`);
  w.document.close();
}

// ---------------------------------------------------------------------
// ประวัติรายการ + คัดลอก (ใช้ข้อมูลลูกค้า/รายละเอียดเดิม แก้แค่ตัวเลขและวันที่)
// ---------------------------------------------------------------------
const customerOf = (it) => {
  const d = it.details || {};
  return [d.guest_company, d.guest_name].filter((x) => x && String(x).trim()).join(' · ');
};

// สร้างข้อมูลตั้งต้นจากรายการเดิม: เก็บประเภท ลูกค้า สถานที่ วัตถุประสงค์ เส้นทาง / ล้างวันที่ ยอด เลขใบเสร็จ
function copyPrefill(it) {
  const d = JSON.parse(JSON.stringify(it.details || {}));
  ['company_ok', 'event_date', 'lump', 'lump_total', 'lump_months', 'phone_period'].forEach((k) => delete d[k]);
  if (Array.isArray(d.trips)) {
    d.trips = d.trips.map((t) => ({ purpose: t.purpose, out_from: t.out_from, out_to: t.out_to,
      back_from: t.back_from, back_to: t.back_to, km: t.km }));
  }
  return {
    category_code: it.category_code, gl_code: it.gl_code || '', cost_center: it.cost_center || '', description: it.description,
    receipt_date: '', receipt_no: '', receipt_type: it.receipt_type || 'tax_invoice',
    is_overseas: !!it.is_overseas, currency: it.currency || 'USD', amount_foreign: '', fx_rate: '',
    fx_source: it.fx_source || 'BOT', amount_thb: '', details: d,
  };
}

async function viewHistory() {
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;
  const owners = [S.profile, ...S.delegates.filter((x) => x.id !== S.profile.id)];
  const { data, error } = await sb.from('claim_items')
    .select('id, category_code, description, amount_thb, receipt_date, receipt_type, details, is_overseas, currency, fx_source, gl_code, cost_center, created_at, claim:claims!inner(id, ref_no, status, claim_month, employee_id)')
    .in('claim.employee_id', owners.map((o) => o.id))
    .order('created_at', { ascending: false }).limit(300);
  if (error) { $app.innerHTML = `<div class="note err">${esc(errMsg(error))}</div>`; return; }
  const all = data || [];
  const usedCats = [...new Set(all.map((x) => x.category_code))];
  const ownerName = (id) => (owners.find((o) => o.id === id) || {}).full_name || '';

  $app.innerHTML = `
    <h1>ประวัติรายการ</h1>
    <p class="muted small" style="margin-top:-8px">เลือกรายการที่เคยทำ แล้วกด "คัดลอก" ข้อมูลลูกค้าและรายละเอียดจะถูกกรอกให้ แก้แค่ยอดเงิน วันที่ และแนบใบเสร็จใหม่</p>
    <section class="panel">
      <div class="row">
        <div><label for="hCat">ประเภท</label><select id="hCat"><option value="">ทั้งหมด</option>
          ${usedCats.map((c) => { const k = catOf(c); return `<option value="${c}">${esc(k ? k.name : c)}</option>`; }).join('')}</select></div>
        <div><label for="hQ">ค้นหา (ลูกค้า / รายละเอียด)</label><input id="hQ" placeholder="เช่น SIAM MITRPOL"></div>
      </div>
    </section>
    <section class="panel decide" id="copyPanel" hidden></section>
    <div id="hList"></div>`;
  $app.classList.add('wide');

  const list = document.getElementById('hList');
  function draw() {
    const cat = document.getElementById('hCat').value;
    const q = document.getElementById('hQ').value.trim().toLowerCase();
    const rows = all.filter((it) => (!cat || it.category_code === cat)
      && (!q || `${customerOf(it)} ${it.description}`.toLowerCase().includes(q)));
    list.innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>ประเภท</th><th>ลูกค้า</th><th>รายละเอียด</th><th>วันที่</th><th class="r">ยอด</th><th>ใบเบิก</th>${owners.length > 1 ? '<th>เจ้าของ</th>' : ''}<th></th></tr></thead>
      <tbody>${rows.map((it) => {
        const k = catOf(it.category_code);
        return `<tr>
          <td>${esc(k ? k.name : it.category_code)}</td>
          <td><b>${esc(customerOf(it) || '–')}</b></td>
          <td class="muted">${esc((it.details || {}).venue || it.description || '')}</td>
          <td class="nowrap">${fmtDate(it.receipt_date)}</td>
          <td class="r nowrap"><b>${money(it.amount_thb)}</b></td>
          <td class="nowrap"><a href="#/claim/${it.claim.id}">${esc(it.claim.ref_no)}</a><br><span class="small muted">${esc((STATUS[it.claim.status] || [it.claim.status])[0])}</span></td>
          ${owners.length > 1 ? `<td>${esc(ownerName(it.claim.employee_id))}</td>` : ''}
          <td class="c"><button class="btn ghost sm" type="button" data-copy="${it.id}">คัดลอก</button></td>
        </tr>`;
      }).join('')}</tbody></table></div>` : '<div class="panel empty">ไม่พบรายการ</div>';
    labelTables(list);
  }
  draw();
  document.getElementById('hCat').addEventListener('change', draw);
  document.getElementById('hQ').addEventListener('input', draw);

  list.addEventListener('click', (e) => {
    const id = e.target.dataset && e.target.dataset.copy;
    if (!id) return;
    const it = all.find((x) => x.id === id);
    const panel = document.getElementById('copyPanel');
    panel.hidden = false;
    panel.innerHTML = `<h3 style="margin-top:0">คัดลอก: ${esc(customerOf(it) || it.description)} · ${money(it.amount_thb)}</h3><div id="cpBody"></div>`;
    showCopyTarget(it, it.claim.employee_id, document.getElementById('cpBody'), null);
    panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

// เลือกปลายทางของการคัดลอกรายการ: ใบร่างที่มีอยู่ / สร้างใบใหม่เดือนนี้ แล้วเปิดฟอร์มที่กรอกไว้ให้
async function showCopyTarget(it, owner, boxEl, currentClaimId) {
  const { data: drafts } = await sb.from('claims').select('id, ref_no, project, claim_month')
    .eq('employee_id', owner).in('status', ['draft', 'returned']).order('created_at', { ascending: false });
  const thisMonth = monthStart(bkkToday());
  const id = it.id;
  const opts = (drafts || []).map((c) => `<option value="${c.id}" ${c.id === currentClaimId ? 'selected' : ''}>${esc(c.ref_no)} · ${esc(c.project || 'ใบเบิก')}${c.id === currentClaimId ? ' (ใบนี้)' : ' (ร่าง)'}</option>`).join('');
  boxEl.innerHTML = `<label for="tg_${id}">คัดลอกไปที่</label>
    <select id="tg_${id}">${opts}
      <option value="new" ${opts ? '' : 'selected'}>สร้างใบเบิกใหม่ (เดือน${esc(monthLabel(thisMonth))})</option>
    </select>
    <div class="actions">
      <button class="btn" type="button" id="go_${id}">คัดลอกแล้วแก้ตัวเลข</button>
      <button class="btn ghost" type="button" id="nogo_${id}">ยกเลิก</button>
    </div>`;
  document.getElementById('nogo_' + id).addEventListener('click', () => {
    boxEl.innerHTML = '';
    const cp = boxEl.closest('#copyPanel'); if (cp) cp.hidden = true;
  });
  document.getElementById('go_' + id).addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    let target = document.getElementById('tg_' + id).value;
    if (target === 'new') {
      const k = catOf(it.category_code);
      const ownerName = owner === S.profile.id ? S.profile.full_name : ((S.delegates.find((d) => d.id === owner) || {}).full_name || null);
      const { data: c, error: err } = await sb.from('claims').insert({
        employee_id: owner, claim_month: thisMonth,
        project: `${k ? k.name : 'ใบเบิก'}${customerOf(it) ? ' ' + customerOf(it) : ''}`.slice(0, 120),
        pay_to: ownerName,
      }).select('id').single();
      if (err) { toast(errMsg(err)); ev.target.disabled = false; return; }
      target = c.id;
    }
    S.pendingCopy = { claimId: target, prefill: copyPrefill(it) };
    if (location.hash === `#/claim/${target}`) viewClaim(target); else location.hash = `#/claim/${target}`;
  });
}

// คัดลอกทั้งใบ: สร้างใบร่างเดือนนี้ พร้อมรายการเดิม (ยอดเดิม) — ต้องแก้วันที่ใบเสร็จและแนบใบเสร็จใหม่
async function copyWholeClaim(D) {
  const { claim, items } = D;
  const { data: c, error } = await sb.from('claims').insert({
    employee_id: claim.employee_id, claim_month: monthStart(bkkToday()),
    project: claim.project, pay_to: claim.pay_to,
  }).select('id').single();
  if (error) { toast(errMsg(error)); return; }
  const rows = items.map((it, n) => {
    const p = copyPrefill(it);
    return {
      claim_id: c.id, line_no: n + 1, category_code: p.category_code, gl_code: p.gl_code || null, cost_center: p.cost_center || null,
      description: p.description, receipt_type: p.receipt_type, is_overseas: p.is_overseas,
      currency: it.currency, amount_foreign: it.amount_foreign, fx_rate: it.fx_rate, fx_source: it.fx_source,
      amount_thb: it.amount_thb, details: { ...p.details, trips: (it.details && it.details.trips) ? p.details.trips.map((t, i) => ({ ...t, fuel: it.details.trips[i].fuel, liters: it.details.trips[i].liters })) : undefined },
    };
  });
  if (rows.length) {
    const { error: e2 } = await sb.from('claim_items').insert(rows);
    if (e2) { toast(errMsg(e2)); return; }
  }
  toast('คัดลอกทั้งใบแล้ว — แก้วันที่/ยอด และแนบใบเสร็จใหม่ทุกรายการ');
  location.hash = `#/claim/${c.id}`;
}

// ---------------------------------------------------------------------
// ฐานข้อมูลลูกค้า (admin): ค้นหา / เพิ่ม / แก้ไข / ปิดใช้ / นำเข้าจาก Excel หรือ CSV
// ---------------------------------------------------------------------
function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const sc = document.createElement('script');
    sc.src = src; sc.onload = resolve; sc.onerror = () => reject(new Error('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ'));
    document.head.appendChild(sc);
  });
}

async function viewCustomers() {
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;
  const { data, error } = await sb.from('customers').select('*').order('company').limit(5000);
  if (error) { $app.innerHTML = `<div class="note err">${esc(errMsg(error))}</div>`; return; }
  const all = data || [];
  $app.innerHTML = `
    <h1>ฐานข้อมูลลูกค้า</h1>
    <p class="muted small" style="margin-top:-8px">ระบบเก็บลูกค้าจากรายการเลี้ยงรับรอง/ของขวัญให้อัตโนมัติ admin เพิ่ม แก้ไข หรือนำเข้าจากไฟล์ได้ที่นี่ (${all.filter((c) => c.active).length} รายการ)</p>

    <section class="panel">
      <h3 style="margin-top:0">นำเข้าจากไฟล์ Excel / CSV</h3>
      <input id="cuFile" type="file" accept=".xlsx,.xls,.csv">
      <div id="cuMap"></div>
    </section>

    <section class="panel">
      <h3 style="margin-top:0">เพิ่มลูกค้า</h3>
      <div class="row">
        <div><label for="nCo">บริษัท <span class="req">*</span></label><input id="nCo"></div>
        <div><label for="nCt">ผู้ติดต่อ</label><input id="nCt" placeholder="เช่น K.Wassana"></div>
        <div><label for="nCi">มาจาก</label><input id="nCi" placeholder="เช่น Rayong"></div>
        <div><label for="nCn">ประเทศ</label><input id="nCn" placeholder="เช่น Thai"></div>
      </div>
      <div class="actions"><button class="btn ghost" type="button" id="nAdd">เพิ่ม</button></div>
    </section>

    <section class="panel">
      <label for="cuQ" style="margin-top:0">ค้นหา</label><input id="cuQ" placeholder="ชื่อบริษัท หรือผู้ติดต่อ">
      <div id="cuList"></div>
    </section>`;

  const listEl = document.getElementById('cuList');
  function draw() {
    const q = document.getElementById('cuQ').value.trim().toLowerCase();
    const rows = all.filter((c) => !q || `${c.company} ${c.contact || ''}`.toLowerCase().includes(q)).slice(0, 300);
    listEl.innerHTML = rows.length ? `<ul class="list">${rows.map((c) => `
      <li class="cu-row ${c.active ? '' : 'off'}" data-id="${c.id}">
        <div class="row4">
          <input data-f="company" value="${esc(c.company)}" aria-label="บริษัท">
          <input data-f="contact" value="${esc(c.contact || '')}" placeholder="ผู้ติดต่อ" aria-label="ผู้ติดต่อ">
          <input data-f="city" value="${esc(c.city || '')}" placeholder="มาจาก" aria-label="มาจาก">
          <input data-f="country" value="${esc(c.country || '')}" placeholder="ประเทศ" aria-label="ประเทศ">
        </div>
        <div class="tools">
          <button type="button" data-save="${c.id}">บันทึก</button>
          <button type="button" class="text-btn ${c.active ? 'red' : ''}" data-toggle="${c.id}">${c.active ? 'ปิดใช้' : 'เปิดใช้'}</button>
          ${c.last_job_ref ? `<span class="small muted">Job ล่าสุด ${esc(c.last_job_ref)}</span>` : ''}
        </div>
      </li>`).join('')}</ul>` : '<div class="empty">ไม่พบ</div>';
  }
  draw();
  document.getElementById('cuQ').addEventListener('input', draw);

  listEl.addEventListener('click', async (e) => {
    const sid = e.target.dataset.save;
    const tid = e.target.dataset.toggle;
    if (sid) {
      const li = listEl.querySelector(`li[data-id="${sid}"]`);
      const patch = {};
      li.querySelectorAll('input[data-f]').forEach((x) => { patch[x.dataset.f] = x.value.trim() || null; });
      if (!patch.company) { toast('ต้องมีชื่อบริษัท'); return; }
      const { error: err } = await sb.from('customers').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', sid);
      if (err) toast(errMsg(err).includes('duplicate') ? 'มีบริษัท + ผู้ติดต่อนี้อยู่แล้ว' : errMsg(err));
      else { toast('บันทึกแล้ว'); customerCache = null; }
    }
    if (tid) {
      const c = all.find((x) => x.id === tid);
      const { error: err } = await sb.from('customers').update({ active: !c.active }).eq('id', tid);
      if (err) toast(errMsg(err)); else { customerCache = null; viewCustomers(); }
    }
  });

  document.getElementById('nAdd').addEventListener('click', async () => {
    const row = { company: document.getElementById('nCo').value, contact: document.getElementById('nCt').value,
      city: document.getElementById('nCi').value, country: document.getElementById('nCn').value };
    if (!row.company.trim()) { toast('กรุณาใส่ชื่อบริษัท'); return; }
    const { error: err } = await sb.rpc('import_customers', { p_rows: [row] });
    if (err) toast(errMsg(err)); else { toast('เพิ่มแล้ว'); customerCache = null; viewCustomers(); }
  });

  // นำเข้าไฟล์: อ่านหัวคอลัมน์ เดาว่าคอลัมน์ไหนคืออะไร แล้วให้ตรวจก่อนนำเข้า
  document.getElementById('cuFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const box = document.getElementById('cuMap');
    box.innerHTML = '<p class="muted small">กำลังอ่านไฟล์…</p>';
    try {
      await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
      const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      if (rows.length < 2) { box.innerHTML = '<div class="note err">ไม่พบข้อมูลในไฟล์</div>'; return; }
      const head = rows[0].map((h) => String(h).trim());
      const guess = (re) => head.findIndex((h) => re.test(h));
      const g = {
        company: guess(/company|customer|shipper|consignee|บริษัท|ลูกค้า/i),
        contact: guess(/contact|attn|ผู้ติดต่อ|ชื่อ/i),
        city: guess(/city|province|จังหวัด|มาจาก/i),
        country: guess(/country|ประเทศ/i),
      };
      const sel = (k, label) => `<div><label for="mp_${k}">${label}</label><select id="mp_${k}">
        <option value="-1">— ไม่ใช้ —</option>${head.map((h, i) => `<option value="${i}" ${g[k] === i ? 'selected' : ''}>${esc(h || `คอลัมน์ ${i + 1}`)}</option>`).join('')}</select></div>`;
      box.innerHTML = `<p class="small">พบ ${rows.length - 1} แถว · ตรวจว่าคอลัมน์ถูกต้องก่อนนำเข้า</p>
        <div class="row">${sel('company', 'บริษัท *')}${sel('contact', 'ผู้ติดต่อ')}${sel('city', 'มาจาก')}${sel('country', 'ประเทศ')}</div>
        <div class="actions"><button class="btn" type="button" id="cuGo">นำเข้า</button></div>`;
      document.getElementById('cuGo').addEventListener('click', async (ev) => {
        const col = (k) => Number(document.getElementById('mp_' + k).value);
        if (col('company') < 0) { toast('เลือกคอลัมน์บริษัทก่อน'); return; }
        const pick = (r, k) => (col(k) >= 0 ? String(r[col(k)] ?? '').trim() : '');
        const data2 = rows.slice(1).map((r) => ({ company: pick(r, 'company'), contact: pick(r, 'contact'),
          city: pick(r, 'city'), country: pick(r, 'country') })).filter((r) => r.company);
        ev.target.disabled = true;
        let done = 0;
        for (let i = 0; i < data2.length; i += 500) {
          ev.target.textContent = `กำลังนำเข้า ${Math.min(i + 500, data2.length)}/${data2.length}…`;
          const { data: n, error: err } = await sb.rpc('import_customers', { p_rows: data2.slice(i, i + 500) });
          if (err) { toast(errMsg(err)); ev.target.disabled = false; return; }
          done += n || 0;
        }
        toast(`นำเข้าแล้ว ${done} รายการ`);
        customerCache = null;
        viewCustomers();
      });
    } catch (err) {
      box.innerHTML = `<div class="note err">${esc(errMsg(err))}</div>`;
    }
  });
}

// ---------------------------------------------------------------------
// มุมมองผู้อนุมัติ (SVP / CEO / HR / บัญชี): ตารางอ่านง่าย กดดูไฟล์และเอกสารได้
// ---------------------------------------------------------------------
// แถวตารางที่กดแล้วเปิดหน้า (data-href)
function bindRowLinks(root) {
  labelTables(root);
  root.querySelectorAll('tr.link').forEach((tr) => {
    const go = (e) => { if (e.target.closest('a, button, select, input')) return; location.hash = tr.dataset.href; };
    tr.addEventListener('click', go);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); });
  });
}

// มือถือ: ใส่ชื่อคอลัมน์ให้ทุกช่อง เพื่อแสดงตารางเป็นการ์ดทีละแถว
function labelTables(root) {
  root.querySelectorAll('table.tbl').forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    t.querySelectorAll('tbody tr').forEach((tr) => {
      [...tr.children].forEach((td, i) => { if (heads[i]) td.setAttribute('data-label', heads[i]); });
    });
  });
}

function renderApproverView(D, canAct) {
  $app.classList.add('wide');
  const { claim, emp, memos, items, atts, urls, logs } = D;
  const cat = (c) => { const k = catOf(c); return k ? k.name : c; };
  const fileLinks = (itemId) => atts.filter((a) => a.item_id === itemId).map((a) =>
    `<a href="${esc(urls[a.file_path] || '#')}" target="_blank" rel="noopener">${esc({ receipt: 'ใบเสร็จ', payment_proof: 'สลิป', map: 'แผนที่', statement: 'Statement' }[a.kind] || 'ไฟล์')}</a>`).join(' · ');
  const memoOfItem = (it) => memos.find((m) => {
    const key = String((it.details || {}).guest_company || '').toLowerCase().replace(/\s+/g, '');
    return m.item_id === it.id || (String(m.memo_kind || '').startsWith('ENTERTAIN:') && key === String(m.memo_kind).slice(10))
      || (m.is_pre && key && key === String(m.customer || '').toLowerCase().replace(/\s+/g, ''));
  });
  const memoTotal = memos.reduce((t, m) => t + Number(m.amount_requested || 0), 0);
  const over10k = items.filter((it) => Number(it.amount_thb) > 10000).length;
  const claimFiles = atts.filter((a) => !a.item_id);

  const rows = items.map((it) => {
    const d = it.details || {};
    const who = [d.guest_company, d.guest_name].filter(Boolean).join(' · ');
    const m = memoOfItem(it);
    return `<tr class="${Number(it.amount_thb) > 10000 ? 'hi' : ''}">
      <td class="c">${it.line_no}</td>
      <td>${esc(cat(it.category_code))}</td>
      <td>${who ? `<b>${esc(who)}</b><br>` : ''}<span class="muted">${esc(d.venue || it.description || '')}</span></td>
      <td class="c nowrap">${fmtDate(it.receipt_date)}</td>
      <td class="r nowrap"><b>${money(it.amount_thb)}</b></td>
      <td class="nowrap">${fileLinks(it.id) || '<span class="muted">–</span>'}</td>
      <td class="c">${m ? '<span class="chip wait">Memo</span>' : ''}</td>
    </tr>`;
  }).join('');

  const memoRows = memos.map((m) => `<tr>
      <td class="nowrap">${esc(m.memo_no || 'ร่าง')}</td>
      <td>${esc(m.subject || '')}${m.memo_kind && String(m.memo_kind).startsWith('ENTERTAIN:') ? `<br><span class="muted">${esc(m.background ? m.background.slice(0, 60) + (m.background.length > 60 ? '…' : '') : '')}</span>` : ''}</td>
      <td class="c nowrap">${m.memo_date ? fmtDate(m.memo_date) : '–'}</td>
      <td class="r nowrap"><b>${money(m.amount_requested)}</b></td>
      <td class="c"><button class="text-btn" type="button" data-viewmemo="${m.id}">ดู Memo</button></td>
    </tr>`).join('');

  $app.innerHTML = `
    <p><a href="#/approve" class="text-btn">‹ รายการรอดำเนินการ</a></p>
    <div class="apv-head">
      <div>
        <div><span class="ref">${esc(claim.ref_no)}</span> ${chip(claim.status)}</div>
        <h1 style="margin:6px 0 2px">${esc(emp.full_name || '-')}</h1>
        <div class="muted small">${esc(emp.position_title || '')} · เดือน${esc(monthLabel(claim.claim_month))}${claim.submitted_at ? ` · ยื่นเมื่อ ${fmtDateTime(claim.submitted_at)}` : ''}</div>
      </div>
      <button class="btn ghost" type="button" id="dlDocs">ดูเอกสารทั้งชุด</button>
    </div>

    <div class="kpis">
      <div class="kpi"><span>ยอดรวม</span><b>${money(claim.total_amount)}</b></div>
      <div class="kpi"><span>รายการ</span><b>${items.length}</b></div>
      <div class="kpi ${memos.length ? 'warn' : ''}"><span>Memo เกินวงเงิน</span><b>${memos.length ? `${memos.length} ฉบับ · ${money(memoTotal)}` : '–'}</b></div>
      <div class="kpi ${over10k ? 'warn' : ''}"><span>รายการเกิน 10,000</span><b>${over10k || '–'}</b></div>
    </div>

    ${claim.status === 'returned' && claim.return_note ? `<div class="note err"><b>ส่งกลับแก้ไข:</b> ${esc(claim.return_note)}</div>` : ''}
    ${claim.status === 'cancelled' ? `<div class="note err"><b>ยกเลิกแล้ว:</b> ${esc(claim.cancel_reason || '')}</div>` : ''}
    ${claim.check_notes ? `<div class="note warn">${esc(claim.check_notes)}</div>` : ''}

    <h2>รายการ</h2>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>#</th><th>ประเภท</th><th>ลูกค้า / สถานที่</th><th>วันที่</th><th class="r">ยอด (บาท)</th><th>หลักฐาน</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7" class="c muted">ไม่มีรายการ</td></tr>'}</tbody>
      <tfoot><tr><td colspan="4" class="r">รวม</td><td class="r nowrap"><b>${money(claim.total_amount)}</b></td><td colspan="2"></td></tr></tfoot>
    </table></div>
    <p class="hint">แถวสีเหลือง = รายการเกิน 10,000 บาท (CEO ต้องเซนในบันทึกเลี้ยงรับรอง) · กดชื่อไฟล์เพื่อดูใบเสร็จ</p>

    ${memos.length ? `<h2>Memo ขออนุมัติเกินวงเงิน</h2>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>เลขที่</th><th>เรื่อง</th><th>วันที่</th><th class="r">ยอดที่ขอ</th><th></th></tr></thead>
      <tbody>${memoRows}</tbody>
    </table></div>` : ''}

    ${claimFiles.length ? `<h2>ไฟล์แนบของใบเบิก</h2><p>${claimFiles.map((a) => `<a href="${esc(urls[a.file_path] || '#')}" target="_blank" rel="noopener">${esc(kindLabel(a.kind))}: ${esc(a.file_name || '')}</a>`).join('<br>')}</p>` : ''}

    ${canAct ? decidePanel(claim, memos) : ''}

    <details class="apv-log"><summary>ประวัติ (${logs.length})</summary>
      <ul class="log">${logs.map((l) => `<li>${fmtDateTime(l.created_at)} — ${l.action === 'create' ? 'สร้างใบเบิก' : esc((STATUS[l.to_status] || [l.to_status])[0])}${l.note ? `<div class="small muted">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul>
    </details>`;

  labelTables($app);
  if (canAct) bindDecide(claim);
  document.getElementById('dlDocs').addEventListener('click', () => openClaimDocs(D));
  $app.querySelectorAll('[data-viewmemo]').forEach((b) => b.addEventListener('click', () => {
    printMemo(memos.find((m) => m.id === b.dataset.viewmemo), emp);
  }));
}

// ---------------------------------------------------------------------
// Memo ล่วงหน้า: ทำก่อนไปเลี้ยงรับรอง ได้เลข Memo ทันที พิมพ์ไปเซนกระดาษ
// ---------------------------------------------------------------------
const PRE_BG = (cust) => `เพื่อเป็นการสร้างความสัมพันธ์อันดีกับลูกค้า ${cust || ''} เพื่อประโยชน์ในการเจรจาธุรกิจร่วมกันทั้งในปัจจุบันและอนาคต ฝ่ายขายจึงจัดการเลี้ยงรับรองลูกค้าเพื่อวัตถุประสงค์ดังกล่าว`.replace(/\s+/g, ' ');

function preMemoState(m) {
  if (m.status === 'rejected') return ['ยกเลิกแล้ว', 'draft'];
  if (m.linked_claim_id) return ['ใช้กับใบเบิกแล้ว', 'ok'];
  if (m.claim_month < monthStart(bkkToday())) return ['หมดอายุ (ไม่ได้ใช้ในเดือนนั้น)', 'draft'];
  return ['รอใช้ตอนทำเบิก', 'wait'];
}

async function viewPreMemos() {
  $app.classList.add('wide');
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;
  const owners = [S.profile, ...S.delegates.filter((x) => x.id !== S.profile.id)];
  const { data, error } = await sb.from('memos')
    .select('*, claim:claims!memos_linked_claim_id_fkey(id, ref_no), owner:profiles!memos_employee_id_fkey(id, full_name, name_en, title_en, position_title, cost_center, role, level_code)')
    .eq('is_pre', true).in('employee_id', owners.map((o) => o.id))
    .order('created_at', { ascending: false }).limit(200);
  if (error) {
    $app.innerHTML = `<div class="note err">ยังใช้ Memo ล่วงหน้าไม่ได้ — ต้องรัน SQL ไฟล์ 18_pre_memo.sql ก่อน<br><span class="small muted">${esc(errMsg(error))}</span></div>`;
    return;
  }
  const list = data || [];
  const today = bkkToday();
  await Promise.all([...new Set(list.map((m) => m.employee_id))].map((id) => loadSupervisorCard(id)));
  // ผู้ที่ไม่มีวงเงินของตัวเอง (เช่น admin ที่ทำแทน) → เลือกคนที่ทำแทนเป็นค่าตั้งต้น
  const ownerOrder = S.profile.level_code ? owners : [...owners.slice(1), owners[0]];
  const ownerOpts = ownerOrder.map((o) => `<option value="${o.id}">${esc(o.full_name || '')}</option>`).join('');
  const rows = list.map((m) => {
    const st = preMemoState(m);
    return `<tr>
      <td class="nowrap"><b>${esc(m.memo_no)}</b><br><span class="small muted">${fmtDate(m.memo_date)}</span></td>
      <td><b>${esc(m.customer || '')}</b>${m.contact ? `<br><span class="muted small">${esc(m.contact)}</span>` : ''}</td>
      <td class="nowrap">${fmtDate(m.event_date)}</td>
      ${owners.length > 1 ? `<td>${esc(m.owner ? m.owner.full_name : '')}</td>` : ''}
      <td class="r nowrap"><b>${money(m.amount_requested)}</b></td>
      <td><span class="chip ${st[1]}">${esc(st[0])}</span>${m.claim ? `<br><a class="small" href="#/claim/${m.claim.id}">${esc(m.claim.ref_no)}</a>` : ''}</td>
      <td class="nowrap">
        <button class="btn ghost sm" type="button" data-pprint="${m.id}">พิมพ์</button>
        ${st[0] === 'รอใช้ตอนทำเบิก' ? `<button class="text-btn red" type="button" data-pcancel="${m.id}">ยกเลิก</button>` : ''}
      </td></tr>`;
  }).join('');

  $app.innerHTML = `
    <h1>Memo ล่วงหน้า</h1>
    <p class="muted small" style="margin-top:-8px">ทำ Memo ขอเกินวงเงินก่อนไปเลี้ยงรับรอง ได้เลข Memo ทันที พิมพ์ไปให้ผู้บริหารเซน ·
      ยอดใน Memo จะเพิ่มวงเงิน Entertain ของเดือนนั้นทันที · ตอนทำเบิกลูกค้าเดียวกันในเดือนนั้น ระบบจะผูก Memo ให้เอง ไม่ออก Memo ซ้ำ ·
      ไม่ได้ใช้ภายในเดือนนั้นจะหมดอายุเอง</p>

    <section class="panel">
      <h3 style="margin-top:0">สร้าง Memo ล่วงหน้า</h3>
      <div class="row">
        ${owners.length > 1 ? `<div><label for="pmOwner">ทำให้ <span class="req">*</span></label><select id="pmOwner">${ownerOpts}</select></div>` : ''}
        <div><label for="pmKind">ประเภท</label><select id="pmKind"><option value="ENTERTAIN">เลี้ยงรับรองลูกค้า</option><option value="GIFT">ของขวัญลูกค้า</option></select></div>
        <div><label for="pmCust">บริษัทลูกค้า <span class="req">*</span></label><input id="pmCust" list="pmCustList" autocomplete="off"><datalist id="pmCustList"></datalist></div>
        <div><label for="pmContact">ผู้ติดต่อ</label><input id="pmContact" list="pmContactList" autocomplete="off"><datalist id="pmContactList"></datalist></div>
        <div><label for="pmEvent">วันที่จะไปเลี้ยงรับรอง <span class="req">*</span></label><input id="pmEvent" type="date" min="${today}"></div>
        <div><label for="pmAmt">ยอดที่ขอเกินวงเงิน (บาท) <span class="req">*</span></label><input id="pmAmt" type="number" inputmode="decimal" step="any"></div>
        <div><label for="pmDate">วันที่ Memo</label><input id="pmDate" type="date" value="${today}"></div>
      </div>
      <div id="pmBudget" class="hint"></div>
      <label for="pmBg">1. Background <span class="req">*</span></label>
      <textarea id="pmBg" rows="4"></textarea>
      <div class="actions"><button class="btn" type="button" id="pmCreate">สร้าง Memo และออกเลข</button></div>
    </section>

    <h2>Memo ล่วงหน้าที่ทำไว้</h2>
    ${rows ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>เลขที่ / วันที่</th><th>ลูกค้า</th><th>วันเลี้ยง</th>${owners.length > 1 ? '<th>เจ้าของ</th>' : ''}<th class="r">ยอดที่ขอ</th><th>สถานะ</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : '<section class="panel"><div class="empty">ยังไม่มี Memo ล่วงหน้า</div></section>'}`;
  labelTables($app);

  const $ = (id) => document.getElementById(id);
  const ownerId = () => ($('pmOwner') ? $('pmOwner').value : S.profile.id);
  // ลูกค้า: รายชื่อจากฐานข้อมูลลูกค้า (ถ้ามี)
  let customers = [];
  loadCustomers().then((cs) => {
    customers = cs;
    $('pmCustList').innerHTML = [...new Set(cs.map((c) => c.company))].map((t) => `<option value="${esc(t)}"></option>`).join('');
  });
  const ck = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
  $('pmCust').addEventListener('change', () => {
    const pool = customers.filter((c) => ck(c.company) === ck($('pmCust').value));
    $('pmContactList').innerHTML = pool.map((c) => c.contact).filter(Boolean).map((t) => `<option value="${esc(t)}"></option>`).join('');
    if (pool.length === 1 && !$('pmContact').value) $('pmContact').value = pool[0].contact || '';
    if (!$('pmBg').value.trim() || $('pmBg').dataset.auto === '1') { $('pmBg').value = PRE_BG($('pmCust').value.trim()); $('pmBg').dataset.auto = '1'; }
  });
  $('pmBg').addEventListener('input', () => { $('pmBg').dataset.auto = '0'; });

  // วงเงินคงเหลือของเดือนที่จะไปเลี้ยง
  async function showBudget() {
    const ev = $('pmEvent').value;
    if (ev) $('pmDate').max = ev;
    const month = monthStart(ev || today);
    const { data: b } = await sb.rpc('budget_summary', { p_employee: ownerId(), p_month: month });
    const e = (b || []).find((x) => x.budget_type === 'ENTERTAIN');
    $('pmBudget').textContent = e ? `วงเงิน Entertain เดือน${monthLabel(month)}: เหลือ ${money(e.remaining)} บาท (วงเงิน ${money(Number(e.base_budget) + Number(e.memo_extra))} ใช้ไป ${money(e.used)})` : '';
  }
  $('pmEvent').addEventListener('change', showBudget);
  if ($('pmOwner')) $('pmOwner').addEventListener('change', showBudget);
  showBudget();

  $('pmCreate').addEventListener('click', async (e) => {
    const p = {
      p_employee: ownerId(), p_customer: $('pmCust').value.trim(), p_contact: $('pmContact').value.trim(),
      p_event_date: $('pmEvent').value || null, p_amount: num($('pmAmt').value), p_background: $('pmBg').value.trim(),
      p_kind: $('pmKind').value, p_memo_date: $('pmDate').value || null,
    };
    const miss = [];
    if (!p.p_customer) miss.push('บริษัทลูกค้า');
    if (!p.p_event_date) miss.push('วันที่จะไปเลี้ยง');
    if (!p.p_amount || p.p_amount <= 0) miss.push('ยอดที่ขอ');
    if (!p.p_background) miss.push('Background');
    if (miss.length) { toast('กรุณากรอก: ' + miss.join(', ')); return; }
    if (p.p_memo_date && p.p_memo_date > p.p_event_date) { toast('วันที่ Memo ต้องเป็นวันเดียวกับวันเลี้ยงหรือก่อนหน้า'); return; }
    e.target.disabled = true;
    const { data: id, error: err } = await sb.rpc('create_pre_memo', p);
    e.target.disabled = false;
    if (err) { toast(errMsg(err)); return; }
    toast('สร้าง Memo แล้ว');
    await viewPreMemos();
    const btn = document.querySelector(`[data-pprint="${id}"]`);
    if (btn) btn.click();
  });

  $app.querySelectorAll('[data-pprint]').forEach((b) => b.addEventListener('click', () => {
    const m = list.find((x) => x.id === b.dataset.pprint) || {};
    // ใช้ชื่อ SVP ที่โหลดไว้แล้ว (เปิดหน้าต่างพิมพ์ทันที ไม่ให้ถูกบล็อก pop-up)
    printMemo(m, { ...(m.owner || {}), svp: svpCache[m.employee_id] || null });
  }));
  $app.querySelectorAll('[data-pcancel]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('ยกเลิก Memo ล่วงหน้านี้? วงเงินที่เพิ่มไว้จะถูกคืน')) return;
    const { error: err } = await sb.rpc('cancel_pre_memo', { p_memo: b.dataset.pcancel });
    if (err) toast(errMsg(err)); else { toast('ยกเลิกแล้ว'); viewPreMemos(); }
  }));
}

// ---------------------------------------------------------------------
// ข้อมูลของฉัน + ลายเซ็น
// ---------------------------------------------------------------------
const SIG_BUCKET = 'signatures';
const sigPath = (uid) => `${uid}/signature.png`;
const ROLE_LABEL = { employee: 'พนักงาน', svp: 'SVP (ผู้อนุมัติ)', ceo: 'CEO', hr: 'HR', accounting: 'บัญชี', admin: 'Admin' };

// ทำพื้นขาวให้โปร่งใส + ตัดขอบว่าง แล้วคืนเป็น PNG
async function canvasToSignaturePng(src, removeWhite) {
  const cv = document.createElement('canvas');
  cv.width = src.width; cv.height = src.height;
  const ctx = cv.getContext('2d');
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, cv.width, cv.height);
  const px = img.data;
  let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
  for (let y = 0; y < cv.height; y++) {
    for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4;
      if (removeWhite) {
        const light = (px[i] + px[i + 1] + px[i + 2]) / 3;
        if (light > 185) px[i + 3] = 0;
        else { px[i] = Math.min(px[i], 40); px[i + 1] = Math.min(px[i + 1], 50); px[i + 2] = Math.min(px[i + 2], 110); px[i + 3] = 255; }
      }
      if (px[i + 3] > 20) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
  }
  if (maxX < 0) return null;   // ไม่มีเส้นลายเซ็น
  ctx.putImageData(img, 0, 0);
  const pad = 8;
  const w = Math.min(cv.width, maxX - minX + pad * 2);
  const h = Math.min(cv.height, maxY - minY + pad * 2);
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d').drawImage(cv, Math.max(0, minX - pad), Math.max(0, minY - pad), w, h, 0, 0, w, h);
  return new Promise((r) => out.toBlob(r, 'image/png'));
}

async function saveSignature(blob) {
  if (!blob) { toast('ไม่พบลายเซ็นในภาพ ลองใหม่อีกครั้ง'); return false; }
  const { error } = await sb.storage.from(SIG_BUCKET).upload(sigPath(S.profile.id), blob,
    { contentType: 'image/png', upsert: true, cacheControl: '0' });
  if (error) { toast('บันทึกลายเซ็นไม่สำเร็จ: ' + error.message); return false; }
  toast('บันทึกลายเซ็นแล้ว');
  return true;
}

async function viewMe() {
  const p = S.profile;
  $app.innerHTML = `<p class="muted center pad">กำลังโหลด…</p>`;
  const { data } = await sb.storage.from(SIG_BUCKET).createSignedUrl(sigPath(p.id), 600);
  const url = data && data.signedUrl;
  const lv = S.refs.levels[p.level_code];
  $app.innerHTML = `
    <h1>ข้อมูลของฉัน</h1>
    <section class="panel small">
      <div><b>${esc(p.full_name || '-')}</b> ${p.name_en ? `<span class="muted">(${esc(p.name_en)})</span>` : ''}</div>
      <div class="muted">รหัส ${esc(p.emp_code || '-')} · ${esc(p.position_title || '-')} · ${esc(lv ? lv.name : 'ยังไม่กำหนดระดับ')}</div>
      <div class="muted">สิทธิ์ในระบบ: ${esc(ROLE_LABEL[p.role] || p.role)}${p.is_fhr ? ' + SVP Finance & HR' : ''}</div>
      <p class="hint">ถ้าข้อมูลไม่ถูกต้อง แจ้ง admin ให้แก้ไข</p>
    </section>

    <h2>ลายเซ็น</h2>
    <section class="panel">
      <p class="hint" style="margin-top:0">ลายเซ็นจะถูกใส่ในเอกสารที่ดาวน์โหลด <b>เฉพาะขั้นที่คุณยื่นหรืออนุมัติในระบบแล้วเท่านั้น</b></p>
      <div class="sig-preview">${url ? `<img src="${esc(url)}" alt="ลายเซ็นปัจจุบัน">` : '<span class="muted">ยังไม่มีลายเซ็น</span>'}</div>

      <h3>วิธีที่ 1: เซ็นบนหน้าจอ</h3>
      <canvas id="pad" class="sig-pad" width="600" height="220" aria-label="ช่องเซ็นชื่อ"></canvas>
      <div class="actions">
        <button class="btn ghost" type="button" id="padClear">ล้าง</button>
        <button class="btn" type="button" id="padSave">บันทึกลายเซ็นนี้</button>
      </div>

      <h3>วิธีที่ 2: อัปโหลดรูปลายเซ็น</h3>
      <p class="hint">เซ็นบนกระดาษขาวด้วยปากกาสีเข้ม แล้วถ่ายรูปให้ชัด ระบบจะลบพื้นหลังขาวและตัดขอบให้อัตโนมัติ</p>
      <input id="sigFile" type="file" accept="image/*">
      <div class="actions">
        <button class="btn ghost" type="button" id="sigUpload">อัปโหลดรูปนี้</button>
        ${url ? '<button class="btn danger" type="button" id="sigDelete">ลบลายเซ็น</button>' : ''}
      </div>
    </section>`;

  // ช่องเซ็นบนหน้าจอ
  const pad = document.getElementById('pad');
  const ctx = pad.getContext('2d');
  ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#13235b';
  let drawing = false; let drawn = false;
  const pos = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
  pad.addEventListener('pointerdown', (e) => { drawing = true; drawn = true; pad.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); });
  pad.addEventListener('pointermove', (e) => { if (!drawing) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); });
  const stop = () => { drawing = false; };
  pad.addEventListener('pointerup', stop); pad.addEventListener('pointercancel', stop);
  document.getElementById('padClear').addEventListener('click', () => { ctx.clearRect(0, 0, pad.width, pad.height); drawn = false; });
  document.getElementById('padSave').addEventListener('click', async (e) => {
    if (!drawn) { toast('กรุณาเซ็นในช่องก่อน'); return; }
    e.target.disabled = true;
    if (await saveSignature(await canvasToSignaturePng(pad, false))) viewMe(); else e.target.disabled = false;
  });

  document.getElementById('sigUpload').addEventListener('click', async (e) => {
    const f = document.getElementById('sigFile').files[0];
    if (!f) { toast('เลือกรูปลายเซ็นก่อน'); return; }
    e.target.disabled = true;
    try {
      const bmp = await createImageBitmap(f);
      const scale = Math.min(1, 900 / bmp.width);
      const cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      if (await saveSignature(await canvasToSignaturePng(cv, true))) { viewMe(); return; }
    } catch (_) {
      toast('อ่านรูปนี้ไม่ได้ ลองใช้ไฟล์ JPG หรือ PNG');
    }
    e.target.disabled = false;
  });

  const del = document.getElementById('sigDelete');
  if (del) del.addEventListener('click', async () => {
    if (!confirm('ลบลายเซ็นของคุณ?')) return;
    const { error } = await sb.storage.from(SIG_BUCKET).remove([sigPath(p.id)]);
    if (error) toast(errMsg(error)); else { toast('ลบลายเซ็นแล้ว'); viewMe(); }
  });
}

init();
