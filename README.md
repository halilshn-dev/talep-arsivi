# Talep Arşivi

## Amaç
Fabric buyer'dan gelen kumaş taleplerini **fotoğraf + benzersiz kod** ile kayıt altına almak, kumaşın üzerine yazılan kodla tüm bilgilere saniyeler içinde ulaşmak ve talebin karşılanma sürecini (durum, tarih, tedarikçi, açıklama) tek yerden takip etmek.

Telefonda uygulama gibi çalışır (PWA), internet olmadan da açılır. Veriler telefonun kendi hafızasında tutulur.

## Ekranlar

| Ekran | Ne yapılır |
|---|---|
| **Yeni** | Fotoğraf çek / galeriden seç, Talep Eden, Marka (yazdıkça süzülen listeden seçilir), Talep Tarihi (varsayılan bugün), Talep Tipi (Metraj / Kartela / Numune Topu). Kaydedince **benzersiz kod** üretilir (ör. `K26-12-001`). Bu kodu kumaşın üzerine yazarsın. |
| **Liste** | Tüm talepler fotoğraflı liste hâlinde. Durum ve tip filtresi, serbest arama. Kayda dokununca açılan ekranda tüm bilgiler değiştirilebilir. |
| **Kod Ara** | Kumaştaki kodu yaz → kaydın bilgileri direkt açılır. Kısa yazım da olur: `12-5` → `K26-12-005`; sadece `5` yazılırsa tüm aylardaki 5 numaralar listelenir. |

Kayıt detayında girilen/değiştirilen takip bilgileri:
- **Talep Durumu:** Devam ediyor (varsayılan) / Tamamlandı / İptal edildi
- **Talebin Karşılanma Tarihi:** sonradan eklenir, değiştirilir veya silinir ("Tamamlandı" seçilince boşsa bugünün tarihi otomatik gelir)
- **Tedarikçiler:** her tedarikçi için görsel + ad, **＋ Tedarikçi Ekle** ile istenen kadar tedarikçi. Her tedarikçi satırı otomatik **benzersiz kod** alır (`K26-12-001-T1`, `-T2` …); bu kod tedarikçi numunesinin üzerine yazılır. **Tamamlandı** için en az bir tedarikçi ve her tedarikçinin görseli zorunludur.
- **Açıklama** ve **Alınan Aksiyonlar** (talep geneli için, ayrı alanlar)

Sağ üstteki **⋮** menüsünden:
- **Excel'e Aktar (görselli)** – gerçek .xlsx dosyası; **her tedarikçi ayrı satır** (2 tedarikçili talep = 2 satır), kumaş ve tedarikçi görselleri hücrelerde, durum renkli, filtreli başlık
- **Yedek Al** – fotoğraflar dahil tek JSON dosyası
- **Yedekten Geri Yükle** – yeni telefona taşıma veya geri alma için
- **Güncellemeleri Denetle** – GitHub'daki son sürümü indirip uygulamayı yeniler (iPhone'da aşağı çekip yenileme olmadığı için). Menüde sürüm numarası da görünür; yeni sürüm arka planda gelirse ekranda **Yenile** bildirimi çıkar.

## Kod yapısı
`K` + yıl (2 hane) + `-` + ay (2 hane) + `-` + sıra no (3 hane) → `K26-12-001`, `K26-12-002` … Sıra **her ay 001'den** başlar (ayda 999 talebe kadar). Ay bilgisi koddan okunduğu için kumaşın ne zaman geldiği de kodla anlaşılır.

**Tedarikçi kodu:** talep kodu + `-T` + tedarikçi sıra no → `K26-12-001-T1`. Silinen tedarikçinin numarası tekrar verilmez. Kod Ara ekranında `K26-12-001-T2` (veya kısaca `12-1-T2`) yazılınca talep açılır ve o tedarikçi vurgulanır.

## GitHub Pages'e yükleme (5 dk)
1. GitHub'da yeni bir repo aç (ör. `talep-arsivi`). Public olmalı (ücretsiz Pages için).
2. Bu klasördeki **tüm dosyaları** repoya yükle: *Add file → Upload files* → dosyaları sürükle → *Commit changes*.
3. *Settings → Pages* → **Source:** *Deploy from a branch* → **Branch:** `main` / `/ (root)` → *Save*.
4. 1–2 dakika sonra adres hazır olur: `https://KULLANICI_ADIN.github.io/talep-arsivi/`

## Telefona kurma
- **Android (Chrome):** Adresi aç → sağ üst ⋮ → **Ana ekrana ekle / Uygulamayı yükle**.
- **iPhone (Safari):** Adresi aç → Paylaş → **Ana Ekrana Ekle**.

Ana ekrandaki ikondan açınca tam ekran uygulama gibi çalışır, kamera doğrudan açılır.

## Önemli notlar
- **Veriler sadece o telefonda** saklanır (sunucuya gitmez). Başka telefonda aynı adres boş açılır. Telefon değişimi veya tarayıcı verisinin temizlenmesine karşı haftada bir **Yedek Al** önerilir.
- Fotoğraflar otomatik küçültülüp sıkıştırılır (~200–400 KB), yüzlerce kayıt rahatça sığar.

## Özelleştirme
`app.js` dosyasının en üstündeki ayarlardan:
```js
const TYPES = ['Metraj', 'Kartela', 'Numune Topu'];          // talep tipleri
const STATUSES = ['Devam ediyor', 'Tamamlandı', 'İptal edildi'];
const BRANDS = ['BGA8', 'BGC8', /* ... */];                  // marka listesi
const CODE_PREFIX = 'K';                                       // kod ön eki
const SEQ_DIGITS = 3;                                          // sıra no hane sayısı
```
`app.js` içindeki `APP_VERSION` değerini de güncelle (menüde görünür). Dosyaları değiştirip GitHub'a yükledikten sonra `sw.js` içindeki `CACHE = 'talep-arsivi-v1'` değerini `v2`, `v3` … diye artır ki telefonlar yeni sürümü alsın.

## Dosyalar
```
index.html            ekranlar
style.css             görünüm
exceljs.min.js        Excel oluşturma kütüphanesi (ExcelJS 4.4.0)
app.js                tüm mantık (veritabanı, kod üretimi, liste, arama, dışa aktarma)
sw.js                 çevrimdışı çalışma
manifest.webmanifest  ana ekrana ekleme bilgileri
icon-192.png, icon-512.png  uygulama ikonları
.nojekyll             GitHub Pages için
```
