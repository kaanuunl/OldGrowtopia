# Esya sprite'lari

Bu klasore esya PNG'lerini `<slug>.png` adiyla birak; arayuz otomatik olarak
fallback rozet yerine gercek sprite'i gosterir.

```
public/items/angel-wings.png
public/items/golden-angel-wings.png
public/items/magplant-5000.png
...
```

Slug listesini gormek icin:

```bash
node -e "const{PrismaClient}=require('@prisma/client');(async()=>{const db=new PrismaClient();for(const i of await db.item.findMany({orderBy:{slug:'asc'},select:{slug:true,name:true}}))console.log(i.slug.padEnd(24),i.name);await db.\$disconnect()})()"
```

Dosyalari ekledikten sonra veritabanindaki `image` alanini tazelemek icin:

```bash
npm run db:seed
```

Notlar:
- 32x32 veya 64x64 seffaf PNG en iyi sonucu verir; arayuz `image-rendering: pixelated`
  kullandigi icin kucuk piksel sprite'lar bulaniklasmaz.
- Sprite'lari kendi sunucunun `items.dat` / rttex dosyalarindan cikartabilirsin.
  Growtopia gorselleri Ubisoft'a aittir; kendi sunucunda kullandigin varliklari koy.
