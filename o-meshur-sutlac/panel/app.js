/* Meşhur Sütlaç Yönetim uygulaması */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = n => `<svg class="ico"><use href="#i-${n}"/></svg>`;
const tl = n => n == null ? '' : Number(n).toLocaleString('tr-TR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₺';
const nb = s => esc(s).replace(/(\d) (g|kg)\b/g, '$1&nbsp;$2');
const num = n => Number(n || 0).toLocaleString('tr-TR');
const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const WD = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'], MON = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const dayLbl = d => { const x = new Date(d + 'T12:00:00Z'); return `${x.getUTCDate()} ${MON[x.getUTCMonth()]} ${WD[x.getUTCDay()]}`; };
const dt = ts => new Date(ts).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
const ST = { Paket: ['Sipariş alındı', 'Hazırlanıyor', 'Yolda', 'Teslim edildi'], 'Gel-al': ['Sipariş alındı', 'Hazırlanıyor', 'Hazır', 'Teslim edildi'] };

let TOKEN = ls.get('ms_token'), ME = null, view = 'ozet', BH = { configured: false };
const loadBH = async () => { try { BH = await api('/api/admin/bizimhesap'); } catch (e) {} return BH; };
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); };

async function api(path, opt = {}) {
  const h = { ...(opt.headers || {}) };
  if (TOKEN) h.Authorization = 'Bearer ' + TOKEN;
  if (opt.json !== undefined) { h['Content-Type'] = 'application/json'; opt.body = JSON.stringify(opt.json); }
  const r = await fetch(path, { ...opt, headers: h, cache: 'no-store' });
  if (r.status === 401 && TOKEN) { logout(); throw new Error('Oturum süresi doldu.'); }
  if (opt.raw) { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'İndirilemedi.'); return r; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Bir hata oluştu.');
  return j;
}
async function download(path, fallbackName) {
  try {
    const r = await api(path, { raw: true });
    const cd = r.headers.get('content-disposition') || ''; const m = /filename="([^"]+)"/.exec(cd);
    const blob = await r.blob(); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = m ? m[1] : fallbackName; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    toast('Excel dosyası indirildi');
  } catch (e) { toast(e.message); }
}

/* ---------- Giriş ---------- */
let setupMode = false;
async function showLogin() {
  $('#app').hidden = true; $('#login').hidden = false;
  try { setupMode = (await api('/api/auth/state')).needsSetup; } catch (e) { setupMode = false; }
  $('#lgTitle').textContent = setupMode ? 'İlk kurulum' : 'Yönetim Girişi';
  $('#lgSub').textContent = setupMode ? 'Uygulamanın kullanıcı adı ve şifresini belirleyin. Aynı bilgilerle birden fazla kişi, farklı cihazlardan aynı anda girebilir.' : 'Kullanıcı adınız ve şifrenizle giriş yapın.';
  $('#lgNameF').hidden = !setupMode; $('#lgBtn').textContent = setupMode ? 'Hesabı Oluştur' : 'Giriş Yap';
  $('#lgPass').autocomplete = setupMode ? 'new-password' : 'current-password';
  setTimeout(() => (setupMode ? $('#lgName') : $('#lgUser')).focus(), 50);
}
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); const btn = $('#lgBtn'), err = $('#lgErr'); err.textContent = ''; btn.disabled = true;
  try {
    const body = { username: $('#lgUser').value.trim(), password: $('#lgPass').value, name: $('#lgName').value.trim() };
    const r = await api(setupMode ? '/api/auth/setup' : '/api/auth/login', { method: 'POST', json: body });
    TOKEN = r.token; ls.set('ms_token', TOKEN); $('#lgPass').value = ''; start();
  } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
});
function logout() { TOKEN = null; ME = null; ls.set('ms_token', null); clearInterval(poll); try { es && es.close(); } catch (e) {} clearTimeout(esRetry); showLogin(); }
document.addEventListener('click', e => { if (e.target.closest('[data-logout]')) logout(); });

/* ---------- Menü ---------- */
const VIEWS = [['ozet', 'Özet', 'home'], ['siparisler', 'Siparişler', 'bag'], ['urunler', 'Ürünler', 'box'], ['musteriler', 'Müşteriler', 'users'], ['ayarlar', 'Ayarlar', 'gear']];
let openCount = 0, bhNewCount = 0;
function renderNav() {
  const b = k => k === 'siparisler' && openCount ? `<i>${openCount}</i>` : k === 'urunler' && bhNewCount ? `<i>${bhNewCount}</i>` : '';
  $('#nav').innerHTML = VIEWS.map(([k, t, i]) => `<button type="button" data-v="${k}" class="${k === view ? 'on' : ''}">${ico(i)}${t}${b(k)}</button>`).join('');
  $('#bnav').innerHTML = VIEWS.map(([k, t, i]) => `<button type="button" data-v="${k}" class="${k === view ? 'on' : ''}">${ico(i)}${t}${b(k)}</button>`).join('');
  $('#mTitle').textContent = (VIEWS.find(v => v[0] === view) || VIEWS[0])[1];
}
document.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) go(b.dataset.v); });
function go(v) { if (!VIEWS.some(x => x[0] === v)) v = 'ozet'; view = v; if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v); renderNav(); render(); scrollTo(0, 0); }
const main = () => $('#main');
const loading = () => { main().innerHTML = `<div class="empty"><span class="spin"></span></div>`; };
function render() { ({ ozet, siparisler, urunler, musteriler, ayarlar })[view](); }

/* ---------- Özet ---------- */
let period = 30;
async function ozet() {
  loading();
  let s; try { s = await api('/api/admin/stats?days=' + period); } catch (e) { main().innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (view !== 'ozet') return;
  const max = Math.max(1, ...s.series.map(x => x.visitors));
  const W = Math.max(300, Math.min(1100, main().clientWidth - 40)), H = 200, bw = W / s.series.length;
  const step = Math.max(1, Math.ceil(s.series.length / Math.floor(W / 64)));
  const bars = s.series.map((x, i) => { const h = Math.round((x.visitors / max) * (H - 30)); return `<rect class="bar" x="${(i * bw + bw * 0.15).toFixed(1)}" y="${H - 18 - h}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(h, x.visitors ? 2 : 0)}" rx="2"><title>${dayLbl(x.day)}: ${x.visitors} ziyaretçi, ${x.views} görüntüleme</title></rect>${i % step === 0 ? `<text x="${i ? (i * bw + bw / 2).toFixed(1) : 1}" y="${H - 4}" text-anchor="${i ? 'middle' : 'start'}">${dayLbl(x.day).split(' ').slice(0, 2).join(' ')}</text>` : ''}`; }).join('');
  const list = (arr, key) => { if (!arr.length) return `<div class="empty">Henüz veri yok.</div>`; const m = Math.max(...arr.map(x => x[key])); return `<div class="rows">${arr.map(x => `<div class="rowbar"><span class="t">${esc(x.name || 'Bilinmiyor')}${x.country && x.country !== 'Türkiye' ? ` <small style="color:var(--muted)">(${esc(x.country)})</small>` : ''}${x.region && x.region !== x.name ? ` <small style="color:var(--muted)">${esc(x.region)}</small>` : ''}</span><b>${num(x[key])}</b><span class="b"><i style="width:${Math.round(x[key] / m * 100)}%"></i></span></div>`).join('')}</div>`; };
  main().innerHTML = `
  <div class="top"><div><h1>Özet</h1><p class="sub">Site ziyaretleri ve siparişler</p></div>
   <div class="chips" id="per">${[[7, '7 gün'], [30, '30 gün'], [90, '90 gün']].map(([d, t]) => `<button type="button" data-p="${d}" class="${d === period ? 'on' : ''}">${t}</button>`).join('')}</div></div>
  <div class="kpis">
   <div class="kpi hl"><b>${num(s.today.visitors)}</b><span>Bugünkü ziyaretçi</span></div>
   <div class="kpi"><b>${num(s.totals.visitors)}</b><span>${period} günde ziyaretçi</span></div>
   <div class="kpi"><b>${num(s.totals.views)}</b><span>Sayfa görüntüleme</span></div>
   <div class="kpi"><b>${num(s.orders.count)}</b><span>${period} günde sipariş</span></div>
   <div class="kpi"><b>${tl(s.orders.revenue) || '0 ₺'}</b><span>${period} günde ciro</span></div>
   <div class="kpi"><b>${num(s.orders.open)}</b><span>Açık sipariş</span></div>
  </div>
  <div class="panel"><h2>Günlük ziyaretçi</h2><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Günlük ziyaretçi grafiği">${bars}</svg></div>
  <div class="grid2">
   <div class="panel"><h2>Hangi bölgeden girildi</h2>${list(s.regions, 'visitors')}</div>
   <div class="panel"><h2>Şehir / ilçe</h2>${list(s.cities, 'visitors')}</div>
   <div class="panel"><h2>Cihaz</h2>${list(s.devices, 'visitors')}</div>
   <div class="panel"><h2>Hangi siteden gelindi</h2>${list(s.refs, 'views')}</div>
  </div>`;
  $('#per').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { period = +b.dataset.p; ozet(); } };
}

/* ---------- Siparişler ---------- */
let of = { status: 'acik', type: '', q: '', from: '', to: '' }, orders = [];
const qs = () => new URLSearchParams(Object.entries(of).filter(([k, v]) => v)).toString();
async function siparisler() {
  main().innerHTML = `
  <div class="top"><div><h1>Siparişler</h1><p class="sub">Yeni siparişler sayfa yenilemeden anında burada görünür.</p></div>
   <div class="acts"><button class="btn gold" type="button" id="xAll">${ico('dl')}Listeyi Excel indir</button></div></div>
  <div class="filters">
   <div class="chips" id="fSt">${[['acik', 'Açık'], ['tamam', 'Teslim edilen'], ['iptal', 'İptal'], ['', 'Tümü']].map(([k, t]) => `<button type="button" data-s="${k}" class="${of.status === k ? 'on' : ''}">${t}</button>`).join('')}</div>
   <div class="chips" id="fTy">${[['Paket', 'Paket'], ['Gel-al', 'Gel-al']].map(([k, t]) => `<button type="button" data-t="${k}" class="${of.type === k ? 'on' : ''}">${t}</button>`).join('')}</div>
   <input type="search" id="fQ" placeholder="Sipariş no, ad, telefon, e-posta" value="${esc(of.q)}">
   <input type="date" id="fFrom" value="${of.from}" aria-label="Başlangıç tarihi">
   <input type="date" id="fTo" value="${of.to}" aria-label="Bitiş tarihi">
  </div>
  <div class="olist" id="olist"><div class="empty"><span class="spin"></span></div></div>`;
  $('#fSt').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { of.status = b.dataset.s; siparisler(); } };
  $('#fTy').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { of.type = of.type === b.dataset.t ? '' : b.dataset.t; siparisler(); } }; /* seçiliye tekrar basınca kalkar, ikisi birden görünür */
  let qt; $('#fQ').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { of.q = e.target.value.trim(); loadOrders(); }, 350); };
  $('#fFrom').onchange = e => { of.from = e.target.value; loadOrders(); };
  $('#fTo').onchange = e => { of.to = e.target.value; loadOrders(); };
  $('#xAll').onclick = () => download('/api/admin/orders/export.xlsx?' + qs(), 'siparisler.xlsx');
  loadOrders();
}
async function loadOrders() {
  try { orders = await api('/api/admin/orders?' + qs()); } catch (e) { $('#olist').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (view !== 'siparisler') return;
  const seen = +(ls.get('ms_seen') || 0);
  $('#olist').innerHTML = orders.length ? orders.map(o => `
   <article class="ord ${o.status === 0 && o.created > seen ? 'new' : ''}">
    <div>
     <h3>${esc(o.no)} <span class="badge ${o.type === 'Paket' ? 'p' : 'g'}">${o.type === 'Paket' ? 'Paket' : 'Gel-al'} · ${dayLbl(o.day)} ${esc(o.slot)}</span>${o.status === 0 ? '<span class="badge n">Yeni</span>' : ''}${o.status === 9 ? '<span class="badge x">İptal</span>' : ''}</h3>
     <p class="m">${dt(o.created)} · <b style="color:var(--ink)">${esc(o.name)}</b> · <a href="tel:${esc(o.tel)}">${esc(o.tel)}</a>${o.email ? ` · <a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : ''} · ${o.type === 'Paket' ? 'Kapıda' : 'Mağazada'} ${esc(o.pay.toLocaleLowerCase('tr'))}</p>
     ${o.type === 'Paket' ? `<p class="m">${esc(o.mah)}, ${esc(o.adr)}</p>` : ''}
     ${o.corp ? `<p class="m corp">${ico('store')}<span><b>Kurumsal fatura:</b> ${esc(o.corp_title)} · ${esc(o.tax_office)} V.D. · ${esc(o.tax_no)}<br>${esc(o.corp_addr)}</span></p>` : ''}
     <p class="it">${o.items.map(i => `${i.q} x ${nb(i.name)}`).join(', ')}</p>
     ${o.note ? `<p class="m">Not: ${esc(o.note)}</p>` : ''}
    </div>
    <div class="side2">
     <div class="tot">${o.total ? tl(o.total) : ''}</div>
     <select data-st="${esc(o.no)}" aria-label="Sipariş durumu">${ST[o.type].map((s, i) => `<option value="${i}" ${o.status === i ? 'selected' : ''}>${s}</option>`).join('')}<option value="9" ${o.status === 9 ? 'selected' : ''}>İptal</option></select>
     <button class="btn line sm" type="button" data-x="${esc(o.no)}">${ico('dl')}Excel indir</button>
     <button class="btn line sm" type="button" data-fis="${esc(o.no)}">${ico('print')}Fiş yazdır</button>
     ${o.hasContract ? `<button class="btn line sm" type="button" data-soz="${esc(o.no)}">Sözleşme</button>` : ''}
     ${bhLine(o)}
    </div>
   </article>`).join('') : `<div class="empty">Bu filtrede sipariş yok.</div>`;
  if (orders.length) ls.set('ms_seen', String(Math.max(seen, ...orders.map(o => o.created))));
}
/* ---------- Sipariş fişi (80 mm rulo) ---------- */
const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const tlf = n => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺';
function fisHTML(o) {
  const d = new Date(o.created), p2 = n => String(n).padStart(2, '0');
  const tarih = `${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()}`, saat = `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  const td = new Date(o.day + 'T12:00:00Z'), teslim = `${p2(td.getUTCDate())}.${p2(td.getUTCMonth() + 1)}.${td.getUTCFullYear()} ${DAYS[td.getUTCDay()]}, ${o.type === 'Paket' ? o.slot : 'saat ' + o.slot}`;
  const pay = (o.type === 'Paket' ? 'Kapıda ' : 'Mağazada ') + String(o.pay || '').toLocaleLowerCase('tr');
  const lines = o.items.map(i => `<tr><td>${i.q} x ${esc(i.name)}</td><td class="r">${i.price != null ? tlf(i.price * i.q) : ''}</td></tr>${i.old && i.price != null ? `<tr><td class="s">▼ İndirim (${Math.round((1 - i.price / i.old) * 100)}%)</td><td class="r s">-${tlf((i.old - i.price) * i.q)}</td></tr>` : ''}`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(o.no)}</title><style>
@page{size:80mm auto;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}
body{width:72mm;margin:0 auto;padding:2mm 1mm 8mm;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;line-height:1.38;color:#000}
.logo{display:block;width:30mm;margin:0 auto 2mm}.box{border:1.5px dashed #000;text-align:center;font-weight:800;font-size:15px;letter-spacing:.4px;padding:1mm 2mm;margin:0 0 2mm}
.hr{border-top:1.5px dashed #000;margin:2mm 0}b{font-weight:800}.big{font-size:17px;font-weight:800}
table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:.5mm 0;font-weight:700}td.r{text-align:right;white-space:nowrap;padding-left:2mm}.s{font-weight:700;font-size:12px}
.tot{text-align:right;font-size:16px;font-weight:800}.c{text-align:center}.ft{font-size:11.5px;text-align:center;margin-top:1mm}
</style></head><body>
<img class="logo" src="${location.origin}/panel/fis-logo.png" alt="">
<div class="box">WEB SİTESİ SİPARİŞİ</div>
<div class="big">${esc(o.no)}</div>
<div>Teslimat türü: <b>${o.type === 'Paket' ? 'Paket servis, adrese teslim' : 'Gel-al, mağazadan teslim'}</b></div>
<div>Teslim: <b>${esc(teslim)}</b></div>
<div>Tarih: ${tarih}</div><div>Saat: ${saat}</div>
<div class="hr"></div>
<div>Müşteri: <b>${esc(o.name)}</b></div>
${o.corp ? `<div>Firma: <b>${esc(o.corp_title)}</b></div><div>Vergi: <b>${esc(o.tax_office)} V.D. ${esc(o.tax_no)}</b></div>` : ''}
<div>Telefon: <b>${esc(o.tel)}</b></div>
${o.type === 'Paket' ? `<div>Adres: <b>${esc(o.mah)}, ${esc(o.adr)}</b></div>` : ''}
<div class="hr"></div>
<table><tr><td>Ürün</td><td class="r">Tutar</td></tr></table><div class="hr" style="margin:1mm 0"></div>
<table>${lines}</table>
<div class="hr"></div>
${o.total != null ? `<div class="tot">Toplam: ${tlf(o.total)}</div>` : ''}
<div class="tot" style="font-size:14px">Ödeme: ${esc(pay)}</div>
${o.note ? `<div class="hr"></div><div>Müşteri notu: <b>${esc(o.note)}</b></div>` : ''}
<div class="hr"></div>
<div class="ft">O Meşhur Sütlaç · 0532 152 41 37<br>Sipariş fişidir. Mali değeri yoktur, fatura yerine geçmez.<br>Afiyet olsun</div>
</body></html>`;
}
let printQ = Promise.resolve();
function printFis(o) {
  printQ = printQ.then(() => new Promise(done => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;left:-10000px;top:0;width:80mm;height:400px;border:0';
    f.onload = () => {
      const w = f.contentWindow, img = w.document.querySelector('img');
      const go = () => { try { w.focus(); w.print(); } catch (e) {} setTimeout(() => { f.remove(); done(); }, 2500); };
      img && !img.complete ? (img.onload = img.onerror = go) : go();
    };
    f.srcdoc = fisHTML(o); document.body.appendChild(f);
  }));
  return printQ;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-fis]'); if (!b) return;
  if (!apOn()) { /* bu cihaz fiş bilgisayarı değil: dükkândaki yazıcıya gönder */
    try { await api(`/api/admin/orders/${encodeURIComponent(b.dataset.fis)}/yazdir`, { method: 'POST' }); toast('Fiş dükkândaki yazıcıya gönderildi'); return; }
    catch (x) { if (!/açık değil/.test(x.message)) { toast(x.message); return; } toast('Dükkândaki fiş bilgisayarı kapalı, bu cihazdan yazdırılıyor'); }
  }
  const o = orders.find(x => x.no === b.dataset.fis) || await api('/api/admin/orders/' + encodeURIComponent(b.dataset.fis)).catch(() => null);
  if (o) printFis(o);
});
/* Otomatik fiş: yalnızca bu ayarın açık olduğu cihaz basar, aynı sipariş iki kez basılmaz */
const apOn = () => ls.get('ms_autoprint') === '1';
let apBusy = false;
async function autoPrint() {
  if (!apOn() || apBusy || !TOKEN) return; apBusy = true;
  try {
    const since = +(ls.get('ms_ap_since') || Date.now()), done = new Set(JSON.parse(ls.get('ms_ap_done') || '[]'));
    const list = (await api('/api/admin/orders?status=acik')).filter(o => o.created >= since && !done.has(o.no)).sort((a, b) => a.created - b.created);
    for (const o of list) { done.add(o.no); ls.set('ms_ap_done', JSON.stringify([...done].slice(-300))); await printFis(o); }
  } catch (e) {} finally { apBusy = false; }
}

/* Muhasebe (BizimHesap) durumu */
function bhLine(o) {
  const st = o.bh_status || '';
  if (st === 'gonderildi') return `<div class="bhs ok">${ico('check')}<span>BizimHesap'a işlendi${o.bh_url ? ` · <a href="${esc(o.bh_url)}" target="_blank" rel="noopener">Belgeyi gör</a>` : ''}</span></div>${o.status === 9 ? `<button class="btn red sm" type="button" data-bhc="${esc(o.no)}">BizimHesap'ta iptal et</button>` : ''}`;
  if (st === 'iptal') return `<div class="bhs">BizimHesap'ta iptal edildi</div>`;
  if (st === 'bekliyor') return `<div class="bhs wait"><span class="spin s"></span><span>BizimHesap'a gönderiliyor${o.bh_err ? `<small>${esc(o.bh_err)}</small>` : ''}</span></div>`;
  if (st === 'hata' || st === 'belirsiz') return `<div class="bhs bad"><span>Muhasebeye gitmedi<small>${esc(o.bh_err)}</small></span></div><button class="btn line sm" type="button" data-bh="${esc(o.no)}" data-w="${st === 'belirsiz' ? 1 : ''}">Tekrar gönder</button>`;
  return BH.configured && o.status !== 9 ? `<button class="btn line sm" type="button" data-bh="${esc(o.no)}">BizimHesap'a gönder</button>` : '';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-bh]'), c = e.target.closest('[data-bhc]'); if (!b && !c) return;
  const el = b || c;
  if ((c || el.dataset.w) && !el.dataset.sure) { el.dataset.sure = '1'; el.textContent = c ? 'Emin misiniz? Tekrar basın' : 'BizimHesap\'ta yoksa tekrar basın'; return; }
  el.disabled = true; el.textContent = 'Bekleyin…';
  try {
    const o = await api(`/api/admin/orders/${encodeURIComponent(el.dataset.bh || el.dataset.bhc)}/${c ? 'bizimhesap-iptal' : 'bizimhesap'}`, { method: 'POST' });
    toast(c ? 'BizimHesap\'ta iptal edildi' : o.bh_status === 'gonderildi' ? 'BizimHesap\'a işlendi' : 'Gönderilemedi: ' + (o.bh_err || ''));
  } catch (x) { toast(x.message); }
  loadOrders();
});
document.addEventListener('change', async e => {
  const s = e.target.closest('[data-st]'); if (!s) return;
  try { const o = await api('/api/admin/orders/' + encodeURIComponent(s.dataset.st), { method: 'PATCH', json: { status: +s.value } }); toast(`${o.no}: ${o.statusName}`); refreshCount(); loadOrders(); } catch (x) { toast(x.message); }
});
document.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b) download(`/api/admin/orders/${encodeURIComponent(b.dataset.x)}/export.xlsx`, `siparis-${b.dataset.x}.xlsx`); });

/* Yeni sipariş takibi: canlı bağlantı + yedek olarak 30 sn'de bir kontrol */
let poll, lastNew = null, es = null, esRetry;
function live() {
  if (!TOKEN || !('EventSource' in window)) return;
  try { es && es.close(); } catch (e) {}
  api('/api/admin/events/ticket', { method: 'POST' }).then(r => liveOpen(r.ticket)).catch(() => { clearTimeout(esRetry); esRetry = setTimeout(live, 15000); });
}
function liveOpen(ticket) {
  try { es && es.close(); } catch (e) {}
  es = new EventSource('/api/admin/events?ticket=' + encodeURIComponent(ticket) + (apOn() ? '&printer=1' : ''));
  es.addEventListener('print', async e => { const d = JSON.parse(e.data); try { printFis(await api('/api/admin/orders/' + encodeURIComponent(d.no))); toast(`${d.no} fişi yazdırılıyor`); } catch (x) {} });
  es.addEventListener('order', e => { const d = JSON.parse(e.data); newOrder(d); });
  es.addEventListener('status', () => { refreshCount(true); if (view === 'siparisler') loadOrders(); });
  es.addEventListener('bh', () => { if (view === 'siparisler') loadOrders(); });
  es.addEventListener('bhnew', e => { const d = JSON.parse(e.data); toast(d.n > 1 ? `BizimHesap'ta ${d.n} yeni ürün var. Ürünler bölümünden siteye ekleyebilirsiniz.` : `BizimHesap'ta yeni ürün: ${d.title}. Ürünler bölümünden siteye ekleyebilirsiniz.`); refreshCount(true); if (view === 'urunler') urunler(); });
  es.onerror = () => { es.close(); clearTimeout(esRetry); esRetry = setTimeout(live, 5000); };
}
function newOrder(d) {
  toast(`Yeni sipariş: ${d.no}${d.name ? ' · ' + d.name : ''}`); beep();
  if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.showNotification('Yeni sipariş geldi', { body: `${d.no} · ${d.name || ''}${d.total ? ' · ' + tl(d.total) : ''}`, icon: '/panel/icon-192.png', tag: d.no, renotify: true })).catch(() => {});
  if (view === 'siparisler') loadOrders(); else if (view === 'ozet') ozet();
  refreshCount(true); autoPrint();
}
/* Sesli uyarı: tarayıcılar sesi ilk dokunuştan sonra açar, bu yüzden ilk dokunuşta ses kanalını açık tutuyoruz */
let actx = null;
const soundOn = () => ls.get('ms_sound') !== '0';
function unlockAudio() {
  try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state !== 'running') actx.resume().then(soundUI).catch(() => {}); else soundUI(); } catch (e) {}
}
['pointerdown', 'touchstart', 'keydown'].forEach(ev => addEventListener(ev, unlockAudio, { passive: true }));
const audioReady = () => !!actx && actx.state === 'running';
function soundUI() { const b = $('#soundBar'); if (b) b.hidden = !soundOn() || audioReady() || !ME; }
function beep(force) {
  if (!soundOn() && !force) return;
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state !== 'running') actx.resume();
    const t0 = actx.currentTime + 0.05;
    [0, 1].forEach(rep => [[784, 0], [988, 0.16], [1319, 0.32]].forEach(([f, d]) => {
      const t = t0 + rep * 0.9 + d, o = actx.createOscillator(), o2 = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f; o2.type = 'triangle'; o2.frequency.value = f * 2;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      o.connect(g); o2.connect(g); g.connect(actx.destination); o.start(t); o2.start(t); o.stop(t + 0.6); o2.stop(t + 0.6);
    }));
  } catch (e) {}
  if (navigator.vibrate) try { navigator.vibrate([200, 100, 200]); } catch (e) {}
}
async function refreshCount(silent) {
  try {
    const s = await api('/api/admin/stats?days=1');
    openCount = s.orders.open;
    if (!silent && lastNew !== null && s.orders.newCount > lastNew) {
      const n = s.orders.newCount - lastNew; toast(`${n} yeni sipariş geldi`); beep();
      if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.showNotification('Yeni sipariş', { body: `${n} yeni sipariş geldi`, icon: '/panel/icon-192.png', tag: 'siparis' })).catch(() => {});
      if (view === 'siparisler') loadOrders();
    }
    lastNew = s.orders.newCount;
    if (BH.configured) { try { bhNewCount = (await api('/api/admin/bizimhesap/yeni')).yeni.length; } catch (e) {} }
    renderNav(); autoPrint();
  } catch (e) {}
}

/* ---------- Ürünler ---------- */
let prods = [];
let BHN = { yeni: [], diger: [] };
/* BizimHesap adını okunur hale getirir: "MENEKŞE 200 GR ÇÖMLEK YOĞURT" → "Menekşe 200 g Çömlek Yoğurt" */
const niceName = t => String(t || '').replace(/^[^0-9A-Za-zÇĞİÖŞÜçğıöşü]+/, '').replace(/[*]+/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr').split(' ').map(w => /^(gr|g)$/.test(w) ? 'g' : /^(kg|ml|lt|l)$/.test(w) ? w : w ? w[0].toLocaleUpperCase('tr') + w.slice(1) : w).join(' ');
const bhCard = (x, isNew) => `<article class="pc bhn"><div class="in"><b>${esc(x.title)}</b><span class="m" style="color:var(--muted);font-size:13px">${x.code ? `Kod: ${esc(x.code)} · ` : ''}${esc(x.unit || '')}${x.price != null ? ` · BizimHesap fiyatı: ${tl(x.price)}` : ''}</span><div class="row"><button class="btn sm gold" type="button" data-bha="${esc(x.id)}">Siteye ekle</button>${isNew ? `<button class="btn sm" type="button" data-bhg="${esc(x.id)}">Gösterme</button>` : ''}</div></div></article>`;
function renderBhNew() {
  const el = $('#bhNew'); if (!el) return;
  const { yeni, diger } = BHN;
  el.innerHTML = (yeni.length ? `<div class="panel" style="margin-bottom:14px;border-color:var(--gold)"><h2 style="margin:0 0 4px">BizimHesap'tan yeni ürünler <span class="badge n">${yeni.length}</span></h2><p class="sub" style="margin:0 0 12px">BizimHesap'a eklenen ürünler buraya kendiliğinden gelir. "Siteye ekle"ye basıp fiyat, görsel ve etiket bilgisini girin; kaydedince sitede satışa çıkar.</p><div class="pgrid">${yeni.map(x => bhCard(x, true)).join('')}</div></div>` : '')
    + (diger.length ? `<details class="panel" style="margin-bottom:14px"><summary style="cursor:pointer;font-weight:700">BizimHesap'taki diğer ürünler (${diger.length}) <span class="hint">sitede satılmıyor</span></summary><div class="pgrid" style="margin-top:12px">${diger.map(x => bhCard(x, false)).join('')}</div></details>` : '');
}
async function urunler() {
  main().innerHTML = `<div class="top"><div><h1>Ürünler</h1><p class="sub">Değişiklikler sitede hemen görünür.</p></div><div class="acts"><button class="btn gold" type="button" id="pNew">${ico('plus')}Yeni ürün</button></div></div><div id="bhNew"></div><div class="pgrid" id="pgrid"><div class="empty"><span class="spin"></span></div></div>`;
  $('#pNew').onclick = () => editProduct(null);
  try { [prods] = await Promise.all([api('/api/admin/products'), BH.configured ? Promise.resolve() : loadBH()]); } catch (e) { $('#pgrid').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (view !== 'urunler') return;
  if (BH.configured) api('/api/admin/bizimhesap/yeni?tara=1').then(r => { BHN = r; bhNewCount = r.yeni.length; renderNav(); if (view === 'urunler') renderBhNew(); }).catch(() => {});
  $('#pgrid').innerHTML = prods.map(p => `<article class="pc"><div class="ph">${p.img ? `<img src="${esc(p.img.startsWith('/') ? p.img : '/' + p.img)}" alt="" loading="lazy">` : ''}<div class="tags">${p.star ? '<span class="badge n">Sütlaç bölümü</span>' : ''}${p.off ? '<span class="badge x">Tükendi</span>' : ''}</div></div><div class="in"><b>${nb(p.name)}</b><span class="m" style="color:var(--muted);font-size:13px">${p.code ? `Kod: ${esc(p.code)} · ` : ''}${esc(p.cat)} · KDV %${String(p.kdv).replace('.', ',')}${BH.configured ? (p.bhId ? ' · <span style="color:var(--ok)">BizimHesap eşleşti</span>' : ' · BizimHesap eşleşmedi') : ''}${p.off ? '<br><b style="color:var(--warn)">Siz satışa açana kadar sitede satışa kapalı</b>' : ''}</span><span class="pr">${p.price != null ? tl(p.price) : 'Fiyat yok'}${p.oldPrice ? ` <s style="color:var(--muted);font-weight:600;font-size:14px">${tl(p.oldPrice)}</s> <span class="badge x">%${Math.round((1 - p.price / p.oldPrice) * 100)}</span>` : ''}</span><div class="row"><button class="btn sm" type="button" data-pe="${esc(p.id)}">Düzenle</button><button class="btn sm ${p.off ? 'go' : 'danger'}" type="button" data-po="${esc(p.id)}">${p.off ? 'Satışa aç' : 'Tükendi yap'}</button></div></div></article>`).join('') || '<div class="empty">Ürün yok.</div>';
}
const fd = p => { const f = new FormData(); Object.entries(p).forEach(([k, v]) => f.append(k, v === true ? '1' : v === false ? '0' : v ?? '')); return f; };
document.addEventListener('click', async e => {
  const ed = e.target.closest('[data-pe]'); if (ed) { editProduct(prods.find(p => p.id === ed.dataset.pe)); return; }
  const ba = e.target.closest('[data-bha]'); if (ba) { const x = BHN.yeni.concat(BHN.diger).find(y => y.id === ba.dataset.bha); if (x) editProduct(null, { name: niceName(x.title), code: x.code, bhId: x.id, bhPrice: x.price }); return; }
  const bg = e.target.closest('[data-bhg]'); if (bg) { bg.disabled = true; try { BHN = await api('/api/admin/bizimhesap/yeni/' + encodeURIComponent(bg.dataset.bhg) + '/gizle', { method: 'POST' }); bhNewCount = BHN.yeni.length; renderNav(); renderBhNew(); toast('Ürün "BizimHesap\'taki diğer ürünler" listesine taşındı'); } catch (x) { toast(x.message); bg.disabled = false; } return; }
  const off = e.target.closest('[data-po]'); if (off) {
    const p = prods.find(x => x.id === off.dataset.po); off.disabled = true;
    try { await api('/api/admin/products/' + encodeURIComponent(p.id), { method: 'PUT', body: fd({ cat: p.cat, name: p.name, unit: p.unit, desc: p.desc, price: p.price ?? '', oldPrice: p.oldPrice ?? '', star: p.star, off: !p.off, sort: p.sort }) }); toast(p.off ? 'Ürün satışa açıldı' : 'Ürün tükendi: siz satışa açana kadar kapalı kalır'); urunler(); } catch (x) { toast(x.message); off.disabled = false; }
  }
});
function editProduct(p, pre) {
  pre = !p && pre ? pre : null;
  const cats = [...new Set(['Sütlaç', 'Peynir', 'Yoğurt', 'Tereyağı'].concat(prods.map(x => x.cat)))];
  const curCat = p ? p.cat : '';
  const m = document.createElement('div'); m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
  m.innerHTML = `<form class="box" novalidate>
   <h2>${p ? 'Ürünü düzenle' : 'Yeni ürün'}</h2>
   <div class="imgpick"><div class="pv" id="pv" style="${p && p.img ? `background-image:url('${esc(p.img.startsWith('/') ? p.img : '/' + p.img)}')` : ''}"></div>
    <div><span class="lbl">Ürün görseli</span><p style="color:var(--muted);font-size:13px;margin:4px 0 10px">JPG, PNG veya WEBP, en fazla 10 MB. 4:3 oranında kırpılır.</p><label class="btn line sm" style="cursor:pointer;position:relative;overflow:hidden">Görsel seç<input type="file" id="pImg" accept="image/jpeg,image/png,image/webp" style="position:absolute;width:1px;height:1px;opacity:0"></label> <span id="pFn" style="font-size:13px;color:var(--muted)">${p && p.img ? 'Mevcut görsel kullanılıyor' : 'Görsel seçilmedi'}</span></div></div>
   <div class="field"><label for="pName">Ürün adı</label><input type="text" id="pName" value="${esc(p ? p.name : pre ? pre.name : '')}" placeholder="Örn. Menekşe Taze Kaşar 400 g"></div>
   <div class="two"><div class="field"><label for="pCat">Ürün kategorisi</label><select id="pCat">${p ? '' : '<option value="" selected disabled>Kategori seçin</option>'}${cats.map(c => `<option value="${esc(c)}" ${c === curCat ? 'selected' : ''}>${esc(c)}${c === 'Sütlaç' ? ' (Sütlaçlarımız bölümünde)' : ''}</option>`).join('')}<option value="__yeni">+ Yeni kategori belirle</option></select>
    <input type="text" id="pCatNew" placeholder="Yeni kategori adı, örn. Bal" hidden style="margin-top:8px"></div>
   <div class="field"><label for="pPrice">Normal fiyat (₺, KDV dahil)</label><input type="number" id="pPrice" min="0" step="0.5" inputmode="decimal" value="${p ? (p.oldPrice ?? p.price ?? '') : ''}">${pre && pre.bhPrice != null ? `<small class="hint">BizimHesap'taki fiyat: ${tl(pre.bhPrice)}. Sitede satılacak fiyatı yazın.</small>` : ''}</div></div>
   <div class="disc-box">
    <div class="two"><div class="field"><label for="pPct">İndirim (%)</label><input type="number" id="pPct" min="0" max="90" step="1" inputmode="decimal" value="${p && p.oldPrice && p.price ? Math.round((1 - p.price / p.oldPrice) * 1000) / 10 : ''}" placeholder="İndirim yoksa boş"></div>
    <div class="field"><label for="pSale">İndirimli satış fiyatı (₺)</label><input type="number" id="pSale" min="0" step="0.5" inputmode="decimal" value="${p && p.oldPrice ? p.price : ''}" placeholder="Otomatik hesaplanır"></div></div>
    <p class="disc-info" id="pInfo"></p>
    <p class="hint">Yasal kural: üstü çizili fiyat, indirimden önceki 30 günde uygulanan en düşük fiyatı geçemez. Sistem bunu kendisi denetler.</p>
   </div>
   <div class="field"><label for="pCode">Ürün kodu (BizimHesap stok kodu)</label><input type="text" id="pCode" maxlength="40" autocomplete="off" spellcheck="false" value="${esc(p ? p.code : pre ? pre.code : '')}" placeholder="Örn. 018"><small class="hint" id="pCodeHint" style="color:var(--warn)"></small></div>
   <div class="two"><div class="field"><label for="pKdv">KDV oranı (%)</label><input type="number" id="pKdv" min="0" max="100" step="1" inputmode="decimal" value="${p ? p.kdv : (BH.kdvDefault ?? 1)}"></div>
    ${BH.configured ? `<div class="field"><label for="pBh">BizimHesap'taki ürün</label><select id="pBh"><option value="">Yükleniyor…</option></select></div>` : '<div></div>'}</div>
   <details class="foodbox" ${(p && (p.icindekiler || p.alerjen)) || pre ? 'open' : ''}><summary>Gıda bilgileri (ürün sayfasında görünür)</summary>
    <div class="field"><label for="pIc">İçindekiler</label><textarea id="pIc" rows="2" placeholder="Etiketteki gibi, örn. inek sütü, pirinç, şeker">${esc(p ? p.icindekiler : '')}</textarea></div>
    <div class="field"><label for="pAl">Alerjen uyarısı</label><input type="text" id="pAl" value="${esc(p ? p.alerjen : '')}" placeholder="Örn. Süt ve süt ürünleri içerir"></div>
    <div class="two"><div class="field"><label for="pSk">Saklama koşulları</label><input type="text" id="pSk" value="${esc(p ? p.saklama : '')}" placeholder="Örn. +2 / +4 °C'de saklayınız"></div>
    <div class="field"><label for="pUr">Üretici</label><input type="text" id="pUr" value="${esc(p ? p.uretici : '')}" placeholder="Firma adı ve adresi"></div></div>
   </details>
   <div class="field"><label for="pDesc">Kısa açıklama</label><textarea id="pDesc">${esc(p ? p.desc : '')}</textarea></div>
   <div class="field"><label for="pUnit">Etiket (isteğe bağlı)</label><input type="text" id="pUnit" value="${esc(p ? p.unit : '')}" placeholder="Örn. 250 g, toprak güveçte"></div>
   <p class="err" id="pErr" role="alert" style="margin-top:10px"></p>
   <div class="mfoot">${p ? '<button class="btn red" type="button" id="pDel" style="margin-right:auto">Ürünü kaldır</button>' : ''}<button class="btn line" type="button" id="pCancel">Vazgeç</button><button class="btn gold" type="submit" id="pSave">Kaydet</button></div>
  </form>`;
  document.body.appendChild(m); $('#pName', m).focus();
  const close = () => m.remove();
  $('#pCancel', m).onclick = close; m.addEventListener('click', e => { if (e.target === m) close(); });
  m.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  const num2 = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
  const r2 = n => Math.round(n * 100) / 100;
  const info = () => {
    const base = num2($('#pPrice', m).value), sale = num2($('#pSale', m).value), el = $('#pInfo', m);
    if (base && sale != null && sale < base) el.innerHTML = `Müşteri <b>${tl(sale)}</b> öder · İndirim tutarı <b>${tl(r2(base - sale))}</b> (%${Math.round((1 - sale / base) * 1000) / 10}) · Sitede <s>${tl(base)}</s> üstü çizili görünür`;
    else if (base) el.innerHTML = `İndirim yok. Müşteri <b>${tl(base)}</b> öder.`;
    else el.textContent = '';
  };
  $('#pPct', m).oninput = () => { const base = num2($('#pPrice', m).value), pc = num2($('#pPct', m).value); $('#pSale', m).value = base && pc > 0 && pc < 100 ? r2(base * (1 - pc / 100)) : ''; info(); };
  $('#pSale', m).oninput = () => { const base = num2($('#pPrice', m).value), sl = num2($('#pSale', m).value); $('#pPct', m).value = base && sl != null && sl < base ? Math.round((1 - sl / base) * 1000) / 10 : ''; info(); };
  $('#pPrice', m).oninput = () => { if (num2($('#pPct', m).value) > 0) $('#pPct', m).oninput(); else info(); };
  info();
  if (BH.configured) (async () => {
    const sel = $('#pBh', m); let list = [];
    try { list = await api('/api/admin/bizimhesap/products'); } catch (x) { sel.innerHTML = `<option value="${esc(p ? p.bhId : '')}" data-n="${esc(p ? p.bhName : '')}" data-b="${esc(p ? p.bhBarcode : '')}">${p && p.bhId ? esc(p.bhName || 'Eşleşmiş ürün') : 'Eşleştirme yok'} (liste alınamadı)</option>`; return; }
    const cur = p ? p.bhId : pre ? pre.bhId : '';
    sel.innerHTML = `<option value="" data-n="" data-b="" data-c="">Eşleştirme yok (BizimHesap'ta yeni kart açılır)</option>` + list.filter(x => x.active || x.id === cur).map(x => `<option value="${esc(x.id)}" data-n="${esc(x.title)}" data-b="${esc(x.barcode)}" data-c="${esc(x.code)}" ${x.id === cur ? 'selected' : ''}>${esc(x.title)}${x.variant ? ' - ' + esc(x.variant) : ''}${x.code ? ' · Kod ' + esc(x.code) : ''}</option>`).join('');
    const codes = new Set(list.map(x => x.code).filter(Boolean)), hint = $('#pCodeHint', m);
    const chk = () => { const c = $('#pCode', m).value.trim(), o = sel.selectedOptions[0]; hint.textContent = !c ? 'Boş bırakırsanız BizimHesap\'ta yeni ürün kartı açılabilir.' : o && o.value && o.dataset.c && c !== o.dataset.c ? `Bu ürünün BizimHesap stok kodu ${o.dataset.c}. Farklı kod yazarsanız siparişte yeni kart açılır.` : codes.has(c) ? '' : 'Bu kod BizimHesap\'ta yok. Siparişte bu kodla yeni ürün kartı açılır.'; };
    sel.onchange = () => { const o = sel.selectedOptions[0]; if (o && o.dataset.c) $('#pCode', m).value = o.dataset.c; chk(); };
    $('#pCode', m).oninput = chk; chk();
    if (cur && !list.some(x => x.id === cur)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(cur)}" data-n="${esc(p ? p.bhName : '')}" data-b="${esc(p ? p.bhBarcode : '')}" selected>${esc((p && p.bhName) || 'Eşleşmiş ürün')}</option>`);
  })();
  $('#pCat', m).onchange = e => { const n = e.target.value === '__yeni'; $('#pCatNew', m).hidden = !n; if (n) $('#pCatNew', m).focus(); };
  $('#pImg', m).onchange = e => { const f = e.target.files[0]; if (f) { $('#pv', m).style.backgroundImage = `url('${URL.createObjectURL(f)}')`; $('#pFn', m).textContent = f.name; } };
  if (p) $('#pDel', m).onclick = async () => {
    const b = $('#pDel', m);
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Emin misiniz? Tekrar basın'; return; }
    try { await api('/api/admin/products/' + encodeURIComponent(p.id), { method: 'DELETE' }); toast('Ürün siteden kaldırıldı'); close(); urunler(); } catch (x) { $('#pErr', m).textContent = x.message; }
  };
  $('form', m).onsubmit = async e => {
    e.preventDefault(); const btn = $('#pSave', m); btn.disabled = true; $('#pErr', m).textContent = '';
    let cat = $('#pCat', m).value; if (cat === '__yeni') cat = $('#pCatNew', m).value.trim();
    const kd = num2($('#pKdv', m).value); if (kd == null || kd < 0 || kd > 100) { $('#pErr', m).textContent = 'KDV oranını yazın (örn. 1).'; btn.disabled = false; return; }
    if (!cat) { $('#pErr', m).textContent = cat === '' && $('#pCat', m).value === '__yeni' ? 'Yeni kategorinin adını yazın.' : 'Ürün kategorisini seçin.'; btn.disabled = false; return; }
    const f = fd({ name: $('#pName', m).value, cat, ...(() => { const base = num2($('#pPrice', m).value), sale = num2($('#pSale', m).value); return base != null && sale != null && sale > 0 && sale < base ? { price: sale, oldPrice: base } : { price: $('#pPrice', m).value, oldPrice: '' }; })(), desc: $('#pDesc', m).value, unit: $('#pUnit', m).value, code: $('#pCode', m).value.trim(), icindekiler: $('#pIc', m).value, alerjen: $('#pAl', m).value, saklama: $('#pSk', m).value, uretici: $('#pUr', m).value, kdv: $('#pKdv', m).value, ...(() => { const o = BH.configured && $('#pBh', m).selectedOptions[0]; return o && o.textContent !== 'Yükleniyor…' ? { bhId: o.value, bhName: o.dataset.n || '', bhBarcode: o.dataset.b || '', bhCode: o.dataset.c || '' } : {}; })(), sort: p ? p.sort : 999, star: cat.toLocaleLowerCase('tr') === 'sütlaç', off: p ? p.off : false });
    const file = $('#pImg', m).files[0]; if (file) f.append('image', file);
    try { await api(p ? '/api/admin/products/' + encodeURIComponent(p.id) : '/api/admin/products', { method: p ? 'PUT' : 'POST', body: f }); toast(p ? 'Ürün güncellendi' : 'Yeni ürün eklendi'); close(); urunler(); }
    catch (x) { $('#pErr', m).textContent = x.message; btn.disabled = false; }
  };
}

/* ---------- E-bülten ---------- */
async function bulten() {
  main().innerHTML = `<div class="top"><div><h1>E-bülten</h1><p class="sub">Siteden abone olan e-posta adresleri</p></div><div class="acts"><button class="btn gold" type="button" id="sX">${ico('dl')}Excel indir</button></div></div><div class="panel" id="sl"><div class="empty"><span class="spin"></span></div></div>`;
  $('#sX').onclick = () => download('/api/admin/subs/export.xlsx', 'e-bulten.xlsx');
  try { const s = await api('/api/admin/subs'); if (view !== 'bulten') return; $('#sl').innerHTML = s.length ? `<table class="t"><thead><tr><th>E-posta</th><th>Tarih</th></tr></thead><tbody>${s.map(x => `<tr><td>${esc(x.email)}</td><td>${dt(x.created)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Henüz abone yok.</div>'; } catch (e) { $('#sl').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ---------- Ayarlar ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; installUI(); if (view === 'ayarlar') ayarlar(); });
addEventListener('appinstalled', () => { installEvt = null; installUI(); toast('Uygulama yüklendi'); });
function installUI() {
  const show = !standalone();
  $$('[data-install]').forEach(b => { b.hidden = !show; });
}
async function doInstall() {
  if (installEvt) { installEvt.prompt(); await installEvt.userChoice; installEvt = null; installUI(); return; }
  const m = document.createElement('div'); m.className = 'modal';
  const and = /Android/i.test(navigator.userAgent);
  m.innerHTML = `<div class="box"><h2>Uygulamayı indir</h2>${isIOS ? '<p>1. Bu sayfayı <b>Safari</b> ile açın.</p><p>2. Alttaki <b>Paylaş</b> düğmesine dokunun.</p><p>3. <b>Ana Ekrana Ekle</b>\'yi seçin.</p>' : and ? '<p>1. Bu sayfayı <b>Chrome</b> ile açın.</p><p>2. Sağ üstteki <b>⋮</b> menüsüne dokunun.</p><p>3. <b>Uygulamayı yükle</b> ya da <b>Ana ekrana ekle</b>\'yi seçin.</p>' : '<p>1. Bu sayfayı <b>Chrome</b> ya da <b>Edge</b> ile açın.</p><p>2. Adres çubuğunun sağındaki <b>yükle</b> simgesine tıklayın.</p><p>3. <b>Yükle</b>\'ye basın. Uygulama masaüstünüze ve başlat menüsüne eklenir.</p>'}<div class="mfoot"><button class="btn" type="button">Tamam</button></div></div>`;
  m.querySelectorAll('p').forEach(p => p.style.margin = '0 0 10px'); document.body.appendChild(m);
  m.onclick = e => { if (e.target === m || e.target.closest('button')) m.remove(); };
}
document.addEventListener('click', e => { if (e.target.closest('[data-install]')) doInstall(); if (e.target.closest('#soundBar')) { unlockAudio(); beep(true); } });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
/* ---------- Müşteriler ---------- */
let custQ = '';
async function musteriler() {
  main().innerHTML = `<div class="top"><div><h1>Müşteriler</h1><p class="sub">Siteden sipariş veren herkes. Bilgiler siparişlerden derlenir.</p></div><div class="acts"><button class="btn gold" type="button" id="cX">${ico('dl')}Excel indir</button></div></div>
   <div class="panel" style="padding:14px 16px"><input type="search" id="cQ" placeholder="Ad, telefon, e-posta, firma veya vergi no ara" value="${esc(custQ)}" style="width:100%;min-height:46px;border:1.5px solid var(--line);border-radius:12px;padding:0 14px"></div>
   <div id="cList"><div class="empty"><span class="spin"></span></div></div>`;
  $('#cX').onclick = () => download('/api/admin/customers/export.xlsx' + (custQ ? '?q=' + encodeURIComponent(custQ) : ''), 'musteriler.xlsx');
  let tmr; $('#cQ').oninput = e => { clearTimeout(tmr); tmr = setTimeout(() => { custQ = e.target.value.trim(); loadCust(); }, 250); };
  loadCust();
}
document.addEventListener('click', async e => { const b = e.target.closest('[data-soz]'); if (!b) return;
  const w = window.open('', '_blank'); try { const r = await fetch('/api/admin/orders/' + encodeURIComponent(b.dataset.soz) + '/sozlesme', { headers: { Authorization: 'Bearer ' + TOKEN } }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Sözleşme açılamadı.'); const html = await r.text(); if (w) { w.document.open(); w.document.write(html); w.document.close(); } } catch (x) { if (w) w.close(); toast(x.message); } });
document.addEventListener('click', e => { const b = e.target.closest('[data-cx]'); if (b) download('/api/admin/customers/export.xlsx?key=' + encodeURIComponent(b.dataset.cx), 'musteri-' + b.dataset.cn.toLocaleLowerCase('tr').replace(/[^a-z0-9çğıöşü]+/g, '-').replace(/^-|-$/g, '') + '.xlsx'); });
async function loadCust() {
  let list; try { list = await api('/api/admin/customers' + (custQ ? '?q=' + encodeURIComponent(custQ) : '')); } catch (e) { $('#cList').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (view !== 'musteriler') return;
  $('#cList').innerHTML = list.length ? `<p class="sub" style="margin:0 0 10px">${num(list.length)} müşteri</p>` + list.map(c => `<article class="ord cust">
    <div><h3>${esc(c.corp ? c.corpTitle : c.name)} ${c.corp ? '<span class="badge p">Kurumsal</span>' : ''}</h3>
     <p class="m">${c.corp ? `${esc(c.name)} · ` : ''}<a href="tel:${esc(c.tel)}">${esc(c.tel)}</a>${c.email ? ` · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}</p>
     ${c.adr ? `<p class="m">${esc(c.mah)}, ${esc(c.adr)}</p>` : ''}
     ${c.corp ? `<p class="m">${esc(c.taxOffice)} V.D. · ${esc(c.taxNo)} · ${esc(c.corpAddr)}</p>` : ''}
     ${Object.keys(c.products).length ? `<p class="it">${Object.entries(c.products).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} x ${nb(k)}`).join(', ')}</p>` : ''}
    </div>
    <div class="side2"><div class="tot">${tl(c.spent)}</div><p class="m">${num(c.orders)} sipariş · ${num(c.qty)} ürün${c.cancelled ? ` · ${num(c.cancelled)} iptal` : ''}<br>Son: ${dt(c.last)}</p><button class="btn line sm" type="button" data-cx="${esc(c.key)}" data-cn="${esc(c.corp ? c.corpTitle : c.name)}">${ico('dl')}Excel indir</button></div>
   </article>`).join('') : `<div class="empty">${custQ ? 'Aramaya uyan müşteri yok.' : 'Henüz sipariş veren müşteri yok.'}</div>`;
}

async function ayarlar() {
  let st = { paketKapali: false };
  try { [st] = await Promise.all([api('/api/admin/settings'), loadBH()]); } catch (e) {}
  if (view !== 'ayarlar') return;
  const notif = 'Notification' in window ? Notification.permission : 'yok';
  main().innerHTML = `
  <div class="top"><div><h1>Ayarlar</h1><p class="sub">Bu kullanıcı adı ve şifreyle birden fazla cihazdan aynı anda girilebilir.</p></div></div>
  <div class="grid2" style="margin-top:0">
   <div class="panel"><h2>Bugün</h2>
    <div class="setrow"><div><b>Paket servisi bugün kapat</b><p>Açıkken müşteriler bugün için paket sipariş veremez, gel-al devam eder. Gece kendiliğinden açılır.</p></div><label class="switch"><input type="checkbox" id="sPk" ${st.paketKapali ? 'checked' : ''} aria-label="Paket servisi bugün kapat"><span></span></label></div>
    <div class="setrow"><div><b>Yeni sipariş bildirimi</b><p>${notif === 'granted' ? 'Açık. Yeni sipariş gelince bu cihaza bildirim gelir.' : notif === 'denied' ? 'Tarayıcı ayarlarından engellenmiş.' : notif === 'yok' ? 'Bu cihaz bildirimleri desteklemiyor.' : 'Yeni sipariş gelince bu cihaza bildirim gelsin.'}</p></div>${notif === 'default' ? `<button class="btn sm" type="button" id="sNo">${ico('bell')}Aç</button>` : ''}</div>
    <div class="setrow"><div><b>Yeni siparişte sesli uyarı</b><p>${soundOn() ? 'Açık. Uygulama açıkken her yeni siparişte zil çalar.' : 'Kapalı.'}</p></div><div style="display:flex;gap:8px;align-items:center"><button class="btn sm line" type="button" id="sTest">Sesi dene</button><label class="switch"><input type="checkbox" id="sSnd" ${soundOn() ? 'checked' : ''} aria-label="Sesli uyarı"><span style="--on:var(--ok)"></span></label></div></div>
    <div class="setrow"><div><b>Yeni siparişte fiş yazdır</b><p>${apOn() ? 'Açık. Bu cihaz fiş bilgisayarı: her yeni sipariş ve telefondan basılan her "Fiş yazdır" bu yazıcıdan çıkar. Yalnızca dükkândaki bilgisayarda açın.' : 'Kapalı. Dükkândaki fiş yazıcılı bilgisayarda açın. Açıldıktan sonra telefondan basılan fişler de oradan çıkar.'}</p></div><div style="display:flex;gap:8px;align-items:center"><button class="btn sm line" type="button" id="fTest">${ico('print')}Deneme fişi</button><label class="switch"><input type="checkbox" id="fAp" ${apOn() ? 'checked' : ''} aria-label="Yeni siparişte fiş yazdır"><span style="--on:var(--ok)"></span></label></div></div>
    <div class="setrow"><div><b>Fiş yazıcı kısayolu (Windows)</b><p>Fişin onay penceresi açılmadan basılması için uygulamayı bu kısayolla açın. Fiş yazıcısı Windows'ta varsayılan yazıcı olmalı.</p></div><a class="btn sm line" href="/panel/fis-yazici.bat" download>${ico('dl')}İndir</a></div>
    <div class="setrow"><div><b>Uygulamayı yükle</b><p>${standalone() ? 'Uygulama bu cihaza yüklü.' : isIOS ? 'Safari\'de Paylaş düğmesine, sonra "Ana Ekrana Ekle"ye dokunun.' : installEvt ? 'Bu cihaza uygulama olarak yükleyin.' : 'Tarayıcı menüsünden "Uygulamayı yükle" ya da "Ana ekrana ekle"yi seçin.'}</p></div>${!standalone() ? `<button class="btn sm gold" type="button" data-install>${ico('install')}İndir</button>` : ''}</div>
   </div>
   <div class="panel"><h2>Muhasebe: BizimHesap</h2>
    <div class="setrow"><div><b>Bağlantı</b><p>${BH.configured ? `Bağlı. Anahtar: ${esc(BH.masked)}. Gönderilen sipariş: ${num(BH.sent)}${BH.failed ? `, <span style="color:var(--warn)">gönderilemeyen: ${num(BH.failed)}</span>` : ''}${BH.pending ? `, bekleyen: ${num(BH.pending)}` : ''}.` : 'API anahtarı girilmedi. Siparişler BizimHesap\'a gitmez.'}</p></div>${BH.configured ? `<button class="btn sm line" type="button" id="bhT">Bağlantıyı dene</button>` : ''}</div>
    <div class="setrow"><div><b>Siparişleri otomatik gönder</b><p>Açıkken her yeni sipariş BizimHesap'a satış faturası taslağı olarak düşer. Faturaya siz dönüştürürsünüz.</p></div><label class="switch"><input type="checkbox" id="bhA" ${BH.auto ? 'checked' : ''} ${BH.configured ? '' : 'disabled'} aria-label="Siparişleri otomatik gönder"><span style="--on:var(--ok)"></span></label></div>
    ${BH.configured ? `<div class="setrow" style="flex-wrap:wrap"><div style="flex:1 1 220px"><b>Stoktan düşülecek depo</b><p>Siparişlerde bu depo gönderilir ve açıklamaya yazılır, ürün kartlarında bu deponun stoğu görünür.</p></div><select id="bhD" aria-label="Depo" style="flex:1 1 200px"><option value="">Yükleniyor…</option></select></div>` : ''}
    ${BH.configured ? `<div class="setrow" style="flex-wrap:wrap"><div style="flex:1 1 220px"><b>Tahsilat kasaları</b><p>BizimHesap'taki kasa adlarını yazın. Sipariş açıklamasına eklenir; faturalaştırırken tahsilatı bu kasaya girersiniz.</p></div><form id="ksF" novalidate style="display:grid;gap:8px;flex:1 1 220px"><label class="hint" for="ksN">Nakit ödemeler</label><input type="text" id="ksN" autocomplete="off"><label class="hint" for="ksK">Kredi kartı ödemeleri</label><input type="text" id="ksK" autocomplete="off"><button class="btn sm" type="submit">Kaydet</button></form></div>` : ''}
    ${BH.configured ? `<div class="setrow"><div><b>Ürünleri eşleştir</b><p>Sitedeki ürünleri BizimHesap'taki aynı ürünlere bağlar, stok kartı çoğalmaz. Sistem bunu her 10 dakikada bir kendisi de yapar; BizimHesap'a eklenen yeni ürünler Ürünler bölümünde "Yeni" olarak görünür.</p></div><button class="btn sm" type="button" id="bhE">Eşleştir</button></div>` : ''}
    <div class="setrow"><div style="flex:1"><b>Tüm ürünlerin KDV oranı</b><p>Kanun değişirse buradan hepsini birden güncelleyin. Tek ürün için Ürünler bölümünü kullanın.</p></div><div style="display:flex;gap:8px;align-items:center"><input type="number" id="kdvAll" min="0" max="100" step="1" value="${BH.kdvDefault ?? 1}" style="width:76px" aria-label="KDV oranı"><button class="btn sm line" type="button" id="kdvB">Uygula</button></div></div>
    <form id="bhF" novalidate style="padding-top:14px"><div class="field"><label for="bhK">${BH.configured ? 'API anahtarını değiştir' : 'BizimHesap API anahtarı'}</label><input type="text" id="bhK" autocomplete="off" spellcheck="false" placeholder="BizimHesap'tan aldığınız anahtar"></div><p class="err" id="bhErr"></p><button class="btn" type="submit">Kaydet</button></form>
   </div>
   <div class="panel"><h2>Yasal firma bilgileri</h2>
    <p class="sub" style="margin:0 0 10px">Sitenin altında ve satış sözleşmelerinde görünür. Diğer firma bilgileri sitede kayıtlı.</p>
    <form id="slF" novalidate><div class="field"><label for="slK">KEP adresi</label><input type="text" inputmode="email" id="slK" autocomplete="off" spellcheck="false" placeholder="ornek@hs01.kep.tr"></div>
    <div class="field"><label for="slO">Kayıtlı olduğu oda</label><input type="text" id="slO" autocomplete="off" placeholder="Örn. Gebze Ticaret Odası"></div>
    <p class="err" id="slE"></p><button class="btn" type="submit">Kaydet</button></form>
   </div>
   <div class="panel"><h2>Şifreyi değiştir</h2>
    <form id="pwF" novalidate><div class="field"><label for="pw0">Mevcut şifre</label><input type="password" id="pw0" autocomplete="current-password"></div>
    <div class="field"><label for="pw1">Yeni şifre (en az 10 karakter)</label><input type="password" id="pw1" autocomplete="new-password"></div>
    <p class="err" id="pwE"></p><button class="btn" type="submit">Şifreyi değiştir</button></form>
   </div>
  </div>`;
  $('#sPk').onchange = async e => { try { await api('/api/admin/settings', { method: 'PUT', json: { paketKapali: e.target.checked } }); toast(e.target.checked ? 'Bugün paket servis kapatıldı' : 'Paket servis açıldı'); } catch (x) { toast(x.message); e.target.checked = !e.target.checked; } };
  $('#sTest').onclick = () => { unlockAudio(); beep(true); };
  api('/api/admin/seller').then(x => { $('#slK').value = x.kep || ''; $('#slO').value = x.oda || ''; }).catch(() => {});
  $('#slF').onsubmit = async e => { e.preventDefault(); $('#slE').textContent = ''; try { await api('/api/admin/seller', { method: 'PUT', json: { kep: $('#slK').value.trim(), oda: $('#slO').value.trim() } }); toast('Firma bilgileri kaydedildi'); } catch (x) { $('#slE').textContent = x.message; } };
  $('#fAp').onchange = e => { ls.set('ms_autoprint', e.target.checked ? '1' : '0'); if (e.target.checked) ls.set('ms_ap_since', String(Date.now())); live(); toast(e.target.checked ? 'Yeni siparişler bu cihazdan yazdırılacak' : 'Otomatik fiş kapatıldı'); ayarlar(); };
  $('#fTest').onclick = () => printFis({ no: 'MS-DENEME', created: Date.now(), type: 'Paket', day: todayISO(), slot: '17:00–18:00', pay: 'Nakit', name: 'Deneme Müşteri', tel: '05XX XXX XX XX', mah: 'Abdi İpekçi Mah.', adr: 'Osman Hamdi Bey Cad. No: 18/A', note: 'Deneme fişidir', total: 470, items: [{ q: 1, name: 'Güveç Sütlaç', price: 220, old: 250 }, { q: 1, name: 'Menekşe Taze Kaşar 400 g', price: 250 }] });
  $('#sSnd').onchange = e => { ls.set('ms_sound', e.target.checked ? '1' : '0'); soundUI(); ayarlar(); };
  const no = $('#sNo'); if (no) no.onclick = async () => { await Notification.requestPermission(); ayarlar(); };
  
  $('#bhF').onsubmit = async e => { e.preventDefault(); $('#bhErr').textContent = ''; const v = $('#bhK').value.trim(); if (!v) { $('#bhErr').textContent = 'Anahtarı yapıştırın.'; return; } try { BH = await api('/api/admin/bizimhesap', { method: 'PUT', json: { firm: v } }); toast('API anahtarı kaydedildi'); ayarlar(); } catch (x) { $('#bhErr').textContent = x.message; } };
  const bd = $('#bhD'); if (bd) (async () => {
    try { const list = await api('/api/admin/bizimhesap/depolar'); const cur = (BH.depo || {}).id || '';
      bd.innerHTML = `<option value="">Depo seçilmedi</option>` + list.map(w => `<option value="${esc(w.id)}" ${w.id === cur ? 'selected' : ''}>${esc(w.title)}</option>`).join('');
    } catch (x) { bd.innerHTML = `<option value="">Depolar alınamadı</option>`; toast(x.message); }
    bd.onchange = async () => { bd.disabled = true; try { BH = await api('/api/admin/bizimhesap/depo', { method: 'PUT', json: { id: bd.value } }); toast(bd.value ? `Depo: ${BH.depo.title}` : 'Depo seçimi kaldırıldı'); } catch (x) { toast(x.message); } bd.disabled = false; };
  })();
  const kf = $('#ksF'); if (kf) { api('/api/admin/bizimhesap/kasa').then(k => { $('#ksN').value = k.nakit || ''; $('#ksK').value = k.kart || ''; }).catch(() => {});
    kf.onsubmit = async e => { e.preventDefault(); try { await api('/api/admin/bizimhesap/kasa', { method: 'PUT', json: { nakit: $('#ksN').value.trim(), kart: $('#ksK').value.trim() } }); toast('Tahsilat kasaları kaydedildi'); } catch (x) { toast(x.message); } }; }
  $('#bhA').onchange = async e => { try { BH = await api('/api/admin/bizimhesap', { method: 'PUT', json: { auto: e.target.checked } }); toast(e.target.checked ? 'Siparişler BizimHesap\'a otomatik gidecek' : 'Otomatik gönderim kapatıldı'); } catch (x) { toast(x.message); e.target.checked = !e.target.checked; } };
  const bt = $('#bhT'); if (bt) bt.onclick = async () => { bt.disabled = true; bt.textContent = 'Deneniyor…'; try { const r = await api('/api/admin/bizimhesap/test'); toast(`Bağlantı çalışıyor. BizimHesap'ta ${num(r.products)} ürün var.`); } catch (x) { toast(x.message); } bt.disabled = false; bt.textContent = 'Bağlantıyı dene'; };
  const be = $('#bhE'); if (be) be.onclick = async () => { be.disabled = true; be.textContent = 'Eşleştiriliyor…'; try { const r = await api('/api/admin/bizimhesap/eslestir', { method: 'POST' }); toast(`${r.matched.length} ürün eşleşti${r.unmatched ? `, ${r.unmatched} ürünü Ürünler bölümünden seçin` : ''}.`); } catch (x) { toast(x.message); } be.disabled = false; be.textContent = 'Eşleştir'; };
  $('#kdvB').onclick = async () => { const b = $('#kdvB'); if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Emin misiniz?'; return; } try { const r = await api('/api/admin/kdv', { method: 'PUT', json: { kdv: $('#kdvAll').value } }); toast(`${r.changed} ürünün KDV oranı %${r.kdv} yapıldı`); ayarlar(); } catch (x) { toast(x.message); b.textContent = 'Uygula'; delete b.dataset.sure; } };
  $('#pwF').onsubmit = async e => { e.preventDefault(); $('#pwE').textContent = ''; try { const r = await api('/api/admin/password', { method: 'PUT', json: { current: $('#pw0').value, password: $('#pw1').value } }); if (r && r.token) { TOKEN = r.token; ls.set('ms_token', TOKEN); live(); } toast('Şifre değiştirildi. Diğer cihazlarda yeniden giriş yapılması gerekir.'); $('#pw0').value = $('#pw1').value = ''; } catch (x) { $('#pwE').textContent = x.message; } };
}

/* ---------- Başlat ---------- */
async function start() {
  if (!TOKEN) return showLogin();
  try { ME = await api('/api/admin/me'); } catch (e) { return showLogin(); }
  $('#login').hidden = true; $('#app').hidden = false;
  soundUI();
  $('#meName').textContent = ME.name; $('#meRole').textContent = 'Yönetim';
  go(location.hash.slice(1) || 'ozet');
  clearInterval(poll); refreshCount(true); poll = setInterval(refreshCount, 30000); live();
  loadBH().then(() => { if (view === 'siparisler') loadOrders(); });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/panel/sw.js', { scope: '/panel/' }).catch(() => {});
installUI();
start();
})();
