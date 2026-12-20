/* Satıcı bilgileri ve sipariş öncesi yasal metinler (Ön Bilgilendirme Formu, Mesafeli Satış Sözleşmesi).
   Metinler her sipariş için alıcının bilgileri ve sepetiyle doldurulur; onaylanan metin siparişle birlikte saklanır. */
const SELLER = {
  unvan: 'MENEKŞE ASYA GIDA TUR İNŞ TAŞ SAN VE TİC LTD ŞTİ',
  marka: 'O Meşhur Sütlaç',
  merkez: 'İstasyon Mah. 1410. Sk. No: 20 A, 41400 Gebze / Kocaeli',
  magaza: 'Abdi İpekçi Mah., Osman Hamdi Bey Cad. No: 18/A, 41700 Darıca / Kocaeli',
  tel: '0532 152 41 37',
  eposta: 'info@menekseasya.com.tr',
  vd: 'Uluçınar',
  vkn: '6150399317',
  mersis: '0615039931700001',
  sicil: '26726',
  web: 'www.menekseasya.com.tr',
  kep: '', /* KEP adresi: işletme panelde Ayarlar'dan girer */
  oda: ''  /* Kayıtlı olduğu meslek odası */
};
const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tl = n => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
const trDay = d => { const [y, m, dd] = String(d).split('-'); return `${dd}.${m}.${y}`; };

function sellerBlock() {
  return `<table class="kv">
<tr><th>Ticaret unvanı</th><td>${e(SELLER.unvan)}</td></tr>
<tr><th>Mağaza adı</th><td>${e(SELLER.marka)}</td></tr>
<tr><th>Merkez adresi</th><td>${e(SELLER.merkez)}</td></tr>
<tr><th>Satış ve teslim alma yeri</th><td>${e(SELLER.magaza)}</td></tr>
<tr><th>Telefon</th><td>${e(SELLER.tel)}</td></tr>
<tr><th>E-posta</th><td>${e(SELLER.eposta)}</td></tr>
<tr><th>Vergi dairesi / no</th><td>${e(SELLER.vd)} / ${e(SELLER.vkn)}</td></tr>
<tr><th>MERSİS no</th><td>${e(SELLER.mersis)}</td></tr>
<tr><th>Ticaret sicil no</th><td>${e(SELLER.sicil)}</td></tr>${SELLER.kep ? `
<tr><th>KEP adresi</th><td>${e(SELLER.kep)}</td></tr>` : ''}${SELLER.oda ? `
<tr><th>Kayıtlı olduğu oda</th><td>${e(SELLER.oda)}</td></tr>` : ''}
</table>`;
}

/* d: { name, tel, email, type, mah, adr, day, slot, pay, corp, corpTitle, taxOffice, taxNo, corpAddr, items:[{name,q,price,unit}], total, at } */
function buyerBlock(d) {
  return `<table class="kv">
<tr><th>Ad soyad</th><td>${e(d.name) || '-'}</td></tr>
<tr><th>Telefon</th><td>${e(d.tel) || '-'}</td></tr>
<tr><th>E-posta</th><td>${e(d.email) || '-'}</td></tr>
<tr><th>Teslimat adresi</th><td>${d.type === 'Paket' ? e([d.mah, d.adr].filter(Boolean).join(', ')) || '-' : 'Mağazadan teslim alınacak (gel-al)'}</td></tr>
${d.corp ? `<tr><th>Fatura unvanı</th><td>${e(d.corpTitle)}</td></tr><tr><th>Vergi dairesi / no</th><td>${e(d.taxOffice)} / ${e(d.taxNo)}</td></tr><tr><th>Fatura adresi</th><td>${e(d.corpAddr)}</td></tr>` : ''}
</table>`;
}
function itemsBlock(d) {
  const rows = d.items.map(i => `<tr><td>${e(i.name)}${i.unit ? ` <small>(${e(i.unit)})</small>` : ''}</td><td class="c">${i.q}</td><td class="r">${i.price != null ? tl(i.price) : '-'}</td><td class="r">${i.price != null ? tl(i.price * i.q) : '-'}</td></tr>`).join('');
  return `<table class="it"><thead><tr><th>Ürün</th><th class="c">Adet</th><th class="r">Birim fiyat</th><th class="r">Tutar</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><td colspan="3" class="r">Teslimat ücreti</td><td class="r">0,00 TL</td></tr><tr><td colspan="3" class="r"><b>Toplam (KDV dahil)</b></td><td class="r"><b>${d.total != null ? tl(d.total) : 'Teslimde bildirilir'}</b></td></tr></tfoot></table>`;
}
const teslimText = d => d.type === 'Paket'
  ? `Ürünler, satıcının kendi dağıtımıyla ${trDay(d.day)} tarihinde ${e(d.slot)} saatleri arasında alıcının bildirdiği adrese teslim edilir.`
  : `Ürünler ${trDay(d.day)} tarihinde saat ${e(d.slot)}'dan itibaren ${e(SELLER.magaza)} adresindeki mağazadan teslim alınabilir.`;
const odemeText = d => `${d.type === 'Paket' ? 'Kapıda' : 'Mağazada'} ${d.pay === 'Kredi kartı' ? 'kredi kartı veya banka kartı' : 'nakit'}. Ödeme, ürün teslim edilirken yapılır; sitede ödeme veya kart bilgisi alınmaz.`;

function onBilgilendirme(d) {
  return `<h2>Ön Bilgilendirme Formu</h2>
<p>Bu form, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği uyarınca, siparişiniz onaylanmadan önce sizi bilgilendirmek için hazırlanmıştır.</p>
<h3>1. Satıcı</h3>${sellerBlock()}
<h3>2. Alıcı</h3>${buyerBlock(d)}
<h3>3. Ürünler ve toplam fiyat</h3>${itemsBlock(d)}
<p>Fiyatlara KDV dahildir. Siparişe ayrıca teslimat ücreti eklenmez.</p>
<h3>4. Teslimat</h3><p>${teslimText(d)} Paket servis, satıcının hizmet verdiği bölge içinde yapılır; bölge dışındaki adresler için satıcı alıcıyı arayarak bilgilendirir ve alıcının isteğine göre sipariş gel-al olarak değiştirilir ya da iptal edilir.</p>
<h3>5. Ödeme</h3><p>${odemeText(d)}</p>
<h3>6. Cayma hakkı</h3><p>Siparişteki ürünler çabuk bozulabilen ve son kullanma tarihi geçebilecek gıdalardır. Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesinin birinci fıkrasının (c) bendi uyarınca bu ürünlerde <b>cayma hakkı bulunmamaktadır</b>.</p>
<p>Ürünler teslim edilene kadar siparişinizi satıcıyı ${e(SELLER.tel)} numarasından arayarak ücretsiz iptal edebilirsiniz. Ayıplı, bozuk veya eksik teslim edilen ürünlerde 6502 sayılı Kanun'dan doğan haklarınız saklıdır; teslim anında veya en kısa sürede satıcıya bildirmeniz yeterlidir.</p>
<h3>7. Şikâyet ve başvuru</h3><p>Talep ve şikâyetlerinizi ${e(SELLER.tel)} telefonu, ${e(SELLER.eposta)} e-posta adresi ya da mağazamız üzerinden iletebilirsiniz. Uyuşmazlıklarda, Ticaret Bakanlığınca her yıl ilan edilen parasal sınırlar içinde yerleşim yerinizdeki veya işlemin yapıldığı yerdeki Tüketici Hakem Heyetine, bu sınırları aşan durumlarda Tüketici Mahkemesine başvurabilirsiniz. Tüketici Mahkemesinde dava açmadan önce, 6502 sayılı Kanun'un 73/A maddesi uyarınca arabulucuya başvurulması gerekebilir.</p>`;
}
function mesafeliSozlesme(d) {
  return `<h2>Mesafeli Satış Sözleşmesi</h2>
<h3>Madde 1. Taraflar</h3><p><b>Satıcı:</b></p>${sellerBlock()}<p><b>Alıcı:</b></p>${buyerBlock(d)}
<h3>Madde 2. Konu</h3><p>Bu sözleşmenin konusu, alıcının ${e(SELLER.marka)} internet sitesi üzerinden sipariş verdiği aşağıdaki ürünlerin satışı ve teslimine ilişkin tarafların hak ve yükümlülükleridir. Taraflar, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümlerine tabidir.</p>
<h3>Madde 3. Ürünler, fiyat ve ödeme</h3>${itemsBlock(d)}<p>${odemeText(d)}</p>
<h3>Madde 4. Teslimat</h3><p>${teslimText(d)} Satıcı, ürünleri sağlam, eksiksiz ve siparişte belirtilen niteliklere uygun teslim etmekle yükümlüdür. Satıcı, siparişi karşılayamayacağını anlarsa bunu teslim saatinden önce alıcıya bildirir; alıcı isterse sipariş iptal edilir ve alıcıdan herhangi bir ödeme alınmaz.</p>
<h3>Madde 5. Cayma hakkı</h3><p>Sözleşme konusu ürünler çabuk bozulabilen ve son kullanma tarihi geçebilecek gıdalar olduğundan, Mesafeli Sözleşmeler Yönetmeliği'nin 15/1-c maddesi uyarınca alıcının cayma hakkı yoktur. Alıcı, ürünler teslim edilene kadar siparişini ücretsiz iptal edebilir.</p>
<h3>Madde 6. Ayıplı ürün</h3><p>Ayıplı, bozuk veya eksik teslim edilen ürünler için alıcının 6502 sayılı Kanun'un 11. maddesinde sayılan hakları saklıdır. Alıcı durumu satıcıya ${e(SELLER.tel)} numarasından veya ${e(SELLER.eposta)} adresinden bildirir.</p>
<h3>Madde 7. Uyuşmazlık</h3><p>Uyuşmazlıklarda, Ticaret Bakanlığınca ilan edilen parasal sınırlar içinde Tüketici Hakem Heyetleri, bu sınırları aşan durumlarda Tüketici Mahkemeleri yetkilidir. Tüketici Mahkemesinde dava açmadan önce, 6502 sayılı Kanun'un 73/A maddesi uyarınca arabulucuya başvurulması gerekebilir.</p>
<h3>Madde 8. Yürürlük</h3><p>Alıcı, Ön Bilgilendirme Formu'nu ve bu sözleşmeyi okuyup elektronik ortamda onayladığında sözleşme kurulmuş olur. Sözleşmenin onaylanan hâli satıcı tarafından saklanır; alıcı sipariş numarası ve telefonunun son 4 hanesiyle sözleşmeye sitede her zaman ulaşabilir.</p>`;
}
const CSS = `body{font-family:Arial,Helvetica,sans-serif;color:#1A2238;line-height:1.5;font-size:15px;max-width:820px;margin:24px auto;padding:0 18px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:20px;margin:28px 0 8px;border-bottom:2px solid #0E1C44;padding-bottom:4px}h3{font-size:16px;margin:18px 0 6px}
table{width:100%;border-collapse:collapse;margin:6px 0 10px}th,td{border:1px solid #D5D9E2;padding:6px 8px;text-align:left;vertical-align:top;font-size:14px}
.kv th{width:200px;background:#F6F2E8;font-weight:600}.it thead th{background:#0E1C44;color:#fff}.c{text-align:center}.r{text-align:right}small{color:#5C6378}
.meta{color:#5C6378;font-size:13px}.pr{margin:18px 0}button{font:inherit;padding:8px 16px;border-radius:999px;border:0;background:#0E1C44;color:#fff;cursor:pointer}
@media print{.pr{display:none}body{margin:0}}`;
function fullDoc(d, title, meta) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${e(title)}</title><style>${CSS}</style></head><body>
<h1>${e(title)}</h1>${meta ? `<p class="meta">${meta}</p>` : ''}<div class="pr"><button onclick="print()">Yazdır / PDF olarak kaydet</button></div>
${onBilgilendirme(d)}${mesafeliSozlesme(d)}</body></html>`;
}
module.exports = { SELLER, onBilgilendirme, mesafeliSozlesme, fullDoc, CSS, sellerBlock };
