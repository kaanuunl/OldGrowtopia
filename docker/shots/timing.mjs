// Server response time: each page 5 times, best and median (ms)
const BASE = "http://site:3000";
const cookie = process.env.SESSION_COOKIE;
const pages = (process.env.PAGES ?? "/panel /esyalar /esyalar/dirt /market /fiyatlar /durum /baglan /destek /sss /kosullar /panel/ayarlar /panel/bildirimler /panel/dunyalar /panel/gecmis /panel/magaza /panel/market /panel/plan /panel/sepet /panel/yonetim /giris /api/status /api/ping").split(" ");
for (const p of pages) {
  const t = [];
  let size = 0, status = 0;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const r = await fetch(BASE + p, { headers: { cookie }, redirect: "manual" });
    const body = await r.arrayBuffer();
    t.push(performance.now() - t0); size = body.byteLength; status = r.status;
  }
  t.sort((a, b) => a - b);
  console.log(`${String(status).padEnd(4)} best ${t[0].toFixed(0).padStart(5)}ms  median ${t[2].toFixed(0).padStart(5)}ms  ${(size / 1024).toFixed(0).padStart(4)} KB  ${p}`);
}
