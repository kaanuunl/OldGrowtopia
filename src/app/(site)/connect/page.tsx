import { requireUser } from "@/lib/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getT } from "@/i18n";
import type { Locale } from "@/i18n/config";
import { CodeBlock } from "@/components/code-block";
import { CopyField } from "@/components/copy-field";
import { ConfigImport } from "@/components/config-import";
import { CONFIGS, GT_DOMAINS, type ClientId } from "@/lib/client-configs";
import { CA_FILENAME, WINDOWS_FILENAME, discoveryCa } from "@/lib/discovery-ca";
import { Icon, type IconName } from "@/components/icon";
import { PlatformLogo, platformOf } from "@/components/platform-logo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.connect.title, description: t.connect.subtitle };
}

/** Domain names the client has to be redirected from. */
const DOMAINS = GT_DOMAINS;

/** App Store page of Surge 5. */
const SURGE_APP_STORE = "https://apps.apple.com/app/surge-5/id1442620678";

/**
 * The official Growtopia downloads, as growtopiagame.com publishes them
 * (its store buttons go through a tracking redirect; these are the stores'
 * own pages). The installers always hold the current client.
 */
const OFFICIAL_DOWNLOADS: { id: string; name: string; icon: IconName; href: string }[] = [
  { id: "windows", name: "Windows", icon: "windows", href: "https://growtopiagame.com/Growtopia-Installer.exe" },
  { id: "mac", name: "macOS", icon: "apple", href: "https://growtopiagame.com/Growtopia-mac.dmg" },
  { id: "ios", name: "iPhone / iPad", icon: "mobile", href: "https://apps.apple.com/app/id590495115" },
];

function downloadsText(locale: Locale) {
  if (locale === "tr") {
    return {
      title: "Growtopia'yı indir",
      body: "Oyunu her zaman resmi kaynaktan indir: Growtopia'nın kendi sitesinde (growtopiagame.com) yayınlanan güncel sürümler. Değiştirilmiş APK veya başka sitelerden indirilen dosyalar gerekmez ve güvenli değildir.",
      store: { windows: "Windows yükleyicisi", mac: "Mac (.dmg)", android: "Google Play", ios: "App Store" } as Record<string, string>,
      source: "Kaynak: growtopiagame.com",
    };
  }
  if (locale === "id") {
    return {
      title: "Unduh Growtopia",
      body: "Selalu unduh game dari sumber resmi: versi terbaru yang dipublikasikan di situs Growtopia sendiri (growtopiagame.com). APK modifikasi atau file dari situs lain tidak diperlukan dan tidak aman.",
      store: { windows: "Installer Windows", mac: "Mac (.dmg)", android: "Google Play", ios: "App Store" } as Record<string, string>,
      source: "Sumber: growtopiagame.com",
    };
  }
  return {
    title: "Download Growtopia",
    body: "Always get the game from the official source: the current releases published on Growtopia's own site (growtopiagame.com). Modded APKs or files from other sites are not needed and are not safe.",
    store: { windows: "Windows installer", mac: "Mac (.dmg)", android: "Google Play", ios: "App Store" } as Record<string, string>,
    source: "Source: growtopiagame.com",
  };
}

/**
 * Icon from the platform id.
 *
 * Each platform used to have an emoji next to it. Emoji are drawn differently
 * on every operating system (coloured on Windows, often an empty box on
 * Linux), do not align with the text size, and screen readers read their
 * name out loud. The icon is now derived from the id - the list and the icon
 * cannot drift apart.
 */
const PLATFORM_ICON: Record<string, IconName> = {
  "ios-surge": "mobile",
  android: "android",
  macos: "apple",
  windows: "windows",
};

function platformIcon(id: string): IconName {
  return PLATFORM_ICON[id] ?? "globe";
}

/**
 * Video guide per platform (public/videos/connect). Turkish visitors get the
 * Turkish videos, every other language the English ones.
 */
const PLATFORM_VIDEO: Record<string, string> = {
  "ios-surge": "iphone",
  android: "android",
  macos: "mac",
  windows: "windows",
};

function platformVideo(id: string, locale: Locale) {
  const base = PLATFORM_VIDEO[id];
  if (!base) return null;
  const lang = locale === "tr" ? "tr" : "en";
  const label = locale === "tr" ? "Videolu anlatım" : locale === "id" ? "Panduan video" : "Video guide";
  return { src: `/videos/connect/${base}-${lang}.mp4`, poster: `/videos/connect/${base}-${lang}.jpg`, label };
}

type Step = {
  text: string;
  code?: string;
  codeCaption?: string;
  /** A button under the text: a download or an outside page. */
  link?: { href: string; label: string; download?: string; external?: boolean };
  /** Shows the platform's one-tap profile import under the text. */
  importConfig?: boolean;
};
/** One part of a guide ("1. Install the certificate"); numbering restarts in each. */
type Part = { title: string; steps: Step[] };
type Platform = {
  id: string;
  name: string;
  note?: string;
  /** If set, a ready-made configuration file is offered for this platform. */
  configId?: ClientId;
  parts: Part[];
};

/* ------------------------------------------------------------------ */
/* Guide content                                                       */
/* ------------------------------------------------------------------ */

/*
 * Growtopia 5.59 checks the discovery certificate against the device's trust
 * store, so every platform trusts our CA once before the DNS redirect works.
 * iOS (Surge), macOS and Windows are offered; Android uses the OldGrowtopia app.
 */

function hostsLines(host: string) {
  return DOMAINS.map((d) => `${host}  ${d}`).join("\n");
}

type Links = { certificate: string; windows: string; caName: string };

function macGuide(locale: Locale): Platform {
  const tr = locale === "tr";
  const id = locale === "id";
  const filename = "OldGrowtopia-Mac.command";
  return {
    id: "macos", name: "Mac",
    note: tr ? "Tek araç sertifikayı ve hosts kayıtlarını kurar, sonra bağlantıyı kontrol eder. Kurulum sırasında Growtopia kapalı olsun."
      : id ? "Satu alat memasang sertifikat dan entri hosts, lalu memeriksa koneksi. Tutup Growtopia selama pemasangan."
      : "One tool installs the certificate and the hosts entries, then checks the connection. Keep Growtopia closed during setup.",
    parts: [{
      title: tr ? "Kurulum" : id ? "Pemasangan" : "Setup",
      steps: [
        { text: tr ? "Mac kurulum aracını indir." : id ? "Unduh alat pemasangan Mac." : "Download the Mac setup tool.", link: { href: `/downloads/${filename}`, label: filename, download: filename } },
        { text: tr ? "Terminal'i aç (⌘ + Boşluk → \"Terminal\"), komutu yapıştır ve Enter'a bas. Mac şifren istenir; yazarken görünmez. Ardından açılan pencerede şifreni bir kez daha gir: bu, sertifikaya güvenmeyi onaylar. Eski Growtopia hosts satırları yedeklenip değiştirilir, diğer kayıtlar korunur."
          : id ? "Buka Terminal (⌘ + Spasi → \"Terminal\"), tempel perintahnya dan tekan Enter. Kata sandi Mac diminta; tidak terlihat saat diketik. Lalu masukkan kata sandi sekali lagi di jendela yang muncul: ini menyetujui kepercayaan sertifikat. Baris hosts Growtopia lama dicadangkan dan diganti, entri lain dipertahankan."
          : "Open Terminal (⌘ + Space → \"Terminal\"), paste the command and press Enter. Your Mac password is asked; it stays invisible while you type. Then enter it once more in the window that opens: that approves trusting the certificate. Old Growtopia hosts lines are backed up and replaced; other entries are kept.", code: `bash ~/Downloads/${filename} fix`, codeCaption: "Terminal" },
        { text: tr ? "\"Kurulum tamam\" yazısını ve raporda CERTIFICATE, DNS ve DISCOVERY_SYSTEM_TLS satırlarında INSTALLED / OK görünce Growtopia'yı aç ve GrowID'inle giriş yap. Hata varsa raporu destek sohbetine gönder. Geri almak istersen:"
          : id ? "Setelah muncul \"Setup complete\" dan baris CERTIFICATE, DNS dan DISCOVERY_SYSTEM_TLS menunjukkan INSTALLED / OK, buka Growtopia dan masuk dengan GrowID kamu. Jika gagal, kirim laporan ke dukungan. Untuk membatalkan:"
          : "When \"Setup complete\" appears and the CERTIFICATE, DNS and DISCOVERY_SYSTEM_TLS lines say INSTALLED / OK, open Growtopia and log in with your GrowID. If something fails, send the report to support. To undo it later:", code: `bash ~/Downloads/${filename} remove`, codeCaption: "Terminal" },
      ],
    }],
  };
}


/*
 * Android: Growtopia's native libcurl only reads the phone's system certificate
 * store, so a user-installed CA is never trusted and the certificate + Hosts Go
 * route cannot work without root. The OldGrowtopia app is the official client
 * with its discovery host pointed at oldgrowtopia.com (publicly trusted), so it
 * needs no certificate, hosts app or VPN. It keeps the package name
 * com.rtsoft.growtopia (a renamed package fails the first-run age screen's
 * geo-IP check: "Please check your Internet connection"), so it replaces the
 * official app: that one, and the first renamed OldGrowtopia build, must be
 * uninstalled first (OldGrowtopia-dosyalari/calisma/android-apk/build.sh).
 */
const ANDROID_APK = "/api/download/android";

function androidGuide(locale: Locale): Platform {
  if (locale === "tr") {
    return {
      id: "android", name: "Android",
      note: "OldGrowtopia uygulaması: sertifika, Hosts Go veya VPN gerekmez. Telefondaki normal Growtopia'nın yerine kurulur.",
      parts: [{
        title: "Kurulum",
        steps: [
          { text: "Önce telefondaki Growtopia uygulamasını ve daha önce kurduğun eski OldGrowtopia uygulamasını sil (uzun bas → Kaldır). Yoksa yeni uygulama \"yüklenmedi\" der. Resmi Growtopia hesabın silinmez, o sunucuda durur." },
          { text: "Bu sayfayı telefonda Chrome ile aç ve OldGrowtopia uygulamasını indir. Chrome uyarırsa \"Yine de indir\" de.", link: { href: ANDROID_APK, label: "OldGrowtopia.apk indir", download: "OldGrowtopia.apk" } },
          { text: "İndirme bitince Aç'a dokun. Android bilinmeyen uygulamalar iznini sorarsa Ayarlar → \"Bu kaynaktan izin ver\" → geri, sonra Yükle. Play Protect uyarırsa \"Yine de yükle\" de." },
          { text: "OldGrowtopia'yı aç, Play Online'a dokun ve GrowID'inle giriş yap. Daha önce Hosts Go kurduysan kapat; artık gerekmiyor." },
        ],
      }],
    };
  }
  if (locale === "id") {
    return {
      id: "android", name: "Android",
      note: "Aplikasi OldGrowtopia: tanpa sertifikat, Hosts Go, atau VPN. Dipasang menggantikan Growtopia biasa.",
      parts: [{
        title: "Pemasangan",
        steps: [
          { text: "Hapus dulu aplikasi Growtopia dan aplikasi OldGrowtopia lama dari ponsel (tekan lama → Uninstall). Jika tidak, aplikasi baru akan gagal dipasang. Akun Growtopia resmi kamu tidak terhapus." },
          { text: "Buka halaman ini dengan Chrome di ponsel dan unduh aplikasi OldGrowtopia. Jika Chrome memperingatkan, pilih \"Tetap download\".", link: { href: ANDROID_APK, label: "Unduh OldGrowtopia.apk", download: "OldGrowtopia.apk" } },
          { text: "Setelah selesai, ketuk Buka. Jika Android menanyakan aplikasi tak dikenal: Setelan → \"Izinkan dari sumber ini\" → kembali, lalu Instal. Jika Play Protect memperingatkan, pilih \"Tetap instal\"." },
          { text: "Buka OldGrowtopia, ketuk Play Online dan masuk dengan GrowID kamu. Jika sebelumnya memakai Hosts Go, matikan; tidak diperlukan lagi." },
        ],
      }],
    };
  }
  return {
    id: "android", name: "Android",
    note: "The OldGrowtopia app: no certificate, Hosts Go or VPN needed. It replaces your normal Growtopia app.",
    parts: [{
      title: "Setup",
      steps: [
        { text: "First uninstall the Growtopia app and any older OldGrowtopia app from your phone (long-press → Uninstall), or the new app will fail to install. Your official Growtopia account is not deleted." },
        { text: "Open this page in Chrome on your phone and download the OldGrowtopia app. If Chrome warns you, choose \"Download anyway\".", link: { href: ANDROID_APK, label: "Download OldGrowtopia.apk", download: "OldGrowtopia.apk" } },
        { text: "When it finishes, tap Open. If Android asks about unknown apps: Settings → \"Allow from this source\" → back, then Install. If Play Protect warns you, choose \"Install anyway\"." },
        { text: "Open OldGrowtopia, tap Play Online and log in with your GrowID. If you set up Hosts Go before, turn it off; it is no longer needed." },
      ],
    }],
  };
}

function guides(locale: Locale, host: string, links: Links): Platform[] {
  const hosts = hostsLines(host);
  const { certificate, windows, caName } = links;
  const winTrust = `certutil -addstore -f Root "%USERPROFILE%\\Downloads\\${CA_FILENAME}"`;
  const winRemove = `"%USERPROFILE%\\Downloads\\${WINDOWS_FILENAME}" remove`;
  const hostsPath = "C:\\Windows\\System32\\drivers\\etc\\hosts";

  if (locale === "tr") {
    return [
      {
        id: "ios-surge",
        configId: "surge",
        name: "iPhone / iPad (Surge)",
        note: "Önce sertifikayı kur ve tam güveni aç, sonra Surge ile bağlan. Kurulum sırasında Growtopia kapalı olsun.",
        parts: [
          {
            title: "1. Sertifikayı kur",
            steps: [
              { text: "Bu sayfayı iPhone'da Safari ile aç ve sertifikayı indir. \"Konfigürasyon profili indirmeye çalışıyor\" sorusuna İzin Ver de.", link: { href: certificate, label: "Sertifikayı indir" } },
              { text: `Ayarlar → Genel → VPN ve Aygıt Yönetimi'ne git. ${caName} profiline dokun, sağ üstten Yükle de, şifreni gir ve onayla. (Ayarlar'ın en üstünde "Profil İndirildi" yazıyorsa oradan da açabilirsin.)` },
              { text: `Ayarlar → Genel → Hakkında → Sertifika Güven Ayarları'na git (en altta). ${caName} için tam güveni aç ve Devam'a dokun. Sadece yüklemek yetmez, bu anahtar açık olmalı.` },
            ],
          },
          {
            title: "2. Surge ile bağlan",
            steps: [
              { text: "Surge 5 kurulu değilse App Store'dan kur ve bir kez aç.", link: { href: SURGE_APP_STORE, label: "Surge 5 (App Store)", external: true } },
              { text: "Profili aşağıdaki düğmeyle Surge'e aktar. Düğme çalışmazsa adresi kopyala ve Surge'de URL'den profil indirme alanına yapıştır.", importConfig: true },
              { text: "Surge'de OldGrowtopia profilini seç ve başlat. iOS VPN izni isterse izin ver. Oynarken Surge açık kalsın." },
              { text: "Growtopia'yı tamamen kapatıp yeniden aç ve GrowID'inle giriş yap." },
            ],
          },
        ],
      },
      androidGuide(locale),
      macGuide(locale),
{
        id: "windows",
        name: "Windows",
        note: "Sertifika ve hosts kaydı birlikte gerekir. Kurulum sırasında Growtopia kapalı olsun.",
        parts: [
          {
            title: "Kolay kurulum (önerilen)",
            steps: [
              { text: "Kurulum dosyasını indir. Tarayıcı uyarı verirse Sakla / Keep de.", link: { href: windows, label: `${WINDOWS_FILENAME} indir`, download: WINDOWS_FILENAME } },
              { text: "Dosyayı çift tıklayarak aç ve yönetici iznine Evet de. Windows \"bilgisayarınızı korudu\" derse Ek bilgi → Yine de çalıştır'a bas. Dosya sertifikayı kurar, eski Growtopia hosts satırlarını değiştirir ve DNS önbelleğini temizler." },
              { text: "\"Kurulum tamam\" yazısını görünce Growtopia'yı aç ve giriş yap. Geri almak istersen Komut İstemi'nde şunu çalıştır:", code: winRemove, codeCaption: "Komut İstemi" },
            ],
          },
          {
            title: "Elle kurulum",
            steps: [
              { text: "Sertifikayı indir.", link: { href: certificate, label: "Sertifikayı indir" } },
              { text: "Başlat menüsünde Komut İstemi'ne sağ tıkla, \"Yönetici olarak çalıştır\" de ve sertifikayı güvenilen köklere ekle.", code: winTrust, codeCaption: "Komut İstemi (yönetici)" },
              { text: "Not Defteri'ni yönetici olarak aç, Dosya > Aç ile hosts dosyasını aç. Dosya türü kutusunu \"Tüm Dosyalar\" yap, yoksa hosts görünmez.", code: hostsPath, codeCaption: "Dosya yolu" },
              { text: "Eski growtopia1 / growtopia2 satırlarını sil, en alta bunları ekle ve kaydet.", code: hosts, codeCaption: "hosts dosyasına eklenecek" },
              { text: "DNS önbelleğini temizle, sonra Growtopia'yı aç.", code: "ipconfig /flushdns", codeCaption: "Komut İstemi" },
            ],
          },
        ],
      },
    ];
  }

  if (locale === "id") {
    return [
      {
        id: "ios-surge",
        configId: "surge",
        name: "iPhone / iPad (Surge)",
        note: "Pasang sertifikat dan aktifkan kepercayaan penuh dulu, lalu sambungkan dengan Surge. Tutup Growtopia selama pemasangan.",
        parts: [
          {
            title: "1. Pasang sertifikat",
            steps: [
              { text: "Buka halaman ini dengan Safari di iPhone dan unduh sertifikatnya. Pilih Izinkan saat situs ingin mengunduh profil konfigurasi.", link: { href: certificate, label: "Unduh sertifikat" } },
              { text: `Buka Pengaturan → Umum → VPN & Manajemen Perangkat. Ketuk ${caName}, ketuk Instal di kanan atas, masukkan kode sandi dan konfirmasi. (Jika "Profil Diunduh" muncul di atas Pengaturan, bisa dibuka dari sana.)` },
              { text: `Buka Pengaturan → Umum → Mengenai → Pengaturan Kepercayaan Sertifikat (paling bawah). Aktifkan kepercayaan penuh untuk ${caName} lalu ketuk Lanjutkan. Memasang saja tidak cukup; sakelar ini harus aktif.` },
            ],
          },
          {
            title: "2. Sambungkan dengan Surge",
            steps: [
              { text: "Jika Surge 5 belum terpasang, pasang dari App Store dan buka sekali.", link: { href: SURGE_APP_STORE, label: "Surge 5 (App Store)", external: true } },
              { text: "Impor profil ke Surge dengan tombol di bawah. Jika tombol tidak bekerja, salin alamatnya dan tempel ke kolom unduh profil dari URL di Surge.", importConfig: true },
              { text: "Pilih profil OldGrowtopia di Surge dan mulai. Izinkan VPN jika iOS meminta. Biarkan Surge menyala selama bermain." },
              { text: "Tutup Growtopia sepenuhnya, buka lagi, lalu masuk dengan GrowID kamu." },
            ],
          },
        ],
      },
      androidGuide(locale),
      macGuide(locale),
{
        id: "windows",
        name: "Windows",
        note: "Sertifikat dan entri hosts sama-sama diperlukan. Tutup Growtopia selama pemasangan.",
        parts: [
          {
            title: "Pemasangan mudah (disarankan)",
            steps: [
              { text: "Unduh file pemasangan. Jika browser memberi peringatan, pilih Keep.", link: { href: windows, label: `Unduh ${WINDOWS_FILENAME}`, download: WINDOWS_FILENAME } },
              { text: "Klik dua kali file tersebut dan pilih Yes pada izin administrator. Jika Windows menampilkan \"Windows protected your PC\", klik More info → Run anyway. File ini memasang sertifikat, mengganti baris hosts Growtopia lama, dan membersihkan cache DNS." },
              { text: "Setelah muncul \"Setup complete\", buka Growtopia dan masuk. Untuk membatalkan, jalankan ini di Command Prompt:", code: winRemove, codeCaption: "Command Prompt" },
            ],
          },
          {
            title: "Pemasangan manual",
            steps: [
              { text: "Unduh sertifikatnya.", link: { href: certificate, label: "Unduh sertifikat" } },
              { text: "Klik kanan Command Prompt di menu Start, pilih \"Run as administrator\", lalu tambahkan sertifikat ke root tepercaya.", code: winTrust, codeCaption: "Command Prompt (administrator)" },
              { text: "Buka Notepad sebagai administrator, File > Open, buka file hosts. Ubah filter menjadi \"All Files\" agar hosts terlihat.", code: hostsPath, codeCaption: "Lokasi file" },
              { text: "Hapus baris growtopia1 / growtopia2 lama, tambahkan baris ini di bawah, lalu simpan.", code: hosts, codeCaption: "Tambahkan ke hosts" },
              { text: "Bersihkan cache DNS, lalu buka Growtopia.", code: "ipconfig /flushdns", codeCaption: "Command Prompt" },
            ],
          },
        ],
      },
    ];
  }

  return [
    {
      id: "ios-surge",
      configId: "surge",
      name: "iPhone / iPad (Surge)",
      note: "Install the certificate and turn on full trust first, then connect with Surge. Keep Growtopia closed during setup.",
      parts: [
        {
          title: "1. Install the certificate",
          steps: [
            { text: "Open this page in Safari on your iPhone and download the certificate. Tap Allow when the site asks to download a configuration profile.", link: { href: certificate, label: "Download certificate" } },
            { text: `Go to Settings → General → VPN & Device Management. Tap ${caName}, tap Install at the top right, enter your passcode and confirm. (If "Profile Downloaded" shows at the top of Settings, you can open it from there.)` },
            { text: `Go to Settings → General → About → Certificate Trust Settings (at the bottom). Turn on full trust for ${caName} and tap Continue. Installing alone is not enough; this switch must be on.` },
          ],
        },
        {
          title: "2. Connect with Surge",
          steps: [
            { text: "If Surge 5 is not installed, get it from the App Store and open it once.", link: { href: SURGE_APP_STORE, label: "Surge 5 (App Store)", external: true } },
            { text: "Import the profile into Surge with the button below. If the button does nothing, copy the address and paste it into Surge's download-profile-from-URL field.", importConfig: true },
            { text: "Select the OldGrowtopia profile in Surge and start it. Allow the VPN if iOS asks. Keep Surge running while you play." },
            { text: "Fully close Growtopia, reopen it and log in with your GrowID." },
          ],
        },
      ],
    },
    androidGuide(locale),
    macGuide(locale),
{
      id: "windows",
      name: "Windows",
      note: "The certificate and the hosts entries are both needed. Keep Growtopia closed during setup.",
      parts: [
        {
          title: "Easy setup (recommended)",
          steps: [
            { text: "Download the setup file. If your browser warns about it, choose Keep.", link: { href: windows, label: `Download ${WINDOWS_FILENAME}`, download: WINDOWS_FILENAME } },
            { text: "Double-click it and answer Yes to the administrator prompt. If Windows says it protected your PC, click More info → Run anyway. It installs the certificate, replaces old Growtopia hosts lines and flushes the DNS cache." },
            { text: "When \"Setup complete\" appears, launch Growtopia and log in. To undo it later, run this in Command Prompt:", code: winRemove, codeCaption: "Command Prompt" },
          ],
        },
        {
          title: "Manual setup",
          steps: [
            { text: "Download the certificate.", link: { href: certificate, label: "Download certificate" } },
            { text: "Right-click Command Prompt in the Start menu, choose \"Run as administrator\" and add the certificate to the trusted roots.", code: winTrust, codeCaption: "Command Prompt (administrator)" },
            { text: "Open Notepad as administrator and use File > Open on the hosts file. Set the filter to \"All Files\" or hosts will not show up.", code: hostsPath, codeCaption: "File path" },
            { text: "Delete old growtopia1 / growtopia2 lines, add these at the bottom and save.", code: hosts, codeCaption: "Add to hosts" },
            { text: "Flush the DNS cache, then launch Growtopia.", code: "ipconfig /flushdns", codeCaption: "Command Prompt" },
          ],
        },
      ],
    },
  ];
}

/** Where to look when it does not work. */
function troubleshooting(locale: Locale): string[] {
  if (locale === "tr") {
    return [
      "iPhone'da sertifika Ayarlar → Genel → VPN ve Aygıt Yönetimi'nde yüklü görünmeli ve Ayarlar → Genel → Hakkında → Sertifika Güven Ayarları'nda tam güveni açık olmalı. Yalnızca yüklemek yetmez.",
      "Android'de OldGrowtopia uygulamasını kullan (sertifika ve Hosts Go gerekmez). Açılmıyorsa uygulamayı silip sitedeki güncel APK'yı yeniden kur; başka bir VPN veya Özel DNS açıksa kapat.",
      "Surge'de OldGrowtopia profili seçili ve Surge açık olmalı. Başka bir sunucunun profili veya eski OldGrowtopia TCP Test profili seçiliyse değiştir.",
      "Mac ve Windows'ta sertifika ve hosts kayıtları birlikte gerekir. hosts dosyasında başka bir sunucuya ait growtopia1 / growtopia2 satırı kalmamalı.",
      "DNS önbelleği eski kaydı tutuyor olabilir. Önbelleği temizle veya cihazı yeniden başlat.",
      "Oyunu tamamen kapatıp aç: istemci sunucu adresini yalnızca açılışta soruyor.",
    ];
  }
  if (locale === "id") {
    return [
      "Di iPhone, sertifikat harus terlihat terpasang di Pengaturan → Umum → VPN & Manajemen Perangkat, dan kepercayaan penuhnya aktif di Pengaturan → Umum → Mengenai → Pengaturan Kepercayaan Sertifikat. Memasang saja tidak cukup.",
      "Di Android gunakan aplikasi OldGrowtopia (tanpa sertifikat dan Hosts Go). Jika gagal, hapus lalu pasang ulang APK terbaru dari situs; matikan VPN lain atau DNS Pribadi.",
      "Profil OldGrowtopia harus dipilih dan Surge harus menyala. Jika profil server lain atau profil lama OldGrowtopia TCP Test yang dipilih, ganti.",
      "Di Mac dan Windows, sertifikat dan entri hosts sama-sama diperlukan. Jangan sisakan baris growtopia1 / growtopia2 milik server lain di file hosts.",
      "Cache DNS mungkin masih menyimpan data lama. Bersihkan cache atau restart perangkat.",
      "Tutup game sepenuhnya lalu buka lagi: klien hanya menanyakan alamat server saat startup.",
    ];
  }
  return [
    "On iPhone the certificate must show as installed under Settings → General → VPN & Device Management, and full trust must be on under Settings → General → About → Certificate Trust Settings. Installing alone is not enough.",
    "On Android use the OldGrowtopia app (no certificate or Hosts Go). If it fails, uninstall it and install the current APK from this page again; turn off any other VPN or Private DNS.",
    "The OldGrowtopia profile must be selected in Surge and Surge must be running. If another server's profile or the old OldGrowtopia TCP Test profile is selected, switch.",
    "On Mac and Windows the certificate and the hosts entries are both needed. No growtopia1 / growtopia2 line of another server may remain in the hosts file.",
    "Your DNS cache may still hold the old record. Flush it or restart the device.",
    "Fully close and reopen the game: the client only asks for the server address at startup.",
  ];
}

/* ------------------------------------------------------------------ */

export default async function ConnectPage() {
  await requireUser();
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  const host = process.env.GAME_PUBLIC_HOST ?? "127.0.0.1";
  const port = process.env.GAME_PORT ?? "17091";

  // Public address of the configuration files. The phone downloads this
  // address directly, so it is given through the domain name.
  const base = process.env.PUBLIC_SITE_URL ?? "https://oldgrowtopia.com";

  /*
   * The discovery address is derived from the site's OWN root.
   *
   * It used to be built by hand as `http://${host}` and the port was never
   * added: locally, while the site ran on 3111, the page showed
   * `http://127.0.0.1/growtopia/server_data.php`. Because the hint above says
   * "open this address in the browser", the user clicked a dead link and
   * assumed their setup was broken.
   */
  const discovery = `${base}/growtopia/server_data.php`;
  const configUrl = (id: ClientId) => `${base}/api/config/${id}`;

  const platforms = guides(locale, host, {
    certificate: `${base}/api/config/certificate`,
    windows: `${base}/api/config/windows`,
    caName: discoveryCa()?.name ?? "OldGrowtopia",
  });
  const tips = troubleshooting(locale);
  const dl = downloadsText(locale);

  return (
    <div className="space-y-10">
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.connect.title}</h1>
      </header>

      {/* Server details */}
      <section className="grid gap-3 sm:grid-cols-3">
        <CopyField label={t.connect.serverAddress} value={host} />
        <CopyField label={t.connect.gamePort} value={port} />
        <CopyField label={t.connect.discovery} value={discovery} />
      </section>

      {/* What we are doing */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">
          {t.connect.howItWorksTitle}
        </h2>

        <div className="mt-5 rounded-lg border border-gold-400/25 bg-gold-400/8 p-4">
          <p className="gt-caption text-gold-400">
            {t.connect.httpsTitle}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-300">{t.connect.httpsBody}</p>
        </div>
      </section>

      {/* Official game downloads */}
      <section id="download" className="card scroll-mt-24 p-6">
        <h2 className="gt-h2">{dl.title}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {OFFICIAL_DOWNLOADS.map((d) => (
            <a
              key={d.id}
              href={d.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-w-0 items-center gap-3 rounded-xl border border-[color:var(--color-line)] bg-night-900 p-3 transition hover:border-grass-400/40"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/5">
                {platformOf(d.id) ? <PlatformLogo platform={platformOf(d.id)!} size={22} /> : <Icon name={d.icon} size={20} />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold">{d.name}</span>
                <span className="block truncate text-xs text-ink-400">{dl.store[d.id]}</span>
              </span>
            </a>
          ))}
        </div>
      </section>

      {/* Platforms */}
      <section>
        <h2 className="gt-h2">
          {t.connect.pickPlatform}
        </h2>

        <nav className="mt-4 flex flex-wrap gap-2">
          {platforms.map((p) => (
            <a
              key={p.id}
              href={`#${p.id}`}
              className="chip transition hover:border-grass-400/40 hover:text-grass-400"
            >
              {platformOf(p.id) ? <PlatformLogo platform={platformOf(p.id)!} size={15} /> : <Icon name={platformIcon(p.id)} size={14} />}
              {p.name}
            </a>
          ))}
        </nav>

        <div className="mt-6 space-y-5">
          {platforms.map((p) => (
            <article key={p.id} id={p.id} className="card scroll-mt-24 p-6">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[color:var(--color-line)] bg-night-900 text-grass-400">
                  {platformOf(p.id) ? <PlatformLogo platform={platformOf(p.id)!} size={24} /> : <Icon name={platformIcon(p.id)} size={22} />}
                </span>
                <div>
                  <h3 className="text-lg font-extrabold tracking-tight">{p.name}</h3>
                </div>
              </div>

              {(() => {
                const video = platformVideo(p.id, locale);
                return video ? (
                  <div className="mt-5">
                    <h4 className="gt-caption text-gold-400">{video.label}</h4>
                    <video
                      className="mt-3 aspect-video w-full rounded-xl border border-[color:var(--color-line)] bg-night-950"
                      src={video.src}
                      poster={video.poster}
                      controls
                      playsInline
                      preload="none"
                    />
                  </div>
                ) : null;
              })()}

              {p.parts.map((part) => (
                <div key={part.title} className="mt-6">
                  <h4 className="gt-caption text-gold-400">{part.title}</h4>
                  <ol className="mt-4 space-y-4">
                    {part.steps.map((step, i) => (
                      <li key={step.text} className="flex gap-3">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-grass-400/12 font-mono text-xs font-bold text-grass-400">
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm leading-relaxed text-ink-200">{step.text}</p>
                          {step.link && (
                            <a
                              href={step.link.href}
                              download={step.link.download}
                              {...(step.link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                              className="gt-btn gt-btn-sm mt-3"
                            >
                              {step.link.label}
                            </a>
                          )}
                          {step.importConfig && p.configId && (
                            <ConfigImport
                              appName="Surge"
                              deepLink={CONFIGS[p.configId].deepLink(configUrl(p.configId))}
                              configUrl={configUrl(p.configId)}
                              importLabel={t.connect.importButton}
                              copyLabel={t.connect.importCopy}
                              copiedLabel={t.connect.importCopied}
                              urlLabel={t.connect.importUrlLabel}
                            />
                          )}
                          {step.code && (
                            <CodeBlock
                              code={step.code}
                              caption={step.codeCaption}
                              copyLabel={t.connect.copy}
                              copiedLabel={t.connect.copied}
                            />
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </article>
          ))}
        </div>
      </section>

      {/* Verification */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">{t.connect.verifyTitle}</h2>
        <CodeBlock
          code={discovery}
          caption={t.connect.discovery}
          copyLabel={t.connect.copy}
          copiedLabel={t.connect.copied}
        />
        <CodeBlock
          code={`server|${host}\nport|${port}\ntype|1\nRTENDMARKERBS1001`}
          caption="server_data.php"
          copyLabel={t.connect.copy}
          copiedLabel={t.connect.copied}
        />
      </section>

      {/* Troubleshooting */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">
          {t.connect.troubleTitle}
        </h2>
        <ul className="mt-4 space-y-3">
          {tips.map((tip) => (
            <li key={tip} className="flex gap-3 text-sm leading-relaxed text-ink-300">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-grass-400" />
              {tip}
            </li>
          ))}
        </ul>


        <div className="mt-5 flex flex-wrap gap-2 border-t border-white/8 pt-4">
          <Link href="/support" className="gt-btn gt-btn-blue gt-btn-sm">
            {t.nav.support}
          </Link>
          <Link href="/status" className="gt-btn gt-btn-blue gt-btn-sm">
            {t.nav.status}
          </Link>
          <Link href="/faq" className="gt-btn gt-btn-blue gt-btn-sm">
            {t.nav.faq}
          </Link>
        </div>
      </section>
    </div>
  );
}
