/* Defense Buddy investor view. Static: reads only data/*.json, data/*.bin and media/* next to this page. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const fmtInt = (n) => n.toLocaleString('en-US');
  const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
  let STATS = null, MOVES = null;

  /* ---------------- headline numbers ---------------- */
  function renderStats(s) {
    const pct = (a, b) => Math.round((100 * a) / b);
    const cards = [
      { v: fmtInt(s.moves_in_sim), l: 'Moves performed in simulation', d: `${s.minutes.toFixed(1)} minutes of motion, ${fmtInt(s.frames)} poses in total.` },
      { cls: s.speed_ok === s.moves_in_sim ? 'ok' : 'part', v: `${fmtInt(s.speed_ok)}<small> / ${fmtInt(s.moves_in_sim)}</small>`, l: "Within the robot's motor speed limits", d: 'No joint is asked to move faster than its motor allows.', bar: pct(s.speed_ok, s.moves_in_sim) },
      { cls: s.angle_ok === s.moves_in_sim ? 'ok' : 'part', v: `${fmtInt(s.angle_ok)}<small> / ${fmtInt(s.moves_in_sim)}</small>`, l: 'Within every joint-angle limit', d: `The other ${fmtInt(s.moves_in_sim - s.angle_ok)} go past at least one joint's range at some point and need more work.`, bar: pct(s.angle_ok, s.moves_in_sim) },
      { v: fmtInt(s.filmed_compare), l: 'Filmed moves you can compare below', d: `Devin's video next to the robot, The simulated robot has ${fmtInt(s.joints)} moving joints.` },
    ];
    $('nums').innerHTML = cards.map((c) => `<div class="num ${c.cls || ''}"><div class="v">${c.v}</div><div class="l">${c.l}</div><div class="d">${c.d}</div>${c.bar != null ? `<div class="bar" aria-hidden="true"><i style="width:${c.bar}%"></i></div>` : ''}</div>`).join('');
    const gen = new Date(s.generated_at);
    const when = isNaN(gen) ? s.generated_at : gen.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
    const dd = s.data_date ? new Date(s.data_date + 'T12:00:00').toLocaleDateString('en-US', { dateStyle: 'medium' }) : null;
    $('stamp').textContent = `Updated ${when}${dd ? ` · latest simulation results from ${dd}` : ''}.`;
    $('foot-stamp').textContent = `Page data updated ${when}.`;
    const h = s.history || [];
    if (h.length > 1) {
      const svg = $('trendSvg'), W = 600, H = 120, pad = 14, n = h.length;
      const lo = Math.min(...h.map((r) => r.withinMotor / r.total)), hi = 1;
      const y = (r) => H - pad - ((r.withinMotor / r.total - lo) / Math.max(1e-6, hi - lo)) * (H - 2 * pad);
      const x = (i) => pad + (i * (W - 2 * pad)) / (n - 1);
      const pts = h.map((r, i) => `${x(i).toFixed(1)},${y(r).toFixed(1)}`).join(' ');
      svg.innerHTML = `<line x1="${pad}" x2="${W - pad}" y1="${pad}" y2="${pad}" stroke="#2a3340" stroke-dasharray="4 4"/>` +
        `<polyline points="${pts}" fill="none" stroke="#5fd08a" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` +
        h.map((r, i) => `<circle cx="${x(i)}" cy="${y(r)}" r="3.5" fill="#5fd08a"><title>${r.label}: ${r.withinMotor} of ${r.total}</title></circle>`).join('');
      svg.setAttribute('aria-label', `Moves within motor speed limits rose from ${h[0].withinMotor} of ${h[0].total} to ${h[n - 1].withinMotor} of ${h[n - 1].total}`);
      const d0 = new Date(h[0].date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const d1 = new Date(h[n - 1].date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      $('trendTxt').textContent = `${h[0].withinMotor} of ${h[0].total} on ${d0} → ${h[n - 1].withinMotor} of ${h[n - 1].total} on ${d1}, across ${n} recorded revisions. The chart's vertical scale runs from ${Math.min(...h.map((r) => r.withinMotor))} to ${h[n - 1].total}.`;
      $('trend').hidden = false;
    }
  }

  /* ---------------- hero side-by-side ---------------- */
  function renderHero(s) {
    const hs = s.heroes || [], v = $('heroVid'), bar = $('heroTabs');
    if (!hs.length) { v.closest('.stage').hidden = true; return; }
    let slow = false;
    const pick = (i) => {
      [...bar.querySelectorAll('.tab')].forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
      v.poster = hs[i].poster; v.src = hs[i].video; v.playbackRate = slow ? 0.5 : 1;
      const p = v.play(); if (p) p.catch(() => { v.controls = true; });
    };
    bar.innerHTML = hs.map((h) => `<button class="tab" aria-pressed="false">${h.title}</button>`).join('') +
      '<span class="spacer"></span><button class="btn" id="heroSlow" aria-pressed="false">Slow motion</button>';
    [...bar.querySelectorAll('.tab')].forEach((b, i) => b.addEventListener('click', () => pick(i)));
    $('heroSlow').addEventListener('click', (e) => { slow = !slow; e.target.setAttribute('aria-pressed', String(slow)); e.target.textContent = slow ? 'Normal speed' : 'Slow motion'; v.playbackRate = slow ? 0.5 : 1; });
    v.addEventListener('loadeddata', () => { v.playbackRate = slow ? 0.5 : 1; });
    pick(0);
  }

  /* ---------------- gallery: Devin's video + live robot (three.js, lazy) ---------------- */
  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }

  function vt0(m) { return m.src ? Math.max(0, vtime(m.sync, m.src[0])) : 0; }
  function vtime(m, s) {
    m = m || { a: 0, b: 1 }; const W = m.warp;
    if (W && W.length > 1) {
      if (s <= W[0][0]) return W[0][1]; if (s >= W[W.length - 1][0]) return W[W.length - 1][1];
      let lo = 0, hi = W.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (W[mid][0] <= s) lo = mid; else hi = mid; }
      const a = (s - W[lo][0]) / Math.max(1e-6, W[hi][0] - W[lo][0]); return W[lo][1] + a * (W[hi][1] - W[lo][1]);
    }
    return m.a + (m.b * s) / 30;
  }

  async function initGallery() {
    const host = $('gRobot'), vid = $('gVid');
    await loadScript('assets/three.min.js');
    const THREE = window.THREE;
    const [meta, bin] = await Promise.all([getJSON('data/meshes.json'), fetch('data/meshes.bin').then((r) => r.arrayBuffer())]);
    const K = MOVES.parts;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = !matchMedia('(max-width: 600px)').matches; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.setClearColor(0x0a0d12, 1);
    host.appendChild(r.domElement);
    const sc = new THREE.Scene();
    sc.fog = new THREE.Fog(0x0a0d12, 6, 14);
    sc.add(new THREE.HemisphereLight(0xdde8ff, 0x20242c, 0.7));
    const key = new THREE.DirectionalLight(0xffffff, 1.5); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.1, far: 12 });
    sc.add(key); sc.add(key.target);
    const rim = new THREE.DirectionalLight(0x9fd8ff, 0.55); sc.add(rim);
    // floor (scene is y-up; robot data is z-up and is rotated into it)
    const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.MeshStandardMaterial({ color: 0x0d1117, roughness: 0.95, metalness: 0 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
    const grid = new THREE.GridHelper(12, 24, 0x2a3443, 0x1b222c); grid.position.y = 0.001; sc.add(grid);
    const root = new THREE.Group(); root.rotation.x = -Math.PI / 2; sc.add(root);
    const body = new THREE.MeshStandardMaterial({ color: 0xeef1f5, metalness: 0.1, roughness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b2028, metalness: 0.5, roughness: 0.35 });
    const parts = meta.parts.map((p) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, p.v[0], p.v[1]), 3));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, p.f[0], p.f[1]), 1)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, p.dark ? dark : body); m.castShadow = true; root.add(m); return m;
    });
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 30);
    let W = 1, H = 1;
    const resize = () => { const b = host.getBoundingClientRect(); W = Math.max(1, b.width); H = Math.max(1, b.height); r.setSize(W, H, false); };
    new ResizeObserver(resize).observe(host); resize();

    // drag to turn
    let yawOff = 0, drag = null;
    r.domElement.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y0: yawOff }; r.domElement.setPointerCapture(e.pointerId); r.domElement.style.cursor = 'grabbing'; });
    r.domElement.addEventListener('pointermove', (e) => { if (drag) yawOff = drag.y0 - ((e.clientX - drag.x) / W) * Math.PI * 1.5; });
    const end = () => { drag = null; r.domElement.style.cursor = 'grab'; };
    r.domElement.addEventListener('pointerup', end); r.domElement.addEventListener('pointercancel', end);
    $('gReset').addEventListener('click', () => { yawOff = 0; });

    let cur = null, token = 0, slow = false;
    const clipCache = new Map();
    const loadClip = (m) => { if (!clipCache.has(m.clip)) { const pr = fetch(m.clip).then((x) => { if (!x.ok) throw new Error('clip ' + x.status); return x.arrayBuffer(); }).then((b) => { if (b.byteLength !== m.n * K * 7 * 2) throw new Error('clip size'); return new Int16Array(b); }); pr.catch(() => clipCache.delete(m.clip)); clipCache.set(m.clip, pr); } return clipCache.get(m.clip); };
    const P = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion();

    function pose(c, fi) {
      const f0 = Math.max(0, Math.min(c.m.n - 1, Math.floor(fi))), f1 = Math.min(c.m.n - 1, f0 + 1), a = fi - f0;
      const d = c.data, ps = c.m.posScale / 32767, qs = 1 / 32767;
      for (let j = 0; j < K; j++) {
        const o0 = (f0 * K + j) * 7, o1 = (f1 * K + j) * 7, m = parts[j];
        m.position.set((d[o0] + (d[o1] - d[o0]) * a) * ps, (d[o0 + 1] + (d[o1 + 1] - d[o0 + 1]) * a) * ps, (d[o0 + 2] + (d[o1 + 2] - d[o0 + 2]) * a) * ps);
        Q.set(d[o0 + 4] * qs, d[o0 + 5] * qs, d[o0 + 6] * qs, d[o0 + 3] * qs).normalize();
        Q2.set(d[o1 + 4] * qs, d[o1 + 5] * qs, d[o1 + 6] * qs, d[o1 + 3] * qs).normalize();
        m.quaternion.copy(Q).slerp(Q2, a);
      }
    }
    // pelvis (part 0) position in scene coords for a frame
    function pelvis(c, f) { const d = c.data, ps = c.m.posScale / 32767, o = f * K * 7; return new THREE.Vector3(d[o] * ps, d[o + 2] * ps, -d[o + 1] * ps); }

    async function select(m, btn) {
      const my = ++token;
      cur = null; vid.pause();
      document.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      $('gTitle').textContent = m.title;
      const sp = $('gSpeed'), an = $('gAngle');
      sp.hidden = an.hidden = false;
      sp.className = 'check ' + (m.speedOK ? 'ok' : 'part'); sp.innerHTML = '<i></i>' + (m.speedOK ? 'Within motor speed limits' : 'Goes past a motor speed limit');
      an.className = 'check ' + (m.angleOK ? 'ok' : 'part'); an.innerHTML = '<i></i>' + (m.angleOK ? 'Within every joint-angle limit' : 'Goes past a joint-angle limit at some point');
      $('gLoad').hidden = false; $('gLoad').textContent = 'Loading move…';
      vid.poster = m.poster; vid.src = m.video; vid.playbackRate = slow ? 0.5 : 1;
      let data;
      try { data = await loadClip(m); } catch (e) { if (my === token) $('gLoad').textContent = 'This move could not load. Tap it again to retry.'; return; }
      if (my !== token) return;
      try { vid.currentTime = vt0(m); } catch (e) { }
      // video time of each robot frame (same mapping the console uses)
      const vt = new Float64Array(m.n);
      for (let i = 0; i < m.n; i++) vt[i] = m.src ? Math.max(0, vtime(m.sync, m.src[i])) : i / m.fps;
      for (let i = 1; i < m.n; i++) if (vt[i] < vt[i - 1]) vt[i] = vt[i - 1];
      const c = { m, data, vt, t0: performance.now() };
      // framing: whole-clip extent; follow the pelvis if the move travels
      let mn = new THREE.Vector3(1e9, 1e9, 1e9), mx = new THREE.Vector3(-1e9, -1e9, -1e9);
      const ps = m.posScale / 32767;
      for (let f = 0; f < m.n; f += Math.max(1, Math.floor(m.n / 200))) for (let j = 0; j < K; j++) {
        const o = (f * K + j) * 7, x = data[o] * ps, y = data[o + 2] * ps, z = -data[o + 1] * ps;
        mn.min(P.set(x, y, z)); mx.max(P);
      }
      c.travel = Math.max(mx.x - mn.x, mx.z - mn.z) > 1.4;
      c.center = mn.clone().add(mx).multiplyScalar(0.5);
      const top = Math.max(mx.y + 0.08, 1.4);
      c.halfH = top * 0.56;
      c.cy = top * 0.5 - 0.03;
      c.follow = pelvis(c, 0);
      c.yaw = ((m.yaw != null ? m.yaw : 20) * Math.PI) / 180;
      cur = c;
      $('gLoad').hidden = true;
      const p = vid.play(); if (p) p.catch(() => { vid.controls = true; });
    }

    vid.addEventListener('loadeddata', () => { vid.playbackRate = slow ? 0.5 : 1; });
    $('gSlow').addEventListener('click', (e) => { slow = !slow; e.target.setAttribute('aria-pressed', String(slow)); e.target.textContent = slow ? 'Normal speed' : 'Slow motion'; vid.playbackRate = slow ? 0.5 : 1; });

    const AT = new URLSearchParams(location.search).has('at') ? +new URLSearchParams(location.search).get('at') : null;
    let first = true;
    let onScreen = true;
    new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); if (!onScreen) vid.pause(); else if (cur && AT == null) { const p = vid.play(); if (p) p.catch(() => {}); } }).observe(host);
    function frame() {
      requestAnimationFrame(frame);
      if (!cur || !onScreen || document.hidden) return;
      const c = cur, n = c.m.n, vt = c.vt;
      let fi;
      if (AT != null) { fi = Math.floor(AT * (n - 1)); if (vid.readyState >= 1 && !c.atSet) { c.atSet = true; vid.pause(); vid.currentTime = vt[fi]; } pose(c, fi); }
      const vidOK = vid.readyState >= 2 && !vid.error && isFinite(vid.duration);
      if (vidOK) {
        const end = Math.min(vt[n - 1] + 1 / 30, vid.duration - 0.03);
        if (AT == null && (vid.currentTime > end || vid.currentTime < vt[0] - 0.25)) { try { vid.currentTime = vt[0]; } catch (e) { } }
        const t = vid.currentTime;
        let lo = 0, hi = n - 1;
        if (t <= vt[0]) fi = 0; else if (t >= vt[n - 1]) fi = n - 1; else {
          while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (vt[mid] <= t) lo = mid; else hi = mid; }
          fi = lo + (vt[hi] > vt[lo] ? (t - vt[lo]) / (vt[hi] - vt[lo]) : 0);
        }
      } else if (vid.error) {
        fi = (((performance.now() - c.t0) / 1000) * c.m.fps * (slow ? 0.5 : 1)) % n;   // video failed: robot plays alone
      } else {
        fi = c.lastFi || 0;   // video buffering: hold the robot so the two never drift apart
      }
      c.lastFi = fi;
      if (AT != null) fi = Math.floor(AT * (n - 1));
      pose(c, fi);
      let target = c.center.clone();
      if (c.travel) { const pv = pelvis(c, Math.floor(fi)); c.follow.lerp(pv, 0.08); target.set(c.follow.x, 0, c.follow.z); }
      target.y = c.cy;
      const yw = c.yaw + yawOff + (new URLSearchParams(location.search).has('yo') ? +new URLSearchParams(location.search).get('yo') * Math.PI / 180 : 0), asp = W / H;
      let half = c.halfH; if (asp < 1) half /= asp;
      cam.left = -half * asp; cam.right = half * asp; cam.top = half; cam.bottom = -half; cam.updateProjectionMatrix();
      // same convention as the console's video comparison: image x = (cos yw, 0, sin yw) in data coords
      const dir = new THREE.Vector3(Math.sin(yw), 0, -Math.cos(yw)); // view direction
      cam.position.copy(target).addScaledVector(dir, -8).add(new THREE.Vector3(0, 0.55, 0)); cam.lookAt(target);
      key.position.copy(target).add(new THREE.Vector3(1.6, 4, 2.2)); key.target.position.copy(target);
      rim.position.copy(target).addScaledVector(dir, 4).add(new THREE.Vector3(0, 2, 0));
      r.render(sc, cam);
      if (first) { first = false; window.__robotReady = true; }
    }
    requestAnimationFrame(frame);

    // chips
    const cats = {}; MOVES.moves.forEach((m) => (cats[m.cat] = cats[m.cat] || []).push(m));
    $('cats').innerHTML = Object.entries(cats).map(([k, ms]) => `<div class="cat"><h4>${k}</h4><div class="chips">${ms.map((m) => `<button class="chip" data-n="${m.name}" aria-pressed="false"><img loading="lazy" alt="" src="${m.poster}"><span>${m.title}</span></button>`).join('')}</div></div>`).join('');
    const byName = new Map(MOVES.moves.map((m) => [m.name, m]));
    document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { select(byName.get(b.dataset.n), b); const pr = host.getBoundingClientRect(); if (pr.bottom < 60 || pr.top > innerHeight) $('gallery').scrollIntoView({ behavior: 'smooth' }); }));
    const startName = new URLSearchParams(location.search).get('move') || 'high_block';
    const start = byName.get(startName) || MOVES.moves[0];
    select(start, document.querySelector(`.chip[data-n="${start.name}"]`));
  }

  /* ---------------- boot ---------------- */
  getJSON('data/stats.json').then((s) => { STATS = s; renderStats(s); renderHero(s); }).catch(() => { $('nums').textContent = 'Numbers are temporarily unavailable.'; });
  getJSON('data/moves.json').then((m) => {
    MOVES = m;
    const go = () => initGallery().catch((e) => { $('gLoad').textContent = 'The 3D robot could not load in this browser.'; console.error(e); });
    if (!('IntersectionObserver' in window)) return go();
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '600px' });
    io.observe($('gallery'));
  });
})();
