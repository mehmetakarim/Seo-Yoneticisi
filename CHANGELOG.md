# Değişiklik Günlüğü

Bu dosya **tek doğruluk kaynağıdır**: yayın sırasında CI, etikete karşılık gelen bölümü buradan
alıp GitHub Release gövdesine ve `latest.json`'ın `notes` alanına yazar. Yani buraya yazdığınız
metin, kullanıcının **uygulama içindeki güncelleme ekranında** gördüğü metindir.

**Yazım kuralları**
- Kullanıcıya dönük yazın, commit mesajı gibi değil: *ne değişti* ve *kullanıcıya ne katıyor*.
- Her madde tek satır, `- ` ile başlar. Güncelleme ekranı satır bazlı render ediyor.
- Teknik iç ayrıntı (crate ayrımı, derleme ayarı vb.) buraya girmez — o bilgi commit'lerde ve
  `brain.md`'de duruyor. Buraya yalnızca kullanıcının fark edeceği şeyler yazılır.
- Başlık biçimi tam olarak `## vX.Y.Z` olmalı; CI bölümü bu satırla eşleştiriyor.

---

## v0.29.1

- **Takip işi teklif sahibinde.** Bir müşterinin açık teklifinin sahibi sizseniz, o müşterinin takip işi Görevler'de size gelir ve başkasına verilmez; sahibi birkaç gündür iş almıyorsa iş ekibe açılır.
- **Teklif sahibi etiketi.** Görevler'de bu işlerin yanında "teklif sahibi sizsiniz" yazar; işin neden sizde olduğu bir bakışta görülür.

## v0.29.0

- **Teklif sahibi.** Her teklifin artık bir sahibi var: yeni açtığınız teklif size yazılır, teklifin içindeki Sahip alanından başka bir ekip üyesine devredebilirsiniz.
- **Kimin elinde ne var.** Teklif listesinde sahibe göre süzebilir, kişi bazında açık teklif sayısını ve tutarını görebilirsiniz.
- **Toplu atama.** "Listelenenleri ata" ile o an süzdüğünüz tekliflerin hepsini tek seferde bir kişiye yazabilirsiniz; eski teklifler başlangıçta sahipsizdir.

## v0.28.1

- **Açılış animasyonu her açılışta.** Animasyon artık günde bir kez değil, uygulama her açıldığında oynar.
- **Tepsiden geri açılışta da oynar.** Pencereyi kapatıp tepsi simgesinden geri açtığınızda o an açık olan ekran çizilerek gelir; bu sürüm daha kısadır. İstemezseniz Ayarlar → İş akışı bölümündeki "Açılış animasyonu" anahtarını kapatın.

## v0.28.0

- **Görevler kişiye dağıtılıyor.** Görevler ekranı artık herkese aynı listeyi değil, o günkü payınızı gösterir: rolünüze uyan ve başka kimseye verilmemiş işlerden günlük sayınız kadar. Aynı iş aynı gün iki kişiye düşmez.
- **Görev rolü ve günlük iş sayısı.** Yönetici, Ekip üyeleri kartından her üyeye Satış (sepet ve müşteri işleri), İçerik (ürün, alış fiyatı, içerik fikri ve SEO işleri) ya da ikisini birden verir ve günlük iş sayısını belirler; başlangıçta herkes ikisini birden alır, günde 15 iş.
- **Ekip bugün.** Görevler ekranında her üyenin o gün aldığı ve bitirdiği iş sayısı görünür.
- **İş azsa.** Rolünüze uyan iş kalmadıysa liste sayıyı doldurmak için düşük öncelikli işlerle şişirilmez; ekranda bugünlük bu kadar olduğu yazar.

## v0.27.0

- **Açılış animasyonu.** Günün ilk açılışında menü ve açılan ekran çizgilerle çizilir, ekran dolunca yerine oturur; yaklaşık üç saniye sürer, tıklayınca geçilir. Ayarlar → İş akışı bölümündeki "Açılış animasyonu" satırından kapatabilir ya da önizleyebilirsiniz.

## v0.26.1

- **Tek SEO ekranı.** SEO araçları tek bir "SEO" ekranında sekmeler olarak toplandı; menü sadeleşti. Fırsatlar, Yükselmeye yakın ve Düşüşte olanlar tablolarında her ürünün dönem kârı da görünür.
- **İçerik fikirleri.** Görevler'de yeni "İçerik fikri" konusu: aranan ama karşılayan sayfası olmayan konular için açılacak kategori, marka sayfası ya da blog yazısı önerilir. Öncelik, aramanın ilgili olduğu ürünlerin kârına göredir; "Aç" oluşturma penceresini önerilen adla açar.
- **Odak seansı yenilendi.** Seans artık kendi ekranında: tek iş büyük bir kartta, yanında günün ilerlemesi ve ekibin bugün bitirdiği işler. Başlatırken 15, 25 ya da 45 dakika seçilir; başka ekrana geçince üst şeritten "Seansa dön" ile geri gelinir.
- **Günlük görev hatırlatıcısı.** O gün hiç iş tamamlamadıysanız belirlediğiniz saatten sonra tam ekran hatırlatma çıkar. Saat, erteleme süresi ve günlük sayı Ayarlar → İş akışı bölümünden değiştirilir ya da kapatılır.
- **Pencere kapalıyken de çalışır.** Pencereyi kapatmak artık uygulamayı kapatmaz, sistem tepsisine gizler; hatırlatma Windows bildirimi olarak gelir ve uygulama bilgisayar açılınca kendiliğinden başlar. Tamamen kapatmak için tepsi simgesine sağ tıklayıp Çıkış'ı seçin; bu davranışı Ayarlar'daki "Pencere kapalıyken de hatırlat" seçeneğiyle kapatabilirsiniz.

## v0.25.0

- **Yönetim Ekranı.** Uygulama artık satış özetiyle açılır: bugünkü ve aylık ciro, dolar olarak tahmini kâr ve marj, günlük ciro grafiği, en çok satan ürünler, teklif hattı ve terk edilen sepetler.
- **Aylık kâr hedefi.** Ekibin dolar kâr hedefi belirlenir; kart gerçekleşen oranı, kalanı ve gereken günlük kârı gösterir. Bilgi düğmesi hedefin bugünkü marjla ne kadar ciro demek olduğunu açıklar.
- **Kârlılık ekranı.** Her ürünün gösterimi, tıklaması, satışı ve kârı tek tabloda; ürünler kazananlar, tıklanıp satmayanlar, gizli fırsatlar ve kâr bırakmayanlar olarak gruplanır. Bütün ürünlerin tıklaması için Genel Bakış'ta analizi bir kez yenileyin.
- **Gerçek maliyetle kâr.** Satılan ürünün alış fiyatı sipariş alınırken mağazadan okunup saklanır; stoğu biten ürünlerin kârı da hesaplanır.
- **Görevler yeniden tasarlandı.** İşler konusuna göre renkli gruplarda: terk edilen sepet, müşteri, ürün, alış fiyatı ve SEO. Üstteki düğmeler listeyi konuya göre süzer, bitenler altta toplanır.
- **Yeni iş türleri.** Alış fiyatı girilmemiş satılan ürünler, satan ama sayfası eksik ürünler ve tıklanıp satmayan ürünler artık Görevler'de.
- **Daha az SEO işi.** Tıklama oranı ince ayarı, bakım, içerik açığı ve sonuç kontrolü günlük işlerden çıkarıldı; satışı doğrudan etkileyen kaçak trafik ve acil işler kaldı.
- **Yapıldı düğmesi.** Bir işi tamamlamak artık listedeki diğer düğmeleri kilitlemez.
- **Daha sakin ekranlar.** Siparişler ve Yönetim her açılışta yeniden yüklenmez, durum satırı her dakika oynamaz, Görevler tek seferde gelir.

## v0.24.1

- **Siparişler daha sık gelir.** Uygulama açıkken son eşitleme bir saati geçtiyse yeni siparişler ve terk edilen sepetler kendiliğinden alınır; Siparişler ve Görevler yenilenir. Sunucudaki zamanlanmış alım günde birkaç kez çalıştığı için bu, mesai içindeki gecikmeyi en çok bir saate indirir.

## v0.24.0

- **Görevler.** "Bugün" ekranının adı "Görevler" oldu; günlük iş sayısı 16'ya çıktı.
- **Siparişler ekranı.** Siteden gelen siparişler, terk edilen siparişler ve terk edilen sepetler Müşteriler grubunda; arama, satış durumu ve kişi süzgeci, sıralama ve sepet, müşteri, fatura, ödeme detayı.
- **Kendiliğinden eşitleme.** Siparişler saat başı kendiliğinden alınır; ekran açıkken yenilenir ve bağlantı yokken son kayıtları gösterir.
- **Teklif eşleşmesi.** Kuponu teklif numarası olan sipariş teklifine kendiliğinden bağlanır; kuponsuz siparişte aynı firma, e-posta ya da telefondan öneri çıkar, teklif numarasıyla elle de eşleştirilir.
- **Satış sayma.** Ödemesi alınmış ve onaylı sipariş satış sayılır; diğerlerine "Satış say" ya da "Sayma" ile ekip karar verir.
- **Terk edilen sepet görevleri.** Son 14 günde sepetini ya da ödeme adımını bırakan müşteriler, tutarı ve telefonuyla Görevler'e düşer; "Aç" ile kişi kartına geçilir, "İlgilenildi" ile kapanır.
- **Site müşterileri Kişiler'de.** Siteden sipariş veren yeni müşteri Kişiler'e kendiliğinden eklenir; kartına adres, müşteri türü, ödeme tercihi, aldığı ürünler ve sipariş notu yazılır. Ekibin yazdığı bilgi değişmez.

## v0.23.9

- **Listelerde tek düzen.** Ürünler, Kategoriler, Markalar, İçerikler, Kişiler ve Teklifler aynı sırayı izler: arama, durum etiketleri, süzgeçler, kayıt sayısı ve sıralama.
- **Sıralama.** Her listede Sırala seçimi var (tarih, ad, tutar, gösterim, SEO skoru gibi); seçiminiz ekran başına hatırlanır.
- **Kartlarda tarih.** Teklifte kayıt tarihi, kişide son temas, kategori ve markada son gönderim tarihi kartın üzerinde.
- **Teklif araması.** Teklifler numara ya da müşteri adıyla aranabilir.
- **Daha sade kartlar.** Durum rozetleri adın altında; ürün adları artık rozetler yüzünden bölünmez.
- **Teklifte maliyet.** Kalem tablosunda birim alış fiyatı görünür; müşteriye giden belgede yer almaz.

## v0.23.8

- **Kategori, marka ve içerik ekranları yenilendi.** Detay alanı artık ürün ekranındaki düzende: hedef kelime ve Üret, Kaydet, Gönder düğmeleri üstte sabit; başlık ve açıklama uzunluk çubuğu ve kontrollerle; tanıtım metni ayrı kartta.
- **Mağazadaki hâl yerinde.** Mağazadaki değer yalnızca taslaktan farklıysa, ilgili alanın altında görünür.
- **Belge önce kaydeder.** Teklifte kaydedilmemiş değişiklik varken Belge'ye basınca önce kaydedilir; ödeme türü ve müşteri belgeye hemen yansır.

## v0.23.7

- **Yeni teklifte ödeme türü.** Ödeme türü, teklif kaynağı ve ürün segmenti artık yeni oluşturulan teklifte de hemen görünür; önceki sürümde yalnızca mevcut tekliflerde çıkıyordu.

## v0.23.6

- **Teklifte ödeme türü.** Teklif bilgilerinde Havale, Kredi kartı ya da 1 haftalık vadeli seçilir; belgede "Ödeme şekli" olarak ve "Bu teklifteki fiyatlar … ile ödeme için geçerlidir." cümlesiyle görünür.
- **Cari kartta ödeme tercihi.** Müşteri profiline ödeme tercihi eklendi; teklifte müşteri seçilince ödeme türü bu tercihle dolar.
- **Site müşterisi kanalı.** Kişi kanallarına "site müşterisi" eklendi; temsilcisiz gelen siparişler ayrı izlenebilir.
- **Yeni teklif USD ile açılır.** TRY seçeneği duruyor; mevcut teklifler değişmedi.
- **Açılışta yalnızca sorunlar.** Bakım kontrolü penceresi kalktı; yalnızca eskimiş ya da bozuk olan, düğmesiyle birlikte bildirim olarak çıkar ve siz kapatana kadar durur.

## v0.23.5

- **Yeni bildirimler.** Uyarılar artık ekranın sağ üstünde, türüne göre renkli ve ikonlu kartlarla çıkar; her kart kapatılabilir ve kalan süresini gösterir.
- **Hatalar daha uzun kalır.** Başarı bildirimleri 4, hata bildirimleri 8 saniye görünür.
- **Yeni mesaj bildiriminden sohbete.** Sohbet paneli kapalıyken gelen mesajın bildirimindeki Sohbeti aç düğmesi paneli açar.

## v0.23.4

- **IdeaSoft için artık token girilmiyor.** Ayarlar'daki Access Token alanı kaldırıldı; mağaza bağlantısı yöneticinin bir kez verdiği yetkiyle çalışır ve kendiliğinden yenilenir.
- **EOL toplu eşleştirme ortak bağlantıyı kullanır.** Katalog artık cihazdaki token'a ihtiyaç duymadan okunur.
- Bağlantı reddedilirse uygulama yöneticinin yeniden yetki vermesi gerektiğini söyler.

## v0.23.3

- **IdeaSoft token'ı artık kendiliğinden yenilenebilir.** Yönetici Ayarlar → Mağaza → IdeaSoft altındaki Otomatik token yenileme bölümünden bir kez yetki verir; ortak bağlantının token'ını her gün elle girmek gerekmez.
- Bağlantının durumu aynı bölümde görünür. IdeaSoft izni geri alınırsa yeniden yetki vermeniz istenir.
- Token'ı elle girme yolu yedek olarak duruyor.

## v0.23.2

- **Sohbette iletildi ve okundu işaretleri.** Gönderdiğiniz mesajın yanında tek tik gönderildiğini, çift gri tik karşı tarafa ulaştığını, çift mavi tik okunduğunu gösterir.
- İşaretin üzerine geldiğinizde mesajın ne zaman iletildiği ve okunduğu görünür.

## v0.23.1

- **Ekip yönetimi.** Yöneticiler Sistem → Ekip ekranından ekibe üye ekleyebilir, yetkileri (Yönetici, Düzenleyici, Görüntüleyici) değiştirebilir ve üyeyi ekipten çıkarabilir.
- **Yeni üyeye geçici parola.** Yönetici hesabı geçici parolayla açar; kişi ilk girişte kendi parolasını belirlemeye yönlendirilir.
- **Parola değiştirme.** Herkes kendi parolasını Sistem → Ekip ekranından değiştirebilir.

## v0.23.0

- **Yeni görünüm.** Uygulama Trendyol'un açık kaynak tasarım sistemi Baklava ile yenilendi: düğmeler, alanlar, seçim kutuları, pencereler ve ipuçları tek bir düzende.
- **Tüm tablolar aynı.** Tablolar 15 satırla açılır, sayfalanır ve sütun başlığına tıklayarak sıralanır. Tablo içinde ikinci kaydırma çubuğu çıkmaz.
- **Sade listeler.** Ürünler, Kategoriler, Markalar, İçerikler, Teklifler ve Kişiler listelerinde arama, filtre ve sayfalama aynı biçimde çalışır.
- **Kişi kartı ve teklif detayı yeniden düzenlendi.** Alanlar bölümlere ayrıldı; katalogdan ürün ve müşteri arama listeleri tasarımla uyumlu.
- **Sessiz eşitleme.** Ekranı titreten eşitleme uyarıları kalktı. Durum sol alttaki bağlantı bilgisinde görünür, eşitleme dakikada bir yapılır.
- **Koyu tema yenilendi.** Lacivert tonlar yerine sıcak, nötr koyu renkler.
- Teklif silme penceresinin yanıt vermediği durum düzeltildi.

## v0.22.13

- Daha önce açılmış sohbetleri, kayıtlı silinen teklifleri ve SEO içe aktarma incelemelerini çevrimdışıyken görüntüleyebilirsiniz.
- Kişiler ve Teklifler eşitlemesinde yalnızca yeni veya değişen kayıtların içeriği indirilir. Sohbet bağlantı geri geldiğinde yeni mesajları alır.
- Kayıtlı veriler ekranda kalırken yükleme ve arka plan güncellemelerinin durumu gösterilir.

## v0.22.12

- **Kişiler ve Teklifler daha hızlı açılıyor.** Daha önce eşitlenen kayıtlar cihazdan gösterilir. Liste eşitlemesi arka planda sürer.
- **Yeni teklif ve müşteri araması.** Taslak cihazda kaydedilir kaydedilmez açılır. Müşterileri ad veya firma yazarak bulun.
- **Müşteri türleri.** Kişiler listesinde Bayi, Kurumsal ve Bireysel etiketlerini görün ve türe göre filtreleyin.

## v0.22.11

- **YouTube mini oynatıcı her zaman üstte.** Inside Manager'ı küçülttüğünüzde veya başka bir uygulamaya geçtiğinizde video ayrı bir pencerede oynamaya devam eder. Pencereyi taşıyabilir ve dört köşeden boyutlandırabilirsiniz.

## v0.22.10

- **YouTube’da kaldığınız yerden devam edin.** Uygulama açıkken mini oynatıcıyı kapatıp aynı videoyu yeniden açtığınızda oynatma kaldığınız yerden sürer.
- **Mini oynatıcıyı dört köşeden boyutlandırın.** Pencere içinde istediğiniz boyuta getirin. Video 16:9 görüntü oranını korur.

## v0.22.9

- **Sohbette ürün kartı paylaşın.** Ürün detayından açık ekip sohbetine tek tıkla kart gönderin. Yazdığınız mesaj ve hazırladığınız ekler korunur. Ekip arkadaşınız kartı tıklayarak aynı ürünü doğrudan uygulamada açabilir.

## v0.22.8

- **Mesaj ekleri.** Ekip sohbetinde PDF ve görsel gönderin. Dosyaları uygulama içinde önizleyin, PDF sayfaları arasında gezin ve **İndir** ile istediğiniz konuma kaydedin. Kayıt tamamlandığında bildirim görünür.
- **Bağlantı önizlemeleri ve emoji.** Mesajdaki web bağlantıları başlık ve görselle gösterilir. YouTube videolarını taşıyabileceğiniz küçük bir oynatıcıda açın. Mesajlara emoji ekleyin.
- **Daha sade ürün listesi.** Ürünler ekranı **Tümü** ile açılır. Durum filtrelerine arama kutusunun yanındaki menüden ulaşın.
- **Feed değişikliklerini inceleyin.** **İçerik hâlâ doğru** ile kontrol ettiğiniz ürünün onayı ortak SEO taslağına eşitlenir.

## v0.22.7

- **Ortak katalog yenileme.** IdeaSoft bağlantısı sunucuda etkinleştirildiğinde yöneticiler ve düzenleyiciler **Kataloğu Yenile** ile mağazadan güncel ürünleri alabilir. Uygulama yeni ortak sürümün yüklendiğini bildirir.
- **Katalog kullanımı kesintisiz.** Sunucu kurulumu beklenirken yayımlanmış ortak katalog açılır. Çevrimdışıyken cihazdaki son kopya kullanılır. Yenileme sırasında açık SEO taslağı korunur.

## v0.22.6

- **Gemini’ye doğrudan bağlantı.** Cihazda kayıtlı bir anahtar varsa üretim doğrudan Gemini’ye bağlanır. Cihaz anahtarı yoksa ortak bağlantı kullanılır. Geçici model hatalarında zincirdeki sonraki model denenir.
- **Ürün SEO taslaklarını yerelde inceleyin.** Meta, açıklama ve teknik tabloyu cihazda düzenleyebilir, ardından tamamlayarak ekip alanıyla eşitleyebilirsiniz.
- **Önce mağazaya gönderin, sonra tamamlayın.** Ürün kartlarında IdeaSoft gönderim önizlemesi taslak hazırken açılır. Uygulama ilgili içeriğin mağazada göründüğünü doğruladığında **Tamamlandı** kullanılabilir.

## v0.22.5

- **Yeni Inside Manager ikonu.** Görev çubuğunda ve uygulama paketlerinde yeni ikon görünür.
- **Ayarlar daha kolay geziliyor.** Bağlantılara, yedeklemeye ve diğer ayarlara ilgili bölümden ulaşın. SQLite ve JSON dışa aktarma işlemleri tek seçimde birleşti.
- **İş akışı ayarları.** Teklif ve Bugün ekranı ayarlarını tek düğmeyle kaydedin. Müşteri hatırlatmasını bir anahtarla açıp kapatın.
- **SEO Genel Bakış.** Search Console tıklamalarını, gösterimlerini ve dönem farklarını rapor öncelikleriyle birlikte görün. Dönem özeti ilk analiz yenilemesinde doldurulur.
- **SEO raporlarında arama ve filtreleme.** Altı raporda ilgili sorguyu, ürünü ya da adresi bulun. Fırsatlar ve İçerik Açığı’nda arama ve filtreler aynı satırda.

## v0.22.4
- **Çevrimdışı kişi işlemleri.** Temas notları, ilgi etiketleri ve ürün bağlantıları cihazda saklanır. Bağlantı geri geldiğinde paylaşılan kayıtlarla eşitlenir.
- **Tekliften kişi takibi.** Bir teklifi gönderildi olarak işaretlediğinizde temas geçmişine teklif numarası eklenir ve katalog ürünleri müşterinin ilgi listesine bağlanır.
- **Çakışan değişiklikleri inceleyin.** Kişi kayıtları, ürün SEO taslakları ve kategori, marka ve blog taslakları için cihazdaki sürümü ortak kayıtla karşılaştırın. Saklanan düzenlemeleri çevrimdışı açın.
- **Teklifte seçili alanları yeniden uygulayın.** Cihazdaki değişikliklerden hangilerinin güncel ortak taslağa taşınacağını seçin.
- **Günlük arama sorgusu takibi.** Ürünün 7 günlük karşılaştırmasından sorguyu takibe alın. Kesinleşen ve geçici ölçümleri görün. Takibi durdurduğunuzda geçmiş saklanır.

## v0.22.3
- **Renkli ekip durumları.** Müsait yeşil, Meşgul sarı, Toplantıda kırmızı, Molada mavi ve çevrimdışı gri görünür. Üye listesi ve sohbet başlığı aynı durum bilgisini gösterir.
- **Teklif eşitleme çakışmasını inceleyin.** Bu cihazdaki taslağı güncel ortak sürümle karşılaştırın. Ortak sürümü seçtiğinizde yerel taslak cihazda saklanır.

## v0.22.2
- **Inside Manager.** Uygulamanın yeni adı pencere başlığında görünüyor. Sol menü doğrudan çalışma ekranlarıyla başlıyor.
- **Ekip durumunuzu paylaşın.** Müsait, Meşgul, Toplantıda veya Molada seçeneklerinden birini seçin. Çevrimdışı ekip üyelerinin son görülme tarihini ve saatini görün.
- **Profil fotoğrafı.** Sistem → Ekip ekranında fotoğrafınızı ekleyin veya değiştirin. Fotoğrafınız sağ ekip panelinde görünür.
- **Mesajlar.** Enter ile gönderin, Shift+Enter ile yeni satır açın. Okunmamış mesajları Ekip ikonundan takip edin ve yeni mesajı uygulama içi bildirimle ve kısa bir sesle fark edin.
- **Gönderim geçmişi ve teklif düzenleme.** Gönderilen teklifi yeniden taslağa alın, önceki sürümleri görün ve kaldırdığınız teklifleri Silinenler’den geri yükleyin.
- **Güncel teklifler üstte.** Yeni veya güncellenen teklif animasyonla listenin başına taşınır.
- **Katalog fiyatlarıyla teklif hazırlayın.** Yeni teklifler TL ile açılır. USD teklifinde eksik kuru, katalog ürününü seçtiğiniz yerde girebilirsiniz.

## v0.22.1
- **Ekip paneli.** Her çalışma ekranından ekip üyelerinizi ve çevrimiçi durumlarını görün.
- **Birebir mesajlaşma.** Bir ekip üyesini seçerek konuşmayı açın. Mesaj geçmişine yalnızca konuşmanın katılımcıları erişebilir.
- **Paneli sabitleyin.** Sayfa içeriği sağdaki panele yer açar. Ekran değiştirirken açık konuşmanız görünür kalır.
- Ekranlar ve konuşmalar kısa bir kayma animasyonuyla açılır. Uygulama işletim sistemindeki azaltılmış hareket tercihine uyar.
- Dar pencerelerde katalog formları, kişi işlemleri ve teklif düzenleyicisi ayrılan alana uyum sağlar.

## v0.22.0
- **Ortak çalışma alanı.** Ürünleri, SEO taslaklarını, mağaza sayfalarını, kişileri ve teklifleri kendi ekranlarından ekipçe yönetin.
- **Ekip hesabınızla ilk açılışta giriş yapın.** E-posta ve parola yeterli. Geçerli oturum cihazda güvenli saklanır ve sonraki açılışta çalışma alanınız yüklenir.
- Bakım kontrolü ortak ürün kataloğunun ve GSC analizinin tarihini, mağaza sayfalarının sayısını Supabase üzerinden gösterir.
- Ürünler ekranı açıkken yeni ortak katalog sürümü otomatik alınır. Seçili üründeki SEO taslağı korunur.
- IdeaSoft cihaz bağlantısı, mağaza adresi ve yeni token ile bağımsız doğrulanır. Çalışma alanı sahibi başarılı testten sonra ortak token’ı da güncelleyebilir.
- Çalışma alanı sahibi Ayarlar’dan cihazdaki Gemini anahtarını kullanabilir veya yeni bir anahtarı doğrulayıp ekip için kaydedebilir.
- Ayarlar’daki **Örnek taslak üret** ile ortak Gemini üzerinden bir SEO başlığı ve meta açıklaması önizleyin.
- **Bağlantı kesildiğinde çalışmaya devam edin.** Daha önce indirilen kayıtları açın. Desteklenen yerel değişiklikler bağlantı geri geldiğinde eşitlenir. Sol alttaki gösterge hangi kaynağın kullanıldığını belirtir.
- **Bugün kuyruğu ekiple eşitlenir.** Yapıldı, ertele, gizle ve geri al kararları çalışma alanında paylaşılır. Odak seansı ortak listeyi kullanır.
- **GSC sonuçlarına ürün başlığından ulaşın.** Son mağaza işleminin öncesindeki ve sonrasındaki yedi günü karşılaştırın. Kategori, marka ve blog yayımlandığında GSC takibi başlar.
- **Kategori, marka ve blog oluşturun.** Kayıtları pasif hazırlayın veya mağazada yayımlayın.
- Sol menüde ekran grupları açılıp kapanır. Ürün başlığı ve işlemleri kaydırırken görünür kalır, başka ürün seçildiğinde ayrıntı başa döner.

## v0.21.0
- Yeni: **Kategoriler · Markalar · İçerikler** ekranları. Katalog grubunda, Ürünler'in altında: kategori, marka ve blog sayfalarınız artık ürünler gibi kendi ekranlarında listeleniyor ve düzenleniyor
- Liste **Google'da en çok görünen sayfa üstte** olacak şekilde sıralı. Görünmeyen bir sayfanın başlığını düzeltmek ölçülebilir sonuç üretmiyor — üstteki satırlar iş çıkaracak olanlar
- Süzgeçler: eksik alanı olanlar · Google'da görünenler · taslağı hazır olanlar. Her satırda gösterim sayısı ve durum rozeti var
- İçerik açığı ekranındaki **"Sayfayı iyileştir"** artık pencere açmıyor: ilgili ekrana götürüp o sayfayı seçiyor
- ⚠️ Blog yazılarında **tanıtım metni alanı yok** (IdeaSoft'ta bulunmuyor); ekran bunu söylüyor ve yalnızca başlık ile açıklama gönderiliyor. Yazının gövdesi IdeaSoft panelinden düzenlenir
- ⚠️ Bu sürüm var olan sayfaları **iyileştiriyor**; yeni kategori/marka/yazı oluşturma henüz yok
- Düzeltme: liste satırlarının görünümü Ürünler ve Kişiler ekranları arasında ayrışmıştı — seçili satır birinde çerçeveliyken diğerinde değildi, adlar farklı kalınlıktaydı. Üç ekranda da aynı oldu

## v0.20.0
- Yeni: **açılışta bakım kontrolü.** Uygulama her açıldığında ürün feed'inizin, GSC analizinizin ve sayfa envanterinizin ne kadar taze olduğunu, yapay zekâ ve IdeaSoft bağlantılarınızın çalışıp çalışmadığını kendisi kontrol ediyor
- Bayat ya da bozuk olan satırın yanında **düğmesi** var: senkronu, analizi ya da envanter çekmeyi oradan başlatıyorsunuz — dört ayrı ekranı gezmeye gerek yok
- ⚠️ Kontrol ediliyor ama **kendiliğinden çalıştırılmıyor.** Analiz bir ölçüm işi; her açılışta koşsaydı ölçtüğünüz şeyi ölçüm aracı değiştirmiş olurdu. Düğmeye siz basıyorsunuz
- Her şey güncelse panel **kendiliğinden kapanıyor**, sizi karşılayan bir engel olmuyor. Aynı liste Ayarlar'da **Bakım** kartında sürekli duruyor
- IdeaSoft ya da GSC bağlamadıysanız bu bir hata olarak gösterilmiyor — kullanmadığınız bir şey için uyarı çıkmıyor
- Yeni: İçerik açığı ekranında **sayfa tipi süzgeci.** Mevcut süzgecin altından Ana Sayfa · Blog · Marka · Kategori · Ürün ayrımı yapabiliyorsunuz; yalnızca listede gerçekten bulunan tipler görünüyor

## v0.19.3
- Düzeltme: sayfaya gönderilen tanıtım metninin **paragrafları birleşiyordu** — iki paragraf sitede tek blok olarak görünüyor, bazen cümleler bitişik yazılıyordu
- Metin artık paragraf paragraf gönderiliyor ve elle yazdığınız `<` gibi işaretler sayfa düzenini bozmuyor
- ⚠️ Daha önce gönderdiğiniz sayfalar düzelmez: onları **yeniden üretip göndermeniz** gerekiyor

## v0.19.2
- Düzeltme: **arama verisi kaydedilmiyordu.** Analiz sorguları çekiyor ama veritabanına yazamıyordu ve hata görünmüyordu; sonuç olarak sayfa metni üretimi o sayfanın gerçek aramalarını görmeden çalışıyordu
- Güncellemeden sonra **Fırsatlar ekranından analizi bir kez çalıştırın** — sorgu verisi o zaman dolacak ve üretilen metinler belirgin biçimde daha isabetli olacak
- Bundan sonra benzer bir kayıt sorunu olursa **sessiz kalmıyor**

## v0.19.1
- Düzeltme: kategori/marka/blog sayfalarına gönderdiğiniz metinlerin **sonucu ölçülmüyordu**. Gönderim kaydediliyordu ama Sonuç kontrolü listesine hiç düşmüyor, sonuç rozeti hiç çıkmıyordu
- İçerik açığı listesine **Sonuç** sütunu eklendi: bir sayfaya metin gönderdiyseniz 28 gün sonra ne olduğunu orada görüyorsunuz
- Daha önce gönderdiğiniz sayfaların kaydı güncellemede **kendiliğinden onarılıyor** — o gönderimler de ölçülebilir hâle geliyor

## v0.19.0
- Yeni: **İçerik açığı** ekranı (SEO Araçları'nın yedincisi). Google'ın sizi sıraladığı ama çıkan sayfanın aramanın niyetine uymadığı aramaları gösteriyor — kategori, marka ve blog sayfalarınız ilk kez uygulamada görünür oldu
- Üç durum ayrı ayrı: **niyet uyuşmuyor** (vitrin sayfası bilgi aramasına çıkıyor) · **sayfa yok** (aramayı anasayfa karşılıyor) · **yanlış eşleşme** (Google alakasız bir ürün sayfasını seçmiş)
- ⚠️ Kurtarılamayacak aramalar listeye alınmıyor: bir markanın adı arandığında kişi üreticinin sitesine gitmek istiyor ve sıralamayı yükseltmek bunu değiştirmiyor. Hangi aramaların neden elendiği ekranda yazıyor
- Yeni: **Sayfa iyileştirme paneli.** Kategori/marka/blog sayfanız için başlık, açıklama, hedef kelime ve tanıtım metni üretiliyor; mağazadaki hâliyle yan yana görüp düzenleyip gönderiyorsunuz
- Üretim, o sayfanın Google'da aldığı **gerçek aramalara** ve kataloğunuzdaki **gerçek ürünlere** dayanıyor. Ölçüm verisi yoksa panel bunu söylüyor
- ⚠️ Taslak metin doğrulanmıyor: sayısal iddialar engelleniyor ama diğer bilgiler kontrol edilemiyor — göndermeden önce okuyun
- Yeni: Ayarlar'da **sayfa envanteri** — kategori, marka ve blog kayıtlarınız çekiliyor; hangilerinde başlık/açıklama eksik olduğunu gösteriyor
- Bugün listesine **İçerik** kovası eklendi. Günlük iş sayısı 13'ten 14'e çıktı: yeni kova mevcut işlerin yerini almıyor

## v0.18.0
- Yeni: **Yapay Zekâ Modelleri** ayarı. Üretimin hangi modelleri hangi sırayla deneyeceğini artık siz belirliyorsunuz. Bir model emekliye ayrıldığında yeni sürüm beklemeden listeyi düzeltebilirsiniz — daha önce bu, üretimi tamamen durduran bir sorundu
- Model listesi Google'dan **canlı** geliyor: "Modelleri getir" deyince o an sunulan modelleri görürsünüz, emekli olanlar listede hiç çıkmaz
- Her modelin yanında **Dene** düğmesi: uygulamanın gerçek istek biçimiyle tek çağrı yapar, model destekliyor mu anında söyler
- Asistan için **ayrı zincir**: sohbet, üretimin dar günlük kotasını tüketmesin diye
- Yeni: **Gemini Kullanımı** kartı. Bugün hangi modele kaç istek gitti, kaç kez kota doldu, son 14 günün dağılımı ve üretim başına ortalama istek sayısı
- ⚠️ Sayaç yalnızca bu uygulamanın gönderdiği istekleri sayar; aynı anahtarı başka yerde kullanıyorsanız gerçek toplam daha yüksektir. Bu yüzden "kalan hakkınız" gösterilmiyor

## v0.17.2
- Düzeltme: teklifte **katalogdan ürün eklenemiyordu** — *"Ürün bulunamadı"* hatası veriyordu. Artık ekleniyor
- Düzeltme: kişi kartında bir ürünü "ilgilendiği ürünler"e bağladığınızda bağ **yanlış kaydediliyordu**. Hata görünmüyordu ama ürün ekranındaki "bu ürünle ilgilenenler" listesi hiç dolmuyordu
- Daha önce bu şekilde kaydedilmiş ürün bağlarınız güncellemede **kendiliğinden onarılıyor**

## v0.17.1
- Düzeltme: **PDF olarak kaydet** çalışmıyordu — *"Not allowed to open path…"* hatası veriyordu. Belge artık düzgün açılıyor
- Düzeltme: teklif tablosundaki sütun kayması. Pencere büyüdükçe sayılar başlıklarından uzaklaşıyordu; sütun genişlikleri sabitlendi
- Yeni: satırda yaptığınız son değişikliği **geri alma** düğmesi (satır sonunda beliriyor)

## v0.17.0
- Yeni: **Teklif belgesi.** Teklif ekranındaki "Belge" düğmesi müşteriye gidecek hâli gösteriyor — maliyet ve marj bu belgede yer almaz
- **Panoya kopyala** biçimli kopyalıyor: mail'e tablo olarak yapışıyor, kaynak kod olarak değil
- **PDF olarak kaydet**: belge varsayılan tarayıcınızda açılıyor, oradan yazdırma penceresiyle PDF'e kaydediyorsunuz. Yazıcı gerekmiyor
- Belge Outlook ve Gmail'de düzgün görünecek biçimde kuruldu (sabit genişlik, tablo düzeni) — daha önce mailde dağılıyordu
- Yeni: teklifi **gönderildi** işaretlediğinizde, müşteriye ne zaman döneceğiniz soruluyor. Kabul ederseniz o gün Bugün listenizde çıkıyor. ⚠️ Kişinin zaten bir randevusu varsa üzerine yazılmıyor
- Yeni: Teklifler ekranında **kazanma/kaybetme özeti** ve kayıp nedenleri ("fiyat 2 · termin 1")
- Kişi kartında o kişiye verilen **teklifler** listeleniyor
- Düzeltme: teklif tablosunda sayı sütunları başlıklarıyla hizalanmıyordu
- Yeni: **Vazgeç** düğmesi — teklif başlığında kaydedilmemiş değişiklikleri geri alır (satır değişiklikleri anında kaydedilir)
- Ayarlar'da teklif belgesinin **firma adı** ve **alt notu** (ödeme koşulu, teslim süresi)
- Yedekleme teklifleri de taşıyor

## v0.16.0
- Yeni: **Teklifler ekranı.** Satırları kataloğunuzdan seçiyorsunuz; fiyat, KDV ve maliyet ürünün kendi verisinden geliyor. Katalogda olmayan kalemler (montaj, nakliye) elle yazılıyor
- ⚠️ Bu özellik feed'inizde **fiyat alanları** ister: `buyingPrice`, `price1`, `tax`, `currencyAbbr`, `priceTaxWithCur`. Alanlar yoksa teklif satırları boş fiyatla gelir
- **KDV oranı ürün başına** uygulanıyor — kataloğunuzda %20 ve %10 birlikte varsa teklifte ikisi ayrı satırda görünüyor
- Teklif **USD veya TL** olabilir. TL teklifte kur sorulmuyor: mağazanızın kendi TL fiyatı kullanılıyor. USD teklifte yalnızca USD olmayan ürünler (EUR, TL fiyatlı) için kur giriyorsunuz
- 🔴 **Marj yalnızca sizde.** Her satırda ve teklif toplamında kâr yüzdesi görünüyor; %10 altı sarı, zararına olan kırmızı uyarı veriyor. Maliyet bilgisi müşteriye giden hiçbir yere yazılmıyor
- Teklif durumu izleniyor: taslak → gönderildi → kazanıldı/kaybedildi. Her değişiklik, teklif bir müşteriye bağlıysa **o kişinin zaman çizelgesine** düşüyor
- Kaybedilen teklifte neden kaydediliyor (fiyat, termin, rakip…) — sonradan raporlanabilmesi için
- Listede açık tekliflerin toplamı, süresi geçenler ayrı rozetle görünüyor
- Ayarlar'da teklif varsayılanları: elle satırların KDV oranı ve geçerlilik süresi

## v0.15.0
- Yeni: **Müşteriler ekranı.** Site vitrin, asıl satış mail ve telefonla yürüyor — bu taraf bugüne kadar uygulamanın dışındaydı. Kişi/firma kartı, kanal, ilgi etiketleri ve temas geçmişi artık burada
- **Sonraki adım tarihi** fazın kalbi: bir kişiye tarih verdiğinizde o gün Bugün listesinde çıkıyor, dönüş yapınca temizleniyor. Odak seansı da müşteri işini kilitleyebiliyor
- Günlük liste **10'dan 13 maddeye** çıktı: müşteri işleri SEO işlerinin yerini almasın diye
- Yeni: **CSV'den kişi aktarma.** Excel listenizi yükleyip sütunları kendiniz eşliyorsunuz — Türkçe Excel'in noktalı virgüllü biçimi de okunuyor. Aktarmadan önce ilk 5 satırın nasıl geleceğini gösteriyor
- Aynı e-posta veya telefona sahip kişi varsa yeni kayıt açılmıyor, mevcut kayıt güncelleniyor. CSV'de boş bıraktığınız sütunlar uygulamadaki bilgiyi silmiyor
- Yeni: **"Bu ürünle ilgilendi"** bağı — kişiyi kataloğunuzdaki ürüne bağlıyorsunuz, ürün detayında "3 kişi bu ürünle ilgilendi" görünüyor
- Yeni: **sessiz müşteri uyarısı**, varsayılan olarak kapalı. Yeterli temas biriktiğinde uygulama sizin kendi ritminizi ölçüp bir eşik öneriyor ("ortalama 25 günde bir dönüyorsunuz") — kabul etmek sizin kararınız
- ⚠️ Müşteri bilgileri **AI asistanına gönderilmiyor**; asistan bağlamı Google'a gidiyor, kişisel veri oraya girmez. Yedek dosyası kişi kayıtlarını içeriyor ve Ayarlar ekranı bunu artık söylüyor
- Düzeltme: **"Yapıldı" dediğiniz iş artık ertesi gün geri gelmiyor.** İki sebebi vardı: liste güne değil son analize bağlıydı, ayrıca "yapıldı" acil maddelerin sebebini (feed değişiklik notu) temizlemiyordu
- Düzeltme: içeriği mağazaya elle yapıştırdığınızda ürün "hiç gönderilmemiş" olarak listede kalıyordu; artık "Yapıldı" işareti gönderim sayılıyor
- Düzeltme: bilgi satırlarındaki kalın yazılar cümleyi üç parçaya bölüyordu

## v0.14.1
- Düzeltme: **Yaptığınız iş artık kuyruğa geri gelmiyor.** "Yapıldı" işareti analiz yenilenince düşüyordu; oysa bir düzeltmenin sonucu Google Search Console'da haftalar sonra görünüyor (90 günlük pencere). Yani işi yapmanız maddeyi listeden düşürmüyordu
- Mağazaya ulaşan bir iş yaptıysanız o madde **28 gün boyunca** yüksek kaldıraç, kaçak trafik ve bakım kovalarında yeniden çıkmıyor. Kaybolmuyor: süre dolunca **sonuç kontrolü** kovasında, bu kez "sonucuna bakılabilir" diye geliyor
- Acil kovası bundan etkilenmiyor — kanıtı Search Console değil, mağazanızın kendi verisi: dün gönderdiğiniz üründe bugün metin değiştiyse bu bugün bilinen bir gerçek
- Bugün ekranı kaç işin beklediğini söylüyor: **"81 iş ölçüm bekliyor"** — üstüne gelince neden beklediğini açıklıyor
- Satışta olmayan sayfalarda **kararını verdiğiniz sayfalar** artık günlük listede çıkmıyor: 301 yönlendirmesini panelde tanımladıysanız da, sayfayı bilinçli tutuyorsanız da bu bir karar; kuyruk onu tekrar önermiyor

## v0.14.0
- Yeni: **Satışta olmayan sayfalar için kalıcı karar deposu.** Verdiğiniz halef kararları artık uygulama kapansa da duruyor — daha önce yalnızca o oturum boyunca hatırlanıyordu
- Her sayfa için üç karar: **301 yönlendir** (hedefi siz seçiyorsunuz) · **canonical** · **bilinçli tutuyorum**. Karar verilen satırlar listede rozetle işaretli, aynı sayfa her analizde yeniden karşınıza çıkmıyor
- Yeni: **301 CSV çıktısı** — kararlarınız IdeaSoft paneline elle girilebilecek bir listeye dönüşüyor: kaynak yol, hedef yol, tıklama, konum, karar tarihi
- ⚠️ Karar vermediğiniz satırlarda **hedef sütunu bilerek boş**. En iyi aday ayrı bir bilgi sütununda duruyor ama hedefe yazılmıyor: otomatik eşleştirme güvenilir değil ve yanlış yönlendirme, yönlendirmemekten kötüdür
- CSV'de doldurduğunuz hedefler uygulamaya geri dönmüyor — dosya panele girmek için, uygulama yalnızca kendi içinde verdiğiniz kararları bilir
- Yeni: **Ürün sağlık skoru** — Ürünler listesinde 0–100 arası bir rozet; üstüne gelince neyin eksik olduğunu puanlarıyla söylüyor (meta 25 · açıklama 25 · teknik tablo 20 · görsel 15 · mağazaya gönderim 15)
- Skor, durum rozetinin yerini almıyor yanına geliyor. Farkı şu: durum rozeti içeriğin **mağazaya ulaşıp ulaşmadığına bakmıyor**. Yerelde "Tamamlandı" görünen bir ürün Google için hiç yapılmamış olabilir — skor bunu 85 puanla ve "mağazaya gönderim" eksiğiyle söylüyor

## v0.13.0
- Yeni: **Odak seansı** — Bugün ekranındaki "Odak seansı başlat" düğmesi kuyruktan **tek iş** kilitler ve üst şeridin altında ince bir çubuk açar. Çubuk tüm ekranlarda durur, çünkü işi başka ekranlarda yapıyorsunuz
- Çubukta: kalan süre, kilitli işin adı, bu işte ne kadardır çalıştığınız ve dört düğme — **Aç · Bitti · Atla · Ertele**. "Atla" yalnızca o seans için; iş kuyrukta kalır
- Süre dolunca mola **önerilir**, kendiliğinden başlamaz. Kuyruk biterse seans erken biter ve sakin bir özet gelir: kaç iş, ne kadar sürdü, hangi kovalar
- **Kuyruktaki süreler artık ölçülüyor.** Bugüne kadar "≈2 dk" gibi tahminlerdi; seans gerçek süreyi ölçüyor ve bir kovada 5 iş bitirdiğinizde tahminin yerini alıyor. Ekran ikisini ayırt ediyor: "≈2 dk" tahmin, "4 dk" ölçüm
- Ayarlar'da **seans ve mola süresi** (varsayılan 25/5) ile hangi kovada kaç ölçüm biriktiği görünüyor
- Seans puan, rozet veya seri tutmuyor — amaç sakin bir çalışma ritmi
- Düzeltme: günün işlerinin tamamı bitmişken "Odak seansı başlat"a basıldığında "Seans bitti · 0 iş" penceresi çıkıyordu. Artık düğme pasif ve sebebini söylüyor; boşuna seans kaydı da oluşmuyor

## v0.12.0
- Yeni: **Bugün ekranı** — menünün en üstünde, uygulama artık burada açılıyor. Sabah "hangi ekrana gideyim?" diye düşünmeden, o gün dokunulacak 10 işi sıralı olarak görüyorsunuz
- İşler beş kovadan seçiliyor: acil (canlıda bayat içerik) · yüksek kaldıraç (kaçırılan tıklama) · kaçak trafik (satışta olmayan sayfalar) · sonuç kontrolü · bakım. Her kovadan en fazla 3 madde, böylece liste tek bir konuya saplanmıyor
- Her maddede **neden** yazıyor ve bu cümle her zaman gerçek bir ölçümden geliyor: "515 tıklama satın alınamayan bir sayfaya gidiyor (konum 6.6)"
- **Skor şeffaf**: yanındaki çubuk maddenin görece ağırlığını gösteriyor, üstüne gelince formülü çıkıyor, "Skor nasıl hesaplanıyor?" düğmesi ağırlıkları gerekçeleriyle açıklıyor
- Maddeye tıklayınca doğru ekranda **doğru satıra** gidiyorsunuz — satır seçili ve görünür oluyor, listenin altlarında kalsa bile
- **Yapıldı** düğmesi: madde listeden kaybolmuyor, üstü çizilip "3 / 10 bitti" ilerlemesine ekleniyor. Yanlışlıkla bastıysanız "geri al"
- Yaptığınız işi mağazada elle yaptıysanız (örneğin 301 yönlendirme) "Yapıldı" artık sonuç takibini de başlatıyor — bu işler daha önce hiç ölçülemiyordu
- Üzerinde çalışmayacağınız maddeler için **Bugünlük ertele** ve **Gizle**; gizlenenler sayaçta görünüyor ve tek tıkla geri geliyor
- Koyu temaya geçtiğinizde **pencere çerçevesi de koyuluyor** — başlık çubuğu artık uygulamanın geri kalanıyla uyumlu

## v0.11.0
- Yeni: **AI Asistanı artık hangi verilerle konuşacağınızı size sorduruyor** — giriş kutusunun solundaki **+** düğmesinden veri kaynağı seçiliyor. Beş SEO aracı, Sonuçlar ve Katalog listede
- Seçim **sohbetin ortasında değiştirilebiliyor**: aynı pencerede önce Fırsatlar'ı, sonra Satışta olmayanlar'ı konuşabilirsiniz. Yeni sohbet açmaya gerek yok
- Seçili kaynaklar girişin üstünde **çip** olarak duruyor — asistanın neyi gördüğünü görüyorsunuz. Eski "önce o ekrana gidin" uyarısı kalktı
- Asistan, seçili olmayan bir ekranın verisi sorulduğunda artık "bu veride yok" demiyor; o kaynağın seçili olmadığını söyleyip **+** menüsünü gösteriyor
- Kaydedilen sohbetler kaynak seçimini de hatırlıyor; eski sohbetleriniz olduğu gibi açılıyor
- Düzeltme (**Satışta olmayanlar**): bir sayfa için "Halef öner"e basıldığında listedeki **tüm** satırların düğmesi pasifleşiyordu. Artık yalnızca o satır bekliyor, diğer satırlarla aynı anda çalışabiliyorsunuz
- Düzeltme: halef sonucu geldiğinde sıradaki adım görünmüyordu. Sonuç yazısı artık tıklanabilir — "Uygun halef bulunamadı — hedef seçin" doğrudan seçim ekranını açıyor
- Düzeltme: "Halefi yeniden öner" düğmesi hiçbir şey yapmıyordu; artık gerçekten yeniden öneriyor

## v0.10.0
- Yeni: **sonuç takibi** — "yaptığım iş işe yaradı mı?" sorusu artık cevaplanıyor. Search Console geçmişi bir kez getiriliyor, mağazaya yaptığınız gönderimlerin öncesi ve sonrası karşılaştırılıyor
- Genel Bakış'ta **Sonuçlar şeridi**: kaç gönderim izleniyor, kaçı iyileşti/değişmedi/geriledi, net kaç tıklama
- Fırsatlar tablosuna **Sonuç sütunu** — hangi üründe gönderim sonrası ne olduğu satırda görünüyor
- Ürün ekranında **Geçmiş ve sonuç** kartı: ne yaptınız, ne zaman, sonra ne oldu
- Ölçülen olay **mağazaya ulaşan** olaydır: yerel "tamamlandı" işaretlemesi Google'ın gördüğünü değiştirmediği için puanlanmıyor, yalnızca geçmişte görünüyor
- İçeriği elle kopyalayıp yapıştırdığınız ürünler **ölçülemiyor** ve bu açıkça yazılıyor — gönderim düğmesini kullanırsanız sonraki değişikliğin etkisi ölçülür
- Düzeltme: Fırsatlar tablosunda sütunlar satırdan satıra kayıyordu (rozet uzunluğu sütun genişliğini değiştiriyordu); başlıklar ve değerler artık her satırda aynı hizada
- Nedensellik iddia edilmiyor: "bu iş sayesinde arttı" değil, "gönderimden sonraki dönemde arttı". Etkinin görünmesi en az 21 gün alıyor

## v0.9.0
- Yeni: SEO araç ekranlarındaki tüm tablolar **tek tasarıma** kavuştu — satır ritmi, sütun hizası ve başlık tipografisi artık ekrandan ekrana aynı
- Yeni: her satırda **İşlem sütunu** — daha önce yalnızca satıra tıklayarak ulaşılan eylemler artık görünür düğmeler; mağazaya yazan eylemler (canonical) kırmızı
- Satışta olmayanlar ekranında halef önerisi ve canonical ayarlama satırın sağındaki düğmelere taşındı; halef sonucu sayfa adının altında görünüyor
- Fırsatlar ekranındaki filtreler etiketlendi (Kategori · Marka · İş durumu · Sebep) — hangi filtrenin ne olduğu artık belli
- Yarışan sayfalar listesi diğer ekranlarla aynı tablo dilini kullanıyor; sorgu başlıkları altında yarışan sayfalar girintili
- Uzun listelerde "daha fazla göster", boş filtre sonucu ve yükleniyor görünümü de aynı bileşenden geliyor
- Yeni: **Genel Bakış** ekranı da aynı tasarıma alındı — özet şeridi kart diline uydu, araç kartları 2+3 düzeninde tam genişlikte
- Düzeltme: Fırsatlar ekranındaki kategori ve marka filtrelerinin yanındaki sayı **kaçırılan tıklamayı** gösteriyordu, ürün sayısı sanılıyordu. Artık her filtrede sayı **ürün adedi**; kaçırılan tıklama bilgisi üzerine gelince çıkıyor
- Düzeltme: Fırsatlar özet satırı iki farklı kümeden sayı okuyordu ("51 fırsat · 24 tıklama"); filtre etkinken artık ikisi de aynı kümeden ve toplam ayrıca yazıyor
- Düzeltme: Fırsatlar ekranında sayfanın içinde iki ayrı kaydırma çubuğu daha vardı — tablonun kendi dikey çubuğu ve "Google'da görünmeyenler" listesinin çubuğu. İkisi de kaldırıldı; kaydırma yalnızca sayfada
- Düzeltme: geniş tablo dar pencerede gereksiz yatay kaydırma açıyordu; sütun genişlikleri başlık içeriğine göre hesaplanıyor

## v0.8.3
- Yeni: feed değişikliği uyarısında **"Neler değişti?"** — onayladığınız hâl ile şu anki feed verisi yan yana gösteriliyor
- Ad ve açıklama için eski/yeni metin, görseller için çıkan ve gelen küçük resimler; kaç karakterden kaça gittiği de yazıyor
- Karşılaştırma son senkrona değil **onay anınıza** göre yapılıyor: arada iki değişiklik olduysa ikisini de görürsünüz
- Uygulamayı bu sürümden önce tamamladığınız ürünlerde önceki değerler kayıtlı olmadığı için yalnızca değişen alan adı görünür; bundan sonraki değişikliklerde karşılaştırma tam çalışır
- Yeni: hedef kelime **"Getir"** artık teknik tablo verisini de getiriyor — IdeaSoft'un "Teknik Özellikler" sekmesindeki veri XML feed'de gelmiyordu, uygulama bu veriyi ilk kez görüyor
- Gelen tablo düz metne çevrilip teknik tablo kaynağına yazılıyor; oradan **"Yapılandır"** ile düzenli tabloya dönüştürebilirsiniz
- Kaynak alanınız doluysa üzerine yazılmaz — ne yapıldığı (getirildi / korundu / IdeaSoft'ta yok) her seferinde açıkça bildirilir
- Hedef kelime satırındaki "iki kart da bu kelimeyi kullanır" açıklaması kaldırıldı
- Düzeltme: uyarı şeridinin üst boşluğu yoktu, başlığa yapışık duruyordu

## v0.8.2
- Yeni: **feed değişikliği uyarısı** — tedarikçi bir ürünün adını veya açıklamasını değiştirdiğinde, tamamladığınız ürün "Değişti" olarak işaretlenir
- Uyarı hangi alanların değiştiğini yazar; içerik hâlâ doğruysa tek tıkla "İçerik hâlâ doğru" diyip bayrağı kaldırabilirsiniz
- Ürün listesine "Feed değişti" filtresi eklendi — yalnızca değişiklik varken görünür
- Yalnızca gerçek içerik değişiklikleri sayılır: stok hareketi veya biçim/satır sonu farkı uyarı üretmez
- Yeni: her ürün için **Schema.org (JSON-LD)** kartı — ürünü arama motorlarına ve yapay zekâ araçlarına yapılandırılmış veri olarak anlatan kod, tek tıkla kopyalanır
- Teknik özellik tablonuz da bu koda giriyor: mağaza yazılımının kendi çıktısında ürün özellikleri yok, asıl kazanç burada
- Kod yeni içerik üretmez — mevcut ad, marka, kategori, görseller ve teknik tablodan derlenir
- Fiyat ve stok bilinçle dışarıda: mağazanız bunları sayfada zaten canlı basıyor, kopyalanan koda yazılsa bir gün sonra yanlış olurdu

## v0.8.0
- Yeni: **ilk kurulum sihirbazı** — feed adresi, Gemini anahtarı ve isteğe bağlı entegrasyonlar adım adım, her adımda "test et" ile
- Gemini anahtarınız yoksa o adımı atlayabilirsiniz; nereden alacağınız ekranda yazıyor
- Sihirbazı istediğiniz zaman Ayarlar'dan tekrar çalıştırabilirsiniz
- Düzeltme: feed adresi girilmemişken uygulama artık örnek bir mağazanın feed'ine düşmüyor — kendi adresinizi girmeden senkron yapılmıyor

## v0.7.2
- Yeni: AI Asistanı sohbetleri artık kaydediliyor — uygulamayı kapatıp açtığınızda geçmiş sohbetlerinize dönebilirsiniz
- Yeni: geçmiş sohbetler tek tek veya toplu olarak silinebiliyor; silme öncesi onay isteniyor
- Düzeltme: canonical hedefi araması artık yalnızca **satıştaki** ürünleri listeliyor — daha önce satıştan kalkmış ürünler de çıkıyordu ve ölü bir sayfa başka bir ölü sayfaya yönlendirilebiliyordu
- Düzeltme: Yükselmeye yakın, Yarışan sayfalar, Düşüşte olanlar ve Satışta olmayanlar ekranlarına doğrudan girildiğinde analiz verisi görünmüyordu

## v0.7.1
- Düzeltme: kenar çubuğunda asistan sekmesi "AI Asistanı" olarak kısaldı — uzun ad iki satıra kırılıp menü hizasını bozuyordu

## v0.7.0
- Yeni: her SEO aracı artık kendi ekranında — Fırsatlar, Yükselmeye yakın, Yarışan sayfalar, Düşüşte olanlar, Satışta olmayanlar
- Yeni: "Genel Bakış" ekranı — analizi buradan çalıştırın, hangi araçta ne kadar kayıp olduğunu tek bakışta görün
- Yeni: kenar çubuğu gruplandı (Katalog · SEO Araçları · Asistan · Sistem); tek uzun kaydırma yerine her iş kendi yerinde
- Yeni: Yapay Zekâ Asistanı — bulunduğunuz ekranın verisini konuşarak sorgulayın, yanıt yazılırken akar
- Asistan yalnızca ekrandaki veriye bakar; veride olmayan bir şey sorulursa bilmediğini söyler ve hiçbir değişiklik yapmaz

## v0.6.5
- Düzeltme: canonical ayarlamak için artık katalog senkronu beklemeniz gerekmiyor — uygulama ilgili ürünü saniyeler içinde buluyor
- Yeni: yapay zekâ uygun halef bulamadığında hedefi kendiniz arayıp seçebilirsiniz; öneri geldiğinde de onay ekranından değiştirebilirsiniz
- Onay ekranı artık hedef ürünün adını da gösteriyor; hedef mağazanızda bulunamazsa yazma adımına geçilmiyor

## v0.6.4
- Yeni: satıştan kalkmış bir sayfanın canonical'ını, halef ürüne doğrudan uygulamadan yazabilirsiniz
- Yazma öncesi onay ekranı "şu an" ve "olacak" değerini yan yana gösterir; toplu işlem yoktur, her satır tek tek onaylanır
- Onay ekranı bunun bir 301 yönlendirme olmadığını açıkça belirtir — ziyaretçi yine eski sayfaya düşer, yalnızca Google'a asıl sayfa sinyali gider
- "Katalogla eşleştir" ile mağazanızın tüm ürün listesi çekilir; feed dışında kalan ürünler de artık eşleştirilebilir

## v0.6.3
- Yeni: "Düşüşte olanlar" — önceki döneme göre trafik veya sıra kaybeden ürünleri gösterir
- Tıklama ve konumun önce/sonra değerleri yan yana; nerede ne kadar kaybettiğiniz tek bakışta görünür

## v0.6.2
- "SEO Araştır" panelindeki anahtar kelime zorluğu düzeltildi: veri gelmediğinde 0 (yani "çok kolay") görünüyordu, artık veri yoksa hiç gösterilmiyor

## v0.6.1
- Satışta olmayan sayfalar için "Halef öner": güncel neslin hangisi olduğunu yapay zekâ önerir
- Uygun bir halef yoksa bunu açıkça söyler — yanlış yönlendirme önerilmez
- Öneri tek tek alınır, en çok trafik alan sayfalardan başlayın

## v0.6.0
- Yeni: "Yükselmeye yakın sorgular" — hangi aramada kaçıncı sırada olduğunuzu gösterir, o arama doğrudan hedef kelime adayıdır
- Yeni: "Birbiriyle yarışan sayfalar" — aynı aramada çakışan kendi ürünlerinizi bulur
- Fırsatlar ekranını yenilediğinizde bu bölümler dolar

## v0.5.9
- Fırsatlar ekranının boş açılmasına yol açan hata giderildi
- Yeni bölümleri görmek için Fırsatlar ekranında "Yenile" deyip analizi bir kez çalıştırın

## v0.5.8
- Yeni bölüm: satışta olmayan ama Google'dan trafik alan sayfalar — ürün trafiğinizin büyük kısmı buraya gidiyor olabilir
- Fırsat listesinde artık her ürünün SEO durumu görünüyor: hiç dokunulmamış mı, çalışılmış ama sonuç alınamamış mı
- Kategori ve marka kesitleri: kaybın nerede toplandığını gösterir, tıklayınca listeyi filtreler
- Fırsatları iş durumuna ve sebebe göre filtreleyebilirsiniz

## v0.5.7
- Meta ve açıklama için sürüm geçmişi: yeniden üretmeden önceki hâl saklanıyor, beğenmezseniz geri yükleyebilirsiniz
- Geri yüklerken mevcut hâl de saklanıyor — geri yükleme de geri alınabilir
- Her sürümün hangi modelle üretildiği listede görünüyor

## v0.5.6
- Yeni "Fırsatlar" sayfası: Google Search Console verisiyle hangi ürüne öncelik vermeniz gerektiğini sıralar
- Her ürün için kaç tıklama kaçırdığınız ve nedeni gösteriliyor — ikinci sayfada mı, meta mı çekmiyor
- Google'da hiç görünmeyen ürünler ayrı listeleniyor
- Bu ekran artık her sürümde o sürümün gerçek yeniliklerini gösteriyor

## v0.5.5
- Üretimi yapan yapay zekâ modeli artık kart başlığında görünüyor
- Kart düzeni düzeltildi: model bilgisi butonların hizasını bozmuyor

## v0.5.4
- Model listesi güncellendi ve günlük kullanım limitlerine göre sıralandı — bir model dolduğunda
  üretim kesintisiz devam ediyor
- Hangi içeriğin hangi modelle üretildiği kaydediliyor

## v0.5.3
- Üretimi tamamen durduran hata giderildi: kullanımdan kaldırılan bir model artık sıradakini engellemiyor

## v0.5.2
- Butonların üzerine gelince açıklama baloncuğu çıkıyor
- Açıklama kartındaki buton hizası düzeltildi

## v0.5.1
- Otomatik güncelleme altyapısı tamamlandı
