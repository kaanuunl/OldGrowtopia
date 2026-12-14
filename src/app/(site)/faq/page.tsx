import { requireUser } from "@/lib/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/i18n";
import { getLocale } from "@/i18n";
import { toEur } from "@/lib/plans";
import { REQUIRED_APPROVALS } from "@/lib/pricing";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.faq.title, description: t.faq.subtitle };
}

type Entry = { q: string; a: string };

function entries(locale: Locale, eur: number, approvals: number): Record<string, Entry[]> {
  if (locale === "tr") {
    return {
      account: [
        { q: "GrowID nedir?", a: "Oyundaki kullanıcı adının ta kendisi. Sitede de aynı GrowID ile giriş yaparsın. 3-18 karakter; harf, rakam ve alt çizgi kullanabilirsin. Büyük/küçük harf fark etmez." },
        { q: "E-posta zorunlu mu?", a: "Hayır. Oyundaki gibi e-postasız hesap açabilirsin. Ama şifreni unutursan hesabını kurtarabilmen için Panel > Ayarlar bölümünden bir e-posta eklemeni öneririz." },
        { q: "GrowID'mi değiştirebilir miyim?", a: "Hayır. GrowID oluşturulduktan sonra değiştirilemez; markette ve dünyalarda kimliğin odur." },
        { q: "İki adımlı giriş nedir?", a: "İsteğe bağlı bir güvenlik katmanı. E-postanı doğruladıktan sonra açabilirsin; açıkken her girişte e-postana 6 haneli bir kod gelir ve kod girilmeden oturum açılmaz." },
        { q: "Hesabımı nasıl silerim?", a: "Panel > Ayarlar > Tehlikeli bölge. Silme işlemi kalıcıdır: ilanların, OldToken bakiyen ve geçmişin silinir, GrowID tekrar alınabilir hale gelir." },
      ],
      token: [
        { q: "OldToken nedir?", a: `Sitenin tek premium para birimi. Değeri sabittir: 1 OldToken = ${eur} EUR. Üyelikler yalnızca OldToken ile alınır, böylece kur farkından etkilenmezsin.` },
        { q: "Neden TL değil?", a: "Tek ve sabit bir birim kullanmak fiyatları her ülkede aynı tutuyor. Jeton paketlerini EUR ile yükler, üyeliği jetonla alırsın." },
        { q: "Ödeme nasıl yapılıyor, güvenli mi?", a: "Jeton paketini sepete ekler, ödemeyi yapar ve dekontunu (ekran görüntüsü) yüklersin. Kurucu ödemeyi kontrol edip onaylayınca OldToken hesabına geçer ve bildirim alırsın. Sitede kart bilgisi hiç istenmez ve saklanmaz." },
        { q: "Üyelik ne kadar sürer?", a: "Her satın alma 30 günlük erişim verir. Süre dolunca hesap otomatik olarak ücretsiz Free üyeliğe döner; aynı üyeliği süre bitmeden yenilersen yeni 30 gün mevcut sürenin sonuna eklenir." },
        { q: "İade var mı?", a: "Harcanan OldToken iade edilmez. Planı istediğin an düşürebilirsin ama kalan süre için geri ödeme yapılmaz." },
      ],
      prices: [
        { q: "Fiyatlar nereden geliyor?", a: `Fiyatlar toplulukça belirlenir. Bir üye yeni fiyat önerir; ${approvals} onay toplanırsa fiyat otomatik güncellenir. Tek bir red oyu bile öneriyi düşürür (oy birliği).` },
        { q: "~ işareti ne demek?", a: "Fiyatın henüz toplulukça doğrulanmadığını, kategori ve nadirlikten türetilen bir tahmin olduğunu gösterir." },
        { q: "WL, DL, BGL nedir?", a: "Oyunun para birimleri: 100 World Lock = 1 Diamond Lock, 100 Diamond Lock = 1 Blue Gem Lock. Fiyatları istediğin birimde görebilirsin." },
        { q: "Yetkililer fiyatı değiştirebilir mi?", a: "Evet. Yetkililer oylamayı beklemeden fiyatı doğrudan güncelleyebilir; bu işlem denetim kaydına yazılır ve eşya sayfasında 'yetkili' rozetiyle görünür." },
        { q: "Market nasıl çalışıyor?", a: "İlan açtığında eşya, oyuna girdiğinde çantandan alınıp emanete konur; ilan ancak o zaman satışa çıkar. Satın alan oyuncu eşyayı oyunda çantasına teslim alır, WL sana geçer. İlanı kapatırsan kalan eşyalar çantana geri gelir." },
        { q: "Kaç eşya takip ediliyor?", a: "Oyunun items.dat dosyasındaki tüm eşyalar sistemde: 16.000'den fazla eşya, gerçek adı ve nadirlik değeriyle." },
      ],
      server: [
        { q: "Sunucuya nasıl bağlanırım?", a: "\"Nasıl bağlanırım\" sayfasında cihazına göre adım adım anlatım ve hazır ayar dosyaları var. Oyuna sitedeki GrowID'nle girersin." },
        { q: "Ping nasıl ölçülüyor?", a: "Durum sayfasındaki ping, senin tarayıcından bu sunucuya gidiş-dönüş süresidir; yani gerçek bağlantını yansıtır. Sunucu gecikmesi ve veritabanı süresi ayrıca sunucuda ölçülür." },
        { q: "Sunucu resmi mi?", a: "Hayır. OldGrowtopia bağımsız bir topluluk projesidir. Growtopia ve tüm oyun varlıkları Ubisoft'a aittir." },
        { q: "Yasaklandım, ne yapmalıyım?", a: "Giriş ekranında yasağın sebebini ve bitiş tarihini görürsün. İtiraz etmek için destek talebi aç." },
      ],
    };
  }

  if (locale === "id") {
    return {
      account: [
        { q: "Apa itu GrowID?", a: "Nama pengguna kamu di dalam game. Kamu masuk ke situs ini dengan GrowID yang sama. 3-18 karakter; huruf, angka dan garis bawah. Huruf besar/kecil tidak berpengaruh." },
        { q: "Apakah email wajib?", a: "Tidak. Seperti di game, kamu bisa membuat akun tanpa email. Tapi kami sarankan menambahkannya di Panel > Pengaturan agar bisa memulihkan akun." },
        { q: "Bisakah GrowID diubah?", a: "Tidak. Setelah dibuat GrowID tidak bisa diubah; itu identitasmu di pasar dan di dunia." },
        { q: "Apa itu login dua langkah?", a: "Lapisan keamanan opsional. Setelah email diverifikasi kamu bisa mengaktifkannya; setiap login akan dikirim kode 6 digit dan sesi tidak dibuka sebelum kode benar." },
        { q: "Bagaimana menghapus akun?", a: "Panel > Pengaturan > Zona berbahaya. Penghapusan permanen: dunia, iklan, saldo OldToken dan riwayat kamu hilang." },
      ],
      token: [
        { q: "Apa itu OldToken?", a: `Satu-satunya mata uang premium situs ini. Nilainya tetap: 1 OldToken = ${eur} EUR. Keanggotaan hanya dibeli dengan OldToken.` },
        { q: "Kenapa bukan mata uang lokal?", a: "Satu satuan tetap membuat harga sama di semua negara. Kamu isi paket token dengan EUR, lalu beli keanggotaan dengan token." },
        { q: "Bagaimana cara pembayaran, apakah aman?", a: "Tambahkan paket token ke keranjang, bayar, lalu unggah bukti transfer (tangkapan layar). Setelah pendiri memeriksa dan menyetujui, OldToken masuk ke akunmu dan kamu mendapat notifikasi. Situs tidak pernah meminta atau menyimpan data kartu." },
        { q: "Berapa lama keanggotaan?", a: "Setiap pembelian memberi akses 30 hari. Setelah habis, akun kembali ke Free yang gratis; memperpanjang sebelum habis menambah 30 hari di akhir masa aktif." },
        { q: "Ada pengembalian dana?", a: "OldToken yang sudah dipakai tidak dikembalikan. Kamu bisa turun paket kapan saja tanpa pengembalian sisa waktu." },
      ],
      prices: [
        { q: "Dari mana harga berasal?", a: `Harga ditentukan komunitas. Seorang anggota mengusulkan harga baru; bila terkumpul ${approvals} persetujuan harga diperbarui otomatis. Satu penolakan saja menggugurkan usulan (mufakat).` },
        { q: "Apa arti tanda ~?", a: "Artinya harga belum diverifikasi komunitas dan masih perkiraan dari kategori serta kelangkaan." },
        { q: "Apa itu WL, DL, BGL?", a: "Mata uang game: 100 World Lock = 1 Diamond Lock, 100 Diamond Lock = 1 Blue Gem Lock. Kamu bisa melihat harga dalam satuan pilihanmu." },
        { q: "Bisakah admin mengubah harga?", a: "Ya. Admin dapat memperbarui harga langsung tanpa menunggu voting; tindakan itu tercatat di log audit dan tampil dengan label 'admin'." },
        { q: "Berapa item yang dilacak?", a: "Semua item dari items.dat game ada di sistem: lebih dari 16.000 item dengan nama dan kelangkaan asli." },
      ],
      server: [
        { q: "Bagaimana cara terhubung?", a: "Ubah alamat server di klien menjadi oldgrowtopia.com lalu masuk dengan GrowID yang sama. Alamatnya bisa disalin dari beranda." },
        { q: "Bagaimana ping diukur?", a: "Ping di halaman status adalah waktu bolak-balik dari browser kamu ke server ini, jadi mencerminkan koneksi nyatamu." },
        { q: "Apakah server resmi?", a: "Bukan. OldGrowtopia adalah proyek komunitas independen. Growtopia dan seluruh asetnya milik Ubisoft." },
        { q: "Saya diblokir, harus bagaimana?", a: "Di layar login kamu akan melihat alasan dan tanggal berakhirnya. Untuk banding, buka tiket dukungan." },
      ],
    };
  }

  return {
    account: [
      { q: "What is a GrowID?", a: "It is your in-game username. You sign in to this site with the same GrowID. 3-18 characters; letters, numbers and underscore. Upper/lower case does not matter." },
      { q: "Is an email required?", a: "No. Just like in game, you can create an account without an email. We still recommend adding one under Panel > Settings so you can recover your account." },
      { q: "Can I change my GrowID?", a: "No. Once created a GrowID cannot be changed; it is your identity on the market and in worlds." },
      { q: "What is two-step login?", a: "An optional security layer. After verifying your email you can turn it on; every login then sends a 6-digit code to your email and no session opens until the code is correct." },
      { q: "How do I delete my account?", a: "Panel > Settings > Danger zone. Deletion is permanent: your worlds, listings, OldToken balance and history are removed and the GrowID becomes available again." },
    ],
    token: [
      { q: "What is OldToken?", a: `The single premium currency of this site. Its value is fixed: 1 OldToken = ${eur} EUR. Memberships are bought only with OldToken, so exchange rates never affect you.` },
      { q: "Why not local currency?", a: "One fixed unit keeps prices identical in every country. You top up token packs in EUR and buy membership with tokens." },
      { q: "How does payment work, is it safe?", a: "Add a token pack to your cart, pay, and upload your receipt (a screenshot). Once the founder checks and approves the payment, the OldToken lands in your account and you get a notification. The site never asks for or stores card details." },
      { q: "How long does membership last?", a: "Every purchase grants 30 days of access. When it expires the account returns to the Free membership; renewing before then adds the new 30 days to the end of the current period." },
      { q: "Do you offer refunds?", a: "Spent OldToken is not refunded. You can downgrade any time, but remaining days are not paid back." },
    ],
    prices: [
      { q: "Where do prices come from?", a: `Prices are set by the community. A member proposes a new price; if it collects ${approvals} approvals the price updates automatically. A single rejection drops the proposal (unanimity).` },
      { q: "What does the ~ mark mean?", a: "It means the price has not been verified by the community yet and is an estimate derived from category and rarity." },
      { q: "What are WL, DL and BGL?", a: "The game currencies: 100 World Locks = 1 Diamond Lock, 100 Diamond Locks = 1 Blue Gem Lock. You can view prices in any unit." },
      { q: "Can admins change prices?", a: "Yes. Admins can update a price directly without waiting for the vote; the action is written to the audit log and shows an 'admin' badge on the item page." },
      { q: "How many items are tracked?", a: "Every item from the game's items.dat is in the system: over 16,000 items with their real names and rarity values." },
    ],
    server: [
      { q: "How do I connect?", a: "Change your client's server address to oldgrowtopia.com and log in with the same GrowID. You can copy the address from the home page." },
      { q: "How is ping measured?", a: "The ping on the status page is the round-trip from your own browser to this server, so it reflects your real connection. Server latency and database time are measured separately on the server." },
      { q: "Is this an official server?", a: "No. OldGrowtopia is an independent community project. Growtopia and all game assets belong to Ubisoft." },
      { q: "I got banned, what now?", a: "The login screen shows the reason and expiry of your ban. To appeal, open a support ticket." },
    ],
  };
}

export default async function FaqPage() {
  await requireUser();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const data = entries(locale, toEur(1), REQUIRED_APPROVALS);
  const payment = data.token;
  if (payment) for (const entry of payment) { if (entry.q === "OldToken nedir?") entry.a += " En az 5 OldToken yüklenir. 0,01 adımlarla oyun parası alınabilir: 1 OT = 1 BGL = 100 DL = 10.000 WL = 20.000.000 gem."; if (entry.q === "What is OldToken?") entry.a += " Minimum top-up is 5 OT. In-game purchases accept 0.01 increments: 1 OT = 1 BGL = 100 DL = 10,000 WL = 20,000,000 gems."; }

  const sections = [
    { key: "account", title: t.faq.catAccount, items: data.account },
    { key: "token", title: t.faq.catToken, items: data.token },
    { key: "prices", title: t.faq.catPrices, items: data.prices },
    { key: "server", title: t.faq.catServer, items: data.server },
  ];

  return (
    <div className="max-w-3xl">
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.faq.title}</h1>
      </header>

      {/* Section shortcuts */}
      <nav className="mt-8 flex flex-wrap justify-center gap-2">
        {sections.map((s) => (
          <a key={s.key} href={`#${s.key}`} className="chip transition hover:border-grass-400/40 hover:text-grass-400">
            {s.title}
          </a>
        ))}
      </nav>

      <div className="mt-10 space-y-10">
        {sections.map((section) => (
          <section key={section.key} id={section.key} className="scroll-mt-24">
            <h2 className="gt-h2 text-grass-400">{section.title}</h2>
            <div className="mt-4 space-y-3">
              {section.items.map((item) => (
                <details key={item.q} className="card group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer items-center justify-between gap-4 text-sm font-semibold">
                    {item.q}
                    <span className="shrink-0 text-ink-500 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-ink-400">{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="card mt-12 flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <p className="font-bold">{t.faq.stillStuck}</p>
          <p className="mt-1 text-sm text-ink-400">{t.support.responseTime}</p>
        </div>
        <Link href="/support" className="gt-btn">
          {t.faq.contactSupport}
        </Link>
      </div>
    </div>
  );
}
