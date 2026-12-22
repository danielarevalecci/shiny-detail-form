// Lee la etiqueta/VIN y la placa. Solo acepta las dos fotos: las instrucciones
// viven aquí, así nadie puede usar esta función (y tu saldo de IA) para otra cosa.
const PROMPT = `Two photos of one rental vehicle in the USA. Photo 1: a windshield/door label or VIN plate. Photo 2: front or back of the car with the license plate.
Rental window labels usually read: UNIT NUMBER (6 characters, e.g. 7Y8V0V), then PLATE + 2-letter STATE + COLOR; next line YEAR MAKE MODEL; then the 17-character VIN, sometimes split in two blocks. The unit number is carNumber. Never include the state code in the plate.
Plate: read character by character; if the label and the plate photo disagree, prefer the plate photo when it is clear.
VIN: exactly 17 characters, never the letters I, O or Q. Expand abbreviations (CHRY PACI = Chrysler Pacifica).
Use null for anything you cannot read; do not guess.
Reply ONLY with JSON: {"make":"","model":"","year":"","plate":"","vin":"","carNumber":"","confidence":"high|medium|low"}`;
const out = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const image = data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });

// Marca, modelo y año oficiales según el VIN (NHTSA, gratis). Si no contesta a tiempo, queda lo que leyó la IA.
async function official(a) {
  if (!vinOk(a.vin)) return a;
  const c = new AbortController(), k = setTimeout(() => c.abort(), 4000);
  try {
    const r = await fetch('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/' + String(a.vin).toUpperCase().replace(/[^A-Z0-9]/g, '') + '?format=json', { signal: c.signal });
    const v = (await r.json()).Results[0];
    if (v.Make && v.Model) return { ...a, make: v.Make, model: v.Model, year: v.ModelYear || a.year, source: 'vin' };
  } catch (e) { console.error('NHTSA:', e.message); } finally { clearTimeout(k); }
  return a;
}
const send = async (a, tries) => { a = await official(a); return reply(a, tries); };
const reply = (a, tries) => out(200, { content: [{ type: 'text', text: JSON.stringify(a) }], tries });
// Dígito de control del VIN (norma de EE. UU.): detecta una letra o número mal leído
const VT = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
function vinOk(v) {
  v = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.length !== 17) return false;
  let t = 0;
  for (let i = 0; i < 17; i++) { const n = /\d/.test(v[i]) ? +v[i] : VT[v[i]]; if (n === undefined) return false; t += n * [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2][i]; }
  return v[8] === (t % 11 === 10 ? 'X' : String(t % 11));
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return out(405, { error: { message: 'Method Not Allowed' } });
  let b;
  try { b = JSON.parse(event.body); } catch (e) { return out(400, { error: { message: 'JSON inválido' } }); }
  const ok = s => typeof s === 'string' && s.length > 100 && s.length < 4000000 && /^[A-Za-z0-9+/=]+$/.test(s);
  if (!b || !ok(b.vin) || !ok(b.car)) return out(400, { error: { message: 'Faltan las dos fotos' } });
  // 1) lectura directa, rápida. 2) solo si falla o el VIN no cuadra, una segunda lectura pensando a fondo.
  const ask = async extra => {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: 'claude-sonnet-5', messages: [{ role: 'user', content: [image(b.vin), image(b.car), { type: 'text', text: PROMPT }] }], ...extra })
    });
    const data = await r.json();
    if (!r.ok) { console.error('Anthropic:', data); return null; }
    const m = (data.content || []).map(x => x.text || '').join('').match(/\{[\s\S]*\}/);
    try { return m && JSON.parse(m[0]); } catch (e) { return null; }
  };
  try {
    const first = await ask({ max_tokens: 1000, thinking: { type: 'disabled' } }).catch(() => null);
    if (first && vinOk(first.vin)) return await send(first, 1);
    const second = await ask({ max_tokens: 6000 }).catch(() => null);
    const best = second && (vinOk(second.vin) || !first) ? second : first || second;
    return best ? await send(best, 2) : out(502, { error: { message: 'No se pudo leer' } });
  } catch (e) { console.error(e); return out(500, { error: { message: 'No se pudo leer' } }); }
};
