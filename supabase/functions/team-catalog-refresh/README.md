# Elle ortak katalog yenileme

Ürünler ekranındaki **Kataloğu Yenile** düğmesi bu işlevi çağırır. Çalışma alanı sahibi ve düzenleyiciler IdeaSoft XML’ini kaynaktan yükleyebilir. İşlev, zamanlanmış yayınla aynı `team_replace_catalog` işlemini ve katalog sürüm kontrolünü kullanır.

Pilot projede `TEAM_CATALOG_FEED_URL` sırrına GitHub `catalog-sync` ortamındaki `CATALOG_FEED_URL` ile aynı HTTPS XML adresini kaydedin. Mevcut `TEAM_CATALOG_WORKSPACE_ID` ve `TEAM_CATALOG_MIN_PRODUCTS` değerleri kullanılır. Asgari ürün sayısını zamanlanmış yayındaki değerle eşleştirin.

```sh
supabase functions deploy team-catalog-refresh --project-ref "$PROJECT_REF" --use-api
```

İşlevin `deno.json` dosyası XML ayrıştırıcısının sürümünü sabitler. Supabase oturumu ve çalışma alanı rolü her istekte doğrulanır.
