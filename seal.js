// The seal on the home page: it follows the pointer over the sheet, and pressing it prints a word.
// It has a little weight: it lags, tilts, and its tassel keeps swinging after it stops.
(function () {
  'use strict';
  const CAT = `<path class="s-line s-face" d="M26 78C20 60 28 48 42 47C50 40 62 40 72 46C86 50 90 66 84 78Z"/>
      <path class="s-line s-ink" d="M84 74C96 70 95 54 86 55C91 60 89 66 80 68Z"/>
      <path class="s-line s-face" d="M20 52C16 40 18 32 20 22L29 29C34 27 40 27 44 29L52 21C55 32 56 42 51 52C45 61 26 61 20 52Z"/>
      <path class="s-hatch s-bold" d="M27 43q3 3 6 0M39 43q3 3 6 0M34 49l2 2l2-2M60 47l-3 9M68 49l-3 9M76 53l-4 8"/>`;
  window.CAT_FACE = '<path class="s-line s-face" d="M20 52C16 40 18 32 20 22L29 29C34 27 40 27 44 29L52 21C55 32 56 42 51 52C45 61 26 61 20 52Z"/><path class="s-hatch s-bold" d="M27 43q3 3 6 0M39 43q3 3 6 0M34 49l2 2l2-2"/>';
  // The same face with eyes and a mouth that can open, for the seal that finishes a scene.
  window.CAT_AWAKE = CAT_FACE.replace(/<path class="s-hatch s-bold".*$/, '<path class="s-hatch s-bold cat-shut" d="M27 43q3 3 6 0M39 43q3 3 6 0"/><g class="cat-open"><ellipse cx="30" cy="43" rx="3.1" ry="4"/><ellipse cx="42" cy="43" rx="3.1" ry="4"/><circle class="glint" cx="31" cy="41.4" r="1.1"/><circle class="glint" cx="43" cy="41.4" r="1.1"/></g><path class="s-hatch s-bold cat-lips" d="M34 49l2 2l2-2"/><ellipse class="cat-mouth" cx="36" cy="51.5" rx="2.8" ry="3.6"/>');
  const SVG = `<svg class="seal" viewBox="0 0 110 190" width="110" height="190" aria-hidden="true">
    <g class="seal-body" filter="url(#rough)">
      <path class="s-line s-face" d="M22 88L36 76H88L74 88Z"/>
      <path class="s-line s-face" d="M22 88H74V178H22Z"/>
      <path class="s-line s-ink" d="M74 88L88 76V165L74 178Z"/>
      <path class="s-line s-ink" d="M21 169H75V179H21Z"/>
      <g class="cat">${CAT}</g>
      <g class="s-label"></g>
    </g></svg><svg class="seal seal-top" viewBox="0 0 110 190" width="110" height="190" aria-hidden="true">
    <path class="s-cord"/><g class="s-tassel"><path class="s-ink" d="M-5 0h10l2 7h-14z"/><path class="s-threads" d="M-6 7l-3 24M-2 7l-1 27M2 7l1 27M6 7l3 24"/></g>
  </svg>`;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // desk: positioned box around the sheet. onPress(x, y) runs at the moment the seal touches the paper.
  let perched = false;      // the cat starts on the title once per visit, then jumps onto the seal
  window.mountSeal = function (desk, title, onMove) {
    const shadow = document.createElement('i'); shadow.className = 'seal-shadow';
    const wrap = document.createElement('div'); wrap.className = 'seal-wrap'; wrap.innerHTML = SVG;
    desk.append(shadow, wrap);
    const cord = wrap.querySelector('.s-cord'), tassel = wrap.querySelector('.s-tassel');   // own layer: the drawn body never re-renders
    // The label talks back: it changes a little after every press.
    const LABELS = [['PRESS', 'ME'], ['ONE', 'MORE'], ['AGAIN', '!'], ['NOT', 'BAD'], ['ME', 'OW'], ['DON’T', 'STOP']];
    let said = 0;
    const label = () => {
      wrap.querySelector('.s-label').innerHTML = LABELS[said % LABELS.length].map((t, i) =>
        `<text class="s-text" x="48" y="${i ? 154 : 124}" font-size="${{ 1: 30, 2: 27, 3: 21, 4: 17, 5: 14.5 }[t.length]}">${t}</text>`).join('');
    };
    label();
    const sheet = desk.querySelector('.sheet');
    const home = () => ({ x: sheet.clientWidth - 62, y: sheet.clientHeight - 4 });   // feet on the bottom edge of the sheet
    const p = { ...home(), vx: 0, vy: 0, h: 1, vh: 0, a: 0, va: 0 };
    let tx = p.x, ty = p.y, hT = 1, job = null, raf = 0, last = 0, lift = 0;

    function draw() {
      const tilt = clamp(p.vx * .018, -16, 16) * Math.min(1, p.h);
      wrap.style.transform = `translate(${p.x - 48}px,${p.y - 178 - p.h * 40}px) rotate(${tilt}deg)`;
      shadow.style.transform = `translate(${p.x - 40}px,${p.y - 14}px) scale(${1 + p.h * .15})`;
      shadow.style.opacity = clamp(.42 - p.h * .14, .1, .42);
      const L = 44, x0 = 26, y0 = 60, x1 = 8 + Math.sin(p.a) * L, y1 = y0 + 14 + Math.cos(p.a) * L;
      if (onMove) onMove(p.x);
      cord.setAttribute('d', `M${x0} ${y0}Q${8 + Math.sin(p.a) * 12} ${y0 - 4} ${x1} ${y1}`);
      tassel.setAttribute('transform', `translate(${x1} ${y1}) rotate(${-p.a * 57})`);
    }
    function tick(t) {
      const dt = Math.min(.032, (t - last) / 1000 || .016); last = t;
      for (let i = 0; i < 2; i++) {
        const d = dt / 2;
        const k = job ? 620 : 320, c = job ? 42 : 30;      // quicker when there is a word to print
        p.vx += (k * (tx - p.x) - c * p.vx) * d; p.x += p.vx * d;
        p.vy += (k * (ty - p.y) - c * p.vy) * d; p.y += p.vy * d;
        p.vh += ((hT ? 260 : 1500) * (hT - p.h) - (hT ? 20 : 50) * p.vh) * d; p.h = Math.max(0, p.h + p.vh * d);
        p.va += (70 * (clamp(-p.vx / 700, -1.2, 1.2) - p.a) - 4.5 * p.va) * d; p.a += p.va * d;
      }
      if (job && !job.down && Math.hypot(tx - p.x, ty - p.y) < 16) { job.down = true; hT = 0; }
      if (job && job.down && p.h < .06) {
        const j = job; job = null; hT = 1.7; clearTimeout(lift); lift = setTimeout(() => { hT = 1; wake(); }, 420);
        p.va += 5; j.done(j.x, j.y);
      }
      draw();
      const busy = job || Math.abs(p.vx) + Math.abs(p.vy) > 2 || Math.abs(tx - p.x) + Math.abs(ty - p.y) > .5 || Math.abs(hT - p.h) > .01 || Math.abs(p.a) + Math.abs(p.va) > .01;
      raf = busy && desk.isConnected ? requestAnimationFrame(tick) : 0;
    }
    function wake() { if (!raf && desk.isConnected) { last = performance.now(); raf = requestAnimationFrame(tick); } }
    draw();
    if (title && !perched && !still()) {
      perched = true;
      const inSeal = wrap.querySelector('.cat'); inSeal.style.visibility = 'hidden';
      const sit = document.createElement('div'); sit.className = 'perch';
      sit.innerHTML = `<svg viewBox="14 18 86 64" width="86" height="64" aria-hidden="true">${CAT}</svg>`;
      document.body.appendChild(sit);
      const rg = document.createRange(); rg.selectNodeContents(title);
      const place = () => { const t = rg.getBoundingClientRect(), f = parseFloat(getComputedStyle(title).fontSize);
        sit.style.left = t.right + scrollX - 86 - f * .5 + 'px'; sit.style.top = t.top + t.height / 2 + scrollY - f * .37 - 60 + 'px'; };
      place(); if (document.fonts) document.fonts.ready.then(() => { if (!gone) place(); });
      let gone = false;
      const events = ['pointermove', 'pointerdown', 'keydown'];
      const leap = () => {
        if (gone) return; gone = true; events.forEach(n => removeEventListener(n, leap));
        const land = () => { sit.remove(); inSeal.style.visibility = ''; p.vh -= 5; p.va += 4; wake(); };
        if (!desk.isConnected) return sit.remove();
        const a = sit.getBoundingClientRect(), b = inSeal.getBoundingClientRect(), dx = b.left - a.left, dy = b.top - a.top;
        sit.animate([
          { transform: 'none', easing: 'ease-out' },
          { transform: 'scale(1.12,.8)', offset: .18, easing: 'cubic-bezier(.2,.6,.5,1)' },
          { transform: `translate(${dx * .5}px,${Math.max(8 - a.top, Math.min(0, dy) - 90)}px) rotate(-8deg) scale(.95,1.08)`, offset: .6, easing: 'cubic-bezier(.5,0,.8,.5)' },
          { transform: `translate(${dx}px,${dy}px)` }], { duration: 720 }).onfinish = land;
      };
      setTimeout(() => { events.forEach(n => addEventListener(n, leap)); }, 500);
      setTimeout(leap, 2600);
    }
    return {
      moveTo(x, y) { if (job) return; tx = x; ty = y; if (still()) { p.x = x; p.y = y; draw(); } else wake(); },
      nextLabel() { said++; label(); },
      rest() { if (job) return; const h = home(); this.moveTo(h.x, h.y); },
      press(x, y, done) {
        if (job) { const j = job; job = null; j.done(j.x, j.y); }     // never lose a press
        tx = x; ty = y;
        if (still() || document.hidden) { p.x = x; p.y = y; draw(); return done(x, y); }
        job = { x, y, done, down: false }; hT = 1; wake();
      }
    };
  };

  // Stone on paper: a low knock with a short dry click.
  let ctx = null;
  window.knock = function () {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(58, t + .09);
      g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .14);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .15);
      const b = ctx.createBuffer(1, ctx.sampleRate * .03, ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const n = ctx.createBufferSource(), ng = ctx.createGain(); n.buffer = b; ng.gain.value = .12; n.connect(ng).connect(ctx.destination); n.start(t);
    } catch (e) { /* no sound, no problem */ }
  };

  // One soft note per row, so sliding down the list plays a little tune. Silent until the first click (browser rule).
  window.tick = function (i) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), scale = [0, 2, 4, 7, 9];
    o.type = 'triangle'; o.frequency.value = 784 * Math.pow(2, (-Math.floor(i / 5) * 12 - 0 + scale[4 - i % 5] - 9) / 12);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.09, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + .22);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .24);
  };

  // "Meow": a buzzy voice gliding up and down through two moving formants (m - ia - ow). ac can be an offline context.
  window.meow = function (ac) {
    try {
      const c = ac || (ctx = ctx || new (window.AudioContext || window.webkitAudioContext)());
      const t = c.currentTime + .02, len = .72, curve = (param, pts) => { param.setValueAtTime(pts[0][1], t); pts.slice(1).forEach(([at, v]) => param.linearRampToValueAtTime(v, t + at)); };
      const o = c.createOscillator(), out = c.createGain(); o.type = 'sawtooth';
      curve(o.frequency, [[0, 480], [.12, 640], [.3, 720], [.5, 600], [len, 400]]);
      const lfo = c.createOscillator(), depth = c.createGain(); lfo.frequency.value = 17; depth.gain.value = 9; lfo.connect(depth).connect(o.frequency);
      [[[[0, 420], [.1, 600], [.27, 1150], [.5, 850], [len, 480]], 5, 1], [[[0, 1500], [.1, 2700], [.27, 2100], [.5, 1350], [len, 950]], 7, .55]].forEach(([f, q, g]) => {
        const b = c.createBiquadFilter(), v = c.createGain(); b.type = 'bandpass'; b.Q.value = q; curve(b.frequency, f); v.gain.value = g; o.connect(b).connect(v).connect(out);
      });
      curve(out.gain, [[0, 0], [.07, .32], [.2, 1.2], [.42, 1], [len, 0]]);
      out.connect(c.destination); o.start(t); lfo.start(t); o.stop(t + len + .02); lfo.stop(t + len + .02);
    } catch (e) { /* no sound, no problem */ }
  };
})();
