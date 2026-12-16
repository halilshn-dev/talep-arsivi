'use strict';

/* =========================================================
   AYARLAR — buradan kolayca değiştirilebilir
   ========================================================= */
const TYPES = ['Metraj', 'Kartela', 'Numune Topu'];
const STATUSES = ['Devam ediyor', 'Tamamlandı', 'İptal edildi'];
const DEFAULT_STATUS = 'Devam ediyor';
const CODE_PREFIX = 'K';          // Kod biçimi: K26-12-001  (K + yıl + ay + sıra no, sıra her ay 001'den başlar)
const SEQ_DIGITS = 3;             // Sıra numarası hane sayısı (ayda 999'a kadar)
const PHOTO_MAX = 1600;           // Saklanan fotoğrafın en uzun kenarı (px)
const THUMB_MAX = 240;            // Liste küçük görsel boyutu (px)

/* =========================================================
   VERİTABANI (IndexedDB — veriler telefonda saklanır)
   ========================================================= */
const DB_NAME = 'kumas-talep-db';
let dbPromise;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('requests')) db.createObjectStore('requests', { keyPath: 'code' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbPromise;
}
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });

async function dbAll() {
  const db = await openDB();
  return reqP(db.transaction('requests').objectStore('requests').getAll());
}
async function dbGet(code) {
  const db = await openDB();
  return reqP(db.transaction('requests').objectStore('requests').get(code));
}
async function dbPut(rec) {
  const db = await openDB();
  const tx = db.transaction('requests', 'readwrite');
  tx.objectStore('requests').put(rec);
  return txDone(tx);
}
async function dbDelete(code) {
  const db = await openDB();
  const tx = db.transaction('requests', 'readwrite');
  tx.objectStore('requests').delete(code);
  return txDone(tx);
}

/** Yeni kayıt için benzersiz kod üretir ve kaydı tek işlemde ekler. */
async function dbCreate(rec) {
  const db = await openDB();
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const key = 'seq-' + yy + mm;          // sıra her ay sıfırlanır
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['requests', 'meta'], 'readwrite');
    const meta = tx.objectStore('meta');
    const store = tx.objectStore('requests');
    meta.get(key).onsuccess = (e) => {
      let n = (e.target.result && e.target.result.value) || 0;
      const tryNext = () => {
        n++;
        const code = `${CODE_PREFIX}${yy}-${mm}-${String(n).padStart(SEQ_DIGITS, '0')}`;
        store.get(code).onsuccess = (ev) => {
          if (ev.target.result) return tryNext();   // kod varsa bir sonrakine geç
          rec.code = code;
          store.add(rec);
          meta.put({ key, value: n });
        };
      };
      tryNext();
    };
    tx.oncomplete = () => resolve(rec);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** Yedekten yüklenen kodlara göre sayaçları ileri alır (çakışma olmasın). */
async function syncCounters(records) {
  const db = await openDB();
  const max = {};
  for (const r of records) {
    const p = parseCode(r.code);
    if (!p) continue;
    const k = p.yy + (p.mm || '');
    max[k] = Math.max(max[k] || 0, p.seq);
  }
  const tx = db.transaction('meta', 'readwrite');
  const meta = tx.objectStore('meta');
  for (const k of Object.keys(max)) {
    const key = 'seq-' + k;
    meta.get(key).onsuccess = (e) => {
      const cur = (e.target.result && e.target.result.value) || 0;
      if (max[k] > cur) meta.put({ key, value: max[k] });
    };
  }
  return txDone(tx);
}

/* =========================================================
   YARDIMCILAR
   ========================================================= */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const trLower = (s) => String(s || '').toLocaleLowerCase('tr');

/** Kodu parçalarına ayırır: K26-12-001 → {yy:'26', mm:'12', seq:1}. Eski K26-0001 biçimini de tanır. */
function parseCode(code) {
  let m = /^[A-Z]*(\d{2})-(\d{2})-(\d+)$/.exec(code || '');
  if (m) return { yy: m[1], mm: m[2], seq: parseInt(m[3], 10) };
  m = /^[A-Z]*(\d{2})-(\d+)$/.exec(code || '');
  if (m) return { yy: m[1], mm: null, seq: parseInt(m[2], 10) };
  return null;
}

function todayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}
function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
function fmtDateTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
}
function daysBetween(a, b) {
  if (!a || !b) return '';
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
function statusClass(s) { return 's-' + String(s || '').split(' ')[0]; }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Kopyalandı: ' + text); }
  catch { toast(text); }
}

/** Segment (buton grubu) oluşturur; get/set döner. */
function makeSeg(el, options, onChange) {
  el.innerHTML = options.map((o) => `<button type="button" data-v="${esc(o)}">${esc(o)}</button>`).join('');
  let value = '';
  const set = (v) => {
    value = v || '';
    el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === value));
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    set(b.dataset.v);
    onChange && onChange(value);
  });
  return { get: () => value, set };
}

/* ---------- Fotoğraf işleme (küçültüp sıkıştırır) ---------- */
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Görsel okunamadı')); };
    img.src = url;
  });
}
function drawToBlob(img, max, quality) {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
}
const blobToDataURL = (blob) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(fr.result);
  fr.onerror = () => rej(fr.error);
  fr.readAsDataURL(blob);
});
/**
 * Fotoğrafı küçültür ve METİN (dataURL) olarak döndürür.
 * Not: iPhone'da (Safari/WebKit) veritabanına "Blob" olarak kaydedilen görseller
 * sonradan açılırken bozulabiliyor ("?" işareti). Bu yüzden görseller metin olarak saklanır.
 */
async function processImage(file) {
  const { img, url } = await loadImage(file);
  try {
    const photo = await blobToDataURL(await drawToBlob(img, PHOTO_MAX, 0.8));
    const thumb = await blobToDataURL(await drawToBlob(img, THUMB_MAX, 0.7));
    return { photo, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Eski sürümde Blob olarak kaydedilmiş fotoğrafları metne çevirir; okunamıyorsa boşaltır. */
async function migrateRecord(r) {
  let changed = false;
  if (r.photo && typeof r.photo !== 'string') {
    try { r.photo = await blobToDataURL(r.photo); } catch { r.photo = ''; }
    changed = true;
  }
  if (!Array.isArray(r.suppliers)) {
    r.suppliers = r.supplier ? [{ name: r.supplier, photo: '', thumb: '' }] : [];
    delete r.supplier;
    changed = true;
  }
  // Her tedarikçiye benzersiz kod: <talep kodu>-T1, -T2 ... (numaralar silinse de tekrar kullanılmaz)
  let seq = r.supSeq || 0;
  for (const x of r.suppliers) {
    const m = /-T(\d+)$/.exec(x.code || '');
    if (m) seq = Math.max(seq, parseInt(m[1], 10));
  }
  for (const x of r.suppliers) {
    if (!x.code) { seq++; x.code = `${r.code}-T${seq}`; changed = true; }
  }
  if ((r.supSeq || 0) !== seq) { r.supSeq = seq; changed = true; }
  return changed;
}
async function migrateAll() {
  const all = await dbAll();
  for (const r of all) {
    if (await migrateRecord(r)) await dbPut(r);
  }
}

/** Kayıttaki tedarikçi adlarını döndürür. */
function supplierCodes(r) {
  return Array.isArray(r.suppliers) ? r.suppliers.map((s) => s.code).filter(Boolean) : [];
}
function supplierNames(r) {
  if (Array.isArray(r.suppliers)) return r.suppliers.map((s) => s.name).filter(Boolean);
  return r.supplier ? [r.supplier] : [];
}

/* =========================================================
   SEKME GEÇİŞLERİ
   ========================================================= */
const TITLES = { new: 'Yeni Talep', list: 'Talep Listesi', search: 'Kod ile Ara' };
function showView(name) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  $('#title').textContent = TITLES[name];
  if (name === 'list') renderList();
  if (name === 'search') setTimeout(() => $('#codeInput').focus(), 50);
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

/* =========================================================
   ÖNERİ LİSTELERİ (talep eden / marka / tedarikçi)
   ========================================================= */
async function refreshDatalists(all) {
  all = all || await dbAll();
  const fill = (id, field) => {
    const vals = [...new Set(all.map((r) => (r[field] || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
    $(id).innerHTML = vals.map((v) => `<option value="${esc(v)}">`).join('');
  };
  fill('#dl-requester', 'requester');
  fill('#dl-brand', 'brand');
  const sups = [...new Set(all.flatMap(supplierNames).map((s) => s.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
  $('#dl-supplier').innerHTML = sups.map((v) => `<option value="${esc(v)}">`).join('');
}

/* =========================================================
   YENİ TALEP EKRANI
   ========================================================= */
const newType = makeSeg($('#newType'), TYPES);
let newPhoto = null;   // { photo: dataURL, thumb: dataURL }

function resetNewForm() {
  $('#newForm').reset();
  $('#newDate').value = todayISO();
  newType.set('');
  newPhoto = null;
  $('#newPhotoPreview').hidden = true;
  $('#newPhotoPreview').removeAttribute('src');
  $('#newPhotoEmpty').hidden = false;
}

async function onNewPhoto(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    newPhoto = await processImage(file);
    const prev = $('#newPhotoPreview');
    prev.src = newPhoto.photo;
    prev.hidden = false;
    $('#newPhotoEmpty').hidden = true;
  } catch (err) {
    toast('Fotoğraf yüklenemedi');
  }
}
$('#newCamera').addEventListener('change', onNewPhoto);
$('#newGallery').addEventListener('change', onNewPhoto);
$('#newPhotoPreview').addEventListener('click', (e) => openPhotoView(e.target.src));

$('#newForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const requester = f.requester.value.trim();
  const brand = f.brand.value.trim();
  const date = f.date.value || todayISO();
  const type = newType.get();
  if (!requester || !brand) return toast('Talep eden ve marka zorunlu');
  if (!type) return toast('Talep tipini seç');
  if (!newPhoto && !confirm('Fotoğraf eklenmedi. Fotoğrafsız devam edilsin mi?')) return;

  const btn = $('#newSubmit');
  btn.disabled = true;
  try {
    const now = Date.now();
    const rec = await dbCreate({
      requester, brand, date, type,
      status: DEFAULT_STATUS,
      doneDate: '',
      suppliers: [],
      note: '',
      photo: newPhoto ? newPhoto.photo : '',
      thumb: newPhoto ? newPhoto.thumb : '',
      createdAt: now,
      updatedAt: now,
    });
    lastCreated = rec.code;
    $('#createdCode').textContent = rec.code;
    $('#createdModal').classList.remove('hidden');
    resetNewForm();
    refreshDatalists();
  } catch (err) {
    console.error(err);
    toast('Kayıt sırasında hata oluştu');
  } finally {
    btn.disabled = false;
  }
});

let lastCreated = '';
$('#createdCopy').addEventListener('click', () => copyText(lastCreated));
$('#createdNew').addEventListener('click', () => $('#createdModal').classList.add('hidden'));
$('#createdOpen').addEventListener('click', () => { $('#createdModal').classList.add('hidden'); openSheet(lastCreated); });

/* =========================================================
   LİSTE EKRANI
   ========================================================= */
let statusFilter = 'Tümü';
let typeFilter = 'Tüm tipler';

function renderChips(all) {
  const counts = { 'Tümü': all.length };
  STATUSES.forEach((s) => (counts[s] = all.filter((r) => r.status === s).length));
  $('#statusChips').innerHTML = ['Tümü', ...STATUSES]
    .map((s) => `<button data-v="${esc(s)}" class="${s === statusFilter ? 'on' : ''}">${esc(s)} (${counts[s]})</button>`).join('');
  $('#typeChips').innerHTML = ['Tüm tipler', ...TYPES]
    .map((t) => `<button data-v="${esc(t)}" class="${t === typeFilter ? 'on' : ''}">${esc(t)}</button>`).join('');
}
$('#statusChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { statusFilter = b.dataset.v; renderList(); } });
$('#typeChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { typeFilter = b.dataset.v; renderList(); } });
$('#listSearch').addEventListener('input', () => renderList());

function cardHTML(r) {
  const thumb = r.thumb ? `style="background-image:url('${r.thumb}')"` : '';
  const doneInfo = r.doneDate
    ? `Karşılandı: ${fmtDate(r.doneDate)} (${daysBetween(r.date, r.doneDate)} gün)`
    : (r.status === 'Devam ediyor' ? `${daysBetween(r.date, todayISO())} gündür açık` : '');
  return `<li class="card" data-code="${esc(r.code)}">
    <div class="thumb" ${thumb}>${r.thumb ? '' : '📷'}</div>
    <div class="card-body">
      <div class="card-top"><span class="code">${esc(r.code)}</span><span class="badge ${statusClass(r.status)}">${esc(r.status)}</span></div>
      <div class="line"><b>${esc(r.brand)}</b> · ${esc(r.type)}</div>
      <div class="line muted">${esc(r.requester)} · ${fmtDate(r.date)}</div>
      ${supplierNames(r).length ? `<div class="line muted">Tedarikçi: ${esc(supplierNames(r).join(', '))}</div>` : ''}
      ${doneInfo ? `<div class="line small muted">${doneInfo}</div>` : ''}
    </div>
  </li>`;
}

async function renderList() {
  const all = await dbAll();
  renderChips(all);
  const q = trLower($('#listSearch').value.trim());
  const qCode = normCode(q);
  let rows = all.filter((r) =>
    (statusFilter === 'Tümü' || r.status === statusFilter) &&
    (typeFilter === 'Tüm tipler' || r.type === typeFilter));
  if (q) {
    rows = rows.filter((r) =>
      (qCode && [r.code, ...supplierCodes(r)].some((c) => normCode(c).includes(qCode))) ||
      trLower([r.brand, r.requester, ...supplierNames(r), r.note, r.type].join(' ')).includes(q));
  }
  rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
  $('#listInfo').textContent = `${rows.length} kayıt`;
  $('#list').innerHTML = rows.length
    ? rows.map(cardHTML).join('')
    : `<li class="empty">${all.length ? 'Filtreye uyan kayıt yok' : 'Henüz talep yok. "Yeni" sekmesinden ilk talebi oluştur.'}</li>`;
}
$('#list').addEventListener('click', (e) => {
  const c = e.target.closest('.card');
  if (c) openSheet(c.dataset.code);
});

/* =========================================================
   KOD İLE ARA
   ========================================================= */
$('#codeInput').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase(); });
$('#codeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const raw = $('#codeInput').value.trim();
  const out = $('#codeResult');
  if (!raw) return;
  const all = await dbAll();

  // Tedarikçi kodu mu? (ör. K26-12-001-T2 veya 12-1-T2)
  let supNo = null;
  let base = raw;
  const tm = /[\s\-\/]*T\s*(\d+)\s*$/i.exec(raw);
  if (tm) { supNo = parseInt(tm[1], 10); base = raw.slice(0, tm.index); }
  const n = normCode(base);
  const openFound = (rec) => {
    out.innerHTML = '';
    if (supNo === null) return openSheet(rec.code);
    const supCode = `${rec.code}-T${supNo}`;
    const has = (rec.suppliers || []).some((x) => x.code === supCode);
    if (!has) toast(`${supCode} bulunamadı, talep açıldı`);
    return openSheet(rec.code, has ? supCode : null);
  };

  // 1) Birebir eşleşme
  const stripK = (s) => s.replace(/^[A-Z]+/, '');
  const exact = all.find((r) => normCode(r.code) === n) || all.find((r) => stripK(normCode(r.code)) === stripK(n));
  if (exact) return openFound(exact);

  // 2) Kısa yazım: "5" → sıra no 5 | "12-5" → Aralık ayı 5 nolu | "26-12-5" → tam kod
  const groups = (base.match(/\d+/g) || []).map((g) => parseInt(g, 10));
  let matches = [];
  if (groups.length >= 1 && groups.length <= 3) {
    const [yy, mm, seq] = groups.length === 3 ? groups : groups.length === 2 ? [null, ...groups] : [null, null, groups[0]];
    matches = all.filter((r) => {
      const p = parseCode(r.code);
      if (!p || p.seq !== seq) return false;
      if (mm !== null && parseInt(p.mm, 10) !== mm) return false;
      if (yy !== null && parseInt(p.yy, 10) !== yy) return false;
      return true;
    });
  }
  if (matches.length === 1) return openFound(matches[0]);
  if (matches.length > 1) {
    matches.sort((a, b) => b.createdAt - a.createdAt);
    out.innerHTML = `<p class="muted small">Birden fazla kayıt bulundu:</p><ul class="cards">${matches.map(cardHTML).join('')}</ul>`;
    return;
  }
  out.innerHTML = `<div class="empty">“${esc(raw)}” koduyla kayıt bulunamadı.</div>`;
});
$('#codeResult').addEventListener('click', (e) => {
  const c = e.target.closest('.card');
  if (c) openSheet(c.dataset.code);
});

/* =========================================================
   DETAY / DÜZENLEME
   ========================================================= */
const eType = makeSeg($('#eType'), TYPES);
const eStatus = makeSeg($('#eStatus'), STATUSES, (v) => {
  if (v !== 'Tamamlandı') return;
  if (!$('#eDone').value) $('#eDone').value = todayISO();
  if (!sups.some((x) => x.name || x.photo)) {
    if (!sups.length) sups.push(newSup());
    renderSups();
  }
  toast('Tamamlandı için tedarikçi adı ve görseli gerekli');
  setTimeout(() => $('#supList').scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
});
let current = null;       // açık kayıt
let pendingPhoto = null;  // değiştirilen yeni kumaş fotoğrafı
let sups = [];            // düzenlenen tedarikçiler: [{ code, name, photo, thumb }]
let supSeq = 0;           // bu talepte verilen son tedarikçi numarası

function newSup() {
  supSeq++;
  return { code: `${current.code}-T${supSeq}`, name: '', photo: '', thumb: '' };
}
let supPhotoTarget = -1;  // görsel eklenecek tedarikçi satırı

function setSheetPhoto(src) {
  $('#sheetPhoto').hidden = !src;
  $('#sheetPhotoEmpty').hidden = !!src;
  if (src) $('#sheetPhoto').src = src; else $('#sheetPhoto').removeAttribute('src');
}

/* ---------- Tedarikçi satırları ---------- */
function renderSups() {
  $('#supList').innerHTML = sups.map((x, i) => `
    <div class="sup" data-i="${i}" data-code="${esc(x.code)}">
      <div class="sup-photo ${x.photo ? 'has' : ''}" data-act="${x.photo ? 'view' : 'pick'}">
        ${x.photo ? `<img src="${x.thumb || x.photo}" alt=""><button type="button" class="sup-change" data-act="pick" aria-label="Görseli değiştir">↻</button>`
                  : '<span>📷<br>Görsel</span>'}
      </div>
      <div class="sup-mid">
        <button type="button" class="sup-code" data-act="copy" title="Kodu kopyala">${esc(x.code)} <span>⧉</span></button>
        <input type="text" class="sup-name" list="dl-supplier" placeholder="Tedarikçi adı" value="${esc(x.name)}">
      </div>
      <button type="button" class="icon-btn dark sup-del" data-act="del" aria-label="Tedarikçiyi kaldır">✕</button>
    </div>`).join('') || '<div class="muted small sup-empty">Henüz tedarikçi eklenmedi.</div>';
}
$('#supList').addEventListener('input', (e) => {
  const row = e.target.closest('.sup');
  if (row && e.target.classList.contains('sup-name')) sups[+row.dataset.i].name = e.target.value;
});
$('#supList').addEventListener('click', (e) => {
  const actEl = e.target.closest('[data-act]');
  const row = e.target.closest('.sup');
  if (!actEl || !row) return;
  const i = +row.dataset.i;
  const act = actEl.dataset.act;
  if (act === 'pick') { e.stopPropagation(); supPhotoTarget = i; $('#supFile').click(); }
  else if (act === 'view') openPhotoView(sups[i].photo);
  else if (act === 'copy') copyText(sups[i].code);
  else if (act === 'del') {
    if ((sups[i].name || sups[i].photo) && !confirm(`${sups[i].code} ${sups[i].name || ''} kaldırılsın mı? (Bu kod tekrar kullanılmaz)`)) return;
    sups.splice(i, 1);
    renderSups();
  }
});
$('#supAdd').addEventListener('click', () => {
  sups.push(newSup());
  renderSups();
  const inputs = document.querySelectorAll('#supList .sup-name');
  inputs[inputs.length - 1].focus();
});
$('#supFile').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file || supPhotoTarget < 0 || !sups[supPhotoTarget]) return;
  try {
    const { photo, thumb } = await processImage(file);
    sups[supPhotoTarget].photo = photo;
    sups[supPhotoTarget].thumb = thumb;
    renderSups();
  } catch { toast('Görsel yüklenemedi'); }
});

async function openSheet(code, highlightSup) {
  const r = await dbGet(code);
  if (!r) return toast('Kayıt bulunamadı');
  if (await migrateRecord(r)) await dbPut(r);
  current = r;
  pendingPhoto = null;
  $('#sheetCode').textContent = r.code;
  setSheetPhoto(r.photo || r.thumb);
  $('#eRequester').value = r.requester || '';
  $('#eBrand').value = r.brand || '';
  $('#eDate').value = r.date || '';
  eType.set(r.type);
  eStatus.set(r.status || DEFAULT_STATUS);
  $('#eDone').value = r.doneDate || '';
  supSeq = r.supSeq || 0;
  sups = (r.suppliers || []).map((x) => ({ code: x.code, name: x.name || '', photo: x.photo || '', thumb: x.thumb || '' }));
  renderSups();
  $('#eNote').value = r.note || '';
  $('#eMeta').textContent = `Oluşturma: ${fmtDateTime(r.createdAt)} · Son güncelleme: ${fmtDateTime(r.updatedAt)}`;
  $('#sheet').classList.remove('hidden');
  $('.sheet-body').scrollTop = 0;
  if (highlightSup) {
    const row = document.querySelector(`#supList .sup[data-code="${CSS.escape(highlightSup)}"]`);
    if (row) {
      setTimeout(() => row.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      row.classList.add('hit');
      setTimeout(() => row.classList.remove('hit'), 3000);
    }
  }
}
function closeSheet() {
  $('#sheet').classList.add('hidden');
  setSheetPhoto('');
  current = null;
  pendingPhoto = null;
  sups = [];
}

async function onSheetPhoto(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    pendingPhoto = await processImage(file);
    setSheetPhoto(pendingPhoto.photo);
    toast('Yeni fotoğraf — kaydetmeyi unutma');
  } catch { toast('Fotoğraf yüklenemedi'); }
}
$('#sheetCamera').addEventListener('change', onSheetPhoto);
$('#sheetGallery').addEventListener('change', onSheetPhoto);
$('#sheetPhoto').addEventListener('click', (e) => openPhotoView(e.target.src));
$('#eDoneToday').addEventListener('click', () => { $('#eDone').value = todayISO(); });
$('#eDoneClear').addEventListener('click', () => { $('#eDone').value = ''; });
$('#sheetClose').addEventListener('click', closeSheet);
$('#sheetCopy').addEventListener('click', () => current && copyText(current.code));

function flagSup(i, msg) {
  toast(msg);
  const row = document.querySelectorAll('#supList .sup')[i];
  if (row) {
    row.classList.add('warn');
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => row.classList.remove('warn'), 2500);
  }
}

$('#sheetSave').addEventListener('click', async () => {
  if (!current) return;
  const requester = $('#eRequester').value.trim();
  const brand = $('#eBrand').value.trim();
  if (!requester || !brand) return toast('Talep eden ve marka boş olamaz');
  const doneDate = $('#eDone').value;
  const date = $('#eDate').value || current.date;
  if (doneDate && date && doneDate < date) return toast('Karşılanma tarihi talep tarihinden önce olamaz');
  const status = eStatus.get() || DEFAULT_STATUS;

  // Tedarikçi kontrolleri (boş satırlar yok sayılır)
  const rows = sups.map((x, i) => ({ i, code: x.code, name: x.name.trim(), photo: x.photo, thumb: x.thumb })).filter((x) => x.name || x.photo);
  const noName = rows.find((x) => !x.name);
  if (noName) return flagSup(noName.i, 'Görsel eklenen tedarikçinin adını gir');
  if (status === 'Tamamlandı') {
    if (!rows.length) return flagSup(0, 'Tamamlandı için en az bir tedarikçi adı ve görseli gerekli');
    const noPhoto = rows.find((x) => !x.photo);
    if (noPhoto) return flagSup(noPhoto.i, `"${noPhoto.name}" için görsel ekle`);
  }

  const updated = {
    ...current,
    requester, brand, date,
    type: eType.get() || current.type,
    status,
    doneDate,
    suppliers: rows.map(({ code, name, photo, thumb }) => ({ code, name, photo: photo || '', thumb: thumb || '' })),
    supSeq,
    note: $('#eNote').value.trim(),
    updatedAt: Date.now(),
  };
  delete updated.supplier;
  if (pendingPhoto) { updated.photo = pendingPhoto.photo; updated.thumb = pendingPhoto.thumb; }
  try {
    await dbPut(updated);
    toast('Kaydedildi');
    closeSheet();
    refreshDatalists();
    if ($('#view-list').classList.contains('active')) renderList();
  } catch (err) {
    console.error(err);
    toast('Kaydedilemedi');
  }
});

$('#sheetDelete').addEventListener('click', async () => {
  if (!current) return;
  if (!confirm(`${current.code} kodlu talep kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`)) return;
  await dbDelete(current.code);
  toast('Silindi');
  closeSheet();
  renderList();
  refreshDatalists();
});

/* ---------- Tam ekran fotoğraf ---------- */
function openPhotoView(src) {
  if (!src) return;
  $('#photoViewImg').src = src;
  $('#photoView').classList.remove('hidden');
}
$('#photoView').addEventListener('click', () => $('#photoView').classList.add('hidden'));

/* =========================================================
   MENÜ: Excel'e aktar, yedek al, geri yükle
   ========================================================= */
$('#menuBtn').addEventListener('click', async () => {
  const all = await dbAll();
  $('#menuInfo').textContent = `Toplam ${all.length} talep kayıtlı.`;
  $('#menu').classList.remove('hidden');
});
$('#mClose').addEventListener('click', () => $('#menu').classList.add('hidden'));
$('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') $('#menu').classList.add('hidden'); });

function download(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

$('#mExport').addEventListener('click', async () => {
  const all = (await dbAll()).sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.createdAt - b.createdAt);
  const head = ['Kod', 'Talep Tarihi', 'Talep Eden', 'Marka', 'Talep Tipi', 'Durum', 'Karşılanma Tarihi', 'Süre (gün)', 'Tedarikçi', 'Tedarikçi Sayısı', 'Görselli Tedarikçi', 'Açıklama', 'Oluşturma', 'Son Güncelleme'];
  const cell = (v) => {
    const s = String(v ?? '');
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head.join(';')];
  for (const r of all) {
    lines.push([
      r.code, fmtDate(r.date), r.requester, r.brand, r.type, r.status,
      r.doneDate ? fmtDate(r.doneDate) : '', r.doneDate ? daysBetween(r.date, r.doneDate) : '',
      (r.suppliers || []).filter((x) => x.name).map((x) => `${x.code} ${x.name}`).join(', '), supplierNames(r).length, (r.suppliers || []).filter((x) => x.photo).length,
      r.note, fmtDateTime(r.createdAt), fmtDateTime(r.updatedAt),
    ].map(cell).join(';'));
  }
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  download(`talep-arsivi-${todayISO()}.csv`, blob);
  toast('Excel dosyası indirildi');
});

$('#mBackup').addEventListener('click', async () => {
  toast('Yedek hazırlanıyor…');
  await migrateAll();
  const out = await dbAll();
  const blob = new Blob([JSON.stringify({ app: 'talep-arsivi', version: 2, exportedAt: new Date().toISOString(), records: out })], { type: 'application/json' });
  download(`talep-arsivi-yedek-${todayISO()}.json`, blob);
});

$('#mRestore').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const recs = Array.isArray(data) ? data : data.records;
    if (!Array.isArray(recs)) throw new Error('Geçersiz dosya');
    if (!confirm(`${recs.length} kayıt yüklenecek. Aynı koda sahip mevcut kayıtların üzerine yazılır. Devam edilsin mi?`)) return;
    for (const r of recs) {
      if (!r.code) continue;
      const rec = { ...r };
      await migrateRecord(rec);
      await dbPut(rec);
    }
    await syncCounters(recs);
    toast(`${recs.length} kayıt geri yüklendi`);
    $('#menu').classList.add('hidden');
    refreshDatalists();
    renderList();
  } catch (err) {
    console.error(err);
    toast('Yedek dosyası okunamadı');
  }
});

/* =========================================================
   BAŞLANGIÇ
   ========================================================= */
resetNewForm();
migrateAll().catch(() => {}).finally(() => refreshDatalists());
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
// Geri tuşu / ESC ile açık pencereleri kapat
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#photoView').classList.contains('hidden')) return $('#photoView').classList.add('hidden');
  if (!$('#sheet').classList.contains('hidden')) return closeSheet();
  $('#menu').classList.add('hidden');
  $('#createdModal').classList.add('hidden');
});
