/* Голос Piper (Тетяна) прямо в браузері — для iPad, iPhone, Android та ПК без локального сервера.
 * Рушій: onnxruntime-web + piper-phonemize (eSpeak-ng, WebAssembly). Усе працює на пристрої:
 * текст лекцій нікуди не надсилається. Файли завантажуються один раз і зберігаються в кеші браузера.
 * Кожен файл рушія перевіряється за SHA-256 перед запуском (відбитки вшиті під час збирання). */
(() => {
  const UUH = window.UUH;
  const CFG = window.__UU_WEBTTS__;
  if (!UUH || !CFG) return;

  const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/uk/uk_UA/';
  const VOICE = window.__UU_WEBTTS_VOICE__ || {
    name: 'Тетяна',
    onnx: HF + 'tetiana/high/uk_UA-tetiana-high.onnx',
    json: HF + 'tetiana/high/uk_UA-tetiana-high.onnx.json',
    sha256: '1206d8447b99632badeb63d6132241f76cf551874e5254eb8836db36aed7c85c',
    sizeMB: 114,
    speaker: null
  };
  const CACHE = 'uu-webtts-v1';
  const FILE_SIZES_MB = { 'ort-wasm-simd-threaded.wasm': 12, 'piper_phonemize.data': 18 };

  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

  async function openCache() {
    try { return await caches.open(CACHE); } catch (_) { return null; }
  }

  /* Завантажити файл (з кешу або мережі) і перевірити відбиток */
  async function getFile(url, sha256, onBytes, expectedMB) {
    const cache = await openCache();
    const hit = cache && (await cache.match(url).catch(() => null));
    if (hit) return hit.arrayBuffer();
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
    const total = +res.headers.get('content-length') || (expectedMB || 0) * 1048576;
    let buf;
    if (res.body && onBytes) {
      const reader = res.body.getReader();
      const parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        onBytes(got, total);
      }
      const u = new Uint8Array(got);
      let o = 0;
      for (const p of parts) { u.set(p, o); o += p.length; }
      buf = u.buffer;
    } else buf = await res.arrayBuffer();
    if (sha256) {
      const h = hex(await crypto.subtle.digest('SHA-256', buf));
      if (h !== sha256) throw new Error(`Файл пошкоджено або підмінено: ${url.split('/').pop()}`);
    }
    if (cache) await cache.put(url, new Response(buf.slice(0))).catch(() => {});
    return buf;
  }

  /* Класичний скрипт з перевіреного буфера. require.js порталу (define.amd) не заважає. */
  function runScript(buf, exportName) {
    const code = `(function(){var define=void 0,module=void 0,exports=void 0;\n${new TextDecoder().decode(buf)}\n;window[${JSON.stringify(exportName)}]=${exportName};})();`;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = () => { URL.revokeObjectURL(url); s.remove(); resolve(window[exportName]); };
      s.onerror = () => reject(new Error(`script ${exportName}`));
      (document.head || document.documentElement).append(s);
    });
  }

  let loading = null;
  const eng = { ort: null, session: null, phon: null, cfg: null, out: [] };

  async function load(onProgress) {
    if (loading) return loading;
    loading = (async () => {
      const f = (name) => getFile(CFG.base + name, CFG.files[name], null);
      const steps = [
        ['ort.wasm.min.js', 0.5], ['ort-wasm-simd-threaded.mjs', 0.1], ['ort-wasm-simd-threaded.wasm', 12],
        ['piper_phonemize.js', 0.2], ['piper_phonemize.wasm', 0.7], ['piper_phonemize.data', 18]
      ];
      const totalMB = steps.reduce((a, [, mb]) => a + mb, 0) + VOICE.sizeMB;
      let doneMB = 0;
      const report = (extra = 0) => onProgress?.(Math.min(99, Math.round(((doneMB + extra) / totalMB) * 100)));
      const bufs = {};
      for (const [name, mb] of steps) {
        bufs[name] = await getFile(CFG.base + name, CFG.files[name], (g) => report(g / 1048576), FILE_SIZES_MB[name]);
        doneMB += mb;
        report();
      }
      const modelCfg = JSON.parse(new TextDecoder().decode(await getFile(VOICE.json, null)));
      const model = await getFile(VOICE.onnx, VOICE.sha256, (g) => report(g / 1048576), VOICE.sizeMB);
      doneMB += VOICE.sizeMB;

      // onnxruntime-web (однопотоково — портал не ізольований, а більше й не треба)
      const ort = await runScript(bufs['ort.wasm.min.js'], 'ort');
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmBinary = bufs['ort-wasm-simd-threaded.wasm'];
      ort.env.wasm.wasmPaths = {
        // модуль із blob-адреси не може будувати шляхи відносно себе — підказуємо ім’я файлу напряму
        mjs: URL.createObjectURL(new Blob([new TextDecoder().decode(bufs['ort-wasm-simd-threaded.mjs'])
          .split('new URL("ort-wasm-simd-threaded.wasm",import.meta.url).href').join('"ort-wasm-simd-threaded.wasm"')], { type: 'text/javascript' })),
        wasm: URL.createObjectURL(new Blob([bufs['ort-wasm-simd-threaded.wasm']], { type: 'application/wasm' }))
      };
      ort.env.logLevel = 'error';
      eng.session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      eng.ort = ort;

      // eSpeak-ng фонемізатор
      const create = await runScript(bufs['piper_phonemize.js'], 'createPiperPhonemize');
      const blobUrl = (name, type) => URL.createObjectURL(new Blob([bufs[name]], { type }));
      const files = { 'piper_phonemize.wasm': blobUrl('piper_phonemize.wasm', 'application/wasm'), 'piper_phonemize.data': blobUrl('piper_phonemize.data', 'application/octet-stream') };
      eng.phon = await create({
        print: (d) => eng.out.push(d),
        printErr: () => {},
        locateFile: (u) => files[u.split('/').pop()] || u,
        wasmBinary: bufs['piper_phonemize.wasm']
      });
      eng.cfg = modelCfg;
      onProgress?.(100);
      return true;
    })();
    loading.catch(() => { loading = null; });
    return loading;
  }

  function phonemeIds(sentence) {
    eng.out.length = 0;
    eng.phon.callMain(['-l', eng.cfg.espeak?.voice || 'uk', '--input', JSON.stringify([{ text: sentence }]), '--espeak_data', '/espeak-ng-data']);
    const ids = [];
    for (const line of eng.out) {
      try { ids.push(...(JSON.parse(line).phoneme_ids || [])); } catch (_) {}
    }
    return ids;
  }

  const splitSentences = (t) => (String(t).match(/[^.!?…]+[.!?…]*/g) || [t]).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));

  // по одному запиту за раз: паралельні запуски моделі на телефоні лише гальмують одне одного
  let lane = Promise.resolve();
  function synth(text, o = {}) {
    const job = lane.then(() => synthNow(text, o));
    lane = job.catch(() => {});
    return job;
  }

  async function synthNow(text, o) {
    await load();
    const { ort, session, cfg } = eng;
    const sr = cfg.audio?.sample_rate || 22050;
    const silence = Math.round(sr * (o.sentence_silence ?? 0.35));
    const multi = (cfg.num_speakers || 1) > 1;
    const sid = VOICE.speaker ?? (multi ? (cfg.speaker_id_map?.tetiana ?? 0) : null);
    const parts = [];
    for (const s of splitSentences(text)) {
      const ids = phonemeIds(s);
      if (ids.length < 2) continue;
      const feeds = {
        input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from([o.noise_scale ?? 0.55, o.length_scale ?? 1.08, o.noise_w ?? 0.65]), [3])
      };
      if (multi && sid !== null) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(sid)]), [1]);
      const res = await session.run(feeds);
      parts.push(res.output.data);
      // дати браузеру «вдихнути», щоб сторінка не підвисала
      await new Promise((r) => setTimeout(r, 0));
    }
    const len = parts.reduce((a, p) => a + p.length, 0) + silence * Math.max(0, parts.length);
    const pcm = new Float32Array(len);
    let off = 0;
    for (const p of parts) { pcm.set(p, off); off += p.length + silence; }
    return { pcm, sampleRate: sr };
  }

  async function isCached() {
    const cache = await openCache();
    return !!(cache && (await cache.match(VOICE.onnx).catch(() => null)));
  }

  UUH.webPiper = {
    supported: () => typeof WebAssembly === 'object' && !!window.crypto?.subtle && typeof BigInt64Array === 'function',
    voiceName: VOICE.name,
    sizeMB: Math.round(VOICE.sizeMB + 31),
    isCached,
    load,
    synth,
    clear: async () => { try { await caches.delete(CACHE); } catch (_) {} loading = null; }
  };
})();
