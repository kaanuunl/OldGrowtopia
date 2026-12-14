/**
 * Plain-language "what was attempted" for every security event kind the game,
 * the website, the ops monitor and the backup agent write (Security Center).
 *
 * Turkish for the tr locale (the founder's language), English otherwise. The
 * stored `detail` is technical English; the numbers, names and addresses in it
 * are picked out here so the sentence can say them. Pure: no database, no I/O
 * (tests: scripts/test-security-explain.ts).
 */
export type ExplainInput = { kind: string; detail?: string | null; source?: string | null; actor?: string | null; growid?: string | null };
type Lang = "tr" | "en";
type Facts = { d: string; n: (re: RegExp) => string | null; who: string };
type Entry = { tr: (f: Facts) => string; en: (f: Facts) => string };

const IP = /(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7})/i;
const quote = (s: string | null, lang: Lang) => (s ? (lang === "tr" ? `“${s}”` : `"${s}"`) : "");

/** Where a SITE_RATE_LIMIT block happened, from its key ("login:ip:1.2.3.4"). */
const LIMIT_PLACES: [prefix: string, tr: string, en: string][] = [
  ["login:", "Site giriş sayfasında çok fazla deneme", "Too many attempts on the website login"],
  ["gt-login:", "Oyun giriş ekranında çok fazla deneme", "Too many attempts on the in-game login screen"],
  ["register:", "Çok fazla hesap açma denemesi", "Too many sign-ups"],
  ["loginotp:", "Girişte çok fazla doğrulama kodu denemesi", "Too many two-step code attempts at login"],
  ["otpv:", "Çok fazla doğrulama kodu denemesi", "Too many verification code attempts"],
  ["otp:", "Çok fazla doğrulama kodu isteği", "Too many verification code requests"],
  ["growid:", "GrowID kontrolüne çok fazla istek", "Too many GrowID availability checks"],
  ["pwchange:", "Şifre değiştirmede çok fazla yanlış mevcut şifre", "Too many wrong current passwords when changing the password"],
  ["delete:", "Hesap silmede çok fazla yanlış şifre", "Too many wrong passwords when deleting an account"],
  ["transfer:", "Çok fazla OldToken transferi denemesi", "Too many OldToken transfers"],
  ["payout:", "Çok fazla para çekme isteği", "Too many payout requests"],
  ["topup:", "Çok fazla bakiye yükleme isteği", "Too many top-up requests"],
];

const E: Record<string, Entry> = {
  /* ---------------- VPS (ops monitor) ---------------- */
  VPS_AUTH_FAILURES: {
    tr: (f) => `Bu adresten bu saatte ${f.n(/^(\d+) failed/) ?? "birçok"} başarısız sunucu oturum açma denemesi (SSH/Windows) kaydedildi. Hesap veya şifre tahmini olabilir. Başarısız deneme, erişim sağlandığı anlamına gelmez; kayıt tek başına hangi hizmetin denendiğini göstermez.`,
    en: (f) => `${f.n(/^(\d+) failed/) ?? "Many"} failed server logons (SSH/Windows) from this address this hour. Possible account or password guessing. Failed attempts do not mean access was obtained; this event alone does not identify the service.`,
  },
  VPS_RDP_ATTACK: {
    tr: (f) => `Uzak Masaüstü (RDP) ile şifre deneme saldırısı: bu saatte ${f.n(/(\d+) failed/) ?? "çok sayıda"} başarısız giriş, ${f.n(/from (\d+) address/) ?? "birçok"} farklı adresten. En çok deneyenler: ${f.n(/Most: (.+?)\.?$/) ?? "-"}. Saldırganlar hesap adını ve şifreyi tahmin etmeye çalışıyor.`,
    en: (f) => `Remote Desktop (RDP) password-guessing attack: ${f.n(/(\d+) failed/) ?? "many"} failed logons this hour from ${f.n(/from (\d+) address/) ?? "several"} addresses. Most active: ${f.n(/Most: (.+?)\.?$/) ?? "-"}.`,
  },
  VPS_IP_BLOCKED: {
    tr: (f) => f.n(/fail2ban \(([^)]+)\)/) ? `IP engellendi: ${f.n(IP) ?? "bir adres"} sunucuya saldırdığı için fail2ban (${f.n(/fail2ban \(([^)]+)\)/)}) tarafından yasaklandı; bu adres sunucunun hiçbir portuna ulaşamaz.` : `IP engellendi: ${f.n(IP) ?? "bir adres"} Uzak Masaüstü'ne (RDP) ${f.n(/after (\d+) failed/) ?? f.n(/(\d+) in 24 h/) ?? "defalarca"} kez yanlış şifre denedi; RDP koruması bu adresin RDP erişimini kapattı. Bu adresteki oyuncular oyuna ve siteye girmeye devam edebilir.`,
    en: (f) => f.n(/fail2ban \(([^)]+)\)/) ? `IP blocked: ${f.n(IP) ?? "an address"} was banned by fail2ban (${f.n(/fail2ban \(([^)]+)\)/)}) for attacking the server; it cannot reach any port of the server.` : `IP blocked: ${f.n(IP) ?? "an address"} failed Remote Desktop logons ${f.n(/after (\d+) failed/) ?? f.n(/(\d+) in 24 h/) ?? "repeatedly"} times; the RDP guard closed RDP for it. Players behind it can still play.`,
  },
  VPS_SSH_LOGIN: {
    tr: (f) => `Sunucuya SSH oturumu: ${f.who || "bir hesap"} bilinen bir adresten (${f.n(IP) ?? "?"}) anahtarla bağlandı.`,
    en: (f) => `SSH session on the server: ${f.who || "an account"} connected with a key from a known address (${f.n(IP) ?? "?"}).`,
  },
  VPS_SSH_LOGIN_NEW_ADDRESS: {
    tr: (f) => `Daha önce hiç görülmemiş bir adresten (${f.n(IP) ?? "?"}) sunucuya SSH oturumu açıldı: ${f.who || "?"}. Bu sen ya da yetkili bir kişi değilse SSH anahtarını hemen değiştir.`,
    en: (f) => `SSH session on the server from an address never seen before (${f.n(IP) ?? "?"}): ${f.who || "?"}. If this was not you or someone you trust, replace the SSH key now.`,
  },
  VPS_RDP_LOGIN: {
    tr: (f) => `Uzak Masaüstü (RDP) oturumu: ${f.who || "bir hesap"} bilinen bir adresten (${f.n(IP) ?? "?"}) bağlandı.`,
    en: (f) => `Remote Desktop session: ${f.who || "an account"} connected from a known address (${f.n(IP) ?? "?"}).`,
  },
  VPS_RDP_LOGIN_NEW_ADDRESS: {
    tr: (f) => `Daha önce hiç görülmemiş bir adresten (${f.n(IP) ?? "?"}) Uzak Masaüstü (RDP) oturumu açıldı: ${f.who || "?"}. Bu sen değilsen sunucunun şifresini hemen değiştir ve bağlı oturumları kapat.`,
    en: (f) => `Remote Desktop session from an address never seen before (${f.n(IP) ?? "?"}): ${f.who || "?"}. If this was not you, change the server password now and sign the session out.`,
  },
  VPS_ACCOUNT_CHANGED: {
    tr: (f) => `Sunucudaki Windows hesaplarında değişiklik (hesap oluşturma, şifre sıfırlama veya yönetici grubuna ekleme), yapan: ${f.who || "?"}. Bunu sen yapmadıysan sunucu ele geçirilmiş olabilir.`,
    en: (f) => `A Windows account on the server was created, reset or given more rights (by ${f.who || "?"}). If it wasn't you, the server may be compromised.`,
  },
  VPS_ACCOUNT_LOCKED: {
    tr: (f) => `Windows hesabı çok fazla yanlış şifre yüzünden kilitlendi: ${f.who || "?"}. Biri bu hesabın şifresini tahmin etmeye çalışıyor.`,
    en: (f) => `Windows account locked after too many wrong passwords: ${f.who || "?"}. Someone is guessing its password.`,
  },
  VPS_SECURITY_LOG_CLEARED: {
    tr: () => "Windows güvenlik günlüğü silindi. Saldırganlar izlerini gizlemek için bunu yapar; sen silmediysen bunu ciddi bir ihlal belirtisi say.",
    en: () => "The Windows Security log was cleared. Attackers do this to hide their tracks; treat it as a breach unless you did it.",
  },
  VPS_SERVICE_INSTALLED: {
    tr: (f) => `Sunucuya yeni bir Windows hizmeti kuruldu${f.n(/installed: ([^(.]+)/) ? `: ${f.n(/installed: ([^(.]+)/)!.trim()}` : ""}. Tanımadığın bir hizmet, saldırganın sunucuda kalıcı olma yöntemlerinden biridir.`,
    en: (f) => `A new Windows service was installed${f.n(/installed: ([^(.]+)/) ? `: ${f.n(/installed: ([^(.]+)/)!.trim()}` : ""}. Unknown services are a common way to stay on a hacked machine.`,
  },
  VPS_TASK_CREATED: {
    tr: () => "Yeni bir zamanlanmış görev oluşturuldu. Tanımadığın bir görev, saldırganın sunucuda kalıcı olma yöntemlerinden biridir.",
    en: () => "A new scheduled task was created. Unknown tasks are a common way to stay on a hacked machine.",
  },
  VPS_AUDIT_POLICY_CHANGED: {
    tr: (f) => `Windows denetim (kayıt tutma) ayarları değiştirildi, yapan: ${f.who || "?"}. Kayıtları kapatmak, saldırganların iz bırakmamak için yaptığı bir şeydir.`,
    en: (f) => `The Windows audit (logging) policy was changed by ${f.who || "?"}. Turning logging off is a way to avoid leaving traces.`,
  },
  VPS_MALWARE_DETECTED: {
    tr: (f) => `Microsoft Defender zararlı yazılım buldu${f.n(/(?:found|on) ([^ ].*?) at /) ? `: ${f.n(/(?:found|on) ([^ ].*?) at /)}` : ""}. Dosyanın nereden geldiğini kontrol et.`,
    en: (f) => `Microsoft Defender found malware${f.n(/(?:found|on) ([^ ].*?) at /) ? `: ${f.n(/(?:found|on) ([^ ].*?) at /)}` : ""}. Check where the file came from.`,
  },
  VPS_DEFENDER_WEAKENED: {
    tr: () => "Microsoft Defender korumasının bir parçası kapatıldı veya değiştirildi. Bunu sen yapmadıysan zararlı yazılım korumayı devre dışı bırakmaya çalışıyor olabilir.",
    en: () => "Part of Microsoft Defender's protection was turned off or changed. If you didn't do it, malware may be disabling protection.",
  },
  VPS_FIREWALL_CHANGED: {
    tr: (f) => `Windows Güvenlik Duvarı'nda kural veya ayar değişti${f.n(/"([^"]+)"/) ? `: “${f.n(/"([^"]+)"/)}”` : ""}${f.n(/ports ([^)]+)\)/) ? ` (portlar ${f.n(/ports ([^)]+)\)/)})` : ""}. İnternete yeni bir kapı açılmış olabilir; tanımıyorsan kontrol et.`,
    en: (f) => `A Windows Firewall rule or setting changed${f.n(/"([^"]+)"/) ? `: "${f.n(/"([^"]+)"/)}"` : ""}. A new door to the internet may have opened.`,
  },
  /* ---------------- System ---------------- */
  SYSTEM_UNEXPECTED_SHUTDOWN: { tr: () => "Sunucu düzgün kapanmadan yeniden başladı (elektrik kesintisi veya çökme).", en: () => "The VPS restarted without a clean shutdown (power loss or crash)." },
  SYSTEM_RESTART: { tr: (f) => `Sunucu yeniden başlatıldı veya kapatıldı (isteyen: ${f.n(/requested by ([^ (]+)/) ?? "?"}).`, en: (f) => `The server was restarted or shut down (requested by ${f.n(/requested by ([^ (]+)/) ?? "?"}).` },
  SYSTEM_SERVICE_CRASHED: { tr: (f) => `Bir Windows hizmeti beklenmedik şekilde durdu: ${f.n(/"([^"]+)"/) ?? "?"}.`, en: (f) => `A Windows service stopped unexpectedly: ${f.n(/"([^"]+)"/) ?? "?"}.` },
  SYSTEM_PROCESS_RESTART: { tr: (f) => `${f.n(/^(\S+) restarted/) ?? "Bir süreç"} yeniden başladı. Sürekli tekrarlıyorsa çökme döngüsü vardır.`, en: (f) => `${f.n(/^(\S+) restarted/) ?? "A process"} restarted. Repeats mean a crash loop.` },
  SYSTEM_PROCESS_DOWN: { tr: (f) => `${f.n(/^(\S+) is/) ?? "Bir süreç"} çalışmıyor; oyun veya site erişilemiyor olabilir.`, en: (f) => `${f.n(/^(\S+) is/) ?? "A process"} is not running; the game or the site may be down.` },
  SYSTEM_CPU_HIGH: { tr: () => "İşlemci 5 dakikadır %95'in üstünde; oyuncular gecikme yaşayabilir. Bir saldırı veya takılan bir süreç olabilir.", en: () => "CPU above 95% for 5 minutes; players may lag. Could be an attack or a stuck process." },
  SYSTEM_MEMORY_HIGH: { tr: () => "Bellek neredeyse dolu; süreçler çökebilir.", en: () => "Memory is almost full; processes may crash." },
  SYSTEM_DISK_LOW: { tr: () => "C: diskinde çok az boş yer kaldı; kayıtlar ve yedekler başarısız olabilir.", en: () => "Very little free space on C:; saves and backups may fail." },
  SYSTEM_BACKUP_FAILED: { tr: () => "Otomatik yedekleme başarısız oldu.", en: () => "An automatic backup failed." },
  SYSTEM_RESTORE_REFUSED: { tr: () => "Bir geri yükleme isteği reddedildi (imzası geçersiz veya çok eski). Biri yedek sistemini kandırmaya çalışmış olabilir.", en: () => "A restore request was refused (bad signature or too old). Someone may have tried to trick the backup agent." },
  SYSTEM_RESTORE_STARTED: { tr: () => "Yedekten geri yükleme başladı.", en: () => "A restore from backup started." },
  SYSTEM_RESTORE_DONE: { tr: () => "Yedekten geri yükleme tamamlandı.", en: () => "A restore from backup finished." },
  /* ---------------- Website ---------------- */
  SITE_RATE_LIMIT: {
    tr: (f) => { const p = LIMIT_PLACES.find(([k]) => f.d.includes(`(${k}`)); return `${p?.[1] ?? "Çok fazla deneme"}: ${f.n(/within (\d+) min/) ?? "?"} dakikada ${f.n(/after (\d+) attempts/) ?? "?"} deneme; ${f.n(/Blocked for (\d+) min/) ?? "?"} dakika engellendi. Şifre veya kod tahmini olabilir.`; },
    en: (f) => { const p = LIMIT_PLACES.find(([k]) => f.d.includes(`(${k}`)); return `${p?.[2] ?? "Too many attempts"}: ${f.n(/after (\d+) attempts/) ?? "?"} tries in ${f.n(/within (\d+) min/) ?? "?"} min; blocked for ${f.n(/Blocked for (\d+) min/) ?? "?"} min.`; },
  },
  LOGIN_FAILURES_IP: {
    tr: (f) => `Aynı adresten çok sayıda hatalı giriş: ${f.n(/^(\d+) failed/) ?? "birçok"} başarısız giriş; son denenen GrowID ${quote(f.n(/tried "?([^"]+)"?$/), "tr") || "?"}. Bir kişi birden çok hesabın şifresini deniyor olabilir.`,
    en: (f) => `Many failed logins from one address: ${f.n(/^(\d+) failed/) ?? "several"}; last GrowID tried ${quote(f.n(/tried "?([^"]+)"?$/), "en") || "?"}. Someone may be guessing passwords.`,
  },
  LOGIN_FAILURES: {
    tr: (f) => `Bir hesaba art arda yanlış şifre (${f.n(/^(\d+) wrong/) ?? "birçok"} kez): biri ${f.who ? `${f.who} hesabının` : "bu hesabın"} şifresini tahmin etmeye çalışıyor.`,
    en: (f) => `Repeated wrong passwords for ${f.who || "one account"} (${f.n(/^(\d+) wrong/) ?? "many"}): someone is guessing its password.`,
  },
  MULTI_ACCOUNT_IP: {
    tr: (f) => `Aynı adresten çok sayıda hesap: ${f.n(/^(\d+) (?:different accounts|accounts)/) ?? "birçok"} hesap ${/created/.test(f.d) ? "açıldı" : "giriş yaptı"}. Çoklu hesap (alt hesap) kullanımı olabilir.`,
    en: (f) => `Many accounts from one address: ${f.n(/^(\d+) (?:different accounts|accounts)/) ?? "several"} ${/created/.test(f.d) ? "created" : "signed in"}. Possible multi-accounting.`,
  },
  OTP_FAILURES: { tr: (f) => `Art arda yanlış iki adımlı doğrulama kodu (${f.n(/^(\d+) wrong/) ?? "birçok"} kez). Şifreyi bilen biri kodu tahmin etmeye çalışıyor olabilir.`, en: (f) => `Repeated wrong two-step codes (${f.n(/^(\d+) wrong/) ?? "many"}). Someone who knows the password may be guessing the code.` },
  PASSWORD_CHECK_FAILURES: { tr: () => "Açık bir oturumda art arda yanlış mevcut şifre (şifre değiştirme veya hesap silme). Oturum başkasının elinde olabilir.", en: () => "Repeated wrong current passwords in a signed-in session (password change or account deletion). The session may be in someone else's hands." },
  LOGIN_WHILE_BANNED: { tr: (f) => `Yasaklı bir hesaba doğru şifreyle giriş denendi${f.who ? `: ${f.who}` : ""}.`, en: (f) => `A banned account tried to sign in with the right password${f.who ? `: ${f.who}` : ""}.` },
  GAME_TOKEN_FORGED: { tr: () => "Sahte imzalı oyun giriş anahtarı (token) gönderildi: başkasının hesabına şifresiz girilmeye çalışılmış olabilir. İmza tutmadığı için reddedildi.", en: () => "A game login token with a forged signature was sent: an attempt to enter someone's account without the password. Refused." },
  SITE_GAME_TOKEN_INJECTION: { tr: () => "Oyun girişine kimlik veya yetki alanı eklenmeye çalışıldı: başka bir hesaba ya da yetkili rolüne geçme denemesi. Reddedildi.", en: () => "Identity or role fields were injected into the game login: an attempt to become another account or staff. Refused." },
  SITE_INVALID_REQUEST: { tr: (f) => `Formdan gelemeyecek, değiştirilmiş bir değer gönderildi${f.n(/^(\w+Action)/) ? ` (${f.n(/^(\w+Action)/)})` : ""}. Eski bir sayfa veya isteklerle oynanması olabilir.`, en: (f) => `A form value the page cannot send arrived${f.n(/^(\w+Action)/) ? ` (${f.n(/^(\w+Action)/)})` : ""}. An old page or a tampered request.` },
  SITE_FOREIGN_RESOURCE: { tr: (f) => `Başka bir oyuncuya ait bir kayıt üzerinde işlem denedi${f.n(/^(\w+Action)/) ? ` (${f.n(/^(\w+Action)/)})` : ""}. Engellendi; hesap değiştirdikten sonra kalan eski bir sayfa da olabilir.`, en: (f) => `Tried to act on another player's record${f.n(/^(\w+Action)/) ? ` (${f.n(/^(\w+Action)/)})` : ""}. Denied; a stale page after switching accounts can also cause it.` },
  SITE_PRIVILEGE_ESCALATION: { tr: (f) => `Yetkisi olmayan bir işlem denedi: ${f.n(/(\w+Action)/) ?? "yetkili işlemi"}. Engellendi.`, en: (f) => `Tried an action without the rights for it: ${f.n(/(\w+Action)/) ?? "a staff action"}. Denied.` },
  SITE_STAFF_NEW_ADDRESS: { tr: (f) => `Yetkili hesabı ${f.who ? `(${f.who}) ` : ""}daha önce hiç kullanmadığı bir adresten (${f.n(IP) ?? "?"}) giriş yaptı. O kişi değilse şifreyi değiştir ve tüm cihazlardan çıkış yap.`, en: (f) => `Staff account ${f.who || ""} signed in from an address it never used (${f.n(IP) ?? "?"}). If it wasn't them, change the password and sign out everywhere.` },
  SITE_MAIL_BUDGET: { tr: () => "E-posta gönderim sınırına ulaşıldı; doğrulama kodu gönderilmedi. Çok sayıda kod isteniyorsa e-posta bombardımanı denemesi olabilir.", en: () => "The mail budget was reached; a verification code was not sent. Many requests may mean mail bombing." },
  DUPLICATE_PAYMENT_RECEIPT: { tr: () => "Daha önce kullanılmış bir ödeme dekontu tekrar yüklendi. Aynı ödemeyle iki kez bakiye almaya çalışılıyor olabilir.", en: () => "A payment receipt that was already used was uploaded again. Possibly trying to get paid twice for one payment." },
  TOPUP_VELOCITY: { tr: () => "Kısa sürede çok sayıda bakiye yükleme isteği açıldı. İstekler inceleme gerektiriyor; bu kayıt tek başına kötüye kullanım kanıtı değildir.", en: () => "Many top-up requests in a short time. Review the requests; this alone does not prove abuse." },
  EXCHANGE_VELOCITY: { tr: () => "Kısa sürede çok sayıda OldToken takası yapıldı. Olağandışı işlem sıklığı inceleme gerektiriyor.", en: () => "Many OldToken exchanges in a short time. The unusual transaction rate needs review." },
  PAYOUT_VELOCITY: { tr: () => "Kısa sürede çok sayıda para çekme isteği açıldı. İsteklerin hesap sahibinden geldiğini kontrol et.", en: () => "Many payout requests in a short time. Check that they came from the account owner." },
  /* ---------------- Audit trail (site) ---------------- */
  TOPUP_REQUEST: { tr: () => "OldToken yükleme isteği oluşturuldu (dekont eklendi).", en: () => "An OldToken top-up request was created (receipt attached)." },
  TOPUP_APPROVED: { tr: () => "OldToken yükleme isteği onaylandı ve bakiye yüklendi.", en: () => "An OldToken top-up was approved and credited." },
  TOPUP_REJECTED: { tr: () => "OldToken yükleme isteği reddedildi.", en: () => "An OldToken top-up was rejected." },
  MARKET_PURCHASE: { tr: () => "Pazardan WL ile satın alma yapıldı.", en: () => "A market purchase was paid with WL." },
  EXCHANGE_PURCHASE: { tr: () => "OldToken ile oyun içi para alındı.", en: () => "In-game currency was bought with OldToken." },
  GAME_BIG_WIN: { tr: () => "OldDice'ta 1 BGL (10.000 WL) veya daha fazla net kazanç oldu (site WL bakiyesi).", en: () => "An OldDice game paid a net win of 1 BGL (10,000 WL) or more (website WL balance)." },
  PREMIUM_PURCHASE: { tr: () => "OldToken ile üyelik (Abonelik / Royal Grow Pass) alındı.", en: () => "A membership (Subscription / Royal Grow Pass) was bought with OldToken." },
  FOUNDER_TOKEN_GRANT: { tr: () => "Kurucu bir hesaba doğrudan OldToken ekledi veya düştü.", en: () => "The founder added or removed OldToken directly." },
  TOKEN_TRANSFER: { tr: () => "Oyuncular arasında OldToken transferi yapıldı.", en: () => "OldToken was transferred between players." },
  PAYOUT_REQUEST: { tr: () => "Para çekme isteği oluşturuldu.", en: () => "A payout was requested." },
  PAYOUT_PAID: { tr: () => "Para çekme isteği ödendi.", en: () => "A payout was paid." },
  PAYOUT_REJECTED: { tr: () => "Para çekme isteği reddedildi.", en: () => "A payout was rejected." },
  PAYMENT_ADDRESS_CHANGED: { tr: () => "Ödeme alma adresi değiştirildi. Bunu kurucu yapmadıysa ödemeler başka cüzdana gidebilir.", en: () => "The payment receiving address changed. If the founder didn't do it, payments could go to another wallet." },
  STORE_PRICES_CHANGED: { tr: () => "Mağaza fiyatları değiştirildi.", en: () => "Store prices were changed." },
  TOKEN_PACKS_CHANGED: { tr: () => "OldToken paketleri değiştirildi.", en: () => "OldToken packs were changed." },
  QUEST_REWARDS_CHANGED: { tr: () => "Görev ödülleri değiştirildi.", en: () => "Quest rewards were changed." },
  QUEST_REWARD: { tr: () => "Görev ödülü alındı.", en: () => "A quest reward was claimed." },
  BROADCAST_REQUEST: { tr: () => "Yetkili oyuna duyuru gönderdi.", en: () => "Staff sent an in-game broadcast." },
  SECURITY_REVIEW: { tr: () => "Bir güvenlik kaydı incelenip kapatıldı.", en: () => "A security event was reviewed." },
  SECURITY_SETTINGS: { tr: () => "Otomatik yasaklama ayarları değiştirildi.", en: () => "The automatic ban settings were changed." },
  SECURITY_RULE_CHANGE: { tr: () => "Bir güvenlik kuralının modu değiştirildi.", en: () => "A security rule's mode was changed." },
  STAFF_BAN: { tr: () => "Yetkili bir oyuncuyu yasakladı (site ve oyun).", en: () => "Staff banned a player (website and game)." },
  BAN_LIFTED: { tr: () => "Bir oyuncunun yasağı kaldırıldı.", en: () => "A player's ban was lifted." },
  AUTO_BAN: { tr: () => "Otomatik koruma, kanıtlanmış hileler yüzünden hesabı yasakladı.", en: () => "Automatic protection banned the account for proven cheating." },
  /* ---------------- Game server (anti-cheat and staff) ---------------- */
  PACKET_FLOOD: { tr: () => "Oyun sunucusuna çok kısa sürede çok fazla paket gönderildi (paket seli). Hile programı ya da sunucuyu yavaşlatma denemesi olabilir.", en: () => "Far too many packets in a short time (packet flood). A cheat tool or an attempt to slow the server down." },
  SPEED_HACK: { tr: () => "Beklenenden hızlı hareket algılandı. Hız hilesi şüphesi; ağ gecikmesi ve sunucu durumu da incelenmelidir.", en: () => "Faster movement than expected was observed. Possible speed cheating; network delay and server state also need review." },
  PUNCH_SPEED: { tr: () => "Beklenenden sık vuruş paketi alındı. Vuruş hilesi veya gecikmiş paketlerin topluca gelmesi olabilir.", en: () => "Hit packets arrived faster than expected. Possible punch-speed cheating or delayed packets arriving together." },
  REACH_HACK: { tr: () => "Uzak erişim hilesi: karakterin ulaşamayacağı uzaklıktaki bloklara dokunuldu.", en: () => "Reach hack: blocks out of the character's reach were touched." },
  NOCLIP: { tr: () => "Katı blokların içinden geçmeye benzeyen hareket algılandı. Noclip şüphesi; ağ ve dünya durumuyla birlikte incelenmelidir.", en: () => "Movement appeared to cross solid blocks. Possible noclip; review alongside network and world state." },
  ITEM_MAGNET: { tr: () => "Eşya mıknatısı hilesi: uzaktaki eşyalar toplandı.", en: () => "Item magnet: items were picked up from too far away." },
  ITEM_NOT_OWNED: { tr: () => "Sahip olunmayan bir eşya kullanılmaya, bırakılmaya veya takas edilmeye çalışıldı.", en: () => "Tried to use, drop or trade an item the player does not own." },
  INVALID_TILE: { tr: () => "Dünya sınırları dışında bir blok için istek gönderildi (değiştirilmiş istemci).", en: () => "A tile request outside the world (modified client)." },
  FORGED_PACKET: { tr: () => "Gerçek oyun istemcisinin gönderemeyeceği sahte bir paket geldi.", en: () => "A packet the real client cannot send arrived (forged)." },
  FORGED_DIALOG: { tr: () => "Oyuncuya hiç gösterilmemiş bir pencereye cevap gönderildi (sahte istek).", en: () => "An answer to a dialog the player was never shown (forged request)." },
  DIALOG_TAMPERED: { tr: () => "Bir pencerenin gizli verisi değiştirilerek geri gönderildi (istekle oynama).", en: () => "A dialog came back with its hidden data changed (tampering)." },
  FORGED_STAFF_COMMAND: { tr: () => "Yetkisi olmayan biri yetkili komutu çalıştırmaya çalıştı.", en: () => "Someone without the rights tried a staff command." },
  FORGED_STAFF_ITEM_GRANT: { tr: () => "Yetkisi olmayan biri eşya vermeye çalıştı.", en: () => "Someone without the rights tried to grant items." },
  CLIENT_INTEGRITY: { tr: () => "Oyun istemcisi değiştirilmiş görünüyor (hile istemcisi olabilir).", en: () => "The game client looks modified (possibly a cheat client)." },
  DUPLICATION_GUARD: { tr: () => "Eşya çoğaltma denemesi engellendi.", en: () => "An item duplication attempt was blocked." },
  SERVER_BAN: { tr: () => "Yetkili oyunda bir oyuncuyu yasakladı.", en: () => "Staff banned a player in the game." },
  SERVER_UNBAN: { tr: () => "Yetkili oyunda bir yasağı kaldırdı.", en: () => "Staff lifted a ban in the game." },
  SERVER_MUTE: { tr: () => "Yetkili oyunda bir oyuncuyu susturdu.", en: () => "Staff muted a player in the game." },
  SERVER_UNMUTE: { tr: () => "Yetkili oyunda bir susturmayı kaldırdı.", en: () => "Staff unmuted a player in the game." },
  SERVER_KICK: { tr: () => "Yetkili bir oyuncuyu oyundan attı.", en: () => "Staff kicked a player from the game." },
  WORLD_NUKE: { tr: () => "Yetkili bir dünyayı kapattı (nuke).", en: () => "Staff nuked a world." },
  WORLD_UNNUKE: { tr: () => "Yetkili bir dünyayı yeniden açtı.", en: () => "Staff un-nuked a world." },
  WORLD_CLEAR: { tr: () => "Bir dünya temizlendi.", en: () => "A world was cleared." },
  WORLD_RESET: { tr: () => "Yetkili bir dünyayı sıfırlayıp yepyeni bir dünyaya çevirdi (/resetworld).", en: () => "Staff reset a world to a brand-new one (/resetworld)." },
  WORLD_KICK: { tr: () => "Bir oyuncu dünyadan atıldı (/kick).", en: () => "A player was kicked from a world (/kick)." },
  WORLD_PULL: { tr: () => "Bir oyuncu dünyada yanına çekildi (/pull).", en: () => "A player was pulled in a world (/pull)." },
  WORLD_BAN: { tr: () => "Bir oyuncu dünyadan 1 saat yasaklandı (/ban, World Ban veya Ban Wand).", en: () => "A player was banned from a world for an hour (/ban, World Ban or the Ban Wand)." },
  GROW_PASS_CLAIM: { tr: () => "Oyuncu Grow Pass ödülü aldı.", en: () => "A player claimed a Grow Pass reward." },
  PLAYER_REPORT: { tr: () => "Bir oyuncu başka bir oyuncuyu wrench menüsünden raporladı.", en: () => "A player reported another player from the wrench menu." },
  STAFF_FREEZE: { tr: () => "Yetkili bir oyuncuyu wrench menüsünden dondurdu.", en: () => "Staff froze a player from the wrench menu." },
  WL_BANK_DEPOSIT: { tr: () => "Oyuncu World Lock Bank'a World Lock yatırdı.", en: () => "A player deposited World Locks in the World Lock Bank." },
  WL_BANK_WITHDRAW: { tr: () => "Oyuncu World Lock Bank'tan World Lock çekti.", en: () => "A player withdrew World Locks from the World Lock Bank." },
  LEGENDARY_QUEST: { tr: () => "Oyuncu bir Legendary Quest tamamladı.", en: () => "A player completed a Legendary Quest." },
  MARVELOUS_MISSION: { tr: () => "Oyuncu bir Marvelous Mission tamamladı.", en: () => "A player completed a Marvelous Mission." },
  TRADE_COMPLETE: { tr: () => "Oyunda takas tamamlandı.", en: () => "A trade was completed in the game." },
  STORE_PURCHASE: { tr: () => "Oyun mağazasından satın alma yapıldı.", en: () => "A purchase in the game store." },
  WEBSITE_DELIVERY: { tr: () => "Siteden oyuna eşya teslim edildi.", en: () => "Items were delivered from the website to the game." },
  STAFF_ITEM_GRANT: { tr: () => "Yetkili bir oyuncuya eşya verdi.", en: () => "Staff granted items to a player." },
  PREMIUM_ACTIVATED: { tr: () => "Oyuncu oyunda bir Abonelik / Royal Grow Pass tokeni kullandı.", en: () => "A player used a Subscription / Royal Grow Pass token in the game." },
  WORLD_CHANGE_OF_ADDRESS: { tr: () => "İki dünyanın adı Change of Address ile takas edildi.", en: () => "Two worlds swapped names with a Change of Address." },
  BROADCAST: { tr: () => "Oyunda duyuru yayınlandı.", en: () => "A broadcast was shown in the game." },
};

/** The sentence for an event; unknown kinds get a generic one with the stored detail. */
export function explainSecurityEvent(event: ExplainInput, locale: string): string {
  const lang: Lang = locale === "tr" ? "tr" : "en";
  const d = String(event.detail ?? "");
  const facts: Facts = {
    d,
    n: (re) => { const m = d.match(re); return m ? (m[1] ?? m[0]).trim() : null; },
    who: String(event.actor || event.growid || ""),
  };
  const entry = Object.hasOwn(E, event.kind) ? E[event.kind] : null;
  if (entry) return entry[lang](facts);
  const what = event.kind.toLowerCase().replace(/_/g, " ");
  return lang === "tr" ? `Güvenlik kaydı (${what})${d ? `: ${d}` : "."}` : `Security event (${what})${d ? `: ${d}` : "."}`;
}

/** Kinds with a written description (tests check every emitted kind is covered). */
export const EXPLAINED_KINDS = Object.keys(E);
