'use strict';
/* O Meşhur Sütlaç: web sitesi + yönetim uygulaması sunucusu */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const sharp = require('sharp');
const SZ = require('./sozlesme');
const ExcelJS = require('exceljs');
const geoip = require('geoip-lite');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOADS = path.join(DATA, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });
const MEDIA = path.join(DATA, 'media');
fs.mkdirSync(MEDIA, { recursive: true });
/* Giriş videosu (Pexels, ücretsiz ticari lisans): sunucu ilk açılışta bir kez indirip kalıcı diskte tutar */
const HERO = {
  'hero-1080.mp4': 'https://videos.pexels.com/video-files/855340/855340-hd_1920_1080_25fps.mp4',
  'hero-720.mp4': 'https://videos.pexels.com/video-files/855340/855340-hd_1280_720_25fps.mp4',
  'hero-540.mp4': 'https://videos.pexels.com/video-files/855340/855340-sd_960_540_25fps.mp4',
  'hero.jpg': 'https://images.pexels.com/videos/855340/free-video-855340.jpg?auto=compress&cs=tinysrgb&w=1920'
};
(async () => {
  for (const [name, url] of Object.entries(HERO)) {
    const dest = path.join(MEDIA, name), mark = dest + '.src';
    try {
      if (fs.existsSync(dest) && fs.existsSync(mark) && fs.readFileSync(mark, 'utf8') === url) continue;
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const tmp = dest + '.tmp'; fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer())); fs.renameSync(tmp, dest); fs.writeFileSync(mark, url);
      console.log('Medya indirildi:', name);
    } catch (e) { console.error('Medya indirilemedi:', name, e.message); }
  }
  /* Kapak görseli hafif WebP sürümleri (sayfa daha hızlı açılır) */
  try {
    const src = path.join(MEDIA, 'hero.jpg');
    if (fs.existsSync(src)) for (const [w, n] of [[1600, 'hero-poster.webp'], [800, 'hero-poster-800.webp']]) {
      const d = path.join(MEDIA, n);
      if (!fs.existsSync(d) || fs.statSync(d).mtimeMs < fs.statSync(src).mtimeMs) await require('sharp')(src).resize({ width: w, withoutEnlargement: true }).webp({ quality: 68 }).toFile(d);
    }
  } catch (e) { console.error('Kapak görseli hazırlanamadı:', e.message); }
})();

/* ---------- Veritabanı ---------- */
const db = new Database(path.join(DATA, 'meshur.db'));
db.pragma('journal_mode = WAL');
/* Günlük otomatik yedek: kalıcı diskte son 14 gün saklanır */
const BACKUPS = path.join(DATA, 'yedekler'); fs.mkdirSync(BACKUPS, { recursive: true });
async function dailyBackup() {
  try {
    const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10), dest = path.join(BACKUPS, `meshur-${day}.db`);
    if (!fs.existsSync(dest)) { await db.backup(dest); console.log('Yedek alındı:', path.basename(dest)); }
    fs.readdirSync(BACKUPS).filter(f => /^meshur-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(14).forEach(f => fs.unlinkSync(path.join(BACKUPS, f)));
  } catch (e) { console.error('Yedek alınamadı:', e.message); }
}
setTimeout(dailyBackup, 60e3); setInterval(dailyBackup, 3 * 3600e3);
db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT, pass TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, cat TEXT NOT NULL, name TEXT NOT NULL, unit TEXT, descr TEXT, price REAL, img TEXT, star INTEGER DEFAULT 0, off INTEGER DEFAULT 0, sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1, updated INTEGER);
CREATE TABLE IF NOT EXISTS orders (no TEXT PRIMARY KEY, created INTEGER NOT NULL, type TEXT, day TEXT, slot TEXT, pay TEXT, name TEXT, tel TEXT, mah TEXT, adr TEXT, note TEXT, items TEXT, total REAL, status INTEGER DEFAULT 0, city TEXT);
CREATE TABLE IF NOT EXISTS subs (email TEXT PRIMARY KEY, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, vid TEXT, path TEXT, ref TEXT, country TEXT, region TEXT, city TEXT, device TEXT);
CREATE INDEX IF NOT EXISTS visits_day ON visits(day);
CREATE INDEX IF NOT EXISTS orders_created ON orders(created);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
`);
const addCol = (t, c, def) => { if (!db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name=?`).get(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
addCol('products', 'old_price', 'REAL');
addCol('products', 'disc_since', 'INTEGER');
addCol('orders', 'ctoken', 'TEXT');
for (const o of db.prepare("SELECT no FROM orders WHERE ctoken IS NULL OR ctoken=''").all()) db.prepare('UPDATE orders SET ctoken=? WHERE no=?').run(crypto.randomBytes(18).toString('base64url'), o.no);
addCol('users', 'tv', 'INTEGER NOT NULL DEFAULT 0');
addCol('products', 'kdv', 'REAL DEFAULT 1');
addCol('products', 'code', "TEXT DEFAULT ''");
addCol('products', 'bh_id', "TEXT DEFAULT ''"); addCol('products', 'bh_name', "TEXT DEFAULT ''"); addCol('products', 'bh_barcode', "TEXT DEFAULT ''");
addCol('orders', 'email', "TEXT DEFAULT ''");
addCol('orders', 'corp', 'INTEGER DEFAULT 0'); addCol('orders', 'corp_title', "TEXT DEFAULT ''"); addCol('orders', 'corp_addr', "TEXT DEFAULT ''");
addCol('orders', 'tax_office', "TEXT DEFAULT ''"); addCol('orders', 'tax_no', "TEXT DEFAULT ''");
addCol('products', 'bh_code', "TEXT DEFAULT ''");
addCol('orders', 'contract', "TEXT DEFAULT ''"); addCol('orders', 'contract_at', 'INTEGER');
addCol('products', 'icindekiler', "TEXT DEFAULT ''"); addCol('products', 'alerjen', "TEXT DEFAULT ''"); addCol('products', 'saklama', "TEXT DEFAULT ''"); addCol('products', 'uretici', "TEXT DEFAULT ''");
addCol('orders', 'bh_status', "TEXT DEFAULT ''"); addCol('orders', 'bh_guid', "TEXT DEFAULT ''"); addCol('orders', 'bh_url', "TEXT DEFAULT ''");
addCol('orders', 'bh_err', "TEXT DEFAULT ''"); addCol('orders', 'bh_tries', 'INTEGER DEFAULT 0'); addCol('orders', 'bh_at', 'INTEGER');
const getSet = (k, d) => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : d; };
const putSet = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));
/* İşletme, süt tedarikçisinin organik sertifikasına dayanarak "organik" ibaresini kullanmaya karar verdi: önceki tek seferlik değişiklik geri alınır */
if (!getSet('fix_organik_v2', false)) {
  db.prepare("UPDATE products SET descr=REPLACE(descr, 'Taze sütten, toprak güveçte', 'Organik sütten, toprak güveçte') WHERE id='guvec-sutlac'").run();
  putSet('fix_organik_v1', true); putSet('fix_organik_v2', true);
}
let SECRET = getSet('jwt_secret', null);
if (!SECRET) { SECRET = crypto.randomBytes(48).toString('hex'); putSet('jwt_secret', SECRET); }

/* Tek yönetim hesabı: ADMIN_RESET="kullanici:sifre" bir kez uygulanır, eski oturumlar kapanır */
if (process.env.ADMIN_RESET && process.env.ADMIN_RESET.includes(':')) {
  const mark = crypto.createHash('sha256').update(process.env.ADMIN_RESET).digest('hex');
  if (getSet('admin_reset', '') !== mark) {
    const i = process.env.ADMIN_RESET.indexOf(':');
    const un = process.env.ADMIN_RESET.slice(0, i).trim().toLowerCase(), pw = process.env.ADMIN_RESET.slice(i + 1);
    db.transaction(() => { db.prepare('DELETE FROM users').run(); db.prepare('INSERT INTO users(username,name,pass,role,created) VALUES(?,?,?,?,?)').run(un, 'Meşhur Sütlaç', bcrypt.hashSync(pw, 10), 'admin', Date.now()); })();
    SECRET = crypto.randomBytes(48).toString('hex'); putSet('jwt_secret', SECRET); /* eski oturumların hepsi geçersiz olur */
    putSet('admin_reset', mark); console.log('Yönetim hesabı güncellendi');
  }
}

/* İlk açılışta ürün listesi (fiyatlar KDV dahil) */
if (!db.prepare('SELECT COUNT(*) c FROM products').get().c) {
  const seed = [
    ['guvec-sutlac', 'Sütlaç', 'Güveç Sütlaç', '250 g, toprak güveçte', 'Organik sütten, toprak güveçte fırınlanır. Üstü kızarık, içi ipek kıvamında.', 250, 'img/guvec-sutlac.jpg', 1],
    ['folyo-sutlac', 'Sütlaç', 'Folyo Paket Sütlaç', '250 g, folyo pakette', 'Güvecindeki lezzetin aynısı, taşıması kolay folyo pakette.', 150, 'img/folyo-sutlac.jpg', 1],
    ['kasar-1kg', 'Peynir', 'Menekşe Taze Kaşar 1 kg', '', 'Kahvaltı ve tostun vazgeçilmezi, 1 kg blok.', 750, 'img/kasar-1kg.jpg', 0],
    ['kasar-400', 'Peynir', 'Menekşe Taze Kaşar 400 g', '', 'Taze kaşar, 400 g yuvarlak paket.', 350, 'img/kasar-400.jpg', 0],
    ['tel-peyniri', 'Peynir', 'Menekşe Tel Peyniri 500 g', '', 'Lif lif ayrılan, yarım yağlı tel peyniri.', 400, 'img/tel-peyniri.jpg', 0],
    ['abaza-peyniri', 'Peynir', 'Menekşe Abaza Peyniri 500 g', '', 'Yumuşak dokulu geleneksel Abaza peyniri.', 400, 'img/abaza-peyniri.jpg', 0],
    ['cerkez-peyniri', 'Peynir', 'Menekşe Çerkez Peyniri 400 g', '', 'Hafif tuzlu, yumuşak Çerkez peyniri.', 400, 'img/cerkez-400.jpg', 0],
    ['dil-peyniri', 'Peynir', 'Menekşe Dil Peyniri 350 g', '', 'Uzayan, katmanlı dil peyniri.', 300, 'img/dil-peyniri.jpg', 0],
    ['isli-peynir', 'Peynir', 'İsli Peynir 300 g', '', 'Hafif isli aromasıyla.', 300, 'img/isli-peynir.jpg', 0],
    ['orgu-peyniri', 'Peynir', 'Menekşe Örgü Peyniri 250 g', '', 'Elde örülen, kahvaltılık örgü peyniri.', 150, 'img/orgu-peyniri.jpg', 0],
    ['tereyagi', 'Tereyağı', 'Menekşe Tereyağı 500 g', '', 'Kahvaltıya ve yemeğe, 500 g.', 400, 'img/tereyagi.jpg', 0],
    ['comlek-yogurt', 'Yoğurt', 'Menekşe Çömlek Yoğurt 800 g', '', 'Toprak çömlekte mayalanmış yoğurt.', 300, 'img/comlek-yogurt.jpg', 0],
    ['tava-yogurt', 'Yoğurt', 'Menekşe Tava Yoğurt 2 kg', '', 'Kalabalık sofralar için 2 kg tava yoğurt.', 300, 'img/yogurt.jpg', 0]
  ];
  const ins = db.prepare('INSERT INTO products(id,cat,name,unit,descr,price,img,star,sort,updated) VALUES(?,?,?,?,?,?,?,?,?,?)');
  db.transaction(() => seed.forEach((r, i) => ins.run(...r, i, Date.now())))();
}

/* ---------- Yardımcılar ---------- */
const PROV = ['', 'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Amasya', 'Ankara', 'Antalya', 'Artvin', 'Aydın', 'Balıkesir', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkari', 'Hatay', 'Isparta', 'Mersin', 'İstanbul', 'İzmir', 'Kars', 'Kastamonu', 'Kayseri', 'Kırklareli', 'Kırşehir', 'Kocaeli', 'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Kahramanmaraş', 'Mardin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde', 'Ordu', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas', 'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Şanlıurfa', 'Uşak', 'Van', 'Yozgat', 'Zonguldak', 'Aksaray', 'Bayburt', 'Karaman', 'Kırıkkale', 'Batman', 'Şırnak', 'Bartın', 'Ardahan', 'Iğdır', 'Yalova', 'Karabük', 'Kilis', 'Osmaniye', 'Düzce'];
const COUNTRY = { TR: 'Türkiye', DE: 'Almanya', NL: 'Hollanda', GB: 'Birleşik Krallık', US: 'ABD', FR: 'Fransa', AZ: 'Azerbaycan', CY: 'Kıbrıs', BG: 'Bulgaristan', RU: 'Rusya' };
function geo(ip) {
  const g = ip ? geoip.lookup(ip) : null;
  if (!g) return { country: '', region: '', city: '' };
  const region = g.country === 'TR' && PROV[+g.region] ? PROV[+g.region] : (g.region || '');
  return { country: COUNTRY[g.country] || g.country, region, city: g.city || '' };
}
function trNow() {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const g = t => f.find(x => x.type === t).value;
  const date = `${g('year')}-${g('month')}-${g('day')}`;
  return { date, min: (+g('hour') % 24) * 60 + +g('minute'), wd: new Date(date + 'T12:00:00Z').getUTCDay() };
}
const trDateTime = ts => new Date(ts).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const trDay = d => { const [y, m, dd] = d.split('-'); return `${dd}.${m}.${y}`; };
const clean = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const slug = s => clean(s, 80).toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'urun';
const STATUS = { Paket: ['Sipariş alındı', 'Hazırlanıyor', 'Yolda', 'Teslim edildi'], 'Gel-al': ['Sipariş alındı', 'Hazırlanıyor', 'Hazır', 'Teslim edildi'] };
const statusName = o => o.status === 9 ? 'İptal' : (STATUS[o.type] || STATUS.Paket)[o.status] || '';
const PAKET = [[1020, 1080], [1080, 1140], [1140, 1200]];
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function slotOk(type, day, slot) {
  const n = trNow();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < n.date) return false;
  if (new Date(day + 'T12:00:00Z').getUTCDay() === 0) return false;
  const maxDay = new Date(n.date + 'T12:00:00Z'); maxDay.setUTCDate(maxDay.getUTCDate() + 8);
  if (day > maxDay.toISOString().slice(0, 10)) return false;
  const today = day === n.date;
  if (type === 'Paket') {
    if (today && getSet('paketKapali', { day: '' }).day === n.date) return false;
    const s = PAKET.find(x => `${hm(x[0])}–${hm(x[1])}` === slot);
    return !!s && (!today || n.min <= s[1] - 30);
  }
  const m = /^(\d{2}):(\d{2})$/.exec(slot); if (!m) return false;
  const t = +m[1] * 60 + +m[2];
  return t >= 570 && t <= 1230 && t % 30 === 0 && (!today || t >= n.min + 30);
}
const hits = new Map();
function limited(key, max, ms) {
  const now = Date.now(); const a = (hits.get(key) || []).filter(t => now - t < ms);
  a.push(now); hits.set(key, a);
  if (hits.size > 50000) for (const k of [...hits.keys()].slice(0, 10000)) hits.delete(k); /* bellek şişmesin */
  return a.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();

/* ---------- Canlı bildirim (sayfa yenilemeden) ---------- */
const streams = new Set(), printers = new Set();
function broadcast(type, data) { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const r of streams) { try { r.write(msg); } catch (e) { streams.delete(r); } } }
setInterval(() => { for (const r of streams) { try { r.write(': ping\n\n'); } catch (e) { streams.delete(r); } } }, 25000).unref();

/* ---------- Muhasebe: BizimHesap entegrasyonu ----------
   Her web siparişi BizimHesap'a satış faturası (taslak) olarak gider. Fiyatlar KDV dahil tutulur,
   KDV ürün bazında belirlenir. Sipariş kaydı BizimHesap'a bağlı değildir: BizimHesap'a ulaşılamazsa
   sipariş yine alınır, gönderim arka planda tekrar denenir. */
const BH_API = process.env.BIZIMHESAP_API || 'https://bizimhesap.com/api/b2b';
const bhFirm = () => String(getSet('bh_firm', '') || process.env.BIZIMHESAP_FIRM_ID || '').trim();
const bhAuto = () => !!bhFirm() && getSet('bh_auto', true) !== false;
const r2 = n => Math.round((+n + Number.EPSILON) * 100) / 100;
/* BizimHesap saat dilimi ekini UTC'ye çevirip 3 saat geri gösteriyor: Türkiye saati eksiz gönderilir */
const isoTR = ts => new Date(ts + 3 * 3600e3).toISOString().slice(0, 19);
function bhPayload(o, firm) {
  const items = JSON.parse(o.items || '[]'), depo = getSet('bh_depo', {}) || {};
  if (!items.length) throw new Error('Siparişte ürün yok.');
  if (items.some(i => i.price == null)) throw new Error('Siparişte fiyatı girilmemiş ürün var. Ürüne fiyat verip tekrar gönderin.');
  const details = items.map(i => {
    const p = db.prepare('SELECT * FROM products WHERE id=?').get(i.id) || {};
    const rate = +(i.kdv ?? p.kdv ?? 1);
    const total = r2(i.price * i.q), net = r2(total / (1 + rate / 100)), tax = r2(total - net);
    /* BizimHesap ürünü stok koduyla tanır: kod BizimHesap'taki stok koduyla aynıysa yeni kart açılmaz */
    const d = { productId: p.code || i.code || p.bh_code || p.bh_barcode || i.id, productName: p.bh_name || i.name, note: '', barcode: p.bh_barcode || '', taxRate: rate, quantity: i.q, unitPrice: Math.round(net / i.q * 10000) / 10000, grossPrice: net, discount: 0, net, tax, total };
    if (depo.id) d.warehouseId = depo.id;
    return d;
  });
  const sum = k => r2(details.reduce((s, d) => s + d[k], 0));
  const sm = /^(\d{2}):(\d{2})/.exec(o.slot || '');
  const deliv = /^\d{4}-\d{2}-\d{2}$/.test(o.day || '') ? Date.parse(`${o.day}T${sm ? sm[1] + ':' + sm[2] : '12:00'}:00+03:00`) : o.created;
  const pay = (o.type === 'Paket' ? 'Kapıda ' : 'Mağazada ') + String(o.pay || '').toLocaleLowerCase('tr');
  const kasa = bhKasa()[o.pay === 'Kredi kartı' ? 'kart' : 'nakit'];
  const teslim = `${o.type === 'Paket' ? 'Paket servis' : 'Gel-al'} ${trDay(o.day)} ${o.slot}`;
  return {
    firmId: firm, invoiceType: 3, /* belge no boş: faturayı müşteri BizimHesap'ta kendi numarasıyla keser, sipariş no açıklamada */
    ...(depo.id ? { warehouseId: depo.id } : {}),
    note: clean(`Web sitesi siparişi ${o.no}. ${teslim}. Ödeme: ${pay}.${kasa ? ' Tahsilat kasası: ' + kasa + '.' : ''}${depo.title ? ' Depo: ' + depo.title + '.' : ''}${o.corp ? ` Teslim alacak: ${o.name}, ${o.tel}.` : ''}${o.note ? ' Müşteri notu: ' + o.note : ''}`, 500),
    dates: { invoiceDate: isoTR(o.created), dueDate: isoTR(deliv), deliveryDate: isoTR(deliv) },
    customer: o.corp
      ? { customerId: 'web-v' + o.tax_no, title: o.corp_title, taxOffice: o.tax_office, taxNo: o.tax_no, email: o.email || '', phone: o.tel, address: o.corp_addr }
      : { customerId: 'web-' + String(o.tel).replace(/\D/g, ''), title: o.name, taxOffice: '', taxNo: '', email: o.email || '', phone: o.tel, address: o.type === 'Paket' ? clean(`${o.mah}, ${o.adr}`, 400) : 'Mağazadan teslim alacak (gel-al)' },
    details,
    amounts: { currency: 'TL', gross: sum('grossPrice'), discount: 0, net: sum('net'), tax: sum('tax'), total: sum('total') }
  };
}
const bhBusy = new Set();
function bhMark(no, st, f = {}) {
  db.prepare('UPDATE orders SET bh_status=?, bh_guid=COALESCE(?,bh_guid), bh_url=COALESCE(?,bh_url), bh_err=?, bh_tries=bh_tries+?, bh_at=? WHERE no=?')
    .run(st, f.guid ?? null, f.url ?? null, f.err || '', f.inc ? 1 : 0, Date.now(), no);
  broadcast('bh', { no, status: st });
}
const bhErrText = j => j && (j.error || j.errorText || j.Message || j.message) || '';
async function bhSend(no) {
  const firm = bhFirm(); if (!firm || bhBusy.has(no)) return;
  const o = db.prepare('SELECT * FROM orders WHERE no=?').get(no);
  if (!o || o.bh_status === 'gonderildi') return;
  bhBusy.add(no);
  try {
    let body; try { body = bhPayload(o, firm); } catch (e) { return bhMark(no, 'hata', { err: e.message }); }
    let r;
    try { r = await fetch(BH_API + '/addinvoice', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', token: firm }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) }); }
    catch (e) {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') return bhMark(no, 'belirsiz', { err: 'BizimHesap zamanında yanıt vermedi. Fatura oluşmuş olabilir; BizimHesap\'ta kontrol edin, yoksa tekrar gönderin.', inc: 1 });
      const tries = o.bh_tries + 1;
      return bhMark(no, tries >= 6 ? 'hata' : 'bekliyor', { err: 'BizimHesap\'a ulaşılamadı.' + (tries >= 6 ? ' Tekrar gönder düğmesiyle deneyin.' : ' Birkaç dakika içinde otomatik tekrar denenecek.'), inc: 1 });
    }
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
    if (r.ok && j && !bhErrText(j) && j.guid) return bhMark(no, 'gonderildi', { guid: String(j.guid), url: String(j.url || ''), inc: 1 });
    if (r.status >= 500 && o.bh_tries + 1 < 6) return bhMark(no, 'bekliyor', { err: `BizimHesap geçici hata verdi (${r.status}). Otomatik tekrar denenecek.`, inc: 1 });
    bhMark(no, 'hata', { err: 'BizimHesap: ' + (bhErrText(j) || (r.status === 200 ? 'beklenmeyen yanıt' : 'HTTP ' + r.status)), inc: 1 });
    console.error('BizimHesap yanıtı', no, r.status, txt.slice(0, 300));
  } finally { bhBusy.delete(no); }
}
/* Bekleyen gönderimler: açılışta ve 3 dakikada bir, son 3 günün siparişleri */
async function bhQueue() {
  if (!bhFirm()) return;
  const list = db.prepare("SELECT no FROM orders WHERE bh_status='bekliyor' AND created>? ORDER BY created").all(Date.now() - 3 * 864e5);
  for (const { no } of list) await bhSend(no).catch(e => console.error('BizimHesap:', e.message));
}
setTimeout(bhQueue, 8000).unref(); setInterval(bhQueue, 180e3).unref();
const BH_KEY = 'BZMHB2B724018943908D0B82491F203F'; /* BizimHesap belgesinde herkes için verilen sabit anahtar */
async function bhGet(pathname, withKey) {
  const firm = bhFirm(); if (!firm) throw new Error('BizimHesap API anahtarı girilmemiş.');
  if (!withKey) { try { return await bhGet1(pathname, firm, false); } catch (e) { if (/ulaşılamadı/.test(e.message)) throw e; return bhGet1(pathname, firm, true); } }
  return bhGet1(pathname, firm, true);
}
async function bhGet1(pathname, firm, withKey) {
  let r; try { r = await fetch(BH_API + pathname, { headers: { token: firm, ...(withKey ? { Key: BH_KEY } : {}), Accept: 'application/json' }, signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw new Error('BizimHesap\'a ulaşılamadı. Biraz sonra tekrar deneyin.'); }
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
  if (!r.ok || !j || bhErrText(j) || j.resultCode === 0) throw new Error('BizimHesap: ' + (bhErrText(j) || 'HTTP ' + r.status));
  return j;
}
const bhNorm = s => String(s || '').toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
  .replace(/(\d+)\s*(gr|gram|g)\b/g, '$1g').replace(/(\d+(?:[.,]\d+)?)\s*(kg|kilo)\b/g, (m, n) => Math.round(parseFloat(n.replace(',', '.')) * 1000) + 'g')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
async function bhWarehouses() {
  const j = await bhGet('/warehouses');
  return ((j.data && j.data.warehouses) || j.warehouses || []).map(w => ({ id: String(w.id || ''), title: String(w.title || '') })).filter(w => w.id);
}
async function bhInventory(depoId) {
  const j = await bhGet('/inventory/' + encodeURIComponent(depoId));
  const out = {}; for (const i of ((j.data && j.data.inventory) || j.inventory || [])) out[String(i.id)] = parseFloat(String(i.qty).replace(/\./g, '').replace(',', '.')) || 0;
  return out;
}
/* Eşleşmiş ürünlerin BizimHesap stok kodunu tutar; kodu boş ürüne bu kodu yazar */
async function bhSyncCodes(list) {
  list = list || await bhProducts(); const by = new Map(list.map(x => [x.id, x]));
  let n = 0;
  for (const p of db.prepare("SELECT id, code, bh_id, bh_code FROM products WHERE bh_id IS NOT NULL AND bh_id<>''").all()) {
    const q = by.get(p.bh_id); if (!q) continue;
    const code = p.code || q.code;
    if (q.code !== p.bh_code || code !== p.code) { db.prepare('UPDATE products SET bh_code=?, code=? WHERE id=?').run(q.code, code, p.id); n++; }
  }
  return n;
}
setTimeout(() => { if (bhFirm()) bhSyncCodes().catch(e => console.error('BizimHesap kod eşitleme:', e.message)); }, 5000).unref();
async function bhProducts() {
  const j = await bhGet('/products');
  return ((j.data && j.data.products) || j.products || []).map(p => ({ id: String(p.id || ''), title: String(p.title || ''), code: String(p.code || ''), barcode: String(p.barcode || ''), price: p.price ?? null, tax: p.tax ?? null, unit: p.unit || '', active: p.isActive !== 0, variant: p.variant || '' })).filter(p => p.id);
}

/* ---------- Uygulama ---------- */
const app = express();
const pubHost = req => { const h = String(req.get('host') || ''); return /^[a-z0-9.-]{3,253}(:\d{2,5})?$/i.test(h) ? h.toLowerCase() : 'omeshursutlac.up.railway.app'; };
/* Bir istek beklenmedik bir hata verirse sunucu çökmesin: tüm rotalardaki hatalar hata yakalayıcıya gider */
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  const orig = app[m].bind(app);
  app[m] = (route, ...hs) => hs.length ? orig(route, ...hs.map(h => typeof h === 'function' && h.length < 4 ? (req, res, next) => { try { const r = h(req, res, next); if (r && typeof r.catch === 'function') r.catch(next); } catch (e) { next(e); } } : h)) : orig(route);
}
process.on('unhandledRejection', e => console.error('Yakalanmamış hata:', e && e.message));
/* Gerçek ziyaretçi IP'si: yalnızca sunucunun kendi iç ağındaki vekil sunuculara güvenilir.
   Böylece biri "X-Forwarded-For" başlığına sahte IP yazarak deneme sınırlarını aşamaz. */
const isInternalIp = ip => { ip = String(ip || '').replace(/^::ffff:/, ''); return ip === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) || /^(f[cd]|fe80)/i.test(ip); };
/* Railway: bağlantı iç ağdan gelir (1. adım), X-Forwarded-For'un sonundaki adres Railway'in kenar sunucusudur (2. adım).
   Ziyaretçinin gerçek IP'si bunların hemen önündeki adrestir; daha soldaki (ziyaretçinin uydurabileceği) değerlere bakılmaz. */
app.set('trust proxy', 2);
app.disable('x-powered-by');
app.use(compression({ filter: (req, res) => !req.path.startsWith('/api/admin/events') && compression.filter(req, res) }));
app.use(express.json({ limit: '200kb' }));
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  /* İçerik güvenlik politikası: yalnızca sitenin kendi dosyaları çalışır, dışarıdan kod enjekte edilemez */
  res.set('Content-Security-Policy', `default-src 'self'; script-src 'self' 'unsafe-hashes' ${PRINT_HASH}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'`);
  res.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (req.path.startsWith('/api/admin')) res.set('Cache-Control', 'no-store');
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (/^\/(panel|api)(\/|$)/.test(req.path)) res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});

const pubProduct = p => ({ id: p.id, cat: p.cat, name: p.name, unit: p.unit || '', desc: p.descr || '', price: p.price, oldPrice: p.old_price && p.price && p.old_price > p.price ? p.old_price : null, img: p.img || '', star: !!p.star, off: !!p.off, icindekiler: p.icindekiler || '', alerjen: p.alerjen || '', saklama: p.saklama || '', uretici: p.uretici || '' });

app.get('/api/products', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(db.prepare('SELECT * FROM products WHERE active=1 ORDER BY star DESC, sort, name').all().map(pubProduct));
});
app.get('/api/settings', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ paketKapali: getSet('paketKapali', { day: '' }).day === trNow().date });
});

/* Sipariş öncesi yasal metinler: sepet ve formdaki bilgilerle doldurulmuş hâli */
function contractData(b) {
  const type = b.type === 'Gel-al' ? 'Gel-al' : 'Paket', items = [];
  for (const it of (Array.isArray(b.items) ? b.items.slice(0, 40) : [])) {
    const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(String(it.id)); const q = Math.floor(+it.q);
    if (p && q >= 1 && q <= 50) items.push({ name: p.name, unit: p.unit || '', q, price: p.price });
  }
  const corp = b.corp === true || b.corp === '1';
  return { type, name: clean(b.name, 80), tel: clean(b.tel, 20), email: clean(b.email, 120), mah: clean(b.mah, 80), adr: clean(b.adr, 300), day: /^\d{4}-\d{2}-\d{2}$/.test(String(b.day)) ? String(b.day) : trNow().date, slot: clean(b.slot, 20) || '-', pay: b.pay === 'Kredi kartı' ? 'Kredi kartı' : 'Nakit',
    corp, corpTitle: corp ? clean(b.corpTitle, 150) : '', taxOffice: corp ? clean(b.taxOffice, 80) : '', taxNo: corp ? clean(b.taxNo, 20) : '', corpAddr: corp ? clean(b.corpAddr, 300) : '',
    items, total: items.length && items.every(i => i.price) ? items.reduce((s, i) => s + i.price * i.q, 0) : null };
}
app.post('/api/contract/preview', (req, res) => {
  if (limited('c' + req.ip, 60, 600e3)) return res.status(429).json({ error: 'Çok fazla deneme.' });
  const d = contractData(req.body || {});
  res.json({ obf: SZ.onBilgilendirme(d), mss: SZ.mesafeliSozlesme(d) });
});
const sellerExtra = () => { const x = getSet('seller_extra', {}) || {}; SZ.SELLER.kep = x.kep || ''; SZ.SELLER.oda = x.oda || ''; };
sellerExtra();
app.get('/api/seller', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(SZ.SELLER); });
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/* Sözleşme bağlantısı tahmin edilemeyen bir anahtarla açılır (telefonun son 4 hanesi yetmez) */
const PRINT_HASH = "'sha256-" + crypto.createHash('sha256').update('print()').digest('base64') + "'";
app.get('/sozlesme/:no', (req, res) => {
  if (limited('s' + req.ip, 20, 600e3)) return res.status(429).send('Çok fazla deneme. Lütfen biraz sonra tekrar deneyin.');
  const o = db.prepare('SELECT * FROM orders WHERE no=?').get(clean(req.params.no, 20).toUpperCase());
  if (!o || !o.contract || !o.ctoken || !safeEq(clean(req.query.k, 40), o.ctoken)) return res.status(404).send('Sözleşme bulunamadı. Siparişinizi onayladığınız sayfadaki bağlantıyı kullanın.');
  res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex');
  res.set('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; script-src 'unsafe-hashes' ${PRINT_HASH}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
  res.type('html').send(o.contract);
});
app.post('/api/orders', (req, res) => {
  if (limited('o' + req.ip, 8, 600e3)) return res.status(429).json({ error: 'Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.' });
  const b = req.body || {};
  if (b.website) return res.status(400).json({ error: 'Sipariş alınamadı.' }); /* robot tuzağı: insanlar bu gizli alanı görmez */
  const type = b.type === 'Gel-al' ? 'Gel-al' : 'Paket';
  const name = clean(b.name, 80), tel = clean(b.tel, 20).replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '');
  const mah = type === 'Paket' ? clean(b.mah, 80) : '', adr = type === 'Paket' ? clean(b.adr, 300) : '';
  const pay = b.pay === 'Kredi kartı' ? 'Kredi kartı' : 'Nakit';
  if (name.length < 3) return res.status(400).json({ error: 'Lütfen adınızı ve soyadınızı yazın.' });
  if (!/^5\d{9}$/.test(tel)) return res.status(400).json({ error: 'Lütfen 05 ile başlayan cep telefonunuzu yazın.' });
  /* Başkası adına yığınla sahte sipariş verilmesin: aynı telefonla en fazla 3 açık sipariş */
  if (db.prepare("SELECT COUNT(*) c FROM orders WHERE tel=? AND status IN (0,1,2) AND created>?").get('0' + tel, Date.now() - 3 * 864e5).c >= 3) return res.status(429).json({ error: 'Bu telefon numarasıyla bekleyen 3 siparişiniz var. Yeni sipariş için lütfen 0532 152 41 37\'yi arayın.' });
  const email = clean(b.email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Lütfen geçerli bir e-posta adresi yazın.' });
  if (type === 'Paket' && (mah.length < 2 || adr.length < 8)) return res.status(400).json({ error: 'Paket servis için mahalle ve açık adres gerekli.' });
  const corp = b.corp === true || b.corp === '1' ? 1 : 0;
  const corpTitle = corp ? clean(b.corpTitle, 150) : '', taxOffice = corp ? clean(b.taxOffice, 80) : '', taxNo = corp ? clean(b.taxNo, 20).replace(/\D/g, '') : '', corpAddr = corp ? clean(b.corpAddr, 300) : '';
  if (corp) {
    if (corpTitle.length < 2) return res.status(400).json({ error: 'Kurumsal fatura için firma ünvanını yazın.' });
    if (taxOffice.length < 2) return res.status(400).json({ error: 'Kurumsal fatura için vergi dairesini yazın.' });
    if (!/^\d{10,11}$/.test(taxNo)) return res.status(400).json({ error: 'Vergi numarası 10, TC kimlik numarası 11 haneli olmalı.' });
    if (corpAddr.length < 8) return res.status(400).json({ error: 'Kurumsal fatura için fatura adresini yazın.' });
  }
  if (!slotOk(type, String(b.day), String(b.slot))) return res.status(400).json({ error: 'Seçtiğiniz gün veya saat artık uygun değil. Lütfen başka bir saat seçin.' });
  if (b.contract !== true) return res.status(400).json({ error: 'Devam etmek için Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi onay kutusunu işaretleyin.' });
  const list = Array.isArray(b.items) ? b.items.slice(0, 40) : [];
  const items = [];
  for (const it of list) {
    const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(String(it.id));
    const q = Math.floor(+it.q);
    if (!p || p.off || !(q >= 1 && q <= 50)) return res.status(400).json({ error: 'Sepetinizdeki bir ürün artık satışta değil. Lütfen sepetinizi kontrol edin.' });
    items.push({ id: p.id, code: p.code || '', name: p.name, q, price: p.price, old: p.old_price && p.price && p.old_price > p.price ? p.old_price : null, kdv: p.kdv ?? 1 });
  }
  if (!items.length) return res.status(400).json({ error: 'Sepetiniz boş.' });
  const total = items.every(i => i.price) ? items.reduce((s, i) => s + i.price * i.q, 0) : null;
  const n = trNow(); const ymd = n.date.slice(2).replace(/-/g, '');
  const g = geo(req.ip);
  const no = db.transaction(() => {
    const c = db.prepare('SELECT COUNT(*) c FROM orders WHERE no LIKE ?').get(`MS-${ymd}-%`).c;
    const no = `MS-${ymd}-${String(c + 1).padStart(3, '0')}`;
    const now = Date.now();
    const contract = SZ.fullDoc({ type, name, tel: '0' + tel, email, mah, adr, day: String(b.day), slot: String(b.slot), pay, corp: !!corp, corpTitle, taxOffice, taxNo, corpAddr, items: items.map(i => ({ name: i.name, unit: (db.prepare('SELECT unit FROM products WHERE id=?').get(i.id) || {}).unit || '', q: i.q, price: i.price })), total },
      `Sipariş ${no}: Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi`, `Alıcı tarafından ${trDateTime(now)} tarihinde elektronik ortamda onaylanmıştır.`);
    db.prepare('INSERT INTO orders(no,created,type,day,slot,pay,name,tel,mah,adr,note,items,total,status,city,bh_status,email,corp,corp_title,corp_addr,tax_office,tax_no,contract,contract_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,?,?,?)')
      .run(no, now, type, String(b.day), String(b.slot), pay, name, '0' + tel, mah, adr, clean(b.note, 200), JSON.stringify(items), total, g.region || g.city, bhAuto() ? 'bekliyor' : '', email, corp, corpTitle, corpAddr, taxOffice, taxNo, contract, now);
    db.prepare('UPDATE orders SET ctoken=? WHERE no=?').run(crypto.randomBytes(18).toString('base64url'), no);
    return no;
  })();
  broadcast('order', { no, type, name, total, created: Date.now() });
  res.json({ no, total, k: db.prepare('SELECT ctoken FROM orders WHERE no=?').get(no).ctoken, items: items.map(({ kdv, code, old, ...i }) => i) });
  if (bhAuto()) setImmediate(() => bhSend(no).catch(e => console.error('BizimHesap:', e.message)));
});

app.get('/api/track', (req, res) => {
  if (limited('t' + req.ip, 30, 600e3)) return res.status(429).json({ error: 'Çok fazla deneme.' });
  const no = clean(req.query.no, 20).toUpperCase();
  if (limited('tn' + no, 15, 3600e3)) return res.status(429).json({ error: 'Bu sipariş için çok fazla deneme yapıldı. 1 saat sonra tekrar deneyin.' });
  const o = db.prepare('SELECT * FROM orders WHERE no=?').get(no);
  if (!o || !safeEq(o.tel.slice(-4), clean(req.query.t, 4))) return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  res.json({ no: o.no, type: o.type, day: o.day, slot: o.slot, status: o.status });
});

/* E-bülten kapalı: ticari elektronik ileti için açık onay ve İYS kaydı gerekir (6563 sayılı Kanun) */
app.post('/api/subscribe', (req, res) => res.status(410).json({ error: 'E-bülten şu an kapalı.' }));

app.post('/api/visit', (req, res) => {
  res.status(204).end();
  try {
    if (limited('v' + req.ip, 60, 600e3)) return;
    const ua = String(req.get('user-agent') || '');
    if (/bot|crawl|spider|preview|facebookexternalhit|whatsapp|slurp/i.test(ua)) return;
    const n = trNow(); const g = geo(req.ip);
    const vid = crypto.createHash('sha256').update(SECRET + n.date + req.ip + ua).digest('hex').slice(0, 16);
    const device = /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'Telefon' : 'Bilgisayar';
    let ref = clean(req.body && req.body.ref, 200);
    try { ref = ref ? new URL(ref).hostname.replace(/^www\./, '') : ''; } catch (e) { ref = ''; }
    if (ref && ref === req.hostname) ref = '';
    db.prepare('INSERT INTO visits(ts,day,vid,path,ref,country,region,city,device) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(Date.now(), n.date, vid, clean(req.body && req.body.path, 60), ref, g.country, g.region, g.city, device);
  } catch (e) { /* ziyaret kaydı siteyi etkilemez */ }
});

/* ---------- Yönetim: oturum ---------- */
const needsSetup = () => db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
function auth(req, res, next) {
  const h = req.get('authorization') || '';
  try {
    const t = jwt.verify(h.replace(/^Bearer /, ''), SECRET, { algorithms: ['HS256'] });
    if (t.sse) throw new Error('kapsam');
    const u = db.prepare('SELECT id,username,name,role,tv FROM users WHERE id=?').get(t.id);
    if (!u || (t.tv || 0) !== (u.tv || 0)) throw new Error('yok');
    delete u.tv;
    req.user = u; next();
  } catch (e) { res.status(401).json({ error: 'Oturumunuzun süresi doldu. Lütfen yeniden giriş yapın.' }); }
}
const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gerekir.' });
const token = u => jwt.sign({ id: u.id, tv: db.prepare('SELECT tv FROM users WHERE id=?').get(u.id).tv || 0 }, SECRET, { algorithm: 'HS256', expiresIn: '30d' });
const pwOk = p => typeof p === 'string' && p.length >= 10 && p.length <= 100;
const DUMMY_HASH = bcrypt.hashSync('yok-boyle-bir-sifre', 10);

app.get('/api/auth/state', (req, res) => res.json({ needsSetup: needsSetup() }));
app.post('/api/auth/setup', (req, res) => {
  if (!needsSetup()) return res.status(403).json({ error: 'Kurulum zaten yapılmış.' });
  /* Boş sistemi ilk gelen ele geçirmesin: kurulum için sunucudaki gizli anahtar gerekir */
  if (!process.env.SETUP_KEY || !safeEq(String((req.body || {}).setupKey || ''), process.env.SETUP_KEY)) return res.status(403).json({ error: 'Kurulum kapalı. Yönetim hesabını sunucu ayarından (ADMIN_RESET) oluşturun.' });
  const { username, password, name } = req.body || {};
  const un = clean(username, 40).toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(un)) return res.status(400).json({ error: 'Kullanıcı adı en az 3 karakter olmalı; harf, rakam, nokta veya tire kullanın.' });
  if (!pwOk(password)) return res.status(400).json({ error: 'Şifre en az 10 karakter olmalı.' });
  const r = db.prepare('INSERT INTO users(username,name,pass,role,created) VALUES(?,?,?,?,?)').run(un, clean(name, 60) || un, bcrypt.hashSync(password, 10), 'admin', Date.now());
  const u = db.prepare('SELECT id,username,name,role FROM users WHERE id=?').get(r.lastInsertRowid);
  res.json({ token: token(u), user: u });
});
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body || {};
  const un = clean(username, 40).toLowerCase();
  if (limited('l' + req.ip, 10, 900e3) || limited('lu' + un, 30, 900e3)) return res.status(429).json({ error: 'Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.' });
  const u = db.prepare('SELECT * FROM users WHERE username=?').get(un);
  const okPw = await bcrypt.compare(String(password || '').slice(0, 100), u ? u.pass : DUMMY_HASH);
  if (!u || !okPw) return res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
  res.json({ token: token(u), user: { id: u.id, username: u.username, name: u.name, role: u.role } });
});
/* Canlı bildirim bağlantısı için yalnızca bu işe yarayan kısa ömürlü bilet (asıl oturum anahtarı adres satırına yazılmaz) */
app.post('/api/admin/events/ticket', auth, (req, res) => res.json({ ticket: jwt.sign({ id: req.user.id, tv: db.prepare('SELECT tv FROM users WHERE id=?').get(req.user.id).tv || 0, sse: 1 }, SECRET, { algorithm: 'HS256', expiresIn: '12h' }) }));
app.get('/api/admin/events', (req, res) => {
  try {
    const t = jwt.verify(String(req.query.ticket || ''), SECRET, { algorithms: ['HS256'] });
    const u = db.prepare('SELECT tv FROM users WHERE id=?').get(t.id);
    if (!t.sse || !u || (t.tv || 0) !== (u.tv || 0)) throw 0;
  } catch (e) { return res.status(401).end(); }
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders(); res.write('retry: 5000\n: hazir\n\n'); streams.add(res);
  if (req.query.printer === '1') printers.add(res);
  req.on('close', () => { streams.delete(res); printers.delete(res); });
});
app.use('/api/admin', auth);
app.get('/api/admin/me', (req, res) => res.json(req.user));

/* ---------- Yönetim: özet ---------- */
app.get('/api/admin/stats', (req, res) => {
  const days = Math.min(365, Math.max(1, +req.query.days || 30));
  const n = trNow(); const d0 = new Date(n.date + 'T12:00:00Z'); d0.setUTCDate(d0.getUTCDate() - (days - 1));
  const from = d0.toISOString().slice(0, 10);
  const byDay = db.prepare('SELECT day, COUNT(*) views, COUNT(DISTINCT vid) visitors FROM visits WHERE day>=? GROUP BY day').all(from);
  const series = []; for (let i = 0; i < days; i++) { const x = new Date(d0); x.setUTCDate(x.getUTCDate() + i); const k = x.toISOString().slice(0, 10); const r = byDay.find(y => y.day === k); series.push({ day: k, views: r ? r.views : 0, visitors: r ? r.visitors : 0 }); }
  const q = sql => db.prepare(sql).all(from);
  const ord = db.prepare('SELECT COUNT(*) c, COALESCE(SUM(total),0) s FROM orders WHERE status!=9 AND created>=?').get(Date.parse(from + 'T00:00:00+03:00'));
  res.json({
    series,
    totals: db.prepare('SELECT COUNT(*) views, COUNT(DISTINCT vid||day) visitors FROM visits WHERE day>=?').get(from),
    today: db.prepare('SELECT COUNT(*) views, COUNT(DISTINCT vid) visitors FROM visits WHERE day=?').get(n.date),
    regions: q("SELECT CASE WHEN region!='' THEN region WHEN city!='' THEN city ELSE 'Bilinmiyor' END name, country, COUNT(DISTINCT vid||day) visitors FROM visits WHERE day>=? GROUP BY name, country ORDER BY visitors DESC LIMIT 12"),
    cities: q("SELECT city name, region, COUNT(DISTINCT vid||day) visitors FROM visits WHERE day>=? AND city!='' GROUP BY city, region ORDER BY visitors DESC LIMIT 10"),
    devices: q('SELECT device name, COUNT(DISTINCT vid||day) visitors FROM visits WHERE day>=? GROUP BY device ORDER BY visitors DESC'),
    refs: q("SELECT ref name, COUNT(*) views FROM visits WHERE day>=? AND ref!='' GROUP BY ref ORDER BY views DESC LIMIT 8"),
    orders: { count: ord.c, revenue: ord.s, open: db.prepare('SELECT COUNT(*) c FROM orders WHERE status IN (0,1,2)').get().c, newCount: db.prepare('SELECT COUNT(*) c FROM orders WHERE status=0').get().c },
    subs: db.prepare('SELECT COUNT(*) c FROM subs').get().c
  });
});

/* ---------- Yönetim: siparişler ---------- */
const rowOrder = ({ contract, ...o }) => ({ ...o, hasContract: !!contract, items: JSON.parse(o.items || '[]'), statusName: statusName(o) });
function findOrders(qs) {
  const w = [], a = [];
  if (qs.type === 'Paket' || qs.type === 'Gel-al') { w.push('type=?'); a.push(qs.type); }
  if (qs.status === 'acik') w.push('status IN (0,1,2)');
  else if (qs.status === 'tamam') w.push('status=3');
  else if (qs.status === 'iptal') w.push('status=9');
  if (/^\d{4}-\d{2}-\d{2}$/.test(qs.from || '')) { w.push('created>=?'); a.push(Date.parse(qs.from + 'T00:00:00+03:00')); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(qs.to || '')) { w.push('created<?'); a.push(Date.parse(qs.to + 'T00:00:00+03:00') + 864e5); }
  if (qs.q) { w.push('(no LIKE ? OR name LIKE ? OR tel LIKE ? OR email LIKE ?)'); const s = '%' + clean(qs.q, 40) + '%'; a.push(s, s, s, s); }
  return db.prepare(`SELECT * FROM orders ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY created DESC LIMIT 1000`).all(...a).map(rowOrder);
}
app.get('/api/admin/orders', (req, res) => res.json(findOrders(req.query)));
/* Uzaktan fiş: telefondan basılan fiş, dükkândaki fiş bilgisayarına gider */
app.post('/api/admin/orders/:no/yazdir', (req, res) => {
  if (!db.prepare('SELECT 1 FROM orders WHERE no=?').get(req.params.no)) return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  if (!printers.size) return res.status(409).json({ error: 'Dükkândaki fiş bilgisayarı şu an açık değil. Uygulamayı orada açıp Ayarlar\'dan "Yeni siparişte fiş yazdır"ı açın.' });
  const msg = `event: print\ndata: ${JSON.stringify({ no: req.params.no })}\n\n`;
  for (const r of printers) { try { r.write(msg); } catch (e) { printers.delete(r); } }
  res.json({ ok: true, printers: printers.size });
});
app.get('/api/admin/orders/:no/sozlesme', (req, res) => {
  const o = db.prepare('SELECT contract FROM orders WHERE no=?').get(req.params.no);
  if (!o || !o.contract) return res.status(404).json({ error: 'Bu sipariş için kayıtlı sözleşme yok (sözleşme onayı eklenmeden önce verilmiş).' });
  res.type('html').send(o.contract);
});
app.get('/api/admin/orders/:no', (req, res, next) => { if (!/^MS-/.test(req.params.no)) return next(); const o = db.prepare('SELECT * FROM orders WHERE no=?').get(req.params.no); o ? res.json(rowOrder(o)) : res.status(404).json({ error: 'Sipariş bulunamadı.' }); });
app.patch('/api/admin/orders/:no', (req, res) => {
  const s = +req.body.status;
  if (![0, 1, 2, 3, 9].includes(s)) return res.status(400).json({ error: 'Geçersiz durum.' });
  const r = db.prepare('UPDATE orders SET status=? WHERE no=?').run(s, req.params.no);
  if (!r.changes) return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  const o = rowOrder(db.prepare('SELECT * FROM orders WHERE no=?').get(req.params.no));
  broadcast('status', { no: o.no, status: o.status });
  res.json(o);
});

app.post('/api/admin/orders/:no/bizimhesap', async (req, res) => {
  if (!bhFirm()) return res.status(400).json({ error: 'Önce Ayarlar bölümünden BizimHesap API anahtarını girin.' });
  const o = db.prepare('SELECT * FROM orders WHERE no=?').get(req.params.no);
  if (!o) return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  if (o.bh_status === 'gonderildi') return res.status(409).json({ error: 'Bu sipariş BizimHesap\'a zaten gönderildi.' });
  if (bhBusy.has(o.no)) return res.status(409).json({ error: 'Gönderim sürüyor, birkaç saniye bekleyin.' });
  db.prepare("UPDATE orders SET bh_status='bekliyor', bh_tries=0 WHERE no=?").run(o.no);
  await bhSend(o.no).catch(() => {});
  res.json(rowOrder(db.prepare('SELECT * FROM orders WHERE no=?').get(o.no)));
});
app.post('/api/admin/orders/:no/bizimhesap-iptal', async (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE no=?').get(req.params.no);
  if (!o) return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  if (o.bh_status !== 'gonderildi' || !o.bh_guid) return res.status(400).json({ error: 'Bu sipariş BizimHesap\'ta kayıtlı değil.' });
  let r; try { r = await fetch(BH_API + '/cancelinvoice', { method: 'POST', headers: { 'Content-Type': 'application/json', token: bhFirm() }, body: JSON.stringify({ firmId: bhFirm(), guid: o.bh_guid }), signal: AbortSignal.timeout(20000) }); }
  catch (e) { return res.status(502).json({ error: 'BizimHesap\'a ulaşılamadı. Biraz sonra tekrar deneyin.' }); }
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
  if (!r.ok || bhErrText(j)) return res.status(502).json({ error: 'BizimHesap: ' + (bhErrText(j) || 'HTTP ' + r.status) });
  bhMark(o.no, 'iptal');
  res.json(rowOrder(db.prepare('SELECT * FROM orders WHERE no=?').get(o.no)));
});

/* Excel: muhasebe programına aktarılabilir satır satır sipariş dökümü */
async function orderWorkbook(orders, title) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'O Meşhur Sütlaç'; wb.created = new Date();
  const navy = 'FF0E1C44', gold = 'FFC9A14A';
  const head = (ws) => { const r = ws.getRow(1); r.font = { bold: true, color: { argb: 'FFFFFFFF' } }; r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: navy } }; r.alignment = { vertical: 'middle' }; r.height = 22; ws.views = [{ state: 'frozen', ySplit: 1 }]; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } }; };
  const s1 = wb.addWorksheet('Siparişler');
  s1.columns = [
    { header: 'Sipariş No', key: 'no', width: 16 }, { header: 'Sipariş Tarihi', key: 'dt', width: 18 }, { header: 'Teslim Şekli', key: 'type', width: 13 },
    { header: 'Teslim Günü', key: 'day', width: 13 }, { header: 'Teslim Saati', key: 'slot', width: 13 }, { header: 'Müşteri', key: 'name', width: 22 },
    { header: 'Telefon', key: 'tel', width: 14 }, { header: 'E-posta', key: 'email', width: 24 }, { header: 'Mahalle', key: 'mah', width: 16 }, { header: 'Adres', key: 'adr', width: 36 },
    { header: 'Ürün Kodu', key: 'pid', width: 16 }, { header: 'Ürün', key: 'pname', width: 30 }, { header: 'Adet', key: 'q', width: 7 },
    { header: 'KDV %', key: 'kdv', width: 7 }, { header: 'Birim Fiyat (KDV Dahil)', key: 'price', width: 14, style: { numFmt: '#,##0.00 "₺"' } }, { header: 'Tutar (KDV Dahil)', key: 'line', width: 14, style: { numFmt: '#,##0.00 "₺"' } },
    { header: 'Ödeme', key: 'pay', width: 18 }, { header: 'Durum', key: 'st', width: 14 }, { header: 'Not', key: 'note', width: 24 },
    { header: 'Fatura Türü', key: 'ft', width: 11 }, { header: 'Firma Ünvanı', key: 'ct', width: 28 }, { header: 'Vergi Dairesi', key: 'vd', width: 16 }, { header: 'Vergi / TC No', key: 'vn', width: 14 }, { header: 'Fatura Adresi', key: 'fa', width: 36 }
  ];
  const corpCols = o => ({ ft: o.corp ? 'Kurumsal' : 'Bireysel', ct: o.corp_title || '', vd: o.tax_office || '', vn: o.tax_no || '', fa: o.corp_addr || '' });
  for (const o of orders) for (const i of o.items) s1.addRow({ no: o.no, dt: trDateTime(o.created), type: o.type === 'Paket' ? 'Paket servis' : 'Gel-al', day: trDay(o.day), slot: o.slot, name: o.name, tel: o.tel, email: o.email || '', mah: o.mah, adr: o.adr, pid: i.code || i.id, pname: i.name, q: i.q, kdv: i.kdv ?? 1, price: i.price ?? null, line: i.price ? i.price * i.q : null, pay: (o.type === 'Paket' ? 'Kapıda ' : 'Mağazada ') + o.pay.toLocaleLowerCase('tr'), st: statusName(o), note: o.note, ...corpCols(o) });
  head(s1);
  const s2 = wb.addWorksheet('Sipariş Özeti');
  s2.columns = [{ header: 'Sipariş No', key: 'no', width: 16 }, { header: 'Sipariş Tarihi', key: 'dt', width: 18 }, { header: 'Müşteri', key: 'name', width: 22 }, { header: 'Telefon', key: 'tel', width: 14 }, { header: 'Teslim', key: 't', width: 30 }, { header: 'Ürünler', key: 'items', width: 48 }, { header: 'Toplam (KDV Dahil)', key: 'total', width: 16, style: { numFmt: '#,##0.00 "₺"' } }, { header: 'Ödeme', key: 'pay', width: 18 }, { header: 'Durum', key: 'st', width: 14 }];
  for (const o of orders) s2.addRow({ no: o.no, dt: trDateTime(o.created), name: o.name, tel: o.tel, t: `${o.type === 'Paket' ? 'Paket servis' : 'Gel-al'} ${trDay(o.day)} ${o.slot}`, items: o.items.map(i => `${i.q} x ${i.name}`).join(', '), total: o.total, pay: (o.type === 'Paket' ? 'Kapıda ' : 'Mağazada ') + o.pay.toLocaleLowerCase('tr'), st: statusName(o) });
  head(s2);
  const sum = orders.filter(o => o.status !== 9).reduce((s, o) => s + (o.total || 0), 0);
  const r = s2.addRow({ no: 'TOPLAM', total: sum }); r.font = { bold: true }; r.getCell('total').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: gold } };
  wb.title = title;
  return wb.xlsx.writeBuffer();
}
const sendXlsx = (res, buf, name) => { res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.set('Content-Disposition', `attachment; filename="${name}"`); res.send(Buffer.from(buf)); };
app.get('/api/admin/orders/export.xlsx', async (req, res) => {
  const list = findOrders(req.query);
  sendXlsx(res, await orderWorkbook(list, 'Siparişler'), `siparisler-${trNow().date}.xlsx`);
});
app.get('/api/admin/orders/:no/export.xlsx', async (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE no=?').get(req.params.no);
  if (!o) return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  sendXlsx(res, await orderWorkbook([rowOrder(o)], o.no), `siparis-${o.no}.xlsx`);
});

/* ---------- Yönetim: ürünler ---------- */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 }, fileFilter: (req, f, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(f.mimetype)) });
async function saveImage(file, id) {
  if (!file) return null;
  const name = `${id}-${Date.now().toString(36)}.webp`;
  await sharp(file.buffer, { limitInputPixels: 40e6 }).rotate().resize(1000, 750, { fit: 'cover', position: 'attention' }).webp({ quality: 82 }).toFile(path.join(UPLOADS, name));
  return '/uploads/' + name;
}
function productFields(b) {
  const price = b.price === '' || b.price == null ? null : Math.round(+String(b.price).replace(',', '.') * 100) / 100;
  if (price != null && !(price >= 0 && price < 1e6)) throw new Error('Fiyatı rakamla yazın.');
  const old = b.oldPrice === '' || b.oldPrice == null ? null : Math.round(+String(b.oldPrice).replace(',', '.') * 100) / 100;
  if (old != null && !(old >= 0 && old < 1e6)) throw new Error('İndirimsiz fiyatı rakamla yazın.');
  if (old != null && (price == null || old <= price)) throw new Error('Üstü çizili fiyat, satış fiyatından yüksek olmalı.');
  const cat = clean(b.cat, 40); const name = clean(b.name, 90);
  if (name.length < 2) throw new Error('Ürün adı gerekli.');
  if (cat.length < 2) throw new Error('Kategori gerekli.');
  let kdv; if (b.kdv !== undefined && b.kdv !== '') { kdv = Math.round(+String(b.kdv).replace(',', '.') * 100) / 100; if (!(kdv >= 0 && kdv <= 100)) throw new Error('KDV oranını 0 ile 100 arasında yazın.'); }
  const code = b.code === undefined ? undefined : clean(b.code, 40);
  const bh = b.bhId === undefined ? undefined : { id: clean(b.bhId, 64), name: clean(b.bhName, 200), barcode: clean(b.bhBarcode, 64), code: clean(b.bhCode, 40) };
  const food = b.icindekiler === undefined ? undefined : { icindekiler: clean(b.icindekiler, 1000), alerjen: clean(b.alerjen, 300), saklama: clean(b.saklama, 200), uretici: clean(b.uretici, 300) };
  return { food, cat, name, unit: clean(b.unit, 60), descr: clean(b.desc, 300), price, old_price: old, star: b.star === '1' || b.star === true ? 1 : 0, off: b.off === '1' || b.off === true ? 1 : 0, sort: Math.floor(+b.sort || 0), kdv, bh, code };
}
/* İndirim kuralı (Ticari Reklam ve Haksız Ticari Uygulamalar Yönetmeliği): üstü çizili fiyat, indirimden önceki 30 günde uygulanan en düşük fiyatı geçemez.
   Bunu denetlemek için her ürünün satış fiyatı değiştikçe kaydedilir. */
db.exec('CREATE TABLE IF NOT EXISTS price_log (pid TEXT NOT NULL, price REAL NOT NULL, at INTEGER NOT NULL)');
const logPrice = (pid, price) => { if (price == null) return; const l = db.prepare('SELECT price FROM price_log WHERE pid=? ORDER BY at DESC LIMIT 1').get(pid); if (!l || l.price !== price) db.prepare('INSERT INTO price_log(pid,price,at) VALUES(?,?,?)').run(pid, price, Date.now()); };
for (const p of db.prepare('SELECT id, price, old_price, disc_since FROM products WHERE active=1').all()) {
  logPrice(p.id, p.price);
  if (p.old_price && p.price && p.old_price > p.price && !p.disc_since) db.prepare('UPDATE products SET disc_since=? WHERE id=?').run(Date.now(), p.id);
}
const D30 = 30 * 864e5;
const trTL = n => n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
/* p: kayıtlı ürün (yeni üründe null), f: kaydedilecek alanlar; disc_since değerini döndürür */
function discCheck(p, f) {
  if (f.old_price == null) return null;
  const now = Date.now(), wasDisc = p && p.old_price && p.price && p.old_price > p.price;
  if (!p) throw new Error('Yeni üründe indirim gösterilemez. Önce normal fiyatla satışa açın; indirimi daha sonra ekleyin.');
  if (wasDisc && p.old_price === f.old_price) return p.disc_since || now;
  const since = wasDisc ? (p.disc_since || now) : now;
  const row = db.prepare('SELECT MIN(price) m FROM price_log WHERE pid=? AND at>=? AND at<=?').get(p.id, since - D30, since);
  let min = row && row.m != null ? row.m : null;
  if (!wasDisc && p.price != null) min = min == null ? p.price : Math.min(min, p.price);
  if (min != null && f.old_price > min) throw new Error(`Üstü çizili fiyat en fazla ${trTL(min)} olabilir. Yasa gereği indirimden önceki 30 günde uygulanan en düşük fiyatı geçemez.`);
  return since;
}
const adminProduct = p => ({ ...pubProduct(p), sort: p.sort, updated: p.updated, kdv: p.kdv ?? 1, code: p.code || '', bhCode: p.bh_code || '', bhId: p.bh_id || '', bhName: p.bh_name || '', bhBarcode: p.bh_barcode || '' });
app.get('/api/admin/products', (req, res) => res.json(db.prepare('SELECT * FROM products WHERE active=1 ORDER BY star DESC, sort, name').all().map(adminProduct)));
app.post('/api/admin/products', upload.single('image'), async (req, res) => {
  try {
    const f = productFields(req.body || {}); discCheck(null, f);
    let id = slug(f.name); if (db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) id += '-' + Date.now().toString(36).slice(-4);
    const img = await saveImage(req.file, id);
    db.prepare('INSERT INTO products(id,cat,name,unit,descr,price,old_price,img,star,off,sort,updated,kdv,bh_id,bh_name,bh_barcode,code,bh_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, f.cat, f.name, f.unit, f.descr, f.price, f.old_price, img || '', f.star, f.off, f.sort || 999, Date.now(), f.kdv ?? getSet('kdv_default', 1), f.bh ? f.bh.id : '', f.bh ? f.bh.name : '', f.bh ? f.bh.barcode : '', f.code || (f.bh ? f.bh.code : '') || '', f.bh ? f.bh.code : '');
    logPrice(id, f.price);
    if (f.food) db.prepare('UPDATE products SET icindekiler=?, alerjen=?, saklama=?, uretici=? WHERE id=?').run(f.food.icindekiler, f.food.alerjen, f.food.saklama, f.food.uretici, id);
    res.json(adminProduct(db.prepare('SELECT * FROM products WHERE id=?').get(id)));
  } catch (e) { res.status(400).json({ error: e && e.userMsg !== false && !/vips|sharp|Input|unsupported|corrupt/i.test(e.message || '') ? (e.message || 'Ürün kaydedilemedi.') : 'Görsel okunamadı. JPG, PNG veya WEBP bir fotoğraf seçin.' }); }
});
app.put('/api/admin/products/:id', upload.single('image'), async (req, res) => {
  try {
    const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Ürün bulunamadı.' });
    const f = productFields(req.body || {}); const since = discCheck(p, f);
    const img = (await saveImage(req.file, p.id)) || p.img;
    db.prepare('UPDATE products SET cat=?,name=?,unit=?,descr=?,price=?,old_price=?,img=?,star=?,off=?,sort=?,updated=?,kdv=?,bh_id=?,bh_name=?,bh_barcode=?,code=?,bh_code=? WHERE id=?').run(f.cat, f.name, f.unit, f.descr, f.price, f.old_price, img, f.star, f.off, f.sort, Date.now(), f.kdv ?? p.kdv ?? 1, f.bh ? f.bh.id : p.bh_id, f.bh ? f.bh.name : p.bh_name, f.bh ? f.bh.barcode : p.bh_barcode, f.code ?? p.code ?? '', f.bh ? f.bh.code : p.bh_code || '', p.id);
    if (f.food) db.prepare('UPDATE products SET icindekiler=?, alerjen=?, saklama=?, uretici=? WHERE id=?').run(f.food.icindekiler, f.food.alerjen, f.food.saklama, f.food.uretici, p.id);
    db.prepare('UPDATE products SET disc_since=? WHERE id=?').run(since, p.id); logPrice(p.id, f.price);
    res.json(adminProduct(db.prepare('SELECT * FROM products WHERE id=?').get(p.id)));
  } catch (e) { res.status(400).json({ error: e && e.userMsg !== false && !/vips|sharp|Input|unsupported|corrupt/i.test(e.message || '') ? (e.message || 'Ürün kaydedilemedi.') : 'Görsel okunamadı. JPG, PNG veya WEBP bir fotoğraf seçin.' }); }
});
app.delete('/api/admin/products/:id', (req, res) => {
  const r = db.prepare('UPDATE products SET active=0, updated=? WHERE id=?').run(Date.now(), req.params.id);
  r.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Ürün bulunamadı.' });
});

/* ---------- Yönetim: müşteriler (siparişlerden derlenir) ---------- */
const custKey = o => o.corp && o.tax_no ? 'v' + o.tax_no : 't' + o.tel;
function customers(q) {
  const map = new Map(), pNames = new Map(db.prepare('SELECT id, name FROM products').all().map(p => [p.id, p.name]));
  for (const o of db.prepare('SELECT * FROM orders ORDER BY created').all()) {
    const key = custKey(o);
    const c = map.get(key) || { key, corp: 0, name: '', tel: '', email: '', mah: '', adr: '', corpTitle: '', taxOffice: '', taxNo: '', corpAddr: '', orders: 0, cancelled: 0, spent: 0, qty: 0, products: {}, first: o.created, last: o.created, lastNo: '' };
    Object.assign(c, { name: o.name, tel: o.tel, last: o.created, lastNo: o.no });
    if (o.email) c.email = o.email;
    if (o.type === 'Paket' && o.adr) { c.mah = o.mah; c.adr = o.adr; }
    if (o.corp) Object.assign(c, { corp: 1, corpTitle: o.corp_title, taxOffice: o.tax_office, taxNo: o.tax_no, corpAddr: o.corp_addr });
    if (o.status === 9) c.cancelled++; else {
      c.orders++; c.spent += o.total || 0;
      for (const i of JSON.parse(o.items || '[]')) { c.qty += i.q; const pn = (pNames.get(i.id) || i.name); c.products[pn] = (c.products[pn] || 0) + i.q; } /* ürün adı sonradan değişse de aynı ürün tek satırda toplanır */
    }
    map.set(key, c);
  }
  let list = [...map.values()].sort((a, b) => b.last - a.last);
  const s = clean(q, 60).toLocaleLowerCase('tr');
  if (s) list = list.filter(c => [c.name, c.tel, c.email, c.corpTitle, c.taxNo, c.taxOffice, c.corpAddr, c.mah, c.adr].join(' ').toLocaleLowerCase('tr').includes(s));
  return list;
}
app.get('/api/admin/customers', (req, res) => res.json(customers(req.query.q)));
/* Müşteri Excel'i: her müşteri bir blok, siparişleri alt alta; altında ürün özeti */
const XL = { navy: 'FF0E1C44', gold: 'FFC9A14A', goldL: 'FFF3E7C6', milk: 'FFF6F2E8', zebra: 'FFF7F8FB', line: 'FFD5D9E2', grey: 'FF8A8F9C' };
const tlFmt = '#,##0.00 "₺"';
function custSheet(wb, list) {
  const ws = wb.addWorksheet('Müşteri Siparişleri', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: .3, right: .3, top: .4, bottom: .4, header: .2, footer: .2 } } });
  ws.columns = [{ width: 16 }, { width: 17 }, { width: 27 }, { width: 11 }, { width: 34 }, { width: 7 }, { width: 14 }, { width: 14 }, { width: 18 }, { width: 15 }];
  const thin = { style: 'thin', color: { argb: XL.line } }, box = { top: thin, left: thin, bottom: thin, right: thin };
  const band = (text, o = {}) => { const r = ws.addRow([text]); ws.mergeCells(r.number, 1, r.number, 10); const c = r.getCell(1); c.value = text; c.font = { size: o.size || 11, bold: !!o.bold, color: { argb: o.color || 'FF1A2238' } }; c.alignment = { vertical: 'middle', wrapText: true, indent: 1 }; if (o.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } }; r.height = o.h || 20; return r; };
  const all = db.prepare('SELECT * FROM orders ORDER BY created DESC').all().map(rowOrder);
  const pNames = new Map(db.prepare('SELECT id, name FROM products').all().map(p => [p.id, p.name]));
  list.forEach((c, ci) => {
    if (ci) { ws.addRow([]); ws.addRow([]); }
    band(c.corp ? `${c.corpTitle}   (Kurumsal)` : c.name, { size: 14, bold: true, color: 'FFFFFFFF', fill: XL.navy, h: 28 });
    band([`Telefon: ${c.tel}`, c.email && `E-posta: ${c.email}`, c.corp && `Yetkili: ${c.name}`, c.adr && `Teslimat adresi: ${c.mah}, ${c.adr}`].filter(Boolean).join('     '), { fill: XL.milk, h: c.adr ? 34 : 20 });
    if (c.corp) band(`Vergi dairesi: ${c.taxOffice}     Vergi / TC no: ${c.taxNo}     Fatura adresi: ${c.corpAddr}`, { fill: XL.milk, h: 34 });
    band(`${c.orders} sipariş     ${c.qty} ürün     Toplam harcama: ${c.spent.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺     İlk sipariş: ${trDateTime(c.first)}     Son sipariş: ${trDateTime(c.last)}${c.cancelled ? `     İptal: ${c.cancelled}` : ''}`, { bold: true, fill: XL.goldL, h: 22 });
    const hr = ws.addRow(['Sipariş No', 'Sipariş Tarihi', 'Teslim', 'Ürün Kodu', 'Ürün', 'Adet', 'Birim Fiyat', 'Tutar', 'Ödeme', 'Durum']);
    hr.height = 22; hr.eachCell(x => { x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.navy } }; x.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; x.border = box; });
    const orders = all.filter(o => custKey(o) === c.key), sum = new Map();
    orders.forEach((o, oi) => {
      const fill = oi % 2 ? XL.zebra : 'FFFFFFFF', cancel = o.status === 9, first = ws.rowCount + 1;
      const pay = (o.type === 'Paket' ? 'Kapıda ' : 'Mağazada ') + o.pay.toLocaleLowerCase('tr');
      o.items.forEach((i, ii) => {
        const r = ws.addRow([ii ? '' : o.no, ii ? '' : trDateTime(o.created), ii ? '' : `${o.type === 'Paket' ? 'Paket servis' : 'Gel-al'}\n${trDay(o.day)} ${o.slot}`, i.code || i.id, i.name, i.q, i.price ?? null, i.price != null ? i.price * i.q : null, ii ? '' : pay, ii ? '' : statusName(o)]);
        r.height = 20;
        r.eachCell({ includeEmpty: true }, (x, col) => { x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; x.border = box; x.alignment = { vertical: 'middle', wrapText: true, horizontal: [6].includes(col) ? 'center' : [7, 8].includes(col) ? 'right' : 'left', indent: [6, 7, 8].includes(col) ? 0 : 1 }; if (cancel) x.font = { color: { argb: XL.grey }, italic: true, strike: col === 8 }; });
        r.getCell(7).numFmt = tlFmt; r.getCell(8).numFmt = tlFmt;
        if (!cancel) { const n = pNames.get(i.id) || i.name, s = sum.get(n) || { code: i.code || i.id, q: 0, t: 0 }; s.q += i.q; s.t += i.price ? i.price * i.q : 0; sum.set(n, s); }
      });
      const last = ws.rowCount;
      if (last > first) for (const col of [1, 2, 3, 9, 10]) ws.mergeCells(first, col, last, col);
      if (last - first < 1) ws.getRow(first).height = 34; /* tek ürünlü siparişte teslim iki satıra sığsın */
      ws.getRow(first).getCell(3).alignment = { vertical: 'middle', wrapText: true, indent: 1 };
      { /* sipariş toplamı satırı */
        const t = ws.addRow(['', '', '', '', cancel ? 'Sipariş toplamı (iptal)' : 'Sipariş toplamı', o.items.reduce((a, i) => a + i.q, 0), '', o.total ?? null, '', '']);
        t.height = 20; t.eachCell({ includeEmpty: true }, (x, col) => { x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; x.border = { ...box, bottom: { style: 'medium', color: { argb: XL.navy } } }; x.font = { bold: true, color: { argb: cancel ? XL.grey : 'FF1A2238' } }; x.alignment = { vertical: 'middle', horizontal: col === 5 ? 'right' : col === 6 ? 'center' : col === 8 ? 'right' : 'left' }; });
        t.getCell(8).numFmt = tlFmt;
      }
    });
    if (!orders.length) band('Sipariş yok.', { h: 20 });
    if (sum.size) { /* ürün özeti */
      ws.addRow([]);
      const sh = ws.addRow(['', '', '', 'Ürün Kodu', 'Ürün Özeti', 'Adet', 'Tutar', '', '', '']); sh.height = 20; ws.mergeCells(sh.number, 7, sh.number, 8);
      [4, 5, 6, 7].forEach(col => { const x = sh.getCell(col); x.font = { bold: true }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.goldL } }; x.border = box; x.alignment = { vertical: 'middle', horizontal: col === 6 ? 'center' : col === 7 ? 'right' : 'left' }; });
      [...sum.entries()].sort((a, b) => b[1].q - a[1].q).forEach(([n, v]) => { const r = ws.addRow(['', '', '', v.code, n, v.q, v.t || null, '', '', '']); r.height = 18; ws.mergeCells(r.number, 7, r.number, 8); [4, 5, 6, 7].forEach(col => { const x = r.getCell(col); x.border = box; x.alignment = { vertical: 'middle', horizontal: col === 6 ? 'center' : col === 7 ? 'right' : 'left' }; }); r.getCell(7).numFmt = tlFmt; });
      const tr = ws.addRow(['', '', '', '', 'Toplam', c.qty, c.spent, '', '', '']); tr.height = 20; ws.mergeCells(tr.number, 7, tr.number, 8);
      [4, 5, 6, 7].forEach(col => { const x = tr.getCell(col); x.font = { bold: true }; x.border = box; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.goldL } }; x.alignment = { vertical: 'middle', horizontal: col === 5 ? 'right' : col === 6 ? 'center' : col === 7 ? 'right' : 'left' }; }); tr.getCell(7).numFmt = tlFmt;
    }
  });
  return ws;
}
function custListSheet(wb, list) {
  const ws = wb.addWorksheet('Müşteri Listesi', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  ws.columns = [{ header: 'Müşteri', key: 'name', width: 24 }, { header: 'Firma Ünvanı', key: 'ct', width: 28 }, { header: 'Telefon', key: 'tel', width: 14 }, { header: 'E-posta', key: 'email', width: 26 }, { header: 'Sipariş', key: 'n', width: 9 }, { header: 'Ürün Adedi', key: 'qty', width: 11 }, { header: 'Toplam Harcama', key: 'spent', width: 16, style: { numFmt: tlFmt } }, { header: 'İlk Sipariş', key: 'first', width: 17 }, { header: 'Son Sipariş', key: 'last', width: 17 }];
  const thin = { style: 'thin', color: { argb: XL.line } };
  list.forEach((c, i) => { const r = ws.addRow({ name: c.name, ct: c.corpTitle, tel: c.tel, email: c.email, n: c.orders, qty: c.qty, spent: c.spent, first: trDateTime(c.first), last: trDateTime(c.last) }); r.height = 20; r.eachCell({ includeEmpty: true }, (x, col) => { x.border = { top: thin, left: thin, bottom: thin, right: thin }; x.alignment = { vertical: 'middle', horizontal: [5, 6].includes(col) ? 'center' : col === 7 ? 'right' : 'left' }; if (i % 2) x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.zebra } }; }); });
  const h = ws.getRow(1); h.height = 22; h.eachCell(x => { x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.navy } }; x.alignment = { vertical: 'middle', horizontal: 'center' }; });
  ws.views = [{ state: 'frozen', ySplit: 1 }]; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 9 } };
}
app.get('/api/admin/customers/export.xlsx', async (req, res) => {
  const key = clean(req.query.key, 40), list = customers(key ? '' : req.query.q).filter(c => !key || c.key === key);
  if (key && !list.length) return res.status(404).json({ error: 'Müşteri bulunamadı.' });
  const wb = new ExcelJS.Workbook(); wb.creator = 'O Meşhur Sütlaç'; wb.created = new Date();
  custSheet(wb, list);
  if (!key) custListSheet(wb, list);
  if (key) {
    const c = list[0], slug = String(c.corp ? c.corpTitle : c.name).toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'musteri';
    return sendXlsx(res, await wb.xlsx.writeBuffer(), `musteri-${slug}.xlsx`);
  }
  sendXlsx(res, await wb.xlsx.writeBuffer(), `musteriler-${trNow().date}.xlsx`);
});

/* ---------- Yönetim: e-bülten, ayarlar, kullanıcılar ---------- */
app.get('/api/admin/subs', (req, res) => res.json(db.prepare('SELECT * FROM subs ORDER BY created DESC').all()));
app.get('/api/admin/subs/export.xlsx', async (req, res) => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('E-bülten');
  ws.columns = [{ header: 'E-posta', key: 'email', width: 36 }, { header: 'Kayıt Tarihi', key: 'dt', width: 20 }];
  db.prepare('SELECT * FROM subs ORDER BY created DESC').all().forEach(s => ws.addRow({ email: s.email, dt: trDateTime(s.created) }));
  ws.getRow(1).font = { bold: true };
  sendXlsx(res, await wb.xlsx.writeBuffer(), `e-bulten-${trNow().date}.xlsx`);
});
app.get('/api/admin/settings', (req, res) => res.json({ paketKapali: getSet('paketKapali', { day: '' }).day === trNow().date }));
app.put('/api/admin/settings', (req, res) => { putSet('paketKapali', { day: req.body.paketKapali ? trNow().date : '' }); res.json({ paketKapali: !!req.body.paketKapali }); });
/* BizimHesap ayarları */
const bhState = () => {
  const f = bhFirm(); const c = st => db.prepare('SELECT COUNT(*) c FROM orders WHERE bh_status=?').get(st).c;
  return { configured: !!f, masked: f ? f.slice(0, 4) + '••••••••' + f.slice(-4) : '', auto: getSet('bh_auto', true) !== false, kdvDefault: getSet('kdv_default', 1), depo: getSet('bh_depo', {}) || {}, sent: c('gonderildi'), pending: c('bekliyor'), failed: c('hata') + c('belirsiz') };
};
app.get('/api/admin/ip', (req, res) => res.json({ ip: req.ip, remote: req.socket.remoteAddress, xff: req.get('x-forwarded-for') || '' }));
app.get('/api/admin/seller', (req, res) => res.json({ kep: SZ.SELLER.kep, oda: SZ.SELLER.oda }));
app.put('/api/admin/seller', (req, res) => {
  const kep = clean((req.body || {}).kep, 120).toLowerCase(), oda = clean((req.body || {}).oda, 120);
  if (kep && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(kep)) return res.status(400).json({ error: 'KEP adresini örnekteki gibi yazın: firmaadi@hs01.kep.tr' });
  putSet('seller_extra', { kep, oda }); sellerExtra(); res.json({ kep, oda });
});
app.get('/api/admin/bizimhesap', (req, res) => res.json(bhState()));
app.put('/api/admin/bizimhesap', (req, res) => {
  const b = req.body || {};
  if (b.firm !== undefined) {
    const f = clean(b.firm, 80).replace(/\s/g, '');
    if (f && !/^[A-Za-z0-9-]{16,64}$/.test(f)) return res.status(400).json({ error: 'API anahtarı hatalı görünüyor. BizimHesap\'tan kopyaladığınız anahtarı aynen yapıştırın.' });
    putSet('bh_firm', f);
  }
  if (b.auto !== undefined) putSet('bh_auto', !!b.auto);
  res.json(bhState());
});
app.get('/api/admin/bizimhesap/test', async (req, res) => {
  try { const list = await bhProducts(); res.json({ ok: true, products: list.length }); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
app.get('/api/admin/bizimhesap/depolar', async (req, res) => {
  try { res.json(await bhWarehouses()); } catch (e) { res.status(502).json({ error: e.message }); }
});
/* Tahsilat kasaları: BizimHesap'ın API'si kasa seçimine izin vermiyor; kasa adı belgenin açıklamasına yazılır, faturalaştırırken bu kasa seçilir */
const KASA_DEF = { nakit: '.MERKEZ KASA', kart: 'ÖDEAL -MERKEZ' };
const bhKasa = () => ({ ...KASA_DEF, ...(getSet('bh_kasa', {}) || {}) });
app.get('/api/admin/bizimhesap/kasa', (req, res) => res.json(bhKasa()));
app.put('/api/admin/bizimhesap/kasa', (req, res) => {
  const k = { nakit: clean((req.body || {}).nakit, 60), kart: clean((req.body || {}).kart, 60) };
  putSet('bh_kasa', k); res.json(bhKasa());
});
app.put('/api/admin/bizimhesap/depo', async (req, res) => {
  const id = clean((req.body || {}).id, 64);
  if (!id) { putSet('bh_depo', {}); return res.json(bhState()); }
  let list; try { list = await bhWarehouses(); } catch (e) { return res.status(502).json({ error: e.message }); }
  const w = list.find(x => x.id === id); if (!w) return res.status(400).json({ error: 'Bu depo BizimHesap\'ta bulunamadı.' });
  putSet('bh_depo', w); res.json(bhState());
});
app.get('/api/admin/bizimhesap/stok', async (req, res) => {
  if (req.query.depo === 'hepsi') {
    try { const out = []; for (const w of await bhWarehouses()) out.push({ ...w, stok: await bhInventory(w.id) }); return res.json(out); }
    catch (e) { return res.status(502).json({ error: e.message }); }
  }
  const d = getSet('bh_depo', {}) || {}; if (!d.id) return res.json({ depo: null, stok: {} });
  try { res.json({ depo: d, stok: await bhInventory(d.id) }); } catch (e) { res.status(502).json({ error: e.message }); }
});
app.get('/api/admin/bizimhesap/products', async (req, res) => {
  try { res.json((await bhProducts()).sort((a, b) => a.title.localeCompare(b.title, 'tr'))); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
/* Otomatik eşleştirme: önce aynı stok kodu (BizimHesap'ta tek ürüne aitse), sonra isimden (gramaj ve kelimeler tutarsa).
   Emin olmadıklarını boş bırakır. */
function bhAutoMatch(list) {
  const mine = db.prepare("SELECT * FROM products WHERE active=1 AND (bh_id IS NULL OR bh_id='')").all();
  const taken = new Set(db.prepare("SELECT bh_id FROM products WHERE active=1 AND bh_id<>''").all().map(r => r.bh_id));
  const byCode = new Map(); for (const q of list) if (q.code) byCode.set(q.code, byCode.has(q.code) ? null : q);
  const link = (p, q) => { db.prepare("UPDATE products SET bh_id=?, bh_name=?, bh_barcode=?, bh_code=?, code=CASE WHEN code IS NULL OR code='' THEN ? ELSE code END, updated=? WHERE id=?").run(q.id, q.title, q.barcode, q.code, q.code, Date.now(), p.id); taken.add(q.id); };
  const out = [];
  for (const p of mine) {
    const c = p.code && byCode.get(p.code);
    if (c && !taken.has(c.id)) { link(p, c); out.push({ name: p.name, bh: c.title }); continue; }
    const a = bhNorm(p.name), nums = a.filter(t => /\d/.test(t));
    let best = null, bestS = 0, second = 0;
    for (const q of list) {
      if (taken.has(q.id)) continue;
      const b = bhNorm(q.title + ' ' + (q.variant || ''));
      if (nums.some(n => !b.includes(n)) || b.filter(t => /\d/.test(t)).some(n => !a.includes(n))) continue;
      const shared = a.filter(t => b.includes(t)).length, s = shared / Math.max(a.length, b.length);
      if (s > bestS) { second = bestS; bestS = s; best = q; } else if (s > second) second = s;
    }
    if (best && bestS >= 0.6 && bestS - second >= 0.15) { link(p, best); out.push({ name: p.name, bh: best.title }); }
  }
  return { matched: out, unmatched: mine.length - out.length };
}
app.post('/api/admin/bizimhesap/eslestir', async (req, res) => {
  let list; try { list = (await bhProducts()).filter(p => p.active); } catch (e) { return res.status(502).json({ error: e.message }); }
  const r = bhAutoMatch(list); await bhSyncCodes(list).catch(() => {}); await bhScan(list).catch(() => {});
  res.json(r);
});

/* BizimHesap'a eklenen yeni ürünler: her 10 dakikada bir kontrol edilir, panelde "Yeni" olarak bekler.
   Fiyat, görsel ve etiket bilgisi girilip kaydedilince sitede satışa çıkar. Kendiliğinden satışa açılmaz,
   çünkü BizimHesap fiyatı sitedeki satış fiyatından farklı olabilir ve gıda etiketi bilgisi gerekir. */
db.exec("CREATE TABLE IF NOT EXISTS bh_seen (bh_id TEXT PRIMARY KEY, title TEXT, code TEXT, price REAL, unit TEXT, seen INTEGER, state TEXT DEFAULT 'yeni')");
async function bhScan(list) {
  if (!bhFirm()) return 0;
  list = list || (await bhProducts()).filter(p => p.active);
  const linked = new Set(db.prepare("SELECT bh_id FROM products WHERE active=1 AND bh_id<>''").all().map(r => r.bh_id));
  const first = !getSet('bh_seen_init', false), now = Date.now(), fresh = [];
  const ins = db.prepare('INSERT OR IGNORE INTO bh_seen(bh_id,title,code,price,unit,seen,state) VALUES(?,?,?,?,?,?,?)');
  const upd = db.prepare('UPDATE bh_seen SET title=?, code=?, price=?, unit=? WHERE bh_id=?');
  for (const q of list) {
    const price = q.price == null ? null : Math.round(+q.price * 100) / 100;
    if (ins.run(q.id, q.title, q.code, price, q.unit, now, first ? 'eski' : 'yeni').changes) { if (!first && !linked.has(q.id)) fresh.push(q.title); }
    else upd.run(q.title, q.code, price, q.unit, q.id);
  }
  if (first) putSet('bh_seen_init', true);
  if (fresh.length) broadcast('bhnew', { n: fresh.length, title: fresh[0] });
  return fresh.length;
}
async function bhAutoSync() {
  if (!bhFirm()) return;
  const list = (await bhProducts()).filter(p => p.active);
  bhAutoMatch(list); await bhSyncCodes(list); await bhScan(list);
}
setTimeout(() => bhAutoSync().catch(e => console.error('BizimHesap ürün taraması:', e.message)), 20e3).unref();
setInterval(() => bhAutoSync().catch(e => console.error('BizimHesap ürün taraması:', e.message)), 600e3).unref();
const bhList = () => {
  const linked = new Set(db.prepare("SELECT bh_id FROM products WHERE active=1 AND bh_id<>''").all().map(r => r.bh_id));
  const rows = db.prepare('SELECT * FROM bh_seen ORDER BY seen DESC, title').all().filter(r => !linked.has(r.bh_id))
    .map(r => ({ id: r.bh_id, title: r.title, code: r.code || '', price: r.price, unit: r.unit || '', seen: r.seen, state: r.state }));
  return { yeni: rows.filter(r => r.state === 'yeni'), diger: rows.filter(r => r.state !== 'yeni') };
};
app.get('/api/admin/bizimhesap/yeni', async (req, res) => {
  if (req.query.tara) { try { await bhAutoSync(); } catch (e) {} }
  res.json(bhList());
});
app.post('/api/admin/bizimhesap/yeni/:id/gizle', (req, res) => {
  const r = db.prepare("UPDATE bh_seen SET state='gizli' WHERE bh_id=?").run(String(req.params.id).slice(0, 64));
  r.changes ? res.json(bhList()) : res.status(404).json({ error: 'Ürün bulunamadı.' });
});
app.put('/api/admin/kdv', (req, res) => {
  const k = Math.round(+String((req.body || {}).kdv).replace(',', '.') * 100) / 100;
  if (!(k >= 0 && k <= 100)) return res.status(400).json({ error: 'KDV oranını 0 ile 100 arasında yazın.' });
  const r = db.prepare('UPDATE products SET kdv=?, updated=? WHERE active=1').run(k, Date.now());
  putSet('kdv_default', k);
  res.json({ changed: r.changes, kdv: k });
});
app.put('/api/admin/password', (req, res) => {
  const { current, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (limited('pw' + u.id, 10, 900e3)) return res.status(429).json({ error: 'Çok fazla deneme. 15 dakika sonra tekrar deneyin.' });
  if (!bcrypt.compareSync(String(current || '').slice(0, 100), u.pass)) return res.status(400).json({ error: 'Mevcut şifreniz hatalı.' });
  if (!pwOk(password)) return res.status(400).json({ error: 'Yeni şifre en az 10 karakter olmalı.' });
  if (password === current) return res.status(400).json({ error: 'Yeni şifre eskisiyle aynı olamaz.' });
  /* Şifre değişince diğer bütün cihazlardaki oturumlar kapanır */
  db.prepare('UPDATE users SET pass=?, tv=tv+1 WHERE id=?').run(bcrypt.hashSync(password, 10), u.id);
  res.json({ ok: true, token: token(u) });
});
app.use('/api', (req, res) => res.status(404).json({ error: 'Bulunamadı.' }));

/* ---------- Statik dosyalar ---------- */
app.use('/uploads', express.static(UPLOADS, { maxAge: '30d', immutable: true }));
/* Telefonlar için en hafif giriş videosu: varsa 540p, yoksa 720p */
app.get('/media/hero-mobil.mp4', (req, res) => {
  const f = ['hero-540.mp4', 'hero-720.mp4'].map(n => path.join(MEDIA, n)).find(x => fs.existsSync(x));
  if (!f) return res.status(404).end();
  res.sendFile(f, { maxAge: '7d' });
});
app.use('/media', (req, res, next) => { let p = req.path; try { p = decodeURIComponent(p); } catch (e) { return res.status(400).end(); } return /\.(src|tmp)$/i.test(p) ? res.status(404).end() : next(); }, express.static(MEDIA, { maxAge: '7d' }));
/* Fiş yazıcı kısayolu (Windows): uygulamayı onay penceresi açmadan yazdıran ayrı bir pencerede açar */
app.get('/panel/fis-yazici.bat', (req, res) => {
  const url = `https://${pubHost(req)}/panel/`;
  const bat = ['@echo off', 'chcp 65001 >nul', `set "URL=${url}"`, 'set "PROF=%LOCALAPPDATA%\\MeshurFis"', 'set "B="',
    'if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "B=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined B if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "B=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined B if exist "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe" set "B=%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined B if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "B=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined B if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "B=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined B (echo Chrome veya Edge bulunamadi. Once Google Chrome kurun. & pause & exit /b)',
    'start "" "%B%" --user-data-dir="%PROF%" --kiosk-printing --no-first-run --app=%URL%#siparisler', ''].join('\r\n');
  res.set('Content-Type', 'application/octet-stream'); res.set('Content-Disposition', 'attachment; filename="Meshur-Fis-Yazici.bat"'); res.send(bat);
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /panel/\nDisallow: /api/\nDisallow: /sozlesme/\n\nSitemap: https://${pubHost(req)}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://${pubHost(req)}/</loc><changefreq>weekly</changefreq></url></urlset>`));
app.use('/panel', express.static(path.join(__dirname, 'panel'), { maxAge: 0 }));
/* Ana sayfa: adres (alan adı değişince kendiliğinden uyar) ve arama motorları için yapısal veri sunucuda eklenir */
const INDEX_HTML = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
const jsonLd = base => {
  const S = SZ.SELLER;
  const prods = db.prepare('SELECT * FROM products WHERE active=1 AND price IS NOT NULL ORDER BY star DESC, sort, name').all();
  const shop = {
    '@type': 'FoodEstablishment', '@id': base + '/#isletme', name: 'O Meşhur Sütlaç', url: base + '/', image: base + '/img/og.jpg', logo: base + '/img/icon-180.png',
    description: 'Darıca\'da toprak güveçte fırınlanan sütlaç, peynir, yoğurt ve tereyağı. Gel-al ve paket servis.',
    telephone: '+905321524137', email: S.eposta, servesCuisine: 'Tatlı', priceRange: '₺',
    address: { '@type': 'PostalAddress', streetAddress: 'Abdi İpekçi Mah., Osman Hamdi Bey Cad. No: 18/A', addressLocality: 'Darıca', addressRegion: 'Kocaeli', postalCode: '41700', addressCountry: 'TR' },
    hasMap: 'https://maps.google.com/maps?cid=4595335647851077069',
    openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '09:00', closes: '20:30' }],
    parentOrganization: { '@type': 'Organization', legalName: S.unvan, taxID: S.vkn, url: 'https://' + S.web }
  };
  const list = { '@type': 'ItemList', name: 'Ürünler', itemListElement: prods.map((p, i) => ({ '@type': 'ListItem', position: i + 1, item: {
    '@type': 'Product', name: p.name, ...(p.descr ? { description: p.descr } : {}), ...(p.img ? { image: base + '/' + String(p.img).replace(/^\//, '') } : {}), ...(p.code ? { sku: p.code } : {}),
    brand: { '@type': 'Brand', name: 'O Meşhur Sütlaç' },
    offers: { '@type': 'Offer', price: p.price.toFixed(2), priceCurrency: 'TRY', availability: 'https://schema.org/' + (p.off ? 'OutOfStock' : 'InStock'), url: base + '/#urun-' + p.id, seller: { '@id': base + '/#isletme' } } } })) };
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': [shop, { '@type': 'WebSite', name: 'O Meşhur Sütlaç', url: base + '/', inLanguage: 'tr-TR' }, list] }).replace(/</g, '\\u003c');
};
app.get(['/', '/index.html'], (req, res) => {
  const host = pubHost(req);
  const base = (/^(localhost|127\.)/.test(host) ? 'http://' : 'https://') + host;
  let html = INDEX_HTML.split('https://omeshursutlac.up.railway.app').join(base);
  html = html.replace('</head>', `<script type="application/ld+json">${jsonLd(base)}</script>\n</head>`);
  const nonce = crypto.randomBytes(16).toString('base64');
  html = html.split('<script>').join(`<script nonce="${nonce}">`);
  res.set('Content-Security-Policy', `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'`);
  res.set('Cache-Control', 'no-cache').type('html').send(html);
});
app.use('/fonts', express.static(path.join(__dirname, 'public', 'fonts'), { maxAge: '365d', immutable: true }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('.html')) res.set('Cache-Control', 'no-cache'); } }));
app.use((err, req, res, next) => { console.error(err); res.status(err.status || 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Görsel en fazla 10 MB olabilir.' : 'Beklenmeyen bir hata oluştu.' }); });

app.listen(PORT, () => console.log('O Meşhur Sütlaç sunucusu çalışıyor, port ' + PORT));
