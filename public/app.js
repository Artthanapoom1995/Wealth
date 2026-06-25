'use strict';
/* Wealth Dashboard — frontend. Reads from /api/dashboard, renders the charts,
   and drives a CRUD admin drawer backed by the REST API. */

const FONT = "'Anuphan',sans-serif";
const ACCENTS = { iris: ['#5B5BD6', '#3F3FB0'], ocean: ['#0EA5E9', '#0369A1'], emerald: ['#10B981', '#047857'], sunset: ['#F97316', '#C2410C'] };

const baht = (v) => (v == null ? '' : '฿' + Math.round(v).toLocaleString('en-US'));
const compact = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + ' ล.';
  if (a >= 1e3) return Math.round(v / 1e3) + 'k';
  return '' + Math.round(v);
};
const tsOf = (m) => { const [y, mo] = m.split('-'); return Date.UTC(+y, +mo - 1, 1); };
const pct1 = (v) => (v == null ? '—' : (v >= 0 ? '↑ ' : '↓ ') + Math.abs(v).toFixed(1) + '%');
const THMON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const asOfTh = (m) => { if (!m) return '—'; const [y, mo] = m.split('-'); return `ข้อมูล ณ ${THMON[+mo - 1]} ${y}`; };

const $ = (sel, root = document) => root.querySelector(sel);
const api = {
  async get(p) { const r = await fetch('/api' + p); if (!r.ok) throw new Error(await r.text()); return r.json(); },
  async send(method, p, body) {
    const r = await fetch('/api' + p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok && r.status !== 204) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    return r.status === 204 ? null : r.json();
  },
};

let charts = [];
let DATA = null;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------------------------------------------------------------------------
// Render dashboard
// ---------------------------------------------------------------------------
async function loadDashboard() {
  DATA = await api.get('/dashboard');
  renderHeaderAndKpis(DATA);
  renderGoals(DATA.goals);
  renderCharts(DATA);
}

function renderHeaderAndKpis(d) {
  const k = d.kpis;
  $('#owner-name').textContent = (k && k.ownerName) || d.meta.owner_name || 'พอร์ต';
  $('#chip-range').textContent = '📅 ' + (d.meta.range_label || '');
  $('#chip-ccy').textContent = '฿ ' + (d.meta.currency || 'THB');
  if (!k) return;

  $('#hero-net').textContent = baht(k.netWorth);
  $('#hero-assets').textContent = baht(k.assets);
  $('#hero-debt').textContent = baht(k.debt);
  $('#hero-proj').textContent = baht(k.projection);
  $('#hero-growth').textContent = k.annualGrowth == null ? '—' : `${pct1(k.annualGrowth)} ต่อปี`;
  $('#hero-asof').textContent = asOfTh(k.asOf);

  // Cumulative growth pill on the net-worth chart.
  const first = d.snapshots[0], cur = d.snapshots[d.nowIdx];
  if (first && cur) {
    const fn = first.cash + first.savings + first.investment + first.crypto - first.debt;
    const cn = cur.cash + cur.savings + cur.investment + cur.crypto - cur.debt;
    const g = fn ? ((cn - fn) / fn) * 100 : 0;
    $('#growth-pill').textContent = `${g >= 0 ? '+' : ''}${Math.round(g)}% สะสม`;
  }

  const c = k.changes;
  const cards = [
    { label: 'สินทรัพย์รวม', value: baht(k.assets), chg: c.assets, good: 'up' },
    { label: 'หนี้สินรวม', value: baht(k.debt), chg: c.debt, good: 'down' },
    { label: 'รายรับเฉลี่ย/เดือน', value: baht(k.incomeMo), chg: c.income, good: 'up' },
    { label: 'รายจ่ายเฉลี่ย/เดือน', value: baht(k.expenseMo), chg: c.expense, good: 'down' },
    { label: 'กระแสเงินสดสุทธิ/เดือน', value: baht(k.cashflowMo), chg: c.cashflow, good: 'up' },
    { label: 'อัตราการออม', value: Math.round(k.savingsRate) + '%', chg: c.savingsRatePoints, good: 'up', points: true },
  ];
  $('#kpis').innerHTML = cards.map((x) => {
    let badge = '';
    if (x.chg != null) {
      const positive = x.chg >= 0;
      const cls = (x.good === 'up' ? positive : !positive) ? 'up' : 'down';
      const arrow = positive ? '↑' : '↓';
      const txt = x.points ? `${Math.abs(x.chg).toFixed(1)} จุด` : `${Math.abs(x.chg).toFixed(1)}%`;
      badge = `<div class="badge ${cls}">${arrow} ${txt}</div>`;
    }
    return `<div class="card" style="border-radius:18px;padding:18px;box-shadow:0 1px 2px rgba(16,24,40,.04),0 10px 28px -16px rgba(16,24,40,.12)">
      <div style="font-size:13px;color:#8A93A2;font-weight:600">${x.label}</div>
      <div class="grotesk" style="font-size:25px;font-weight:700;color:#0F172A;letter-spacing:-.02em;margin-top:9px">${x.value}</div>
      ${badge}
    </div>`;
  }).join('');
}

function renderGoals(goals) {
  $('#goals').innerHTML = goals.map((g) => {
    const ratio = g.target > 0 ? Math.min(1, g.current / g.target) : 0;
    const p = Math.round(ratio * 100);
    const done = p >= 100;
    return `<div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:9px">
        <span style="font-weight:600;color:#0F172A;font-size:14.5px">${g.emoji} ${g.name}</span>
        <span class="grotesk" style="font-size:13px;color:#8A93A2">${baht(g.current)} <span style="color:#C2C8D0">/ ${baht(g.target)}</span></span>
      </div>
      <div style="height:12px;background:#F0F2F5;border-radius:999px;overflow:hidden"><div style="height:100%;width:${p}%;background:linear-gradient(90deg,${g.color},${g.color2});border-radius:999px"></div></div>
      <div style="text-align:right;font-size:12px;color:${g.color};font-weight:700;margin-top:5px">${p}%${done ? ' · สำเร็จ 🎉' : ''}</div>
    </div>`;
  }).join('');
}

function renderCharts(d) {
  charts.forEach((c) => { try { c.destroy(); } catch (e) {} });
  charts = [];
  if (!window.ApexCharts) { setTimeout(() => renderCharts(d), 120); return; }
  const A = window.ApexCharts;
  const ac = ACCENTS[d.meta.accent] || ACCENTS.iris;
  const proj = d.meta.show_projection !== '0';
  const snaps = d.snapshots;
  const nowIdx = d.nowIdx;
  const N = snaps.length;
  const end = proj ? N : nowIdx + 1;

  const ts = snaps.map((s) => tsOf(s.month));
  const col = (key) => snaps.map((s) => s[key]);
  const net = snaps.map((s) => s.cash + s.savings + s.investment + s.crypto - s.debt);
  const cut = (arr) => arr.slice(0, end);
  const tsC = cut(ts);

  const baseGrid = { borderColor: '#EEF0F4', strokeDashArray: 4, padding: { left: 6, right: 10 } };
  const baseChart = (t) => ({ type: t, height: '100%', width: '100%', fontFamily: FONT, foreColor: '#64748B', toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: true, speed: 500 }, parentHeightOffset: 0 });
  const dtX = { type: 'datetime', categories: tsC, tickAmount: 9, labels: { format: 'yyyy', style: { fontFamily: FONT, fontSize: '11px' } }, axisBorder: { show: false }, axisTicks: { show: false } };
  const projAnno = proj && N > nowIdx + 1 ? {
    xaxis: [
      { x: ts[nowIdx], x2: ts[N - 1], fillColor: '#64748B', opacity: 0.05, label: { text: 'คาดการณ์', position: 'top', orientation: 'horizontal', offsetY: -2, style: { color: '#94A3B8', background: 'transparent', fontFamily: FONT, fontSize: '11px', fontWeight: 700 } } },
      { x: ts[nowIdx], borderColor: '#94A3B8', strokeDashArray: 4, label: { text: 'วันนี้', style: { color: '#fff', background: '#475569', fontFamily: FONT, fontSize: '11px' } } },
    ],
  } : {};

  // 1) Net worth stacked area + net line
  const netA = net.map((v, i) => (i <= nowIdx ? v : null));
  const netP = net.map((v, i) => (i >= nowIdx ? v : null));
  charts.push(new A($('#chart-networth'), {
    chart: { ...baseChart('area'), stacked: true },
    series: [
      { name: 'เงินสด', type: 'area', data: cut(col('cash')) },
      { name: 'เงินออม', type: 'area', data: cut(col('savings')) },
      { name: 'การลงทุน', type: 'area', data: cut(col('investment')) },
      { name: 'คริปโต', type: 'area', data: cut(col('crypto')) },
      { name: 'มูลค่าสุทธิ', type: 'line', data: cut(netA) },
      { name: 'คาดการณ์', type: 'line', data: cut(netP) },
    ],
    colors: ['#38BDF8', '#F59E0B', ac[0], '#A855F7', '#0F172A', '#0F172A'],
    stroke: { width: [1, 1, 1, 1, 3, 3], dashArray: [0, 0, 0, 0, 0, 6], curve: 'smooth' },
    fill: { type: ['gradient', 'gradient', 'gradient', 'gradient', 'solid', 'solid'], gradient: { opacityFrom: 0.55, opacityTo: 0.1, shadeIntensity: 0.5 } },
    dataLabels: { enabled: false }, markers: { size: 0 }, grid: baseGrid,
    legend: { position: 'bottom', fontFamily: FONT, markers: { radius: 4 }, itemMargin: { horizontal: 9 } },
    xaxis: dtX,
    yaxis: { labels: { formatter: compact, style: { fontFamily: FONT, fontSize: '11px' } } },
    tooltip: { x: { format: 'MMM yyyy' }, y: { formatter: baht } },
    annotations: projAnno,
  }));

  // 2) Monthly net cashflow area
  const flow = col('net_flow');
  const fA = flow.map((v, i) => (i <= nowIdx ? v : null));
  const fP = flow.map((v, i) => (i >= nowIdx ? v : null));
  charts.push(new A($('#chart-trend'), {
    chart: baseChart('area'),
    series: [{ name: 'กระแสเงินสด', data: cut(fA) }, { name: 'คาดการณ์', data: cut(fP) }],
    colors: [ac[0], ac[0]],
    stroke: { width: [3, 3], dashArray: [0, 6], curve: 'smooth' },
    fill: { type: ['gradient', 'solid'], gradient: { opacityFrom: 0.45, opacityTo: 0.04 } },
    dataLabels: { enabled: false }, markers: { size: 0 }, grid: baseGrid, legend: { show: false },
    xaxis: dtX,
    yaxis: { labels: { formatter: compact, style: { fontFamily: FONT, fontSize: '11px' } } },
    tooltip: { x: { format: 'MMM yyyy' }, y: { formatter: baht } },
    annotations: projAnno,
  }));

  // 3) Yearly income vs expense + net line
  const years = d.yearly.map((y) => String(y.year));
  const income = d.yearly.map((y) => y.income);
  const expense = d.yearly.map((y) => y.expense);
  const netY = d.yearly.map((y) => y.income - y.expense);
  const curYear = snaps[nowIdx] ? snaps[nowIdx].month.slice(0, 4) : null;
  const yAnno = proj && curYear ? { xaxis: [{ x: (Number(curYear) + 0.5) + '', x2: years[years.length - 1], fillColor: '#64748B', opacity: 0.05, label: { text: 'คาดการณ์', position: 'top', style: { color: '#94A3B8', background: 'transparent', fontFamily: FONT, fontSize: '11px', fontWeight: 700 } } }] } : {};
  charts.push(new A($('#chart-incexp'), {
    chart: baseChart('bar'),
    series: [{ name: 'รายรับ', type: 'column', data: income }, { name: 'รายจ่าย', type: 'column', data: expense }, { name: 'เงินออมสุทธิ', type: 'line', data: netY }],
    colors: ['#10B981', '#F43F5E', ac[0]],
    plotOptions: { bar: { columnWidth: '58%', borderRadius: 5, borderRadiusApplication: 'end' } },
    stroke: { width: [0, 0, 3], curve: 'smooth' },
    markers: { size: [0, 0, 4], colors: [ac[0]], strokeColors: '#fff', strokeWidth: 2 },
    dataLabels: { enabled: false }, grid: baseGrid,
    legend: { position: 'bottom', fontFamily: FONT, markers: { radius: 4 }, itemMargin: { horizontal: 9 } },
    xaxis: { categories: years, labels: { style: { fontFamily: FONT, fontSize: '11px' } }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: { formatter: compact, style: { fontFamily: FONT, fontSize: '11px' } } },
    tooltip: { y: { formatter: baht } },
    annotations: yAnno,
  }));

  // 4) Allocation donut (current snapshot)
  const cur = snaps[nowIdx] || snaps[snaps.length - 1];
  const totalAssets = cur ? cur.cash + cur.savings + cur.investment + cur.crypto : 0;
  charts.push(new A($('#chart-alloc'), {
    chart: baseChart('donut'),
    series: cur ? [cur.cash, cur.savings, cur.investment, cur.crypto] : [],
    labels: ['เงินสด', 'เงินออม', 'การลงทุน', 'คริปโต'],
    colors: ['#38BDF8', '#F59E0B', ac[0], '#A855F7'],
    stroke: { width: 2, colors: ['#fff'] },
    dataLabels: { enabled: true, formatter: (v) => v.toFixed(0) + '%', style: { fontFamily: FONT, fontSize: '12px', fontWeight: 700 }, dropShadow: { enabled: false } },
    plotOptions: { pie: { donut: { size: '68%', labels: { show: true, total: { show: true, label: 'สินทรัพย์รวม', fontFamily: FONT, fontSize: '13px', color: '#8A93A2', formatter: () => compact(totalAssets).replace(/^/, '฿') }, value: { fontFamily: "'Space Grotesk','Anuphan',sans-serif", fontSize: '22px', fontWeight: 700, color: '#0F172A', formatter: (v) => baht(v) } } } } },
    legend: { position: 'bottom', fontFamily: FONT, markers: { radius: 4 }, itemMargin: { horizontal: 8 } },
    tooltip: { y: { formatter: baht } },
  }));

  // 5) Waterfall (budget breakdown)
  const cats = [], base = [], dec = [], inc = [];
  let running = 0;
  const incomeItems = d.budget.filter((b) => b.type === 'income');
  const expenseItems = d.budget.filter((b) => b.type === 'expense');
  const totalIncome = incomeItems.reduce((s, b) => s + b.amount, 0);
  // first bar: total income
  cats.push('รายรับ'); base.push(0); dec.push(0); inc.push(totalIncome); running = totalIncome;
  for (const b of expenseItems) {
    cats.push(b.category); running -= b.amount; base.push(running); dec.push(b.amount); inc.push(0);
  }
  cats.push('คงเหลือ'); base.push(0); dec.push(0); inc.push(running);
  charts.push(new A($('#chart-waterfall'), {
    chart: { ...baseChart('bar'), stacked: true },
    series: [{ name: 'base', data: base }, { name: 'จ่ายออก', data: dec }, { name: 'เข้า/คงเหลือ', data: inc }],
    colors: ['rgba(0,0,0,0)', '#F43F5E', '#10B981'],
    plotOptions: { bar: { columnWidth: '62%', borderRadius: 4, borderRadiusApplication: 'end' } },
    dataLabels: { enabled: true, enabledOnSeries: [1, 2], formatter: (v) => (v ? compact(v) : ''), style: { fontFamily: FONT, fontSize: '10.5px', fontWeight: 700, colors: ['#fff'] } },
    grid: baseGrid, legend: { show: false },
    xaxis: { categories: cats, labels: { rotate: -30, rotateAlways: true, style: { fontFamily: FONT, fontSize: '10.5px' } }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: { formatter: compact, style: { fontFamily: FONT, fontSize: '11px' } } },
    tooltip: { enabled: true, shared: false, y: { formatter: (v, o) => (o.seriesIndex === 0 ? '' : baht(v)) } },
  }));

  // 6) Candlestick
  const candleData = d.candles.map((c) => ({ x: tsOf(c.month), y: [c.open, c.high, c.low, c.close] }));
  charts.push(new A($('#chart-candle'), {
    chart: baseChart('candlestick'),
    series: [{ data: candleData }],
    plotOptions: { candlestick: { colors: { upward: '#10B981', downward: '#F43F5E' }, wick: { useFillColor: true } } },
    grid: baseGrid,
    xaxis: { type: 'datetime', labels: { format: 'MMM yy', style: { fontFamily: FONT, fontSize: '11px' } }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: { formatter: compact, style: { fontFamily: FONT, fontSize: '11px' } }, tooltip: { enabled: true } },
    tooltip: { x: { format: 'MMM yyyy' } },
  }));

  charts.forEach((c) => c.render());
}

// ---------------------------------------------------------------------------
// Admin drawer — generic editable grids per resource
// ---------------------------------------------------------------------------
const RESOURCES = {
  snapshots: {
    title: 'ภาพรวมรายเดือน', resource: 'snapshots',
    fields: [
      { key: 'month', label: 'เดือน', type: 'month' },
      { key: 'cash', label: 'เงินสด', type: 'number' },
      { key: 'savings', label: 'เงินออม', type: 'number' },
      { key: 'investment', label: 'การลงทุน', type: 'number' },
      { key: 'crypto', label: 'คริปโต', type: 'number' },
      { key: 'debt', label: 'หนี้สิน', type: 'number' },
      { key: 'net_flow', label: 'กระแสเงินสด', type: 'number' },
    ],
    blank: () => ({ month: '2026-07-01', cash: 0, savings: 0, investment: 0, crypto: 0, debt: 0, net_flow: 0 }),
  },
  yearly: {
    title: 'รายปี', resource: 'yearly',
    fields: [
      { key: 'year', label: 'ปี', type: 'int' },
      { key: 'income', label: 'รายรับทั้งปี', type: 'number' },
      { key: 'expense', label: 'รายจ่ายทั้งปี', type: 'number' },
    ],
    blank: () => ({ year: 2031, income: 0, expense: 0 }),
  },
  candles: {
    title: 'พอร์ตลงทุน (รายเดือน)', resource: 'candles',
    fields: [
      { key: 'month', label: 'เดือน', type: 'month' },
      { key: 'open', label: 'เปิด', type: 'number' },
      { key: 'high', label: 'สูงสุด', type: 'number' },
      { key: 'low', label: 'ต่ำสุด', type: 'number' },
      { key: 'close', label: 'ปิด', type: 'number' },
    ],
    blank: () => ({ month: '2026-07-01', open: 0, high: 0, low: 0, close: 0 }),
  },
  budget: {
    title: 'งบรายเดือน (Waterfall)', resource: 'budget',
    fields: [
      { key: 'sort', label: 'ลำดับ', type: 'int' },
      { key: 'category', label: 'หมวด', type: 'text' },
      { key: 'type', label: 'ประเภท', type: 'select', options: [['income', 'รายรับ'], ['expense', 'รายจ่าย']] },
      { key: 'amount', label: 'จำนวน', type: 'number' },
    ],
    blank: () => ({ sort: 99, category: 'หมวดใหม่', type: 'expense', amount: 0 }),
  },
  goals: {
    title: 'เป้าหมายการออม', resource: 'goals',
    fields: [
      { key: 'sort', label: 'ลำดับ', type: 'int' },
      { key: 'emoji', label: 'ไอคอน', type: 'text' },
      { key: 'name', label: 'ชื่อ', type: 'text' },
      { key: 'current', label: 'ปัจจุบัน', type: 'number' },
      { key: 'target', label: 'เป้าหมาย', type: 'number' },
      { key: 'color', label: 'สีเริ่ม', type: 'color' },
      { key: 'color2', label: 'สีจบ', type: 'color' },
    ],
    blank: () => ({ sort: 99, emoji: '🎯', name: 'เป้าหมายใหม่', current: 0, target: 100000, color: '#5B5BD6', color2: '#818CF8' }),
  },
};

let adminState = {}; // resource -> { rows: [...], deleted: Set }
let activeTab = 'snapshots';
let adminDirty = false;

function markDirty() {
  adminDirty = true;
  const btn = $('#save-all');
  if (btn && !btn.dataset.dirty) { btn.dataset.dirty = '1'; btn.textContent = '💾 บันทึก •'; }
}
function clearDirty() {
  adminDirty = false;
  const btn = $('#save-all');
  if (btn) { delete btn.dataset.dirty; btn.textContent = '💾 บันทึกทั้งหมด'; }
}
function closeAdmin() {
  if (adminDirty && !confirm('มีการแก้ไขที่ยังไม่ได้บันทึก ต้องการปิดและทิ้งการแก้ไขไหม?')) return;
  clearDirty();
  $('#admin').classList.remove('open');
}

const monthToInput = (m) => (m ? m.slice(0, 7) : '');           // 'YYYY-MM-01' -> 'YYYY-MM'
const inputToMonth = (v) => (v ? v + '-01' : '');               // 'YYYY-MM'   -> 'YYYY-MM-01'

async function openAdmin() {
  const ids = Object.keys(RESOURCES);
  const lists = await Promise.all(ids.map((id) => api.get('/' + RESOURCES[id].resource)));
  adminState = {};
  ids.forEach((id, i) => { adminState[id] = { rows: lists[i].map((r) => ({ ...r })), deleted: new Set() }; });
  adminState.meta = { rows: [DATA.meta ? { ...DATA.meta } : {}], deleted: new Set() };

  $('#tabs').innerHTML = ids.map((id) => `<div class="tab" data-tab="${id}">${RESOURCES[id].title}</div>`).join('') +
    `<div class="tab" data-tab="settings">ตั้งค่า</div>`;
  $('#tabs').querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { activeTab = t.dataset.tab; renderAdmin(); }));
  clearDirty();
  $('#admin').classList.add('open');
  renderAdmin();
}

function renderAdmin() {
  $('#tabs').querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === activeTab));
  const body = $('#admin-body');
  if (activeTab === 'settings') { body.innerHTML = ''; body.appendChild(renderSettings()); return; }

  const cfg = RESOURCES[activeTab];
  const st = adminState[activeTab];
  const wrap = document.createElement('div');
  wrap.className = 'card';
  wrap.style.cssText = 'padding:16px';

  const head = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <div class="section-title">${cfg.title}</div>
      <button class="btn btn-ghost btn-sm" id="add-row">+ เพิ่มแถว</button>
    </div>`;

  const ths = cfg.fields.map((f) => `<th>${f.label}</th>`).join('') + '<th></th>';
  const rowsHtml = st.rows.map((row, idx) => {
    const tds = cfg.fields.map((f) => `<td>${fieldInput(f, row[f.key], idx)}</td>`).join('');
    return `<tr data-idx="${idx}">${tds}<td><div class="row-actions"><button class="btn btn-danger btn-sm" data-del="${idx}">ลบ</button></div></td></tr>`;
  }).join('');

  wrap.innerHTML = head +
    `<div style="overflow:auto"><table class="grid"><thead><tr>${ths}</tr></thead><tbody>${rowsHtml}</tbody></table></div>
     <div class="muted" style="margin-top:10px">${st.rows.length} แถว · การเปลี่ยนแปลงจะถูกบันทึกเมื่อกด “บันทึกทั้งหมด”</div>`;

  body.innerHTML = '';
  body.appendChild(wrap);

  wrap.querySelector('#add-row').addEventListener('click', () => { st.rows.push(cfg.blank()); markDirty(); renderAdmin(); });
  wrap.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const i = +b.dataset.del; const row = st.rows[i];
    if (row && row.id && !confirm('ลบรายการนี้? (จะมีผลเมื่อกดบันทึก)')) return;
    if (row && row.id) st.deleted.add(row.id);
    st.rows.splice(i, 1); markDirty(); renderAdmin();
  }));
  wrap.querySelectorAll('[data-field]').forEach((el) => el.addEventListener('input', () => {
    const i = +el.dataset.idx, key = el.dataset.field, f = cfg.fields.find((x) => x.key === key);
    let v = el.value;
    if (f.type === 'month') v = inputToMonth(v);
    else if (f.type === 'number') v = v === '' ? 0 : Number(v);
    else if (f.type === 'int') v = v === '' ? 0 : parseInt(v, 10);
    st.rows[i][key] = v;
    markDirty();
  }));
}

function fieldInput(f, value, idx) {
  const common = `data-field="${f.key}" data-idx="${idx}"`;
  if (f.type === 'select') {
    return `<select ${common}>${f.options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  }
  if (f.type === 'color') {
    return `<input type="color" ${common} value="${value || '#5B5BD6'}" style="min-width:48px;padding:2px;height:34px">`;
  }
  if (f.type === 'month') {
    return `<input type="month" ${common} value="${monthToInput(value)}">`;
  }
  if (f.type === 'text') {
    return `<input type="text" ${common} value="${(value ?? '').toString().replace(/"/g, '&quot;')}">`;
  }
  // number / int
  return `<input type="number" step="any" ${common} value="${value ?? 0}">`;
}

function renderSettings() {
  const m = adminState.meta.rows[0];
  const wrap = document.createElement('div');
  wrap.className = 'card';
  wrap.style.cssText = 'padding:18px';
  wrap.innerHTML = `
    <div class="section-title" style="margin-bottom:14px">ตั้งค่าทั่วไป</div>
    <div class="field-row">
      <div class="field"><label>ชื่อพอร์ต</label><input id="m-owner" type="text" value="${(m.owner_name||'').replace(/"/g,'&quot;')}"></div>
      <div class="field"><label>ช่วงเวลา (ป้าย)</label><input id="m-range" type="text" value="${(m.range_label||'').replace(/"/g,'&quot;')}"></div>
      <div class="field"><label>สกุลเงิน</label><input id="m-ccy" type="text" value="${(m.currency||'THB').replace(/"/g,'&quot;')}"></div>
    </div>
    <div class="field-row" style="margin-top:14px">
      <div class="field"><label>เดือนปัจจุบัน (as of)</label><input id="m-asof" type="month" value="${monthToInput(m.as_of)}"></div>
      <div class="field"><label>โทนสี (accent)</label>
        <select id="m-accent">
          ${['iris','ocean','emerald','sunset'].map((a)=>`<option value="${a}" ${a===m.accent?'selected':''}>${a}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label>แสดงช่วงคาดการณ์</label>
        <select id="m-proj">
          <option value="1" ${m.show_projection!=='0'?'selected':''}>แสดง</option>
          <option value="0" ${m.show_projection==='0'?'selected':''}>ซ่อน</option>
        </select>
      </div>
    </div>
    <div class="muted" style="margin-top:14px">การตั้งค่าจะถูกบันทึกเมื่อกด “บันทึกทั้งหมด”</div>
  `;
  const sync = () => {
    Object.assign(m, {
      owner_name: $('#m-owner', wrap).value,
      range_label: $('#m-range', wrap).value,
      currency: $('#m-ccy', wrap).value,
      as_of: inputToMonth($('#m-asof', wrap).value),
      accent: $('#m-accent', wrap).value,
      show_projection: $('#m-proj', wrap).value,
    });
    markDirty();
  };
  wrap.querySelectorAll('input,select').forEach((el) => el.addEventListener('input', sync));
  return wrap;
}

async function saveAll() {
  const btn = $('#save-all');
  btn.disabled = true; btn.style.opacity = '.6'; btn.style.cursor = 'wait'; btn.textContent = '⏳ กำลังบันทึก…';
  try {
    for (const id of Object.keys(RESOURCES)) {
      const cfg = RESOURCES[id], st = adminState[id];
      for (const delId of st.deleted) await api.send('DELETE', `/${cfg.resource}/${delId}`);
      for (const row of st.rows) {
        const payload = {};
        for (const f of cfg.fields) payload[f.key] = row[f.key];
        if (row.id) await api.send('PUT', `/${cfg.resource}/${row.id}`, payload);
        else { const created = await api.send('POST', `/${cfg.resource}`, payload); row.id = created.id; }
      }
      st.deleted.clear();
    }
    await api.send('PUT', '/meta', adminState.meta.rows[0]);
    clearDirty();
    toast('บันทึกเรียบร้อย ✓');
    await loadDashboard();
  } catch (e) {
    toast('บันทึกไม่สำเร็จ: ' + e.message);
    console.error(e);
  } finally {
    btn.disabled = false; btn.style.opacity = ''; btn.style.cursor = '';
    btn.textContent = adminDirty ? '💾 บันทึก •' : '💾 บันทึกทั้งหมด';
  }
}

// ---------------------------------------------------------------------------
// Wire up
// ---------------------------------------------------------------------------
$('#open-admin').addEventListener('click', openAdmin);
$('#close-admin').addEventListener('click', closeAdmin);
$('#admin').addEventListener('click', (e) => { if (e.target.id === 'admin') closeAdmin(); });
$('#save-all').addEventListener('click', saveAll);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#admin').classList.contains('open')) closeAdmin(); });
window.addEventListener('beforeunload', (e) => { if (adminDirty) { e.preventDefault(); e.returnValue = ''; } });

// Boot: check session → (login if needed) → load dashboard. Manages the
// loading/error/login overlay and Render free-tier cold starts gracefully.
let AUTH = { authRequired: false, authed: true };

function showBoot(mode) { // 'loading' | 'error' | 'login'
  const el = $('#boot');
  el.style.display = 'flex';
  el.classList.remove('hide', 'error', 'login');
  if (mode === 'error') el.classList.add('error');
  else if (mode === 'login') el.classList.add('login');
}

async function boot() {
  showBoot('loading');
  $('#boot .msg').textContent = 'กำลังโหลดข้อมูล…';
  try {
    AUTH = await api.get('/session');
    if (AUTH.authRequired && !AUTH.authed) {
      showBoot('login');
      setTimeout(() => $('#login-pw').focus(), 60);
      return;
    }
    await loadDashboard();
    $('#logout-btn').style.display = AUTH.authRequired ? '' : 'none';
    $('#boot').classList.add('hide');
    setTimeout(() => { $('#boot').style.display = 'none'; }, 400);
  } catch (e) {
    console.error(e);
    $('#boot-err-msg').textContent = e.message || 'เซิร์ฟเวอร์ไม่ตอบสนอง';
    showBoot('error');
  }
}

async function doLogin(e) {
  if (e) e.preventDefault();
  const btn = $('#login-btn'), err = $('#login-err');
  err.textContent = '';
  btn.disabled = true; btn.style.opacity = '.6'; btn.textContent = 'กำลังเข้าสู่ระบบ…';
  try {
    await api.send('POST', '/login', { password: $('#login-pw').value });
    $('#login-pw').value = '';
    await boot();
  } catch (ex) {
    err.textContent = ex.message || 'เข้าสู่ระบบไม่สำเร็จ';
  } finally {
    btn.disabled = false; btn.style.opacity = ''; btn.textContent = 'เข้าสู่ระบบ';
  }
}

async function doLogout() {
  try { await api.send('POST', '/logout'); } catch (e) {}
  location.reload();
}

$('#boot-login').addEventListener('submit', doLogin);
$('#logout-btn').addEventListener('click', doLogout);
$('#boot-retry').addEventListener('click', boot);

boot();
