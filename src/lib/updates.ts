/**
 * WHAT'S NEW - the update notes, in one place.
 *
 * The panel page shows the latest one at the top every time a player opens
 * it (older ones fold away below), and the same notes go into the in-game
 * gazette: the bank job mirrors `gazetteText()` into server_control.gazette
 * once a minute (src/lib/wl-bank.ts), the game shows it in the gazette
 * (server/include/onVariant/RequestGazette.cpp).
 *
 * Every release adds an entry at the TOP. English and Turkish are written out;
 * other languages see the English text. `staff` lines are shown to staff only
 * (on the website and in the game's gazette): players never see what staff got.
 */
import { OLDDICE_PUBLIC } from "@/lib/features";

export type UpdateNote = {
  id: string;
  /** ISO date of the release */
  date: string;
  title: { en: string; tr: string };
  items: { en: string[]; tr: string[] };
  /** Staff-only lines */
  staff?: { en: string[]; tr: string[] };
  /**
   * OldDice's part of the note, left out while OldDice is off the website (src/lib/features.ts):
   * `all` hides the whole note, `lines` the lines at these places (the same in en and tr),
   * `title` stands in for a title that names OldDice.
   */
  dice?: { all?: true; lines?: number[]; title?: { en: string; tr: string } };
};

/** The notes players see: OldDice's notes and lines only while OldDice is on the website. */
function withoutDice(note: UpdateNote): UpdateNote[] {
  const d = note.dice;
  if (!d) return [note];
  if (d.all) return [];
  const keep = (_: string, i: number) => !d.lines?.includes(i);
  return [{ ...note, title: d.title ?? note.title, items: { en: note.items.en.filter(keep), tr: note.items.tr.filter(keep) } }];
}

const ALL_UPDATES: UpdateNote[] = [
  {
    id: "2026-11-23-b",
    date: "2026-11-23",
    title: { en: "Event banners in the gazette, a new home page and a bigger Discord", tr: "Gazetede event afişleri, yeni ana sayfa ve büyüyen Discord" },
    items: {
      en: [
        "The gazette's banner follows the event running now - every Growtopia event has its own OldGrowtopia banner, in the game and on the website. Your game downloads them once.",
        "A new home page: a living Growtopia sky, the event running now, live numbers and how to start on every device.",
        "Discord: new members are welcomed in #welcome and sign the rules with one button; boosters get a thank-you, the server has new emojis, stickers, an animated icon and live stats channels.",
        "Discord voice channels are moderated: the bot listens for swearing, hate and illegal talk (nothing is recorded; only lines that break the rules reach staff). New commands: /events, /rules, /help.",
      ],
      tr: [
        "Gazetenin afişi o an süren evente göre değişiyor - her Growtopia eventinin oyunda ve sitede kendi OldGrowtopia afişi var. Oyun bunları bir kez indiriyor.",
        "Yeni ana sayfa: canlı bir Growtopia gökyüzü, süren event, canlı sayılar ve her cihazda nasıl başlanacağı.",
        "Discord: yeni üyeler #welcome kanalında karşılanıyor ve kuralları tek düğmeyle kabul ediyor; boost basanlara teşekkür, yeni emojiler, çıkartmalar, hareketli simge ve canlı istatistik kanalları.",
        "Discord sesli kanalları denetleniyor: bot küfür, nefret söylemi ve yasa dışı konuşmaları dinliyor (hiçbir şey kaydedilmiyor; sadece kural ihlalleri yetkililere gidiyor). Yeni komutlar: /events, /rules, /help.",
      ],
    },
  },
  {
    id: "2026-11-23-a",
    date: "2026-11-23",
    title: { en: "Every event brings its own goods: Thanksgiving Week starts now", tr: "Her event kendi eşyalarını getiriyor: Thanksgiving Week başladı" },
    items: {
      en: [
        "Thanksgiving Week (November 23 - 29): Organic Turkey Feathers drop from broken blocks, Turkey Rushes come more often, and from Friday to Sunday every block drops twice the gems. Store: Turkey Hunting Pack and the Black Friday Black Box.",
        "Valentine's Week drops Golden Booty Chests, St. Patrick's Week Cloverleafs and Lucky Clovers, the Lunar New Year Fortune Cookies, Halloween Week Halloween Gift Boxes and Grow4Good its Gift Hampers from broken blocks.",
        "Anniversary Week: Party Poppers from blocks and Anniversary Parties in busy worlds; a Party-In-A-Box starts a party wherever you open it (Mega Party Pack in the store).",
        "Player Appreciation Week gives a gift at your first login each day; UbiWeek brings UbiCrates and the Super Pineapple Party pineapples, each with its own store pack. The Harvest Festival gets the Harvest Pack.",
      ],
      tr: [
        "Thanksgiving Week (23 - 29 Kasım): kırılan bloklardan Organic Turkey Feather düşüyor, Turkey Rush daha sık geliyor, cuma - pazar her blok iki kat gem düşürüyor. Mağazada: Turkey Hunting Pack ve Black Friday Black Box.",
        "Valentine's Week kırılan bloklardan Golden Booty Chest, St. Patrick's Week Cloverleaf ve Lucky Clover, Lunar New Year Fortune Cookie, Halloween Week Halloween Gift Box, Grow4Good da Gift Hamper düşürüyor.",
        "Anniversary Week: bloklardan Party Popper ve kalabalık dünyalarda Anniversary Party; Party-In-A-Box açtığın yerde parti başlatıyor (mağazada Mega Party Pack).",
        "Player Appreciation Week her günün ilk girişinde hediye veriyor; UbiWeek UbiCrate, Super Pineapple Party ananas getiriyor, her birinin kendi mağaza paketi var. Harvest Festival'a Harvest Pack geldi.",
      ],
    },
  },
  {
    id: "2026-11-22-g",
    date: "2026-11-22",
    dice: { lines: [0], title: { en: "The Growtopia Store, world events and game icons", tr: "Growtopia Mağazası, dünya eventleri ve oyun simgeleri" } },
    title: { en: "Item cases, the Growtopia Store and world events", tr: "Eşya kasaları, Growtopia Mağazası ve dünya eventleri" },
    items: {
      en: [
        "OldDice item cases: the prize is a game item that goes straight into your backpack (e.g. 99% Dirt, 1% Rayman's Fist).",
        "The Growtopia Store on the site: Royal Grow Pass, Dungeon Pass, Scrolls Value Pack, Road To Glory, every gem pack and the VIP subscriptions for OldToken.",
        "Surprise world events: Gem Rain, Lucky Drop, Pinata Bash and Turkey Rush start in busy worlds.",
        "Every item has its game icon in OldPricer; GrowIDs are written in the game's own font.",
      ],
      tr: [
        "OldDice eşya kasaları: ödül doğrudan çantana giden bir oyun eşyası (ör. %99 Dirt, %1 Rayman's Fist).",
        "Sitede Growtopia Mağazası: Royal Grow Pass, Dungeon Pass, Scrolls Value Pack, Road To Glory, bütün gem paketleri ve VIP abonelikler OldToken ile.",
        "Sürpriz dünya eventleri: kalabalık dünyalarda Gem Yağmuru, Şanslı Düşüş, Pinata Bash ve Hindi Akını başlıyor.",
        "OldPricer'da her eşyanın oyundaki simgesi var; GrowID'ler oyunun kendi yazı tipiyle yazılıyor.",
      ],
    },
  },
  {
    id: "2026-11-22-f",
    date: "2026-11-22",
    dice: { all: true },
    title: { en: "OldDice: more cases, more slot machines, flashier wins", tr: "OldDice: daha çok kasa, daha çok slot, daha gösterişli kazançlar" },
    items: {
      en: [
        "Eight new cases (16 in all) and two new slot machines: Fruit Garden (wins often) and Dragon Hoard (up to 2,000x).",
        "Wins rain World, Diamond and Blue Gem Locks and the win banner counts up; the bet box is easier to use in every game.",
      ],
      tr: [
        "Sekiz yeni kasa (toplam 16) ve iki yeni slot makinesi: Meyve Bahçesi (sık kazandırır) ve Ejder Hazinesi (2.000×'e kadar).",
        "Kazançlarda World, Diamond ve Blue Gem Lock yağıyor, kazanç afişi sayarak artıyor; bahis kutusu bütün oyunlarda daha kolay.",
      ],
    },
  },
  {
    id: "2026-11-22-e",
    date: "2026-11-22",
    dice: { all: true },
    title: { en: "OldDice: Slots, Baccarat, Hi-Lo and auto play", tr: "OldDice: Slot, Baccarat, Hi-Lo ve otomatik oynatma" },
    items: {
      en: [
        "Three new games: Slots with Growtopia items (up to 1,000x), Baccarat (Player, Banker, Tie) and Hi-Lo (guess higher or lower, cash out any time). All provably fair like the others.",
        "Auto play: repeat your last round 10, 25 or 100 times with one click; stop it any time.",
      ],
      tr: [
        "Üç yeni oyun: Growtopia eşyalarıyla Slot (1.000×'e kadar), Baccarat (Oyuncu, Kasa, Beraberlik) ve Hi-Lo (yüksek mi alçak mı, istediğin an çek). Hepsi diğerleri gibi doğrulanabilir.",
        "Otomatik oynatma: son turunu tek tıkla 10, 25 ya da 100 kez tekrarla; istediğin an durdur.",
      ],
    },
  },
  {
    id: "2026-11-22-d",
    date: "2026-11-22",
    title: { en: "Crypto top-ups and withdrawals: pick the coin and network", tr: "Kripto yükleme ve çekme: coin ve ağ seçimi" },
    items: {
      en: [
        "OldToken top-ups and withdrawals now let you pick the coin (USDT, USDC, BTC, ETH, LTC, TRX, SOL, BNB, DOGE) and the network with their real logos; your withdrawal address is checked against the network as you type and remembered.",
      ],
      tr: [
        "OldToken yükleme ve çekmede artık coin'i (USDT, USDC, BTC, ETH, LTC, TRX, SOL, BNB, DOGE) ve ağı gerçek logolarıyla seçiyorsun; çekim adresin yazarken ağa göre kontrol edilir ve hatırlanır.",
      ],
    },
  },
  {
    id: "2026-11-22-c",
    date: "2026-11-22",
    dice: { lines: [0, 1], title: { en: "OldPricer, a narrower side menu, more OldToken packs", tr: "OldPricer, daha dar kenar menü, daha çok OldToken paketi" } },
    title: { en: "Crash for everyone, a live feed, OldPricer", tr: "Herkesin Crash'i, canlı akış, OldPricer" },
    items: {
      en: [
        "OldDice Crash is now one round for everyone: bet during the countdown, the rocket lifts off for all players at once, cash out before it blows up. The list under the rocket shows everyone in the round.",
        "A live feed under the games shows every player's latest rounds (names partly hidden). Bets go up to 100 BGL, with + and - buttons.",
        "Prices are now OldPricer. The side menu shows Growtopia items and is narrower; the OldToken store has more packs and an amount picker.",
      ],
      tr: [
        "OldDice Crash artık herkes için tek tur: geri sayımda bahsini yap, roket bütün oyuncular için aynı anda kalkar, patlamadan çek. Roketin altındaki listede o turdaki herkes görünür.",
        "Oyunların altındaki canlı akışta herkesin son turları görünür (isimler kısmen gizli). Bahisler 100 BGL'ye kadar, + ve - düğmeleriyle.",
        "Fiyatlar artık OldPricer. Kenar menüde Growtopia eşyaları var ve daha dar; OldToken mağazasında daha fazla paket ve adet seçimi var.",
      ],
    },
  },
  {
    id: "2026-11-22-b",
    date: "2026-11-22",
    dice: { all: true },
    title: { en: "OldDice: live Crash, bets in DL/BGL, a soil look", tr: "OldDice: canlı Crash, DL/BGL bahis, toprak görünümü" },
    items: {
      en: [
        "The games of chance are now called OldDice, and the game area matches the site's dirt theme.",
        "Crash: auto cash out has an on/off switch. With it off the rocket flies live and you press Cash out whenever you like; if it blows up first, the bet is lost.",
        "The bet box takes World, Diamond or Blue Gem Locks: pick the lock and type 1 for 1 BGL (the field shows the matching lock icon).",
        "The daily loss limit has an on/off switch and starts switched off; limits that were used up have been reset.",
      ],
      tr: [
        "Şans oyunlarının adı artık OldDice; oyun alanı sitenin toprak temasına uygun hale geldi.",
        "Crash: otomatik çekmenin aç/kapa düğmesi var. Kapalıyken roket canlı uçar, istediğin an Çek'e basarsın; roket önce patlarsa bahis gider.",
        "Bahis kutusu World, Diamond ya da Blue Gem Lock ile yazılır: kilidi seç, 1 BGL için 1 yaz (kutuda seçtiğin kilidin simgesi görünür).",
        "Günlük kayıp limitinin aç/kapa düğmesi var ve başta kapalı; dolmuş limitler sıfırlandı.",
      ],
    },
  },
  {
    id: "2026-11-22-a",
    date: "2026-11-22",
    dice: { lines: [2] },
    title: { en: "One lock wallet: your backpack and website balance are the same", tr: "Tek kilit cüzdanı: çantan ve site bakiyen artık aynı" },
    items: {
      en: [
        "The World, Diamond and Blue Gem Locks in your backpack and your website WL balance are now one wallet. Your old website balance was added to your backpack once and your backpack locks to your website balance once, so both show the same total.",
        "Locks you get or spend on the website (market, OldToken exchange) arrive in or leave your backpack within a second while you are in a world; locks you trade, drop, pick up or spend in the game change your website balance the same way.",
        "A bet in the games of chance placed while you are in a world is taken from your backpack first. If your backpack is full, website locks wait and arrive once you make room (wrench yourself > World Lock Wallet shows what is waiting).",
      ],
      tr: [
        "Çantandaki World, Diamond ve Blue Gem Lock'lar ile site WL bakiyen artık tek cüzdan. Eski site bakiyen bir kez çantana, çantandaki kilitler de bir kez site bakiyene eklendi; ikisi de aynı toplamı gösterir.",
        "Sitede aldığın ya da harcadığın kilitler (market, OldToken takası) bir dünyadayken 1 saniye içinde çantana gelir ya da çantandan çıkar; oyunda takas ettiğin, attığın, aldığın ya da harcadığın kilitler de site bakiyeni aynı şekilde değiştirir.",
        "Bir dünyadayken şans oyunlarında yaptığın bahis önce çantandan alınır. Çantan doluysa siteden gelen kilitler bekler, yer açınca kendiliğinden gelir (kendine wrench > World Lock Wallet bekleyenleri gösterir).",
      ],
    },
  },
  {
    id: "2026-11-21-d",
    date: "2026-11-21",
    dice: { all: true },
    title: { en: "Games of chance: 12 games and new animations", tr: "Şans oyunları: 12 oyun ve yeni animasyonlar" },
    items: {
      en: [
        "Nine new games next to roulette, cases and the wheel: Crash, Reme (Growtopia rules), Limbo, Coin Flip, Towers, Mines, Dice, Keno and Plinko, picked from a new game lobby.",
        "Every game got new animations and sounds (sound and fast mode switches at the top). Cases: four new cases with safe and risky prize tables, and up to 4 cases open at once.",
        "Still WL only, still provably fair: Mines and Towers take their whole board from the round's seed when it starts, and the check box recomputes every game.",
      ],
      tr: [
        "Rulet, kasa ve çarkın yanına dokuz yeni oyun: Crash, Reme (Growtopia kuralları), Limbo, Yazı Tura, Kule, Mayın, Zar, Keno ve Plinko; hepsi yeni oyun lobisinden seçilir.",
        "Tüm oyunlara yeni animasyonlar ve sesler geldi (üstte ses ve hızlı mod düğmeleri). Kasalar: güvenli ve riskli ödül tablolu dört yeni kasa, aynı anda 4 kasaya kadar açma.",
        "Yine yalnızca WL ve yine doğrulanabilir: Mayın ve Kule tahtasını tur başlarken tohumdan alır, doğrulama kutusu her oyunu yeniden hesaplar.",
      ],
    },
  },
  {
    id: "2026-11-21-c",
    date: "2026-11-21",
    dice: { all: true },
    title: { en: "Games of chance: roulette, cases and a wheel", tr: "Şans oyunları: rulet, kasa ve çark" },
    items: {
      en: [
        "New on the website (menu > Games): roulette, four cases and a wheel with three risk levels, all animated. They are played with your website WL balance (WL/DL/BGL); OldToken is never used and winnings stay WL.",
        "For players aged 18 or older only. Every round is provably fair (you can recompute it from the seeds), and the page has a daily loss limit and self-exclusion.",
      ],
      tr: [
        "Sitede yeni (menü > Şans Oyunları): rulet, dört kasa ve üç risk seviyeli çark, hepsi animasyonlu. Site WL bakiyenle (WL/DL/BGL) oynanır; OldToken kullanılmaz, kazançlar WL olarak kalır.",
        "Yalnızca 18 yaş ve üzeri içindir. Her tur doğrulanabilir (tohumlardan kendin hesaplayabilirsin); sayfada günlük kayıp limiti ve kendini engelleme var.",
      ],
    },
  },
  {
    id: "2026-11-21-b",
    date: "2026-11-21",
    title: { en: "Android app fixed", tr: "Android uygulaması düzeltildi" },
    items: {
      en: [
        "The first OldGrowtopia Android app stopped at the age screen with \"Please check your Internet connection\". The new app on the How to connect page fixes it. It replaces the normal Growtopia app: uninstall Growtopia and the old OldGrowtopia app first, then install the new one. Your official Growtopia account is not deleted.",
      ],
      tr: [
        "İlk OldGrowtopia Android uygulaması yaş ekranında \"Please check your Internet connection\" hatasında kalıyordu. Nasıl bağlanırım sayfasındaki yeni uygulama bunu düzeltiyor. Normal Growtopia uygulamasının yerine kurulur: önce Growtopia'yı ve eski OldGrowtopia uygulamasını sil, sonra yenisini kur. Resmi Growtopia hesabın silinmez.",
      ],
    },
  },
  {
    id: "2026-11-21-a",
    date: "2026-11-21",
    title: { en: "Permanent Supporters, an Android app and video guides", tr: "Süresiz Supporter, Android uygulaması ve videolu rehberler" },
    items: {
      en: [
        "Supporter and Super Supporter are permanent now and nothing is bought: when your approved OldToken top-ups reach 15 OT in total you become a Supporter, at 50 OT a Super Supporter - in the game and on the website, for good. Memberships that were running stay, without an end date.",
        "Android: Growtopia on Android only trusts the phone's own certificates, so the old certificate + Hosts Go method could never work. Download the OldGrowtopia app from the How to connect page instead - no certificate, Hosts Go or VPN, and it installs next to your normal Growtopia.",
        "How to connect: every device now has a video guide (iPhone, Android, Windows, Mac), also on Discord in #how-to-connect-server. The Mac tool installs the certificate too now.",
      ],
      tr: [
        "Supporter ve Super Supporter artık süresiz ve satın alınmıyor: onaylanan OldToken yüklemelerinin toplamı 15 OT'ye ulaşınca Supporter, 50 OT'ye ulaşınca Super Supporter olursun - oyunda ve sitede, süresiz. Süren üyelikler bitiş tarihi olmadan devam ediyor.",
        "Android: Android'deki Growtopia yalnızca telefonun kendi sertifikalarına güvendiği için eski sertifika + Hosts Go yolu hiç çalışamıyordu. Bunun yerine Nasıl bağlanırım sayfasından OldGrowtopia uygulamasını indir - sertifika, Hosts Go veya VPN gerekmez, normal Growtopia'nın yanına ayrı kurulur.",
        "Nasıl bağlanırım: her cihazın artık videolu anlatımı var (iPhone, Android, Windows, Mac), Discord'da #how-to-connect-server kanalında da. Mac aracı artık sertifikayı da kuruyor.",
      ],
    },
  },
  {
    id: "2026-11-20-a",
    date: "2026-11-20",
    title: { en: "No more short freezes", tr: "Kısa donmalar giderildi" },
    items: {
      en: [
        "The game could freeze for a few seconds - sometimes much longer - several times an hour: movement, chat and punches all waited, and a chat line sent during a freeze seemed to go nowhere. The server was waiting on the website's bookkeeping (the public chat record and the status page); that work now runs in the background and the game never waits for it.",
      ],
      tr: [
        "Oyun saatte birkaç kez birkaç saniye, bazen çok daha uzun süre donabiliyordu: hareket, sohbet ve vuruşlar bekliyor, donma sırasında yazılan mesaj gitmemiş gibi görünüyordu. Sunucu, sitenin kayıt işlerini (herkese açık sohbet kaydı ve durum sayfası) bekliyordu; bu işler artık arka planda yürüyor ve oyun onları hiç beklemiyor.",
      ],
    },
  },
  {
    id: "2026-11-15-a",
    date: "2026-11-15",
    title: { en: "/renderworld: a picture of your world", tr: "/renderworld: dünyanın resmi" },
    items: {
      en: [
        "World owners can type /renderworld in a World Locked world to take a picture of it, as in Growtopia. After a warning, the picture goes up at oldgrowtopia.com/worlds/<world name>.png for anyone to see, with you and everyone who has access to the world shown underneath.",
        "The picture is drawn from the game's own textures, the sky included, and blocks join their neighbours as they do in the game. A world can be rendered once a day.",
        "Under the picture everyone stands head to feet in what they wear - shirt, pants, shoes and the item in their hand - with their flag before their name, as in Growtopia's world pictures.",
      ],
      tr: [
        "Dünya sahipleri, World Lock'lu bir dünyada /renderworld yazarak dünyanın resmini çekebilir; tıpkı Growtopia'daki gibi. Bir uyarıdan sonra resim oldgrowtopia.com/worlds/<dünya adı>.png adresine konur ve herkes görebilir; altında sen ve dünyaya erişimi olan herkes gösterilir.",
        "Resim, gökyüzü dahil oyunun kendi dokularıyla çizilir ve bloklar oyundaki gibi komşularıyla birleşir. Bir dünya günde bir kez çizilebilir.",
        "Resmin altında herkes giydikleriyle - gömlek, pantolon, ayakkabı ve elindeki eşya - baştan ayağa durur; isimlerinin önünde bayrakları vardır, tıpkı Growtopia'nın dünya resimlerindeki gibi.",
      ],
    },
  },
  {
    id: "2026-11-12-a",
    date: "2026-11-12",
    title: { en: "Security and stability update", tr: "Güvenlik ve kararlılık güncellemesi" },
    items: {
      en: [
        "We tested the game server with hundreds of thousands of deliberately broken and hostile packets and fixed what turned up: a malformed favourite request could stop the whole server, and now no single packet can bring it down - a broken one is dropped and logged.",
        "Untradeable clothes can no longer be passed to other players through Mannequins or a Phone Booth in an unlocked world.",
        "Duct tape now also covers Mannequin signs, guild names and statements, door and adventure texts.",
        "Signs and door names keep the game's own length limits, so very long texts can't bloat a world anymore.",
      ],
      tr: [
        "Oyun sunucusunu yüz binlerce kasıtlı bozuk ve saldırgan paketle test ettik ve çıkan sorunları düzelttik: bozuk bir favori isteği tüm sunucuyu durdurabiliyordu; artık tek bir paket sunucuyu düşüremez - bozuk paket atılır ve kaydedilir.",
        "Takas edilemeyen kıyafetler artık Mannequin'ler veya kilitsiz dünyadaki Phone Booth üzerinden başka oyunculara geçirilemiyor.",
        "Duct tape artık Mannequin yazılarını, guild adı ve açıklamasını, kapı ve adventure yazılarını da kapsıyor.",
        "Tabelalar ve kapı adları oyunun kendi uzunluk sınırlarına uyuyor; çok uzun yazılar artık bir dünyayı şişiremiyor.",
      ],
    },
  },
  {
    id: "2026-11-10-a",
    date: "2026-11-10",
    title: { en: "Supporter and Super Supporter memberships", tr: "Supporter ve Super Supporter üyelikleri" },
    items: {
      en: [
        "The website's memberships are now Supporter (2 OT a month) and Super Supporter (6 OT a month), and they count in the game: while your membership runs you are a Supporter or Super Supporter there too - the big name and wrench, recycling for gems, cheaper broadcasts, more skin colours, and with Super Supporter /warp, the cheapest broadcasts and every supporter skin. Topping up OldToken alone no longer makes you a Supporter.",
        "The membership's market perks stay the same (listings, prices and price history, OldToken quests and gifts, priority support).",
        "Staff player pages show the membership's name, roles in plain words and the player's game memberships (Supporter, 1-Year Subscription, Royal Grow Pass).",
      ],
      tr: [
        "Sitedeki üyelikler artık Supporter (ayda 2 OT) ve Super Supporter (ayda 6 OT) ve oyunda da geçerli: üyeliğin sürdükçe oyunda da Supporter veya Super Supporter'sın - büyük isim ve anahtar, geri dönüşümden gem, daha ucuz yayınlar, daha fazla ten rengi; Super Supporter ile /warp, en ucuz yayınlar ve tüm supporter tenleri. Sadece OldToken yüklemek artık Supporter yapmıyor.",
        "Üyeliğin pazar ayrıcalıkları aynı kaldı (ilanlar, fiyatlar ve fiyat geçmişi, OldToken görevleri ve hediyeleri, öncelikli destek).",
        "Yetkili oyuncu sayfalarında üyeliğin adı, rollerin anlaşılır adları ve oyuncunun oyun üyelikleri (Supporter, 1 Yıllık Abonelik, Royal Grow Pass) görünüyor.",
      ],
    },
  },
  {
    id: "2026-11-08-c",
    date: "2026-11-08",
    title: { en: "The rings work like in Growtopia, Bedrock and Main Door in /find, a faster server", tr: "Yüzükler Growtopia'daki gibi, /find'da Bedrock ve Main Door, daha hızlı sunucu" },
    items: {
      en: [
        "The Carnival's rings now do what they do in Growtopia: Ring Of Force punches harder (Punch Power), Ring Of Winds lets you glide down, The One Ring makes you invisible (wings and clothes too, no more doubled wings), Ring Of Water makes you fireproof, swim fast and turn light blue, Ring of Wisdom gives a 10% chance of double XP, Ring of Nature makes the trees you plant grow 2% faster, Ring of Range reaches three tiles further in your own worlds, Ring Of Savings makes Golden Tickets 10% cheaper, and every ring shows its mod messages.",
        "Bedrock, the Main Door and Data Bedrock are now in /find: the game's own list always leaves them out, so they have their own buttons in its first window.",
        "A world holds at most 100 players at once, as in Growtopia (staff can always enter).",
        "Load-tested: the server kept 1,000 players online at once, and 250 players in a single world, with no disconnects and commands answered in about 5 ms. Saving players and worlds is now spread out so it never holds the game up, and crowded worlds send movement more efficiently.",
      ],
      tr: [
        "Carnival yüzükleri artık Growtopia'daki gibi çalışıyor: Ring Of Force daha sert vuruyor (Punch Power), Ring Of Winds ile süzülerek iniyorsun, The One Ring seni görünmez yapıyor (kanatlar ve kıyafetler de; artık kanatlar çift görünmüyor), Ring Of Water ateşe dayanıklı yapıyor, suda hızlı yüzdürüyor ve açık maviye boyuyor, Ring of Wisdom %10 ihtimalle iki kat XP veriyor, Ring of Nature diktiğin ağaçları %2 hızlı büyütüyor, Ring of Range kendi dünyalarında üç kare daha uzağa erişiyor, Ring Of Savings Golden Ticket'ları %10 ucuzlatıyor ve her yüzük mod mesajlarını gösteriyor.",
        "Bedrock, Main Door ve Data Bedrock artık /find'da: oyunun kendi listesi onları hep dışarıda bıraktığı için ilk pencerede kendi butonları var.",
        "Bir dünyaya Growtopia'daki gibi aynı anda en fazla 100 oyuncu girebiliyor (yetkililer her zaman girebilir).",
        "Yük testi yapıldı: sunucu aynı anda 1.000 oyuncuyu ve tek bir dünyada 250 oyuncuyu kopma olmadan taşıdı, komutlar yaklaşık 5 ms'de yanıtlandı. Oyuncu ve dünya kayıtları artık oyunu hiç bekletmeyecek şekilde dağıtılıyor, kalabalık dünyalarda hareket daha verimli gönderiliyor.",
      ],
    },
  },
  {
    id: "2026-11-08-b",
    date: "2026-11-08",
    title: { en: "A new look and a timer for the Starter Farmer Pack", tr: "Starter Farmer Pack'e yeni görünüm ve süre etiketi" },
    items: {
      en: [
        "The Starter Farmer Pack now uses the same picture as Growtopia's own packs: the Farm Pack's farmers, cow, chicken and tractor under its own title.",
        "Its button now has the store's clock tag: the hours left until you can buy it again (it can be bought once every 24 hours), or Ready! when you can.",
        "Trashing items gives gems only to Supporters and Super Supporters (their Recycle Tool), as in Growtopia; for everyone else the Trash tool just destroys the items.",
      ],
      tr: [
        "Starter Farmer Pack artık Growtopia'nın kendi paketleriyle aynı resmi kullanıyor: Farm Pack'in çiftçileri, ineği, tavuğu ve traktörü, kendi başlığıyla.",
        "Butonunda artık marketin saat etiketi var: tekrar alabilmen için kalan saat (24 saatte bir alınabiliyor), alınabilir olduğunda Ready!.",
        "Trash ile eşya atmak artık Growtopia'daki gibi yalnızca Supporter ve Super Supporter'lara gem veriyor (Recycle Tool); diğer herkes için Trash eşyayı sadece yok ediyor.",
      ],
    },
  },
  {
    id: "2026-11-08-a",
    date: "2026-11-08",
    title: { en: "The September season of the Grow Pass", tr: "Grow Pass'in September sezonu" },
    items: {
      en: [
        "The store's \"SEPTEMBER SEASON IS HERE!\" banner now sits alone on its row right under Featured, as in the real store (the Starter Farmer Pack used to squeeze it), and tapping it opens the Grow Pass.",
        "The Starter Farmer Pack has a new picture drawn like the other packs: the store's own title font and crisp Chandelier, World Lock and Magic Bell icons.",
        "The September season is here: Item Of The Season Battalion Chestplate (High Jump + Speedy, \"Hunting!\") and the Royal Battalion Chestplate, 24s7's Sunset Shades, and the Constellation Wrench Style and Decoration on the season's tiers of the 36-tier track.",
        "The Grow Pass window has the real Rewards, Tasks and Leaderboard tabs, the season banner and the perks. Royal Grow Pass members earn double Grow Pass Points and claim 5,500 Gems a day right in the window.",
        "Grow Pass Leaderboard: the three players with the most points when a month ends wear the Gold, Silver or Bronze Grow Royal of the Month Title for the whole next month.",
        "Wrench Customization works: put a Wrench Style and Decoration you own on the wrench next to your name, everyone in the world sees it.",
        "Every wearable with a Speedy mod now really makes you faster.",
      ],
      tr: [
        "Marketteki \"SEPTEMBER SEASON IS HERE!\" banner'ı artık gerçek marketteki gibi Featured'ın hemen altında kendi satırında duruyor (Starter Farmer Pack onu sıkıştırıyordu); dokununca Grow Pass açılıyor.",
        "Starter Farmer Pack'in resmi diğer paketler gibi yeniden çizildi: marketin kendi başlık yazı tipi ve net Chandelier, World Lock ve Magic Bell ikonları.",
        "September sezonu geldi: Item Of The Season Battalion Chestplate (High Jump + Speedy, \"Hunting!\") ve Royal Battalion Chestplate, 24s7'nin Sunset Shades'i, Constellation Wrench Style ve Decoration 36 kademeli yolun sezon kademelerinde.",
        "Grow Pass penceresinde gerçek oyundaki Rewards, Tasks ve Leaderboard sekmeleri, sezon banner'ı ve ayrıcalıklar var. Royal Grow Pass üyeleri iki kat Grow Pass puanı kazanıyor ve günlük 5.500 Gem'i doğrudan pencereden alıyor.",
        "Grow Pass Leaderboard: ay bittiğinde en çok puanı olan üç oyuncu bütün bir sonraki ay Gold, Silver veya Bronze Grow Royal of the Month unvanını taşıyor.",
        "Wrench Customization çalışıyor: sahip olduğun Wrench Style ve Decoration'ı isminin yanındaki anahtara takabiliyorsun, dünyadaki herkes görüyor.",
        "Speedy modu olan her giyilebilir eşya artık seni gerçekten hızlandırıyor.",
      ],
    },
  },
  {
    id: "2026-11-07-l",
    date: "2026-11-07",
    title: { en: "Auction Block, fossils, Adventure Pack, Phone Booth, Mannequin, Security Camera...", tr: "Auction Block, fosiller, Adventure Pack, Phone Booth, Mannequin, Security Camera..." },
    items: {
      en: [
        "Phone Booth: punch it from inside to swap your whole outfit with the one stored in it (Presto-Change-o!); wrench it to empty it. Only the world owner can use it.",
        "Mannequin: wrench it to dress it from your backpack, take clothes off it and write its sign.",
        "Security Camera: wrench it to see who entered and left the world and who took or dropped what, with the real game's switches (hide the owner, admins or people without access). Up to 8 a world.",
        "Heart Monitor: it belongs to whoever places it and beats while they are online.",
        "Dear John Tractor: it harvests the fully grown trees you drive over, slowly (\"Tractors are not speedy.\").",
        "The Auction Block works: the world owner puts a tradeable item up for 1, 3 or 12 hours with a starting price in World Locks; others wrench it and raise by 1, 10 or 100 World Locks (paid with the locks they carry and held until the end; an outbid player gets theirs back). A bid in the last minute resets the clock to one minute. The winner gets the item and the owner the World Locks; the block turns Sold Out. Nobody can edit the world while an auction runs.",
        "Fossils: Fossil Rocks appear in place of Rocks in busy worlds. Tap one carefully with a Rock Hammer until you unearth the fossil (hit it again and it breaks), free it with a Rock Chisel, polish the dropped Fossil with a Fossil Brush, then dissolve it in a Fossil Prep Station (an hour to a day) for an Amber Block, a Dino Ribcage, a Dinosaur Mask, a T-Rex Skull, a Stone Spear and more - polished fossils give the better ones.",
        "Adventure Pack: visitors pick up Adventure Items by punching them (and lose them when they leave); a Gateway To Adventure tells its story and shows buttons that can need or use up those items (+, -, # and & selectors) and lead to Path Markers or doors by ID; a Torch on an Adventure Brazier flips the Adventure Barriers for 10 seconds, just for that player.",
      ],
      tr: [
        "Phone Booth: içindeyken vurunca üstündeki kıyafetin tamamı içindekiyle yer değiştiriyor (Presto-Change-o!); wrench ile boşaltılıyor. Yalnızca dünya sahibi kullanabiliyor.",
        "Mannequin: wrench ile çantandaki kıyafetleri giydirebiliyor, çıkarabiliyor ve tabelasını yazabiliyorsun.",
        "Security Camera: wrench ile dünyaya kimin girip çıktığını, kimin ne alıp bıraktığını görebiliyorsun; gerçek oyundaki ayarlarla (sahibi, adminleri veya erişimi olmayanları gizle). Bir dünyada en fazla 8 tane.",
        "Heart Monitor: koyan kişinin oluyor ve o çevrimiçiyken atıyor.",
        "Dear John Tractor: üstünden geçtiğin tam büyümüş ağaçları hasat ediyor, yavaşça (\"Tractors are not speedy.\").",
        "Auction Block çalışıyor: dünya sahibi takas edilebilir bir eşyayı 1, 3 veya 12 saatliğine World Lock cinsinden başlangıç fiyatıyla açık artırmaya koyuyor; diğerleri wrench yapıp 1, 10 veya 100 World Lock artırıyor (üstlerindeki kilitlerle ödeniyor ve sonuna kadar tutuluyor; geçilen oyuncunun teklifi geri dönüyor). Son dakikadaki teklif süreyi bir dakikaya geri alıyor. Kazanan eşyayı, sahibi World Lock'ları alıyor; blok Sold Out oluyor. Açık artırma sürerken dünyada kimse değişiklik yapamıyor.",
        "Fosiller: kalabalık dünyalarda Rock yerine Fossil Rock çıkıyor. Rock Hammer ile dikkatlice vurup fosili ortaya çıkar (bir daha vurursan kırılır), Rock Chisel ile kurtar, düşen Fossil'i Fossil Brush ile parlat, sonra Fossil Prep Station'da (bir saatle bir gün arası) erit: Amber Block, Dino Ribcage, Dinosaur Mask, T-Rex Skull, Stone Spear ve daha fazlası - parlatılmış fosiller daha iyilerini veriyor.",
        "Adventure Pack: ziyaretçiler Adventure Item'lara vurarak onları alıyor (dünyadan çıkınca kaybediyorlar); Gateway To Adventure hikâyesini anlatıyor ve bu eşyaları isteyen veya harcayan butonlar gösteriyor (+, -, # ve & seçicileri), ID ile Path Marker'lara veya kapılara götürüyor; Adventure Brazier'a Torch ile gelince Adventure Barrier'lar o oyuncu için 10 saniye ters dönüyor.",
      ],
    },
  },
  {
    id: "2026-11-07-k",
    date: "2026-11-07",
    title: { en: "The new store: seven tabs like the real game", tr: "Yeni market: gerçek oyundaki gibi yedi sekme" },
    items: {
      en: [
        "The store now has Growtopia's current layout: Gems & VIP, Player Items, World Building, Activities, Creativity, Grow Tokens and Grow Vouchers, with the real game's pictures, prices and order.",
        "New in the store: all 29 Creativity packs (Farm, Vegas, City, Wild West, Superhero, Fashion, Sportsball, Game, Steampack, Painter's, CyBot packs and more), the Surgery packs, Galactic Goodies, Fishin' Pack, Fish Trainin' Pack, Crime Wave, Zombie Defense, B.O.O. Training, Ghost Hunter's and Chemsynth packs, the Contact Lens and Eye Drop packs, the Advertisers Pack, GrowShow Ads TV and the Pristine Scanner. The Auction Block is in the store too and is coming soon (it takes no gems until then).",
        "Packs with random contents give what the real ones give: a random superhero outfit, 20 random paint buckets, 10 random lenses or CyBlock commands, a random CyBot, 5 each of 5 random Superpower Cards...",
        "Grow Vouchers buy the Royal Grow Pass, Soulbinder, Ancestral Plane, the Corrupted Set, Guardian Charm, 200 Small Seed Packs or 10 Vending Machines. The Pet Battle Pack can be bought once and now really gives its items.",
        "Soulbinder gives Punch Range and Build Range, Guardian Charm High Jump and Punch Range; every wearable with a High Jump or Slowfall mod now really gives it. The Ancestral Plane weather works, a Tackle Box gives bait every two days, and a Ghost Hunter's Crate drops its Ghost Jars and bonus when broken.",
        "Fish Tank Ports work: the world owner wrenches one (on a Fish Tank) to put up to 10 fish from the backpack into the tank, where they swim, take them back, and make perfect fish glow. A GrowShow TV gives 5 prizes a day (a Surgery or Locked and Loaded Gatcha); only one Ad Control Block fits in a world.",
      ],
      tr: [
        "Market artık Growtopia'nın güncel düzeninde: Gems & VIP, Player Items, World Building, Activities, Creativity, Grow Tokens ve Grow Vouchers; gerçek oyundaki resimler, fiyatlar ve sırayla.",
        "Markette yeni: 29 Creativity paketinin hepsi (Farm, Vegas, City, Wild West, Superhero, Fashion, Sportsball, Game, Steampack, Painter's, CyBot paketleri ve daha fazlası), Surgery paketleri, Galactic Goodies, Fishin' Pack, Fish Trainin' Pack, Crime Wave, Zombie Defense, B.O.O. Training, Ghost Hunter's ve Chemsynth paketleri, Contact Lens ve Eye Drop paketleri, Advertisers Pack, GrowShow Ads TV ve Pristine Scanner. Auction Block da markette görünüyor ve yakında geliyor (o zamana kadar gem almıyor).",
        "Rastgele içerikli paketler gerçeğindeki gibi veriyor: rastgele süper kahraman kıyafeti, 20 rastgele boya kovası, 10 rastgele lens veya CyBlock komutu, rastgele bir CyBot, 5 rastgele Superpower Card'dan 5'er tane...",
        "Grow Voucher ile Royal Grow Pass, Soulbinder, Ancestral Plane, Corrupted Set, Guardian Charm, 200 Small Seed Pack veya 10 Vending Machine alınabiliyor. Pet Battle Pack bir kez alınabiliyor ve artık eşyalarını gerçekten veriyor.",
        "Soulbinder Punch Range ve Build Range, Guardian Charm High Jump ve Punch Range veriyor; High Jump veya Slowfall modu olan her giyilebilir eşya artık bunu gerçekten veriyor. Ancestral Plane havası çalışıyor, Tackle Box iki günde bir yem veriyor, Ghost Hunter's Crate kırılınca Ghost Jar'larını ve bonusunu düşürüyor.",
        "Fish Tank Port çalışıyor: dünya sahibi Fish Tank üstündeki porta wrench yapıp çantasından en fazla 10 balığı tanka koyabiliyor (içeride yüzüyorlar), geri alabiliyor ve mükemmel balıkları parlatabiliyor. GrowShow TV günde 5 ödül veriyor (Surgery veya Locked and Loaded Gatcha); bir dünyaya yalnızca bir Ad Control Block konabiliyor.",
      ],
    },
  },
  {
    id: "2026-11-07-j",
    date: "2026-11-07",
    title: { en: "Starter Farmer Pack fixed, staff names on locks", tr: "Starter Farmer Pack düzeltildi, kilitlerde yetkili isimleri" },
    items: {
      en: [
        "The Starter Farmer Pack now looks like the other item packs, costs 1 Gem and is bought like any pack: tap it to see what's inside, then Buy - the items go straight to your backpack.",
        "Punching a lock, and the \"World Locked by\" line when you enter a world, show a staff owner in their role colour with @, like their name tag.",
      ],
      tr: [
        "Starter Farmer Pack artık diğer item packler gibi görünüyor, 1 gem ve her paket gibi alınıyor: üstüne basınca içindekiler görünüyor, Buy'a basınca eşyalar doğrudan çantana geliyor.",
        "Bir kilide vurunca ve dünyaya girerken çıkan \"World Locked by\" satırında yetkili sahipler isim etiketlerindeki gibi rol renginde ve @ ile görünüyor.",
      ],
    },
  },
  {
    id: "2026-11-07-i",
    date: "2026-11-07",
    title: { en: "Store: Buy with OldToken and the Starter Farmer Pack", tr: "Market: OldToken ile al ve Starter Farmer Pack" },
    items: {
      en: [
        "The in-game store's packs that were priced in USD (Road To Glory, Gem Abundance, Gem Bounty, It's Rainin' Gems, Gem Fountain, Chest o' Gems, the Scrolls Value Pack and the Dungeon Pass) now say \"Buy with OldToken\" and open the OldGrowtopia store on the website. The online shop button opens it too.",
        "New: the Starter Farmer Pack, first in the store's featured row for accounts in their first month. It costs 1 Gem and can be bought once every 24 hours: 200 each of 12 farmables (Chandelier, Laser Grid, Pepper Tree, Pinball Bumper, Fish Tank, Sugar Cane, Rice, Venus Guytrap, Treasure Chest, High Tech Block, Sorcerer Stone, Magic Bell), a Pickaxe, 10 World Locks, 200 Wooden Platforms and Teeny Angel Wings. What doesn't fit in the backpack is put down next to you.",
      ],
      tr: [
        "Oyun içi marketteki USD fiyatlı paketler (Road To Glory, Gem Abundance, Gem Bounty, It's Rainin' Gems, Gem Fountain, Chest o' Gems, Scrolls Value Pack ve Dungeon Pass) artık \"Buy with OldToken\" yazıyor ve sitedeki OldGrowtopia mağazasını açıyor. Online mağaza düğmesi de oraya gidiyor.",
        "Yeni: Starter Farmer Pack - hesabının ilk ayındaki oyuncular için marketin öne çıkanlar sırasında ilk sırada. 1 gem, 24 saatte bir alınabiliyor: 12 farmable'dan 200'er tane (Chandelier, Laser Grid, Pepper Tree, Pinball Bumper, Fish Tank, Sugar Cane, Rice, Venus Guytrap, Treasure Chest, High Tech Block, Sorcerer Stone, Magic Bell), 1 Pickaxe, 10 World Lock, 200 Wooden Platform ve Teeny Angel Wings. Çantaya sığmayanlar yanına bırakılıyor.",
      ],
    },
  },
  {
    id: "2026-11-07-h",
    date: "2026-11-07",
    title: { en: "Staff tools: /clearworld, /ghost, /find", tr: "Yetkili araçları: /clearworld, /ghost, /find" },
    items: {
      en: [
        "/clearworld gives everything that was placed in the world (blocks, backgrounds, planted seeds, and what Display Blocks, Vending Machines and MAGPLANTs held) back to the backpack of whoever clears it; what doesn't fit is left next to them.",
        "With /ghost on, staff have no world edges: they can fly out past the sides and the top, and nothing pulls them back; with /ghost off the edge brings them back in.",
        "/find opens its first window again after an item is taken.",
      ],
      tr: [
        "/clearworld dünyaya konmuş her şeyi (bloklar, arka planlar, ekili tohumlar ve Display Block, Vending Machine, MAGPLANT içindekiler) temizleyen kişinin çantasına geri veriyor; sığmayanlar yanına bırakılıyor.",
        "/ghost açıkken yetkililer için dünya sınırı yok: yanlardan ve üstten dışarı çıkabiliyorlar, geri çekilmiyorlar; /ghost kapanınca sınır onları içeri alıyor.",
        "/find bir eşya alındıktan sonra yine ilk penceresiyle açılıyor.",
      ],
    },
    staff: {
      en: ["/clearworld: generated terrain (Dirt, Rock, Cave Background, Lava, Bedrock) is not given back."],
      tr: ["/clearworld: dünya oluşturulurken gelen zemin (Dirt, Rock, Cave Background, Lava, Bedrock) geri verilmez."],
    },
  },
  {
    id: "2026-11-07-g",
    date: "2026-11-07",
    title: { en: "Closer to the real game: ovens, piñatas, turkeys, Dimension Blocks", tr: "Gerçek oyuna daha yakın: fırınlar, piñatalar, hindiler, Dimension Block" },
    items: {
      en: [
        "Ovens now cook with the game's own heat (Low 3, Medium 6, High 9) and show each ingredient's state on the oven itself (Raw, Cold, Uncooked, Underdone, Cooked, Perfect, Well-Done, Overcooked, Burnt). A wrong recipe makes Bland Mush, a badly cooked one a Disgusting Mess; Gingerbread Cookies (95%+: a Gingerbread Man once the Growch's heart is big enough) and Magnifico Carne Guacamole (Bueno, Sabroso, Perfecto) can be cooked too.",
        "The Ultra Pinata and the Thanksgiving Turkeys take the game's own 42 hits and heal after 10 seconds without a hit; nobody can finish the piñata alone.",
        "Dimension Blocks now show for about half a second every five and a half seconds, like in the real game.",
      ],
      tr: [
        "Fırınlar artık oyunun kendi ısısıyla pişiriyor (Low 3, Medium 6, High 9) ve her malzemenin durumu fırının üstünde görünüyor (Raw, Cold, Uncooked, Underdone, Cooked, Perfect, Well-Done, Overcooked, Burnt). Yanlış tarif Bland Mush, kötü pişen yemek Disgusting Mess olur; Gingerbread Cookie (%95+ ve Growch'un kalbi yeterince büyükse Gingerbread Man) ve Magnifico Carne Guacamole (Bueno, Sabroso, Perfecto) de pişirilebiliyor.",
        "Ultra Pinata ve Thanksgiving Turkey'ler oyunun kendi değeri olan 42 vuruşta düşüyor ve 10 saniye vurulmazsa iyileşiyor; piñatayı tek başına kimse bitiremiyor.",
        "Dimension Block'lar artık gerçek oyundaki gibi her beş buçuk saniyede bir yarım saniye kadar görünüyor.",
      ],
    },
  },
  {
    id: "2026-11-07-f",
    date: "2026-11-07",
    title: { en: "Cooking, CyBots, Piñatas and Turkeys", tr: "Yemek pişirme, CyBot'lar, Piñata ve Hindiler" },
    items: {
      en: [
        "Cooking: use ingredients on a Home Oven (or any oven). The first one asks Low, Medium or High heat; wrench the oven to see how each ingredient is doing and punch it when everything is Perfect. 28 recipes, spices count, a Master Chef's Oven forgives more, a Replicator sometimes doubles the food.",
        "CyBots (ShockBot, SpikeBot, ShooterBot, FlameBot, SearBot) can be placed: use CyBot Commands on them or add them in the wrench window, then press Start. Level 1 takes 5 commands, each level 5 more.",
        "Pinata Whistle: an Ultra Pinata speeds around the world through blocks for 90 seconds - smash it with friends; the last players to hit it get Cinco De Mayo prizes, a Lucky Pinata Hat a bonus one.",
        "Thanksgiving Bell: Thanksgiving Turkeys run around for 90 seconds; bash them for Dead Thanksgiving Turkeys. A Turkey Sucker sucks them in after a few punches (sometimes it explodes into Roasted or Organic Turkeys).",
        "Contact Lenses (red, green, blue, black) colour your pupils at a Bathroom Mirror - up to 8 layers; Contact Lens Cleaning Solution washes one out. The Party Popper now shoots its streamers.",
      ],
      tr: [
        "Yemek pişirme: malzemeleri Home Oven'a (ya da herhangi bir fırına) kullan. İlk malzemede Düşük, Orta veya Yüksek ateş seçilir; her malzemenin durumunu görmek için fırını wrench'le, hepsi Perfect olunca fırına vur. 28 tarif var, baharat miktarı önemli; Master Chef's Oven daha toleranslı, Replicator bazen yemeği ikiye katlar.",
        "CyBot'lar (ShockBot, SpikeBot, ShooterBot, FlameBot, SearBot) artık konabiliyor: CyBot Command'larını üstüne kullan ya da wrench penceresinden ekle, sonra Start'a bas. Level 1 5 komut alır, her seviye 5 fazla.",
        "Pinata Whistle: bir Ultra Pinata 90 saniye boyunca blokların içinden geçerek dünyada koşturur - arkadaşlarınla kır; ona son vuranlar Cinco De Mayo ödülleri alır, Lucky Pinata Hat takan ek bir ödül alır.",
        "Thanksgiving Bell: Thanksgiving Turkey'ler 90 saniye koşturur; vurarak Dead Thanksgiving Turkey kazan. Turkey Sucker birkaç vuruşta hindiyi içine çeker (bazen patlayıp Roasted ya da Organic Turkey verir).",
        "Contact Lens'ler (kırmızı, yeşil, mavi, siyah) Bathroom Mirror önünde göz bebeklerini boyar - 8 kata kadar; Contact Lens Cleaning Solution bir katı siler. Party Popper artık şeritlerini fırlatıyor.",
      ],
    },
  },
  {
    id: "2026-11-07-e",
    date: "2026-11-07",
    title: { en: "Dimension Blocks and the Geiger Charger light up", tr: "Dimension Block ve Geiger Charger canlandı" },
    items: {
      en: [
        "Dimension Blocks are invisible again and flicker into view for a moment every five seconds, like in Growtopia.",
        "Geiger Charger: a Dead Geiger Counter tapped in now shows inside the charger, its light blinking faster and faster as it charges, and the charger glows full when it's done - after one hour, every day.",
      ],
      tr: [
        "Dimension Block'lar yine görünmez; Growtopia'daki gibi her beş saniyede bir anlığına görünüp kayboluyor.",
        "Geiger Charger: içine koyduğun Dead Geiger Counter artık şarj aletinin içinde görünüyor, şarj oldukça ışığı gittikçe hızlı yanıp sönüyor ve bitince (bir saat sonra, her gün) dolu olarak parlıyor.",
      ],
    },
  },
  {
    id: "2026-11-07-d",
    date: "2026-11-07",
    title: { en: "Crowns, giants and a horsie", tr: "Taçlar, devler ve bir at" },
    items: {
      en: [
        "Winterfest Paper Crowns (red, green, silver, gold) now sit on your forehead for 5 minutes - use one on yourself or on a friend.",
        "Meat and Nutri-goop make you big for a moment; the Glove of the Giants makes you big and the Ring Of Shrinking makes you small while you wear them.",
        "Four Lucky Horseshoes tame an Irish Sport Horsie. A Mind Ghost's touch now really swaps left and right (it showed a pineapple shield before).",
      ],
      tr: [
        "Winterfest kâğıt taçları (kırmızı, yeşil, gümüş, altın) artık 5 dakika alnında duruyor - kendine ya da bir arkadaşına kullan.",
        "Meat ve Nutri-goop seni bir anlığına büyütür; Glove of the Giants takarken büyük, Ring Of Shrinking takarken küçük olursun.",
        "Dört Lucky Horseshoe bir Irish Sport Horsie evcilleştirir. Mind Ghost dokununca artık sağ ve sol gerçekten yer değiştiriyor (önceden ananas kalkanı görünüyordu).",
      ],
    },
  },
  {
    id: "2026-11-07-c",
    date: "2026-11-07",
    title: { en: "The Steam Engine runs", tr: "Steam Engine çalışıyor" },
    items: {
      en: [
        "Steam Engine: tap Nuclear Fuel into it - each one is 100 degrees. From 500 degrees it puffs steam every second toward the side it faces, through your steam blocks, and it cools a degree a second.",
      ],
      tr: [
        "Steam Engine: içine Nuclear Fuel koy - her biri 100 derece. 500 dereceden itibaren baktığı yöne her saniye buhar verir, buhar bloklarından geçer; saniyede bir derece soğur.",
      ],
    },
  },
  {
    id: "2026-11-07-b",
    date: "2026-11-07",
    title: { en: "Maladies", tr: "Hastalıklar (Malady)" },
    items: {
      en: [
        "Maladies are here. Now and then you catch one while doing something: Torn Punching Muscle (punching - weaker punches), Gem Cuts (picking up gems - you get half), Grumbleteeth (chatting - you only say m's and f's), Chicken Feet (walking - you jump lower), Broken Heart (doing surgery - more skill fails).",
        "Vile Vials (Lupus, Moldy Guts, Ecto-Bones, Chaos Infection, Fatty Liver, Brainworms) give one to whoever you throw them at - rarely a Vicious one. Brainworms: smaller fish; Chaos Infection: harder Startopia; Lupus: 8 minutes in Wolf World. They're also caught in Wolf World, from zombies, ghosts, Startopia and fishing.",
        "Only surgery cures it: lie on a Hospital Bed and have someone operate on you. You recover for 1 hour instead of 4 and may get the malady's rare prize (Punchy Fist, Gem Hair, Chicken Feet, Terrifying Toothface, Loving Halo, Chaos Corruption, Block o' Barf, Wormtouch, Snakewolf, Ghostking's Glory, The Fattenator); the surgeon gets Vaccine Drops. A UV Vaccine in hand makes Vicious ones easier. The Med-A-Check tells who has what. A malady also wears off by itself after 4 hours (8 for a Vicious one).",
      ],
      tr: [
        "Hastalıklar geldi. Bir şey yaparken arada bir kapıyorsun: Torn Punching Muscle (yumruk atarken - yumruklar zayıflar), Gem Cuts (gem toplarken - yarısını alırsın), Grumbleteeth (sohbet ederken - sadece m ve f dersin), Chicken Feet (yürürken - daha alçak zıplarsın), Broken Heart (ameliyat yaparken - daha çok el kayar).",
        "Vile Vial'ler (Lupus, Moldy Guts, Ecto-Bones, Chaos Infection, Fatty Liver, Brainworms) kime atarsan ona hastalığı verir - nadiren Vicious (ağır) olanını. Brainworms: daha küçük balık; Chaos Infection: daha zor Startopia; Lupus: Wolf World'de 8 dakika. Bunlar Wolf World, zombiler, hayaletler, Startopia ve balıkçılıktan da kapılabilir.",
        "Tek tedavi ameliyat: bir Hospital Bed'e yat, biri seni ameliyat etsin. 4 yerine 1 saat iyileşirsin ve hastalığın nadir ödülü çıkabilir (Punchy Fist, Gem Hair, Chicken Feet, Terrifying Toothface, Loving Halo, Chaos Corruption, Block o' Barf, Wormtouch, Snakewolf, Ghostking's Glory, The Fattenator); cerrah Vaccine Drop alır. Elde UV Vaccine varsa Vicious olanlar daha kolay. Med-A-Check kimde ne olduğunu gösterir. Hastalık 4 saat sonra (Vicious ise 8) kendiliğinden de geçer.",
      ],
    },
  },
  {
    id: "2026-11-07-a",
    date: "2026-11-07",
    title: { en: "Geiger Counters find things again", tr: "Geiger Counter yine buluyor" },
    items: {
      en: [
        "The radioactive source now always hides somewhere you can stand (it could end up in mid-air before, and then nobody could ever find it); building over it or digging it out moves it.",
        "The pulses speed up the closer you get, all the way - about 2 seconds apart at 30 tiles, 1 second at 15, and several a second on top of the source - like the game's own hint says.",
        "Winterfest Cracker: pull it with a friend - they get a paper crown, you get one of its goodies. And the last prize on many prize lists (villains, Startopia, Carnival, surgery, fishing...) could never be won before - now it can.",
      ],
      tr: [
        "Radyoaktif kaynak artık hep üstünde durulabilecek bir yere saklanıyor (önceden havada bir kareye düşebiliyordu ve o zaman kimse bulamıyordu); üstüne blok koyarsan ya da altını kazarsan yer değiştiriyor.",
        "Sinyaller yaklaştıkça sürekli hızlanıyor - 30 karede yaklaşık 2 saniyede bir, 15 karede saniyede bir, kaynağın üstündeyken saniyede birkaç kez - oyunun kendi ipucundaki gibi.",
        "Winterfest Cracker: bir arkadaşınla çek - o kâğıt taç alır, sen içinden bir hediye. Ayrıca birçok ödül listesindeki son ödül (kötü adamlar, Startopia, Karnaval, ameliyat, balık...) önceden hiç çıkmıyordu - artık çıkıyor.",
      ],
    },
  },
  {
    id: "2026-11-06-b",
    date: "2026-11-06",
    title: { en: "The Geiger Counter, all of it", tr: "Geiger Counter'ın tamamı" },
    items: {
      en: [
        "Geiger Counter: the rings keep coming while you stand still (they only came when you jumped or walked), and standing on the source finds it.",
        "The finds are Growtopia's own: Star Fuel, Nuclear Fuel, Radioactive Chemical, the seven Stuffs, the five Crystals, Glowstick, D Battery, Geiger Charger and Nerd Hair - plus a Ruby Shard in Valentine's Week, Tree Decorations in WinterFest, Shamrock Lights in St. Patrick's Week, the Rave Haze Light and Retro Record Block in Anniversary Week and 5 UbiTokens in UbiWeek.",
        "Geiger Day (the 5th of every month): counters charge in 15 minutes, Irradiated lasts 15, the Stuffs become Geiger V-Necks, Hazmat gear, the Digital Sign and Anime hair join the finds - and you might dig up H.R. Geiger, a supervillain with the Xenoid set.",
        "Geiger Charger works: the world owner taps a Dead Geiger Counter in, it charges in an hour (half the hand's speed), punch it out when it's done.",
        "GEIGERHILLS gives only Uranium Blocks and leaves your counter charged; with a Weather Machine - Comet every ring is green, and a find there earns Atomic Luck. A Dead Geiger Counter charges only while it's in your hand.",
      ],
      tr: [
        "Geiger Counter: halkalar artık sen dururken de geliyor (önceden yalnızca zıplarken ya da yürürken geliyordu), kaynağın üstünde durunca da buluyorsun.",
        "Bulunanlar Growtopia'nın kendi listesi: Star Fuel, Nuclear Fuel, Radioactive Chemical, yedi Stuff, beş Crystal, Glowstick, D Battery, Geiger Charger ve Nerd Hair - ayrıca Sevgililer Haftası'nda Ruby Shard, WinterFest'te Tree Decorations, St. Patrick Haftası'nda Shamrock Lights, Anniversary Week'te Rave Haze Light ve Retro Record Block, UbiWeek'te 5 UbiToken.",
        "Geiger Day (her ayın 5'i): sayaçlar 15 dakikada dolar, Irradiated 15 dakika sürer, Stuff'ların yerini Geiger V-Neck'ler alır, Hazmat seti, Digital Sign ve Anime saçlar da çıkar - ve Xenoid setini düşüren kötü adam H.R. Geiger'ı da kazıp çıkarabilirsin.",
        "Geiger Charger çalışıyor: dünya sahibi içine bir Dead Geiger Counter koyar, bir saatte dolar (elde dolmanın yarı hızı), dolunca yumrukla çıkarılır.",
        "GEIGERHILLS yalnızca Uranium Block verir ve sayacın boşalmaz; Weather Machine - Comet açıkken bütün halkalar yeşildir, orada bulunca Atomic Luck başarımı gelir. Dead Geiger Counter yalnızca elindeyken dolar.",
      ],
    },
  },
  {
    id: "2026-11-06-a",
    date: "2026-11-06",
    title: { en: "Fishing reels in, Geiger rings", tr: "Olta çekiliyor, Geiger halkaları" },
    items: {
      en: [
        "Fishing: punching when the water splashes now reels the fish in (a punch on open water used to do nothing).",
        "Geiger Counter: real signal rings around you instead of \"bip\" texts - red 15-30 tiles away, yellow 7.5-15, green 4-7.5, rapid green when you're very close. Irradiated players glow.",
      ],
      tr: [
        "Balık tutma: su sıçradığında yumruk atınca olta artık balığı çekiyor (açık suya atılan yumruk önceden hiçbir şey yapmıyordu).",
        "Geiger Counter: \"bip\" yazıları yerine etrafında gerçek sinyal halkaları - 15-30 kare kırmızı, 7.5-15 sarı, 4-7.5 yeşil, çok yakındayken hızlı yeşil. Radyasyon alan oyuncular parlıyor.",
      ],
    },
  },
  {
    id: "2026-11-02-c",
    date: "2026-11-02",
    title: { en: "Food buffs, Guild Potions and party snacks", tr: "Yemek etkileri, Guild iksirleri ve parti atıştırmalıkları" },
    items: {
      en: [
        "Food buffs (30 minutes): Homemade Fish Taco (a Gem every 5 lb of fish), Fish And Chips (5% larger fish), Apple Strudel (trees grow 5% faster), Berry Crepes (+30% Surgery XP), Deep-Fried Tropical Ice Cream (+50%), BBQ Bacon Burger (100 Gems a Villain), Arroz Con Pollo (10% chance of a Gem from blocks), Pineapple Turnover (triple XP from consumables), Gingerbread Cookie (10% triple XP), Pumpkin Pie (double GROWCH points), Chocolate Bunny (High Jump), Coconut Tart (+50 XP a ghost caught), Chips And Guacamole.",
        "Tea calms your nerves for 2 minutes, and Skill Spice now also halves surgery skill fails. Blood Truffle Biscuits: Punch Damage for 10 minutes. Janeway's Coffee, Neon Gum and Wasabi Peas make you faster.",
        "Guild Potions: when the guild leader drinks one, every member gets it for 12 hours (Gems, Blocks, Grow, Big Fish, Geiger) - even those who were away.",
        "Party Screamer shouts a party scream to everyone; Crushed Ice freezes; Date, Gruel, Coconut Mocktail and Orange Juice do their thing.",
      ],
      tr: [
        "Yemek etkileri (30 dakika): Homemade Fish Taco (her 5 lb balığa 1 Gem), Fish And Chips (%5 daha büyük balık), Apple Strudel (ağaçlar %5 hızlı büyür), Berry Crepes (ameliyattan +%30 XP), Deep-Fried Tropical Ice Cream (+%50), BBQ Bacon Burger (her kötü adama 100 Gem), Arroz Con Pollo (bloklardan %10 ihtimalle Gem), Pineapple Turnover (tüketilebilirlerden üç kat XP), Gingerbread Cookie (%10 üç kat XP), Pumpkin Pie (GROWCH'a çift puan), Chocolate Bunny (High Jump), Coconut Tart (yakalanan her hayalete +50 XP), Chips And Guacamole.",
        "Tea 2 dakika boyunca elini sakinleştirir; Skill Spice artık ameliyattaki hataları da yarıya indiriyor. Blood Truffle Biscuits: 10 dakika Punch Damage. Janeway's Coffee, Neon Gum ve Wasabi Peas seni hızlandırır.",
        "Guild iksirleri: lider içince bütün üyeler 12 saat boyunca etkiyi alır (Gems, Blocks, Grow, Big Fish, Geiger) - o an oyunda olmayanlar da.",
        "Party Screamer herkese bir parti çığlığı atar; Crushed Ice dondurur; Date, Gruel, Coconut Mocktail ve Orange Juice kendi hareketlerini yapar.",
      ],
    },
  },
  {
    id: "2026-11-02-b",
    date: "2026-11-02",
    title: { en: "Steam works, and the Spirit Storage Unit", tr: "Buhar çalışıyor, Spirit Storage Unit geldi" },
    items: {
      en: [
        "Steam: land on a Steam Stomper (or run through a Steam Revolver) and the jet runs through your tubes - straight when it can, otherwise right, otherwise left. Valves, funnels, crossovers, cranks, scramblers and collectors steer it.",
        "Steam opens and shuts Steam Doors, charges Steam Launchers, lights Steam Lamps and raises Steam Spikes from below, and makes Steam Vents hot.",
        "Spirit Storage Unit: drop Ghosts-In-A-Jar on it and send steam in from the side or below - 5% a ghost. Past 100% every ghost may overload it into a B.O.O. prize; a Boss Goo always does.",
        "Steam Crank: punch it to turn it; the wrench decides whether the public may.",
      ],
      tr: [
        "Buhar: Steam Stomper'a zıpla (ya da Steam Revolver'dan koşarak geç), buhar borularında ilerler - mümkünse düz, değilse sağa, o da olmazsa sola döner. Valf, huni, çapraz geçiş, krank, scrambler ve toplayıcılar yönünü değiştirir.",
        "Buhar Steam Door'ları açıp kapar, Steam Launcher'ı doldurur, Steam Lamp'ı ve Steam Spikes'ı alttan çalıştırır, Steam Vent'i ısıtır.",
        "Spirit Storage Unit: üstüne Ghost-In-A-Jar bırak, yandan ya da alttan buhar gönder - her hayalet %5. %100'ü geçince her hayalet onu patlatıp B.O.O. ödülü verebilir; Boss Goo her zaman patlatır.",
        "Steam Crank: yumrukla çevir; herkesin çevirip çeviremeyeceğini wrench ile seçersin.",
      ],
    },
  },
  {
    id: "2026-11-02-a",
    date: "2026-11-02",
    title: { en: "Spirit Boards, the Boss Ghost and the B.O.O. hotline", tr: "Spirit Board'lar, Boss Ghost ve B.O.O. hattı" },
    items: {
      en: [
        "Spirit Board: wrench it with a friend within 3 tiles. Ask what the spirit requires, wear the item it hints at, then show its mood together with an emote - 1 to 5 ghosts slip through.",
        "Dark Spirit Board (world owners only): five Growtopians around it. It may explode, let 6-8 ghosts out, or summon the Boss Ghost.",
        "Boss Ghost: power four Containment Field Power Nodes with Ghost-In-A-Jars at the corners of a rectangle and pull it in with Neutron Guns. Inside the field it loses health; outside it eats blocks. Hunters who stay get a Boss Goo.",
        "EctoJuicer: one extra Boss Goo from the next Boss Ghost you banish.",
        "Telephone 52368 calls the B.O.O.: for 15 World Locks they clear every ghost in your world.",
      ],
      tr: [
        "Spirit Board: 3 kare içinde bir arkadaşınla wrench'le. Ruha ne istediğini sor, ipucu verdiği eşyayı giyin, sonra ruh halini hep birlikte bir emote ile göster - 1 ila 5 hayalet çıkar.",
        "Dark Spirit Board (sadece dünya sahipleri): etrafında beş kişi olmalı. Patlayabilir, 6-8 hayalet çıkarabilir ya da Boss Ghost'u çağırabilir.",
        "Boss Ghost: dört Containment Field Power Node'u dikdörtgenin köşelerine koyup Ghost-In-A-Jar ile güç ver, Neutron Gun ile Boss'u alana çek. Alanın içinde canı azalır, dışında blokları yer. Sonuna kadar kalan avcılar Boss Goo alır.",
        "EctoJuicer: yendiğin bir sonraki Boss Ghost'tan fazladan bir Boss Goo.",
        "Telefon 52368 B.O.O.'yu arar: 15 World Lock karşılığında dünyandaki tüm hayaletleri temizlerler.",
      ],
    },
  },
  {
    id: "2026-11-01-d",
    date: "2026-11-01",
    title: { en: "Role Up food buffs, Flashback Flan, optional e-mail", tr: "Role Up yemekleri, Flashback Flan, isteğe bağlı e-posta" },
    items: {
      en: [
        "Gemonade (Sparkling Gems): +125 Gems a fish and +500 Gems a Startopia mission for 30 minutes.",
        "Skill Spice (Spicey Skills): half the skill fails in Startopia missions. Composer's Cookie shows the music notes.",
        "Glutton's Gazpacho makes the food buffs you eat afterwards last 30% longer. Gemmin' Juice: a 10% chance of double gems from blocks.",
        "Flashback Flan: use it on a block of your own world and it goes back into your backpack.",
        "Signing up no longer needs an e-mail code: the e-mail is optional, and you can verify it later in Settings.",
      ],
      tr: [
        "Gemonade (Sparkling Gems): 30 dakika boyunca her balıkta +125, her Startopia görevinde +500 gems.",
        "Skill Spice (Spicey Skills): Startopia görevlerinde başarısızlık yarıya iner. Composer's Cookie müzik notalarını gösterir.",
        "Glutton's Gazpacho sonra yediğin yemek etkilerini %30 uzatır. Gemmin' Juice: bloklardan %10 ihtimalle çift gems.",
        "Flashback Flan: kendi dünyandaki bir bloğa kullan, blok çantana geri döner.",
        "Kayıt için artık e-posta kodu gerekmiyor: e-posta isteğe bağlı, istersen daha sonra Ayarlar'dan doğrulayabilirsin.",
      ],
    },
  },
  {
    id: "2026-11-01-c",
    date: "2026-11-01",
    title: { en: "World sprays, Growlectables and snacks", tr: "Dünya spreyleri, Growlectables ve atıştırmalıklar" },
    items: {
      en: [
        "Ultra World Spray (30 days) and Deluxe World Spray (24 hours) grow every tree of your world at once - the world owner's to use.",
        "Growlectables: Food: Delectable for 30 minutes - a 25% chance of a second Growtoken from Crazy Jim's Daily Quest.",
        "Plain food and drink can be eaten (YUM!): Orange, Lemon, Corn, Tea, Popcorn, Ramune and more.",
        "Crafting ingredients (silk, wool, shards, ingots, stones, Chemsynth tools...) say what they are for instead of an error.",
        "The gem counter shows your whole count; HELL keeps its builds with its public World Lock and Signal Jammer in the corner.",
      ],
      tr: [
        "Ultra World Spray (30 gün) ve Deluxe World Spray (24 saat) dünyandaki tüm ağaçları bir anda büyütür - dünya sahibi kullanabilir.",
        "Growlectables: 30 dakika Food: Delectable - Crazy Jim'in Günlük Görevinden %25 ihtimalle ikinci Growtoken.",
        "Basit yiyecek ve içecekler yenebiliyor (YUM!): Orange, Lemon, Corn, Tea, Popcorn, Ramune ve dahası.",
        "Üretim malzemeleri (ipek, yün, kristal parçaları, külçeler, taşlar, Chemsynth aletleri...) hata yerine ne işe yaradığını söylüyor.",
        "Gems sayacı sayının tamamını gösteriyor; HELL yapılarını koruyor, köşesinde herkese açık World Lock ve Signal Jammer var.",
      ],
    },
  },
  {
    id: "2026-11-01-b",
    date: "2026-11-01",
    title: { en: "The old HELL, your gems and role skins", tr: "Eski HELL, gemsler ve rol tenleri" },
    items: {
      en: [
        "HELL is the old HELL again: an ordinary world under a starry night sky, with @Hamumu's jammed corner. Everyone builds there; nobody can lock it.",
        "The gem counter at the right shows your whole count (big counts were cut down to their first digits).",
        "Ghost-In-A-Jar and Mind-Ghost-In-A-Jar always release a Ghost and a Mind Ghost; Halloween Week's Ghost Sharks haunt the abandoned worlds.",
        "Worn items keep their tick and frame in the backpack.",
        "Role skins picked in the options are shown to everyone.",
        "Smoother play: collecting and dropping items no longer holds up the server.",
      ],
      tr: [
        "HELL yeniden eski HELL: yıldızlı gece göğü altında sıradan bir dünya, köşesinde @Hamumu'nun jammer'ı. Herkes inşa edebilir, kimse kilitleyemez.",
        "Sağdaki gems sayacı artık sayının tamamını gösteriyor (büyük sayılar ilk rakamlarına kesiliyordu).",
        "Ghost-In-A-Jar ve Mind-Ghost-In-A-Jar her zaman Ghost ve Mind Ghost salıyor; Halloween haftasının Ghost Shark'ları terk edilmiş dünyalarda.",
        "Giyili eşyaların çantadaki tik ve çerçevesi artık kaybolmuyor.",
        "Ayarlardan seçilen rol tenleri herkese görünüyor.",
        "Daha akıcı oyun: eşya toplamak ve bırakmak artık sunucuyu bekletmiyor.",
      ],
    },
  },
  {
    id: "2026-11-01-a",
    date: "2026-11-01",
    title: { en: "Ghosts, the old HELL and Android", tr: "Hayaletler, eski HELL ve Android" },
    items: {
      en: [
        "Ghosts are back: worlds nobody visited for days are haunted. Put on Spectral Goggles to see them, pull them with a Neutron Gun and Neutron Pack, and catch them in a Ghost Jar or Ghost Trap. A Ghost slimes you (Rubber Boots protect), a Mind Ghost swaps left and right (Foil Hat), Halloween Week brings Ghost Sharks, WinterFest the Ghost of Winterfest Past, and the Harvest Festival Ancestor Ghosts.",
        "Ghost-In-A-Jar and Mind-Ghost-In-A-Jar release a ghost, Ghost-Be-Gone clears the world, a switched-on Ghost Charm keeps new ghosts out and the Neutron Power Glove punches them away. Don't cross the beams!",
        "The old HELL is open to everyone: build and break there, but nobody can lock it.",
        "Tap your gems to open the store, and the gem count now goes up as you collect them. The backpack's STORE button works too.",
        "Social Portal: Trade History lists your last trades.",
        "Commands work with capital letters (/WARP, /Warp).",
        "How to connect: an Android guide (Hosts Go) and the official Growtopia downloads, on the website and on Discord.",
      ],
      tr: [
        "Hayaletler geri döndü: günlerdir kimsenin girmediği dünyalar perili oluyor. Görmek için Spectral Goggles tak, Neutron Gun ve Neutron Pack ile çek, Ghost Jar veya Ghost Trap ile yakala. Hayalet seni sümükler (Rubber Boots korur), Mind Ghost sağ ile solu değiştirir (Foil Hat korur), Halloween haftasında Ghost Shark, WinterFest'te Ghost of Winterfest Past, Harvest Festival'de Ancestor Ghost çıkar.",
        "Ghost-In-A-Jar ve Mind-Ghost-In-A-Jar bir hayalet salar, Ghost-Be-Gone dünyayı temizler, açık bir Ghost Charm yeni hayaletleri engeller, Neutron Power Glove onları yumrukla yok eder. Işınları çaprazlama!",
        "Eski HELL herkese açık: orada blok koyup kırabilirsin ama kimse kilitleyemez.",
        "Gemslerine dokununca market açılıyor ve topladıkça gems sayın artıyor. Çantadaki STORE düğmesi de çalışıyor.",
        "Social Portal: Trade History son takaslarını gösteriyor.",
        "Komutlar büyük harfle de çalışıyor (/WARP, /Warp).",
        "Nasıl bağlanırım: sitede ve Discord'da Android rehberi (Hosts Go) ve resmi Growtopia indirme bağlantıları.",
      ],
    },
    staff: {
      en: ["Staff accounts now use every player feature on the website too (market, cart, store, plans, quests, OldToken, payouts) next to the staff overview and tools."],
      tr: ["Yetkili hesapları artık sitedeki tüm oyuncu özelliklerini de kullanıyor (market, sepet, mağaza, planlar, görevler, OldToken, ödemeler); yetkili genel bakışı ve araçları da yerinde."],
    },
  },
  {
    id: "2026-10-31-a",
    date: "2026-10-31",
    title: { en: "The Gazette on the website", tr: "Gazete artık sitede" },
    items: {
      en: [
        "The website's news is now The OldGrowtopia Gazette, just like /news in the game: banner, the events running now and what's new.",
        "A cleaner, more compact player overview; your profile stays in the box at the top left.",
        "The profile picture no longer shows a \"?\" mask with No-Face: the face is simply gone, as in the game.",
      ],
      tr: [
        "Sitedeki haberler artık oyundaki /news gibi The OldGrowtopia Gazette: banner, şu an süren etkinlikler ve yenilikler.",
        "Daha sade ve derli toplu bir oyuncu genel bakışı; profilin sol üstteki kutuda.",
        "No-Face takınca profil resminde artık \"?\" maskesi çıkmıyor: oyundaki gibi yüz tamamen kayboluyor.",
      ],
    },
    staff: {
      en: [
        "The staff overview is now one list of collapsible rows: game server, needs attention, staff tools, users, controls, events, live activity, hardware.",
        "Staff accounts only see and use staff features: player pages (worlds, backpack, market, cart, plans, quests, OldToken) are closed to them.",
      ],
      tr: [
        "Yetkili genel bakışı artık tek liste halinde açılır satırlar: oyun sunucusu, ilgi bekleyenler, yetkili araçları, kullanıcılar, kontroller, etkinlikler, canlı hareketler, donanım.",
        "Yetkili hesapları yalnızca yetkili özelliklerini görür ve kullanır: oyuncu sayfaları (dünyalar, sırt çantası, market, sepet, planlar, görevler, OldToken) onlara kapalı.",
      ],
    },
  },
  {
    id: "2026-10-30-e",
    date: "2026-10-30",
    title: { en: "Startopia, the Game Generator and the Growch", tr: "Startopia, Game Generator ve Growch" },
    items: {
      en: [
        "Startopia: wrench your starship's Helm to go on a Star Voyage. Use the right Star Tools in order, deal with the trouble on the way, keep the hull, crew and reputation up, and win prizes and Buckazoids. The Reactor holds the Star Fuel, the Viewscreen shows your star stats, and better Helms, Reactors and Viewscreens open new sectors - all the way to Growlactus.",
        "Starship Blasts now come with a Helm, a Viewscreen and a Reactor.",
        "The Game Generator works: set the rules (teams, lives, time, goal score, points), give Game Blocks, Flags, Goals and Graves a team, and start a game - punch each other, smash blocks, capture flags.",
        "The Growch is back for WinterFest in GROWCH: tap him with Winter Gifts to grow his heart and unlock new WinterFest items for everyone.",
        "Legendary Quests: the PvP and Star Voyage steps now count for real.",
      ],
      tr: [
        "Startopia: yıldız gemindeki Helm'e wrench'le ve Star Voyage'a çık. Star Tool'ları doğru sırayla kullan, yoldaki belalarla uğraş, gövdeyi, mürettebatı ve itibarı ayakta tut; ödüller ve Buckazoid kazan. Reactor Star Fuel'ı tutar, Viewscreen yıldız istatistiklerini gösterir, daha iyi Helm, Reactor ve Viewscreen'ler yeni sektörleri açar - Growlactus'a kadar.",
        "Starship Blast'ler artık Helm, Viewscreen ve Reactor ile geliyor.",
        "Game Generator çalışıyor: kuralları ayarla (takımlar, can, süre, hedef skor, puanlar), Game Block, Flag, Goal ve Grave'lere takım ver ve oyunu başlat - birbirinize vurun, blok kırın, bayrak kapın.",
        "Growch WinterFest'te GROWCH dünyasında: Winter Gift ile ona dokun, kalbini büyüt ve herkes için yeni WinterFest itemlerinin kilidini aç.",
        "Efsanevi Görevler: PvP ve Star Voyage adımları artık gerçekten sayılıyor.",
      ],
    },
  },
  {
    id: "2026-10-25-d",
    date: "2026-10-25",
    title: { en: "News on the website, your real look and a smaller login", tr: "Sitede Haberler, gerçek görünümün ve daha küçük giriş ekranı" },
    items: {
      en: [
        "News: every update is on the website (News in the menu) and in the in-game gazette, the same notes in both places.",
        "Your picture on the website is your in-game head, as at the top left in the game: the right hair and hat order, see-through items drawn as in the game, and it changes within seconds when you change clothes.",
        "The in-game login screen is smaller and simpler.",
        "Ash's Blade and Fusion Blades swing with their own slash again, even with an item like Focused Eyes on: the weapon in your hand decides the punch.",
      ],
      tr: [
        "Haberler: bütün güncellemeler sitede (menüde Haberler) ve oyun içi gazetede, iki yerde de aynı notlar.",
        "Sitedeki resmin oyundaki kafan, oyunda sol üstteki gibi: saç ve şapka doğru sırada, yarı saydam itemler oyundaki gibi çiziliyor ve kıyafet değiştirince saniyeler içinde değişiyor.",
        "Oyun içi giriş ekranı daha küçük ve sade.",
        "Ash's Blade ve Fusion Blades, Focused Eyes gibi bir item takılıyken de kendi kesiğiyle savruluyor: vuruşu elindeki silah belirliyor.",
      ],
    },
    staff: {
      en: ["Staff-only notes like this one are shown only to staff, on the website and in the game's gazette."],
      tr: ["Bunun gibi yetkili notlarını sadece yetkililer görür, sitede ve oyun içi gazetede."],
    },
  },
  {
    id: "2026-10-25-c",
    date: "2026-10-25",
    title: { en: "Events, a new login screen and safer staff accounts", tr: "Etkinlikler, yeni giriş ekranı ve daha güvenli yetkili hesapları" },
    items: {
      en: [
        "Every Growtopia event is in: Valentine's Week, Lunar New Year, Easter Week, Cinco de Mayo, SummerFest, the Harvest Festival, Thanksgiving, Halloween, WinterFest, the Carnival and more - on their calendar or opened by staff.",
        "A new in-game login screen, like the website, with Create account and Forgot password.",
        "Login messages show in the game again: a wrong password or a ban reason used to come out as a generic error.",
        "The event worlds (CARNIVAL, HELL, GROWGANOTH, BLARNEY, WOLFWORLD) are World Locked by the founder.",
      ],
      tr: [
        "Bütün Growtopia etkinlikleri eklendi: Sevgililer Haftası, Ay Yeni Yılı, Paskalya, Cinco de Mayo, SummerFest, Hasat Festivali, Şükran Günü, Cadılar Bayramı, WinterFest, Karnaval ve dahası - takvimine göre ya da yetkililer açınca.",
        "Siteyle aynı tasarımda yeni oyun giriş ekranı; Hesap oluştur ve Şifremi unuttum bağlantılarıyla.",
        "Giriş mesajları artık oyunda görünüyor: yanlış şifre ya da ban sebebi önceden genel bir hata olarak çıkıyordu.",
        "Etkinlik dünyaları (CARNIVAL, HELL, GROWGANOTH, BLARNEY, WOLFWORLD) kurucunun World Lock'u ile kilitli.",
      ],
    },
    staff: {
      en: [
        "Game login code: Settings > Game login code asks for an e-mailed code at every game login.",
        "Staff act over a World Lock only where the owner ranks below them; in the founder's worlds only with access.",
        "An invisible staff member is seen only by a higher rank; the developer's logins are not announced to staff.",
        "Staff panel > Events: every event can be switched Auto, On or Off; the game follows within 10 seconds.",
        "Staff accounts without two-step login see a reminder in the game and on the panel.",
      ],
      tr: [
        "Oyun giriş kodu: Ayarlar > Oyun giriş kodu her oyun girişinde e-postaya gelen kodu sorar.",
        "Yetkililer bir World Lock üzerinde yalnızca sahibi kendilerinden alt rütbedeyse yetki kullanır; kurucunun dünyalarında sadece access ile.",
        "Görünmez bir yetkiliyi sadece daha üst rütbe görür; developer'ın girişi yetkililere duyurulmaz.",
        "Staff paneli > Etkinlikler: her etkinlik Otomatik, Açık veya Kapalı yapılabilir; oyun 10 saniye içinde uygular.",
        "İki adımlı girişi kapalı yetkili hesapları oyunda ve panelde uyarı görür.",
      ],
    },
  },
  {
    id: "2026-10-25-b",
    date: "2026-10-25",
    title: { en: "Supporters, a better /find and sharper weapons", tr: "Supporter'lar, daha iyi /find ve keskin silahlar" },
    items: {
      en: [
        "Supporter and Super Supporter: an OldToken top-up makes you a Supporter, 30 OldToken a Super Supporter - cheaper broadcasts, more skin colours, /warp for Super Supporters.",
        "Weapons with their own hit effect (Ash's Blade, Fusion Blades...) now show it when they hit a block.",
      ],
      tr: [
        "Supporter ve Super Supporter: bir OldToken yüklemesi Supporter, toplam 30 OldToken Super Supporter yapar - daha ucuz yayın, daha fazla ten rengi, Super Supporter'lara /warp.",
        "Kendi vuruş efekti olan silahlar (Ash's Blade, Fusion Blades...) artık bloğa vurunca o efekti gösteriyor.",
      ],
    },
  },
  {
    id: "2026-10-25-a",
    date: "2026-10-25",
    title: { en: "Carnival, HELL, fishing and more", tr: "Karnaval, HELL, balıkçılık ve dahası" },
    items: {
      en: [
        "The Carnival with its games and the Ringmaster, HELL, GROWGANOTH, BLARNEY and WOLFWORLD.",
        "Fishing and fish training, forging at the Anvil, villains and the crimefight, Eye Drops.",
        "Password reset by e-mail, e-mail verification at sign-up and Secure My Account in the game.",
        "No-Face, the Legendary Wizard, the Fire Hose and My Worlds work as in Growtopia.",
      ],
      tr: [
        "Oyunları ve Ringmaster'ıyla Karnaval, HELL, GROWGANOTH, BLARNEY ve WOLFWORLD.",
        "Balıkçılık ve balık eğitimi, Anvil'de demircilik, kötü adamlar ve crimefight, Eye Drops.",
        "E-postayla şifre sıfırlama, kayıtta e-posta doğrulaması ve oyunda Secure My Account.",
        "No-Face, Legendary Wizard, Fire Hose ve My Worlds Growtopia'daki gibi çalışıyor.",
      ],
    },
  },
];

export const UPDATES: UpdateNote[] = OLDDICE_PUBLIC ? ALL_UPDATES : ALL_UPDATES.flatMap(withoutDice);

/** The note in the reader's language (Turkish or English); staff also get the staff-only lines. */
export function noteFor(note: UpdateNote, locale: string, staff = false) {
  const tr = locale === "tr";
  const extra = staff && note.staff ? (tr ? note.staff.tr : note.staff.en) : [];
  return { id: note.id, date: note.date, title: tr ? note.title.tr : note.title.en, items: tr ? note.items.tr : note.items.en, staffItems: extra };
}

/**
 * The gazette's text: the latest note in English - the title line, then one
 * line per change. `staff` adds the staff-only lines, marked "[Staff]".
 */
export function gazetteText(staff = false): string {
  const latest = UPDATES[0];
  if (!latest) return "";
  const lines = [`What's new: ${latest.title.en}`, ...latest.items.en, ...(staff && latest.staff ? latest.staff.en.map((l) => `[Staff] ${l}`) : [])];
  return lines.map((l) => l.replace(/[|`\r\n]/g, " ")).join("\n");
}
