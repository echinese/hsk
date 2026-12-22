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
      s.cards = s.cards || {}; s.days = s.days || {}; s.started = s.started || {};
      for (const id in s.cards) reviveCard(s.cards[id]);
      return s;
    } catch (e) { return { cards: {}, days: {}, started: {} }; }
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

  // ---------- study group (WeChat QR or a link) ----------
  function groupButton() {
    if (CFG.WECHAT_QR) return `<button class="btn btn-ghost js-group" type="button">Join the study group</button>`;
    if (CFG.COMMUNITY_URL) return `<a class="btn btn-ghost" href="${esc(CFG.COMMUNITY_URL)}" target="_blank" rel="noopener">Join the study group</a>`;
    return '';
  }
  function showGroup() {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="dialog center">
      <h2>Study together</h2>
      <p>Scan with WeChat to join Alice-Jin's study group: daily check-ins with other learners, and a direct line to me for questions, bugs and ideas.</p>
      <img class="qr" src="${esc(CFG.WECHAT_QR)}" alt="WeChat QR code">
      ${CFG.WECHAT_NOTE ? `<p class="small">${esc(CFG.WECHAT_NOTE)}</p>` : ''}
      <button class="btn btn-dark" type="button">Close</button></div>`;
    const close = () => m.remove();
    m.onclick = e => { if (e.target === m || e.target.tagName === 'BUTTON') close(); };
    document.body.appendChild(m);
  }
  document.addEventListener('click', e => { if (e.target.closest('.js-group')) showGroup(); });

  // ---------- views ----------
  function viewHome() {
    const L = curLevel(), LD = DATA[L];
    const due = dueCards().length, learned = learnedCount(L), st = streak();
    const started = Object.keys(state.cards).length;
    const nScenes = LD.scenes.filter(s => !isToolbox(s)).length;
    $app.innerHTML = `
      <section class="hero">
        <div class="level-tabs" role="tablist">${LEVELS.map(n => `<button class="level-tab${n === L ? ' on' : ''}" role="tab" aria-selected="${n === L}" data-level="${n}">HSK ${n}</button>`).join('')}</div>
        <div class="eyebrow">HSK ${L} · ${levelWords(L)} ${L > 1 ? 'new ' : ''}words · ${nScenes} scenes</div>
        <div class="syllabus">Follows the new <b>HSK 3.0 syllabus</b> (2025 edition)</div>
        <h1>Learn Chinese words<br>where they live.</h1>
        <p>Every word sits inside an everyday scene. Look at the picture, hear it in Alice-Jin's voice, read it in a real sentence, then let smart review bring it back right before you forget.</p>
        <div class="stats">
          <div class="stat"><b>${learned}</b><span>HSK ${L} words learned</span></div>
          <div class="stat"><b>${due}</b><span>due today</span></div>
          <div class="stat"><b>${st}</b><span>day streak</span></div>
        </div>
        <div class="cta-row">
          ${started ? `<a class="btn btn-primary" href="#/review">${due ? `Review ${due} word${due > 1 ? 's' : ''}` : 'Nothing due — see you later'}</a>`
                    : `<a class="btn btn-primary" href="#/scene/${LD.scenes[0].id}">Start with Scene 1</a>`}
          ${groupButton()}
        </div>
        ${started ? '' : '<p class="hint">Free. No sign-up. Your progress stays on this device.</p>'}
      </section>
      <h2 class="section-title">HSK ${L} · Choose a scene</h2>
      <div class="scenes">
        ${LD.scenes.map((s, i) => {
          const p = sceneProgress(s), n = s.words.length;
          return `<a class="scene-card" href="#/scene/${s.id}">
            <img src="${s.image}" alt="${esc(s.en)} illustration" loading="lazy">
            <div class="meta">
              <div class="num">${isToolbox(s) ? 'TOOLBOX' : 'SCENE ' + String(i + 1).padStart(2, '0')}</div>
              <div class="zh">${esc(s.zh)}</div>
              <div class="en">${esc(s.en)}</div>
              <div class="bar"><i style="width:${Math.round(p / n * 100)}%"></i></div>
              <div class="bar-label">${p} / ${n} learned</div>
            </div></a>`;
        }).join('')}
      </div>`;
    $app.querySelectorAll('.level-tab').forEach(b => b.onclick = () => {
      state.level = Number(b.dataset.level); save(); viewHome();
    });
  }

  function viewScene(id) {
    const s = SCENES.find(x => x.id === id);
    if (!s) return viewHome();
    if (state.level !== s.level) { state.level = s.level; save(); }
    const LS = DATA[s.level].scenes;
    const idx = LS.indexOf(s);
    const inReview = s.words.every(w => state.cards[w.id]);
    $app.innerHTML = `
      <a class="back" href="#/">← All HSK ${s.level} scenes</a>
      <div class="scene-head">
        <img src="${s.image}" alt="${esc(s.en)} illustration">
        <div>
          <div class="eyebrow">HSK ${s.level} · ${isToolbox(s) ? 'Grammar toolbox' : 'Scene ' + String(idx + 1).padStart(2, '0')}</div>
          <h1>${esc(s.zh)}</h1>
          <div class="en">${esc(s.en)}</div>
          <p class="count">${s.words.length} words · tap a word to see it in a sentence</p>
          ${inReview ? `<a class="btn btn-dark" href="#/review">In your review ✓ Go review</a>`
                     : `<button class="btn btn-primary" id="addScene">Add these ${s.words.length} words to my review</button>`}
        </div>
      </div>
      <div class="words">
        ${s.words.map(w => {
          const c = state.cards[w.id];
          const tag = !c ? '' : c.reps > 0 ? 'learned' : 'to learn';
          return `<div class="word" data-id="${w.id}">
            <div class="word-row" role="button" tabindex="0">
              ${playBtn(wordAudio(w.id), 'Play ' + w.word)}
              <div><div class="w-zh">${esc(w.word)}</div><div class="w-py">${esc(w.pinyin)}</div></div>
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
        ${idx > 0 ? `<a class="btn btn-ghost" href="#/scene/${LS[idx - 1].id}">← ${esc(LS[idx - 1].en)}</a>` : ''}
        ${idx < LS.length - 1 ? `<a class="btn btn-ghost" href="#/scene/${LS[idx + 1].id}">${esc(LS[idx + 1].en)} →</a>` : ''}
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
  function needEmail() { return !!CFG.KIT_FORM_ID && !state.email && !(state.emailSkipped && !CFG.EMAIL_REQUIRED); }
  function askEmail(next) {
    const m = document.getElementById('modal');
    m.innerHTML = `<form class="dialog" id="emailForm">
      <h2>Save your progress</h2>
      <p>Leave your email and Alice-Jin will send you a short weekly reminder to review — plus new scenes when they're ready. No spam, unsubscribe any time.</p>
      <input type="email" id="emailInput" placeholder="you@example.com" autocomplete="email" required>
      <div class="err" id="emailErr"></div>
      <button class="btn btn-primary" type="submit">Start reviewing</button>
      ${CFG.EMAIL_REQUIRED ? '' : '<button class="linkbtn later" type="button" id="emailLater">Not now</button>'}
    </form>`;
    m.hidden = false;
    document.getElementById('emailInput').focus();
    document.getElementById('emailForm').onsubmit = async e => {
      e.preventDefault();
      const email = document.getElementById('emailInput').value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { document.getElementById('emailErr').textContent = 'Please check your email address.'; return; }
      state.email = email; save();
      if (CFG.KIT_FORM_ID) {
        const fd = new FormData(); fd.append('email_address', email);
        fetch('https://app.kit.com/forms/' + encodeURIComponent(CFG.KIT_FORM_ID) + '/subscriptions', { method: 'POST', body: fd, mode: 'no-cors' }).catch(() => {});
      }
      m.hidden = true; toast('Thanks! Check your inbox to confirm.'); next();
    };
    const later = document.getElementById('emailLater');
    if (later) later.onclick = () => { state.emailSkipped = true; save(); m.hidden = true; next(); };
  }

  // ---------- review ----------
  function startSession() {
    const ids = dueCards().slice(0, CFG.SESSION_SIZE);
    session = { queue: ids.map(id => ({ id })), total: ids.length, done: 0, correct: 0 };
  }
  function viewReview() {
    if (!Object.keys(state.cards).length) {
      $app.innerHTML = `<div class="empty"><p>You haven't added any words yet.</p><a class="btn btn-primary" href="#/scene/${DATA[curLevel()].scenes[0].id}">Start with Scene 1</a></div>`;
      return;
    }
    if (needEmail()) { $app.innerHTML = ''; return askEmail(viewReview); }
    if (!session || (!session.queue.length && session.finished)) startSession();
    if (!session.total) {
      const next = Object.values(state.cards).reduce((a, c) => (!a || c.due < a) ? c.due : a, null);
      $app.innerHTML = `<div class="empty"><p>All caught up! Nothing to review right now.</p>
        ${next ? `<p>Next review: ${next.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</p>` : ''}
        <a class="btn btn-ghost" href="#/">Add another scene</a></div>`;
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
    const thumb = `<img class="thumb" src="${scene.image}" alt=""><div class="scene-tag">${esc(scene.zh)} · ${esc(scene.en)}</div>`;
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
        <div id="reveal">${isNew ? '' : `<button class="btn btn-dark" id="showBtn" style="margin-top:14px">Show answer</button>`}</div>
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
        b.classList.add(ok ? 'right' : 'wrong');
        $app.querySelector(`.choice[data-id="${w.id}"]`).classList.add('right');
        const after = document.getElementById('after');
        after.innerHTML = answer + `<button class="btn btn-dark" id="nextBtn" style="margin-top:16px">Next</button>`;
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
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
      <h1>Well done!</h1>
      <p>${session.total} card${session.total > 1 ? 's' : ''} reviewed · ${today} word${today === 1 ? '' : 's'} today · ${st}-day streak</p>
      <img class="share-preview" id="sharePreview" alt="Your progress card">
      <div class="cta-row">
        <button class="btn btn-primary" id="shareBtn">Share my progress</button>
        ${groupButton()}
        <a class="btn btn-ghost" href="#/">Back to scenes</a>
      </div></div>`;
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
      g.fillStyle = '#FBF8F3'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#FFFFFF'; g.fillRect(60, 60, W - 120, H - 120);
      const img = new Image();
      img.onload = img.onerror = () => {
        if (img.naturalWidth) g.drawImage(img, 240, 120, 600, 600);
        g.textAlign = 'center';
        g.fillStyle = '#C0392B'; g.font = '500 30px "EB Garamond", Georgia, serif';
        g.fillText(`H S K   ${L}   ·   S C E N E S`, W / 2, 790);
        g.fillStyle = '#1A0E06'; g.font = 'italic 500 96px "EB Garamond", Georgia, serif';
        g.fillText(`Day ${st}`, W / 2, 900);
        g.font = '600 46px "Noto Serif SC", serif';
        g.fillText(`${learned} / ${total} words learned`, W / 2, 985);
        g.fillStyle = '#8A6A50'; g.font = '36px "Noto Serif SC", serif';
        g.fillText(today ? `今天复习了 ${today} 个词` : '每天一点点', W / 2, 1050);
        g.fillStyle = '#B09070'; g.font = 'italic 34px "EB Garamond", Georgia, serif';
        g.fillText('Learning Chinese with Alice-Jin', W / 2, 1160);
        g.font = '28px -apple-system, sans-serif';
        g.fillText(location.host + location.pathname.replace(/index\.html$/, ''), W / 2, 1210);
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
    cl.href = 'mailto:' + CFG.CONTACT_EMAIL + '?subject=' + encodeURIComponent('HSK in Scenes');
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
