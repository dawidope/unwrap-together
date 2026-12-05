// Smoke test: node scripts/smoke.mjs   (BASE=https://site.netlify.app to target prod)
const BASE = (process.env.BASE || 'http://localhost:8888').replace(/\/$/, '');

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

async function main() {
  console.log(`smoke against ${BASE}`);

  // (a) health
  let res = await fetch(`${BASE}/api/health`).catch((e) => fail(`health request error: ${e.message}`));
  if (!res.ok) fail(`health HTTP ${res.status}`);
  const health = await res.json();
  if (!health.ok) fail(`health not ok: ${JSON.stringify(health)}`);
  console.log(`health ok (blobs: ${health.blobs})`);

  // (b) demo gift
  res = await fetch(`${BASE}/api/demo?mode=pinata`, { method: 'POST' }).catch((e) => fail(`demo request error: ${e.message}`));
  if (res.status !== 201) fail(`demo HTTP ${res.status}: ${await res.text()}`);
  const { id } = await res.json();
  if (!id) fail('demo response has no id');
  console.log(`demo gift created (${id})`);

  // (c) websocket
  const wsUrl = `${BASE.replace(/^http/, 'ws')}/ws?gift=${encodeURIComponent(id)}`;
  const welcome = await new Promise((resolve) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => { try { ws.close(); } catch {} fail('no welcome within 5 s'); }, 5000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', clientId: 'smoke-' + Math.random().toString(36).slice(2, 10) }));
    ws.onerror = (e) => { clearTimeout(timer); fail(`websocket error: ${e.message || 'connection failed'}`); };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'welcome') { clearTimeout(timer); ws.close(); resolve(m); }
    };
  });
  console.log(`welcome received (you: ${welcome.you}, phase: ${welcome.state?.phase}, bot: ${welcome.state?.bot ?? welcome.bot ?? false})`);

  // (d) photo
  res = await fetch(`${BASE}/api/photos/${id}`).catch((e) => fail(`photo request error: ${e.message}`));
  if (res.status !== 200) fail(`photo HTTP ${res.status}`);
  const ct = res.headers.get('content-type') || '';
  if (!ct.startsWith('image/jpeg')) fail(`photo content-type ${ct}`);
  const bytes = (await res.arrayBuffer()).byteLength;
  console.log(`photo ok (${bytes} bytes)`);
  console.log('SMOKE PASSED');
  process.exit(0);
}
main().catch((e) => fail(e.message));
