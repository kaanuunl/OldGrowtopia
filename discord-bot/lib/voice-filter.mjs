/**
 * WHAT VOICE MODERATION LOOKS FOR - pure text rules, no Discord calls
 * (scripts/test-discord-bot.mjs checks them).
 *
 * The voice channel's speech arrives as text (speech-to-text, lib/voice.mjs);
 * scan() names every rule it breaks. Turkish and English. Words are matched
 * whole (Turkish letters count as letters), so "sıkıntı" or "Dickens" never
 * match a swear word.
 *
 *   category   what                                  action (lib/voice.mjs ACTIONS)
 *   swear      profanity                              warn; 3 in 10 minutes -> 5-minute timeout
 *   hate       slurs, "kill yourself"                 warn; 2 in 10 minutes -> 15-minute timeout
 *   threat     threats of violence                    reported to staff
 *   illegal    drugs, weapons for sale                reported to staff
 *   severe     child abuse material, doxxing          reported to staff with a ping
 *   scam       real-money trading, account selling,   reported to staff
 *              password phishing, cheats for sale
 */

const L = "\\p{L}\\p{N}";
/** A whole word or phrase (Unicode-aware); `stem` lets it go on (siktir -> siktirgit). */
const word = (w, stem = false) => new RegExp(`(?<![${L}])${w}${stem ? `[${L}]*` : ""}(?![${L}])`, "u");

export const RULES = {
  swear: [
    word("amk"), word("amq"), word("aq"), word("amına", true), word("amina", true), word("amcık", true), word("amcik", true),
    word("orospu", true), word("oç"), word("siktir", true), word("sikerim"), word("sikeyim"), word("sikiyim"), word("sikim"), word("sikik"),
    word("siktiğim", true), word("siktigim", true), word("sikiş", true), word("yarrak", true), word("yarak"), word("taşşak", true), word("taşak", true),
    word("göt"), word("götün", true), word("götveren", true), word("piç"), word("ananı"), word("ananın"), word("anani"), word("anneni sik", true), word("bacını"),
    word("pezevenk", true), word("kahpe", true), word("yavşak", true), word("gavat", true), word("şerefsiz", true),
    word("fuck", true), word("motherfuck", true), word("shit", true), word("bullshit"), word("bitch", true), word("cunt", true),
    word("asshole", true), word("bastard", true), word("whore", true), word("slut", true), word("dickhead", true), word("wtf"),
  ],
  hate: [
    word("nigg", true), word("faggot", true), word("fag"), word("retard", true), word("tranny"), word("ibne", true),
    word("kill yourself"), word("kys"), word("kendini öldür", true), word("git öl"), word("intihar et", true),
  ],
  threat: [
    word("seni öldür", true), word("öldüreceğim"), word("öldürecem"), word("kafanı keserim"), word("i will kill you"), word("i'll kill you"),
    word("bomba koy", true), word("evini basa", true), word("bomb threat"), word("shoot up"),
  ],
  illegal: [
    word("kokain"), word("cocaine"), word("eroin"), word("heroin"), word("metamfetamin"), word("meth"), word("ekstazi"), word("ecstasy"),
    word("bonzai"), word("uyuşturucu", true), word("torbacı", true), word("silah sat", true), word("gun for sale"), word("selling guns"),
  ],
  severe: [
    word("child porn", true), word("çocuk porno", true), word("cp sat", true), word("pedofil", true),
    word("tc kimlik", true), word("tc no", true), word("adresini biliyorum"), word("evini biliyorum"), word("i know where you live"),
    word("ip adresin", true), word("your ip is"), word("dox", true),
  ],
  scam: [
    word("gerçek para", true), word("gerçek parayla"), word("real money"), word("papara"), word("iban", true),
    word("hesap satıyorum"), word("hesabımı satıyorum"), word("hesap satılık"), word("selling my account"), word("account for sale"),
    word("şifreni ver", true), word("şifreni söyle", true), word("give me your password"), word("tell me your password"),
    word("hile satıyorum"), word("hack satıyorum"), word("selling hacks"), word("autofarm", true),
  ],
};

/** Most severe first: one clip is filed under the worst rule it breaks. */
export const ORDER = ["severe", "hate", "threat", "illegal", "scam", "swear"];

/*
  Whisper's well-known inventions on silence or noise (YouTube subtitle
  credits, "thanks for watching"): a clip that is only this is dropped. The
  Turkish one even says "M.K.", which would read as a swear word.
*/
const HALLUCINATIONS = [
  /altyaz[ıi]/iu, /izlediğiniz için/iu, /abone ol/iu, /thank(s| you) for watching/iu, /subtitles? by/iu, /amara\.org/iu,
  /^\s*[[(]?(müzik|music|alkış|applause|silence|sessizlik|gülme|laughter)[\])]?\s*\.?\s*$/iu,
];

/** Lower case the Turkish way (İ -> i, I -> ı), punctuation to spaces. */
export function normalize(text) {
  return String(text ?? "")
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Speech-to-text noise rather than speech. */
export function isHallucination(text) {
  const t = String(text ?? "").trim();
  return !t || HALLUCINATIONS.some((re) => re.test(t));
}

/**
 * The rules a line breaks: [{ category, match }], most severe first, one per
 * category. Both the Turkish lower-case form and the plain one are checked
 * (speech-to-text writes "I" in English words, which Turkish lower-cases to "ı").
 */
export function scan(text) {
  if (isHallucination(text)) return [];
  const forms = [normalize(text), String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim()];
  const out = [];
  for (const category of ORDER) {
    for (const re of RULES[category]) {
      const hit = forms.map((f) => f.match(re)).find(Boolean);
      if (hit) {
        out.push({ category, match: hit[0] });
        break;
      }
    }
  }
  return out;
}

/** The worst category of a scan (or null). */
export function worst(hits) {
  return hits.length ? hits[0].category : null;
}

/**
 * The strike book: how many times a member broke a category's rule in the
 * window. `book` is a Map(userId -> [{ category, at }]).
 */
export function strike(book, userId, category, now = Date.now(), windowMs = 10 * 60_000) {
  const list = (book.get(userId) ?? []).filter((s) => now - s.at < windowMs);
  list.push({ category, at: now });
  book.set(userId, list);
  if (book.size > 5000) for (const k of book.keys()) { book.delete(k); if (book.size <= 4000) break; }
  return list.filter((s) => s.category === category).length;
}

/** Discord markdown in a transcript is shown as text, never as formatting or mentions. */
export function quote(text, max = 300) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  const cut = t.length > max ? t.slice(0, max - 1) + "…" : t;
  return cut.replace(/([\\*_~`|>#[\]()@<])/g, "\\$1");
}
