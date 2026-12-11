/* Khepri — generative engine.
   The photograph and the key never leave this browser except in a direct call
   to Google's API, made from this page. There is no server in between. */

const ModelEngine = (() => {
  const KEY = 'khepri.gemini.key';
  const MODEL = 'khepri.gemini.model';
  const BASE = 'https://generativelanguage.googleapis.com/v1beta';

  const getKey = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const setKey = (k) => { try { localStorage.setItem(KEY, k.trim()); } catch (e) {} };
  const clearKey = () => { try { localStorage.removeItem(KEY); localStorage.removeItem(MODEL); } catch (e) {} };
  const hasKey = () => getKey().length > 10;
  const cachedModel = () => { try { return localStorage.getItem(MODEL) || ''; } catch (e) { return ''; } };

  /* Find a model on this key that can return an image. */
  async function discover(key) {
    const res = await fetch(`${BASE}/models?pageSize=200&key=${encodeURIComponent(key)}`);
    if (!res.ok) throw new Error(await readError(res));
    const data = await res.json();
    const models = (data.models || []).filter(m =>
      /image/i.test(m.name) &&
      (m.supportedGenerationMethods || []).includes('generateContent')
    );
    if (!models.length) throw new Error('This key has no image model available.');
    const rank = (n) => (/flash-image/i.test(n) ? 0 : /image/i.test(n) ? 1 : 2);
    models.sort((a, b) => rank(a.name) - rank(b.name));
    const name = models[0].name.replace(/^models\//, '');
    try { localStorage.setItem(MODEL, name); } catch (e) {}
    return name;
  }

  async function readError(res) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      msg = (j.error && (j.error.message || j.error.status)) || msg;
    } catch (e) {}
    return msg;
  }

  const PROMPT = [
    'This is a photograph of an archaeological artifact. Parts of the object are broken away, missing or lost.',
    'Reconstruct the complete original form of the object exactly as a museum photographer would record it:',
    'rebuild the missing parts in the same material, colour, carving style, surface wear and lighting as the surviving surface,',
    'following the object\'s own geometry and symmetry. Keep every surviving part of the photograph unchanged —',
    'do not move, clean, recolour or restyle anything that is already there. Only complete what is missing.',
    'Keep the same background and camera angle. Return one photorealistic image, no text, no labels, no annotations.'
  ].join(' ');

  async function reconstruct({ photoDataUrl, maskDataUrl, key }) {
    const k = key || getKey();
    if (!k) throw new Error('No API key in this browser.');
    let model = cachedModel();
    if (!model) model = await discover(k);

    const parts = [{ text: PROMPT }];
    parts.push({ inlineData: split(photoDataUrl) });
    if (maskDataUrl) {
      parts.push({ text: 'The second image marks the damaged area in teal. Complete only that area.' });
      parts.push({ inlineData: split(maskDataUrl) });
    }

    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
    };

    let res = await fetch(`${BASE}/models/${model}:generateContent?key=${encodeURIComponent(k)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!res.ok && (res.status === 400 || res.status === 404)) {
      // some model versions reject responseModalities; retry plain
      const alt = JSON.parse(JSON.stringify(body));
      delete alt.generationConfig;
      res = await fetch(`${BASE}/models/${model}:generateContent?key=${encodeURIComponent(k)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alt)
      });
    }
    if (!res.ok) throw new Error(await readError(res));

    const data = await res.json();
    const cands = data.candidates || [];
    for (const c of cands) {
      for (const p of (c.content && c.content.parts) || []) {
        const inline = p.inlineData || p.inline_data;
        if (inline && inline.data) {
          return { dataUrl: `data:${inline.mimeType || inline.mime_type || 'image/png'};base64,${inline.data}`, model };
        }
      }
    }
    const text = cands[0] && cands[0].content && (cands[0].content.parts || []).map(p => p.text).filter(Boolean).join(' ');
    throw new Error(text ? `The model answered with text only: ${text.slice(0, 180)}` : 'The model returned no image.');
  }

  function split(dataUrl) {
    const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
    if (!m) throw new Error('Image could not be encoded.');
    return { mimeType: m[1], data: m[2] };
  }

  return { getKey, setKey, clearKey, hasKey, discover, reconstruct, cachedModel };
})();
