# Ekip pilotu

Sistem → Ekip oturum ve çalışma alanı yönetimini üstlenir. Ortak müşteri ve teklif kayıtları **Kişiler** ve **Teklifler** ekranlarından yönetilir. Gönderilmiş tekliflerin ayrıntılı sürümleri Teklifler ekranındaki **Gönderim geçmişi** düğmesiyle açılır.

1. Ayrı bir Supabase test projesine `migrations/` klasöründeki dosyaları sırasıyla uygulayın.
2. Supabase Auth panelinde iki test hesabı oluşturun. SQL Editor üzerinden `workspaces` tablosuna bir çalışma alanı, `workspace_members` tablosuna iki hesabın Auth UUID'si ile üyelik ekleyin. Ortak bağlantı ayarlarını yönetecek hesaba `owner`, ikinci hesaba `editor` rolü verin.
3. Her iki uygulama penceresinde açılıştaki giriş formunda ilgili hesabın e-posta adresini ve parolasını kullanın. Uygulama, yapılandırılmış Supabase projesine bağlanır.
4. İlk oturumda **Kişiler** ekranından bir müşteri ve **Teklifler** ekranından ona bağlı bir teklif taslağı ekleyin. İkinci oturumda kayıtlar ekran yenilemeden görünmeli. İki oturumda aynı kaydı düzenlemeye açın ve sırayla kaydedin. İkinci kayıt isteği güncel kaydı yeniden seçmenizi istemeli.
5. İkinci hesabı `viewer` yapıp yeniden oturum açın. Kayıtları görebilmeli ve düzenleme kontrolleri kaldırılmalı. Başka çalışma alanındaki bir hesap kayıtları görememeli.

Ekip oturumu Windows'ta kullanıcı hesabına bağlı şifreli depoda, macOS'ta Anahtar Zinciri'nde korunur. İlk girişten sonra uygulama açılışta oturumu geri yükler. Oturumu kapatmak kayıtlı oturumu da temizler. Ortak teklif ekranında satırları kaydedin, teklifi tekrar açın ve durumunu değiştirin. Gönderildi işareti teklifin kayıtlı hâlini sürüm geçmişine ekler.

Sürüm geçmişi çalışma alanının üyelerine salt okunur açılır. Daha önce indirilen geçmiş, bağlantı kesilirse o hesap ve çalışma alanının SQLite önbelleğinden gösterilir. Teklifin güncel durumu ve gönderildiği andaki sürüm ayrı ayrı incelenebilir.

`tests/team_pilot.sql` erişim kurallarını ve çakışma kontrolünü, `tests/team_quote_workflow.sql` teklif durumlarını ve sürüm geçmişini doğrular. Geçici test kayıtları işlem sonunda geri alınır.

İki SQLite veritabanını **Ayarlar → Yedekleme → Supabase’e Aktar** üzerinden iki ayrı kaynak adıyla aktarabilirsiniz. Önizleme kayıt sayılarını ve olası eşleşmeleri gösterir. Müşteri eşleşmeleri ayrı kayıt olarak korunur. Çakışan teklif numarasına ek gelir. Aktarım tek işlemde yürütülür ve aynı yedek tekrar kayıt eklemez. Var olan kaynak adı farklı içerik için yeniden kullanılamaz. Bu akış müşteri ve teklif tablolarıyla sınırlıdır.

## Ekip yönetimi

Sistem → Ekip ekranındaki **Ekip üyeleri** kartı çalışma alanının üyelerini ve yetkilerini listeler. Ekranda **Yönetici** olarak gösterilen rol `owner` rolüdür; **Düzenleyici** `editor`, **Görüntüleyici** `viewer`. Bütün üyeler ad ve yetkileri görür; e-posta ve son giriş zamanı yalnızca yöneticiye gösterilir.

Yönetici **Üye ekle** ile ad, e-posta, yetki ve geçici parola girer. Hesap yoksa `team-members` Edge işlevi hesabı geçici parolayla açar ve ekibe ekler; kişi ilk girişte parolasını değiştirmeye yönlendirilir. Bu e-postayla zaten bir hesap varsa parolasına dokunulmaz, yalnızca ekibe eklenir. Üyelik yazılamazsa yeni açılan hesap silinir. Yönetici yetkileri değiştirebilir ve üyeyi ekipten çıkarabilir; çalışma alanında en az bir yönetici kalmalıdır. Ekipten çıkarılan hesabın geçmiş mesajları ve kayıtları korunur, erişimi kalkar.

Kurulum:

1. `migrations/20261218003500_team_member_admin.sql` dosyasını SQL Editor'da uygulayın.
2. `functions/team-members` işlevini yayımlayın (`supabase functions deploy team-members`). İşlev çağıranın oturumunu ve yöneticiliğini kendisi doğrular; proje sunucu anahtarını Supabase'in sağladığı ortam değişkenlerinden okur, ayrıca sır tanımlamak gerekmez.
3. Parola değiştirme Supabase Auth'un kendi işleviyle yapılır; uygulama mevcut parolayı da gönderir, Supabase bunu yalnızca projede mevcut parola zorunluluğu açıksa denetler. Auth ayarlarındaki **Secure password change** açıksa yakın zamanda giriş yapmamış kullanıcıdan e-postayla yeniden doğrulama istenir; uygulama bu adımı desteklemez ve kullanıcıya yöneticisine başvurmasını söyler.

`tests/teamMemberAdmin.test.mjs` (PGlite ile) listeleme görünürlüğünü, yetki değişikliğini, son yönetici korumasını ve üyelikten çıkarmayı; `functions/team-members/handler.test.ts` hesap açma, var olan hesabı ekleme, yetkisiz istek ve geri alma akışlarını sınar.

## Ekip paneli ve birebir mesajlaşma

`20261124002500_team_direct_messages.sql`, çalışma alanı üye listesini, özel Presence kanallarını ve kalıcı mesaj kaydını kurar. Çalışma alanı üyeleri sadece kendi Presence durumlarını yayımlayabilir. Mesaj tablosunun okuma kuralı her satırı ilgili çalışma alanının güncel üyesi olan gönderen ve alıcıya açar. Gönderim işlevi göndereni oturumdan alır ve aynı işlem kimliğiyle gelen tekrarları tek mesaj olarak kaydeder.

Oturum açıkken üst çubuktaki **Ekip** düğmesi paneli açar. Bir üye seçildiğinde sunucudaki geçmiş yüklenir. Bağlantı kesildiğinde doğrulanamayan üye durumları **Durum bilinmiyor** olarak gösterilir. Açık konuşma ve gönderilmemiş taslak uygulama belleğinde kalır. Mesaj kaydı için bağlantı gerekir.

`tests/team_direct_messages.sql`, katılımcı erişimini ve Presence yetkilerini geçici test verileriyle doğrular. `node --test tests/teamChat.test.mjs` ise istemcide durum değişimini, tekrar gönderimi, bağlantı kaybını ve hesap ayrımını sınar. Pilot geçişinden sonra üç test hesabıyla doğrulayın. İlk iki hesap arasında gönderilen mesajın iki açık pencerede anında görünmesini, uygulama yeniden açıldığında geçmişten yüklenmesini ve aynı çalışma alanındaki üçüncü hesabın mesajı görememesini kontrol edin.

24 Kasım 2026'da pilot geçişi uygulandı. Mesaj tablosunun satır düzeyi güvenliği, Realtime yayını ve anonim erişimin kapalı olduğu doğrulandı. Windows test penceresinde iki ekip üyesi listelendi, Presence durumları gösterildi ve seçilen üyenin konuşma geçmişi açıldı. Kullanıcı 25 Kasım'da iki cihazla ekip mesajı bildirimlerini doğruladı.

### İletildi ve okundu işaretleri

`20261218003600_team_direct_message_receipts.sql` mesajlara `delivered_at` ve `read_at` ekler. Alıcının uygulaması mesajı aldığında (açılışta o ana kadar gelenler ve canlı gelenler) iletildi, konuşma panelde açık, en altta ve pencere odaktayken okundu olarak işaretlenir. Yalnızca alıcı kendisine gelen mesajları `team_mark_direct_messages` işleviyle işaretleyebilir; zamanlar bir kez yazılır. Gönderen, değişikliği Realtime güncellemesiyle görür: tek tik gönderildi, çift gri tik iletildi, çift mavi tik okundu. İşaretin üstüne gelince zamanlar görünür.

Göç uygulanmadan önce uygulama işaret göndermeyi sessizce bırakır, sohbet eskisi gibi çalışır. Göçten önce gönderilen mesajlar alıcı konuşmayı açtığında okundu olur. `tests/teamChatReceipts.test.mjs` (PGlite ile) yetkileri ve sınırları, `tests/teamChat.test.mjs` istemcideki bildirimleri sınar.

## Ana veritabanı ve çevrimdışı çalışma

Supabase, ekip kayıtlarının ana kaynağı olacak. Kapsam mevcut Kişiler ve Teklifler ekranlarının yanı sıra ürün kataloğu, SEO taslakları ve geçmişi, mağaza sayfaları, GSC ölçümleri ve iş kuyruğunu içeriyor. Merkezi bağlantı ayarları çalışma alanına bağlanacak. IdeaSoft, Gemini ve GSC kimlik bilgileri sunucu tarafındaki Supabase Secrets veya Vault'ta saklanacak. Masaüstü uygulaması entegrasyon komutlarını kullanacak.

Kişiler ekranı son alınan listeyi ve açılmış kişi ayrıntılarını proje, hesap ve çalışma alanı bazında ayrı bir `team-cache.sqlite3` dosyasında saklar. Ekip oturumu ve çalışma alanı çevrimiçi açıldığında Kişiler ve Teklifler listeleri arka planda önbelleğe alınır. Kişi oluşturma ve düzenleme işlemleri benzersiz işlem kimliği ve sunucu sürümüyle SQLite kuyruğuna kaydedilir. Bağlantı 12 saniye arayla ve ağ durumu değiştiğinde denetlenir. Supabase yeniden erişilebilir olduğunda uygulama bekleyen işlemleri otomatik gönderir ve açık ekip listesini yeniler. Sunucuda daha yeni bir sürüm varsa iki değer korunur ve karşılaştırılabilir.

Pilot projede `20261118000400_team_contact_sync.sql` uygulanmıştır. Tekrar gönderim ve sürüm çatışması `tests/team_contact_sync.sql` ile kontrol edilir. Masaüstünde doğrulamak için Kişiler listesini çevrimiçi açın, ağ bağlantısı kesildiğinde bir test kişisini kaydedip uygulamayı yeniden başlatın ve bağlantıyı geri getirdikten sonra kaydın diğer oturuma tek kez yansıdığını kontrol edin.

25 Kasım’da `20261125002900_team_contact_event_sync.sql` pilotta uygulandı. Güncel geliştirme sürümünde **Temas ekle** işlemi notu, özgün temas saatini ve sonraki adımı SQLite kuyruğuna alır. Bağlantı dönünce işlem kimliği korunarak gönderilir. `tests/team_contact_event_sync.sql` pilotta tekrar gönderimi, rol ayrımını, sürüm çakışmasını ve önceki işlevleri geçici kayıtlarla doğruladı. Kullanıcı, bağlantı dönünce çevrimdışı temas notunun ikinci cihazda otomatik göründüğünü doğruladı.

`20261125003000_team_contact_action_sync.sql` aynı kuyruğa etiket, ürün bağlantısı ve arşiv işlemlerini ekledi. Kişi kartındaki ürün seçici, çevrimdışı kullanımda daha önce indirilen ortak kataloğu kullanır. Ürün bağlantıları kişi sürümüyle birlikte saklanır. `tests/team_contact_action_sync.sql` geçici verilerle pilotta doğrulandı. Kullanıcı 25 Kasım'da çevrimdışı kişi işlemlerini iki cihazla doğruladı.

`20261118000500_team_quote_sync.sql` pilot projede kuruludur. Ekip oturumuyla açılan Teklifler ekranı çalışma alanındaki teklifleri okur ve son alınan listeyi SQLite'a kaydeder. Taslak başlığı, müşteri ve satır değişiklikleri yerel kuyruğa yazılır. İşlev taslağı ve kalemleri tek işlemde kaydeder, tekrar gönderimde aynı sürümü döndürür ve çakışmada sunucudaki sürümü korur. `tests/team_quote_sync.sql` tekrar gönderimi, sürüm çatışmasını ve salt okunur üye yetkisini doğrular.

Teklif durumu için bağlantı ve eşitlenmiş bir taslak gerekir. Merkezi teklif silme henüz desteklenmez. Ekip tekliflerinde ürün arama ve katalog fiyatları ortak katalogdan, bağlantı kesilirse son indirilen katalog sürümünden alınır. Yeni belge cihazdaki firma adı ve dipnot ayarlarını kullanır. Çevrimdışı çalışmadan önce merkezi Teklifler ekranını çevrimiçi bir kez açarak kayıtları ve düzenleme yetkisini alın. Masaüstü doğrulamasında çevrimdışı bir taslak oluşturup kalem ekleyin, uygulamayı yeniden başlatın ve bağlantıyı geri getirdikten sonra taslağın ikinci oturumda tek kez göründüğünü kontrol edin.

`tests/team_backup_import.sql` iki sentetik kaynağı, ilişkileri, teklif geçmişini ve hatalı bir yedeğin geri alınmasını doğrular.

## KOBİ Destek satış alanı

`20261211003300_team_sales_details.sql` kişi profili, teklif kaynağı/segmenti ve özgün kayıt anlık görüntüleri için migration’dır; pilot projede 18 Aralık 2026’da kuruldu. Teklifteki ödeme türü (`sales_context.payment`) ve cari karttaki ödeme tercihi (`sales_profile.payment_preference`) de bu sütunlarda saklanır; sütunlar yoksa uygulama bu alanları gizler. Geçmiş fiyat, adet, kârlılık ve tarih bilgileri düzenlenebilir alanlardan ayrı saklanır. Maliyet, KDV, para birimi veya kapanış tarihi kaynakta belirsizse aktarım bunları tahmin etmez. Aktarım ve mutabakat ayrı iş kapsamındadır.

Satış için ayrı bir çalışma alanı kullanılır. Müşteri ve teklif için okuma yetkisi bulunan üyeler `viewer`, iki modülde bütün işlem izinleri bulunan üyeler değerlendirme sonrası `editor` olabilir. Çalışma alanı sahipliği ayrıca atanır. Karma yetkiler incelenir. Sadece dashboard okuyan kullanıcı satış alanına üye edilmez. Mevcut rol politikaları yeni çalışma alanında geçerlidir. `tests/team_sales_details.sql` alanların eşitlenmesini, eski istemciyle korunmasını ve çalışma alanları arasındaki RLS/RPC sınırını sentetik kayıtlarla sınar.

### KOBİ Destek teklif raporu ve aktarım provası

Kaynak teklif tutarı ve kalem kârlılığı kalemin tarihinden, sipariş net kârlılığı ise teklif tarihinden ve eski durum 20’den hesaplanır. Geçen ayın son gününü gece yarısında kesen kaynak sorgusu `legacyMonthEnd` seçeneğiyle karşılaştırılır. Hedefin kazanılan teklif toplamı KDV dahildir. Kaynakta eksik olan maliyet ve olay tarihleri üretilmez. Prova USD ve %20 örnek KDV kullanır. Gerçek para birimi, vergi ve tarih anlamları canlı geçişten önce doğrulanmalıdır.

Gün sonu görünümü o günün aktif teklif ve aktif kalemlerini gösterir. Önizleme e-posta göndermez. Geçişte eski rapor zamanlaması devreden çıkmadan hedefte gönderim açılmaz.

`20261211003400_team_kobidestek_rehearsal.sql` çalışma alanı sahibini doğrular ve kaynağın ham görüntüsünü korur. Tekrar aktarımında çift kayıt oluşturmaz. Son fark aktarımı aynı kimlikleri kullanır ve hedefte düzenlenen kayıtta işlemi geri alır. Eşleşmeyen kalemler ham görüntüde kalır. Bu migration yalnızca izole PostgreSQL ortamında sınandı.

`KOBI_TEST_PGLITE_PATH` değişkenini yerel PGlite `dist/index.js` dosyasına ayarlayın. `node --test tests/kobidestekReconciliation.test.mjs` testleri, `node scripts/kobidestek-rehearsal.mjs` ise sentetik prova ekranını çalıştırır. Ekran `http://127.0.0.1:1428/kobidestek-rehearsal.html` adresinden açılır. Yerel veritabanı süreç belleğindedir.

### İki aşamalı geri dönüş provası

`node --test tests/kobidestekRollback.test.mjs` müşteri öncesi, müşteri sonrası ve teklif sonrası yedekleri ayrı PGlite örneklerinde geri yükler. Hedefli geri dönüş önce teklif kalemlerini ve teklifleri, sonra gerekirse müşteri aşamasını geri alır. Her aşamanın kayıt kimlikleri ve veritabanı durumu karşılaştırılır. Sonradan değiştirilen kalem veya müşteriye eklenen ilişki geri dönüşü atomik olarak durdurur. Prova sentetik verilerle ve bellek içi veritabanında çalışır.

## Ürün kataloğu

`20261118000600_team_catalog.sql` çalışma alanına göre ortak ürün kataloğu, katalog sürümü ve ayrı ürün SEO kayıtlarını tanımlar. Tam feed'i yalnızca sunucu işi yayımlar. Ekip üyeleri kendi çalışma alanının kayıtlarını okuyabilir. Sürüm uyuşmazlığı eski feed'in güncel kataloğu değiştirmesini engeller. Feed'den düşen SKU pasife alınır ve yeniden geldiğinde SEO kaydı korunur. Sunucu işi feed'i tam olarak alıp doğruladıktan sonra yayımlar.

Sunucu için `team_catalog_sync` komutu mevcut IdeaSoft ayrıştırıcısını kullanır. Önizleme ürün sayısını doğrular ve Supabase'e yazmaz. Sunucu ortamında `CATALOG_FEED_URL` ve pozitif bir `CATALOG_MIN_PRODUCTS` değeri tanımlayın. Alt sınırı bilinen sağlıklı katalog boyutuna göre belirleyin. Eksik ad/SKU, yinelenen SKU veya alt sınırın altında kalan bir feed yayımlanmaz.

```sh
cargo run --manifest-path src-tauri/Cargo.toml -p seo-core --bin team_catalog_sync
```

Yayın için migration pilot projede kurulduktan sonra sunucuda `CATALOG_SUPABASE_URL`, `CATALOG_WORKSPACE_ID` ve sunucu sır deposunda `CATALOG_SUPABASE_SECRET_KEY` tanımlanır. Komuta `-- --apply` eklenir. `sb_secret_` anahtarı yalnızca sunucu işinde kullanılır. Komut, feed'i indirmeden önce katalog sürümünü alır. Yayın sırasında sürüm değişmişse işlem reddedilir. [Supabase API anahtarları](https://supabase.com/docs/guides/getting-started/api-keys)

`.github/workflows/catalog-sync.yml` varsayılan dalda altı saatte bir çalışabilir.
GitHub'da `catalog-sync` ortamını `main` dalıyla sınırlandırın. `verify` seçeneği
katalog aracının testlerini çalıştırır. `preview`, `CATALOG_FEED_URL` ortam sırrını ve
`CATALOG_MIN_PRODUCTS` ortam değişkenini kullanır, ürünleri yalnızca doğrular.

GitHub'dan yayın için `team-catalog-publisher` Edge Function'ını yayımlayın. Geçit
JWT kontrolü kapalıyken işlev, her istekte 32 rastgele bayttan oluşturulmuş 64
karakterli onaltılık `TEAM_CATALOG_PUBLISHER_TOKEN` sırrını doğrular. Hedef
`TEAM_CATALOG_WORKSPACE_ID` ile Supabase tarafında belirlenir. Aynı asgari ürün
sayısını `TEAM_CATALOG_MIN_PRODUCTS` ile her iki ortamda uygulayın. GitHub ortam
sırlarına aynı belirteci `CATALOG_PUBLISHER_TOKEN` adıyla kaydedin. Ortam
değişkenlerinde `CATALOG_SUPABASE_URL` ve `CATALOG_SUPABASE_PUBLISHABLE_KEY` değerlerini
tanımlayın. Proje genelindeki sunucu anahtarı Edge Function içinde kullanılır.

`publish` seçeneği ortak katalog sürümünü artırır. İlk yayını doğruladıktan sonra
depo değişkeni `CATALOG_PUBLISH_ENABLED` değerini `true` yaparak zamanlanmış yayını
etkinleştirin. [GitHub ortamları](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)

Pilot projeye migration uygulandı ve ilk sürümde 149 etkin SKU yayımlandı. Mevcut Ürünler ekranı etkin ürünleri ortak katalogdan veya son indirilen çalışma alanı kopyasından gösterir. Eşleşen SKU'larda cihazdaki taslak ve çalışma durumları kullanılmaya devam eder. Yalnızca ortak katalogda bulunan ürünler için temel bilgiler okunabilir. Cihazdaki ürün ve taslak satırlarına katalog okuması sırasında yazılmaz.

**Ayarlar → Yedekleme → SEO yedeğini karşılaştır** bu cihazdaki SEO çalışmaları ile ikinci cihazdan alınan SQLite yedeğini SKU bazında karşılaştırır. Tek kaynaktaki, eşleşen ve farklı kayıtlar ayrılır. Farklı SEO alanları ve geçmişleri yan yana gösterilir. Karşılaştırma salt okunurdur. Düzenleme yetkisi bulunan üye hedef çalışma alanını kontrol edip **Supabase’te hazırla** düğmesine bastığında önizlenen iki kaynak ayrı ayrı saklanır. Kayıtlar katalogda henüz olmayan SKU'ları da içerir. Aynı hesap, çalışma alanı ve içerikle yeniden deneme aynı aktarımı kullanır.

`20261118000700_team_seo_import_stage.sql` ve `20261118000800_team_seo_import_apply.sql` pilot projede kuruludur. **Hazırlananları incele** ekranı iki kaynak ile varsa güncel ortak taslağı aynı SKU için gösterir. Yetkili üye kaynağı seçip **Ortak taslağa uygula** düğmesine basar. Uygulama sırasında ortak sürüm değişmişse yeniden inceleme gerekir. Önceki ortak taslak ve iki kaynak saklanır. Ürünler ekranının ortak SEO taslaklarına geçişi ve zamanlanmış feed yayını sıradadır.
## IdeaSoft otomatik token yenileme (OAuth)

IdeaSoft erişim token'ı 24 saat geçerlidir. Yönetici **Ayarlar → Mağaza → IdeaSoft → Otomatik token yenileme** bölümünden bir kez yetki verdiğinde token elle girilmeden yenilenir ([IdeaSoft kimlik doğrulama belgesi](https://ideasoft.dev/tr/getting-started/authentication)). Yenileme token'ı 2 ay geçerlidir ve her yenilemede değişir; uygulama 2 ay hiç kullanılmazsa yeniden yetki gerekir.

Akış: yönetici IdeaSoft panelinde bir API kaydı açar ve Redirect URL olarak `https://<proje>.supabase.co/functions/v1/team-ideasoft-oauth` adresini yazar (uygulama bu adresi gösterir). Client ID ve Client Secret uygulamaya girilir; `team-ideasoft-oauth` işlevi tek kullanımlık bir `state` üretip IdeaSoft yetki sayfasını açtırır. Onaydan sonra IdeaSoft tarayıcıyı aynı işleve yönlendirir; yetki kodu yalnızca 30 saniye geçerli olduğu için işlev kodu hemen token'a çevirir. Client Secret ve yenileme token'ı Vault'ta, erişim token'ı mevcut `team_private.ideasoft_tokens` kaydında durur. `team-ideasoft` işlevi her istekten önce token'ın bitmesine 5 dakikadan az kaldıysa yeniler; aynı anda tek yenileme yapılır.

Kurulum:

1. `migrations/20261218003700_team_ideasoft_oauth.sql` dosyasını uygulayın.
2. `functions/team-ideasoft-oauth` işlevini **JWT doğrulaması kapalı** yayımlayın (`supabase functions deploy team-ideasoft-oauth --no-verify-jwt`; panelde "Verify JWT" kapalı). IdeaSoft'un tarayıcı yönlendirmesi oturum başlığı taşımaz; işlev POST isteklerinde oturumu ve rolü kendisi doğrular, GET yalnızca bir yöneticinin başlattığı `state` ile çalışır.
3. `functions/team-ideasoft` işlevini güncel `handler.ts` ile yeniden yayımlayın (yenileme adımı burada).
4. Mağaza adresi `TEAM_IDEASOFT_<ÇALIŞMA_ALANI_UUID>` secret'ındaki `origin` alanından okunur; önceden tanımlı olmalıdır.

Uygulamada elle token alanı artık yok: Ayarlar ve kurulum sihirbazı yalnızca bu bağlantıyı gösterir. Ekip çalışma alanında IdeaSoft'a giden bütün işlemler (ürün, sayfa, envanter ve EOL katalog eşleştirmesi — `catalog` işlemi) ortak bağlantıdan geçer. Sunucudaki `rotate_token` işlemi API düzeyinde durur ama arayüzden çağrılmaz.

`tests/teamIdeasoftOauthDb.test.mjs` (PGlite ve Vault taklidiyle) saklama, tek kullanımlık state ve yenileme hakkını; `functions/team-ideasoft-oauth/handler.test.ts` başlatma ve geri dönüşü; `functions/team-ideasoft/handler.test.ts` yenileme adımını sınar. Gerçek IdeaSoft mağazasıyla uçtan uca deneme yapılmadı.

## Ortak IdeaSoft bağlantısı — geliştirme durumu

`functions/team-ideasoft` sunucudaki çalışma alanı anahtarıyla bağlantı testi, SKU çözümleme,
ürün SEO bilgileri ve kategori/marka/blog sayfalama okumalarını sağlar. Yalnızca doğrulanan
owner/editor üyeler kullanabilir. İstemci hedef URL veya anahtar belirleyemez. Yönlendirmeler
izlenmez, upstream hata gövdeleri ve anahtarlar istemciye dönmez.

Sunucu secret adı `TEAM_IDEASOFT_<ÇALIŞMA_ALANI_UUID>` biçimindedir. UUID büyük harfle,
tireler alt çizgi olarak yazılır. Değer HTTPS mağaza kökünü belirleyen `origin` alanını ve
isteğe bağlı ilk `token` değerini içeren JSON'dur. Edge işlevi güncel token’ı önce Supabase
Vault’tan okur. Edge Secrets’taki ilk token, Vault kaydı oluşana kadar kullanılır.

Ayarlar → IdeaSoft bağlantısı altında **Ortak çalışma alanı** ekip işlemlerinde kullanılan
bağlantıyı gösterir. Çalışma alanı sahibi **Bu cihaz** bölümüne HTTPS mağaza adresi ile
yeni token’ı girer ve **Cihaz bağlantısını test et** düğmesine basar. Uygulama bu iki ayarı
yerel feed adresinden bağımsız doğrular ve başarılı testten sonra kaydeder.
Edge işlevi aynı mağazada salt okunur bir
istekle doğruladığı token’ı Vault’a yazar. Yenileme sırasında başka bir değişiklik olmuşsa
istemci yeniden test isteği gösterir. Token alanını düzenlemeden yapılan bir test geçerli
ortak token’ı korur ve süresi dolmuş token’ı cihazdaki doğrulanmış değerle kurtarabilir.
`20261120002000_team_ideasoft_token.sql` geçişi güncel `team-ideasoft` işlevinden önce
uygulanır. Vault okuma ve yazma işlevleri yalnızca `service_role` tarafından çalıştırılır.
Geçiş ve güncel Edge işlevi pilotta kuruldu. Pilot SQL testi, sentetik anahtarlarla
yazma, geri alma, rol ayrımı ve sürüm çakışmasını doğruladı.
Pilot sahibi **Cihaz bağlantısını test et** akışıyla mevcut token’ı Vault’a kaydetti.
Ortak bağlantı testi ve bir ürünün mağaza önizlemesi başarıyla tamamlandı.
Eksik kurulum, süresi dolmuş mağaza anahtarı, çevrimdışı durum ve üye yetkisi ayrı açıklanır.
Test uygulamasından merkezi envanter yenilemesi 575 kayıtla tamamlandı. Supabase'de 58 kategori,
265 marka, 252 blog kaydı ve bir kategori taslağı doğrulandı. Envanter, tamamı okunduktan
sonra tek işlemde birleştirilir. Bağlantı kesilirse veri SQLite kuyruğunda kalır.

Ürünler'deki **Getir** ortak IdeaSoft işlemini çağırır ve sonucu ortak SEO taslağının kuyruğuna
alır. Dolu teknik kaynak metni korunur. Pilotta **Gönder** akışı yönetici
ve düzenleyicilere güncel mağaza değerlerini önizletir ve onaylanan SEO alanlarını yazar.
`20261120001700_team_ideasoft_push_receipt.sql`, yeni Edge sürümünden önce uygulanmalıdır.
Mağaza başarılı yanıt verdiğinde çalışma alanına bir ölçüm olayı eklenir. Kayıt kesilirse
uygulama imzalı makbuzu SQLite'dan yeniden yollar. Makbuz mağazaya ikinci kez yazmaz.
21 Kasım'da geçiş ve Edge sürümü pilotta yayımlandı. Masaüstünde gerçek ürün önizlemesi,
pilot SQL'de yetki sınırı, tekil geçmiş kaydı ve çalışma alanı ayrımı doğrulandı.
Canlı mağazada bir değer değiştirilmedi.

Ortak kategori, marka ve blog işlemleri için `20261122002100_team_ideasoft_pages.sql`
geçişi güncel IdeaSoft işlevinden önce uygulanır. Ekip hesabı oluşturma, SEO gönderimi
ve yayını sunucudaki bağlantıyla yapar. Supabase, IdeaSoft’tan doğrulanan alanları
taslaktan ayrı saklar ve Realtime ile diğer ekrana iletir. Envanter okuması başladıktan
sonra gerçekleşen değişiklikler eski envanter tarafından ezilmez. Çevrimdışı düzenlenen
taslaklar eşitlenir. Mağaza işlemi için çevrimiçi bağlantı gerekir.

Mağaza sonucu doğrulandığında ortak kayıt ve yayındaki sayfanın SEO gönderim olayı
birlikte kaydedilir. Bağlantı veritabanı yazımı sırasında kesilirse imzalı makbuz SQLite
kuyruğundan tekrar gönderilir. Belirsiz bir oluşturma sonucunda önce envanteri yenileyin.
22 Kasım’da geçiş ve güncel IdeaSoft işlevi pilotta yayımlandı. Pilot SQL testi kayıt
yetkisini, eski envantere karşı korumayı, GSC olayının tekilliğini ve Realtime yayınını
geri alınan test kayıtlarıyla doğruladı. Masaüstünden ortak IdeaSoft erişimi salt okunur
testle doğrulandı.

İlk doğrulanmış kategori, marka ve blog yayını Supabase'e ayrı bir GSC takip olayı
yazar. Sayfa aynı çalışma alanının GSC geçmişine girdiğinde olay tekil URL ile eşleşir.
Birden fazla adres eşleşirse ölçüm bekler. Katalog detayı takibin başlangıç zamanını
gösterir. `20261122002200` ve güncel IdeaSoft işlevi pilotta uygulandı. Tekrarlanan
yayın onayı, geç gelen GSC verisi ve belirsiz URL pilotta geri alınan test verisiyle
doğrulandı.

## Ortak Gemini bağlantısı — geliştirme durumu

`functions/team-gemini` kategori, marka ve blog taslakları için mevcut Rust istem ve
doğrulama mantığını kullanır. Çalışma alanı sahibi veya düzenleyici ortak üretimi kullanır.
Çalışma alanı sahibi **Ayarlar → Ortak Gemini bağlantısı** bölümünde yeni anahtarı
girip **Test et ve ekibe kaydet** seçeneğini kullanır. Cihazda kayıtlı bir anahtar
varsa **Cihazdaki anahtarı ekibe kaydet** seçeneği aynı doğrulama işlemini başlatır.
İşlev Google'daki model erişimini
doğrular ve anahtarı çalışma alanı için Supabase Vault'a sürüm kontrollü kaydeder.
Başarılı kayıttan sonra masaüstündeki anahtar alanı temizlenir. İşlev model listesini ve kaydın
sürümünü döndürür. Çalışma alanı sahibi ve düzenleyiciler ortak bağlantıyı test edebilir.

`20261123002400_team_gemini_credentials.sql` geçişi güncel `team-gemini` işlevinden önce
uygulanır. JWT doğrulaması etkin kalır. Vault kaydı oluşana kadar
`TEAM_GEMINI_<ÇALIŞMA_ALANI_UUID>` sunucu sırrındaki mevcut `api_key` ve `models`
ayarları kullanılabilir. İlk kurulum, uygulamanın desteklediği erişilebilir modelleri
seçer. Pilot Windows adayında Vault'taki anahtarla ortak taslak üretimi 23 Kasım 2026'da
`gemini-3.6-flash` üzerinden doğrulandı.

23 Kasım 2026'da geçiş ve güncel `team-gemini` pilot projeye dağıtıldı. SQL kontrolünde
sunucu rolünün iki RPC'ye erişebildiği ve istemci rollerinin doğrudan erişemediği
doğrulandı. Windows adayındaki bağlantı testi Vault'a ulaştı ve kurulum durumunu
gösterdi. Kullanıcı onayıyla cihazda kayıtlı mevcut anahtar Vault'a alındı.
Ortak bağlantı testi Google'da erişilebilen sekiz model bildirdi.

**Örnek taslak üret** seçeneği sabit bir örnek ürünle ortak üretim hattını çalıştırır.
Kullanılan model, SEO başlığı ve meta açıklaması önizlemede görünür. İstek gerçek
Gemini kotasını kullanabilir. Sonuç bu ekranda önizleme olarak gösterilir.

Ürünlerde meta SEO, açıklama ve teknik tablo mevcut doğrulama kurallarıyla ortak Gemini
bağlantısını kullanır. Model ve en fazla beş önceki sürüm ortak taslakta tutulur. Teknik
tabloda doğrulanan kaynak metin de sürüme bağlıdır. Üretim sırasında taslak sürümü değişirse
sonuç kaydedilmez. Geri yükleme ve JSON-LD ortak taslaktan çalışır. `20261120001800` ve
`20261120001900` pilotta uygulandı. Geçmiş, eski sürümü reddetme, işlem tekrarı ve erişim
yetkileri geri alınan test kayıtlarıyla doğrulandı.

# Ortak GSC bağlantısı

`functions/team-gsc` ekip üyelerinin 7 günlük sorgu ölçümlerini sunucu tarafında alır. Çağrı oturumu ve çalışma alanı üyeliği doğrulanır. Google isteği salt okunur kapsamla ve yalnızca o çalışma alanı için yapılandırılan GSC mülkünde yapılır.

Edge Function secret adı `TEAM_GSC_<ÇALIŞMA_ALANI_UUID>` biçimindedir. UUID büyük harfle yazılır ve tireler alt çizgiye çevrilir. Secret değeri `property`, `client_email` ve `private_key` içeren tek bir JSON nesnesidir. Yalnızca Google Search Console’da ilgili mülke erişimi olan hizmet hesabı kullanılır. Secret, istemci ayarlarına veya yedeklere eklenmez.

Ekipte 7 günlük sorgu karşılaştırması son ortak mağaza işlemini kullanır. Bağlantı
kesildiğinde çalışma alanının daha önce indirilen karşılaştırmaları ve raporu açılır.
**SEO Araçları → Genel Bakış → Geçmişi tamamla** son 12 ölçüm dönemi arasındaki eksikleri
ortak GSC bağlantısından alır. Dönemler çalışma alanının SQLite kuyruğuna yazılır ve
Supabase bağlantısı gelince gönderilir. Sunucu var olan dönemi korur.

22 Kasım test uygulamasından pilot GSC raporu yenilendi. Supabase'de yeni rapor ve
149 eşleşen ürün doğrulandı. **Geçmişi tamamla** mevcut 15 dönem içinde işlem
gerektiren eksik dönem bulmadı. Ayrı çalışma alanı kuyruğu ve eksik dönem oluşturma
mantığı sentetik testlerle doğrulandı.

## Günlük sorgu ölçümleri

**Ürünler → Sorgu Karşılaştır** üzerinden çalışma alanı sahibi veya düzenleyici bir URL ve
sorguyu günlük takibe alabilir. Takip, seçili GSC mülkündeki web aramasına uygulanır.
Takip durdurulduğunda önceki ölçümler saklanır. Aynı URL ve sorgu yeniden takibe alınabilir.
7 günlük karşılaştırmanın iki penceresi mağaza işleminin Pasifik saatindeki gününü dışarıda
bırakır. Kesinleşmiş ve geçici gözlemler ayrı gösterilir. GSC’nin satır döndürmediği günler
sıfır olarak kaydedilmez. [Search Analytics API](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)

Pilot dağıtımında `20261125003200_team_gsc_daily.sql` geçişi ve `team-gsc` güncellemesi
uygulanır. `team-gsc-daily-collector` ayrı bir Edge Function olarak `--no-verify-jwt`
ile dağıtılır. Bu işlev yalnızca kendi `TEAM_GSC_DAILY_TOKEN` değerini kabul eder ve
`TEAM_GSC_DAILY_WORKSPACE` ile ayarlanan çalışma alanını kullanır. Google hizmet hesabı
mevcut çalışma alanı sırrından okunur. Masaüstü işlevi mevcut oturum doğrulamasını kullanır.
[Edge Function kimlik doğrulaması](https://supabase.com/docs/guides/functions/auth-headers)

GitHub'da `gsc-daily` ortamı varsayılan dalla sınırlandırılır. `GSC_SUPABASE_PROJECT_REF`
değişkenine proje kimliği, `TEAM_GSC_DAILY_TOKEN` ortam sırrına Edge Function ile aynı
rastgele belirteç girilir. Belirteç 32–128 karakterlik URL güvenli bir değer olmalıdır.
Önce elle tetiklenen **GSC günlük ölçümleri** koşusu doğrulanır. Zamanlamayı açmak için
depo değişkeni `GSC_DAILY_ENABLED` değeri `true` yapılır. Saatlik koşular bekleyen hedefleri
sınırlı gruplar hâlinde işler ve GitHub günlüğüne yalnızca sonuç sayılarını yazar.

## Siparişler ve otomatik eşitleme

Siparişler, terk edilen siparişler ve sepetler IdeaSoft'tan `team_orders`, `team_order_items`
ve `team_abandoned` tablolarına alınır. Geçişler sırasıyla `20261229003900_team_sales_orders.sql`,
`20261229004000_team_order_matching.sql`, `20261229004100_team_abandoned_tasks.sql` ve
`20261229004200_team_sales_automation.sql`; ardından `20261229004300_team_order_new_contacts.sql`.
Yönetim Ekranı'ndaki aylık USD kâr hedefi için `20261229004600_team_sales_targets.sql` ve
`20261229004700_team_profit_target_usd.sql` gerekir.
Satılan ürünlerin alış fiyatı `20261229004800_team_order_costs.sql` ile gelen `team_order_costs`
tablosunda saklanır (sipariş alınırken IdeaSoft ürün kartından okunur, ilk yazılan değer korunur);
aynı göç Görevler'deki "Alış fiyatı" işi için karar türünü ekler. Göçten sonra `handler.ts` iki
işleve de (`team-ideasoft`, `team-sales-collector`) yeniden yayımlanmalıdır. Hedef göçü
uygulanmadıysa ekran hedef kartında bunu söyler, geri kalanı çalışır.

Eşitlemeyi `team-sales-collector` Edge Function'ı yapar; kodu `team-ideasoft/handler.ts`
içindedir ve `--no-verify-jwt` ile dağıtılır. İşlev yalnızca kendi `TEAM_SALES_SYNC_TOKEN`
değerini kabul eder, `TEAM_SALES_SYNC_WORKSPACE` ile ayarlanan çalışma alanında çalışır ve
IdeaSoft bağlantısını `team-ideasoft` ile aynı kayıttan okur. Her çalışmada son eşitlemeden
bu yana değişen siparişleri ve son bir haftanın terk edilen kayıtlarını alır, kodu bir teklif
numarasına uyan kuponla gelen siparişi teklifine bağlar ve siparişi veren müşterinin kişi
kartını tamamlar: boş alanları (telefon, firma, adres, müşteri türü, ödeme tercihi) doldurur,
aldığı ürünleri ve bir sipariş notunu ekler. Ekibin yazdığı bilginin üzerine yazmaz. Müşteri
Kişiler'de yoksa ve sipariş satış sayılıyorsa "site müşterisi" kanalıyla yeni kişi açılır
(`20261229004300_team_order_new_contacts.sql`).

GitHub'da `sales-sync` ortamı varsayılan dalla sınırlandırılır. `SALES_SUPABASE_PROJECT_REF`
değişkenine proje kimliği, `TEAM_SALES_SYNC_TOKEN` ortam sırrına Edge Function ile aynı
rastgele belirteç girilir (32–128 karakter, URL güvenli). Önce elle tetiklenen
**Sipariş eşitlemesi** koşusu doğrulanır; zamanlamayı açmak için depo değişkeni
`SALES_SYNC_ENABLED` değeri `true` yapılır. Koşu saat başı kuruludur, ama GitHub
zamanlayıcısı gerçekte günde yalnızca birkaç kez çalıştırır; aradaki boşluğu açık duran uygulama
kapatır (son eşitleme bir saatten eskiyse kendisi alır). Koşu GitHub günlüğüne yalnızca sonuç
sayılarını yazar.

Masaüstü uygulaması tabloları okur, son okunan listeyi cihazda saklar ve bağlantı yokken onu
gösterir. Eşleştirme ve satış sayma kararları bağlantı ister.

## Bugün ve odak seansı

Ekipte **Bugün** ekranı çalışma alanının kataloğunu, GSC raporunu, mağaza geçmişini ve
kişilerini okur. Yapıldı, ertele, gizle ve geri al kararları önce SQLite kuyruğuna
yazılır. Bağlantı geri geldiğinde Supabase'e gönderilir. Sunucu eşzamanlı bir
düzenlemede güncel sürümü korur. Çakışan kararlar Bugün ekranında incelenebilir.
Sonuç kontrolünü tamamlamak bir mağaza değişikliği olayı üretmez. Odak sayacı ve süre
ölçümleri cihazda hesap ve çalışma alanı bazında saklanır.

`20261122002300` pilotta uygulandı. `tests/team_today.sql` yetkiyi, çakışmaları,
tekrar gönderimi, ürün ölçümünü ve müşteri temasını geri alınan kayıtlarla doğruladı.
Test uygulamasında Supabase erişimi kesildiğinde ortak işler SQLite'tan açıldı.
Erteleme bağlantı dönünce otomatik gönderildi. Geri alma da kaydedildi ve iş listeye
döndü. Realtime yayını pilotta etkin. Aynı hesapla açılan iki Windows test
penceresinde erteleme ve geri alma, diğer pencereye sayfayı yenilemeden yansıdı.
Kullanıcı daha sonra ayrı hesap ve cihazla Bugün kuyruğunu doğruladı.

