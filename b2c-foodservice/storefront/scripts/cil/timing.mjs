// X8: p50/p95 over N sequential requests per path on two servers, plus one burst of concurrent /api/search calls. Prints numbers only.
const [A, B, N = 20] = [process.argv[2] ?? 'http://localhost:3000', process.argv[3] ?? 'http://localhost:3001', Number(process.argv[4] ?? 20)];
const PATHS = ['/malva-coffee/en-US/c/ready-made-coffee', '/malva-coffee/en-US/c/ready-made-coffee?sort=price-asc', '/malva-coffee/en-US/p/espresso-roma/MCFCOFESPRESSOROMA250WB', '/api/search?q=espresso', '/api/channels?country=US'];
const q = (xs, p) => xs[Math.min(xs.length - 1, Math.ceil(p * xs.length) - 1)];
const time = async (u) => { const t = performance.now(); const r = await fetch(u, { headers: { cookie: 'malva-locale=en-US' }, redirect: 'follow' }); await r.arrayBuffer(); return [performance.now() - t, r.status]; };
let over = 0;
for (const p of PATHS) {
  const row = [];
  for (const base of [A, B]) {
    await time(base + p);
    const ts = [], st = new Set();
    for (let i = 0; i < N; i++) { const [t, s] = await time(base + p); ts.push(t); st.add(s); }
    ts.sort((x, y) => x - y);
    row.push({ p50: q(ts, 0.5), p95: q(ts, 0.95), st: [...st].join('/') });
  }
  const ratio = row[1].p95 / row[0].p95; if (ratio > 1.3) over++;
  console.log(`${p}\n  off p50 ${row[0].p50.toFixed(0)}ms p95 ${row[0].p95.toFixed(0)}ms [${row[0].st}]  on p50 ${row[1].p50.toFixed(0)}ms p95 ${row[1].p95.toFixed(0)}ms [${row[1].st}]  p95 ratio ${ratio.toFixed(2)} ${ratio > 1.3 ? 'OVER BUDGET' : 'ok'}`);
}
const burst = await Promise.all(Array.from({ length: 50 }, (_, i) => time(`${B}/api/search?q=burst${i}`).then(([t, s]) => ({ t, s }))));
const codes = {}; for (const b of burst) codes[b.s] = (codes[b.s] ?? 0) + 1;
console.log('burst 50 concurrent /api/search (on):', JSON.stringify(codes), 'slowest', Math.max(...burst.map((b) => b.t)).toFixed(0) + 'ms');
console.log(over === 0 ? 'WITHIN BUDGET' : `${over} path(s) over the 1.3x p95 budget`);
