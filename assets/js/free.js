/* Khepri — free generative engine.
   Completes the missing surface with an image-editing model running on a
   public Hugging Face Space. No key, no account, no server of ours: the
   browser uploads the photograph straight to the space and reads the result
   back. The photograph does leave this device — the interface says so.

   Quota is the weak point. Anonymous use is limited per address, so the
   engine tries several spaces in turn and reports which one answered. */

const FreeEngine = (() => {
  const SPACES = [
    { base: 'https://black-forest-labs-flux-1-kontext-dev.hf.space', name: 'FLUX.1 Kontext - Black Forest Labs' },
    { base: 'https://kontext-community-flux-1-kontext-portrait.hf.space', name: 'FLUX.1 Kontext - portrait' },
    { base: 'https://kontext-community-flux-1-kontext-multi-image.hf.space', name: 'FLUX.1 Kontext - multi' },
    { base: 'https://nymbo-flux-1-kontext-dev.hf.space', name: 'FLUX.1 Kontext - dev' }
  ];

  const PROMPT = [
    'This is a photograph of a broken archaeological artifact.',
    'Complete the missing and broken parts so the object looks whole and restored,',
    'rebuilding them in the same material, colour, carving and lighting as the surviving surface.',
    'Keep every surviving part of the photograph exactly as it is: do not move, clean, recolour or restyle anything already there.',
    'Keep the same background and camera angle. Return one photorealistic image. No text, no labels, no borders.'
  ].join(' ');

  let warm = false;

  /* Nudge every space awake while the restorer is still on an earlier screen,
     so the first real request is not the one that waits for a cold start. */
  function prewarm() {
    if (warm) return;
    warm = true;
    SPACES.forEach(s => {
      fetch(s.base + '/gradio_api/info', { cache: 'no-store' }).catch(() => {});
    });
  }

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  /* A sleeping space accepts the connection and then says nothing, so every
     call carries its own deadline and the next space gets its turn. */
  async function timed(url, opts, ms) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, Object.assign({ signal: ctrl.signal }, opts)); }
    finally { clearTimeout(t); }
  }

  async function upload(space, blob) {
    const fd = new FormData();
    fd.append('files', blob, 'artifact.jpg');
    const res = await timed(space.base + '/gradio_api/upload', { method: 'POST', body: fd }, 25000);
    if (!res.ok) throw new Error(`upload ${res.status}`);
    const paths = await res.json();
    if (!Array.isArray(paths) || !paths.length) throw new Error('upload returned no path');
    return paths[0];
  }

  async function call(space, path, prompt, seed) {
    const body = {
      data: [
        { path, meta: { _type: 'gradio.FileData' } },
        prompt,
        seed,
        false,      // randomize_seed
        2.5,        // guidance
        28          // steps
      ]
    };
    const res = await timed(space.base + '/gradio_api/call/infer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, 20000);
    if (!res.ok) throw new Error(`queue ${res.status}`);
    const j = await res.json();
    if (!j.event_id) throw new Error('no event id');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 120000);
    let text = '';
    try {
      const stream = await fetch(`${space.base}/gradio_api/call/infer/${j.event_id}`, { signal: ctrl.signal });
      text = await stream.text();
    } finally {
      clearTimeout(timer);
    }
    if (/\nevent: error/.test(text) || /^event: error/.test(text)) throw new Error('the space refused the job');
    const line = text.split('\n').find(l => l.startsWith('data: [{'));
    if (!line) throw new Error('no image in the reply');
    const data = JSON.parse(line.slice(6));
    const url = data[0] && data[0].url;
    if (!url) throw new Error('no image url');
    return url;
  }

  async function toDataUrl(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download ${res.status}`);
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  }

  /* onStage(text) is called with a plain-language progress line. */
  async function complete({ dataUrl, onStage }) {
    const blob = await (await fetch(dataUrl)).blob();
    const seed = 7 + Math.floor(Math.random() * 90);
    const tried = [];
    prewarm();
    for (const space of SPACES) {
      const t0 = performance.now();
      try {
        if (onStage) onStage(`Uploading the photograph to ${space.name}…`);
        const path = await upload(space, blob);
        if (onStage) onStage(`Queued on ${space.name}. Generating the missing surface…`);
        const url = await call(space, path, PROMPT, seed);
        if (onStage) onStage('Downloading the completed image…');
        const out = await toDataUrl(url);
        return { dataUrl: out, model: space.name, seed, secs: (performance.now() - t0) / 1000, tried };
      } catch (e) {
        tried.push(`${space.name}: ${e.message || e}`);
        await sleep(600);
      }
    }
    const err = new Error('Every free space refused this job. ' + tried.join(' - '));
    err.tried = tried;
    throw err;
  }

  return { complete, prewarm, SPACES };
})();
