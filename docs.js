// =====================================================================
// SINO ทำเบิกออนไลน์ — เอกสารสำหรับพิมพ์ / ดาวน์โหลด PDF
// หน้าตาตามแบบฟอร์มเดิมของบริษัท:
//   1) CHEQUE / CASH REQUISITION (ใบเบิกสรุปยอดเงินโอน)
//   2) บันทึกขออนุมัติเลี้ยงรับรอง (ต่อรายการ Entertain)
//   3) แบบขอเบิกเงินชดเชยกรณีนำรถยนต์ส่วนตัวมาใช้ปฏิบัติงาน (Ent-Gas)
//   4) ใบรับรองแทนใบเสร็จรับเงิน (รายการที่ใช้ใบรับรองแทน)
//   5) MEMORANDUM (ถ้ามี)
// ใช้ฟังก์ชันช่วยจาก app.js (esc, money, monthLabel, catOf, memoDocHTML)
// ลายเซ็น: ใส่ของพนักงานเมื่อยื่นแล้ว และของ SVP เมื่ออนุมัติในระบบแล้วเท่านั้น
// =====================================================================
'use strict';

// จำนวนเงินเป็นตัวอักษรไทย เช่น 1,250.50 -> หนึ่งพันสองร้อยห้าสิบบาทห้าสิบสตางค์
function bahtText(amount) {
  const D = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const P = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  const read = (x, prefixed) => {
    let out = '';
    if (x >= 1e6) { out += read(Math.floor(x / 1e6), false) + 'ล้าน'; x %= 1e6; prefixed = true; }
    const s = String(x);
    for (let i = 0; i < s.length; i++) {
      const d = +s[i]; const pos = s.length - i - 1;
      if (!d || (x === 0)) continue;
      if (pos === 1 && d === 1) out += 'สิบ';
      else if (pos === 1 && d === 2) out += 'ยี่สิบ';
      else if (pos === 0 && d === 1 && (s.length > 1 || prefixed)) out += 'เอ็ด';
      else out += D[d] + P[pos];
    }
    return out;
  };
  const [b, st] = (Math.round(Number(amount || 0) * 100) / 100).toFixed(2).split('.').map(Number);
  return (b ? read(b, false) : 'ศูนย์') + 'บาท' + (st ? read(st, false) + 'สตางค์' : 'ถ้วน');
}

const dmy = (iso) => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const bkkDate = (ts) => (ts ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(ts)) : '');

const LOGO_URL = () => new URL('sino-logo.png', location.href).href;
const DOC_FONTS = 'https://fonts.googleapis.com/css2?family=Sarabun:wght@300;400;600;700&family=Carlito:wght@400;700&display=swap';
const companyHead = () => `
  <div class="doc-letterhead">
    <img class="lh-logo" src="${LOGO_URL()}" alt="SINO Logistics Corporation">
    <div class="lh-text">
      <b>SINO Logistics Corporation Public Company Limited</b><br>
      1011 Supalai Grand Tower 7th Floor Unit 05, Rama 3 Road, Chongnonsee, Yannawa, Bangkok, 10120 Thailand<br>
      บริษัท ไซโน โลจิสติกส์ คอร์ปอเรชั่น จำกัด (มหาชน)<br>
      1011 อาคารศุภาลัยแกรนด์ ทาวเวอร์ ชั้น 7 ยูนิต 05 ถนนพระรามสาม แขวงช่องนนทรี เขตยานนาวา กทม. 10120
    </div>
  </div>`;

// เลข Ref ของระบบบนเอกสาร: ปิดไว้ช่วงทดลองใช้ (เปลี่ยนเป็น true เมื่อพร้อมให้บัญชีใช้อ้างอิง)
const SHOW_REF = false;
const refTag = (claim) => (SHOW_REF ? `<div class="doc-ref">Ref. ${esc(claim.ref_no)}</div>` : '');

const fill = (v, cls) => `<span class="fill ${cls || ''}">${esc(v ?? '') || '&nbsp;'}</span>`;
const sigImg = (url) => (url ? `<img class="sig-img" src="${esc(url)}" alt="">` : '');
const sigLine = (url, cls) => `<span class="fill ${cls || 'w40'} sigfill">${sigImg(url) || '&nbsp;'}</span>`;
const onlineMark = (ts) => (ts ? `<div class="online">✓ อนุมัติออนไลน์ ${esc(dmy(bkkDate(ts)))}</div>` : '');

// 1) ใบเบิกสรุปยอดเงินโอน
function docRequisition(D, items, budgets, sig) {
  const { claim, emp } = D;
  const total = items.reduce((t, it) => t + Number(it.amount_thb), 0);
  const ceo = total > 10000;                                   // ยอดรวมใบปะหน้าเกิน 10,000 → CEO เซน (เว้นช่องไว้)
  const welfare = items.some((it) => ['FITNESS', 'GLASSES'].includes(it.category_code));
  // วางตำแหน่งตามไฟล์ต้นฉบับ (หน่วย pt บน A4 595 × 842)
  const X = [34.2, 84.0, 307.5, 390.2, 403.0, 455.7, 508.7];   // เส้นแนวตั้งของตารางรายการ
  const SX = [34.2, 129.2, 265.0, 390.2, 508.7];               // เส้นแนวตั้งของตารางลงนาม
  const top = 154.2, headH = 17.8, rowH = 17.9;
  const nRows = Math.max(9, items.length);
  const tBottom = top + headH + rowH * nRows;
  const sHead = tBottom, sMid = sHead + 18, sBottom = sMid + 35.7;
  const t = (x, y, html, cls = '', w) => `<div class="ra ${cls}" style="left:${x}pt;top:${y}pt;${w != null ? `width:${w}pt;` : ''}">${html}</div>`;
  const vline = (x, y1, y2, cls = '') => `<div class="rv ${cls}" style="left:${x}pt;top:${y1}pt;height:${y2 - y1}pt;"></div>`;
  const hline = (x1, x2, y, cls = '') => `<div class="rh ${cls}" style="left:${x1}pt;top:${y}pt;width:${x2 - x1}pt;"></div>`;
  const under = (x1, x2, y, val, vx) => `<div class="ru" style="left:${x1}pt;top:${y}pt;width:${x2 - x1}pt;"></div>${val ? t(vx, y - 13.5, esc(val), 'val') : ''}`;
  const proj = claim.project || claimTitle(items);

  let html = '';
  html += t(0, 50.5, 'SINO LOGISTICS CORPORATION&nbsp; PUBLIC COMPANY LIMITED', 'b title', 616);
  html += t(0, 77.6, 'CHEQUE / CASH REQUISITION', 'b title', 590);
  html += t(355.4, 96.8, 'DATE', 'b') + under(379.1, 475.2, 107.6, dmy(bkkDate(claim.submitted_at)), 391);
  html += t(37, 114.7, 'PAY TO', 'b') + under(68.8, 217.6, 125.5, claim.pay_to || emp.full_name, 82);
  html += t(37, 132.6, 'PROJECT', 'b') + under(68.8, 216.3, 143.4, proj, 81.2);

  // ตารางรายการ
  html += hline(X[0], X[3], top, 'thick') + hline(X[4], X[6], top, 'thick');
  html += hline(X[0], X[3], top + headH, 'thick') + hline(X[4], X[6], top + headH, 'thick');
  for (let i = 1; i < nRows; i++) html += hline(X[0], X[3], top + headH + rowH * i) + hline(X[4], X[6], top + headH + rowH * i);
  html += hline(X[0], X[3], tBottom, 'thick') + hline(X[4], X[6], tBottom, 'thick');
  [X[0], X[3], X[4], X[6]].forEach((x) => { html += vline(x, top, tBottom, 'thick'); });
  [X[1], X[2], X[5]].forEach((x) => { html += vline(x, top, tBottom); });
  const hc = (x1, x2, label) => t(x1, top + 4.6, label, 'b th', x2 - x1);
  html += hc(X[0], X[1], 'ITEM') + hc(X[1], X[2], 'DESCRIPTION') + hc(X[2], X[3], 'AMOUNT (BAHT)') + hc(X[4], X[5], 'BUDGET') + hc(X[5], X[6], 'APPROVE');
  items.forEach((it, n) => {
    const y = top + headH + rowH * n + 3.6;
    const cat = catOf(it.category_code);
    const b = cat && cat.budget_type ? budgets[cat.budget_type] : null;
    html += t(52.9, y, String(n + 1), 'val');
    html += t(90.8, y, esc(it.description || (cat ? cat.name : '')), 'val clip', X[2] - 90.8 - 4);
    html += t(316.5, y, `THB ${money(it.amount_thb)}`, 'val');
    if (b != null) html += t(X[4] + 4, y, money(b), 'val r', X[5] - X[4] - 8);
  });

  // ตารางลงนาม
  html += hline(SX[0], SX[4], sHead, 'thick') + hline(SX[0], SX[4], sMid, 'thick') + hline(SX[0], SX[4], sBottom, 'thick');
  SX.forEach((x, i) => { html += vline(x, sHead, sBottom, i === 0 || i === SX.length - 1 ? 'thick' : ''); });
  const sc = (x1, x2, label) => t(x1, sHead + 4.6, label, 'b th', x2 - x1);
  html += sc(SX[0], SX[1], 'REQUEST BY / DATE') + sc(SX[1], SX[2], 'APPROVE BY /DATE') + sc(SX[2], SX[3], 'PAY BY /DATE') + sc(SX[3], SX[4], 'RECEIVE BY DATE');
  const sigBox = (x1, x2, url) => (url ? `<img class="rs" src="${esc(url)}" alt="" style="left:${x1 + 4}pt;top:${sMid + 2}pt;width:${x2 - x1 - 8}pt;height:${sBottom - sMid - 4}pt;">` : '');
  html += sigBox(SX[0], SX[1], sig.emp);
  if (!ceo) html += sigBox(SX[1], SX[2], sig.svp);
  if (welfare) html += t(SX[1], sBottom - 11, 'HR ....................', 'hr', SX[2] - SX[1] - 4);

  return `<section class="doc-page doc-req doc-abs"><div class="req-abs">${refTag(claim)}${html}</div></section>`;
}

// ผู้อนุมัติในบันทึกเลี้ยงรับรอง: เกิน 10,000 หรือเจ้าของเป็น SVP → CEO / ต่ำกว่านั้น → SVP ที่เลือกในใบเบิก
function entertainApprover(D, it) {
  const st = S.settings || {};
  let ceo = { name: 'นายนันท์มนัส วิทยศักดิ์พันธ์', name_en: 'Nanmanus Witthayasakpant', title: 'CEO' };
  let list = [];
  try { if (st.entertain_ceo) ceo = JSON.parse(st.entertain_ceo); } catch (_) { /* ใช้ค่าตั้งต้น */ }
  try { if (st.entertain_approvers) list = JSON.parse(st.entertain_approvers); } catch (_) { list = []; }
  const ownerIsSvp = D.emp.role === 'svp' || D.emp.level_code === 'SVP';
  let a = ceo;
  if (Number(it.amount_thb) <= 10000 && !ownerIsSvp) {
    a = list.find((x) => x.key === D.claim.entertain_approver) || list[0] || { name: '', title: '' };
  }
  // ลายเซ็นออนไลน์: เฉพาะเมื่อผู้อนุมัติที่พิมพ์ คือคนที่กดอนุมัติในระบบ
  const signedOnline = !!(D.claim.approved_at && a.name_en && a.name_en === D.claim.approved_name);
  return { name: a.name || '', title: a.title || '', signedOnline };
}

// 2) บันทึกขออนุมัติเลี้ยงรับรอง — วางตำแหน่งตามไฟล์ต้นฉบับ (หน่วย pt บนกระดาษ A4 595 × 842)
function docEntertain(D, it, sig) {
  const { claim, emp } = D;
  const d = it.details || {};
  const sub = bkkDate(claim.submitted_at);
  const [y, m, dd] = sub ? sub.split('-') : ['', '', ''];
  const ap = entertainApprover(D, it);
  const T = 0;     // ชดเชยระยะจากขอบบนของบรรทัดถึงตัวอักษร
  // ข้อความ ณ ตำแหน่ง x,y (pt)
  const t = (x, yy, html, cls = '', w) => `<div class="ea ${cls}" style="left:${x}pt;top:${yy - T}pt;${w ? `width:${w}pt;` : ''}">${html}</div>`;
  // เส้นจุดไข่ปลาจาก x1 ถึง x2 พร้อมค่าที่กรอก
  const f = (x1, x2, yy, val, cls = '') => `<div class="ef ${cls}" style="left:${x1}pt;top:${yy - T}pt;width:${x2 - x1}pt;"><span>${val ? esc(val) : '&nbsp;'}</span></div>`;
  const sigAt = (x1, x2, yy, url) => (url ? `<img class="es" src="${esc(url)}" alt="" style="left:${x1}pt;top:${yy - 26}pt;width:${x2 - x1}pt;">` : '');
  const box = (x, kind) => `<div class="eb" style="left:${x}pt;top:${318}pt;">${d.kind === kind ? 'x' : ''}</div>`;

  return `<section class="doc-page doc-ent"><div class="ent-abs">
    ${refTag(claim)}
    <img class="elogo" src="${LOGO_URL()}" alt="SINO Logistics Corporation" style="left:38.5pt;top:33pt;width:72.5pt;">
    ${t(135.9, 21.7, 'SINO Logistics Corporation Public Company Limited', 'lh b')}
    ${t(135.9, 38.0, '1011 Supalai Grand Tower 7<sup>th</sup> Floor Unit 05, Rama 3 Road, Chongnonsee, Yannawa, Bangkok, 10120 Thailand', 'lh')}
    ${t(135.9, 58.2, 'บริษัท ไซโน โลจิสติกส์ คอร์ปอเรชั่น จำกัด (มหาชน)', 'lh')}
    ${t(135.9, 76.2, '1011 อาคารศุภาลัยแกรนด์ ทาวเวอร์ ชั้น 7 ยูนิต 05 ถนนพระรามสาม แขวงช่องนนทรี เขตยานนาวา กทม. 10120', 'lh')}

    ${t(0, 121.5, 'บันทึกขออนุมัติเลี้ยงรับรอง', 'title', 610)}

    ${t(405.8, 155.2, 'วันที่')}
    ${f(426, 450, 155.2, dd, 'ctr')}${t(451, 155.2, '/')}
    ${f(456, 493, 155.2, m, 'ctr')}${t(494, 155.2, '/')}
    ${f(499, 538.8, 155.2, y, 'ctr')}

    ${t(72, 183.4, 'เรื่อง&nbsp; ขออนุมัติเงินค่าเลี้ยงรับรอง')}
    ${t(72, 211.5, 'เรียน&nbsp; กรรมการผู้จัดการ/กรรมการ')}

    ${t(72, 267.8, 'ด้วยข้าพเจ้า')}
    ${f(117, 288, 267.8, emp.name_en || emp.full_name)}
    ${t(291.4, 267.8, 'มีความประสงค์ขออนุมัติเงินค่าเลี้ยงรับรอง ดังรายละเอียดต่อไปนี้')}

    ${box(80, 'อาหารและเครื่องดื่ม')}${t(108, 320, 'ค่าอาหารและเครื่องดื่ม')}
    ${box(228, 'ที่พัก')}${t(252.1, 320, 'ค่าที่พัก')}
    ${box(336, 'อื่นๆ')}${t(360.1, 320, 'อื่นๆ')}
    ${f(380, 507, 320, it.category_code === 'GIFT' ? 'ค่าของขวัญลูกค้า' : '')}

    ${t(72, 348.2, 'ที่')}${f(81, 296, 348.2, d.venue)}
    ${t(297, 348.2, 'เพื่อรับรองคุณ')}${f(359, 519.5, 348.2, d.guest_name)}

    ${t(72, 368.2, 'บริษัท')}${f(97, 306, 368.2, d.guest_company)}
    ${t(307, 368.2, 'มาจาก')}${f(338, 519.5, 368.2, d.guest_from)}

    ${t(72, 388.3, 'ประเทศ')}${f(102, 283.3, 388.3, d.country)}
    ${t(287, 388.3, 'Ref. Job #')}${f(330, 451, 388.3, d.job_ref)}

    ${t(108, 416.4, 'วัตถุประสงค์ในการเลี้ยงรับรอง')}${f(221, 485.2, 416.4, d.purpose)}
    ${t(72, 444.5, 'ในวันที่')}${f(100, 182, 444.5, dmy(d.event_date))}
    ${t(108, 472.7, 'จึงเรียนมาเพื่อโปรดพิจารณาอนุมัติเงินค่าเลี้ยงรับรองจำนวน')}${f(354, 425.6, 472.7, money(it.amount_thb))}${t(428, 472.7, 'บาท')}

    ${t(271.5, 528.8, 'ลงชื่อ')}${f(294, 438, 528.8, '')}${sigAt(294, 438, 528.8, sig.emp)}${t(439, 528.8, 'ผู้ขออนุมัติ')}
    ${t(289.7, 559.8, '(')}${f(294, 464, 559.8, emp.name_en || emp.full_name, 'ctr')}${t(465, 559.8, ')')}
    ${t(271.5, 590.9, 'ตำแหน่ง')}${f(303, 482.1, 590.9, emp.title_en || emp.position_title, 'ctr')}

    <div class="eline" style="left:71pt;top:633pt;width:468pt;"></div>

    ${ap.signedOnline ? `<div class="ea eonline" style="left:294pt;top:651pt;">${onlineMark(claim.approved_at)}</div>` : ''}
    ${t(270.4, 671.9, 'ลงชื่อ')}${f(293, 446, 671.9, '')}${sigAt(293, 446, 671.9, ap.signedOnline ? sig.svp : null)}${t(447, 671.9, 'ผู้อนุมัติ')}
    ${t(285.2, 702.9, '(')}${f(290, 464, 702.9, ap.name, 'ctr')}${t(465, 702.9, ')')}
    ${t(270.4, 734.0, 'ตำแหน่ง')}${f(302, 483.4, 734.0, ap.title, 'ctr')}
  </div></section>`;
}

// 3) แบบขอเบิกเงินชดเชยกรณีนำรถยนต์ส่วนตัวมาใช้ปฏิบัติงาน (ตามแบบฟอร์ม Ent-Gas 2023)
const EN_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TH_MON_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const dMonYY = (iso) => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${+d}-${EN_MON[+m - 1]}-${y.slice(2)}`; };
const thb = (n) => (n || n === 0 ? `THB${money(n)}` : '');

function docGas(D, gasItems, sig) {
  const { claim, emp } = D;
  const st = S.settings || {};
  const trips = gasItems.flatMap((it) => (it.details && it.details.trips) || []);
  const plate = (gasItems.find((it) => it.details && it.details.car_plate) || { details: {} }).details.car_plate;
  const [cy, cm] = claim.claim_month.split('-').map(Number);
  const fuel = trips.reduce((s, t) => s + (num(t.fuel) || 0), 0);
  const km = trips.reduce((s, t) => s + (num(t.km) || 0), 0);
  const liters = (v) => { const n = num(v); return n == null ? '' : n.toFixed(3); };
  const rows = trips.map((t) => `<tr class="data"><td class="r">${esc(dMonYY(t.date))}</td><td class="c">${t.fuel ? thb(num(t.fuel)) : ''}</td>
    <td class="c">${esc(liters(t.liters))}</td><td>${esc(t.purpose || '')}</td><td class="c">${esc(t.out_from || '')}</td><td class="c">${esc(t.out_to || '')}</td>
    <td class="c">${esc(t.back_from || '')}</td><td class="c">${esc(t.back_to || '')}</td><td class="c">${esc(t.km || '')}</td></tr>`);
  while (rows.length < 20) rows.push('<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>');
  const sub = bkkDate(claim.submitted_at);
  const [sy, sm, sd] = sub ? sub.split('-') : ['', '', ''];
  return `<section class="doc-page doc-gas">
    ${refTag(claim)}
    <div class="gas-head">
      <img class="gas-logo" src="${LOGO_URL()}" alt="SINO Logistics Corporation">
      <div>SINO Logistics Corporation Public Company Limited<br>
        1011 Supalai Grand Tower 7th Floor Unit 05, Rama 3 Road, Chongnonsee, Yannawa, Bangkok, 10120 Thailand</div>
    </div>
    <p class="gas-title">แบบขอเบิกเงินชดเชยกรณีนำรถยนต์ส่วนตัวมาใช้ปฏิบัติงาน</p>
    <table class="gas-period"><tr>
      <th>งวดประจำเดือน</th><td>${esc(TH_MONTHS[cm - 1])}</td><th>ปี พ.ศ.</th><td>${cy + 543}</td>
      <th class="r">เลขทะเบียนรถ</th><td>${esc(plate || '')}</td></tr></table>
    <p class="b" style="margin:4px 0">เรียน&nbsp;&nbsp; ผู้บังคับบัญชา</p>
    <table class="gas-info">
      <tr><td>ชื่อ-สกุล : ${esc(emp.full_name || '')}</td><td>รหัสพนักงาน : ${esc(emp.emp_code || '')}</td><td>ตำแหน่ง : ${esc(emp.position_title || '')}</td></tr>
      <tr><td>ฝ่าย : ${esc(emp.department || '')}</td><td>แผนก : ${esc(emp.department || '')}</td><td>บริษัท : ${esc(emp.company || '')}</td></tr>
    </table>
    <p class="gas-intro">มีความประสงค์ ขอเบิกเงินชดเชย กรณีนำรถยนต์ส่วนตัวมาใช้ปฏิบัติงานตามรายละเอียด ดังนี้</p>
    <table class="gas-table">
      <colgroup><col style="width:8%"><col style="width:10%"><col style="width:7%"><col style="width:17%"><col style="width:11.5%"><col style="width:11.5%"><col style="width:11.5%"><col style="width:11.5%"><col style="width:12%"></colgroup>
      <tr><th rowspan="2">วัน เดือน ปี</th><th rowspan="2">ค่าน้ำมัน (บาท)</th><th rowspan="2">จำนวน (ลิตร)</th>
        <th rowspan="2">เพื่อปฏิบัติงาน (ระบุจังหวัด / บริษัท)</th><th colspan="2">เที่ยวไป (ระบุสถานที่)</th>
        <th colspan="2">เที่ยวกลับ (ระบุสถานที่)</th><th>ระยะทางรวม</th></tr>
      <tr><th>เริ่มต้น</th><th>สิ้นสุด</th><th>เริ่มต้น</th><th>สิ้นสุด</th><th>(กิโลเมตร)</th></tr>
      ${rows.join('')}
      <tr><td>Total</td><td class="c">${thb(fuel)}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="grey"><td colspan="8" class="c blue b">ระยะทางรวม (กิโลเมตร)</td><td class="r blue b">${km ? Math.round(km * 10) / 10 : ''}</td></tr>
      <tr><td colspan="8">หมายเหตุ :</td><td></td></tr>
      <tr><td colspan="8">&nbsp;</td><td></td></tr>
      <tr class="grey"><td colspan="8">&nbsp;</td><td></td></tr>
    </table>
    <table class="gas-foot"><tr>
      <td class="hr">
        <table class="hr-box">
          <tr><th colspan="4">สำหรับ HR Share Service</th></tr>
          <tr><td class="red">วันที่รับเอกสาร</td><td></td><td class="red">บันทึกเพิ่มเติม</td><td></td></tr>
        </table>
        <div class="red" style="margin-top:4px">หมายเหตุ :</div>
      </td>
      <td class="sigs">
        <table class="gas-sign">
          <tr><td class="lbl">พนักงานผู้ขอเบิก</td><td class="line">${sigImg(sig.emp)}</td></tr>
          <tr><td></td><td class="c">(....${esc(emp.full_name || '')}.......)</td></tr>
          <tr><td class="r">วันที่</td><td>.......${esc(sd ? String(+sd) : '')}........ / .........${esc(sm ? TH_MON_SHORT[+sm - 1] : '')}............ / .....${esc(sy)}.........</td></tr>
          <tr><td class="lbl" style="padding-top:12px">ผู้มีอำนาจอนุมัติ</td><td class="line"></td></tr>
          <tr><td class="red">(กรรมการผู้จัดการ)</td><td class="c">(......${esc(st.ceo_name_th || 'นันท์มนัส วิทยศักดิ์พันธ์')}.........)</td></tr>
          <tr><td class="r">วันที่</td><td>............... / ............ / ..............</td></tr>
        </table>
      </td></tr></table>
  </section>`;
}

// สรุปค่าใช้จ่ายเดินทางต่างประเทศ (แยกหมวดเป็นกลุ่มย่อย)
function docOverseas(D, items, sig) {
  const { claim, emp } = D;
  const groups = {};
  items.forEach((it) => { (groups[it.category_code] = groups[it.category_code] || []).push(it); });
  let grand = 0;
  const body = Object.entries(groups).map(([code, list]) => {
    const cat = catOf(code);
    const sub = list.reduce((t, it) => t + Number(it.amount_thb), 0);
    grand += sub;
    return `<tr class="grp"><td colspan="6"><b>${esc(cat ? cat.name : code)}</b></td></tr>`
      + list.map((it) => `<tr><td class="c">${esc(dmy(it.receipt_date))}</td><td>${esc(it.description)}</td>
        <td class="c">${esc(it.currency)}</td><td class="r">${it.amount_foreign != null ? money(it.amount_foreign) : ''}</td>
        <td class="r">${it.fx_rate != null ? esc(String(it.fx_rate)) : ''}${it.fx_source ? ` <small>(${esc(it.fx_source)})</small>` : ''}</td>
        <td class="r">${money(it.amount_thb)}</td></tr>`).join('')
      + `<tr><td colspan="5" class="r">รวม${esc(cat ? cat.name : code)}</td><td class="r b">${money(sub)}</td></tr>`;
  }).join('');
  return `<section class="doc-page doc-sub">
    ${refTag(claim)}
    ${companyHead()}
    <h2 class="c">สรุปค่าใช้จ่ายเดินทางต่างประเทศ</h2>
    <p>ชื่อ ${fill(emp.full_name, 'w30')}&emsp;ตำแหน่ง ${fill(emp.position_title, 'w20')}&emsp;เดือน ${fill(monthLabel(claim.claim_month), 'w15')}</p>
    <table class="grid">
      <colgroup><col style="width:13%"><col style="width:37%"><col style="width:9%"><col style="width:13%"><col style="width:13%"><col style="width:15%"></colgroup>
      <tr><th>วันที่</th><th>รายละเอียด</th><th>สกุลเงิน</th><th>ยอดเงิน</th><th>อัตราแลกเปลี่ยน</th><th>บาท</th></tr>
      ${body}
      <tr><td colspan="5" class="r b">รวมทั้งสิ้น</td><td class="r b">${money(grand)}</td></tr>
    </table>
    <p class="small">แนบบิลทุกใบ และ Memo ขออนุมัติเดินทางต่างประเทศ</p>
    <div class="sign-block">
      <p>ลงชื่อ ${sigLine(sig.emp)} ผู้เบิก</p><p class="paren">( ${fill(emp.full_name, 'w40')} )</p>
    </div>
  </section>`;
}

// 4) ใบรับรองแทนใบเสร็จรับเงิน
function docSubstitute(D, subItems, sig) {
  const { claim, emp } = D;
  const total = subItems.reduce((s, it) => s + Number(it.amount_thb), 0);
  const dates = subItems.map((it) => it.receipt_date).filter(Boolean).sort();
  const rows = subItems.map((it) => `<tr><td class="c">${esc(dmy(it.receipt_date))}</td><td>${esc(it.description)}</td>
    <td class="r">${money(it.amount_thb)}</td><td>${esc(it.receipt_no || '')}</td></tr>`);
  while (rows.length < 12) rows.push('<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>');
  return `<section class="doc-page doc-sub">
    ${refTag(claim)}
    ${companyHead()}
    <h2 class="c">ใบรับรองแทนใบเสร็จรับเงิน</h2>
    <p>ร้าน ${fill('', 'w60')} (ผู้ซื้อ/ผู้ให้บริการ)</p>
    <table class="grid">
      <colgroup><col style="width:16%"><col style="width:52%"><col style="width:16%"><col style="width:16%"></colgroup>
      <tr><th>วัน เดือน ปี</th><th>รายละเอียดรายจ่าย</th><th>จำนวนเงิน</th><th>หมายเหตุ</th></tr>
      ${rows.join('')}
    </table>
    <table class="sub-total"><tr><td class="words">(${esc(bahtText(total))})</td><td class="lbl">รวมทั้งสิ้น</td><td class="amt">${money(total)}</td></tr></table>
    <p>ข้าพเจ้า ${fill(emp.full_name, 'w30')} (ผู้เบิกจ่าย)&emsp;ตำแหน่ง ${fill(emp.position_title, 'w20')}</p>
    <p>ขอรับรองว่า รายจ่ายข้างต้นนี้ไม่อาจเรียกเก็บใบเสร็จรับเงินจากผู้รับได้ และข้าพเจ้าได้จ่ายไปในงานของทาง
      บริษัท โดยแท้ ตั้งแต่วันที่ ${fill(dmy(dates[0]), 'w15')} ถึงวันที่ ${fill(dmy(dates[dates.length - 1]), 'w15')}</p>
    <div class="sign-block">
      <p>ลงชื่อ ${sigLine(sig.emp)} (ผู้เบิกจ่าย)</p><p class="paren">( ${fill(emp.full_name, 'w40')} )</p>
      <p style="margin-top:24px">ลงชื่อ ${sigLine(sig.svp)} (ผู้อนุมัติ)</p><p class="paren">( ${fill(claim.approved_name, 'w40')} )</p>
    </div>
  </section>`;
}

// รวมเอกสารทั้งหมดของใบเบิก แล้วเปิดหน้าพิมพ์
async function openClaimDocs(D) {
  const w = window.open('', '_blank');   // เปิดก่อน await เพื่อไม่ให้ถูกบล็อก pop-up
  if (!w) { toast('เบราว์เซอร์บล็อกหน้าต่างใหม่ กรุณาอนุญาต pop-up'); return; }
  w.document.write('<p style="font-family:sans-serif;padding:24px">กำลังเตรียมเอกสาร…</p>');

  const budgets = {};
  if (D.emp.level_code) {
    const { data } = await sb.from('budget_rules').select('*').eq('level_code', D.emp.level_code);
    (data || []).forEach((b) => { budgets[b.budget_type] = Number(b.monthly_amount); });
  }
  // ลายเซ็น (ถ้ามี): พนักงานเมื่อยื่นแล้ว / SVP เมื่ออนุมัติแล้ว
  const sig = { emp: null, svp: null };
  const want = [];
  if (D.claim.submitted_at) want.push(['emp', `${D.claim.employee_id}/signature.png`]);
  if (D.claim.approved_at && D.claim.approved_by) want.push(['svp', `${D.claim.approved_by}/signature.png`]);
  if (want.length) {
    const { data } = await sb.storage.from('signatures').createSignedUrls(want.map((x) => x[1]), 900);
    (data || []).forEach((r, i) => { if (r && r.signedUrl && !r.error) sig[want[i][0]] = r.signedUrl; });
  }

  // จัดชุดเอกสาร: ใบปะหน้า + เอกสารคู่ใบปะหน้า → บันทึกเลี้ยงรับรองทีละรายการ + Memo → Ent-Gas + Memo
  const isEntSet = (it) => ['ENTERTAIN', 'GIFT'].includes(it.category_code)
    && !(it.is_overseas && !String((it.details || {}).job_ref || '').trim());
  const entItems = D.items.filter(isEntSet);
  const coverItems = D.items.filter((it) => !isEntSet(it));
  const needsSub = (it) => it.receipt_type === 'substitute'
    || (['ENTERTAIN', 'GIFT'].includes(it.category_code) && ['receipt', 'cash_bill'].includes(it.receipt_type));
  const memoPage = (m) => `<section class="doc-page">${memoDocHTML(m, D.emp, true, sig)}</section>`;
  const pages = [];

  if (coverItems.length) {
    pages.push(docRequisition(D, coverItems, budgets, sig));
    const ovs = coverItems.filter((it) => it.is_overseas);
    if (ovs.length) pages.push(docOverseas(D, ovs, sig));
    const subs = coverItems.filter(needsSub);
    if (subs.length) pages.push(docSubstitute(D, subs, sig));
    D.memos.filter((m) => m.memo_kind === 'EXPRESSWAY').forEach((m) => pages.push(memoPage(m)));
  }
  // Memo ล่วงหน้า: พิมพ์ต่อจากบันทึกเลี้ยงรับรองใบสุดท้ายของลูกค้ารายนั้น
  const ckey = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
  const lastOfCust = {};
  entItems.forEach((it) => { const k = ckey((it.details || {}).guest_company); if (k) lastOfCust[k] = it.id; });
  entItems.forEach((it) => {
    pages.push(docEntertain(D, it, sig));
    if (needsSub(it)) pages.push(docSubstitute(D, [it], sig));
    D.memos.filter((m) => m.is_pre && lastOfCust[ckey(m.customer)] === it.id).forEach((m) => pages.push(memoPage(m)));
    D.memos.filter((m) => m.item_id === it.id).forEach((m) => pages.push(memoPage(m)));
  });
  const gas = D.items.filter((it) => it.category_code === 'GAS');
  if (gas.length) {
    pages.push(docGas(D, gas, sig));
    D.memos.filter((m) => m.memo_kind === 'GAS').forEach((m) => pages.push(memoPage(m)));
  }
  // Memo อื่นที่ยังไม่ได้วาง (เช่น Memo รูปแบบเดิม)
  const placed = new Set(pages.join('').match(/No\. [^<]*/g) || []);
  D.memos.filter((m) => !['EXPRESSWAY', 'GAS'].includes(m.memo_kind) && !(m.item_id && entItems.some((it) => it.id === m.item_id)))
    .forEach((m) => { if (!placed.has(`No. ${m.memo_no}`)) pages.push(memoPage(m)); });

  const css = new URL('style.css?v=32', location.href).href;
  w.document.open();
  w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(D.claim.ref_no)}</title>
    <link href="${DOC_FONTS}" rel="stylesheet">
    <link rel="stylesheet" href="${css}"></head>
    <body class="print-page">
      <script>
        // ตรวจว่าเครื่องนี้มีฟอนต์ TH Sarabun New หรือไม่ (ใช้จัดบันทึกเลี้ยงรับรองให้ตรงต้นฉบับ)
        (function () {
          try {
            var c = document.createElement('canvas').getContext('2d');
            var t = 'ด้วยข้าพเจ้ามีความประสงค์ Sino 1011';
            c.font = '40px monospace'; var a = c.measureText(t).width;
            var found = ['"TH Sarabun New"', 'THSarabunNew', '"TH SarabunPSK"'].some(function (f) {
              c.font = '40px ' + f + ', monospace'; return c.measureText(t).width !== a;
            });
            if (found) document.body.classList.add('thsn');
          } catch (e) { /* ใช้ฟอนต์สำรอง */ }
        })();
      </script>
      <div class="print-bar">เอกสาร ${pages.length} หน้า · ส่งตัวจริงภายในวันที่ 2 ของเดือนถัดไป
        <button onclick="window.print()">พิมพ์ / บันทึก PDF</button></div>
      ${SHOW_REF ? `<div class="print-ref">Ref. ${esc(D.claim.ref_no)}</div>` : ''}
      ${pages.join('')}
    </body></html>`);
  w.document.close();
}
