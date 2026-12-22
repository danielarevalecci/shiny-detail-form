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

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return out(405, { error: { message: 'Method Not Allowed' } });
  let b;
  try { b = JSON.parse(event.body); } catch (e) { return out(400, { error: { message: 'JSON inválido' } }); }
  const ok = s => typeof s === 'string' && s.length > 100 && s.length < 4000000 && /^[A-Za-z0-9+/=]+$/.test(s);
  if (!b || !ok(b.vin) || !ok(b.car)) return out(400, { error: { message: 'Faltan las dos fotos' } });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: 'claude-sonnet-5', max_tokens: 2000, messages: [{ role: 'user', content: [image(b.vin), image(b.car), { type: 'text', text: PROMPT }] }] })
    });
    const data = await r.json();
    if (!r.ok) { console.error('Anthropic:', data); return out(r.status, { error: { message: 'No se pudo leer' } }); }
    return out(200, { content: data.content });
  } catch (e) { console.error(e); return out(500, { error: { message: 'No se pudo leer' } }); }
};
