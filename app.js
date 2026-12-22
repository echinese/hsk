(function () {
  'use strict';
  const CFG = window.APP_CONFIG;
  const F = window.FSRS;
  const STORE_KEY = 'hsk-scene-words-v1';
  const scheduler = F.fsrs(F.generatorParameters({ request_retention: CFG.RETENTION, enable_fuzz: true }));
  const $app = document.getElementById('app');
  const PLAY_ICON = '<svg viewBox="0 0 10 12"><path d="M0 0l10 6-10 6z"/></svg>';

  const LEVELS = [1, 2, 3];  // HSK levels on the site; each has data/hsk<N>.json
  let DATA = null;          // { 1: { scenes }, 2: { scenes } }
  let SCENES = [];          // all scenes of all levels (with .level)
  let WORDS = {};           // id -> word (with sceneId)
  let state = load();
  let session = null;       // current review session

  // ---------- storage ----------
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY)) || {};
      s.cards = s.cards || {}; s.days = s.days || {}; s.started = s.started || {}; s.found = s.found || {}; s.allOut = s.allOut || {};
      for (const id in s.cards) reviveCard(s.cards[id]);
      return s;
    } catch (e) { return { cards: {}, days: {}, started: {}, found: {}, allOut: {} }; }
  }
  function reviveCard(c) {
    c.due = new Date(c.due);
    if (c.last_review) c.last_review = new Date(c.last_review);
    return c;
  }
  function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }

  // ---------- helpers ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const todayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function toast(msg) {
    document.querySelectorAll('.toast').forEach(x => x.remove());
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2400);
  }

  let audio = null, playingBtn = null;
  function play(src, btn) {
    if (audio) { audio.pause(); }
    if (playingBtn) playingBtn.classList.remove('playing');
    audio = new Audio(src); playingBtn = btn || null;
    audio.preservesPitch = true; audio.playbackRate = state.speed || 1;
    if (btn) btn.classList.add('playing');
    audio.onended = audio.onerror = () => { if (btn) btn.classList.remove('playing'); };
    audio.play().catch(() => { if (btn) btn.classList.remove('playing'); });
  }
  const wordAudio = id => 'audio/' + id + '.mp3';
  const exAudio = id => 'audio/' + id + '-ex.mp3';
  const playBtn = (src, label) => `<button class="play" data-src="${src}" aria-label="${esc(label)}">${PLAY_ICON}</button>`;

  function dueCards(now = new Date()) {
    return Object.keys(state.cards).filter(id => WORDS[id] && state.cards[id].due <= now)
      .sort((a, b) => state.cards[a].due - state.cards[b].due);
  }
  function learnedCount(level) {
    return Object.keys(state.cards).filter(id => state.cards[id].reps > 0 && (!level || (WORDS[id] && WORDS[id].level === level))).length;
  }
  const curLevel = () => (DATA && DATA[state.level]) ? state.level : LEVELS[0];
  const levelWords = L => DATA[L].scenes.reduce((n, s) => n + s.words.length, 0);
  // Each level is printed in one pigment used for seal paste and painting: cinnabar, malachite, azurite.
  const INK = { 1: '#CB2B16', 2: '#0B6B4C', 3: '#2A3F9D' };
  const NUM = { 1: '一', 2: '二', 3: '三' };
  function setView(view, L) {
    document.body.dataset.view = view; document.body.dataset.level = L;
    document.querySelector('meta[name=theme-color]').content = view === 'home' ? INK[L] : '#FFFFFF';
  }
  const print = (s, cls = '') => `<div class="print ${cls}"><img src="${s.image}" alt="${esc(s.en)} illustration"></div>`;
  const lineArt = s => s.image.replace('img/', 'img/line/');   // black lines only: on the home sheet, colour belongs to the stamps
  const isToolbox = s => /grammar$/.test(s.id);
  function streak() {
    let n = 0; const d = new Date();
    if (!state.days[todayKey(d)]) d.setDate(d.getDate() - 1);
    while (state.days[todayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function sceneProgress(scene) {
    const ids = scene.words.map(w => w.id);
    return ids.filter(id => state.cards[id] && state.cards[id].reps > 0).length;
  }
  // ---------- audio speed (1x / 0.8x / 0.5x), saved on this device ----------
  const SPEEDS = [1, 0.8, 0.5];
  function updateSpeed() {
    const b = document.getElementById('speedBtn'); if (!b) return;
    const v = state.speed || 1;
    b.textContent = 'Speed ' + v + '×';
    b.classList.toggle('slow', v < 1);
    b.setAttribute('aria-label', 'Audio speed ' + v + 'x. Tap to change.');
  }
  document.getElementById('speedBtn').onclick = () => {
    const v = state.speed || 1;
    state.speed = SPEEDS[(SPEEDS.indexOf(v) + 1) % SPEEDS.length]; save(); updateSpeed();
    toast(state.speed === 1 ? 'Audio at normal speed' : 'Audio at ' + state.speed + '× speed');
    if (audio && !audio.paused) audio.playbackRate = state.speed;
  };
  updateSpeed();

  function updateTop() {
    const n = dueCards().length;
    document.getElementById('topReview').innerHTML = 'Review' + (n ? `<span class="count">${n}</span>` : '');
  }

  // ---------- learn with others: email first, then Alice-Jin's WeChat ----------
  function groupButton() {
    if (CFG.WECHAT_QR) return `<button class="btn btn-line js-group" type="button">Learn with others</button>`;
    if (CFG.COMMUNITY_URL) return `<a class="btn btn-line" href="${esc(CFG.COMMUNITY_URL)}" target="_blank" rel="noopener">Learn with others</a>`;
    return '';
  }
  function dialog(html) {
    const m = document.getElementById('modal'); m.innerHTML = html; m.hidden = false; m.scrollTop = 0;
    m.querySelectorAll('.js-close').forEach(b => b.onclick = () => { m.hidden = true; });
    return m;
  }
  // The email is the whole job: this page only says "done". The group is an extra they can open if they like.
  function showThanks() {
    const m = dialog(`<div class="dialog center">
      <h2>Check your inbox</h2>
      <p>Tap the link in my email and you're in. No email? Look in spam.</p>
      <button class="btn btn-ink js-close" type="button">Done</button>
      ${CFG.WECHAT_QR ? `<button class="linkbtn later" type="button" id="meetOthers">Meet other learners</button>` : ''}</div>`);
    const meet = m.querySelector('#meetOthers'); if (meet) meet.onclick = showWeChat;
  }
  function showWeChat() {
    dialog(`<div class="dialog center">
      <h2>Learn together</h2>
      <p>${esc(CFG.WECHAT_NOTE)}</p>
      <img class="qr" src="${esc(CFG.WECHAT_QR)}" alt="Alice-Jin's WeChat QR code">
      <p class="small phone-only">On your phone? Screenshot this, then open it with Scan in WeChat.</p>
      <button class="btn btn-ink js-close" type="button">Done</button></div>`);
  }
  document.addEventListener('click', e => { if (e.target.closest('.js-group')) state.email || !CFG.KIT_FORM_ID ? showWeChat() : askEmail(); });

  // ---------- views ----------
  // The slogan is a sticker cut out along its letters, printed in grainy ink. textLength keeps the cut in place whatever font has loaded.
  const STICKER_TEXT = 'x="16" y="42" textLength="428" lengthAdjust="spacingAndGlyphs"';
  const STICKER = `<p class="slogan"><svg viewBox="0 0 460 64" role="img" aria-label="Press the cat. Out comes a word.">
    <pattern id="specks" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M11.3 5.0h.01M19.0 7.4h.01M3.2 19.3h.01M44.1 38.4h.01M36.7 10.7h.01M25.8 13.3h.01M8.3 5.1h.01M10.3 44.5h.01M39.8 38.7h.01M38.4 9.3h.01M14.9 30.1h.01M35.1 41.0h.01M42.2 4.2h.01M29.1 32.2h.01M24.3 8.5h.01M22.7 4.3h.01M44.9 41.5h.01M26.3 14.4h.01M43.6 27.5h.01M42.4 40.7h.01M24.4 19.9h.01M28.7 20.7h.01M7.7 14.6h.01M39.0 2.1h.01M2.2 30.1h.01M13.5 25.7h.01M22.6 16.5h.01M47.9 9.4h.01M19.8 9.7h.01M30.4 13.3h.01M17.1 35.9h.01M15.4 26.8h.01M43.4 4.8h.01M3.0 11.0h.01M36.7 29.5h.01M11.4 15.9h.01M8.5 22.0h.01M2.1 33.5h.01M43.0 45.8h.01M35.3 46.1h.01M0.9 13.9h.01M46.4 37.2h.01M19.7 45.3h.01M29.8 39.3h.01M14.1 9.2h.01M21.3 6.5h.01M18.3 46.2h.01M15.9 0.5h.01M2.2 8.1h.01M37.6 17.4h.01M13.9 4.7h.01M47.1 20.3h.01M10.0 2.8h.01M2.7 8.1h.01M32.5 7.2h.01M2.0 23.6h.01M12.0 47.9h.01M5.9 25.4h.01M37.1 19.6h.01M47.4 22.9h.01M11.6 19.7h.01M1.8 20.2h.01M11.9 42.7h.01M39.9 23.9h.01M1.5 12.2h.01M11.6 10.0h.01M11.1 41.7h.01M6.8 2.5h.01M44.5 27.1h.01M47.5 19.3h.01M43.2 31.4h.01M38.0 35.7h.01M23.7 4.5h.01M10.1 41.9h.01M43.2 44.4h.01M16.2 31.5h.01M38.4 30.8h.01M39.1 25.3h.01M31.4 32.9h.01M12.9 44.3h.01M45.9 3.6h.01M46.6 46.2h.01M32.1 2.1h.01M43.2 6.1h.01M46.5 32.0h.01M2.9 8.0h.01M30.5 27.3h.01M35.8 44.5h.01M10.5 0.2h.01M44.3 0.6h.01M42.1 5.6h.01M38.9 37.6h.01M42.1 26.4h.01M42.2 9.7h.01M32.2 15.9h.01M42.8 37.1h.01M22.6 25.3h.01M1.3 1.6h.01M28.5 23.5h.01M41.5 29.2h.01M6.7 17.4h.01M36.8 25.1h.01M0.5 40.2h.01M39.7 4.1h.01M26.1 18.3h.01M37.8 14.9h.01M11.2 23.4h.01M46.4 4.6h.01M5.5 29.8h.01M42.5 24.6h.01M20.8 41.2h.01M37.3 3.2h.01M42.3 9.4h.01M14.5 40.1h.01M20.3 38.3h.01M8.0 42.0h.01M8.5 7.2h.01M23.7 16.3h.01M26.0 43.4h.01M34.1 0.3h.01M15.0 26.2h.01M23.4 34.3h.01M23.2 3.6h.01M11.8 40.7h.01M17.1 36.8h.01M47.3 30.1h.01M32.5 29.3h.01M15.0 43.8h.01M22.4 43.7h.01M14.7 41.6h.01M37.8 29.4h.01M21.2 6.8h.01M37.0 17.4h.01M31.8 6.4h.01M4.0 6.9h.01M38.8 8.5h.01M43.3 17.9h.01M27.6 16.8h.01M29.8 4.5h.01M19.3 44.9h.01M8.6 31.4h.01M15.7 14.4h.01M1.1 1.0h.01M45.6 39.8h.01M38.5 38.7h.01M45.8 7.6h.01M28.0 23.8h.01M27.5 45.0h.01M36.5 46.5h.01M5.6 31.3h.01"/></pattern>
    <path class="cut" d="M22 33H438"/><text class="cut" ${STICKER_TEXT}>Press the cat. Out comes a word.</text><text class="ink" ${STICKER_TEXT}>Press the cat. Out comes a word.</text><text fill="url(#specks)" ${STICKER_TEXT}>Press the cat. Out comes a word.</text></svg></p>`;
  function viewHome() {
    const L = curLevel(), LD = DATA[L];
    const learned = learnedCount(L), st = streak();
    const open = s => (state.found[s.id] || []).length < s.words.length;
    const first = LD.scenes.find(s => s.id === state.desk && open(s)) || LD.scenes.find(open) || LD.scenes[0];
    setView('home', L);
    $app.innerHTML = `
      <div class="home">
        <section class="intro">
          <p class="by">Alice-Jin’s</p>
          <h1>Words in Scenes</h1>
          ${STICKER}
          <div class="levels" role="tablist">${LEVELS.map(n => `<button class="level${n === L ? ' on' : ''}" role="tab" aria-selected="${n === L}" data-level="${n}"><b>${NUM[n]}</b>HSK ${n}</button>`).join('')}</div>
          ${learned ? `<p class="tally">${learned} of ${levelWords(L)} learned${st > 1 ? `, ${st} days in a row` : ''}</p>` : ''}
        </section>
        <div class="now"><button type="button" data-step="-1" aria-label="Previous scene">←</button><p id="now"></p><button type="button" data-step="1" aria-label="Next scene">→</button></div>
        <section class="desk" id="desk">
          <div class="sheet" id="sheet" role="button" tabindex="0" aria-label="Stamp a word from this scene"></div>
          <div class="score" id="score" role="img"><p><b>0</b><span></span></p><i><u></u></i><small>all hiding</small></div>
          <div class="tail"><i id="tail"></i></div>
          <div class="bubble" id="bubble"></div>
          <p class="pressed" id="pressed"></p>
        </section>
        <ol class="toc">
          ${LD.scenes.map((s, i) => {
            const n = sceneProgress(s), all = s.words.length;
            return `<li><a href="#/scene/${s.id}" data-i="${i}"><span class="toc-n">${isToolbox(s) ? '＋' : i + 1}</span><span class="toc-t"><span class="toc-en">${esc(s.en)}</span><span class="toc-zh" lang="zh">${esc(s.zh)}</span></span><span class="toc-now"></span>${pressed(s).length === all || state.allOut[s.id] ? catMark : ''}${n ? `<span class="toc-p">${n === all ? 'all learned' : `${n}/${all} learned`}</span>` : ''}</a></li>`;
          }).join('')}
        </ol>
      </div>`;
    $app.querySelectorAll('.level').forEach(b => b.onclick = () => switchLevel(b, Number(b.dataset.level)));
    setUpDesk(LD.scenes, first);
  }

  // The new pigment floods the page from the button that was pressed.
  function switchLevel(btn, L) {
    if (L === curLevel()) return;
    const go = () => { state.level = L; save(); viewHome(); };
    if (reduceMotion()) return go();
    const r = btn.getBoundingClientRect(), x = r.left + 24, y = r.top + r.height / 2;
    const f = document.createElement('div'); f.className = 'flood'; f.style.background = INK[L];
    document.body.appendChild(f);
    f.animate([{ clipPath: `circle(0 at ${x}px ${y}px)` }, { clipPath: `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)` }], { duration: 480, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' })
      .onfinish = () => { go(); f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = () => f.remove(); };
  }

  // Words the cat has pressed out, per scene: [word id, x, y, rotation, outlined]. Position is a share of the sheet.
  // "Pressed out" only means seen once. Learned still comes from review.
  const pressed = s => state.found[s.id] || (state.found[s.id] = []);
  const CHOPS_SHOWN = 40;
  // Prints are drawn once as small bitmaps. A live SVG filter on each of them was recomputed on every bounce of the paper and made phones stutter.
  const NOISE = 256;
  const noiseTile = cell => {      // smooth tiling noise, 0..1
    const n = NOISE / cell, g = Float32Array.from({ length: n * n }, Math.random), out = new Float32Array(NOISE * NOISE), ease = t => t * t * (3 - 2 * t);
    for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) {
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell), fx = ease(x / cell - gx), fy = ease(y / cell - gy), a = (gx + 1) % n, b = ((gy + 1) % n) * n, c = gy * n;
      out[y * NOISE + x] = (g[c + gx] * (1 - fx) + g[c + a] * fx) * (1 - fy) + (g[b + gx] * (1 - fx) + g[b + a] * fx) * fy;
    }
    return out;
  };
  let grit = null, wobble = null;
  const warmUp = () => { if (!grit) { grit = noiseTile(2); wobble = noiseTile(16); } };
  function drawPrint(cv, chars, fs, line, ink) {
    warmUp();
    const k = Math.min(3, Math.max(2, devicePixelRatio || 1)), m = 5, px = line ? 13 : 8, pt = line ? 11 : 7, pb = line ? 14 : 10, lh = fs * 1.08;
    const w = Math.ceil(fs + px * 2 + m * 2), h = Math.ceil(lh * chars.length + pt + pb + m * 2), W = Math.round(w * k), H = Math.round(h * k);
    cv.width = W; cv.height = H; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const src = document.createElement('canvas'); src.width = W; src.height = H;
    const g = src.getContext('2d', { willReadFrequently: true }); g.scale(k, k);
    g.fillStyle = ink; g.fillRect(m, m, w - m * 2, h - m * 2);
    if (line) { g.fillStyle = '#fff'; g.fillRect(m + 5, m + 5, w - m * 2 - 10, h - m * 2 - 10); }
    g.fillStyle = line ? ink : '#fff'; g.font = `900 ${fs}px "Noto Serif SC", "Songti SC", serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    chars.forEach((ch, i) => g.fillText(ch, w / 2, m + pt + lh * i + lh / 2 + fs * .38));
    const a = new Uint32Array(g.getImageData(0, 0, W, H).data.buffer), c = cv.getContext('2d'), out = c.createImageData(W, H), b = new Uint32Array(out.data.buffer);
    const ox = Math.random() * NOISE | 0, oy = Math.random() * NOISE | 0, q = NOISE - 1, d = 3.4 * k;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = x / k + ox | 0, v = y / k + oy | 0, n = (v & q) * NOISE + (u & q), n2 = (v + 97 & q) * NOISE + (u + 53 & q);
      if (grit[((y / k * 1.7 + oy | 0) & q) * NOISE + ((x / k * 1.7 + ox | 0) & q)] > .87) continue;      // where the seal paste did not take
      const sx = x + (wobble[n] - .5) * d | 0, sy = y + (wobble[n2] - .5) * d | 0;
      if (sx >= 0 && sy >= 0 && sx < W && sy < H) b[y * W + x] = a[sy * W + sx];
    }
    c.putImageData(out, 0, 0);
  }
  function chopEl([id, x, y, rot, line], sheet) {
    const c = document.createElement('canvas'), word = WORDS[id].word, chars = [...word];
    const fs = (chars.length > 3 ? 30 : chars.length > 1 ? 38 : 52) * Math.min(1, sheet.clientWidth / 420), ink = INK[curLevel()];
    c.className = 'chop'; c.textContent = word; c.dataset.id = id; c.style.setProperty('--r', rot + 'deg');
    const draw = () => drawPrint(c, chars, fs, line, ink), font = `900 ${fs}px "Noto Serif SC"`;
    draw(); sheet.appendChild(c);
    if (document.fonts && !document.fonts.check(font, word)) document.fonts.load(font, word).then(() => { if (c.isConnected) draw(); }).catch(() => {});
    // keep the whole print on the paper
    const W = sheet.clientWidth, H = sheet.clientHeight, hw = parseFloat(c.style.width) / 2 + 3, hh = parseFloat(c.style.height) / 2 + 3;
    let cx = Math.max(hw, Math.min(W - hw, x * W)), cy = Math.max(hh, Math.min(H - hh, y * H));
    // and out of the corner where the score is, by the shorter way
    const sc = document.getElementById('score'), dx = cx + hw + 3 - (W - sc.offsetWidth), dy = sc.offsetHeight - (cy - hh - 3);
    if (dx > 0 && dy > 0) { if (dx < dy) cx -= dx; else cy += dy; }
    c.style.left = cx + 'px'; c.style.top = cy + 'px';
  }
  const catMark = `<svg class="toc-cat" viewBox="12 14 48 50" role="img" aria-label="All words pressed out">${CAT_FACE}</svg>`;
  const bigChop = s => `<div class="big-chop"><svg viewBox="12 14 48 50" aria-hidden="true">${CAT_AWAKE}</svg><b>ALL ${s.words.length}</b></div>`;

  // The cat on the big seal opens its eyes, blinks twice, meows and dozes off again.
  function wakeCat(big) {
    if (!big || big.classList.contains('awake')) return;
    big.classList.add('awake'); setTimeout(() => { if (big.isConnected) meow(); }, reduceMotion() ? 200 : 1350);
    setTimeout(() => big.classList.remove('awake'), 2900);
  }

  function setUpDesk(scenes, first) {
    const desk = document.getElementById('desk'), sheet = document.getElementById('sheet');
    const bubble = document.getElementById('bubble'), tally = document.getElementById('pressed'), score = document.getElementById('score');
    const tail = document.getElementById('tail'); let deskW = desk.clientWidth;
    new ResizeObserver(() => { deskW = desk.clientWidth; sheet.querySelectorAll('.lines').forEach(place); }).observe(desk);
    const seal = mountSeal(desk, $app.querySelector('h1'), x => { tail.style.transform = `translateX(${Math.max(24, Math.min(deskW - 40, x))}px)`; });
    const touch = matchMedia('(hover: none)').matches;
    const toc = $app.querySelector('.toc'), rows = [...toc.querySelectorAll('a')], now = document.getElementById('now');
    toc.insertAdjacentHTML('beforeend', `<li class="runner" aria-hidden="true"><svg viewBox="12 14 48 50">${CAT_AWAKE}</svg></li>`);
    const runner = toc.lastElementChild;
    let scene = null, wanted = null, nap = 0, over = false, finale = 0;

    // The picture as large as it can be without going under the score: below it, or to the left of it.
    function place(box) {
      const ratio = Number(box.dataset.ratio); if (!ratio) return;
      const W = sheet.clientWidth, H = sheet.clientHeight, m = W * .03, sw = score.offsetWidth - 8, sh = score.offsetHeight - 4;
      const under = Math.min(W - m * 2, (H - sh - m) * ratio), beside = Math.min(W - sw - m, (H - m * 2) * ratio), left = beside >= under;
      const w = Math.max(under, beside), h = w / ratio;
      box.style.cssText = `width:${w}px;height:${h}px;left:${left ? m + (W - sw - m - w) / 2 : (W - w) / 2}px;top:${left ? (H - h) / 2 : sh + (H - sh - m - h) / 2}px`;
    }
    // Count next to the marked scene, left out where it would push the row onto a second line.
    function tallyRow() {
      rows.forEach((r, i) => {
        const el = r.querySelector('.toc-now'); el.textContent = '';
        if (scenes[i] !== wanted) return;
        const h = r.offsetHeight; el.textContent = `${pressed(wanted).length} of ${wanted.words.length}`;
        if (r.offsetHeight > h) el.textContent = '';
      });
    }
    // The scene on the sheet stays marked in the list, and a small cat runs to it.
    function mark(s) {
      const i = scenes.indexOf(s), row = rows[i], from = runner.offsetTop, first = !runner.classList.contains('here');
      rows.forEach(r => { r.classList.toggle('on', r === row); if (r === row) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current');
        });
      tallyRow();
      const to = row.offsetTop + (row.offsetHeight - runner.offsetHeight) / 2; runner.style.top = to + 'px'; runner.classList.add('here', 'up');
      clearTimeout(nap); nap = setTimeout(() => runner.classList.remove('up'), 1400);
      now.innerHTML = `<b>${esc(s.en)}</b> <span lang="zh">${esc(s.zh)}</span>`;
      if (first) return; tick(i);
      if (!reduceMotion()) runner.animate([{ transform: `translateY(${from - to}px)` }, { transform: `translate(-9px,${(from - to) * .45}px) rotate(${to > from ? 14 : -14}deg) scale(1.15,.92)`, offset: .5 }, { transform: 'translateY(0) scale(.9,1.12)', offset: .82 }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.4,0,.3,1)' });
    }
    function count(bump) {
      const n = pressed(scene).length, all = scene.words.length;
      tallyRow();
      const [num, of, bar, left] = ['b', 'span', 'u', 'small'].map(q => score.querySelector(q)), up = bump && num.textContent !== String(n);
      num.textContent = n; of.textContent = '/' + all; bar.style.transform = `scaleX(${n / all})`;
      left.textContent = n === all ? 'all out!' : n ? `${all - n} to go` : 'all hiding';
      score.classList.toggle('full', n === all); score.setAttribute('aria-label', `${n} of ${all} words pressed out`);
      if (up && !reduceMotion()) num.animate([{ transform: 'translateY(-5px) scale(1.35)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3,1.5,.5,1)' });
      tally.innerHTML = `<a href="#/scene/${scene.id}">${n === all ? 'Now learn them' : 'See the word list'} →</a>${n === all ? '<button class="linkbtn" type="button" id="again">Play again</button>' : ''}`;
      if (n === all) document.getElementById('again').onclick = playAgain;
    }
    // A clean sheet of the same scene. The cat in the list stays: that scene has been completed once.
    function playAgain() {
      const s = scene; if (wanted !== s) return;
      clearTimeout(finale); state.allOut[s.id] = 1; state.found[s.id] = []; state.desk = s.id; save();
      turn(s, sheet.lastElementChild.querySelector('img'), 'Fresh paper! Press me again.');
      const r = sheet.getBoundingClientRect(); if (r.top < 0) desk.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    }
    // The cat lands and the new sheet spreads out from under it.
    function turn(s, im, line) {
      seal.press(sheet.clientWidth / 2, sheet.clientHeight / 2, (px, py) => {
        if (wanted !== s) return;
        const old = [...sheet.children], el = lay(s, im), clear = () => old.forEach(o => o.remove());
        if (line) bubble.firstElementChild.textContent = line;
        if (reduceMotion()) clear();
        else el.animate([{ clipPath: `circle(4% at ${px}px ${py}px)` }, { clipPath: `circle(150% at ${px}px ${py}px)` }], { duration: 380, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = clear;
        if (!over) setTimeout(() => { if (!over) seal.rest(); }, 380);
      });
    }
    function lay(s, im) {      // picture, earlier stamps, and the big seal if the scene is complete
      sheet.insertAdjacentHTML('beforeend', `<div class="layer"><div class="lines" data-ratio="${im.naturalWidth / im.naturalHeight || 1}"><img src="${lineArt(s)}" alt="${esc(s.en)} illustration"></div></div>`);
      const el = sheet.lastElementChild, mine = pressed(s); place(el.querySelector('.lines'));
      mine.slice(-CHOPS_SHOWN).forEach(e => chopEl(e, el));
      if (mine.length === s.words.length) el.insertAdjacentHTML('beforeend', bigChop(s));
      scene = s; count(); bubble.className = 'bubble';
      bubble.innerHTML = `<p class="says">${mine.length === s.words.length ? 'Nothing left in here! Pat my big face.' : 'Press me anywhere on the paper.'}</p>`;
      return el;
    }

    function show(s) {
      if (wanted === s) return; wanted = s; clearTimeout(finale); mark(s);
      const im = new Image(); im.src = lineArt(s);
      const ready = im.decode ? im.decode().catch(() => {}) : Promise.resolve();
      ready.then(() => {
        if (wanted !== s || !sheet.isConnected) return;
        if (!scene) return lay(s, im);
        turn(s, im);
      });
    }

    function stampWord(x, y) {
      seal.press(x, y, () => {
        if (!scene) return;
        const s = scene, mine = pressed(s), have = new Set(mine.map(e => e[0]));
        const left = s.words.filter(w => !have.has(w.id));                 // no repeats until every word is out
        const w = shuffle((left.length ? left : s.words).slice())[0];
        const layer = sheet.lastElementChild, W = sheet.clientWidth, H = sheet.clientHeight;
        const entry = [w.id, +(x / W).toFixed(3), +(y / H).toFixed(3), +(Math.random() * 12 - 6).toFixed(1), Math.random() < .35 ? 1 : 0];
        if (left.length) mine.push(entry); else { mine.splice(mine.findIndex(e => e[0] === w.id), 1); mine.push(entry); }
        state.desk = s.id; save();
        knock(); buzz(); seal.nextLabel();
        layer.querySelectorAll(`.chop[data-id="${w.id}"]`).forEach(c => c.remove()); chopEl(entry, layer);
        const chops = layer.querySelectorAll('.chop'); if (chops.length > CHOPS_SHOWN) chops[0].remove();
        if (!reduceMotion()) sheet.animate([{ transform: 'translateY(3px)' }, { transform: 'none' }], { duration: 140 });
        say(w); count(true);
        setTimeout(() => play(wordAudio(w.id)), 120);
        if (touch) setTimeout(() => seal.rest(), 650);   // no pointer to follow: get out of the way of the print
        if (left.length === 1) finale = setTimeout(() => {
          if (scene !== s || !sheet.isConnected) return;
          seal.press(W / 2, H / 2, () => {
            if (scene !== s) return;
            const row = $app.querySelector(`.toc a[data-i="${scenes.indexOf(s)}"]`);
            if (!row.querySelector('.toc-cat')) row.querySelector('.toc-t').insertAdjacentHTML('afterend', catMark);
            knock(); buzz(); sheet.lastElementChild.insertAdjacentHTML('beforeend', bigChop(s));
            if (!reduceMotion()) sheet.animate([{ transform: 'translateY(9px) rotate(.6deg)' }, { transform: 'translateY(-3px)' }, { transform: 'none' }], { duration: 260 });
            seal.rest(); setTimeout(() => wakeCat(sheet.querySelector('.big-chop')), 350);
          });
        }, 1500);
      });
    }

    // The cat uses the word it has just pressed out.
    function say(w) {
      bubble.className = 'bubble talk';
      bubble.innerHTML = `<p class="word"><b lang="zh">${esc(w.word)}</b> <span class="py">${esc(w.pinyin)}</span> ${esc(w.en)}</p>
        <div class="ex">${playBtn(exAudio(w.id), 'Hear the sentence')}<div><div class="ex-zh" lang="zh">${w.ex_zh.split(w.word).map(esc).join(`<mark>${esc(w.word)}</mark>`)}</div><div class="ex-py">${esc(w.ex_py)}</div><div class="ex-en">${esc(w.ex_en)}</div></div></div>`;
      if (!reduceMotion()) bubble.animate([{ transform: 'translateY(-8px) scale(.97)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.3,1.5,.5,1)' });
    }
    bubble.onclick = e => { const b = bubble.querySelector('.play'); if (b && !e.target.closest('.play')) play(b.dataset.src, b); };

    const at = e => { const r = desk.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    sheet.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { over = true; seal.moveTo(...at(e)); } });
    sheet.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !sheet.querySelector('.awake')) seal.moveTo(...at(e)); });
    sheet.addEventListener('pointerleave', () => { over = false; seal.rest(); });
    sheet.addEventListener('click', e => {
      const big = sheet.querySelector('.big-chop'), r = big && big.getBoundingClientRect();
      if (r && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) { seal.rest(); return wakeCat(big); }
      stampWord(...at(e));
    });
    sheet.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault();
      stampWord(sheet.clientWidth * (.2 + Math.random() * .6), sheet.clientHeight * (.2 + Math.random() * .6));
    });
    // On the way from the list to the paper the pointer crosses other rows: don't let those take over.
    let timer = 0, trail = [];
    toc.addEventListener('pointermove', e => { trail.push([e.clientX, e.clientY, e.timeStamp]); trail = trail.filter(p => e.timeStamp - p[2] < 140); });
    rows.forEach(a => {
      const s = scenes[a.dataset.i];
      a.addEventListener('pointerenter', e => {
        if (e.pointerType !== 'mouse') return;
        const p = trail[0], leaving = p && e.clientX - p[0] > 12 && e.clientX - p[0] > Math.abs(e.clientY - p[1]) * .5;
        clearTimeout(timer); timer = setTimeout(() => show(s), leaving ? 420 : 60);
      });
      // A click picks the scene for the cat. The word list has its own link under the sheet.
      a.addEventListener('click', e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault(); clearTimeout(timer); state.desk = s.id; save(); show(s);
        const top = document.querySelector('.now').offsetParent ? document.querySelector('.now') : desk, r = sheet.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) top.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
      });
      a.addEventListener('pointerleave', () => clearTimeout(timer));
      a.addEventListener('focus', () => { if (a.matches(':focus-visible')) show(s); });
    });
    $app.querySelectorAll('.now button').forEach(b => b.onclick = () => show(scenes[(scenes.indexOf(wanted) + Number(b.dataset.step) + scenes.length) % scenes.length]));
    show(first); setTimeout(() => { warmUp(); drawPrint(document.createElement('canvas'), ['词'], 38, 0, '#000'); }, 300);   // so the first press is as quick as the rest
    if (!touch) setTimeout(() => scenes.forEach(s => { new Image().src = lineArt(s); }), 1200);
  }

  function viewScene(id) {
    const s = SCENES.find(x => x.id === id);
    if (!s) return viewHome();
    if (state.level !== s.level) { state.level = s.level; save(); }
    const LS = DATA[s.level].scenes;
    const idx = LS.indexOf(s);
    const inReview = s.words.every(w => state.cards[w.id]);
    const got = sceneProgress(s);
    setView('scene', s.level);
    $app.innerHTML = `
      <a class="back" href="#/">← All HSK ${s.level} scenes</a>
      <div class="scene-head">
        <div>
          <h1 lang="zh">${esc(s.zh)}</h1>
          <p class="en">${esc(s.en)}</p>
          <p class="count">${s.words.length} words. ${got ? `You know ${got}.` : 'Tap one to see it in a sentence.'}</p>
          ${inReview ? `<a class="btn btn-ink" href="#/review">Review these words</a>`
                     : `<button class="btn btn-ink" id="addScene">${s.words.some(w => state.cards[w.id]) ? 'Add the other' : 'Learn these'} ${s.words.filter(w => !state.cards[w.id]).length} words</button>`}
        </div>
        ${print(s, 'big')}
      </div>
      <div class="words">
        ${s.words.map(w => {
          const c = state.cards[w.id];
          const tag = !c ? '' : c.reps > 0 ? '<i class="mark">learned</i>' : 'to learn';
          return `<div class="word" data-id="${w.id}">
            <div class="word-row" role="button" tabindex="0">
              ${playBtn(wordAudio(w.id), 'Play ' + w.word)}
              <div><div class="w-zh"><span lang="zh">${esc(w.word)}</span></div><div class="w-py">${esc(w.pinyin)}</div></div>
              <div class="w-en"><span class="pos">${esc(w.pos)}</span>${esc(w.en)}</div>
              <div class="w-state">${tag}</div>
            </div>
            <div class="word-detail">
              <div class="ex">${playBtn(exAudio(w.id), 'Play example')}
                <div><div class="ex-zh">${esc(w.ex_zh)}</div><div class="ex-py">${esc(w.ex_py)}</div><div class="ex-en">${esc(w.ex_en)}</div></div>
              </div>
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="cta-row" style="margin-top:24px">
        ${idx > 0 ? `<a class="btn btn-line" href="#/scene/${LS[idx - 1].id}">← ${esc(LS[idx - 1].en)}</a>` : ''}
        ${idx < LS.length - 1 ? `<a class="btn btn-line" href="#/scene/${LS[idx + 1].id}">${esc(LS[idx + 1].en)} →</a>` : ''}
      </div>`;
    const add = document.getElementById('addScene');
    if (add) add.onclick = () => {
      const now = new Date();
      s.words.forEach(w => { if (!state.cards[w.id]) state.cards[w.id] = F.createEmptyCard(now); });
      state.started[s.id] = true; save(); updateTop();
      location.hash = '#/review';
    };
    $app.querySelectorAll('.word-row').forEach(row => {
      const toggle = e => { if (e.target.closest('.play')) return; row.parentElement.classList.toggle('open'); };
      row.onclick = toggle;
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e); } };
    });
  }

  // ---------- email ----------
  // Asked once by itself, after a finished review. The buttons on the finish page and in the footer open it any time.
  const needEmail = () => !!CFG.KIT_FORM_ID && !state.email && !state.emailSkipped;
  // Kit answers with a status: success, failed, or quarantined (the visitor has to pass Kit's own check first).
  async function subscribe(email) {
    const fd = new FormData(); fd.append('email_address', email);
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
    try {
      const r = await fetch('https://app.kit.com/forms/' + encodeURIComponent(CFG.KIT_FORM_ID) + '/subscriptions', { method: 'POST', body: fd, headers: { Accept: 'application/json' }, signal: stop.signal });
      const d = await r.json();
      if (r.ok && d.status === 'success') return { ok: true };
      if (d.status === 'quarantined' && /^https:\/\/app\.(kit|convertkit)\.com\//.test(d.url)) return { check: d.url };
    } catch (e) { /* offline, blocked or not JSON: reported below */ } finally { clearTimeout(t); }
    return {};
  }
  function askEmail() {
    const m = dialog(`<form class="dialog" id="emailForm" novalidate>
      <h2>Learning Chinese on your own?</h2>
      <p>Leave your email and I'll send you my letters about Chinese.${CFG.WECHAT_QR ? " I'm also gathering learners on WeChat for a small study group, and you can be one of the first." : ''}</p>
      <p class="sign">Alice-Jin</p>
      <input type="email" id="emailInput" placeholder="you@example.com" autocomplete="email" aria-label="Your email" aria-describedby="emailErr">
      <div class="err" id="emailErr" role="alert"></div>
      <button class="btn btn-ink" type="submit">Count me in</button>
      <button class="linkbtn later" type="button" id="emailLater">Not now</button>
      <p class="small">Free. Unsubscribe any time.</p>
    </form>`);
    const form = m.firstElementChild, input = form.querySelector('input'), err = form.querySelector('.err'), go = form.querySelector('[type=submit]');
    input.focus({ preventScroll: true });
    form.onsubmit = async e => {
      e.preventDefault(); if (go.disabled) return;
      const email = input.value.trim(); err.textContent = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'Please check your email address.'; return; }
      go.disabled = true; go.textContent = 'Sending…';
      const r = await subscribe(email);
      if (!form.isConnected || m.hidden) { if (r.ok) { state.email = email; save(); } return; }
      go.disabled = false; go.textContent = 'Count me in';
      const done = () => { state.email = email; save(); showThanks(); };
      if (r.ok) return done();
      if (!r.check) { err.textContent = "That didn't go through. Please check the address and your connection, then try again."; return; }
      err.innerHTML = `One more step: <a href="${esc(r.check)}" target="_blank" rel="noopener">show you're not a robot</a>, then come back here.`;
      err.querySelector('a').onclick = () => setTimeout(done, 600);
    };
    form.querySelector('#emailLater').onclick = () => { state.emailSkipped = true; save(); m.hidden = true; };
  }

  // ---------- review ----------
  function startSession() {
    const ids = dueCards().slice(0, CFG.SESSION_SIZE);
    session = { queue: ids.map(id => ({ id })), total: ids.length, done: 0, correct: 0 };
  }
  function viewReview() {
    setView('review', curLevel());
    if (!Object.keys(state.cards).length) {
      $app.innerHTML = `<div class="empty"><p>You haven't added any words yet.</p><a class="btn btn-ink" href="#/scene/${DATA[curLevel()].scenes[0].id}">Start with Scene 1</a></div>`;
      return;
    }
    if (!session || (!session.queue.length && session.finished)) startSession();
    if (!session.total) {
      const next = Object.values(state.cards).reduce((a, c) => (!a || c.due < a) ? c.due : a, null);
      $app.innerHTML = `<div class="empty"><p>All caught up! Nothing to review right now.</p>
        ${next ? `<p>Next review: ${next.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</p>` : ''}
        <a class="btn btn-line" href="#/">Add another scene</a></div>`;
      return;
    }
    nextQuestion();
  }

  function sceneOf(id) { return SCENES.find(s => s.id === WORDS[id].sceneId); }

  // A wrong option must never also be a right answer.
  // Listen: no option may sound exactly the same (他/她/它, 是/事, 在/再 ...).
  // Fill in the blank: no option may fit the same slot, so options come from a different
  // word class (nouns, pronouns and numbers count as one class; verbs and adjectives as another;
  // adverbs, conjunctions and prepositions as a third, since 如果/其实/为了 can all open a sentence).
  const sound = w => w.pinyin.toLowerCase().replace(/[^a-zü\u0300-\u036f\u00c0-\u024f]/g, '');
  const CLASS = { n: 'nom', pron: 'nom', num: 'nom', v: 'pred', adj: 'pred', adv: 'func', conj: 'func', prep: 'func' };
  const classes = w => new Set(String(w.pos).toLowerCase().split('/').map(p => {
    const t = p.trim().replace(/\.$/, '').split(/[\s.]/)[0];
    return CLASS[t] || t;
  }).filter(Boolean));
  function fitsSameSlot(a, b) {
    const ca = classes(a), cb = classes(b);
    if (!ca.size || !cb.size) return true;   // unknown word class: don't risk it
    for (const c of ca) if (cb.has(c)) return true;
    return false;
  }
  function okDistractor(w, x, type) {
    if (x.id === w.id || x.word === w.word) return false;
    if (type === 'listen') return sound(x) !== sound(w);
    if (type === 'cloze') return !fitsSameSlot(w, x) && !w.ex_zh.includes(x.word);
    return true;
  }
  function distractors(id, n, type) {
    const w = WORDS[id], scene = sceneOf(id);
    let pool = scene.words.filter(x => okDistractor(w, x, type));
    if (pool.length < n) pool = pool.concat(Object.values(WORDS).filter(x => x.level === w.level && x.sceneId !== w.sceneId && okDistractor(w, x, type)));
    const seenWord = new Set([w.word]), seenSound = new Set([sound(w)]), out = [];
    for (const x of shuffle(pool.slice())) {
      if (seenWord.has(x.word) || (type === 'listen' && seenSound.has(sound(x)))) continue;
      seenWord.add(x.word); seenSound.add(sound(x)); out.push(x);
      if (out.length === n) break;
    }
    return out;
  }

  function nextQuestion() {
    if (!session.queue.length) return finish();
    const item = session.queue[0];
    const w = WORDS[item.id], c = state.cards[item.id], scene = sceneOf(item.id);
    const types = ['recall'];
    if (c.reps > 0) { types.push('listen'); if (w.ex_zh.includes(w.word)) types.push('cloze'); }
    const type = item.type || types[Math.floor(Math.random() * types.length)];
    item.type = type;
    window.scrollTo(0, 0);
    const head = `<div class="progress"><span>${session.done} / ${session.total}</span><div class="bar"><i style="width:${session.done / session.total * 100}%"></i></div><a class="back" href="#/">Exit</a></div>`;
    setView('review', scene.level);
    const thumb = `${print(scene, 'thumb')}<div class="scene-tag">${esc(scene.zh)} · ${esc(scene.en)}</div>`;
    const answer = `<div class="answer">
        <div style="display:flex;gap:10px;align-items:center">${playBtn(wordAudio(w.id), 'Play word')}
          <div><span class="w-zh">${esc(w.word)}</span> <span class="w-py">${esc(w.pinyin)}</span><div class="w-en"><span class="pos">${esc(w.pos)}</span>${esc(w.en)}</div></div></div>
        <div class="ex" style="margin-top:10px">${playBtn(exAudio(w.id), 'Play example')}
          <div><div class="ex-zh">${esc(w.ex_zh)}</div><div class="ex-py">${esc(w.ex_py)}</div><div class="ex-en">${esc(w.ex_en)}</div></div></div>
      </div>`;

    if (type === 'recall') {
      const isNew = c.reps === 0;
      $app.innerHTML = `<div class="review">${head}<div class="deck"><i class="deck-b"></i><i class="deck-b deck-b2"></i><div class="qcard enter"><div class="stamp" aria-hidden="true"></div>${thumb}
        <div class="q-prompt">${isNew ? 'New word — look, listen, then rate how well you know it' : 'Do you remember what this means?'}</div>
        <div class="big-zh">${esc(w.word)}</div>
        <div id="reveal">${isNew ? '' : `<button class="btn btn-ink" id="showBtn" style="margin-top:14px">Show answer</button>`}</div>
        <div id="ans" ${isNew ? '' : 'hidden'}>${answer}${rateButtons(c)}</div>
      </div></div></div>`;
      play(wordAudio(w.id));
      const show = document.getElementById('showBtn');
      if (show) show.onclick = () => { document.getElementById('reveal').hidden = true; document.getElementById('ans').hidden = false; };
      $app.querySelectorAll('.rate').forEach(b => b.onclick = () => {
        if (item.rated) return; item.rated = true;
        b.classList.add('picked'); b.blur();
        flyOut(item, Number(b.dataset.r));
      });
      enableDrag(item);
    } else {
      const opts = shuffle([w].concat(distractors(item.id, 3, type)));
      const prompt = type === 'listen'
        ? `<div class="q-prompt">Listen. Which word do you hear?</div><button class="play" style="width:72px;height:72px;margin:10px auto" id="bigPlay">${PLAY_ICON}</button>`
        : `<div class="q-prompt">Fill in the blank</div><div class="cloze">${esc(w.ex_zh).split(esc(w.word)).join('<u>&nbsp;</u>')}</div><div class="ex-en">${esc(w.ex_en)}</div>`;
      $app.innerHTML = `<div class="review">${head}<div class="deck"><i class="deck-b"></i><i class="deck-b deck-b2"></i><div class="qcard enter"><div class="stamp" aria-hidden="true"></div>${thumb}${prompt}
        <div class="choices">${opts.map(o => `<button class="choice" data-id="${o.id}">${esc(o.word)}</button>`).join('')}</div>
        <div id="after" hidden></div></div></div></div>`;
      if (type === 'listen') {
        const bp = document.getElementById('bigPlay');
        bp.onclick = () => play(wordAudio(w.id), bp); play(wordAudio(w.id), bp);
      }
      $app.querySelectorAll('.choice').forEach(b => b.onclick = () => {
        if (item.answered) return; item.answered = true;
        const ok = b.dataset.id === w.id;
        b.classList.add(ok ? 'right' : 'wrong'); if (ok) { knock(); buzz(); }
        $app.querySelector(`.choice[data-id="${w.id}"]`).classList.add('right');
        const after = document.getElementById('after');
        after.innerHTML = answer + `<button class="btn btn-ink" id="nextBtn" style="margin-top:16px">Next</button>`;
        after.hidden = false;
        play(ok ? exAudio(w.id) : wordAudio(w.id));
        document.getElementById('nextBtn').onclick = () => { if (item.rated) return; item.rated = true; flyOut(item, ok ? F.Rating.Good : F.Rating.Again); };
      });
    }
  }

  function rateButtons(c) {
    const now = new Date();
    const prev = scheduler.repeat(c, now);
    const label = r => humanInterval(prev[r].card.due - now);
    return `<p class="rate-hint">How well did you know it? The word comes back after the time shown.</p><div class="rates">
      <button class="rate again" data-r="${F.Rating.Again}"><span class="arr">←</span>Again<small>${label(F.Rating.Again)}</small></button>
      <button class="rate" data-r="${F.Rating.Hard}"><span class="arr">↓</span>Hard<small>${label(F.Rating.Hard)}</small></button>
      <button class="rate" data-r="${F.Rating.Good}"><span class="arr">↑</span>Good<small>${label(F.Rating.Good)}</small></button>
      <button class="rate" data-r="${F.Rating.Easy}"><span class="arr">→</span>Easy<small>${label(F.Rating.Easy)}</small></button></div>`;
  }
  function humanInterval(ms) {
    const m = Math.round(ms / 60000);
    if (m < 60) return Math.max(1, m) + ' min';
    const h = Math.round(m / 60); if (h < 24) return h + ' h';
    const d = Math.round(h / 24); if (d < 31) return d + ' d';
    return Math.round(d / 30) + ' mo';
  }

  // ---------- throwing the card ----------
  // Again flies left, Hard down, Good up, Easy right.
  const FLY = { [F.Rating.Again]: 'left', [F.Rating.Hard]: 'down', [F.Rating.Good]: 'up', [F.Rating.Easy]: 'right' };
  const RATING_OF = { left: F.Rating.Again, down: F.Rating.Hard, up: F.Rating.Good, right: F.Rating.Easy };
  const NAME = { [F.Rating.Again]: 'Again', [F.Rating.Hard]: 'Hard', [F.Rating.Good]: 'Good', [F.Rating.Easy]: 'Easy' };
  const DIR = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  function reduceMotion() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  function setStamp(card, rating, strength) {
    const st = card.querySelector('.stamp'); if (!st) return;
    st.textContent = rating ? NAME[rating] : '';
    st.className = 'stamp' + (rating ? ' s-' + FLY[rating] : '');
    st.style.opacity = rating ? Math.min(1, strength) : 0;
  }

  // Lift the card out of the page so it can fly over everything without making the page scroll.
  function liftCard(card) {
    const r = card.getBoundingClientRect();
    const deck = card.parentElement; deck.style.minHeight = r.height + 'px';
    Object.assign(card.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', margin: '0', zIndex: 50 });
    card.classList.remove('enter'); card.classList.add('flying');
  }

  function flyOut(item, rating, from) {
    const card = $app.querySelector('.qcard');
    whoosh(FLY[rating]); buzz();
    if (!card || reduceMotion()) return setTimeout(() => grade(item, rating), 180);
    const [dx, dy] = DIR[FLY[rating]];
    setStamp(card, rating, 1);
    liftCard(card);
    const far = Math.max(innerWidth, innerHeight) * 1.25;
    let anim;
    if (from) {
      // keep the momentum of the hand
      let { x, y, r, vx, vy } = from;
      if (Math.hypot(vx, vy) < 1.2) { vx = dx * 2.2; vy = dy * 2.2; }
      const n = Math.hypot(vx, vy);
      const x1 = x + vx / n * far, y1 = y + vy / n * far;
      const spin = r + Math.sign(vx || dx || 1) * (24 + Math.random() * 16);
      const ms = Math.max(240, Math.min(460, far / n));
      anim = card.animate([
        { transform: `translate(${x}px,${y}px) rotate(${r}deg)` },
        { transform: `translate(${x1}px,${y1}px) rotate(${spin}deg) scale(.9)` }
      ], { duration: ms, easing: 'cubic-bezier(.2,.65,.45,1)', fill: 'forwards' });
    } else {
      // wind up, then throw
      const side = dx || (Math.random() < .5 ? -1 : 1);
      const spin = dx ? dx * (34 + Math.random() * 14) : side * (10 + Math.random() * 10);
      anim = card.animate([
        { transform: 'translate(0,0) rotate(0) scale(1)', easing: 'cubic-bezier(.3,0,.3,1)' },
        { transform: `translate(${-dx * 26}px,${-dy * 26}px) rotate(${-side * 4}deg) scale(1.05)`, offset: .3, easing: 'cubic-bezier(.25,.75,.45,1)' },
        { transform: `translate(${dx * far}px,${dy * far}px) rotate(${spin}deg) scale(.92)` }
      ], { duration: 560, fill: 'forwards' });
    }
    anim.onfinish = () => { card.remove(); grade(item, rating); };
  }

  // Drag the card with a mouse or finger and let go to throw it.
  function enableDrag(item) {
    const card = $app.querySelector('.qcard'); if (!card) return;
    let start = null, pts = [];
    const canRate = () => { const a = document.getElementById('ans'); return a && !a.hidden && !item.rated; };
    card.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !canRate() || e.target.closest('button, a')) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse' };
      pts = [{ x: 0, y: 0, t: e.timeStamp }];
      card.setPointerCapture(e.pointerId); card.classList.remove('enter'); card.classList.add('dragging');
    });
    card.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return;
      let x = e.clientX - start.x, y = e.clientY - start.y;
      if (start.touch) y *= 0.35;               // on phones vertical swipes mostly scroll the page
      card.style.transform = `translate(${x}px,${y}px) rotate(${x / 14}deg)`;
      pts.push({ x, y, t: e.timeStamp }); if (pts.length > 6) pts.shift();
      const d = Math.hypot(x, y);
      setStamp(card, d > 24 ? RATING_OF[dirOf(x, y)] : null, (d - 24) / 90);
    });
    const end = e => {
      if (!start || e.pointerId !== start.id) return;
      const last = pts[pts.length - 1], first = pts[0];
      const dt = Math.max(1, last.t - first.t);
      const vx = (last.x - first.x) / dt, vy = (last.y - first.y) / dt;
      const d = Math.hypot(last.x, last.y), v = Math.hypot(vx, vy);
      start = null; card.classList.remove('dragging');
      if (e.type !== 'pointercancel' && (d > 110 || (v > .55 && d > 30))) {
        const dir = v > .55 ? dirOf(vx, vy) : dirOf(last.x, last.y);
        const rating = RATING_OF[dir];
        item.rated = true;
        const btn = $app.querySelector(`.rate[data-r="${rating}"]`); if (btn) btn.classList.add('picked');
        card.style.transform = '';
        flyOut(item, rating, { x: last.x, y: last.y, r: last.x / 14, vx, vy });
      } else {
        setStamp(card, null, 0);
        card.animate([{ transform: card.style.transform || 'none' }, { transform: 'none' }],
          { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)' });
        card.style.transform = '';
      }
    };
    card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
  }
  function dirOf(x, y) { return Math.abs(x) >= Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'up' : 'down'); }

  // A short airy whoosh and a tiny vibration, for the "throw" feeling.
  let actx = null;
  function whoosh(dir) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime, len = 0.32;
      const buf = actx.createBuffer(1, Math.floor(actx.sampleRate * len), actx.sampleRate);
      const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = actx.createBufferSource(); src.buffer = buf;
      const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
      const f0 = { left: 500, down: 380, up: 700, right: 600 }[dir] || 550;
      bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f0 * 5, t + len * .8);
      const g = actx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(bp).connect(g).connect(actx.destination); src.start(t); src.stop(t + len);
    } catch (e) { /* no audio, no problem */ }
  }
  function buzz() { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} }

  // Arrow keys rate the card when the rating buttons are showing.
  document.addEventListener('keydown', e => {
    const map = { ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 };
    if (!(e.key in map)) return;
    const ans = document.getElementById('ans');
    const btns = $app.querySelectorAll('.rate');
    if (!btns.length || (ans && ans.hidden)) return;
    e.preventDefault(); btns[map[e.key]].click();
  });
  function grade(item, rating) {
    const now = new Date();
    const res = scheduler.next(state.cards[item.id], now, rating);
    state.cards[item.id] = res.card;
    toast(rating === F.Rating.Again ? 'You\'ll see it again in a moment' : 'Next review in ' + humanInterval(res.card.due - now));
    const day = state.days[todayKey()] || (state.days[todayKey()] = { reviews: 0, words: [] });
    day.reviews++; if (!day.words.includes(item.id)) day.words.push(item.id);
    save(); updateTop();
    session.queue.shift();
    if (rating === F.Rating.Again) {
      // see it again later in this session
      session.queue.splice(Math.min(3, session.queue.length), 0, { id: item.id, type: 'recall' });
    } else { session.done++; if (rating >= F.Rating.Good) session.correct++; }
    nextQuestion();
  }

  function finish() {
    session.finished = true;
    const st = streak();
    const today = (state.days[todayKey()] || { words: [] }).words.length;
    $app.innerHTML = `<div class="review done center">
      <h1>That’s all for now.</h1>
      <p>You reviewed ${session.total} card${session.total > 1 ? 's' : ''}. ${st > 1 ? `That makes ${st} days in a row.` : ''}</p>
      <img class="share-preview" id="sharePreview" alt="Your progress card" width="1080" height="1350">
      <div class="cta-row">
        <button class="btn btn-ink" id="shareBtn">Share my progress</button>
        ${groupButton()}
        <a class="btn btn-line" href="#/">Back to scenes</a>
      </div></div>`;
    const page = $app.firstElementChild;
    if (needEmail()) setTimeout(() => { if (page.isConnected && needEmail() && document.getElementById('modal').hidden) askEmail(); }, 1800);   // let them enjoy the finish first
    const lastScene = sceneOf(Object.keys(state.cards).filter(id => WORDS[id]).sort((a, b) => (state.cards[b].last_review || 0) - (state.cards[a].last_review || 0))[0]);
    const L = lastScene ? lastScene.level : curLevel(), learned = learnedCount(L), total = levelWords(L);
    makeShareCard(lastScene, st, learned, today, L, total).then(blob => {
      const url = URL.createObjectURL(blob);
      document.getElementById('sharePreview').src = url;
      document.getElementById('shareBtn').onclick = async () => {
        const file = new File([blob], `hsk${L}-progress.png`, { type: 'image/png' });
        const text = `Day ${st} of learning Chinese with Alice-Jin — ${learned}/${total} HSK ${L} words. ${location.origin}${location.pathname}`;
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], text }); } catch (e) {}
        } else {
          const a = document.createElement('a'); a.href = url; a.download = `hsk${L}-progress.png`; a.click();
          toast('Image saved — share it anywhere!');
        }
      };
    });
  }

  function makeShareCard(scene, st, learned, today, L, total) {
    return new Promise(resolve => {
      const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      const ink = INK[L], rgb = [1, 3, 5].map(i => parseInt(ink.slice(i, i + 2), 16));
      g.fillStyle = ink; g.fillRect(0, 0, W, H);
      g.fillStyle = '#FFFFFF'; g.fillRect(70, 70, W - 140, 860);
      const img = new Image();
      img.onload = img.onerror = () => {
        if (img.naturalWidth) {
          g.drawImage(img, 160, 120, 760, 760);
          const px = g.getImageData(160, 120, 760, 760), d = px.data;    // one ink, like the site
          for (let i = 0; i < d.length; i += 4) {
            const v = Math.min(1, Math.max(0, ((d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255 - .5) * 1.25 + .58));
            for (let k = 0; k < 3; k++) d[i + k] = rgb[k] + (255 - rgb[k]) * v;
          }
          g.putImageData(px, 160, 120);
        }
        const sans = '"Bricolage Grotesque", -apple-system, sans-serif', zh = '"Noto Serif SC", "Songti SC", serif';
        g.fillStyle = '#FFFFFF'; g.textAlign = 'left';
        g.font = `800 130px ${sans}`; g.fillText(`Day ${st}`, 70, 1085);
        g.font = `600 44px ${sans}`; g.fillText(`${learned} of ${total} HSK ${L} words`, 74, 1155);
        g.font = `500 32px ${sans}`; g.fillText('Learning Chinese with Alice-Jin', 74, 1235);
        g.fillText(location.host + location.pathname.replace(/\/(index\.html)?$/, ''), 74, 1280);
        g.save(); g.translate(905, 1115); g.rotate(-.06); g.fillRect(-95, -95, 190, 190);
        g.fillStyle = ink; g.textAlign = 'center'; g.font = `900 78px ${zh}`; g.fillText('场景', 0, -12); g.fillText('学词', 0, 72); g.restore();
        cv.toBlob(resolve, 'image/png');
      };
      img.src = scene ? scene.image : '';
    });
  }

  // ---------- backup ----------
  document.getElementById('exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'hsk-progress-' + todayKey() + '.json'; a.click();
  };
  document.getElementById('importBtn').onclick = () => document.getElementById('importFile').click();
  document.getElementById('importFile').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then(t => {
      const s = JSON.parse(t); if (!s.cards) throw new Error('bad file');
      localStorage.setItem(STORE_KEY, JSON.stringify(s)); state = load(); session = null; route(); updateTop(); toast('Progress restored');
    }).catch(() => toast('That file could not be read'));
  };
  document.getElementById('bookLink').href = CFG.BOOK_URL;
  if (CFG.WECHAT_QR) document.getElementById('groupLine').hidden = false;
  if (CFG.CONTACT_EMAIL) {
    const cl = document.getElementById('contactLink');
    cl.href = 'mailto:' + CFG.CONTACT_EMAIL + '?subject=' + encodeURIComponent('Words in Scenes');
    cl.textContent = 'Contact me (' + CFG.CONTACT_EMAIL + ')';
    document.getElementById('contactLine').hidden = false;
  }

  // ---------- routing ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('.play[data-src]');
    if (b) { e.stopPropagation(); play(b.dataset.src, b); }
  });
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    window.scrollTo(0, 0);
    if (h.startsWith('scene/')) viewScene(h.slice(6));
    else if (h === 'review') viewReview();
    else viewHome();
  }
  window.addEventListener('hashchange', () => { if (location.hash !== '#/review') session = null; route(); });

  Promise.all(LEVELS.map(L => fetch(`data/hsk${L}.json?v=5`).then(r => r.json()))).then(all => {
    DATA = {};
    all.forEach((d, i) => {
      const L = LEVELS[i]; DATA[L] = d;
      d.scenes.forEach(s => { s.level = L; SCENES.push(s); s.words.forEach(w => { w.sceneId = s.id; w.level = L; WORDS[w.id] = w; }); });
    });
    updateTop(); route();
  });
})();
