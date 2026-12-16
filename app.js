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
async function dataURLToBlob(dataURL) { return (await fetch(dataURL)).blob(); }

async function processImage(file) {
  const { img, url } = await loadImage(file);
  try {
    const photo = await drawToBlob(img, PHOTO_MAX, 0.82);
    const thumb = await blobToDataURL(await drawToBlob(img, THUMB_MAX, 0.7));
    return { photo, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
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
  fill('#dl-supplier', 'supplier');
}

/* =========================================================
   YENİ TALEP EKRANI
   ========================================================= */
const newType = makeSeg($('#newType'), TYPES);
let newPhoto = null;   // { photo: Blob, thumb: dataURL }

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
    if (prev.src && prev.src.startsWith('blob:')) URL.revokeObjectURL(prev.src);
    prev.src = URL.createObjectURL(newPhoto.photo);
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
      supplier: '',
      note: '',
      photo: newPhoto ? newPhoto.photo : null,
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
      ${r.supplier ? `<div class="line muted">Tedarikçi: ${esc(r.supplier)}</div>` : ''}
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
      (qCode && normCode(r.code).includes(qCode)) ||
      trLower([r.brand, r.requester, r.supplier, r.note, r.type].join(' ')).includes(q));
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
  const n = normCode(raw);
  const all = await dbAll();

  // 1) Birebir eşleşme
  const stripK = (s) => s.replace(/^[A-Z]+/, '');
  const exact = all.find((r) => normCode(r.code) === n) || all.find((r) => stripK(normCode(r.code)) === stripK(n));
  if (exact) { out.innerHTML = ''; return openSheet(exact.code); }

  // 2) Kısa yazım: "5" → sıra no 5 | "12-5" → Aralık ayı 5 nolu | "26-12-5" → tam kod
  const groups = (raw.match(/\d+/g) || []).map((g) => parseInt(g, 10));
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
  if (matches.length === 1) { out.innerHTML = ''; return openSheet(matches[0].code); }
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
  if (v === 'Tamamlandı' && !$('#eDone').value) {
    $('#eDone').value = todayISO();
    toast('Karşılanma tarihi bugün olarak dolduruldu');
  }
});
let current = null;       // açık kayıt
let pendingPhoto = null;  // değiştirilen yeni fotoğraf
let sheetPhotoURL = '';

function setSheetPhoto(blob) {
  if (sheetPhotoURL) URL.revokeObjectURL(sheetPhotoURL);
  sheetPhotoURL = blob ? URL.createObjectURL(blob) : '';
  $('#sheetPhoto').hidden = !blob;
  $('#sheetPhotoEmpty').hidden = !!blob;
  if (blob) $('#sheetPhoto').src = sheetPhotoURL; else $('#sheetPhoto').removeAttribute('src');
}

async function openSheet(code) {
  const r = await dbGet(code);
  if (!r) return toast('Kayıt bulunamadı');
  current = r;
  pendingPhoto = null;
  $('#sheetCode').textContent = r.code;
  setSheetPhoto(r.photo);
  $('#eRequester').value = r.requester || '';
  $('#eBrand').value = r.brand || '';
  $('#eDate').value = r.date || '';
  eType.set(r.type);
  eStatus.set(r.status || DEFAULT_STATUS);
  $('#eDone').value = r.doneDate || '';
  $('#eSupplier').value = r.supplier || '';
  $('#eNote').value = r.note || '';
  $('#eMeta').textContent = `Oluşturma: ${fmtDateTime(r.createdAt)} · Son güncelleme: ${fmtDateTime(r.updatedAt)}`;
  $('#sheet').classList.remove('hidden');
  $('.sheet-body').scrollTop = 0;
}
function closeSheet() {
  $('#sheet').classList.add('hidden');
  setSheetPhoto(null);
  current = null;
  pendingPhoto = null;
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
$('#sheetPhoto').addEventListener('click', () => openPhotoView(sheetPhotoURL));
$('#eDoneToday').addEventListener('click', () => { $('#eDone').value = todayISO(); });
$('#eDoneClear').addEventListener('click', () => { $('#eDone').value = ''; });
$('#sheetClose').addEventListener('click', closeSheet);
$('#sheetCopy').addEventListener('click', () => current && copyText(current.code));

$('#sheetSave').addEventListener('click', async () => {
  if (!current) return;
  const requester = $('#eRequester').value.trim();
  const brand = $('#eBrand').value.trim();
  if (!requester || !brand) return toast('Talep eden ve marka boş olamaz');
  const doneDate = $('#eDone').value;
  const date = $('#eDate').value || current.date;
  if (doneDate && date && doneDate < date) return toast('Karşılanma tarihi talep tarihinden önce olamaz');
  const updated = {
    ...current,
    requester, brand, date,
    type: eType.get() || current.type,
    status: eStatus.get() || DEFAULT_STATUS,
    doneDate,
    supplier: $('#eSupplier').value.trim(),
    note: $('#eNote').value.trim(),
    updatedAt: Date.now(),
  };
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
  const head = ['Kod', 'Talep Tarihi', 'Talep Eden', 'Marka', 'Talep Tipi', 'Durum', 'Karşılanma Tarihi', 'Süre (gün)', 'Tedarikçi', 'Açıklama', 'Oluşturma', 'Son Güncelleme'];
  const cell = (v) => {
    const s = String(v ?? '');
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head.join(';')];
  for (const r of all) {
    lines.push([
      r.code, fmtDate(r.date), r.requester, r.brand, r.type, r.status,
      r.doneDate ? fmtDate(r.doneDate) : '', r.doneDate ? daysBetween(r.date, r.doneDate) : '',
      r.supplier, r.note, fmtDateTime(r.createdAt), fmtDateTime(r.updatedAt),
    ].map(cell).join(';'));
  }
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  download(`talep-arsivi-${todayISO()}.csv`, blob);
  toast('Excel dosyası indirildi');
});

$('#mBackup').addEventListener('click', async () => {
  toast('Yedek hazırlanıyor…');
  const all = await dbAll();
  const out = [];
  for (const r of all) {
    out.push({ ...r, photo: r.photo ? await blobToDataURL(r.photo) : null });
  }
  const blob = new Blob([JSON.stringify({ app: 'kumas-talep', version: 1, exportedAt: new Date().toISOString(), records: out })], { type: 'application/json' });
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
      await dbPut({ ...r, photo: r.photo ? await dataURLToBlob(r.photo) : null });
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
refreshDatalists();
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
