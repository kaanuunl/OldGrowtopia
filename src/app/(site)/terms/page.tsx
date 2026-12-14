import type { Metadata } from "next";
import Link from "next/link";
import { CookieSettingsButton } from "@/components/cookie-consent";
import { getLocale, getT } from "@/i18n";
import { toEur } from "@/lib/plans";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

const UPDATED = "2026-10-23";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.terms.title, description: t.terms.subtitle };
}

type Section = { title: string; body: string[] };

function sections(locale: Locale, eur: number): { terms: Section[]; privacy: Section[] } {
  if (locale === "tr") {
    return {
      terms: [
        { title: "1. Hizmet", body: ["OldGrowtopia, Growtopia oyununun eski dönem dengesini yaşatmayı amaçlayan bağımsız bir topluluk sunucusu ve fiyat takip panelidir. Ubisoft Entertainment ile hiçbir resmi bağlantısı yoktur; Growtopia ve tüm oyun varlıkları Ubisoft'a aittir.", "Hizmet olduğu gibi sunulur. Kesintisiz veya hatasız çalışacağı taahhüt edilmez."] },
        { title: "2. Hesap", body: ["Hesabının güvenliğinden sen sorumlusun. Şifreni kimseyle paylaşma; yetkililer hiçbir zaman şifreni istemez.", "Bir kişi birden fazla hesap açabilir, ancak hesaplar arası haksız avantaj sağlamak (örneğin aynı ödülü tekrar tekrar toplamak) yasaktır.", "GrowID oluşturulduktan sonra değiştirilemez."] },
        { title: "3. Davranış kuralları", body: ["Hakaret, taciz, nefret söylemi, spam ve reklam yasaktır.", "Başka oyuncuların hesap bilgilerini istemek veya paylaşmak yasaktır.", "Oyunda veya sitede açık istismarı, bot ve makro kullanımı yasaktır.", "Kuralları ihlal eden hesaplar süreli veya kalıcı olarak yasaklanabilir, sohbette susturulabilir. Karar denetim kaydına yazılır."] },
        { title: "4. OldToken ve üyelik", body: [`OldToken sitenin premium para birimidir ve değeri sabittir: 1 OldToken = ${eur} EUR.`, "Üyelikler 30 günlüktür ve süre sonunda ücretsiz plana döner.", "Harcanan OldToken iade edilmez. Kural ihlali nedeniyle yasaklanan hesapların bakiyesi de iade edilmez.", "Jeton yüklemesi, yüklenen ödeme dekontunun kurucu tarafından onaylanmasıyla hesaba geçer. Site kart bilgisi istemez ve saklamaz."] },
        { title: "5. Fiyat verisi ve market", body: ["Eşya fiyatları topluluk oylamasıyla belirlenir ve bilgilendirme amaçlıdır.", "Fiyatlar yatırım tavsiyesi değildir; alım satım kararlarından doğan sonuçlardan OldGrowtopia sorumlu tutulamaz.", "Market ilanındaki eşya satış süresince sunucuda emanette tutulur; satışta alıcıya, iptalde satıcıya oyunda teslim edilir."] },
        { title: "6. İçerik", body: ["Sohbette ve destek taleplerinde yazdıklarından sen sorumlusun.", "Yetkililer kural dışı içeriği silebilir; silinen mesajlar denetim kaydında kalır."] },
        { title: "7. Değişiklikler", body: ["Bu koşullar zaman zaman güncellenebilir. Önemli değişiklikler sitede duyurulur.", "Değişiklikten sonra hizmeti kullanmaya devam etmen güncel koşulları kabul ettiğin anlamına gelir."] },
      ],
      privacy: [
        { title: "Toplanan veriler", body: ["GrowID, şifrenin bcrypt ile özetlenmiş hali ve varsa e-posta adresin.", "Dünyaların, ilanların, OldToken işlemlerin, sohbet mesajların ve yüklediğin ödeme dekontları.", "Giriş ve yetkili işlemlerine dair aktivite kayıtları.", "Kurucu, sunucu güvenliği ve moderasyon için oyun bakiyelerini, çantanı, dünya, arkadaş ve guild kayıtlarını inceleyebilir. Herkese açık dünya sohbeti, /me mesajları ve genel duyurular kaydedilir; özel /msg ve /r mesajları ile giriş şifreleri bu kayda dahil değildir.", "Herkese açık oyun sohbetinin aktif inceleme geçmişi son 7 gün ve sunucu genelinde yaklaşık son 100.000 mesajla sınırlıdır. Sunucu çalışırken eski kayıtlar düzenli silinir. Kurtarma yedekleri ve ayrı güvenlik olayları farklı saklama sürelerine tabidir."] },
        { title: "Neden saklanır", body: ["Hesabını çalıştırmak, kuralları uygulamak ve destek verebilmek için.", "E-posta yalnızca hesap kurtarma ve isteğe bağlı iki adımlı giriş için kullanılır; pazarlama amacıyla kullanılmaz."] },
        { title: "Güvenlik", body: ["Şifreler düz metin olarak saklanmaz. Doğrulama kodları da özetlenerek tutulur ve tek kullanımlıktır.", "E-posta adresin veritabanında şifreli saklanır.", "Oturumlar imzalı bir jetonla httpOnly çerezde taşınır."] },
        { title: "Silme hakkı", body: ["Panel > Ayarlar > Tehlikeli bölge üzerinden hesabını istediğin an kalıcı olarak silebilirsin.", "Silme sonrası ilanların ve mesajların kaldırılır. Anonim toplu fiyat verisi saklanmaya devam eder."] },
      ],
    };
  }

  if (locale === "id") {
    return {
      terms: [
        { title: "1. Layanan", body: ["OldGrowtopia adalah server komunitas independen dan panel pelacak harga yang menjaga rasa Growtopia lama. Tidak berafiliasi dengan Ubisoft Entertainment; Growtopia dan seluruh asetnya milik Ubisoft.", "Layanan diberikan apa adanya. Tidak ada jaminan bebas gangguan atau bebas kesalahan."] },
        { title: "2. Akun", body: ["Keamanan akun adalah tanggung jawabmu. Jangan bagikan kata sandi; staf tidak pernah meminta kata sandi.", "Satu orang boleh punya lebih dari satu akun, tetapi memanfaatkannya untuk keuntungan tidak adil dilarang.", "GrowID tidak bisa diubah setelah dibuat."] },
        { title: "3. Aturan perilaku", body: ["Hinaan, pelecehan, ujaran kebencian, spam dan iklan dilarang.", "Meminta atau membagikan data akun pemain lain dilarang.", "Eksploitasi bug, bot dan makro dilarang.", "Akun yang melanggar dapat diblokir sementara atau permanen, dan dibisukan di obrolan. Keputusan dicatat di log audit."] },
        { title: "4. OldToken dan keanggotaan", body: [`OldToken adalah mata uang premium situs dengan nilai tetap: 1 OldToken = ${eur} EUR.`, "Keanggotaan berlaku 30 hari lalu kembali ke paket gratis.", "OldToken yang sudah dipakai tidak dikembalikan, termasuk pada akun yang diblokir karena pelanggaran.", "Top-up token masuk ke akun setelah pendiri menyetujui bukti pembayaran yang diunggah. Situs tidak meminta atau menyimpan data kartu."] },
        { title: "5. Data harga", body: ["Harga item ditentukan lewat pemungutan suara komunitas dan bersifat informatif.", "Harga bukan saran investasi; OldGrowtopia tidak bertanggung jawab atas keputusan jual beli kamu.", "Harga perkiraan ditandai dengan jelas di antarmuka."] },
        { title: "6. Konten", body: ["Kamu bertanggung jawab atas apa yang kamu tulis di obrolan dan tiket dukungan.", "Staf dapat menghapus konten yang melanggar; pesan yang dihapus tetap tercatat di log audit."] },
        { title: "7. Perubahan", body: ["Ketentuan ini dapat diperbarui dari waktu ke waktu. Perubahan penting diumumkan di situs.", "Melanjutkan penggunaan setelah perubahan berarti kamu menerima ketentuan terbaru."] },
      ],
      privacy: [
        { title: "Data yang dikumpulkan", body: ["GrowID, kata sandi dalam bentuk hash bcrypt, dan email bila ada.", "Dunia, iklan, transaksi OldToken dan pesan obrolan kamu.", "Catatan aktivitas login dan tindakan staf.", "Pendiri dapat meninjau saldo, inventaris, dunia, teman dan guild untuk keamanan dan moderasi. Obrolan dunia publik, /me dan siaran publik dicatat; pesan pribadi /msg, /r dan kata sandi login tidak termasuk.", "Riwayat obrolan game yang aktif dibatasi hingga 7 hari dan sekitar 100.000 pesan terbaru di seluruh server. Catatan lama dihapus secara berkala saat server berjalan. Cadangan pemulihan dan peristiwa keamanan terpisah memiliki masa penyimpanan yang berbeda."] },
        { title: "Alasan penyimpanan", body: ["Untuk menjalankan akunmu, menegakkan aturan dan memberi dukungan.", "Email hanya dipakai untuk pemulihan akun dan login dua langkah opsional; tidak untuk pemasaran."] },
        { title: "Keamanan", body: ["Kata sandi tidak disimpan sebagai teks biasa. Kode verifikasi juga di-hash dan sekali pakai.", "Sesi dibawa dalam cookie httpOnly dengan token bertanda tangan."] },
        { title: "Hak penghapusan", body: ["Kamu bisa menghapus akun secara permanen kapan saja lewat Panel > Pengaturan > Zona berbahaya.", "Setelah dihapus, dunia, iklan dan pesanmu dihapus. Data harga agregat anonim tetap disimpan."] },
      ],
    };
  }

  return {
    terms: [
      { title: "1. The service", body: ["OldGrowtopia is an independent community server and price-tracking panel that aims to keep the old Growtopia balance alive. It has no official affiliation with Ubisoft Entertainment; Growtopia and all game assets belong to Ubisoft.", "The service is provided as is. No guarantee is made that it will run uninterrupted or error-free."] },
      { title: "2. Your account", body: ["You are responsible for the security of your account. Never share your password; staff will never ask for it.", "One person may hold more than one account, but using them to gain unfair advantage (for example farming the same reward repeatedly) is not allowed.", "A GrowID cannot be changed once created."] },
      { title: "3. Conduct", body: ["Insults, harassment, hate speech, spam and advertising are forbidden.", "Asking for or sharing another player's account details is forbidden.", "Exploiting bugs and using bots or macros is forbidden.", "Accounts that break the rules may be banned temporarily or permanently and muted in chat. Every decision is written to the audit log."] },
      { title: "4. OldToken and membership", body: [`OldToken is the premium currency of the site and its value is fixed: 1 OldToken = ${eur} EUR.`, "Memberships last 30 days and then return to the free plan.", "Spent OldToken is not refunded, including on accounts banned for rule violations.", "Token top-ups land in your account once the founder approves the uploaded payment receipt. The site never asks for or stores card details."] },
      { title: "5. Price data", body: ["Item prices are set by community vote and are informational.", "Prices are not investment advice; OldGrowtopia is not responsible for the outcome of your trading decisions.", "Estimated prices are clearly marked in the interface."] },
      { title: "6. Content", body: ["You are responsible for what you write in chat and in support tickets.", "Staff may remove content that breaks the rules; removed messages remain in the audit log."] },
      { title: "7. Changes", body: ["These terms may be updated from time to time. Important changes are announced on the site.", "Continuing to use the service after a change means you accept the current terms."] },
    ],
    privacy: [
      { title: "What we store", body: ["Your GrowID, your password as a bcrypt hash, and your email if you added one.", "Your worlds, listings, OldToken transactions and chat messages.", "Activity records for logins and staff actions.", "The founder can review game balances, inventory, worlds, friends and guild records for security and moderation. Public world chat, /me and public broadcasts are recorded; private /msg and /r messages and login passwords are excluded from this record.", "The active public game chat review history covers up to 7 days and approximately the latest 100,000 messages across the server. Old records are pruned periodically while the server runs. Recovery backups and separate security events have different retention periods."] },
      { title: "Why we store it", body: ["To run your account, enforce the rules and provide support.", "Email is used only for account recovery and optional two-step login; never for marketing."] },
      { title: "Security", body: ["Passwords are never stored in plain text. Verification codes are hashed as well and are single-use.", "Sessions are carried in an httpOnly cookie with a signed token."] },
      { title: "Your right to deletion", body: ["You can permanently delete your account at any time under Panel > Settings > Danger zone.", "After deletion your worlds, listings and messages are removed. Anonymous aggregate price data is kept."] },
    ],
  };
}

export default async function TermsPage() {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const data = sections(locale, toEur(1));

  return (
    <div className="max-w-3xl">
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.terms.title}</h1>
        <p className="mt-2 font-mono text-xs text-ink-500">
          {t.terms.lastUpdated}: {UPDATED}
        </p>
      </header>

      <div className="mt-10 space-y-8">
        {data.terms.map((s) => (
          <section key={s.title}>
            <h2 className="text-base font-bold">{s.title}</h2>
            <div className="mt-2.5 space-y-2.5">
              {s.body.map((p) => (
                <p key={p} className="text-sm leading-relaxed text-ink-400">
                  {p}
                </p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <hr className="my-12 border-white/8" />

      <section id="privacy" className="scroll-mt-24">
        <h2 className="text-2xl font-extrabold tracking-tight">{t.terms.privacyTitle}</h2>
        <div className="mt-6 space-y-8">
          {data.privacy.map((s) => (
            <div key={s.title}>
              <h3 className="text-base font-bold">{s.title}</h3>
              <div className="mt-2.5 space-y-2.5">
                {s.body.map((p) => (
                  <p key={p} className="text-sm leading-relaxed text-ink-400">
                    {p}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <hr className="my-12 border-white/8" />

      <section id="cookies" className="scroll-mt-24">
        <h2 className="text-2xl font-extrabold tracking-tight">{t.terms.cookiesTitle}</h2>
        <div className="mt-6 space-y-8">
          {[
            { title: t.cookies.necessaryTitle, body: t.cookies.necessaryBody },
            { title: t.cookies.analyticsTitle, body: t.cookies.analyticsBody },
          ].map((s) => (
            <div key={s.title}>
              <h3 className="text-base font-bold">{s.title}</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-400">{s.body}</p>
            </div>
          ))}
          <CookieSettingsButton label={t.cookies.settings} className="gt-btn gt-btn-sm" />
        </div>
      </section>

      <div className="card mt-12 flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <p className="font-bold">{t.terms.contactTitle}</p>
          <p className="mt-1 text-sm text-ink-400">{t.terms.contactBody}</p>
        </div>
        <Link href="/support" className="gt-btn">
          {t.faq.contactSupport}
        </Link>
      </div>
    </div>
  );
}
