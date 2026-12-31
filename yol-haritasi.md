# 🗺️ yol-haritasi.md — E-ticaret Operasyon Masası

> Bu dosya **nereye gittiğimizi** tutar. `brain.md` ise **ne olduğunu ve neden öyle olduğunu**
> tutar. İkisi karışmamalı: faz tanımları yalnızca burada, ölçüm sonuçları yalnızca brain.md'de.
> Aynı bilgi iki yerde durursa zamanla ayrışır ve ikisine de güven biter.

**Oluşturuldu:** 2026-08-07 · **Temel alınan sürüm:** v0.8.3
**Kaynak:** kullanıcının iki not belgesi (vizyon + kod değerlendirmesi) ve bu belgedeki
iddiaların kodda tek tek doğrulanması.

**Sekiz fazın hepsi bitti** (B v0.9.0 · Ö v0.10.0 · A v0.11.0 · K v0.12.0 · S v0.13.0 ·
D v0.14.0 · C v0.15.0 · T v0.16.0+v0.17.0), **Faz G'nin kod gerektiren kalemleri kapandı**
(v0.18.0) ve **Faz İ eklendi** (v0.19.0).

⚠️ **Faz İ bu belgede planlanmamıştı** — GSC dışa aktarımlarının incelenmesinden çıkan
ölçümle doğdu: uygulama ürün dışı 5.700 sorgu / 101.118 gösterimi hiç görmüyordu, çünkü
altı araç ekranının hepsi ürün-merkezliydi ve GSC çağrısı bile ürün yoluyla filtreleniyordu.
Yol haritası bir yerde eksikti ve eksikliği ölçüm gösterdi; kayıt `brain.md` 0b8/0c0'da.

Sonraki GSC değerlendirmesi [Planlanan kontrol](#planlanan-kontrol) bölümünde. Faz ayrıntıları aşağıda, sürüm ölçümleri `brain.md` dosyasında.

---

## 18 Kasım 2026 çalışma sırası

**21 Kasım doğrulama.** IdeaSoft işlevi pilotta yayımlandı ve anahtar, kullanıcı onayıyla
Supabase Secrets’a kaydedildi. Masaüstü ortak bağlantı testi başarılı. Supabase envanterinde
58 kategori, 265 marka ve 252 blog kaydı doğrulandı. Ürünler'de ortak **Getir** ile sürüm
kontrollü **Gönder** önizlemesi ve GSC ölçüm kaydı geliştirildi. Kategori, marka ve blog
taslak üretimi yerelde ortak Gemini bağlantısına geçirildi. IdeaSoft ürün gönderimi pilotta
etkin. Masaüstünde canlı fark önizlemesi ve değişiklik yokken gönderimin kapalı olduğu
doğrulandı. Mağaza yazma sonrası ölçüm kaydı, pilotta geri alınan test verisiyle doğrulandı.
Bakım ekranından canlı envanter yenilemesi 575 kayıtla tamamlandı. Gemini işlevi pilotta
yayımlandı. Ayarlar'daki test, mevcut JWT doğrulamasıyla ortak işlevin anahtar kontrolüne
ulaştı. Gemini anahtarı ve canlı model doğrulaması açık. Tek seferlik otomatik devam
çalıştı ve kaldırıldı.

Ürünlerin meta SEO, açıklama ve teknik tablo üretimi ortak Gemini bağlantısına, sürüm
geçmişi ve geri yükleme ortak Supabase taslağına bağlandı. JSON-LD ortak katalog ve taslağı
kullanır. İki ürün SEO geçişi pilotta uygulandı ve geçici kayıtlarla geçmiş, sürüm çakışması
ve yeniden deneme doğrulandı. Canlı Gemini üretimi, ortak anahtarın tanımlanmasını bekliyor.
Test uygulaması ortak katalog ve JSON-LD çıktısını açtı. Bakım paneli ekip oturumunda
sunucudaki bağlantıları denetliyor. IdeaSoft günlük token yenilemesi pilot Vault’a bağlandı.
Çalışma alanı sahibi cihaz testini çalıştırdı, ortak bağlantı doğrulandı ve mağaza
önizlemesi açıldı. Ortak Gemini anahtarının tanımlanması açık.

**22 Kasım doğrulama.** Bağlantı geri geldiğinde masaüstü göstergesi Supabase’i çevrimiçi
gösterdi ve ortak IdeaSoft salt okunur erişim testi geçti. Kategori, marka ve blog oluşturma,
SEO gönderme ve yayımlama akışları ortak IdeaSoft işlevine bağlandı. Yeni Supabase geçişi
doğrulanmış mağaza durumunu, sürüm çakışmasını ve Realtime güncellemelerini kapsıyor.
Geçiş ve IdeaSoft işlevi pilotta yayımlandı. Geçici SQL senaryoları ve masaüstündeki
ortak IdeaSoft bağlantı testi geçti. Gerçek mağaza erişimi salt okunur doğrulandı.

İlk doğrulanmış katalog sayfası yayını ortak GSC geçmişine kaydediliyor. Kategori,
marka ve blog detayında takibin başlangıç zamanı gösteriliyor. GSC geçmişi geldiğinde
tekil sayfa adresi kullanılıyor. Geçiş ve Edge güncellemesi pilotta yayımlandı. Yayın
tekrarı, gecikmeli URL eşleşmesi ve belirsiz adres pilot veritabanında geçici kayıtlarla
doğrulandı.

GSC raporu, ürün sorgu karşılaştırması ve ölçüm geçmişi seçili ekip çalışma alanını
kullanıyor. Çevrimdışı okumalar çalışma alanına ait SQLite önbelleğinden geliyor.
Pilot GSC yenilemesi Supabase'e kaydedildi ve 149 ürün ile 15 mevcut dönem doğrulandı.

**Bugün ve odak seansı.** Ekip kuyruğu ortak katalog, GSC ve müşteri verisine bağlandı.
İş kararları SQLite kuyruğundan Supabase'e eşitleniyor. Odak sayacı kişisel ve çalışma
alanına göre ayrılmış. Pilot testinde çevrimdışı ertelemenin otomatik gönderimi ve
geri alınması doğrulandı. Aynı hesapla açılan iki Windows test penceresinde erteleme
ve geri alma, diğer pencereye elle yenileme gerektirmeden yansıdı. Kullanıcı ayrı hesap ve cihaz doğrulamasını tamamladı.

**Masaüstü sürüm adayı.** v0.22.0 sürüm numaraları ve güncelleme notları hazır.
Windows çalıştırılabilir dosyası kilitli bağımlılıklarla derlendi. Ayrı uygulama kimliğine
sahip imzasız test paketi Windows'ta kuruldu ve Ekip oturum ekranı açıldı.
Yayın iş akışı Windows ve macOS paketlerini tek bir taslağa yükler. Üç güncelleme
paketinin imzası doğrulandığında yedi hedefi içeren `latest.json` dosyasını oluşturur
ve kararlı yayını açar. İmza kontrolü yayımdaki v0.21.0 dosyalarıyla doğrulandı.
macOS ekip oturumu Anahtar Zinciri üzerinden saklanabiliyor. macOS üzerinde uygulama
testi açık. v0.22.0 imzalı kararlı sürüm 24 Kasım saat 01.06 TSİ'de yayımlandı.
Doğrulanmış `041cd514` adayı `main` dalına birleştirildi ve `v0.22.0` etiketi
yayın koşusunu başlattı. Windows MSI/EXE ve universal macOS DMG hazır. Üç
güncelleme paketinin imzası doğrulandı ve otomatik güncelleme manifesti yedi
hedefle yayımlandı. [v0.22.0 kararlı sürümü](https://github.com/mehmetakarim/Seo-Yoneticisi/releases/tag/v0.22.0)
Yerel sürüm iş akışına Windows ve universal macOS aday paketlerini üreten `verify`
modu eklendi. Elle dal üzerinde çalışır, paketleri koşucu üzerinde tutar ve imza
sırlarına erişmez. Kararlı yayın etiket akışından yürür.
23 Kasım'da Windows MSI ve EXE paketleri bu modla yerelde üretildi. GitHub `main`
tabanındaki ayrı aday kopyasında kilitli npm kurulumu, 80 uygulama testi ve önyüz
derlemesi geçti. Kullanıcı onayıyla `codex/v0.22.0-verification` dalına gönderilen
aday Windows ve macOS GitHub koşucularında da geçti. Windows MSI ve EXE, macOS
universal DMG paketleri üretildi. Yayın işleri atlandı ve GitHub'a paket yüklenmedi.
[GitHub aday doğrulaması](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45215691341)
Takip eden doğrulamada macOS koşucusunun geçici Anahtar Zinciri'nde sentetik
oturumu ayrı süreçlerde yazma, okuma, yenileme ve silme doğrulandı. Gerçek bir
hesapla macOS açılış ve yeniden giriş testi açık. Yayımdaki v0.21.0'ın üç
güncelleme paketinin imzası uygulamanın açık anahtarıyla yeniden doğrulandı.
[Anahtar Zinciri doğrulaması](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45220339538)

**v0.22.1 kararlı sürümü.** `97ccc04` adayı Windows ve macOS koşucularında doğrulandı, `main` dalına alındı ve 24 Kasım'da saat 10.42 TSİ'de yayımlandı. Sabitlenebilir Ekip paneli, birebir mesajlaşma ve ekran geçişleri bu sürümde. Yerelde 85 uygulama ve 315 Rust testi geçti. Windows EXE ve MSI ile universal macOS DMG hazır. Üç güncelleme imzası ve yedi hedefli açık `latest.json` doğrulandı. [v0.22.1 kararlı sürümü](https://github.com/mehmetakarim/Seo-Yoneticisi/releases/tag/v0.22.1)

**Inside Manager test sürümü.** Pilot çalışma alanı Kurumsal IT olarak yeniden adlandırıldı. Teklifi yeniden taslağa alma, geri yüklenebilir silme ve profil fotoğrafı için Supabase geçişleri `20261124002600` ve `20261124002700` pilotta uygulandı. Windows test penceresinde Fotoğraf seç, Silinenler ve mevcut Gönderim geçmişi doğrulandı. Geçiş öncesinde ve sonrasında 17 teklif ile bir gönderim sürümü sayıldı. Yeni teklifler TL ile başlıyor. USD teklifinde gerekli kur, katalog ürünü seçiliyken girilebiliyor. Bu değişiklikler test sürümünde.

**Ekip durumu.** `20261124002800` geçişi Kurumsal IT pilotunda etkin. Sağ panelde Müsait, Meşgul, Toplantıda ve Molada seçenekleri kayıtlı Windows oturumuyla doğrulandı. Son görülme, ekip üyesinin yeni sürümde doğrulanan son bağlantısını gösterir. Seçilen durum ve son görülme yalnızca aynı çalışma alanında okunur. Durum değişikliğinin diğer üyeye yansıması sentetik senaryoda doğrulandı.

**v0.22.2 kararlı sürümü.** `d6cc40b` Inside Manager adını, teklif geçmişi ve düzenlemelerini, katalog fiyat akışını, ekip durumlarını, profil resimlerini ve sohbet güncellemelerini bir araya getiriyor. Yerelde 94 uygulama ve 316 Rust testi geçti. Sürüm 25 Kasım’da yayımlandı. GitHub yayın işi Windows ve macOS güncelleme paketlerinin imzalarını doğruladı. Uygulamanın kullandığı güncelleme adresi, yedi platform hedefi için `0.22.2` sürümünü döndürüyor. [GitHub sürümü](https://github.com/mehmetakarim/Seo-Yoneticisi/releases/tag/v0.22.2) [Yayın koşusu](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45490076618)

**v0.22.3 kararlı sürümü.** `fdfd91b` renkli ekip durumlarını ve cihazdaki teklif taslağını ortak sürümle karşılaştırma ekranını içeriyor. Sürüm 25 Kasım’da saat 10.47 TSİ’de yayımlandı. Windows ve macOS aday doğrulamaları geçti. Üç güncelleme paketinin imzası doğrulandı ve uygulamanın güncelleme adresi yedi hedef için `0.22.3` döndürüyor. [GitHub sürümü](https://github.com/mehmetakarim/Seo-Yoneticisi/releases/tag/v0.22.3) [Yayın koşusu](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45569551609)

**Teklif çakışmaları.** Düzenleme yetkisi olan kullanıcı seçtiği yerel alanları güncel ortak taslağa yeniden uygulayabiliyor. Para birimi, kur ve kalemler birlikte ele alınıyor. İşlemden önce güncel ekip rolü, teklif sürümü ve yerel kuyruk doğrulanıyor. Supabase’de yeniden çakışma olursa değişiklik tekrar incelenebiliyor. Yeni çözüm işlemleri yerel taslağı, doğrulanan ortak sürümü ve arşiv tarihini SQLite’ta saklıyor. **Saklanan düzenlemeler** çevrimdışı açılabiliyor ve önceki sürümlerin arşivlerini de gösteriyor. Akış geliştirme sürümünde doğrulandı.

**Çevrimdışı temas kaydı.** Temas ve sonraki adım, işlem kimliği ve özgün temas saatiyle SQLite kuyruğunda saklanır. Bağlantı döndüğünde Supabase’e gönderilir. Yanıt kaybolursa aynı işlem tekrar denenir ve zaman çizelgesine bir kez girer. Çakışan temas cihazda görünür kalır. İstemci ve SQLite doğrulamaları yerelde tamamlandı. `20261125002900` 25 Kasım’da pilot Supabase’e uygulandı. Geçici pilot verileriyle tekrar gönderim, saat, sonraki adım, yetki ayrımı, sürüm çakışması ve eski istemci desteği doğrulandı. Test kayıtları geri alındı. Kullanıcı, geliştirme sürümünde bağlantı yokken kaydettiği temas notunun bağlantı dönünce ikinci cihazda otomatik göründüğünü doğruladı.

**Çevrimdışı kişi işlemleri.** İlgi etiketi ekleme ve kaldırma, ürün bağlama ve bağlantısını kaldırma, arşivleme ve geri alma, mevcut SQLite kuyruğunu kullanır. Ortak katalog önbelleği çevrimdışı ürün aramasını sağlar. `20261125003000` 25 Kasım’da pilot Supabase’e uygulandı. Yerel ve geçici pilot testleri sıralamayı, tekrar gönderimi, sürüm çakışmasını, rol ayrımını ve önceki istemcilerle uyumu doğruladı. Test kayıtları geri alındı. Geliştirme penceresinde iki cihazlı saha testi açık.

**Kişi eşitleme çakışmaları.** Kişiler ekranında cihazdaki kayıt, bekleyen temas ve ürün bağlantılarıyla birlikte güncel ortak kişi kaydıyla karşılaştırılır. Ortak sürüm seçilirse uygulama ortak kaydı yeniden doğrular ve yalnızca incelenen işlemleri yerel kuyruktan çıkarır. Eski düzenlemeler **Saklanan düzenlemeler** bölümünden tekrar okunabilir. SQLite, istemci ve açık/koyu tema doğrulamaları yerelde geçti.

**Teklif gönderiminden kişi takibi.** Seçili müşteriye ait teklif Gönderildi olarak işaretlendiğinde, kişi geçmişine teklif numarasıyla temas eklenir ve teklif kalemlerindeki katalog SKU’ları ilgi listesine bağlanır. Önceden bağlanan ürünler, bağlantı tarihleri ve varsa sonraki adım korunur. `20261125003100` 25 Kasım’da pilot Supabase’e uygulandı. Güncel ekip işlevinde gönderim, sürüm ve CRM kayıtları aynı işlemde yazılıyor. Pilot doğrulaması geçici verilerle geçti ve kayıtlar geri alındı. Yerel SQLite akışı da test edildi.

**Ürün SEO eşitleme çakışmaları.** Ürün başlığındaki **Sürümleri karşılaştır** düğmesi cihazdaki taslak ile güncel Supabase sürümü arasındaki farkları açar. Ortak sürüm seçilirken yeniden doğrulanır. İncelenen işlemler ve ekrandaki henüz kaydedilmemiş metinler SQLite’ta **Saklanan düzenlemeler** bölümüne alınır. Supabase bağlantısı yoksa yerel taslak incelenebilir. Akış geliştirme sürümünde doğrulandı.

**Kategori, marka ve blog SEO eşitleme çakışmaları.** Ürünlerle aynı karşılaştırma ekranı kullanılır. Kuyruktaki taslak çakışmaları ve başka bir oturum güncellediğinde ekranda bekleyen düzenlemeler incelenebilir. Ortak sürüm seçilirse yalnızca incelenen taslak işlemleri yerel kuyruktan çıkar ve kaydedilmemiş metinle birlikte arşivlenir. IdeaSoft makbuzları kendi kuyruğunda kalır. SQLite ve istemci testleriyle birlikte açık ve koyu temada örnek kategori ve blog senaryoları doğrulandı. Geliştirme sürümünde hazır.

**İki cihazlı saha doğrulaması.** Kullanıcı 25 Kasım’da ayrı ekip hesaplarıyla çakışma çözümünü, teklif gönderiminin kişi kartına yansımasını, çevrimdışı kişi işlemlerini, Bugün kuyruğunu ve ekip mesajı bildirimlerini doğruladı. Çevrimdışı temas notunun ikinci cihaza eşitlenmesi daha önce doğrulanmıştı.

**GSC günlük sorgu izleme.** Ürünlerdeki 7 günlük karşılaştırmadan bir URL ve sorgu günlük takibe alınabilir. Takip durdurulduğunda geçmiş saklanır. Karşılaştırma kesinleşmiş, geçici, eksik ve bekleyen günleri ayırır. Toplamlarda kesinleşmiş ölçümler kullanılır. Günlük kayıtları saklayan Supabase geçişi ve iki GSC işlevi pilotta dağıtıldı. Yetki, takip durdurma ve geçmişin korunması pilot veritabanında doğrulandı. Saatlik toplama etkin. Kurumsal IT pilotunda Bambu Lab H2D Laser sorgusu için ürün kartı işlem çevresindeki 14 kesinleşmiş günü kaydetti. [Elle tetiklenen toplayıcı](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45713544081) 11–24 Kasım aralığında 13 kesinleşmiş ve 1 geçici günü daha kaydetti. Test takibi durduruldu ve 28 kaydın korunduğu doğrulandı. [İlk otomatik koşu](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45753757566) 26 Kasım’da başarılı oldu. O koşuda işlenecek hedef yoktu. İçerik sayfaları için uygulamanın ölçüm kuralıyla 6 sayfadan 4’üne iki tarih penceresi bulundu. Her iki pencerede GSC kaydı ve yeterli gösterim olan sayfa sayısı 1. Sonuç eşikleri yeni ölçümler birikene kadar korunuyor.

**İlk açılış ve ekip girişi.** Yeni Windows adayı oturum yoksa e-posta ve parola
formuyla açılıyor. Proje bağlantısı uygulamada tanımlı. Geçerli oturum yeniden
yüklendiğinde çalışma alanı açılıyor. Çevrimdışı açılışta kayıtlı ekip kapsamına
ait SQLite önbelleği kullanılıyor. Oturum yükleme, çıkış, bağlantı kaybı ve erişim
hataları otomatik senaryolarla doğrulandı. Ayrı aday profilinin boş, ana SQLite
profilinin ise mevcut kayıtları içerdiği salt okunur sayımla doğrulandı.
Windows adayında gerçek ekip oturumu açıldı, ortak katalogdan 149 ürün geldi ve
uygulama kapanıp tekrar açıldığında çalışma alanı parola sormadan yüklendi.
Bakım paneli ortak katalog ve GSC tarihlerini ve sayfa envanteri sayısını
Supabase'den okuyacak şekilde güncellendi.

**Katalog yayını ve IdeaSoft anahtarı.** GitHub Actions işi `main` dalında. `catalog-sync`
ortamını yalnızca `main` dalı kullanabilir. Anahtarsız `verify` koşusu 23 Kasım'da
başarılı oldu. Katalog aracı `main` dalındaki v0.21.0 tabanıyla da doğrulandı.
23 Kasım'da GitHub önizlemesi IdeaSoft XML'inde 148 ürün doğruladı. Pilot'a
`team-catalog-publisher` dağıtıldı ve belirteçsiz istek HTTP 401 döndürdü. İlk
zamanlayıcı yayını elle tetiklenerek sınandı. Supabase'de sürüm 2'de 148 etkin
ürün ve XML'den düşen iki pasif ürün doğrulandı. GitHub'da altı saatlik yayın
`CATALOG_PUBLISH_ENABLED=true` ile etkinleştirildi. 25 Kasım 11.44 TSİ'de başlayan zamanlanmış koşunun ortak kataloğu yayımlama adımı başarılı.
[İlk elle tetiklenen yayın](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45203195727) [Zamanlanmış yayın](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45578894732)
Ürünler ekranı açıkken mevcut bağlantı denetimi katalog sürümünü dakikada bir kontrol
eder. Yeni sürüm geldiğinde liste ve seçili ürünün mağaza alanları yenilenir. Açık
SEO taslağı korunur ve çevrimdışı kullanım son indirilen katalogla sürer. Değişen,
değişmeyen ve erişilemeyen sürüm senaryoları regresyon testlerinden geçti. Windows
adayında Ürünler ekranı Supabase'den 148 ürün yükledi.
IdeaSoft cihaz testi yeni kurulumlarda yerel feed adresi istemeden çalışır. Geçerli
anahtar cihazda doğrulandıktan sonra çalışma alanı sahibinin mevcut Vault akışı kullanılır.

**Ortak Gemini kurulumu.** Çalışma alanı sahibi anahtarı Ayarlar'dan doğrular ve
Supabase Vault'ta günceller. Windows adayında sahip rolüne ait form ve mevcut pilot
bağlantı durumu doğrulandı. 25 geçiş ve 16 SQL testi yerel taklit Vault ortamında
geçti. 23 Kasım'da kullanıcı onayı ile Gemini SQL geçişi pilotta uygulandı ve
`team-gemini` güncellendi. Sunucu rolünün RPC erişimi, istemci rollerinin doğrudan
erişiminin kapalı olduğu ve JWT doğrulaması kontrol edildi. Windows adayından
ortak IdeaSoft erişimi doğrulandı. Kullanıcı onayıyla 18 Kasım yedeğinden geri
yüklenen Gemini anahtarı Vault'a kaydedildi. Sonraki ortak bağlantı testi sekiz
modeli doğruladı. 23 Kasım'da Windows adayındaki **Örnek taslak üret** akışı,
`gemini-3.6-flash` ile örnek ürün için bir SEO başlığı ve meta açıklaması üretti.
Sonuç ayarlarda önizlendi.

**20 Kasım devam kaydı (tarihsel).** Ortak IdeaSoft bağlantısının sunucu tarafındaki salt okunur
işlevi ve Ayarlar'daki ortak bağlantı testi hazır. Yetki, çalışma alanı ayrımı, izinli
işlemler, SKU eşleştirme ve hata yanıtları için 10 yerel test geçti. Pilot dağıtımı ve
gerçek anahtarla doğrulama yapılmadı. Ürün ve mağaza sayfası akışlarının bu servise
geçirilmesi, Gemini'nin merkezileştirilmesi ve zamanlanmış feed yayını açık.
Kullanıcı limit yenilendiğinde otomatik devam istedi. Hesap aracı 20 Kasım kontrolünde
5 saatlik hakkın %80'ini, haftalık hakkın %81'ini kullanılabilir bildirdi. Sonraki kısa
dönem yenilenmesi 21 Kasım 01.01 Türkiye saati. `supabase-ge-i-ine-devam` adlı tek seferlik
sohbet otomasyonu 21 Kasım 01.03 için etkin oluşturuldu. Güncel sohbet durumundan devam
edecek, tamamlanmış işleri tekrarlamayacak.

**Veri mimarisi kararı.** Supabase ekip verilerinin ana kaynağıdır. SQLite aynı çalışma alanının çevrimdışı önbelleği ve bekleyen işlemler kuyruğu olarak kullanılacak. Katalog, SEO taslakları ve geçmişi, GSC ölçümleri, mağaza sayfaları ve iş kuyruğu merkezi kapsama dahildir. Entegrasyon kimlik bilgileri sunucuda Supabase Secrets veya Vault üzerinden yönetilecek. Çevrimiçi geçişte benzersiz işlem kimliği, kayıt sürümü ve silme bilgisiyle eşitleme yapılacak. Çakışan yerel değişiklik korunup operatöre gösterilecek.

1. **Gezinme ve ürün detayı.** Sol menüyü açılır gruplara dönüştür. Yeni SKU gösterildiğinde detay kaydırmasını başa al. Ürün başlığını ve hedef kelime işlemlerini kaydırırken görünür tut. Katalog düzenleme ve oluşturma formlarında ürün ekranının alan, düğme ve odak stillerini kullan.
2. **GSC sorgu geçmişi.** Mevcut 28 günlük sayfa ölçümlerini koru. Takip edilen URL ve sorgular için mülk, tarih ve arama kapsamıyla günlük ölçüm sakla. Mağazaya yansıyan işlemin öncesindeki ve sonrasındaki eşit 7 günlük dilimleri karşılaştır. Kesinleşmemiş ve eksik veriyi belirt. Bir haftalık değişimi erken sinyal olarak, 28 günlük sonucu ayrıca göster.
3. **Katalog oluşturma.** Uygulama kodu hazır. Kategori, marka ve blog formları IdeaSoft Admin API'ye bağlı. Pasif kayıt varsayılan, yayımlama operatör seçimi. Oluşturulan kayıt listeye eklenip seçiliyor. Test mağazasında üç tür için canlı POST doğrulaması açık.
4. **Supabase ekip modu.** Müşteri ve teklif taslaklarında iki pilot hesapla Realtime doğrulandı. Kişiler ekranının liste, kart, kayıt, arşiv ve Realtime bağlantısı ortak kaynağa bağlı. Temas, etiket ve ürün bağı pilotta mevcut Kişiler ekranında doğrulandı. Teklifler ekranı ortak taslakları, satırları ve durum geçişlerini yönetiyor. Gönderilen teklifin ayrıntılı geçmişi Teklifler ekranına taşındı. Sistem → Ekip oturum ve çalışma alanı yönetimine ayrıldı. Kullanıcı ayrı hesaplarla teklif gönderiminin kişi kartına yansımasını ve çevrimdışı kişi işlemlerini doğruladı.
5. **Yerel verileri merkezi kaynağa taşıma.** Ayarlar → Yedekleme → Supabase’e Aktar ekranı yerel veritabanından veya SQLite yedeğinden müşteri ve teklif verilerini önizler. Pilot aktarım şeması kuruldu. İki örnek kaynağın ilişkileri, teklif sürümleri, numara çakışması, tekrar aktarım ve hata durumunda geri alma test edildi. Kullanıcı 18 Kasım yedeğini referans olarak seçti. Son kayıt sayımı ve ilişki doğrulaması açık.
6. **Ekip paneli.** Üst çubuktaki Ekip düğmesi her çalışma alanı ekranından açılır. Panel ekip üyelerinin Presence durumunu gösterir ve üye seçildiğinde birebir konuşmayı açar. Mesajlar Supabase'de katılımcı erişimiyle saklanır. Pilot geçişi 24 Kasım'da uygulandı. Windows test penceresinde üye listesi, Presence ve konuşma geçmişi doğrulandı. Panel, sabitleme ve ekran geçişleri v0.22.1 ile yayımlandı. Kullanıcı iki cihazla ekip mesajı bildirimlerini doğruladı.

### Planlanan kontrol

**GSC içerik pilotu.** 27 Kasım’da gerçek sorgu verisine göre TeamViewer marka sayfası ve Access Point kategorisi seçildi. Aşağıdaki gösterim ve tıklamalar 2–30 Ekim sayfa ölçümüne ait. Sorgu yazımları ortak GSC raporundaki biçimiyle saklandı.

| Sayfa | Sorgu | Sayfa gösterimi | Sayfa tıklaması | Karşılaştırma durumu |
| --- | --- | ---: | ---: | --- |
| [TeamViewer](https://www.kurumsalit.com/marka/teamviewer) | `teamviewer fiyat` | 610 | 7 | 24 Kasım mağaza işlemi kayıtlı. İşlem sonrası pencere bekleniyor. |
| [Access Point](https://www.kurumsalit.com/kategori/access-point) | `acces point` | 716 | 4 | Mevcut ölçüm, sonraki mağaza işlemi için referans. |

Otomatik ölçümü doğrulamak için `Bambu Lab H2D Laser` ürün sorgusunun günlük takibi yeniden açıldı. Önceki 28 kayıt korunuyor.

**28 Aralık 2026 GSC kontrolü.** 31 Aralık’ta yapıldı. Zamanlanmış iş akışı 25 Kasım’dan beri 102 kez koştu, hepsi başarılı. Bambu Lab sorgusunun 11 Kasım – 29 Aralık arası 49 günü boşluksuz yazılmış; önceki 14 günle birlikte 63 kayıt var. Ölçümlerin tamamı sıfır gösterim, yani bu hedef yazma hattını doğruluyor ama sinyal taşımıyor. TeamViewer işlemi 24 Kasım’da, Access Point işlemi 3 Aralık’ta kayıtlı. İkisi için de işlemden en az 21 gün sonra başlayan ilk pencere 28 Aralık – 25 Ocak; sonuç eşikleri bu pencere gelmeden değerlendirilemez.

| Sayfa | Temel pencere | Temel tıklama / gösterim / konum | Ara pencere 29 Kasım – 27 Aralık |
| --- | --- | ---: | ---: |
| TeamViewer | 2–30 Ekim | 7 / 610 / 10,0 | 8 / 746 / 7,1 |
| Access Point | 31 Ekim – 28 Kasım | 11 / 866 / 8,9 | 4 / 842 / 11,2 (işlem günü pencerenin içinde) |

Aynı ara pencerede site toplamı 4.038 tıklamadan 2.603’e düştü; sayfa sonuçları bu düşüşle birlikte okunmalı.

**28 Ocak 2027 GSC kontrolü.** 28 Aralık – 25 Ocak penceresi geldiğinde TeamViewer ve Access Point sonuç eşiklerini değerlendir.

### Yayın ve saha doğrulaması

1. **Merkezi veri doğrulaması.** 18 Kasım yedeği ile Kurumsal IT pilotunun salt okunur karşılaştırması tamamlandı. Kişi, 4 temas, müşteriyle bağlı teklif ve 3 teklif kalemi eşleşti. Teklif geri yüklenebilir silinmiş durumda. 149 ürün ve SEO taslağının kayıt anahtarları, 575 mağaza sayfası, 2.625 SEO iş olayı, 15 GSC penceresi ve 40.793 sayfa ölçümü korundu. Bir eski ilgi bağlantısının SKU’su iki katalogda da bulunmuyor. İlişkinin pilotta bulunmadığı kaydedildi.
2. **IdeaSoft uçtan uca testleri.** Ortak kategori, marka ve blog işlevi pasif oluşturma, SEO gönderimi ve yayımlama sırasıyla simülasyonda doğrulandı. Kullanıcı, önceki kategori oluşturma ve yayımlama akışını doğrulamıştı. Ayrı test mağazasında canlı doğrulama şimdilik ertelendi.
3. **v0.22.4 kararlı sürümü.** [Aday PR’ı](https://github.com/mehmetakarim/Seo-Yoneticisi/pull/1) birleştirildi. Windows ve macOS aday koşuları geçti. Windows adayı yeniden açılışta gerçek ekip oturumunu korudu. macOS otomatik Anahtar Zinciri testi geçti. Kişi, teklif ve GSC işlevleri ile eski istemci erişimi pilot Supabase’de doğrulandı. [İmzalı yayın](https://github.com/mehmetakarim/Seo-Yoneticisi/releases/tag/v0.22.4) 26 Kasım saat 18.46 TSİ’de açıldı. Windows MSI ve EXE ile universal macOS DMG yayımlandı. Otomatik güncelleme kanalı v0.22.4’ü yedi platform girdisiyle sunuyor. Apple notarizasyonu şimdilik ertelendi. [Yayın koşusu](https://github.com/mehmetakarim/Seo-Yoneticisi/actions/runs/45849639904)

**Yayın sonrası Windows kontrolü.** 27 Kasım’da kurulu v0.22.4 mevcut ekip oturumuyla açıldı. Ortak katalogda 146 etkin ürün ve bakım ekranında 575 ortak sayfa görüldü. Bambu Lab H2D Laser ürününün ortak SEO taslağı ve işlem öncesi ile sonrası 14 kesinleşmiş GSC ölçümü kurulu sürümden açıldı.

**Yayın sonrası macOS saha testi.** 27 Kasım’da kullanıcı kurulu uygulamanın v0.22.4’e güncellendiğini ve ekip verilerinin eşitlendiğini doğruladı.

Çoklu mağaza profili, ikinci mağaza devreye girdiğinde yeniden ele alınacak.

## 1. Vizyon

> **E-ticaret Operasyon Masası; vitrin (katalog/SEO), satış (müşteri/teklif) ve söz
> (stok/taahhüt) işlerini aynı yerelde, aynı kuyrukta ve aynı "ne yaptık → ne oldu" dilinde
> yürüten masaüstü çalışma alanıdır.**

Bu cümle bir **özellik filtresi**: yeni bir fikir bu üç işten birine hizmet etmiyorsa ya da
kuyruk/olay/ölçüm diline bağlanmıyorsa, iyi bir fikir olsa bile bu ürüne ait değildir.

**SEO = wedge.** Bugünün olgun modülü SEO; ama ürünün tamamı SEO olmak zorunda değil.
Katalog (SKU) her modülün ortak omurgası — müşteri, teklif, stok ve SEO aynı ürüne bağlanır.

⚠️ **Bilinen risk: iki yarım ürün.** Vizyon geniş; tehlike SEO'yu yarım bırakıp CRM'e
atlamak. Panzehir, bu belgedeki **"bitti sayılır"** satırlarıdır — bir faz ölçülebilir biçimde
bitmeden sonraki faz açılmaz.

---

## 2. Değişmeyen ilkeler

Hepsi yaşanmış kararlardan çıktı; gerekçeleri `brain.md`'de numaralı maddelerde.

1. **Toplu kör üretim yok.** Üretim tek tek, operatör onaylı. Gerekçe iki katmanlı:
   halüsinasyon riski (kullanıcı kısıtı) + ölçülen kota gerçeği (flash katmanı 20 istek/gün).
2. **Veri uydurulmaz.** Kaynakta yoksa yazılmaz — teknik tabloda satır, JSON-LD'de fiyat,
   üretilmiş ürün fotoğrafı; hepsi aynı sınıf hata.
3. **Ölçmeden inşa edilmez.** Ölçüm tasarımı değiştirebilir ve bu projede defalarca değiştirdi
   (deterministik halef eşleştirme elendi, `offers` alanı çürütüldü, normalizasyon 8 bayrağı
   1'e indirdi).
4. **Yerel-first.** Veri kullanıcının makinesinde. Anahtarlar hiçbir koşulda bulutta düz metin
   olmaz.
5. **Mağazaya özel değer koda gömülmez.** (0ao: gömülü varsayılan feed adresi kusuru.)
6. **Tek tasarım dili.** Aynı iş aynı bileşenle çizilir; yeni ekran mevcut bileşenlerden
   kurulur. *"Boşluk da bir özelliktir"* — geometri kopyalanmaz, paylaşılır. Kopyalanan her
   stil zamanla sapıyor; kanıtı iki kez ölçüldü (kartlarda ikon 26/30px, araç ekranlarında
   `.sku` 1/2px).
7. **Her özellik üç soruya cevap vermeli:** kuyruğa iş düşürüyor mu · olaya yazılıyor mu ·
   sonra ölçülüyor mu?

---

## 3. Bugünkü durum (v0.8.3)

**Olgun olanlar:** feed senkronu + taslak yönetimi, Gemini ile meta/açıklama/teknik tablo
üretimi (model zinciri + sürüm geçmişi), GSC tabanlı altı analiz ekranı (Genel Bakış,
Fırsatlar, Yükselmeye yakın, Yarışan sayfalar, Düşüşte olanlar, Satışta olmayanlar), EOL halef
önerisi + canonical yazma, IdeaSoft gönderimi ve teknik tablo getirme, görsel skoru, JSON-LD,
feed değişikliği tespiti + karşılaştırma, kurulum sihirbazı, otomatik güncelleme, AI Asistanı.

**Bilinen boşluklar — kodda doğrulandı (2026-08-07):**

| Boşluk | Kanıt | Hangi faz kapatıyor |
|---|---|---|
| **Geçmiş tutulmuyor**, her analiz bir öncekini siliyor | `opportunity_json` tek `settings` anahtarı, `set_setting` ile üzerine yazılıyor — `src-tauri/src/commands/opportunities.rs:279` | **Ö** |
| Araç ekranlarında tablo/liste tutarsız | `.tbl` 4 ekranda; Yarışan sayfalar `div` listesi (`.cann-list`). `.head` 5, `.note` 4, `.more` 3 ekranda ayrı tanımlı; `.sku` 2px vs **1px** sapmış | **B** |
| Satır eylemi görünmez | 4 ekranda birincil eylem çıplak satır tıklaması (`store.openProduct`); yalnızca EOL'de görünür düğme, o da hücreye gömülü yerel `.succ-btn` | **B** |
| Asistan tek ekrana kilitli | `assistantContext()` bir `switch (lastToolPage)` — `src/store.ts:405`; `chat_sessions.tool_page` tek metin sütunu | **A** |
| `MODEL_CHAIN` kodda sabit | `src-tauri/core/src/gemini/mod.rs:49`, dört çağrı yerinde doğrudan kullanılıyor | **G** |
| Eşikler tek mağazada kalibre | `src-tauri/core/src/opportunity.rs` — 7 sabit (`SD_MIN_POSITION`, `CANNIBAL_DOMINANT_SHARE`, `DECAY_CLICK_RATIO`…) | **G** |
| Çoklu mağaza yok | tek `db_path` — `src-tauri/src/lib.rs:31` | **P** |
| Kota görünmez | yerel sayaç yok; yalnızca `ModelTag` alt modele düşüşü gösteriyor | **G** |

**Elimizdeki hazır varlık:** olay günlüğü sıfırdan kurulmayacak. `meta_history_json`,
`details_history_json`, `tech_history_json` girdilerinde **zaten `at` zaman damgası var**;
ayrıca `ideasoft_pushed_at`, `reviewed_fp`, `last_synced_at`. Yani `work_events` **geriye
dönük doldurulabilir** — "işe yaradı mı?" sorusunun ilk cevabı haftalar öne çekilebilir.

---

## 4. Fazlar

**Sıra: B → Ö → A → K → S → D → C → T → P.**
**G** fazlara bağlı değil; küçük kalemler halinde araya girer.
**P**, koşulu erken oluşursa öne alınır.

> ⚠️ **B neden Ö'den önce:** Faz Ö sonuç rozetlerini bu listelerin **hepsine** ekleyecek.
> Ortak bileşen önce çıkarsa rozet tek yere eklenir; sonra çıkarsa beş ekrana ayrı ayrı
> eklenip sonra tekrar toplanır. Aynı gerekçe Faz K'nin "Bugün" listesi için de geçerli.

---

### Faz B — Tasarım bütünlüğü ✅ (v0.9.0)

**Amaç.** Araç ekranlarının tablo/liste yapısını tek ortak bileşende toplamak ve satır
eylemlerini görünür, genişletilebilir bir yere oturtmak. Premium hissin sürmesi, ekrandan
ekrana aynı ritmin korunmasına bağlı.

**Kapsam.**
- Ortak `SeoTable` (gruplu varyant dahil): sütun tanımı veri-güdümlü, sayısal
  hizalama (`tabular-nums`), boş/yükleniyor/hata durumları, "daha fazla" davranışı.
- **Sabit "İşlem" sütunu.** Eylemler veri-güdümlü tanımlanır (ikon + ipucu + görünürlük
  koşulu); satıra göre gizlenir veya pasifleşir; yıkıcı eylem onay ister; **sütun genişliği
  eylem sayısından bağımsız sabit** kalır ki satır ritmi ekrandan ekrana kaymasın.
- Yarışan sayfalar `div` listesinden ortak yapıya taşınır.
- `.head` / `.note` / `.more` / `.sku` yerel kopyaları silinir, paylaşılan tanıma bağlanır.

**Başlama koşulu.** Yok — hemen başlanabilir.

**Bitti sayılır.**
- Altı araç ekranının tamamı ortak bileşeni kullanıyor; `src/components/tools/*.vue` içinde
  tablo/satır geometrisi tanımlayan **yerel CSS kuralı kalmadı** (grep ile doğrulanır).
- Her ekranda birincil eylem **görünür bir düğme** olarak İşlem sütununda; çıplak satır
  tıklaması artık tek affordance değil.
- Harness'te altı ekran açık ve koyu temada yan yana karşılaştırıldı; satır yüksekliği,
  hücre dolgusu ve başlık tipografisi ekranlar arasında **birebir aynı**.

**Ekran gerekiyor mu.** Evet — mevcut ekranların yeniden tasarımı değil, **ortak bileşenin
tasarım kararı** (satır ritmi, İşlem sütunu yerleşimi, ikon dili, boş durum). Claude Design
promptu mevcut ekran görüntüleriyle birlikte verilecek.

---

### Faz Ö — Ölçüm omurgası ✅ (v0.10.0)

**Amaç.** "Bugün 60 fırsat var" diyebiliyoruz; "3 hafta önce 80'di, 20'sini kapattık, 12'si
gerçekten iyileşti" diyemiyoruz. Anlık fotoğraf var, film yok.

**Kapsam (kavramsal — kesin şema faz planında).**
- `metric_snapshots` + `metric_page_rows`: **değiştirilemez** GSC anlık görüntüleri.
  Snapshot politikası **hibrit** — her manuel analiz bir snapshot; son snapshot ≥7 gün ise
  kullanıcıya önerilir. GSC gecikmeli olduğu için günlük snapshot şart değil.
- `work_events`: `meta_done · details_done · tech_done · ideasoft_push · keyword_set ·
  canonical_set · feed_ack · eol_successor_set`. **Mevcut zaman damgalarından geriye dönük
  doldurulur.**
- `outcome_links`: olay → sonraki snapshot deltası. Etki penceresi **21–45 gün**.
- Sonuç rozetleri, uygulama genelinde **aynı dil**: ⏳ Ölçülüyor · ↑ İyileşti · → Değişmedi ·
  ↓ Geriledi · ? Veri yetersiz.

**Dil kuralı.** Kesin nedensellik iddia edilmez. "Bu iş sayesinde arttı" değil, "işlemden
sonraki 28 günde tıklama arttı". Yetersiz veri saklanmaz, açıkça söylenir.

**Başlama koşulu.** Faz B bitmiş olmalı (rozetler ortak bileşene tek yerden eklenecek).

**Bitti sayılır.**
- İki farklı tarihte alınmış snapshot arasında sayfa bazında delta üretiliyor.
- Geriye dönük dolum çalıştırıldığında mevcut veriden **kaç olay üretildiği ölçülüp**
  brain.md'ye yazıldı.
- En az bir gerçek olay için rozet "⏳ ölçülüyor"dan çıkıp sonuç gösterdi.
- Yedekleme (`export_json`/`import_json`) yeni tabloları taşıyor ve **testi var**.

**Ekran gerekiyor mu.** Kısmen — rozetler mevcut listelere girer (Faz B bileşeni sayesinde tek
yerden). Genel Bakış'a "sonuçlar" bölümü eklenir → küçük bir design promptu.

---

### Faz A — Asistan bağlam seçimi ✅ (tamamlandı)

**Amaç.** Bugün asistan **son gezilen ekrana** kilitli; aynı sohbette A ekranını konuşup
B ekranına geçmek mümkün değil. Kullanıcı hangi verinin gönderildiğini de göremiyor.

**Kapsam.**
- Girişin soluna **"+" düğmesi** → açılır menüden konuşulacak veri kaynakları seçilir (çoklu).
- Seçim **sohbet ortasında değiştirilebilir**; aynı pencerede önce Fırsatlar, sonra EOL.
- Seçili kaynaklar girişin üstünde **çip** olarak görünür — model neyi görüyor, kullanıcı bilir.
- `switch (lastToolPage)` kalkar; `chat_sessions` çoklu kaynak tutar (mevcut tek değerli
  kayıtlarla geriye dönük uyumlu).

**Ölçüm önce.** Bugün tek ekran için **50 satır** gönderiliyor; beş kaynak seçilirse 250 satır
olur, hem kota hem cevabın odağı bozulur. Faz A bir bütçe ölçümüyle başlar: toplam üst sınır +
kaynak başına pay.

🔬 **Ölçüldü (gerçek veri):** beş kaynak 50'şer satırla 27.000 karakter (~6.750 token) —
endişe yumuşadı ama sınır kondu: `clamp(floor(150 / kaynakSayısı), 20, 50)` (tek yerde,
`assistantSources.ts`). 1–3 kaynakta bugünkü 50 satır korunuyor. Menüye kullanıcı kararıyla
**Sonuçlar (Faz Ö)** ve **Katalog** da eklendi → 7 kaynak.

**Dürüstlük kuralı.** Seçilmemiş bir ekran sorulduğunda asistan *"bu ekranın verisi seçili
değil"* der — mevcut "veride yoksa uydurma" kuralının doğal devamı.

**Başlama koşulu.** Yok; Ö'den bağımsız. (Ö bitmişse asistan sonuç verisini de konuşabilir.)

**Bitti sayılır.**
- [x] Tek sohbet penceresinde en az iki farklı kaynak arka arkaya konuşuldu.
- [x] Seçilmemiş kaynak sorulduğunda model uydurmuyor, seçili olmadığını söylüyor (prompt kuralı
      + birim test).
- [x] Bağlam bütçesi ölçüldü ve üst sınır kodda **tek yerde** tanımlı.

**Ekran gerekiyor mu.** ~~Evet — design promptu.~~ → **Hayır:** kullanıcı kararıyla mevcut
token'larla kuruldu, ayrı tasarım turu yapılmadı. `.chip` global'e taşındı (SeoTable ile ortak).

---

### Faz K — Bugün + iş kuyruğu ✅ (tamamlandı)

**Amaç.** Sabah uygulamayı açan kişi 5–10 net aksiyon görsün; hangi ekrana gideceğine karar
vermek zorunda kalmasın.

**Kapsam.** Beş kova: acil operasyon (feed değişti, push yansımadı) · yüksek kaldıraç (GSC
fırsat) · kaçak trafik (EOL, canonical bekleyen) · sonuç kontrolü (28g+ önce işlendi) ·
bakım (decay, kanibalizasyon). Şeffaf skor (formül kullanıcıya gösterilir). Kuyruk maddesi =
**ne** + **neden** (tek cümle metrik) + tahmini süre + derin link.

**Başlama koşulu.** Faz Ö bitmiş olmalı — "sonuç kontrolü" kovası ve "yakın zamanda işlendi,
ölçülüyor" cezası ölçüm verisine dayanıyor.

🔬 **Ölçüldü (gerçek veri):** 2.226 aday → 10 madde, **4 kova** temsil ediliyor, tekrar eden
ürün **sıfır**. Üç ölçüm tasarımı değiştirdi: feed bayrağının %87'si yalnızca görsel (70 → 9
gerçek acil) · ham skor sırası GSC fırsatlarını kuyruğa hiç sokmuyordu (kova başına 3 sınırı
kondu) · 12 ürün birden çok kovada (106 ham satır → 90 benzersiz, tekilleştirme eklendi).

**Bitti sayılır.**
- [x] Gerçek veriyle beş kovadan en az üçü dolu (**dördü dolu**; sonuç kontrolü boş ve bunu
      "en erken 2026-09-15" diye söylüyor).
- [x] Her maddenin "neden" cümlesi gerçek bir metrikten türüyor.
- [x] Madde tıklanınca doğru ekranda doğru satıra gidiyor — altı maddenin altısı doğrulandı,
      EOL'de 25 satırlık kırpmanın ötesindeki bir satır dahil.

**Ekran gerekiyor mu.** Evet — yeni ana ekran ("Bugün"), menünün en üstüne gelir.

---

### Faz S — Odak seansı ✅ (tamamlandı)

**Amaç.** Kuyruğu sürdürülebilir bir tempoda tüketmek. **Oyunlaştırma değil**, sakin bir
çalışma ritmi.

**Kapsam.** 25/5 (ayarlanabilir), seans başında kuyruktan **tek iş kilitlenir**, iş
biter/atlanır/ertelenir, mola önerilir (zorunlu değil), sakin seans özeti.
`focus_sessions` + `focus_session_items` → ortalama iş süresi kalibrasyonu.

**Açık yasak.** XP, lig, streak cezası, konfeti, "Harikasın! 🔥" bildirimleri. Tek seferde tek
ürün / tek aksiyon — toplu üretim yasağıyla uyumlu.

**Başlama koşulu.** Faz K bitmiş olmalı.

🔬 **Ölçüldü (planlama sırasında):** gerçek iş süresi verisi **hiç yoktu** — `work_events`
zaman damgaları yalnızca uç noktaları yakalıyor (`meta_done → ideasoft_push` **0,6 dk**, bu
işin değil gönderimin süresi). Kullanıcının düşünme süresi hiçbir yerde kayıtlı değildi. Seans
duvar saati süresini ölçüyor. Kalibrasyon **medyan** (ortalama değil: tek bir uzun ara ortalamayı
uçurur) ve **yalnızca bitirilen** işlerden — atlanan iş süre bilgisi taşımıyor.

**Bitti sayılır.**
- [x] Bir seans baştan sona yürütüldü (harness: kilit → bitti → atla → özet).
- [x] Seans geçmişinden gerçek süre hesaplanıyor (kova başına ≥5 örnek, medyan).
- [x] Kuyruk tahminleri bu ölçüme göre güncelleniyor; ekran ikisini ayırt ediyor
      ("≈2 dk" tahmin ↔ "4 dk" ölçüldü). Test: `olcum_yeterli_orneke_ulasinca_tahmini_devraliyor`.

**Ekran gerekiyor mu.** ~~Evet — design promptu.~~ → **Hayır:** çubuk mevcut token'larla
kuruldu (üst şeridin altında 44px, rozet ve renkler mevcut paletten). Ayrı tasarım turu
gerekmedi; beğenilmezse sonra yapılabilir.

---

### Faz D — Katalog derinliği + SEO güçlendirme ✅ (tamamlandı)

**Amaç.** Ölçülen SEO fırsatını işe çevirmek.

**Kapsam.** ~~Ürün sağlık skoru~~ ✅ · ~~içerik borç listesi~~ ❌ · ~~**EOL → 301 iş listesi +
CSV export**~~ ✅ · ~~**canonical karar-kuyruğu**~~ ⏸️ · ~~stok eşiği uyarısı~~ ❌ ·
~~varyant/aile gruplama~~ ❌ — üç kalem **ölçümle** kapsam dışına çıktı, canonical kullanıcı
önceliğiyle ertelendi. Gerekçeler `brain.md` 0b0'da; buraya çoğaltılmıyor.

Yerine gelen ve fazın merkezi olan şey: **karar deposu** (`eol_decisions`). Halef önerileri
bellekte duruyordu, uygulama kapanınca kayboluyordu; artık `redirect_301` · `canonical` ·
`keep` kararları kalıcı ve CSV bu kararlardan doğuyor.

> **Canonical karar-kuyruğu — kuralı bozmayan orta yol.** Üretimdeki "toplu işlem yok" kuralının
> gerekçesi halüsinasyon; canonical'da ise risk **hedef seçimi**, yazma işleminin kendisi
> deterministik. Bu yüzden: **karar tek tek verilir** (öneri + onay), onaylanan kararlar bir
> kuyrukta birikir, **yazma toplu yürütülür**. Operatör kontrolü kaybolmaz, oturum sayısı düşer.
> ⏸️ Kullanıcı önceliği 301 olduğu için yazma katmanı bu fazda yapılmadı; `action` alanı hazır.

**Başlama koşulu.** ~~Faz K bitmiş olmalı~~ ✅

**Bitti sayılır.** ✅ EOL listesinden üretilen CSV gerçek veriyle açıldı ve panelde
kullanılabilir durumda. ⏸️ ~~canonical karar-kuyruğunda biriken kararlar tek oturumda
yazıldı~~ → kullanıcı kararıyla sonraya bırakıldı.

**Ekran gerekiyor mu.** ~~Kısmen~~ → **Hayır:** skor rozeti ve karar rozetleri mevcut
tablolara girdi, hedef seçimi mevcut modali yeniden kullandı. Ayrı onay ekranı gerekmedi.

---

### Faz P — Çoklu mağaza profili

**Amaç.** Aynı uygulamada birden fazla mağazayı veri karıştırmadan yönetmek.

**Kapsam.** Profil başına DB yolu, ayar ad alanı ve yedekleme; profil değiştirici; sihirbazın
"yeni profil" akışı.

**Başlama koşulu.** ⚠️ **İkinci mağaza gerçekten geldiğinde** ya da uygulama genel dağıtıma
açılmadan önce. Tek mağazayla çalışırken bu faz erken — tek `db_path` varsayımı kodun birçok
yerinde ve refactor küçük değil.

**Bitti sayılır.** İki profil arasında geçiş yapıldığında ürün, ayar, sohbet ve ölçüm verisi
**hiçbir noktada karışmıyor**; yedek alma/geri yükleme profil bazında çalışıyor ve testi var.

**Ekran gerekiyor mu.** Evet — profil değiştirici + profil yönetimi.

---

### Faz C — CRM ince dilim ✅ (tamamlandı)

**Amaç.** Site vitrin; asıl satış mail/telefon/teklif üzerinden yürüyor. SEO ziyaretçi
getiriyor, ama ne olduğu uygulamanın dışında kalıyor.

**Kapsam.** ~~Kişi/firma kartı~~ ✅ · ~~kanal etiketi~~ ✅ · ~~ilgi etiketleri~~ ✅ ·
~~**son temas + sonraki adım tarihi**~~ ✅ · ~~zaman çizelgesi~~ ✅ · ~~"bu ürünle ilgilendi"
SKU bağı~~ ✅ · ~~sessiz müşteri uyarısı~~ ✅ (**kapalı doğuyor, veriden öğreniyor**) ·
~~CSV içe aktarma~~ ✅ (sütun eşleştirme ekranıyla). Kuyruğa **6. kova** olarak düşüyor.

⚠️ İki sayı bilinçli değişti: `TOTAL` 10 → **13** (aşağıdaki "5–10 net aksiyon" hedefi
kullanıcı kararıyla aşıldı) ve veritabanı ilk kez **kişisel veri** tutuyor — kişiler asistana
açılmıyor. Gerekçeler `brain.md` 0b2'de.

**Ertelenenler.** Gmail gelen kutusu entegrasyonu, otomatik mail okuma, ekip yetkileri.

**Başlama koşulu.** ~~Faz K + S bitmiş olmalı~~ ✅ — CRM işleri kuyruğa **ve** seansa bağlandı:
müşteri maddesi diğerleriyle aynı listede, odak seansı onu kilitleyebiliyor.

**Bitti sayılır.** ✅ "Sonraki adım" tarihi kuyruğa iş düşürüyor ve tamamlandığında
`contact_events`e yazılıyor. ⚠️ Olay günlüğü olarak `work_events` DEĞİL kendi tablosu
kullanılıyor: o günlük sku-anahtarlı ve `reaches_store` eksenli, bir telefon görüşmesi
oraya ait değil — aynı olguyu iki yere yazmak sapma üretirdi.

**Ekran gerekiyor mu.** ~~Evet~~ ✅ Müşteriler ekranı (liste + kart) eklendi; ayrı tasarım turu
gerekmedi, kroma Ürünler ekranıyla paylaşıldı.

---

### Faz T — Teklif ve offline satış ✅ (tamamlandı)

**Amaç.** Teklifi katalog gerçeğine bağlamak ve takibini kuyruğa taşımak.

**Kapsam.** ~~Teklif taslağı~~ ✅ · ~~durum makinesi~~ ✅ · ~~HTML kopyala~~ ✅ (biçimli, +
tarayıcıdan PDF) · ~~versiyon~~ ✅ (`quote_versions`) · ~~kazanma/kaybetme nedeni~~ ✅
(raporlanıyor) · ~~tekliften görev üretme~~ ✅ (kişinin sonraki adımı **öneriliyor**) ·
~~marj notu~~ ✅ (satır + toplam, düşük/negatif uyarısı).

⚠️ Fazın ön koşulu ölçümle çıktı: **katalogda hiç fiyat yoktu**; feed'e beş alan eklendi.
Gerçek PDF üretimi kullanıcı kararıyla kapsam dışı (tarayıcıdan yazdırılıyor).
Gerekçeler `brain.md` 0b4'te.

**Başlama koşulu.** ~~Faz C bitmiş olmalı~~ ✅

**Bitti sayılır.** ✅ Teklif taslaktan sonuca yürüyor; her durum değişimi **kişinin zaman
çizelgesine** (`contact_events`) düşüyor; kayıp nedenleri Teklifler ekranında raporlanıyor.

**Ekran gerekiyor mu.** ~~Evet~~ ✅ Teklifler ekranı (liste + düzenleyici) + belge modali;
kroma mevcut ekranlarla paylaşıldı, ayrı tasarım turu gerekmedi.

---

### Faz İ — İçerik açığı ve mağaza sayfaları ✅ (v0.19.0)

**Amaç.** Google'ın sıraladığı ama çıkan sayfanın niyeti karşılamadığı aramaları görünür
kılmak ve o sayfaları iyileştirebilmek.

**Neden sonradan eklendi.** Uygulamanın altı araç ekranı da ürün-merkezliydi; kategori,
marka ve blog sayfaları ölçüm omurgasının tamamen dışındaydı. Ölçüldü: ürün dışı 300 sayfa,
133.654 gösterim, hiçbir ekranda yok.

**Kapsam.** Sayfa tipi sınıflandırması (envanterden ölçülerek) · içerik açığının üç kovası ·
navigasyonel sorgu ayıklama · kategori/marka/blog meta + tanıtım metni üretimi ve IdeaSoft'a
gönderimi · `Bucket::Content`.

**Bitti sayılır.** ✅ Ürün dışı sorgular analize giriyor · ekran üç kovayı ayrı gösteriyor ·
kovalanamaz hacim gerekçesiyle ayrılıyor · panelden üretilen metin mağazaya gidiyor ve
`work_events`'e `reaches_store = 1` yazılıyor.

⚠️ **Yapılmayan:** yeni sayfa/yazı OLUŞTURMA. Uygulama var olan sayfayı iyileştiriyor;
"sayfa yok" kovasındaki maddeler bu yüzden kuyruğa girmiyor. Eylemsiz madde kuyruğa
konmuyor — gerekçe `brain.md` 0c0'da.

---

### Faz İ2 — Katalog ekranları (marka · kategori · içerik) ✅ (v0.21.0)

**Amaç.** Marka, kategori ve blog sayfalarının da ürünler gibi **kendi ekranı** olsun:
fırsat ve yükselmeye yakın listelerinden bir sorguya tıklandığında modal değil, o sayfanın
ekranı açılsın. Kullanıcı isteği (2026-08-13).

**Neden.** Faz İ bu sayfaları ölçüme soktu ama düzenlemeyi tek bir modala sıkıştırdı.
Ürün tarafında ekran, ürün-dışı tarafta modal olması aynı işin iki farklı ağırlıkta
sunulması demek; kullanıcı ürün-dışı sayfaları da düzenli olarak elden geçirmek istiyor.

**Kapsam.** Katalog grubu altında üç yeni ekran · liste (gösterime göre sıralı) + detay ·
mevcut hâl / taslak karşılaştırması · üret–gözden geçir–gönder akışı (Faz İ'deki komutlar
yeniden kullanılıyor, yeni backend gerekmiyor).

⚠️ **Kapsam dışı — kullanıcı kararı (2026-08-13): önce listeleme + iyileştirme, OLUŞTURMA
sonra.** Yeni marka/kategori/blog yaratma ayrı bir adım ve **sıradaki kod işi**; IdeaSoft'ta
POST hiç test edilmedi (GET/PUT doğrulandı). ⚠️ Ekran yazmadan önce iki şey: POST ucunu bir
taslak kayıtla denemek, ve "sayfa yok" satırlarının kaçının gerçekten yeni sayfayı hak
ettiğini ÖLÇMEK.

⚠️ **Üç ekran değil, tipe göre parametreli TEK bileşen.** Kopyalanan yapı bu projede beş
kez saptı; gerekçe `brain.md` 0c4'te.

**Bitti sayılır.** ✅ Üç ekran navigasyonda · içerik açığındaki "düzenle" eylemi modal
yerine ekrana gidip satırı seçiyor · `StorePageModal.vue` kaldırıldı (aynı iş iki yerde
çizilmiyor) · liste gösterime göre sıralı. Ölçümler ve iki düzeltme `brain.md` 0c5'te.

---

### Faz G — Global sağlamlık (araya giren küçük kalemler)

⚠️ **G diğerleri gibi bir faz değil**, o yüzden beş başlığı yok: birbirinden bağımsız küçük
kalemlerden oluşuyor ve her biri uygun bir aralıkta tek başına alınabilir. Bir kalem işe
alındığında kendi "bitti sayılır" tanımı o anda yazılır.

| Kalem | Neden |
|---|---|
| ~~`MODEL_CHAIN` → ayarlar~~ ✅ | **v0.18.0.** Liste ayarlarda ve seçenekler Google'dan canlı geliyor; ayrıca satır başına "Dene". Ayrıntı `brain.md` 0b7'de |
| ~~Gemini kullanım sayacı~~ ✅ | **v0.18.0.** "Kalan hak" değil **yapılan istek** gösteriliyor (kullanıcı kararı); 429 ayrı sayılıyor ve `run_id` ile üretim başına istek hesaplanıyor. 0b7 |
| ~~Ölçek modellemesi~~ ✅ | **Ölçüldü (2026-08-12), sonuç: eşikler ayarlanabilir OLMAYACAK.** Hız hiçbir ölçekte sorun değil; ölçek sınırı raporun tek parça JSON olması. Sayılar `brain.md` 0b6'da |
| Kod imzalama / notarization | Kod işi değil, **maliyet kararı** (~$99/yıl). İmzasız kurulumda macOS uyarı veriyor |

---

## 5. Erken ölçümler (kod yazmadan önce)

**1. Embedding kıyası.** 254 ürün embed edilir; en çok trafik alan 12 EOL sayfası için mevcut
IDF yöntemiyle embedding yöntemi yan yana konur. **Taban çizgisi hazır:** brain.md 0ad — 12
sayfanın 3'ünde güçlü eşleşme, eşik 0.45'te tıklamaların %23'ü.

Sonuç, tek başına şu maddelerin **hepsini birden** açar veya kapatır: semantik ürün arama ·
EOL halef adayları · mükerrer kayıt tespiti · sorgu→ürün eşleştirme · iç link önerisi (sözcük
örtüşmesiyle 0 çift vermişti, alet değişince sonuç değişebilir) · semantik kanibalizasyon ·
hedef kelime çakışması · kategori denetimi.

> ⚠️ **Embedding 1 ve 2 aynı uzayda değil.** Vektörle birlikte **model adı ve boyut**
> saklanmalı. **Fallback zinciri kurulmayacak** — düşülen model sessizce anlamsız benzerlikler
> üretir; bu, üretim zincirindeki mantığın tam tersi. Tek sabit model + açık migration.
> `feed_fp` yeniden-embed koşulu için hazır: parmak izi değişmediyse vektör geçerli.

**2. Ölçek modellemesi.** Sentetik 10k ürünlü feed ile senkron süresi, üretilen fırsat sayısı
ve EOL liste uzunluğu ölçülür.

**3. Ücretsiz katman limitleri** konsoldan doğrulanır (0a dersi: ölçmeden zincire güvenme).

---

## 6. Değerlendirildi — girmeyenler ve gerekçeleri

Bu bölüm, aynı soruların tekrar açılmaması için var.

| Fikir | Neden hayır |
|---|---|
| Sınırsız toplu Gemini üretimi | Halüsinasyon kısıtı + ölçülen kota (flash 20/gün) |
| Otomatik toplu IdeaSoft push | Operatör kontrolü kaybolur |
| **Ürün fotoğrafı üretimi** | Yanlış port/renk/aksesuar gösteren görsel **iade sebebi**; mevzuat tarafı var. Teknik tabloya uydurma sayı yazmakla aynı sınıf hata. "<3 görsel" kapısının doğru çözümü gerçek görsel temin etmek |
| JSON-LD'de fiyat/stok | Feed'de fiyat yok, stok anlık değişiyor; mağaza zaten canlı basıyor. Yanlış fiyat, fiyat olmamasından kötü (0ar) |
| `-preview` sınıfı Live / native-audio modeller | Habersiz kayboluyorlar; zincire preview model konmaz (0 numaralı ders) |
| Full cloud / login | Ertelendi — asıl fatura para değil; kimlik, senkron, conflict, secret vault, migration ve offline UX |
| Marketplace merkezi | Farklı bir operasyon |
| **i18n (çoklu dil)** | ⚠️ **Gerekçesi çürüdü (kullanıcı düzeltmesi, 2026-08-12).** Faz G'de *"global dağıtım hedefiyle Türkçe arayüz çelişiyor"* diye duruyordu; "global dağıtım" ile kastedilen **IdeaSoft altyapısını kullanan herhangi bir işletme**, farklı dilde bir pazar değil. Hedef kitlenin tamamı zaten Türkçe → çeviri katmanı kimseye bir şey kazandırmaz. *"Kişiselleştirilmemiş" ile "çok dilli" aynı şey değil* |

**Koşullu — kapı açılırsa yeniden değerlendirilir:**

| Fikir | Koşulu |
|---|---|
| Şartlı batch üretim | Max 5–10 ürün, satır satır onay, kota göstergesi. **Ürün kararı gerekir**, teknik iş değil |
| JSON-LD'nin IdeaSoft'a gönderilmesi | Saha testi + tema kontrolü + **`<script>` kırpılıyor mu ölçümü** (0ar'de kayıtlı, henüz ölçülmedi) |
| Sesli brifing (TTS) | Faz Ö bitmeden anlamsız — okunacak bir "geçen haftaya göre" verisi yok |
| Imagen (kategori/OG görseli, uygulama materyali) | Ürün fotoğrafı hariç; içerik tarafı açılırsa |

---

## 7. Çalışma yöntemi

1. **Faz başında plan modu** — kapsam ve ölçüm tasarımı konuşulur.
2. **Gerekiyorsa önce ölçüm** — sonuç tasarımı değiştirebilir; bu projede sık oldu.
3. **Yeni ekran veya ortak bileşen varsa Claude Design promptu.** Prompt şunları içerir:
   amaç · gösterilecek veri · durumlar (boş/yükleniyor/hata/çok satır) · mevcut tasarım dili
   (token'lar, `cubic-bezier(.32,.72,0,1)`, açık+koyu tema, kompakt kart geometrisi).
   ⚠️ **Mevcut ekran görüntüleriyle birlikte** verilir ki tasarım sıfırdan değil, var olan
   dilin devamı olsun. Kullanıcı tasarlar → çıktı `design/` klasörüne (handoff zip + PNG).
4. **Uygulama** → harness ile görsel doğrulama (`?empty=1`, `?setup=1`, `?changed=1` gibi
   kipler) → testler.
5. **Saha testi** → sürüm: CHANGELOG bölümü → 5 dosyada sürüm → etiket → `latest.json`
   kontrolü. (Ayrıntı ve tuzaklar brain.md "Süreç / operasyon" bölümünde.)
6. **Faz kaydı brain.md'ye** numaralı madde olarak; burada faz ✅ işaretlenir.
