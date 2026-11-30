/* ==========================================================================
   Obeket — interacciones de la web (JavaScript puro, sin dependencias)
   ========================================================================== */
(() => {
  'use strict';

  /* ---------- Configuración ---------- */
  const WA_NUMBER = '34611531541';
  const WA_DEFAULT = 'Hola Obeket 👋 Me gustaría pedir un presupuesto.';

  /* ---------- Utilidades ---------- */
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const waLink = (text) => `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(text || WA_DEFAULT)}`;
  const openWA = (text) => window.open(waLink(text), '_blank', 'noopener');
  let currentView = 'inicio'; // apartado visible (ver "Apartados" al final del archivo)
  const printer = { open: null, close: null }; // «Imprime tu nombre» (se rellena en el configurador)
  const configurator = { load: null }; // carga un diseño en «Crea tu llavero» (lo usa el calendario de adviento)

  /** Enlaces de WhatsApp: cualquier elemento con data-wa recibe su href. */
  function wireWA(scope = document) {
    $$('[data-wa]', scope).forEach((a) => {
      a.href = waLink(a.dataset.wa);
      a.target = '_blank';
      a.rel = 'noopener';
    });
  }
  wireWA();

  /* ---------- Bucle de scroll único (lectura y escritura separadas) ---------- */
  const tasks = [];
  let ticking = false;
  function frame() {
    ticking = false;
    const values = tasks.map((t) => (t.active === false ? null : t.read()));
    tasks.forEach((t, i) => { if (t.active !== false) t.write(values[i]); });
  }
  const requestFrame = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
  window.addEventListener('scroll', requestFrame, { passive: true });
  window.addEventListener('resize', requestFrame, { passive: true });

  /* ==========================================================================
     Navegación global
     ========================================================================== */
  const nav = $('#gnav');
  const themed = $$('[data-nav]');
  const NAV_PROBE = 52;

  tasks.push({
    read() {
      let current = null;
      for (const s of themed) {
        const r = s.getBoundingClientRect();
        if (r.top <= NAV_PROBE && r.bottom > NAV_PROBE) { current = s; break; }
      }
      return { y: window.scrollY, current };
    },
    write({ y, current }) {
      nav.classList.toggle('is-scrolled', y > 10);
      nav.dataset.theme = current ? current.dataset.nav : 'light';
    },
  });

  // Menú móvil
  const burger = $('.gnav__burger');
  const mmenu = $('#mmenu');
  let menuTimer = 0;
  function setMenu(open) {
    clearTimeout(menuTimer);
    nav.classList.toggle('is-menu-open', open);
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    document.documentElement.classList.toggle('is-locked', open);
    if (open) {
      mmenu.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => mmenu.classList.add('is-open')));
    } else {
      mmenu.classList.remove('is-open');
      menuTimer = setTimeout(() => { mmenu.hidden = true; }, 450);
    }
  }
  burger.addEventListener('click', () => setMenu(burger.getAttribute('aria-expanded') !== 'true'));
  mmenu.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('is-menu-open')) { setMenu(false); burger.focus(); }
  });
  window.matchMedia('(min-width: 961px)').addEventListener('change', (m) => { if (m.matches) setMenu(false); });

  /* ==========================================================================
     Aparición al hacer scroll
     ========================================================================== */
  const revealIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); revealIO.unobserve(en.target); }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  $$('[data-reveal]').forEach((el) => revealIO.observe(el));

  /* ==========================================================================
     Hero: parallax suave
     ========================================================================== */
  const hero = $('.hero');
  if (hero) {
    tasks.push({
      read() { const r = hero.getBoundingClientRect(); return clamp(-r.top / (r.height || 1), 0, 1); },
      write(p) { if (!reduceMotion.matches) hero.style.setProperty('--p', p.toFixed(4)); },
    });
  }

  /* ==========================================================================
     Manifiesto: las palabras se iluminan al avanzar
     ========================================================================== */
  const manifesto = $('[data-words]');
  if (manifesto) {
    const words = manifesto.textContent.trim().split(/\s+/);
    manifesto.textContent = '';
    const spans = words.map((w, i) => {
      const s = document.createElement('span');
      s.className = 'w';
      s.textContent = w;
      manifesto.append(s);
      if (i < words.length - 1) manifesto.append(' ');
      return s;
    });
    let lit = -1;
    const task = {
      active: false,
      read() {
        const r = manifesto.getBoundingClientRect();
        const vh = window.innerHeight;
        const start = vh * 0.82;
        const end = vh * 0.38;
        return clamp((start - r.top) / (start - end + r.height * 0.6), 0, 1);
      },
      write(p) {
        const n = Math.round(p * spans.length);
        if (n === lit) return;
        spans.forEach((s, i) => s.classList.toggle('is-lit', i < n));
        lit = n;
      },
    };
    tasks.push(task);
    if (reduceMotion.matches) spans.forEach((s) => s.classList.add('is-lit'));
    else new IntersectionObserver(([en]) => { task.active = en.isIntersecting; requestFrame(); }).observe(manifesto);
  }

  /* ==========================================================================
     Contadores animados
     ========================================================================== */
  function animateCount(el) {
    const to = parseFloat(el.dataset.count);
    const dec = parseInt(el.dataset.decimals || '0', 10);
    const fmt = (n) => n.toLocaleString('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    if (reduceMotion.matches) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const dur = 1600;
    const step = (now) => {
      const p = Math.min((now - t0) / dur, 1);
      const e = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
      el.textContent = fmt(to * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const countIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { animateCount(en.target); countIO.unobserve(en.target); }
    });
  }, { threshold: 0.6 });
  $$('[data-count]').forEach((el) => countIO.observe(el));

  /* ==========================================================================
     Galería "Hecho en Obeket" (autoplay con píldoras de progreso)
     ========================================================================== */
  function initHighlights(root) {
    const viewport = $('.hl__viewport', root);
    const track = $('.hl__track', root);
    const slides = $$('.hl__slide', root);
    const dots = $$('.hl__dot', root);
    const fills = dots.map((d) => $('.hl__fill', d));
    const playBtn = $('.hl__play', root);
    const DURATION = 6000;
    let index = 0;
    let playing = !reduceMotion.matches;
    let ended = false;
    let inView = false;
    let start = 0;
    let elapsed = 0;
    let raf = 0;

    function layout(animate = true) {
      const s = slides[index];
      const offset = s.offsetLeft - (viewport.clientWidth - s.offsetWidth) / 2;
      track.style.transition = animate ? '' : 'none';
      track.style.transform = `translate3d(${-offset}px,0,0)`;
    }
    function setButton() {
      const state = ended ? 'replay' : (playing ? 'pause' : 'play');
      playBtn.dataset.state = state;
      playBtn.setAttribute('aria-label', state === 'pause' ? 'Pausar galería' : state === 'play' ? 'Reproducir galería' : 'Volver a reproducir');
    }
    function tick(now) {
      if (!start) start = now - elapsed;
      elapsed = now - start;
      const p = Math.min(elapsed / DURATION, 1);
      fills[index].style.transform = `scaleX(${p})`;
      if (p >= 1) {
        if (index < slides.length - 1) { go(index + 1); }
        else { ended = true; playing = false; setButton(); }
        return;
      }
      raf = requestAnimationFrame(tick);
    }
    function run() {
      cancelAnimationFrame(raf);
      start = 0;
      if (playing && inView && !document.hidden) raf = requestAnimationFrame(tick);
    }
    function go(i) {
      fills[index].style.transform = 'scaleX(0)';
      slides[index].classList.remove('is-active');
      dots[index].classList.remove('is-active');
      dots[index].setAttribute('aria-selected', 'false');
      slides[index].setAttribute('aria-hidden', 'true');
      index = (i + slides.length) % slides.length;
      elapsed = 0;
      slides[index].classList.add('is-active');
      slides[index].setAttribute('aria-hidden', 'false');
      dots[index].classList.add('is-active');
      dots[index].setAttribute('aria-selected', 'true');
      if (!playing) fills[index].style.transform = 'scaleX(1)';
      layout();
      run();
    }

    dots.forEach((d, i) => d.addEventListener('click', () => {
      if (ended) { ended = false; playing = true; setButton(); }
      go(i);
    }));
    slides.forEach((s, i) => s.addEventListener('click', () => { if (i !== index) go(i); }));
    playBtn.addEventListener('click', () => {
      if (ended) { ended = false; playing = true; setButton(); go(0); return; }
      playing = !playing;
      if (!playing) { cancelAnimationFrame(raf); }
      else { run(); }
      setButton();
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { go(index + 1); }
      if (e.key === 'ArrowLeft') { go(index - 1); }
    });

    // Deslizar con el dedo / ratón
    let x0 = null;
    viewport.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
    viewport.addEventListener('pointerup', (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 45) go(index + (dx < 0 ? 1 : -1));
    });
    viewport.addEventListener('pointercancel', () => { x0 = null; });

    new IntersectionObserver(([en]) => {
      inView = en.isIntersecting;
      if (inView) run(); else cancelAnimationFrame(raf);
    }, { threshold: 0.35 }).observe(root);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(raf); else run(); });
    window.addEventListener('resize', () => layout(false), { passive: true });

    slides.forEach((s, i) => s.setAttribute('aria-hidden', String(i !== 0)));
    if (!playing) fills[0].style.transform = 'scaleX(1)';
    setButton();
    layout(false);
    // Recalcula cuando cargan las imágenes (el ancho no cambia, pero por si acaso)
    window.addEventListener('load', () => layout(false));
  }
  $$('[data-highlights]').forEach(initHighlights);

  /* ==========================================================================
     Carrusel de productos + filtros
     ========================================================================== */
  function initScroller(root) {
    const track = $('.scroller__track', root);
    const prev = $('[data-dir="prev"]', root);
    const next = $('[data-dir="next"]', root);
    const cards = $$('.pcard', track);
    const chips = $$('.chip[data-filter]', root);

    const step = () => {
      const c = cards.find((x) => !x.hidden);
      if (!c) return 320;
      const gap = parseFloat(getComputedStyle(track).columnGap) || 20;
      return (c.offsetWidth + gap) * (window.innerWidth > 1068 ? 2 : 1);
    };
    const update = () => {
      prev.disabled = track.scrollLeft <= 4;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
    };
    prev.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: reduceMotion.matches ? 'auto' : 'smooth' }));
    next.addEventListener('click', () => track.scrollBy({ left: step(), behavior: reduceMotion.matches ? 'auto' : 'smooth' }));
    track.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();

    chips.forEach((chip) => chip.addEventListener('click', () => {
      const f = chip.dataset.filter;
      chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
      cards.forEach((card) => {
        const cats = card.dataset.cat.split(' ');
        const show = f === 'todos' || cats.includes(f) || cats.includes('*');
        card.hidden = !show;
        if (show) {
          card.classList.remove('is-entering');
          void card.offsetWidth;
          card.classList.add('is-entering');
        }
      });
      track.scrollTo({ left: 0 });
      requestAnimationFrame(update);
    }));
  }
  $$('[data-scroller]').forEach(initScroller);

  /* ==========================================================================
     Modales (tarjetas con botón "+")
     ========================================================================== */
  const dlg = $('#modal');
  const dlgBody = $('.modal__body', dlg);
  let lastTrigger = null;
  let closeTimer = 0;

  function openModal(id, trigger) {
    const tpl = document.getElementById(id);
    if (!tpl || !dlg) return;
    clearTimeout(closeTimer);
    dlgBody.replaceChildren(tpl.content.cloneNode(true));
    wireWA(dlgBody);
    initVideos(dlgBody);
    lastTrigger = trigger || null;
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    document.documentElement.classList.add('is-locked');
    dlg.scrollTop = 0;
    requestAnimationFrame(() => requestAnimationFrame(() => dlg.classList.add('is-open')));
  }
  function closeModal() {
    if (!dlg.open) return;
    dlg.classList.remove('is-open');
    closeTimer = setTimeout(() => { if (dlg.open) dlg.close(); }, reduceMotion.matches ? 0 : 320);
  }
  if (dlg) {
    $$('[data-modal]').forEach((t) => t.addEventListener('click', () => openModal(t.dataset.modal, t)));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || e.target.classList.contains('modal__scrim') || e.target.closest('[data-close]')) {
        closeModal();
        return;
      }
      // Enlace interno dentro del modal: cerrar y luego ir al apartado
      const a = e.target.closest('a[href^="#"]');
      if (a) {
        e.preventDefault();
        const hash = a.getAttribute('href');
        lastTrigger = null;
        closeModal();
        setTimeout(() => go(hash, true), reduceMotion.matches ? 20 : 360);
      }
    });
    dlg.addEventListener('close', () => {
      document.documentElement.classList.remove('is-locked');
      if (lastTrigger) lastTrigger.focus({ preventScroll: true });
    });
  }

  /* ==========================================================================
     Controles segmentados (pestañas con indicador deslizante)
     ========================================================================== */
  function initTabs(root) {
    const list = $('[role="tablist"]', root);
    const tabs = $$('[role="tab"]', list);
    const panels = tabs.map((t) => document.getElementById(t.getAttribute('aria-controls')));
    const indicator = $('.seg__indicator', list);

    function moveIndicator(t) {
      if (!indicator || !t) return;
      indicator.style.width = `${t.offsetWidth}px`;
      indicator.style.transform = `translateX(${t.offsetLeft}px)`;
    }
    function select(i, focus) {
      tabs.forEach((t, j) => {
        const on = i === j;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        panels[j].classList.toggle('is-active', on);
        panels[j].toggleAttribute('inert', !on);
        panels[j].setAttribute('aria-hidden', String(!on));
      });
      moveIndicator(tabs[i]);
      const t = tabs[i];
      if (focus) t.focus();
      // Mantén visible la pestaña activa si la barra tiene scroll
      const l = t.offsetLeft - list.scrollLeft;
      if (l < 0 || l + t.offsetWidth > list.clientWidth) {
        list.scrollTo({ left: t.offsetLeft - 16, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      }
    }
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(i));
      t.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); select((i + 1) % tabs.length, true); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); select((i - 1 + tabs.length) % tabs.length, true); }
        if (e.key === 'Home') { e.preventDefault(); select(0, true); }
        if (e.key === 'End') { e.preventDefault(); select(tabs.length - 1, true); }
      });
    });
    const active = () => tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0];
    window.addEventListener('resize', () => moveIndicator(active()), { passive: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => moveIndicator(active()));
    select(Math.max(0, tabs.indexOf(active())));
  }
  $$('[data-tabs]').forEach(initTabs);

  /* ==========================================================================
     Vídeos en bucle: solo se reproducen cuando se ven y tienen botón de pausa.
     Con "reducir movimiento" o ahorro de datos no arrancan solos.
     ========================================================================== */
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);
  const vidIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const st = en.target.__vid;
      if (st) { st.inView = en.isIntersecting; st.sync(); }
    });
  }, { threshold: 0.25 });
  function initVideos(scope = document) {
    $$('[data-vid]', scope).forEach((box) => {
      if (box.__vid) return;
      const video = $('video', box);
      if (!video) return;
      const btn = $('.vid__btn', box);
      const pv = box.closest('.pv');
      const st = { inView: false, paused: reduceMotion.matches || saveData };
      video.muted = true;
      const setBtn = () => {
        if (!btn) return;
        btn.dataset.state = st.paused ? 'play' : 'pause';
        btn.setAttribute('aria-label', st.paused ? 'Reproducir vídeo' : 'Pausar vídeo');
      };
      st.sync = () => {
        const on = st.inView && !st.paused && !document.hidden && (!pv || pv.classList.contains('is-active'));
        if (on) { const p = video.play(); if (p && p.catch) p.catch(() => {}); }
        else if (!video.paused) video.pause();
        setBtn();
      };
      video.addEventListener('playing', () => box.classList.add('is-playing'));
      if (btn) btn.addEventListener('click', () => { st.paused = !st.paused; st.sync(); });
      box.__vid = st;
      setBtn();
      vidIO.observe(box);
    });
  }
  initVideos();
  document.addEventListener('visibilitychange', () => {
    $$('[data-vid]').forEach((b) => { if (b.__vid) b.__vid.sync(); });
  });

  /* ==========================================================================
     Cómo funciona: pasos con visual fijo
     ========================================================================== */
  const steps = $$('.step[data-step]');
  const visuals = $$('.pv[data-step]');
  if (steps.length) {
    const setStep = (n) => {
      steps.forEach((s) => s.classList.toggle('is-active', s.dataset.step === n));
      visuals.forEach((v) => {
        v.classList.toggle('is-active', v.dataset.step === n);
        const vid = $('[data-vid]', v);
        if (vid && vid.__vid) vid.__vid.sync();
      });
    };
    const stepIO = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) setStep(en.target.dataset.step); });
    }, { rootMargin: '-45% 0px -45% 0px' });
    steps.forEach((s) => stepIO.observe(s));
    setStep('1');
  }

  /* ==========================================================================
     Preguntas frecuentes: acordeón animado
     ========================================================================== */
  $$('.faq__item').forEach((d) => {
    const summary = $('summary', d);
    const answer = $('.faq__a', d);
    d.addEventListener('toggle', () => d.classList.toggle('is-open', d.open));
    summary.addEventListener('click', (e) => {
      if (reduceMotion.matches) return;
      e.preventDefault();
      if (d.open) {
        answer.style.height = `${answer.offsetHeight}px`;
        void answer.offsetHeight;
        d.classList.remove('is-open');
        answer.style.height = '0px';
        answer.addEventListener('transitionend', () => { d.open = false; answer.style.height = ''; }, { once: true });
      } else {
        d.open = true;
        const h = answer.scrollHeight;
        answer.style.height = '0px';
        void answer.offsetHeight;
        d.classList.add('is-open');
        answer.style.height = `${h}px`;
        answer.addEventListener('transitionend', () => { answer.style.height = ''; }, { once: true });
      }
    });
  });

  /* ==========================================================================
     Configurador "Crea tu llavero"
     Cada forma es un modelo: piezas con relieve, agujeros para la anilla,
     detalles y una o dos zonas de texto. Las ideas cargan su modelo exacto,
     que luego se puede editar (texto, tipografía y colores).
     ========================================================================== */
  const COLORS = [
    { id: 'blanco', name: 'Blanco', hex: '#F4F3EF' },
    { id: 'crema', name: 'Crema', hex: '#EADFC8' },
    { id: 'negro', name: 'Negro', hex: '#1D1D1F' },
    { id: 'gris', name: 'Gris', hex: '#8B8E93' },
    { id: 'rojo', name: 'Rojo', hex: '#D7302F' },
    { id: 'granate', name: 'Granate', hex: '#7D1F3B' },
    { id: 'naranja', name: 'Naranja', hex: '#F47B20' },
    { id: 'terracota', name: 'Terracota', hex: '#C55B40' },
    { id: 'amarillo', name: 'Amarillo', hex: '#F6C426' },
    { id: 'verde', name: 'Verde', hex: '#1E8A4D' },
    { id: 'oliva', name: 'Verde oliva', hex: '#56702F' },
    { id: 'lima', name: 'Lima', hex: '#5DCF3C' },
    { id: 'turquesa', name: 'Turquesa', hex: '#23ABA7' },
    { id: 'celeste', name: 'Celeste', hex: '#5DB7EE' },
    { id: 'azul', name: 'Azul', hex: '#1F56C9' },
    { id: 'marino', name: 'Azul marino', hex: '#2C4A6E' },
    { id: 'rosa', name: 'Rosa', hex: '#F2A0C0' },
    { id: 'lila', name: 'Lila', hex: '#B7A3E4' },
    { id: 'morado', name: 'Morado', hex: '#7B4FC5' },
    { id: 'marron', name: 'Marrón', hex: '#8A5A3B' },
  ];
  const colorById = Object.fromEntries(COLORS.map((c) => [c.id, c]));

  /* ---------- Geometría de los modelos (lienzo de 400 × 420) ---------- */
  const R1 = (n) => Math.round(n * 10) / 10;
  const circle = (cx, cy, r) => `M${cx + r} ${cy}A${r} ${r} 0 1 1 ${cx - r} ${cy}A${r} ${r} 0 1 1 ${cx + r} ${cy}Z`;
  const box = (x, y, w, h) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  function scallop(cx, cy, r, a, n) {
    let d = '';
    for (let i = 0; i <= 360; i += 1) {
      const t = (i / 360) * Math.PI * 2;
      const rr = r + a * (2 * Math.abs(Math.cos((n * t) / 2)) - 1);
      d += `${i ? 'L' : 'M'}${R1(cx + rr * Math.sin(t))} ${R1(cy - rr * Math.cos(t))}`;
    }
    return `${d}Z`;
  }
  function star4(cx, cy, r) {
    const k = r * 0.22;
    return `M${cx} ${cy - r}Q${cx + k} ${cy - k} ${cx + r} ${cy}Q${cx + k} ${cy + k} ${cx} ${cy + r}`
      + `Q${cx - k} ${cy + k} ${cx - r} ${cy}Q${cx - k} ${cy - k} ${cx} ${cy - r}Z`;
  }
  function sunRays(cx, cy, r0, r1) {
    return [20, 45, 67.5, 90, 112.5, 135, 160].map((deg) => {
      const a = (deg * Math.PI) / 180;
      const ux = Math.cos(a); const uy = -Math.sin(a);
      const p = (r, w) => `${R1(cx + ux * r - uy * w)} ${R1(cy + uy * r + ux * w)}`;
      return `M${p(r0, -3.2)}L${p(r0, 3.2)}L${p(r1, 7.5)}L${p(r1, -7.5)}Z`;
    }).join('');
  }
  const ellipse = (cx, cy, rx, ry, rot, role) => ({ tag: 'ellipse', a: { cx, cy, rx, ry, transform: `rotate(${rot} ${cx} ${cy})` }, role });
  const flake = (cx, cy, r) => ({
    tag: 'path', role: 'ink', stroke: 3.4,
    a: { d: [0, 60, 120].map((deg) => { const a = (deg * Math.PI) / 180; const dx = R1(Math.cos(a) * r); const dy = R1(Math.sin(a) * r); return `M${R1(cx - dx)} ${R1(cy - dy)}L${R1(cx + dx)} ${R1(cy + dy)}`; }).join('') },
  });
  const tree = (x, y, k) => ({
    tag: 'path', role: 'ink',
    a: { d: `M${x} ${y}l${16 * k} ${26 * k}h${-8 * k}l${14 * k} ${24 * k}h${-44 * k}l${14 * k} ${-24 * k}h${-8 * k}z${box(x - 4 * k, y + 50 * k, 8 * k, 10 * k)}` },
  });
  const LAUREL = [
    { tag: 'path', a: { d: 'M170 252C154 232 148 206 156 178' }, role: 'accent', stroke: 4 },
    ellipse(151, 236, 6, 13, -50, 'accent'), ellipse(171, 232, 6, 13, 40, 'accent'),
    ellipse(146, 219, 6, 13, -45, 'accent'), ellipse(165, 214, 6, 13, 38, 'accent'),
    ellipse(143, 201, 6, 13, -40, 'accent'), ellipse(162, 196, 6, 13, 35, 'accent'),
    ellipse(145, 184, 6, 13, -32, 'accent'), ellipse(162, 179, 6, 13, 30, 'accent'),
    ellipse(157, 167, 6, 13, 6, 'accent'),
  ];
  const ROCKET = 'M200 92C240 116 264 166 264 226V292Q264 308 248 308H152Q136 308 136 292V226C136 166 160 116 200 92Z';
  const FINS = 'M140 232C118 246 102 268 98 296Q96 316 112 318L140 300ZM260 232C282 246 298 268 302 296Q304 316 288 318L260 300Z';
  const FLAME = 'M156 304H244L238 324Q230 342 218 334Q214 360 200 368Q186 360 182 334Q170 342 162 324Z';
  const HEART_L = 'M200 168C186 142 160 124 128 124C90 124 58 150 58 192C58 248 112 296 200 356L188 290L212 246L186 206Z';
  const HEART_R = 'M200 168C214 142 240 124 272 124C310 124 342 150 342 192C342 248 288 296 200 356L188 290L212 246L186 206Z';
  const CAMERA = 'M90 152H148L156 132Q159 126 166 126H234Q241 126 244 132L252 152H310A26 26 0 0 1 336 178V304A26 26 0 0 1 310 330H90A26 26 0 0 1 64 304V178A26 26 0 0 1 90 152Z';
  // Piezas de los diseños exclusivos del calendario de adviento
  function star5(cx, cy, R, r) {
    let d = '';
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r : R;
      d += `${i ? 'L' : 'M'}${R1(cx + Math.cos(a) * rr)} ${R1(cy + Math.sin(a) * rr)}`;
    }
    return `${d}Z`;
  }
  // Trazo de ida y vuelta (área cero): con un borde grueso se convierte en un brazo redondeado
  const seg = (x1, y1, x2, y2) => `M${R1(x1)} ${R1(y1)}L${R1(x2)} ${R1(y2)}L${R1(x1)} ${R1(y1)}Z`;
  function snowArms(cx, cy, L, inner = 0) {
    let d = '';
    for (let k = 0; k < 6; k++) {
      const a = ((-90 + k * 60) * Math.PI) / 180;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      if (inner) { d += seg(cx + ux * inner, cy + uy * inner, cx + ux * L, cy + uy * L); continue; }
      d += seg(cx, cy, cx + ux * L, cy + uy * L);
      const bx = cx + ux * L * 0.62;
      const by = cy + uy * L * 0.62;
      [-1, 1].forEach((s) => { const b = a + (s * Math.PI) / 4; d += seg(bx, by, bx + Math.cos(b) * 34, by + Math.sin(b) * 34); });
    }
    return d;
  }
  const ANTLERS = 'M172 168C164 140 156 118 138 96C156 118 164 140 172 168Z M160 130C146 122 132 120 118 124C132 120 146 122 160 130Z M150 112C156 98 158 86 154 72C158 86 156 98 150 112Z'
    + 'M228 168C236 140 244 118 262 96C244 118 236 140 228 168Z M240 130C254 122 268 120 282 124C268 120 254 122 240 130Z M250 112C244 98 242 86 246 72C242 86 244 98 250 112Z';
  const SOCK = 'M146 160H256V286C256 300 262 312 276 320L306 338C330 352 330 386 304 396C290 402 272 400 258 392L172 346C152 334 144 314 144 292Z';

  // pieces: siluetas con relieve · holes: agujeros (anilla) · deco: detalles en relieve
  // role: base | ink (texto) | accent (detalles; si no hay, como el texto) | accentOrBase | baseDark | baseLight | window | yellow
  const SHAPES = {
    placa: {
      name: 'Placa', basic: true, text: { y: 222, w: 250, max: 74 }, shadow: [200, 318, 150], holes: [[200, 136]],
      pieces: [{ d: `M86 150H314A36 36 0 0 1 350 186V254A36 36 0 0 1 314 290H86A36 36 0 0 1 50 254V186A36 36 0 0 1 86 150Z${circle(200, 136, 22)}` }],
    },
    circulo: {
      name: 'Círculo', basic: true, text: { y: 252, w: 168, max: 66 }, shadow: [200, 376, 104], holes: [[200, 136]],
      pieces: [{ d: circle(200, 250, 106) + circle(200, 136, 22) }],
    },
    hueso: {
      name: 'Hueso', basic: true, text: { y: 238, w: 150, max: 50 }, shadow: [200, 342, 140], holes: [[200, 168]],
      pieces: [{ d: `M98 196C98 172 116 156 138 160C154 162 164 176 166 190H234C236 176 246 162 262 160C284 156 302 172 302 196C318 202 330 218 330 236C330 254 318 270 302 276C302 300 284 316 262 312C246 310 236 296 234 282H166C164 296 154 310 138 312C116 316 98 300 98 276C82 270 70 254 70 236C70 218 82 202 98 196Z${circle(200, 168, 22)}` }],
    },
    corazon: {
      name: 'Corazón', basic: true, text: { y: 214, w: 150, max: 54 }, shadow: [200, 360, 118], holes: [[200, 148]],
      pieces: [{ d: `M200 334C120 280 72 238 72 190C72 154 98 132 132 132C160 132 184 148 200 172C216 148 240 132 268 132C302 132 328 154 328 190C328 238 280 280 200 334Z${circle(200, 150, 24)}` }],
    },
    nombre: {
      name: 'Nombre', text: { y: 228, w: 232, max: 116 }, shadow: [200, 334, 150],
      build({ bb, fs, y }) {
        const tab = [R1(bb.x + fs * 0.12), R1(y - fs * 0.34)];
        const sx = R1(bb.x + bb.width + fs * 0.06); const sy = R1(y - fs * 0.3); const sr = R1(fs * 0.17);
        return {
          pieces: [{ textBody: true, stroke: 34 }, { d: circle(tab[0], tab[1], 24) }, { d: star4(sx, sy, sr), stroke: 30 }],
          holes: [tab],
          deco: [{ tag: 'path', a: { d: star4(sx, sy, sr) }, role: 'accent' }],
        };
      },
    },
    arco: {
      name: 'Arco', text: { y: 290, w: 196, max: 62 }, shadow: [200, 352, 132], holes: [[200, 122]],
      pieces: [{ d: `M80 190C80 150 120 132 200 132C280 132 320 150 320 190V306A24 24 0 0 1 296 330H104A24 24 0 0 1 80 306Z${circle(200, 126, 22)}` }],
      deco: [
        { tag: 'path', a: { d: sunRays(200, 238, 36, 84) }, role: 'ink' },
        { tag: 'path', a: { d: 'M174 238A26 26 0 0 1 226 238Z' }, role: 'accent' },
        { tag: 'path', a: { d: box(124, 238, 152, 8) }, role: 'ink' },
      ],
    },
    cohete: {
      name: 'Cohete', accentName: 'Llamas', text: { y: 244, w: 96, max: 52 }, shadow: [200, 364, 118],
      transform: { r: 38, s: 0.92, cx: 200, cy: 236 }, clip: ROCKET, holes: [[146, 150]],
      pieces: [{ d: FLAME, role: 'accent' }, { d: ROCKET + FINS + circle(146, 150, 20) }],
      deco: [
        { tag: 'path', a: { d: box(120, 116, 160, 86) }, role: 'ink', clip: true },
        { tag: 'path', a: { d: circle(200, 160, 25) }, role: 'base' },
        { tag: 'path', a: { d: circle(200, 160, 16) }, role: 'window' },
        { tag: 'path', a: { d: box(120, 284, 160, 26) }, role: 'yellow', clip: true },
      ],
    },
    partido: {
      name: 'Corazones', accentName: 'Segunda pieza', noAccent: 'Igual que la base', shadow: [200, 376, 152],
      text: { x: 121, y: 230, w: 74, max: 82 }, text2: { x: 279, y: 230, w: 74, max: 82 },
      holes: [[120, 124], [280, 124]],
      pieces: [
        { d: HEART_L + circle(127, 128, 18), t: 'translate(-7 0)' },
        { d: HEART_R + circle(273, 128, 18), t: 'translate(7 0)', role: 'accentOrBase' },
      ],
    },
    medalla: {
      name: 'Medalla', text: { y: 302, w: 156, max: 50 }, shadow: [200, 384, 112], holes: [[200, 128]],
      pieces: [{ d: scallop(200, 248, 108, 6, 22) + circle(200, 132, 22) }],
      deco: [
        ellipse(166, 190, 13, 17, -22, 'accent'), ellipse(189, 172, 13, 17, -8, 'accent'),
        ellipse(211, 172, 13, 17, 8, 'accent'), ellipse(234, 190, 13, 17, 22, 'accent'),
        { tag: 'path', a: { d: 'M200 198C224 198 244 218 246 238C248 256 234 264 218 259C208 256 192 256 182 259C166 264 152 256 154 238C156 218 176 198 200 198Z' }, role: 'accent' },
      ],
    },
    recuerdo: {
      name: 'Recuerdo', text: { y: 292, w: 200, max: 48 }, shadow: [200, 352, 132], holes: [[200, 124]],
      pieces: [{ d: `M76 222C76 162 132 130 200 130C268 130 324 162 324 222V306A24 24 0 0 1 300 330H100A24 24 0 0 1 76 306Z${circle(200, 128, 22)}` }],
      deco: [...LAUREL, { tag: 'g', a: { transform: 'matrix(-1 0 0 1 400 0)' }, kids: LAUREL }],
    },
    dorsal: {
      name: 'Dorsal', italic: true, accentName: 'Franjas', text: { y: 196, w: 212, max: 172 }, shadow: [200, 366, 140],
      build({ bb, fs, y }) {
        const x0 = bb.x + 6; const x1 = bb.x + bb.width - 2; const top = y + fs * 0.4; const h = 54; const k = 12;
        const at = (o, x) => R1(x + k * (1 - o / h));
        const bar = (o) => `M${at(o, x0) + 6} ${R1(top + o)}H${at(o, x1) - 6}L${at(o + 12, x1) - 6} ${R1(top + o + 12)}H${at(o + 12, x0) + 6}Z`;
        const tab = [R1(bb.x + fs * 0.2), R1(y - fs * 0.36)];
        return {
          pieces: [
            { textBody: true, stroke: 30 },
            { d: `M${at(0, x0)} ${R1(top)}H${at(0, x1)}L${R1(x1)} ${R1(top + h)}H${R1(x0)}Z`, stroke: 30 },
            { d: circle(tab[0], tab[1], 22) },
          ],
          holes: [tab],
          deco: [{ tag: 'path', a: { d: bar(10) }, role: 'accent' }, { tag: 'path', a: { d: bar(32) }, role: 'accent' }],
        };
      },
    },
    camara: {
      name: 'Cámara', accentName: 'Franja', text: { y: 290, w: 220, max: 50 }, shadow: [200, 352, 142], holes: [[98, 146]],
      pieces: [{ d: CAMERA + circle(98, 150, 20) }],
      deco: [
        { tag: 'path', a: { d: box(64, 194, 272, 44) }, role: 'accent' },
        { tag: 'path', a: { d: circle(200, 216, 47) }, role: 'ink' },
        { tag: 'path', a: { d: circle(200, 216, 34) }, role: 'baseDark' },
        { tag: 'path', a: { d: circle(185, 201, 7) }, role: 'ink' },
        { tag: 'rect', a: { x: 268, y: 162, width: 34, height: 14, rx: 4 }, role: 'ink' },
      ],
    },
    globo: {
      name: 'Bola de nieve', accentName: 'Casita', text: { y: 318, w: 150, max: 40 }, shadow: [200, 368, 112], holes: [[200, 88]],
      pieces: [{ d: `${circle(200, 196, 104)}M112 286H288L304 334Q307 346 294 346H106Q93 346 96 334Z${circle(200, 92, 20)}` }],
      deco: [
        { tag: 'path', a: { d: circle(200, 196, 84) }, role: 'baseLight' },
        { tag: 'path', a: { d: circle(200, 196, 91) }, role: 'ink', stroke: 7 },
        flake(168, 142, 12), flake(236, 136, 9),
        tree(148, 168, 1), tree(254, 180, 0.8),
        { tag: 'path', a: { d: box(182, 206, 40, 30) + box(213, 186, 8, 16) }, role: 'accent' },
        { tag: 'path', a: { d: 'M172 212L202 184L232 212L225 217L202 196L179 217Z' }, role: 'ink' },
        { tag: 'path', a: { d: box(196, 214, 12, 12) }, role: 'ink' },
        { tag: 'path', a: { d: 'M128 236Q160 220 196 234Q232 248 272 232A84 84 0 0 1 128 236Z' }, role: 'ink' },
      ],
    },

    /* ---------- Diseños exclusivos del calendario de adviento ----------
       No salen en «Forma»: se abren desde su ventana del calendario y solo ese día.
       «exclusive» es el día de diciembre (las tres de la votación del día 9 llevan un 9). */
    reno: {
      name: 'Reno', exclusive: 2, accentName: 'Nariz y cinta', text: { y: 338, w: 160, max: 40 }, shadow: [200, 386, 120], holes: [[200, 150]],
      preset: { base: 'marron', ink: 'crema', border: 'rojo', font: 'moderna' },
      pieces: [
        { d: `M200 158C252 158 282 196 280 248C278 300 246 336 200 336C154 336 122 300 120 248C118 196 148 158 200 158Z M132 214C104 206 84 186 82 166C104 164 130 178 146 198Z M268 214C296 206 316 186 318 166C296 164 270 178 254 198Z${circle(200, 150, 22)}` },
        { d: ANTLERS, stroke: 18 },
        { d: 'M98 312H302L290 338L302 364H98L110 338Z', role: 'accent' },
      ],
      deco: [
        ellipse(118, 190, 9, 17, -48, 'baseLight'), ellipse(282, 190, 9, 17, 48, 'baseLight'),
        ellipse(200, 270, 46, 30, 0, 'baseLight'),
        { tag: 'path', a: { d: circle(166, 230, 8) + circle(234, 230, 8) }, role: 'black' },
        { tag: 'path', a: { d: circle(169, 227, 2.6) + circle(237, 227, 2.6) }, role: 'white' },
        { tag: 'path', a: { d: circle(200, 262, 19) }, role: 'accent' },
      ],
    },
    copo: {
      name: 'Copo de nieve', exclusive: 6, text: { y: 244, w: 100, max: 32 }, shadow: [200, 392, 112], holes: [[200, 112]],
      preset: { base: 'celeste', ink: 'marino', border: 'blanco', font: 'moderna' },
      pieces: [
        { d: snowArms(200, 244, 126), stroke: 22 },
        { d: circle(200, 244, 64) + circle(200, 112, 20) },
      ],
      deco: [
        { tag: 'path', a: { d: circle(200, 244, 54) }, role: 'accent', stroke: 4 },
        { tag: 'path', a: { d: snowArms(200, 244, 112, 74) }, role: 'accent', stroke: 4 },
      ],
    },
    gorro: {
      name: 'Gorro de Papá Noel', exclusive: 14, accentName: 'Pelo y pompón', text: { y: 320, w: 196, max: 40 }, shadow: [200, 378, 132], holes: [[318, 132]],
      preset: { base: 'rojo', ink: 'rojo', border: 'blanco', font: 'moderna' },
      pieces: [
        { d: 'M96 300C104 214 150 140 236 116C268 108 292 112 310 128C294 134 286 152 288 172C292 216 300 262 304 300Z' },
        { d: 'M108 290H292A30 30 0 0 1 292 350H108A30 30 0 0 1 108 290Z', role: 'accent' },
        { d: circle(318, 132, 30), role: 'accent' },
      ],
      deco: [{ tag: 'path', a: { d: 'M150 280C164 220 196 172 250 142' }, role: 'baseDark', stroke: 6 }],
    },
    muneco: {
      name: 'Muñeco de nieve', exclusive: 17, accentName: 'Bufanda', text: { y: 302, w: 124, max: 36 }, shadow: [200, 378, 112], holes: [[200, 56]],
      preset: { base: 'blanco', ink: 'marino', border: 'rojo', font: 'moderna' },
      pieces: [
        { d: circle(200, 284, 84) + circle(200, 172, 56) },
        { d: box(144, 112, 112, 14) + box(164, 64, 72, 50) + circle(200, 56, 18), role: 'black' },
      ],
      deco: [
        { tag: 'path', a: { d: box(164, 100, 72, 10) }, role: 'accent' },
        { tag: 'path', a: { d: 'M144 214C176 228 224 228 256 214L258 234C226 248 174 248 142 234Z M224 232L244 280L226 285L212 238Z' }, role: 'accent' },
        { tag: 'path', a: { d: circle(182, 162, 6.5) + circle(218, 162, 6.5) + circle(200, 256, 6) }, role: 'black' },
        { tag: 'path', a: { d: 'M200 174L240 182L200 190Z' }, role: 'orange' },
      ],
    },
    arbol: {
      name: 'Árbol de Navidad', exclusive: 23, accentName: 'Bolas y cinta', text: { y: 286, w: 150, max: 30 }, shadow: [200, 386, 124], holes: [[200, 58]],
      preset: { base: 'verde', ink: 'blanco', border: 'rojo', font: 'moderna' },
      pieces: [
        { d: 'M200 98L264 178H238L292 254H258L316 332H84L142 254H108L162 178H136Z' },
        { d: box(180, 330, 40, 36), role: 'brown' },
        { d: star5(200, 96, 30, 13) + circle(200, 58, 16), role: 'yellow' },
      ],
      deco: [
        { tag: 'path', a: { d: 'M112 264H288L280 286L288 308H112L120 286Z' }, role: 'accent' },
        { tag: 'path', a: { d: circle(176, 206, 8) + circle(226, 222, 8) + circle(200, 160, 7) + circle(148, 320, 7) + circle(254, 322, 7) }, role: 'accent' },
      ],
    },
    estrella: {
      name: 'Estrella', exclusive: 9, text: { y: 254, w: 104, max: 36 }, shadow: [200, 392, 118], holes: [[200, 100]],
      preset: { base: 'amarillo', ink: 'marino', border: 'naranja', font: 'moderna' },
      pieces: [{ d: star5(200, 244, 122, 56), stroke: 24 }, { d: circle(200, 100, 20) }],
      deco: [{ tag: 'path', a: { d: star5(200, 244, 92, 42) }, role: 'accent', stroke: 5 }],
    },
    campana: {
      name: 'Campana', exclusive: 9, accentName: 'Lazo', text: { y: 252, w: 124, max: 38 }, shadow: [200, 394, 120], holes: [[200, 110]],
      preset: { base: 'rojo', ink: 'blanco', border: 'verde', font: 'moderna' },
      pieces: [
        { d: `M200 122C250 122 272 162 274 214C276 262 288 296 312 316V334H88V316C112 296 124 262 126 214C128 162 150 122 200 122Z${circle(200, 352, 18)}` },
        { d: `M200 118C168 124 134 126 136 108C140 88 170 92 200 116Z M200 116C230 92 260 88 264 108C266 126 232 124 200 118Z${circle(200, 110, 18)}`, role: 'accent' },
      ],
      deco: [{ tag: 'path', a: { d: 'M100 318H300' }, role: 'baseLight', stroke: 6 }],
    },
    calcetin: {
      name: 'Calcetín', exclusive: 9, accentName: 'Borde', text: { y: 138, w: 140, max: 30 }, shadow: [222, 404, 112], holes: [[132, 100]],
      preset: { base: 'rojo', ink: 'rojo', border: 'blanco', font: 'moderna' },
      clip: SOCK,
      pieces: [
        { d: SOCK },
        { d: `M130 112H270A14 14 0 0 1 284 126V150A14 14 0 0 1 270 164H130A14 14 0 0 1 116 150V126A14 14 0 0 1 130 112Z${circle(132, 100, 18)}`, role: 'accent' },
      ],
      deco: [
        { tag: 'ellipse', a: { cx: 306, cy: 372, rx: 30, ry: 26 }, role: 'accent', clip: true },
        { tag: 'ellipse', a: { cx: 150, cy: 312, rx: 26, ry: 34 }, role: 'accent', clip: true },
      ],
    },
  };
  const FONTS = {
    moderna: { name: 'Moderna', family: '-apple-system, BlinkMacSystemFont, "SF Pro Rounded", "Segoe UI", Roboto, Arial, sans-serif', weight: 800, spacing: '0.02em' },
    clasica: { name: 'Clásica', family: 'Georgia, "Times New Roman", Times, serif', weight: 700, spacing: '0.01em' },
    manuscrita: { name: 'Manuscrita', family: '"Snell Roundhand", "Segoe Script", "Brush Script MT", "Dancing Script", cursive', weight: 700, spacing: '0' },
  };

  const cfg = $('#cfg');
  if (cfg) {
    const form = $('#cfgForm', cfg);
    const svg = $('#kc', cfg);
    const extG = $('#kc-ext', svg);
    const topG = $('#kc-top', svg);
    const decoG = $('#kc-deco', svg);
    const typeG = $('#kc-type', svg);
    const holesG = $('#kc-holes', svg);
    const ringsG = $('#kc-rings', svg);
    const clipP = $('#kc-clip-path', svg);
    const shadow = $('#kc-shadow', svg);
    const text = $('#kc-text', svg);
    const textSh = $('#kc-text-sh', svg);
    const text2 = $('#kc-text2', svg);
    const text2Sh = $('#kc-text2-sh', svg);
    const textInput = $('#kcText', cfg);
    const counter = $('#kcCount', cfg);
    const qtyInput = $('#kcQty', cfg);
    const stage = $('.cfg__stage', cfg);
    const accentLabel = $('[data-label="accent-name"]', cfg);

    const state = { shape: 'placa', text: 'OBEKET', font: 'moderna', base: 'negro', ink: 'blanco', border: 'ninguno', qty: 1 };

    // Pinta las muestras de color. En el móvil solo se ven los colores básicos (y el elegido);
    // el resto aparece con «Más colores», para no agobiar con 63 círculos.
    const BASIC = ['ninguno', 'blanco', 'negro', 'rojo', 'naranja', 'amarillo', 'verde', 'azul', 'rosa', 'morado', 'crema'];
    const swatchGroups = $$('[data-swatches]', cfg);
    swatchGroups.forEach((group) => {
      const name = group.dataset.swatches;
      const frag = document.createDocumentFragment();
      if (name === 'border') {
        frag.append(makeSwatch(name, { id: 'ninguno', name: 'Sin borde', hex: 'none' }));
      }
      COLORS.forEach((c) => frag.append(makeSwatch(name, c)));
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'swatch-more';
      more.setAttribute('aria-expanded', 'false');
      more.textContent = 'Más colores';
      more.addEventListener('click', () => {
        const open = group.classList.toggle('is-open');
        more.setAttribute('aria-expanded', String(open));
        more.textContent = open ? 'Menos colores' : 'Más colores';
      });
      frag.append(more);
      group.append(frag);
    });
    const markSel = () => $$('.swatch', cfg).forEach((l) => l.classList.toggle('is-sel', l.firstChild.checked));
    function makeSwatch(group, c) {
      const label = document.createElement('label');
      label.className = BASIC.includes(c.id) ? 'swatch' : 'swatch is-extra';
      label.title = c.name;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = group;
      input.value = c.id;
      input.setAttribute('aria-label', c.name);
      const dot = document.createElement('span');
      dot.className = 'swatch__dot';
      if (c.hex === 'none') dot.classList.add('swatch__dot--none');
      else if (c.grad) dot.style.background = 'linear-gradient(135deg,#f3e3a1,#c9a23a 45%,#8f6b17 70%,#e9d48c)';
      else dot.style.background = c.hex;
      label.append(input, dot);
      return label;
    }
    const noneSwatch = form.querySelector('input[name="border"][value="ninguno"]');

    const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const rgbToHex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
    const shade = (h, f) => { const [r, g, b] = hexToRgb(h); return rgbToHex(r * f, g * f, b * f); };
    const mix = (h1, h2, t) => { const a = hexToRgb(h1); const b = hexToRgb(h2); return rgbToHex(...a.map((v, i) => v + (b[i] - v) * t)); };
    const luminance = (h) => { const [r, g, b] = hexToRgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
    const paint = (c) => (c.grad ? `url(#${c.grad})` : c.hex);
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const attrs = (o) => Object.entries(o).map(([k, v]) => `${k}="${v}"`).join(' ');
    const sideOf = (hex, border) => shade(border ? border.hex : hex, luminance(hex) > 0.8 && !border ? 0.78 : 0.6);

    function roleColor(role, c) {
      const pick = (col) => ({ hex: col.hex, paint: paint(col) });
      const fixed = (hex) => ({ hex, paint: hex });
      switch (role) {
        case 'ink': return pick(c.ink);
        case 'accent': return pick(c.acc || c.ink);
        case 'accentOrBase': return pick(c.acc || c.base);
        case 'baseDark': return fixed(shade(c.base.hex, 0.7));
        case 'baseLight': return fixed(mix(c.base.hex, '#ffffff', 0.14));
        case 'window': return fixed(mix(c.base.hex, '#ffffff', 0.55));
        case 'yellow': return fixed('#F6C426');
        case 'red': return fixed('#D7302F');
        case 'white': return fixed('#F4F3EF');
        case 'black': return fixed('#1D1D1F');
        case 'orange': return fixed('#F47B20');
        case 'brown': return fixed('#8A5A3B');
        default: return pick(c.base);
      }
    }
    const tfString = (s) => (s.transform
      ? `translate(${s.transform.cx} ${s.transform.cy}) rotate(${s.transform.r}) scale(${s.transform.s}) translate(${-s.transform.cx} ${-s.transform.cy})`
      : '');
    function tfPoint(s, [x, y]) {
      if (!s.transform) return [x, y];
      const { r, s: k, cx, cy } = s.transform;
      const a = (r * Math.PI) / 180; const dx = (x - cx) * k; const dy = (y - cy) * k;
      return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
    }
    function fit(el, slot) {
      el.setAttribute('font-size', '100');
      const len = el.getComputedTextLength() || 1;
      const fs = R1(clamp((100 * slot.w) / len, slot.min || 16, slot.max));
      el.setAttribute('font-size', fs);
      return fs;
    }

    function pieceMarkup(p, c, layer, border, typeAttrs, label) {
      const col = roleColor(p.role || 'base', c);
      const t = p.t ? ` transform="${p.t}"` : '';
      const fill = layer === 'ext' ? sideOf(col.hex, border) : col.paint;
      if (p.textBody) {
        const body = `<text ${typeAttrs} fill="${fill}" stroke="${fill}" stroke-width="${p.stroke}" stroke-linejoin="round" stroke-linecap="round">${esc(label)}</text>`;
        if (layer === 'ext') return body;
        return `${body}<text ${typeAttrs} fill="url(#kc-gloss)" stroke="url(#kc-gloss)" stroke-width="${p.stroke}" stroke-linejoin="round">${esc(label)}</text>`;
      }
      let edge = '';
      if (p.stroke) edge = ` stroke="${fill}" stroke-width="${p.stroke}" stroke-linejoin="round"`;
      else if (border) edge = layer === 'ext' ? ` stroke="${fill}" stroke-width="16" stroke-linejoin="round"` : ` stroke="${paint(border)}" stroke-width="16" stroke-linejoin="round" paint-order="stroke"`;
      const shape = `<path d="${p.d}"${t} fill="${fill}"${edge}/>`;
      if (layer === 'ext') return shape;
      const gl = p.stroke ? ` stroke="url(#kc-gloss)" stroke-width="${p.stroke}" stroke-linejoin="round"` : '';
      return `${shape}<path d="${p.d}"${t} fill="url(#kc-gloss)"${gl}/>`;
    }
    function decoMarkup(items, c) {
      const el = (it, sh) => {
        const col = roleColor(it.role, c);
        const color = sh ? shade(col.hex, 0.62) : col.paint;
        const pnt = it.stroke
          ? `fill="none" stroke="${color}" stroke-width="${it.stroke}" stroke-linecap="round" stroke-linejoin="round"`
          : `fill="${color}"`;
        return `<${it.tag} ${attrs(it.a)} ${pnt}${it.clip ? ' clip-path="url(#kc-clip)"' : ''}/>`;
      };
      const pair = (it) => (it.tag === 'g'
        ? `<g ${attrs(it.a)}>${it.kids.map(pair).join('')}</g>`
        : `<g transform="translate(0 2.5)">${el(it, true)}</g>${el(it, false)}`);
      return items.map(pair).join('');
    }

    function render() {
      const s = SHAPES[state.shape];
      const c = { base: colorById[state.base], ink: colorById[state.ink], acc: state.border === 'ninguno' ? null : colorById[state.border] };
      const border = s.basic ? c.acc : null;
      const f = FONTS[state.font];
      const raw = state.text.trim();
      const value = raw || 'Tu texto';
      const accName = s.basic ? 'Borde' : (s.accentName || 'Detalles');
      const noAcc = s.basic ? 'Sin borde' : (s.noAccent || 'Como el texto');

      // Etiquetas del panel
      $('[data-label="shape"]', cfg).textContent = s.name;
      $('[data-label="font"]', cfg).textContent = f.name;
      $('[data-label="base"]', cfg).textContent = c.base.name;
      $('[data-label="ink"]', cfg).textContent = c.ink.name;
      accentLabel.textContent = accName;
      $('[data-label="border"]', cfg).textContent = c.acc ? c.acc.name : noAcc;
      noneSwatch.setAttribute('aria-label', noAcc);
      noneSwatch.parentElement.title = noAcc;
      counter.textContent = `${state.text.length}/12`;
      svg.setAttribute('aria-label', `Vista previa: llavero ${s.name.toLowerCase()} ${c.base.name.toLowerCase()} con el texto «${value}» en ${c.ink.name.toLowerCase()}`);

      if (!svg.getClientRects().length) return; // apartado oculto: se dibuja al mostrarse

      // Textos (el corazón partido reparte el texto entre sus dos piezas)
      let t1 = value; let t2 = '';
      if (s.text2) {
        const parts = value.split(/\s*(?:♥|❤|&|\+)\s*|\s+y\s+|\s+/i).filter(Boolean);
        t1 = parts[0] || '';
        t2 = parts.slice(1).join(' ') || '♥';
      }
      const tf = tfString(s);
      [extG, topG, decoG, typeG].forEach((g) => { if (tf) g.setAttribute('transform', tf); else g.removeAttribute('transform'); });
      let fs1 = 16;
      [[text, textSh, s.text, t1], [text2, text2Sh, s.text2, t2]].forEach(([el, sh, slot, str], i) => {
        [el, sh].forEach((n) => { n.style.display = slot ? '' : 'none'; });
        if (!slot) return;
        [el, sh].forEach((n) => {
          n.textContent = str;
          n.setAttribute('x', slot.x || 200);
          n.setAttribute('y', slot.y);
          n.style.fontFamily = f.family;
          n.style.fontWeight = f.weight;
          n.style.letterSpacing = f.spacing;
          n.style.fontStyle = s.italic ? 'italic' : 'normal';
        });
        el.setAttribute('fill', paint(c.ink));
        el.style.opacity = raw ? '1' : '0.45';
        sh.setAttribute('fill', shade(c.ink.hex, 0.55));
        const fs = fit(el, slot);
        sh.setAttribute('font-size', fs);
        if (i === 0) fs1 = fs;
      });

      // Modelos con silueta de texto (nombre, dorsal): dependen del tamaño del texto
      let geo = s;
      if (s.build) {
        let bb = null;
        try { bb = text.getBBox(); } catch (e) { bb = null; }
        if (!bb || !bb.width) return;
        geo = { ...s, ...s.build({ bb, fs: fs1, y: s.text.y }) };
      }
      const typeAttrs = `x="${s.text.x || 200}" y="${s.text.y}" dy=".35em" text-anchor="middle" font-size="${fs1}" `
        + `style='font-family:${f.family};font-weight:${f.weight};letter-spacing:${f.spacing};font-style:${s.italic ? 'italic' : 'normal'}'`;

      extG.innerHTML = geo.pieces.map((p) => pieceMarkup(p, c, 'ext', border, typeAttrs, t1)).join('');
      topG.innerHTML = geo.pieces.map((p) => pieceMarkup(p, c, 'top', border, typeAttrs, t1)).join('');
      clipP.setAttribute('d', s.clip || 'M0 0');
      decoG.innerHTML = geo.deco ? decoMarkup(geo.deco, c) : '';
      holesG.innerHTML = geo.holes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9"/>`).join('');
      ringsG.innerHTML = geo.holes.map((h) => {
        const [x, y] = tfPoint(s, h);
        return `<g transform="translate(${R1(x)} ${R1(y - 56)})"><circle r="50" fill="none" stroke="#6e7378" stroke-width="10"/><circle r="50" fill="none" stroke="url(#kc-metal)" stroke-width="7"/></g>`;
      }).join('');
      shadow.setAttribute('cx', s.shadow[0]);
      shadow.setAttribute('cy', s.shadow[1]);
      shadow.setAttribute('rx', s.shadow[2]);
    }

    function syncControls() {
      ['shape', 'font', 'base', 'ink', 'border'].forEach((k) => {
        const input = form.querySelector(`input[name="${k}"][value="${state[k]}"]`);
        if (input) input.checked = true;
      });
      textInput.value = state.text;
      qtyInput.value = state.qty;
      markSel();
    }

    form.addEventListener('change', (e) => {
      const { name, value } = e.target;
      if (['shape', 'font', 'base', 'ink', 'border'].includes(name)) { state[name] = value; markSel(); render(); bump(); }
    });
    textInput.addEventListener('input', () => { state.text = textInput.value.slice(0, 12); render(); });
    $$('[data-qty]', cfg).forEach((b) => b.addEventListener('click', () => {
      state.qty = clamp((parseInt(qtyInput.value, 10) || 1) + parseInt(b.dataset.qty, 10), 1, 999);
      qtyInput.value = state.qty;
    }));
    qtyInput.addEventListener('change', () => {
      state.qty = clamp(parseInt(qtyInput.value, 10) || 1, 1, 999);
      qtyInput.value = state.qty;
    });

    // Mensaje de WhatsApp con el llavero tal y como está en la vista previa
    function orderMessage(intro = 'Hola Obeket 👋 Quiero un llavero personalizado:') {
      const s = SHAPES[state.shape];
      const acc = state.border === 'ninguno' ? null : colorById[state.border];
      const accName = s.basic ? 'Borde' : (s.accentName || 'Detalles');
      const noAcc = s.basic ? 'Sin borde' : (s.noAccent || 'Como el texto');
      return [
        intro,
        `• Modelo: ${s.name}${s.exclusive ? ` (diseño exclusivo del calendario de adviento, día ${s.exclusive})` : ''}`,
        `• Texto: «${state.text.trim() || '(por decidir)'}»`,
        `• Tipografía: ${FONTS[state.font].name}`,
        `• Color base: ${colorById[state.base].name}`,
        `• Color del texto: ${colorById[state.ink].name}`,
        `• ${accName}: ${acc ? acc.name : noAcc}`,
        `• Cantidad: ${state.qty}`,
        '¿Me pasáis precio y plazo? ¡Gracias!',
      ].join('\n');
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      openWA(orderMessage());
    });

    // Pequeño "rebote" al cambiar una opción
    function bump() {
      if (reduceMotion.matches) return;
      stage.classList.remove('is-bump');
      void stage.offsetWidth;
      stage.classList.add('is-bump');
    }

    // Inclinación 3D al mover el puntero
    const tilt = $('.cfg__tilt', cfg);
    if (!reduceMotion.matches && window.matchMedia('(hover: hover)').matches) {
      stage.addEventListener('pointermove', (e) => {
        const r = stage.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        tilt.style.transform = `rotateY(${(x * 16).toFixed(2)}deg) rotateX(${(-y * 12).toFixed(2)}deg)`;
      });
      stage.addEventListener('pointerleave', () => { tilt.style.transform = ''; });
    }

    // Ideas: cada una carga su modelo con sus colores y su texto
    const PRESETS = {
      nombres: { shape: 'nombre', text: 'Sara', font: 'manuscrita', base: 'granate', ink: 'crema', border: 'lila' },
      empresas: { shape: 'arco', text: 'NOVA', font: 'moderna', base: 'marino', ink: 'crema', border: 'naranja' },
      ninos: { shape: 'cohete', text: 'LEO', font: 'moderna', base: 'turquesa', ink: 'crema', border: 'rojo' },
      parejas: { shape: 'partido', text: 'A ♥ M', font: 'clasica', base: 'rosa', ink: 'crema', border: 'terracota' },
      mascotas: { shape: 'medalla', text: 'LOLA', font: 'clasica', base: 'oliva', ink: 'crema', border: 'ninguno' },
      eventos: { shape: 'recuerdo', text: '12.06.27', font: 'clasica', base: 'crema', ink: 'marron', border: 'oliva' },
      deporte: { shape: 'dorsal', text: '27', font: 'moderna', base: 'azul', ink: 'blanco', border: 'naranja' },
      aficiones: { shape: 'camara', text: 'LUCÍA', font: 'clasica', base: 'negro', ink: 'crema', border: 'lila' },
      navidad: { shape: 'globo', text: 'NOEL', font: 'clasica', base: 'granate', ink: 'crema', border: 'rojo' },
    };
    $$('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const p = PRESETS[b.dataset.preset];
      if (!p) return;
      Object.assign(state, p);
      syncControls();
      render();
      bump();
      const r = stage.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) {
        stage.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'center' });
      }
    }));

    syncControls();
    render();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(render);
    window.addEventListener('resize', render, { passive: true });
    configurator.load = (p) => { Object.assign(state, p); syncControls(); render(); bump(); };

    /* ======================================================================
       «Imprime tu nombre»: el llavero de la vista previa se imprime en
       pantalla (contorno, relleno, cambio de color, letras y anilla). Al
       terminar se puede compartir como imagen para historias o pedir por
       WhatsApp. Todo pasa en el navegador: no se guarda ni se envía nada.
       ====================================================================== */
    const pr = $('#printer');
    if (pr) {
      const NS = 'http://www.w3.org/2000/svg';
      const bedBox = $('.printer__bed', pr);
      const bed = $('.printer__svg', pr);
      const stepEls = $$('[data-step]', pr);
      const askForm = $('[data-step="ask"]', pr);
      const nameIn = $('#prName', pr);
      const field = $('.printer__field', pr);
      const hint = $('[data-hint]', pr);
      const hintText = hint.textContent;
      const statusEl = $('.printer__status', pr);
      const barEl = $('.printer__bar span', pr);
      const layerEl = $('[data-layer]', pr);
      const doneTitle = $('[data-done-title]', pr);
      const toast = $('.printer__toast', pr);
      const fineMQ = window.matchMedia('(hover: hover) and (pointer: fine)');
      const DEFAULT_TEXT = 'OBEKET'; // texto de ejemplo del configurador: aquí se pide un nombre de verdad
      const LAYERS = 20;
      let scene = null;
      let job = null;
      let shareFile = null;
      let sharing = null;
      let backTo = null;
      let closeT = 0;
      let ghostRaf = 0;

      const mk = (tag, a = {}) => { const el = document.createElementNS(NS, tag); Object.entries(a).forEach(([k, v]) => el.setAttribute(k, v)); return el; };
      const hexOf = (p) => (p && p[0] === '#' ? p : '#8B8E93');
      const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
      const lerp = (a, b, t) => a + (b - a) * t;
      const tri = (u) => 1 - Math.abs(2 * (u - Math.floor(u)) - 1);
      const zig = (bb, t, passes) => [bb.x - 4 + (bb.width + 8) * t, bb.y + tri(t * passes) * bb.height];
      // Barrido de izquierda a derecha (el rectángulo del recorte empieza en x = -80)
      const sweep = (rect, bb, t) => rect.setAttribute('width', t >= 1 ? 1600 : R1(Math.max(0, bb.x + 76 + (bb.width + 8) * t)));
      const showStep = (name) => stepEls.forEach((el) => { el.hidden = el.dataset.step !== name; });

      const BED_DEFS = '<defs>'
        + '<linearGradient id="pk-rail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5f6167"/><stop offset=".5" stop-color="#2c2d31"/><stop offset="1" stop-color="#151517"/></linearGradient>'
        + '<filter id="pk-soft" x="-60%" y="-200%" width="220%" height="500%"><feGaussianBlur stdDeviation="3.5"/></filter>'
        + ['a', 'b', 'd'].map((k) => `<clipPath id="pk-sweep-${k}"><rect x="-80" y="-100" width="0" height="640"/></clipPath>`).join('')
        + '</defs>';
      const HEAD = '<path class="pk-purge" d="M-30 404q5-7 10 0t10 0" fill="none" stroke-width="5" stroke-linecap="round"/>'
        + '<g class="pk-gantry"><rect x="-500" y="-62" width="1400" height="13" rx="6.5" fill="url(#pk-rail)"/></g>'
        + '<g class="pk-head">'
        + '<ellipse cx="5" cy="6" rx="26" ry="8" fill="#000" opacity=".45" filter="url(#pk-soft)"/>'
        + '<path d="M-6.5 -17H6.5L2.8 -2.5H-2.8Z" fill="#d6b04f"/>'
        + '<rect x="-36" y="-82" width="72" height="66" rx="15" fill="#2a2a2e" stroke="#4a4a50" stroke-width="2"/>'
        + '<circle cx="0" cy="-49" r="19.5" fill="#121214"/>'
        + '<g class="pk-fan"><path d="M0 -63.5V-34.5M-14.5 -49H14.5" stroke="#36363c" stroke-width="6" stroke-linecap="round"/></g>'
        + '<circle cx="0" cy="-49" r="5" fill="#4a4a52"/>'
        + '<rect x="-24" y="-78" width="48" height="4" rx="2" fill="#fff" opacity=".1"/>'
        + '<circle class="pk-tip" r="3.4"/>'
        + '</g>';

      function placeHead(x, y) {
        scene.at = [x, y];
        scene.head.setAttribute('transform', `translate(${R1(x)} ${R1(y)})`);
        scene.gantry.setAttribute('transform', `translate(0 ${R1(y)})`);
      }

      // Copia el llavero de la vista previa en la cama y lo separa por capas
      function buildScene() {
        const c = { base: colorById[state.base], ink: colorById[state.ink] };
        // Centrado por su silueta real (anilla y sombra incluidas), no por el lienzo de 400 × 420
        const kb = svg.getBBox();
        const vx = kb.width ? R1(kb.x + kb.width / 2 - 200) : 0;
        const vy = kb.height ? R1(kb.y + kb.height / 2 - 210) : 0;
        bed.setAttribute('viewBox', `${vx} ${vy} 400 420`);
        // Llavero oscuro → placa dorada texturizada (la de la P1S); claro → placa negra. Así siempre se ve.
        bedBox.classList.toggle('is-gold', luminance(c.base.hex) < 0.3);
        const inner = svg.innerHTML.replace(/id="kc-/g, 'id="pk-').replace(/url\(#kc-/g, 'url(#pk-');
        bed.innerHTML = `${BED_DEFS}<g class="pk-job">${inner}</g>${HEAD}`;
        const q = (sel) => bed.querySelector(sel);
        const defs = q('defs');
        const jobG = q('.pk-job');
        const top = q('#pk-top');
        const ext = q('#pk-ext').parentNode;
        const deco = q('#pk-deco');
        const type = q('#pk-type');
        const withTf = (g, t) => { if (t) g.setAttribute('transform', t); return g; };
        const pieces = Array.from(top.children).filter((n) => !/gloss/.test(n.getAttribute('fill') || ''));

        // 1) Relleno en líneas, como el que deja la boquilla
        const pats = new Map();
        const hatch = (paint) => {
          const hex = hexOf(paint);
          if (!pats.has(hex)) {
            const id = `pk-h${pats.size}`;
            const pat = mk('pattern', { id, patternUnits: 'userSpaceOnUse', width: 6, height: 6, patternTransform: 'rotate(45)' });
            pat.append(mk('rect', { width: 2.6, height: 6, fill: hex }));
            defs.append(pat);
            pats.set(hex, `url(#${id})`);
          }
          return pats.get(hex);
        };
        const hatchG = mk('g', { 'clip-path': 'url(#pk-sweep-a)' });
        const hatchIn = withTf(mk('g', { mask: 'url(#pk-hole)' }), top.getAttribute('transform'));
        pieces.forEach((n) => {
          const h = n.cloneNode(true);
          h.setAttribute('fill', hatch(n.getAttribute('fill')));
          if (h.hasAttribute('stroke')) h.setAttribute('stroke', hatch(n.getAttribute('stroke')));
          h.removeAttribute('paint-order');
          hatchIn.append(h);
        });
        hatchG.append(hatchIn);

        // 2) Base maciza (canto y cara de arriba), que va apareciendo detrás del relleno
        const baseG = mk('g', { 'clip-path': 'url(#pk-sweep-b)' });
        jobG.insertBefore(hatchG, ext);
        jobG.insertBefore(baseG, ext);
        baseG.append(ext, top);

        // 3) Contorno de la base y de los agujeros de la anilla
        const perimG = withTf(mk('g', { fill: 'none', 'stroke-width': 2.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), top.getAttribute('transform'));
        const perims = [];
        pieces.forEach((n) => {
          if (n.tagName.toLowerCase() !== 'path') return;
          const p = mk('path', { d: n.getAttribute('d'), stroke: hexOf(n.getAttribute('fill')) });
          if (n.getAttribute('transform')) p.setAttribute('transform', n.getAttribute('transform'));
          perimG.append(p);
          perims.push(p);
        });
        $$('circle', q('#pk-holes')).forEach((h) => {
          const p = mk('path', { d: circle(+h.getAttribute('cx'), +h.getAttribute('cy'), 9), stroke: c.base.hex });
          perimG.append(p);
          perims.push(p);
        });
        jobG.insertBefore(perimG, deco);

        // 4) Letras y detalles, con su propio contorno y su barrido
        const detG = mk('g', { 'clip-path': 'url(#pk-sweep-d)' });
        jobG.insertBefore(detG, deco);
        detG.append(deco, type);
        const dperimG = withTf(mk('g', { fill: 'none', 'stroke-width': 1.7, 'stroke-linejoin': 'round' }), type.getAttribute('transform'));
        const dperims = [];
        ['#pk-text', '#pk-text2'].forEach((sel) => {
          const t = q(sel);
          if (!t || t.style.display === 'none') return;
          const o = t.cloneNode(true);
          const dash = Math.round((parseFloat(t.getAttribute('font-size')) || 60) * 9);
          o.removeAttribute('id');
          o.style.opacity = '';
          o.setAttribute('fill', 'none');
          o.setAttribute('stroke', c.ink.hex);
          o.setAttribute('stroke-dasharray', `${dash} ${dash}`);
          o.setAttribute('stroke-dashoffset', dash);
          o.dataset.dash = dash;
          dperimG.append(o);
          dperims.push(o);
        });
        jobG.append(dperimG);

        // Medidas para mover el cabezal (en el sistema de la cama)
        const bbB = baseG.getBBox();
        const bbD = detG.getBBox();
        const jobInv = jobG.getCTM().inverse();
        const lens = perims.map((p) => p.getTotalLength());
        perims.forEach((p, i) => { p.setAttribute('stroke-dasharray', `${lens[i]} ${lens[i]}`); p.setAttribute('stroke-dashoffset', lens[i]); });
        const purgeAt = [vx - 28, vy + 404]; // esquina de abajo a la izquierda
        const purge = q('.pk-purge');
        purge.setAttribute('d', `M${purgeAt[0]} ${purgeAt[1]}q5-7 10 0t10 0`);
        const purgeLen = purge.getTotalLength();
        purge.setAttribute('stroke', c.ink.hex);
        purge.setAttribute('stroke-dasharray', `${purgeLen} ${purgeLen}`);
        purge.setAttribute('stroke-dashoffset', purgeLen);
        const park = [vx + 480, vy - 80]; // cabezal aparcado fuera de la cama (arriba a la derecha)
        scene = {
          c, perimG, dperimG, perims, dperims, lens, total: lens.reduce((a, b) => a + b, 0),
          mats: perims.map((p) => jobInv.multiply(p.getCTM())),
          bbB, bbD: bbD.width ? bbD : bbB, purge, purgeLen, purgeAt, park,
          sweeps: ['a', 'b', 'd'].map((k) => q(`#pk-sweep-${k} rect`)),
          rings: q('#pk-rings'), shadow: q('#pk-shadow'), head: q('.pk-head'), gantry: q('.pk-gantry'), tip: q('.pk-tip'), at: [...park],
        };
        scene.tip.setAttribute('fill', c.base.hex);
        placeHead(...park);
        return scene;
      }

      // Dibuja los contornos hasta la fracción t y devuelve dónde está la boquilla
      function drawPerims(t) {
        let g = t * scene.total;
        let pos = null;
        scene.perims.forEach((p, i) => {
          const L = scene.lens[i];
          const d = clamp(g, 0, L);
          p.setAttribute('stroke-dashoffset', R1(L - d));
          if (!pos && g > 0 && g <= L) {
            const pt = p.getPointAtLength(d);
            pos = new DOMPoint(pt.x, pt.y).matrixTransform(scene.mats[i]);
          }
          g -= L;
        });
        return pos;
      }

      // Antes de imprimir: el llavero se ve en tenue sobre la cama, como en el programa de la impresora
      function showGhost() {
        const s = buildScene();
        s.sweeps.forEach((r) => r.setAttribute('width', 1600));
        s.perimG.style.opacity = 0;
        s.dperimG.style.opacity = 0;
        bedBox.classList.remove('is-running', 'is-done');
        bedBox.classList.add('is-ghost');
      }

      // Línea de tiempo: cada fase dura lo suyo y recibe su avance (0 → 1)
      function play(phases, onEnd) {
        const total = phases.reduce((a, p) => a + p.dur, 0);
        let i = -1;
        let t0 = 0;
        let past = 0;
        let raf = 0;
        const enter = (k, at) => {
          i = k;
          t0 = at;
          if (statusEl.textContent !== phases[k].status) statusEl.textContent = phases[k].status;
        };
        const tick = (now) => {
          if (i < 0) enter(0, now);
          let p = (now - t0) / phases[i].dur;
          while (p >= 1) {
            phases[i].run(1);
            past += phases[i].dur;
            if (i === phases.length - 1) { onEnd(); return; }
            enter(i + 1, t0 + phases[i].dur);
            p = (now - t0) / phases[i].dur;
          }
          phases[i].run(p);
          barEl.style.transform = `scaleX(${((past + p * phases[i].dur) / total).toFixed(4)})`;
          const [l0, l1] = phases[i].layers;
          layerEl.textContent = `Capa ${Math.round(lerp(l0, l1, p))} de ${LAYERS}`;
          raf = requestAnimationFrame(tick);
        };
        statusEl.textContent = phases[0].status;
        barEl.style.transform = 'scaleX(0)';
        layerEl.textContent = `Capa 1 de ${LAYERS}`;
        raf = requestAnimationFrame(tick);
        return { stop() { cancelAnimationFrame(raf); } };
      }

      function runJob() {
        const s = buildScene();
        const { c } = s;
        const name = state.text.trim();
        const same = c.ink.id === c.base.id;
        bedBox.classList.remove('is-ghost', 'is-done');
        bedBox.classList.add('is-running');
        s.sweeps.forEach((r) => r.setAttribute('width', 0));
        s.rings.style.opacity = 0;
        s.shadow.style.opacity = 0;
        let p0 = { x: s.bbB.x, y: s.bbB.y + s.bbB.height / 2 };
        if (s.perims.length) {
          const pt = s.perims[0].getPointAtLength(0);
          p0 = new DOMPoint(pt.x, pt.y).matrixTransform(s.mats[0]);
        }
        const P = s.purgeAt; // donde purga al cambiar de color
        const PARK = s.park;
        const dStart = [s.bbD.x - 4, s.bbD.y + s.bbD.height / 2];
        const textStatus = name ? `Imprimiendo «${name}»…` : 'Imprimiendo el texto…';
        let from = null;
        let from2 = null;
        job = play([
          { dur: 700, status: 'Preparando la impresora…', layers: [1, 1], run(t) { const e = ease(t); placeHead(lerp(PARK[0], p0.x, e), lerp(PARK[1], p0.y, e)); } },
          { dur: 1500, status: `Imprimiendo el contorno en ${c.base.name.toLowerCase()}…`, layers: [1, 3], run(t) { const pos = drawPerims(t); if (pos) placeHead(pos.x, pos.y); } },
          {
            dur: 1500, status: 'Rellenando la base…', layers: [3, 14],
            run(t) {
              const u = Math.min(1, t * 1.25);
              sweep(s.sweeps[0], s.bbB, u);
              sweep(s.sweeps[1], s.bbB, Math.max(0, t * 1.25 - 0.25));
              placeHead(...zig(s.bbB, u, 9));
              s.perimG.style.opacity = t > 0.7 ? (1 - (t - 0.7) / 0.3).toFixed(2) : '';
            },
          },
          {
            dur: 900, status: same ? 'Subiendo de capa…' : `Cambiando a ${c.ink.name.toLowerCase()}…`, layers: [14, 14],
            run(t) {
              if (!from) from = [...s.at];
              if (t < 0.4) { const e = ease(t / 0.4); placeHead(lerp(from[0], P[0], e), lerp(from[1], P[1], e)); return; }
              if (t < 0.65) {
                const k = (t - 0.4) / 0.25;
                placeHead(P[0] + 20 * k, P[1]);
                if (!same) { s.purge.setAttribute('stroke-dashoffset', R1(s.purgeLen * (1 - k))); if (k > 0.4) s.tip.setAttribute('fill', c.ink.hex); }
                return;
              }
              const e = ease((t - 0.65) / 0.35);
              placeHead(lerp(P[0] + 20, dStart[0], e), lerp(P[1], dStart[1], e));
            },
          },
          {
            dur: 1100, status: textStatus, layers: [15, 18],
            run(t) {
              s.dperims.forEach((o) => o.setAttribute('stroke-dashoffset', R1(o.dataset.dash * (1 - t))));
              placeHead(...zig(s.bbD, t, 5));
            },
          },
          {
            dur: 1000, status: textStatus, layers: [18, 20],
            run(t) {
              sweep(s.sweeps[2], s.bbD, t);
              placeHead(...zig(s.bbD, t, 8));
              s.dperimG.style.opacity = t > 0.6 ? (1 - (t - 0.6) / 0.4).toFixed(2) : '';
            },
          },
          {
            dur: 700, status: 'Poniendo la anilla…', layers: [20, 20],
            run(t) {
              const e = ease(t);
              if (!from2) from2 = [...s.at];
              placeHead(lerp(from2[0], PARK[0], e), lerp(from2[1], PARK[1], e));
              s.rings.style.opacity = e.toFixed(3);
              s.rings.setAttribute('transform', `translate(0 ${R1(-20 * (1 - e))})`);
              s.shadow.style.opacity = (0.18 * e).toFixed(3);
              s.purge.style.opacity = (1 - e).toFixed(3);
            },
          },
        ], finish);
      }

      // Estado final (también al pulsar «Saltar» o con «reducir movimiento»)
      function finish() {
        if (job) { job.stop(); job = null; }
        const s = scene || buildScene();
        s.sweeps.forEach((r) => r.setAttribute('width', 1600));
        s.perimG.style.opacity = 0;
        s.dperimG.style.opacity = 0;
        s.rings.style.opacity = '';
        s.rings.removeAttribute('transform');
        s.shadow.style.opacity = '';
        s.purge.style.opacity = 0;
        s.tip.setAttribute('fill', s.c.ink.hex);
        placeHead(...s.park);
        bedBox.classList.remove('is-running', 'is-ghost');
        bedBox.classList.add('is-done');
        statusEl.textContent = '¡Listo!';
        barEl.style.transform = 'scaleX(1)';
        layerEl.textContent = `Capa ${LAYERS} de ${LAYERS}`;
        const name = state.text.trim();
        doneTitle.textContent = /^\p{L}[\p{L} '.-]*$/u.test(name) ? `¡Listo, ${name}!` : '¡Ya está impreso!';
        toast.textContent = '';
        showStep('done');
        doneTitle.focus({ preventScroll: true });
      }

      /* ---------- Imagen para compartir (historia de 1080 × 1920) ---------- */
      const FONT_STACK = getComputedStyle(document.body).fontFamily;
      const svgImage = (markup) => new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
      });
      const symbolSvg = (id, w, color) => {
        const sym = document.getElementById(id);
        const vb = sym.getAttribute('viewBox');
        const [, , vw, vh] = vb.split(/[\s,]+/).map(Number);
        const h = (w * vh) / vw;
        return { w, h, markup: `<svg xmlns="${NS}" viewBox="${vb}" width="${w}" height="${R1(h)}" style="color:${color}">${sym.innerHTML}</svg>` };
      };
      // El llavero recortado a su silueta (con margen para el grosor de la anilla y el difuminado de la sombra),
      // al mayor tamaño que quepa en una caja de bw × bh
      function keychainSvg(bw, bh) {
        const kb = svg.getBBox();
        const pad = 34;
        const vb = kb.width ? [kb.x - pad, kb.y - pad, kb.width + pad * 2, kb.height + pad * 2] : [-30, -40, 460, 490];
        const k = Math.min(bw / vb[2], bh / vb[3]);
        const w = Math.round(vb[2] * k);
        const h = Math.round(vb[3] * k);
        const el = svg.cloneNode(true);
        ['id', 'class', 'role', 'aria-label', 'style'].forEach((a) => el.removeAttribute(a));
        el.setAttribute('viewBox', vb.map(R1).join(' '));
        el.setAttribute('width', w);
        el.setAttribute('height', h);
        return { w, h, markup: new XMLSerializer().serializeToString(el) };
      }
      const roundRect = (x, X, Y, w, h, r) => {
        x.beginPath();
        x.moveTo(X + r, Y);
        x.arcTo(X + w, Y, X + w, Y + h, r);
        x.arcTo(X + w, Y + h, X, Y + h, r);
        x.arcTo(X, Y + h, X, Y, r);
        x.arcTo(X, Y, X + w, Y, r);
        x.closePath();
      };
      async function makeShareImage() {
        const W = 1080;
        const H = 1920;
        const cv = document.createElement('canvas');
        cv.width = W;
        cv.height = H;
        const x = cv.getContext('2d');
        x.fillStyle = '#000';
        x.fillRect(0, 0, W, H);
        const glow = (gx, gy, r, col) => {
          const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
          g.addColorStop(0, col);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          x.fillStyle = g;
          x.fillRect(gx - r, gy - r, r * 2, r * 2);
        };
        glow(540, 960, 660, 'rgba(47,140,255,.40)');
        glow(70, 1300, 540, 'rgba(255,95,58,.32)');
        glow(1010, 1150, 540, 'rgba(139,92,246,.36)');

        const mark = symbolSvg('logo-mark', 70, '#fff');
        const word = symbolSvg('logo-word', 182, '#fff');
        const key = keychainSvg(760, 740);
        const [mImg, wImg, kImg] = await Promise.all([svgImage(mark.markup), svgImage(word.markup), svgImage(key.markup)]);

        const font = (weight, px) => `${weight} ${px}px ${FONT_STACK}`;
        const spacing = (v) => { if ('letterSpacing' in x) x.letterSpacing = v; };
        const brand = (x0, x1) => {
          const g = x.createLinearGradient(x0, 0, x1, 0);
          [[0, '#ff5f3a'], [0.26, '#ffae34'], [0.52, '#3ccf78'], [0.76, '#2f8cff'], [1, '#8b5cf6']].forEach(([o, col]) => g.addColorStop(o, col));
          return g;
        };
        const centered = (str, y, fill) => { const w = x.measureText(str).width; x.fillStyle = fill(540 - w / 2, 540 + w / 2); x.fillText(str, 540 - w / 2, y); };
        x.textBaseline = 'alphabetic';
        x.textAlign = 'left';

        // Logo
        const lx = (W - (mark.w + 18 + word.w)) / 2;
        x.drawImage(mImg, lx, 224 - mark.h / 2, mark.w, mark.h);
        x.drawImage(wImg, lx + mark.w + 18, 224 - word.h / 2, word.w, word.h);

        // «Recién impreso» · «Mi llavero.»
        x.font = font(700, 40);
        spacing('-0.5px');
        centered('Recién impreso', 344, brand);
        x.font = font(700, 132);
        spacing('-5px');
        const a = 'Mi ';
        const b = 'llavero.';
        const wa = x.measureText(a).width;
        const wb = x.measureText(b).width;
        const tx = 540 - (wa + wb) / 2;
        x.fillStyle = '#f5f5f7';
        x.fillText(a, tx, 478);
        x.fillStyle = brand(tx + wa, tx + wa + wb);
        x.fillText(b, tx + wa, 478);

        // Tarjeta clara con el llavero (así se ve aunque sea negro)
        const cy0 = 540;
        const ch = 880;
        roundRect(x, 90, cy0, 900, ch, 60);
        const cg = x.createRadialGradient(540, cy0 + ch * 0.22, 0, 540, cy0 + ch * 0.22, ch * 1.05);
        cg.addColorStop(0, '#ffffff');
        cg.addColorStop(0.55, '#f5f5f7');
        cg.addColorStop(1, '#e3e3e8');
        x.fillStyle = cg;
        x.fill();
        x.drawImage(kImg, Math.round(540 - key.w / 2), Math.round(cy0 + (ch - key.h) / 2), key.w, key.h);

        // «¿Y el tuyo?» · obeket.com ↗
        x.font = font(700, 66);
        spacing('-2px');
        centered('¿Y el tuyo?', 1532, () => '#f5f5f7');
        x.font = font(600, 46);
        spacing('-1px');
        const label = 'obeket.com';
        const lw = x.measureText(label).width;
        const pw = lw + 124;
        const ph = 98;
        const px0 = 540 - pw / 2;
        const py0 = 1572;
        roundRect(x, px0, py0, pw, ph, ph / 2);
        x.fillStyle = '#fff';
        x.fill();
        x.fillStyle = '#000';
        x.fillText(label, px0 + 44, py0 + ph / 2 + 16);
        const ax = px0 + 44 + lw + 18;
        const ay = py0 + ph / 2;
        x.strokeStyle = '#000';
        x.lineWidth = 5.5;
        x.lineCap = 'round';
        x.lineJoin = 'round';
        x.beginPath();
        x.moveTo(ax, ay + 11);
        x.lineTo(ax + 22, ay - 11);
        x.moveTo(ax + 5, ay - 11);
        x.lineTo(ax + 22, ay - 11);
        x.lineTo(ax + 22, ay + 6);
        x.stroke();
        x.font = font(500, 34);
        spacing('-0.3px');
        centered('Escribe tu nombre y míralo imprimirse', 1736, () => '#a1a1a6');

        return new Promise((resolve) => cv.toBlob((blob) => resolve(blob ? new File([blob], 'mi-llavero-obeket.png', { type: 'image/png' }) : null), 'image/png'));
      }

      function saveFile(file) {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        toast.textContent = 'Imagen guardada. Súbela a tu historia y menciona a @obeket.co.';
      }
      async function shareIt() {
        if (!shareFile && sharing) await sharing;
        if (!shareFile) { toast.textContent = 'No se ha podido preparar la imagen. Prueba otra vez.'; return; }
        const files = [shareFile];
        if (navigator.canShare && navigator.canShare({ files })) {
          try {
            await navigator.share({ files, title: 'Mi llavero Obeket' });
            toast.textContent = '¡Gracias! Si lo subes a tu historia, menciona a @obeket.co para entrar en el sorteo.';
          } catch (err) {
            if (!err || err.name !== 'AbortError') saveFile(shareFile);
          }
        } else saveFile(shareFile);
      }

      /* ---------- Abrir, cerrar y pasos ---------- */
      function setText(v) {
        state.text = v.slice(0, 12);
        textInput.value = state.text;
        render();
      }
      function toAsk(clear) {
        if (job) { job.stop(); job = null; }
        if (clear === true || state.text.trim() === DEFAULT_TEXT) setText('');
        nameIn.value = state.text;
        field.classList.remove('is-error');
        hint.textContent = hintText;
        toast.textContent = '';
        showStep('ask');
        showGhost();
        if (fineMQ.matches || clear === true) nameIn.focus({ preventScroll: true });
      }
      function openPrinter() {
        if (pr.open) return;
        clearTimeout(closeT);
        backTo = document.activeElement;
        if (typeof pr.showModal === 'function') pr.showModal(); else pr.setAttribute('open', '');
        document.documentElement.classList.add('is-locked');
        toAsk();
        requestAnimationFrame(() => requestAnimationFrame(() => pr.classList.add('is-open')));
      }
      function closePrinter(navigating) {
        if (!pr.open || !pr.classList.contains('is-open')) return;
        if (job) { job.stop(); job = null; }
        pr.classList.remove('is-open');
        clearTimeout(closeT);
        closeT = setTimeout(() => { if (pr.open) pr.close(); }, reduceMotion.matches ? 0 : 320);
        if (navigating !== true && location.hash === '#imprime') history.replaceState(null, '', '#crea');
      }
      pr.addEventListener('cancel', (e) => { e.preventDefault(); closePrinter(); });
      pr.addEventListener('click', (e) => { if (e.target === pr || e.target.closest('[data-close]')) closePrinter(); });
      pr.addEventListener('close', () => {
        document.documentElement.classList.remove('is-locked');
        bedBox.classList.remove('is-running');
        if (backTo && document.contains(backTo)) backTo.focus({ preventScroll: true });
      });

      nameIn.addEventListener('input', () => {
        setText(nameIn.value);
        field.classList.remove('is-error');
        hint.textContent = hintText;
        cancelAnimationFrame(ghostRaf);
        ghostRaf = requestAnimationFrame(showGhost);
      });
      askForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!nameIn.value.trim()) {
          field.classList.remove('is-error');
          void field.offsetWidth;
          field.classList.add('is-error');
          hint.textContent = 'Escribe un nombre o un texto corto para imprimirlo.';
          nameIn.focus();
          return;
        }
        nameIn.blur(); // en el móvil se cierra el teclado para ver la impresión
        showStep('run');
        shareFile = null;
        sharing = makeShareImage().then((f) => { shareFile = f; }).catch(() => { shareFile = null; });
        if (reduceMotion.matches) { buildScene(); finish(); } else runJob();
      });
      $('[data-skip]', pr).addEventListener('click', finish);
      $('[data-again]', pr).addEventListener('click', () => toAsk(true));
      $('[data-edit]', pr).addEventListener('click', () => {
        closePrinter();
        setTimeout(() => {
          const sticky = window.matchMedia('(max-width: 834px)').matches ? stage.offsetHeight : 0;
          scrollToY(Math.max(0, form.getBoundingClientRect().top + window.scrollY - nav.offsetHeight - sticky - 16), true);
        }, reduceMotion.matches ? 20 : 340);
      });
      $('[data-order]', pr).addEventListener('click', () => openWA(orderMessage('Hola Obeket 👋 Quiero este llavero (lo he hecho con «Imprime tu nombre»):')));
      $('[data-share]', pr).addEventListener('click', shareIt);
      $$('[data-printer]').forEach((b) => b.addEventListener('click', openPrinter));
      printer.open = openPrinter;
      printer.close = closePrinter;
    }
  }

  /* ==========================================================================
     Formularios que se envían por WhatsApp
     ========================================================================== */
  const fmtDate = (v) => {
    if (!v) return '';
    const [y, m, d] = v.split('-');
    return `${d}/${m}/${y}`;
  };

  const bizForm = $('#bizForm');
  if (bizForm) {
    bizForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!bizForm.reportValidity()) return;
      const f = new FormData(bizForm);
      const lines = [
        'Hola Obeket 👋 Os escribo por un pedido para empresa:',
        `• Nombre: ${f.get('nombre')}`,
        `• Empresa: ${f.get('empresa')}`,
        `• Producto: ${f.get('producto')}`,
        `• Cantidad aproximada: ${f.get('cantidad')}`,
        f.get('fecha') ? `• Fecha deseada: ${fmtDate(f.get('fecha'))}` : null,
        `• Logo: ${f.get('logo')}`,
        f.get('mensaje') ? `• Detalles: ${f.get('mensaje')}` : null,
        '¿Me podéis preparar un presupuesto? ¡Gracias!',
      ].filter(Boolean);
      openWA(lines.join('\n'));
    });
  }

  const quickForm = $('#quickForm');
  if (quickForm) {
    quickForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!quickForm.reportValidity()) return;
      const f = new FormData(quickForm);
      const tipo = f.get('tipo');
      const lines = [
        `Hola Obeket 👋 Soy ${f.get('nombre')}.`,
        tipo ? `Me interesa: ${tipo}.` : null,
        f.get('mensaje') ? `${f.get('mensaje')}` : null,
      ].filter(Boolean);
      openWA(lines.join('\n'));
    });
  }

  /* ==========================================================================
     Botón flotante de WhatsApp
     ========================================================================== */
  const fab = $('.wa-fab');
  const contact = $('#contacto');
  // El configurador ya tiene su botón de WhatsApp: ahí no se tapa nada
  const cfgStage = $('.cfg__stage');
  const cfgForm = $('#cfgForm');
  // En el móvil, el botón se aparta al bajar y vuelve al subir o al parar un momento
  const fabMQ = window.matchMedia('(max-width: 834px)');
  let fabLastY = window.scrollY;
  let fabAway = false;
  let fabIdle = 0;
  if (fab) {
    tasks.push({
      read() {
        const vh = window.innerHeight;
        const c = contact && !contact.hidden ? contact.getBoundingClientRect() : null;
        const a = cfgStage ? cfgStage.getBoundingClientRect() : null;
        const b = cfgForm ? cfgForm.getBoundingClientRect() : null; // apartado oculto = todo a 0
        return {
          y: window.scrollY,
          nearContact: c ? c.top < vh * 0.75 : false,
          onCfg: a && b && b.height ? a.top < vh * 0.85 && b.bottom > vh * 0.25 : false,
        };
      },
      write({ y, nearContact, onCfg }) {
        const dy = y - fabLastY;
        if (!fabMQ.matches) { fabAway = false; fabLastY = y; }
        else if (Math.abs(dy) > 6) {
          fabLastY = y;
          fabAway = dy > 0;
          clearTimeout(fabIdle);
          if (fabAway) fabIdle = setTimeout(() => { fabAway = false; requestFrame(); }, 900);
        }
        const shown = currentView !== 'inicio' || y > window.innerHeight * 0.7;
        fab.classList.toggle('is-visible', shown && !nearContact && !onCfg && !fabAway);
      },
    });
  }

  /* ---------- Varios ---------- */
  const year = $('#year');
  if (year) year.textContent = new Date().getFullYear();

  /* ==========================================================================
     Calendario de adviento (#adviento): una ventana por día del 1 al 24 de
     diciembre. Cada visitante lleva su propio calendario en su navegador
     (localStorage), sin registrarse; la fecha se toma del servidor, no del móvil.
     Publicado (ADVENT_LIVE = true): sale en Navidad, del 15 de noviembre al 7 de enero.
     Con false se oculta, y solo se ve fuera de obeket.com con ?adviento=1 (vista
     previa en el PC o en la red local). Fuera de obeket.com se puede probar cualquier
     día con &fecha=2026-12-07. Para otro año, cambia YEAR y las recompensas (DAYS).
     Las recompensas están explicadas en calendario-adviento.md.
     ========================================================================== */
  const ADVENT_LIVE = true;
  const VOTO_DIA9 = 'estrella'; // diseño ganador de la votación del día 5: 'estrella', 'campana' o 'calcetin'
  {
    const isProd = /(^|\.)obeket\.com$|\.vercel\.app$/.test(location.hostname);
    const qs = new URLSearchParams(location.search);
    const on = document.documentElement.classList.contains('xmas') && (ADVENT_LIVE || (!isProd && qs.has('adviento')));
    const advEls = $$('[data-advent]');
    if (!on) advEls.forEach((n) => n.remove());
    else {
      document.documentElement.classList.add('advent-on');
      advEls.forEach((n) => n.removeAttribute('hidden'));
      initAdvent(isProd ? null : qs.get('fecha'));
    }
  }

  function initAdvent(override) {
    const root = $('#adviento');
    const dlg = $('#advDlg');
    if (!root || !dlg) return;
    const house = $('[data-adv-house]', root);
    const art = $('.adv-house__art', house);
    const statusEl = $('[data-adv-status]', root);
    const starsBox = $('.adv-stars__n', root);
    const starsEl = $('[data-adv-stars]', root);
    const fillEl = $('[data-adv-fill]', root);
    const nextEl = $('[data-adv-next]', root);
    const goalsEl = $('[data-adv-goals]', root);
    const toastEl = $('[data-adv-toast]', root);
    const dIcon = $('[data-dlg-icon]', dlg);
    const dKick = $('[data-dlg-kicker]', dlg);
    const dTitle = $('[data-dlg-title]', dlg);
    const dBody = $('[data-dlg-body]', dlg);
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const svgEl = (t, a = {}) => { const n = document.createElementNS(SVG_NS, t); Object.entries(a).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
    const icon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"/></svg>`;
    const pad = (n) => String(n).padStart(2, '0');
    const YEAR = 2026;
    const KEY = `obk-adviento-${YEAR}`;
    const IG = 'https://www.instagram.com/obeket.co/';
    const PEDIDO_MIN = '15 €'; // los premios se canjean con un pedido desde este importe (uno por cada PEDIDO_MIN de compra)

    /* ---------- Las 24 ventanas ---------- */
    const DESIGN_TEXT = 'Un diseño exclusivo con el nombre que quieras. Solo se puede pedir hoy.';
    const DAYS = [
      { t: 'premio', act: 'scratch', ic: 'ticket', title: 'Rasca y gana', text: 'Rasca la tarjeta y descubre tu descuento para tu pedido: del 5 al 20 %.' },
      { t: 'diseno', act: 'design', shape: 'reno', title: 'Llavero Reno', text: DESIGN_TEXT },
      { t: 'dorada', act: 'wa', title: 'Puerta dorada', prize: 'bola de Navidad con nombre y llavero a juego', text: 'Bola de Navidad con nombre y llavero a juego para los 3 primeros que lo pidan por WhatsApp.' },
      { t: 'premio', act: 'wa', title: 'Multicolor gratis', text: 'Hasta 4 colores en tu pieza al precio de uno.' },
      { t: 'juego', act: 'ig', stars: 2, title: 'Vota el próximo diseño', text: 'Elige en nuestra historia de Instagram el diseño exclusivo del día 9: estrella, campana o calcetín.' },
      { t: 'diseno', act: 'design', shape: 'copo', title: 'Llavero Copo de nieve', text: DESIGN_TEXT },
      { t: 'premio', act: 'wa', title: 'Etiqueta de regalo 3D', text: 'Una etiqueta impresa en 3D con el nombre de quien recibe tu regalo.' },
      { t: 'premio', act: 'wa', title: 'Pack familia', text: '4 bolas de Navidad con nombre al precio de 3.' },
      { t: 'diseno', act: 'design', shape: VOTO_DIA9, title: 'El diseño ganador', text: 'El llavero que elegisteis en la votación del día 5, con el nombre que quieras. Solo se puede pedir hoy.' },
      {
        t: 'juego', act: 'quiz', stars: 2, title: '¿Cuántas capas?', text: 'Adivina cuántas capas tiene un llavero.',
        quiz: [{ q: 'Un llavero de 4 mm de grosor se imprime en capas de 0,2 mm. ¿Cuántas capas tiene?', opts: ['8', '20', '50'], ok: 1, why: '4 ÷ 0,2 = 20 capas. Con las capas de 0,08 mm que usamos para el máximo detalle, serían 50.' }],
      },
      { t: 'premio', act: 'wa', title: 'Pase prioritario', text: 'Tu pedido se imprime antes que los demás.' },
      { t: 'dorada', act: 'wa', title: 'Puerta dorada', prize: 'pack de 4 bolas con los nombres de mi familia', text: 'Pack de 4 bolas de Navidad con los nombres de tu familia para los 3 primeros que lo pidan.' },
      { t: 'comodin', act: 'comodin', stars: 2, title: 'Comodín', text: 'Hoy ganas tu estrella y recuperas la de un día que te perdiste.' },
      { t: 'diseno', act: 'design', shape: 'gorro', title: 'Llavero Gorro de Papá Noel', text: DESIGN_TEXT },
      { t: 'premio', act: 'wa', title: 'Tamaño XL', text: 'Tu llavero en tamaño grande al precio del normal.' },
      { t: 'juego', act: 'printer', stars: 2, title: 'Comparte tu llavero', text: 'Imprime tu nombre aquí en la web y súbelo a tu historia mencionando a @obeket.co.' },
      { t: 'diseno', act: 'design', shape: 'muneco', title: 'Llavero Muñeco de nieve', text: DESIGN_TEXT },
      { t: 'dorada', act: 'wa', title: 'Puerta dorada', prize: 'llavero XL multicolor y bola de Navidad con nombre', text: 'Llavero XL multicolor y bola de Navidad con nombre para los 3 primeros que lo pidan.' },
      { t: 'premio', act: 'wa', title: '2×1 en llaveros', text: 'Dos llaveros con nombre al precio de uno: uno para ti y otro para regalar.' },
      {
        t: 'juego', act: 'quiz', stars: 2, title: 'Trivial de Obeket', text: 'Tres preguntas sobre cómo imprimimos.',
        quiz: [
          { q: '¿Cuántos colores podemos combinar en una misma pieza?', opts: ['2', '4', '8'], ok: 1, why: 'Hasta 4, gracias al sistema AMS de nuestra impresora.' },
          { q: '¿Con qué impresora trabajamos?', opts: ['Bambu Lab P1S', 'Una impresora de tinta', 'Una fresadora'], ok: 0, why: 'Una Bambu Lab P1S: cerrada, rápida y muy precisa.' },
          { q: '¿Qué altura de capa usamos para el máximo detalle?', opts: ['0,08 mm', '1 mm', '5 mm'], ok: 0, why: '0,08 mm: casi tan fino como un pelo.' },
        ],
      },
      { t: 'premio', act: 'wa', title: 'Envoltorio de regalo', text: 'Te lo damos envuelto y listo para regalar, gratis.' },
      { t: 'especial', act: 'wa', title: 'El Gordo de Obeket', text: 'Sorteamos un pack de Navidad (4 bolas con nombre y 2 llaveros) entre quienes abran hoy esta ventana.' },
      { t: 'diseno', act: 'design', shape: 'arbol', title: 'Llavero Árbol de Navidad', text: 'Un diseño exclusivo para Reyes, con el nombre que quieras. Solo se puede pedir hoy.' },
      { t: 'final', act: 'final', title: 'Gran sorteo de Navidad', text: 'Sorteamos una figura personalizada entre quienes tengan 20 estrellas o más.' },
    ];
    const ICONS = { premio: 'gift', diseno: 'tag', dorada: 'crown', juego: 'star', comodin: 'key', especial: 'clover', final: 'gift' };
    const KICKER = { premio: 'Premio', diseno: 'Diseño exclusivo', dorada: 'Puerta dorada', juego: 'Juego · 2 estrellas', comodin: 'Comodín · 2 estrellas', especial: 'Sorteo especial', final: 'Nochebuena' };
    const GOALS = [
      { n: 5, title: 'Texto por detrás gratis' },
      { n: 10, title: 'Llavero personalizado gratis' },
      { n: 15, title: 'Bola de Navidad con nombre gratis' },
      { n: 20, title: 'Gran sorteo del día 24' },
    ];
    // Dónde va cada ventana en la casita (coordenadas del dibujo de 600 × 800)
    const LAYOUT = [
      [22, 266, 194, 68, 68, 'round'],
      [9, 185, 284, 50, 54], [1, 275, 284, 50, 54], [16, 365, 284, 50, 54],
      [13, 100, 384], [5, 184, 384], [20, 268, 384], [2, 352, 384], [11, 436, 384],
      [7, 100, 468], [18, 184, 468], [4, 268, 468], [14, 352, 468], [23, 436, 468],
      [15, 100, 552], [10, 184, 552], [21, 268, 552], [6, 352, 552], [17, 436, 552],
      [19, 100, 640], [12, 184, 640], [8, 352, 640], [3, 436, 640],
      [24, 256, 628, 88, 100, 'door'],
    ];

    /* ---------- Lo que guarda el navegador ---------- */
    let st = {};
    try { st = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { st = {}; }
    st.open = st.open || {};
    st.quiz = st.quiz || {};
    if (!st.id) {
      const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      const r = new Uint32Array(4);
      window.crypto.getRandomValues(r);
      st.id = Array.from(r, (n) => A[n % A.length]).join('');
    }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* modo privado: funciona, pero no se recuerda */ } };
    save();
    const starsOf = (d) => DAYS[d - 1].stars || 1;
    const total = () => Object.keys(st.open).reduce((s, d) => s + starsOf(+d), 0);
    const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
    // Rasca y gana: 5 % la mitad de las veces, 10 % (30 %), 15 % (15 %) y 20 % (5 %). Siempre el mismo en cada móvil.
    const scratchValue = () => { const r = hash(`${st.id}-rasca-${YEAR}`); return r < 0.5 ? 5 : r < 0.8 ? 10 : r < 0.95 ? 15 : 20; };
    const goalMsg = (g) => `Hola Obeket 🎄 ¡He llegado a ${g.n} estrellas en el calendario de adviento! Quiero mi premio: ${g.title.toLowerCase()}. Mi código: OBK-E${g.n}-${st.id}`;

    /* ---------- Qué día es (hora de España, del servidor) ---------- */
    let phase = 'antes';
    let today = 0;
    let left = 0;
    const isoDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
    async function fetchToday() {
      if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) return override;
      let t = Date.now();
      try {
        const r = await fetch(location.pathname || '/', { method: 'HEAD', cache: 'no-store' });
        const h = Date.parse(r.headers.get('date') || '');
        if (!Number.isNaN(h)) t = h;
      } catch (e) { /* sin conexión: se usa la hora del dispositivo */ }
      return isoDay(t);
    }
    function setDate(d) {
      const start = `${YEAR}-12-01`;
      if (d < start) { phase = 'antes'; left = Math.round((Date.parse(`${start}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 864e5); } else if (d <= `${YEAR}-12-24`) { phase = 'activo'; today = +d.slice(8, 10); } else phase = 'fin';
    }
    function stateOf(d) {
      if (phase === 'antes') return 'locked';
      const opened = !!st.open[d];
      if (phase === 'fin' || d < today) return opened ? 'opened' : 'missed';
      if (d === today) return opened ? 'opened' : 'today';
      return 'locked';
    }

    /* ---------- La casita: luces bajo el tejado, árboles y ventanas ---------- */
    const BULBS = ['#e8333d', '#f2b52c', '#2fa35f', '#f0623a'];
    const defs = $('defs', art);
    BULBS.forEach((c, i) => {
      const g = svgEl('radialGradient', { id: `adv-glow-${i}` });
      g.append(svgEl('stop', { offset: 0, 'stop-color': c, 'stop-opacity': 0.7 }), svgEl('stop', { offset: 1, 'stop-color': c, 'stop-opacity': 0 }));
      defs.append(g);
    });
    const lightsG = $('#adv-lights', art);
    let bk = 0;
    [[78, 372, 300, 146], [300, 146, 522, 372]].forEach(([x0, y0, x1, y1], side) => {
      lightsG.append(svgEl('path', { d: `M${x0} ${y0}L${x1} ${y1}`, stroke: 'rgba(40, 24, 16, .6)', 'stroke-width': 1.6 }));
      for (let i = side ? 1 : 0; i <= 10; i++) {
        const x = x0 + ((x1 - x0) * i) / 10;
        const y = y0 + ((y1 - y0) * i) / 10;
        const c = bk % BULBS.length;
        const g = svgEl('g', { class: 'xm-bulb', style: `--d:${(0.2 + bk * 0.06).toFixed(2)}s;--t:${(2.2 + ((bk * 7) % 13) / 10).toFixed(1)}s` });
        g.append(
          svgEl('circle', { cx: x, cy: y + 12, r: 14, fill: `url(#adv-glow-${c})` }),
          svgEl('rect', { x: x - 2.2, y: y + 1, width: 4.4, height: 4, rx: 1, fill: '#8d8d8d' }),
          svgEl('ellipse', { cx: x, cy: y + 11, rx: 4.6, ry: 6.6, fill: BULBS[c] }),
        );
        lightsG.append(g);
        bk += 1;
      }
    });
    const treesG = $('#adv-trees', art);
    [[22, 762, 196, '#1d5c3a'], [70, 770, 112, '#24704a'], [578, 764, 170, '#185033'], [532, 772, 100, '#2b7d52']].forEach(([x, b, h, fill]) => {
      const w = h * 0.64;
      const t = b - h;
      treesG.append(
        svgEl('ellipse', { cx: x, cy: b + h * 0.015, rx: h * 0.3, ry: h * 0.04, fill: '#000', opacity: 0.09 }),
        svgEl('rect', { x: x - h * 0.045, y: b - h * 0.13, width: h * 0.09, height: h * 0.15, fill: '#6b4a2f' }),
        svgEl('path', { d: `M${x} ${t}L${x + w * 0.3} ${t + h * 0.32}H${x + w * 0.16}L${x + w * 0.42} ${t + h * 0.6}H${x + w * 0.26}L${x + w * 0.5} ${t + h * 0.88}H${x - w * 0.5}L${x - w * 0.26} ${t + h * 0.6}H${x - w * 0.42}L${x - w * 0.16} ${t + h * 0.32}H${x - w * 0.3}Z`, fill }),
        svgEl('path', { d: `M${x} ${t}L${x + w * 0.13} ${t + h * 0.14}Q${x} ${t + h * 0.19} ${x - w * 0.13} ${t + h * 0.14}Z`, fill: '#fbf8f2' }),
      );
    });
    const WREATH = '<svg class="aw__wreath" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="19" r="11" fill="none" stroke="#1f6e43" stroke-width="7"/><circle cx="20" cy="19" r="11" fill="none" stroke="#3a9a62" stroke-width="2.4" stroke-dasharray="2 3"/><circle cx="12.5" cy="12" r="1.9" fill="#e8333d"/><circle cx="28" cy="14" r="1.9" fill="#e8333d"/><circle cx="26" cy="27" r="1.9" fill="#e8333d"/><path d="M14 30c-4-3-7-1-6 2s5 1 6-1zM26 30c4-3 7-1 6 2s-5 1-6-1z" fill="#d42a32"/><circle cx="20" cy="30" r="2.6" fill="#d42a32"/></svg>';
    const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
    const wins = new Map();
    LAYOUT.forEach(([d, x, y, w = 64, h = 66, kind = 'win']) => {
      const info = DAYS[d - 1];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `aw aw--${kind}${w < 60 ? ' aw--sm' : ''}`;
      b.dataset.day = d;
      b.style.cssText = `left:${pct(x, 600)};top:${pct(y, 800)};width:${pct(w, 600)};height:${pct(h, 800)}`;
      const cover = kind === 'door' ? `<span class="aw__door">${WREATH}</span>` : '<span class="aw__sh aw__sh--l"></span><span class="aw__sh aw__sh--r"></span>';
      // Abierta o perdida: dentro se ve el icono de lo que traía y, debajo, su número
      b.innerHTML = `<span class="aw__frame"><span class="aw__in">${icon(info.ic || ICONS[info.t])}<b class="aw__day" aria-hidden="true">${d}</b></span>${cover}</span><span class="aw__num">${d}</span><span class="aw__tag">Hoy</span>`;
      b.addEventListener('click', () => onWindow(d, b));
      house.append(b);
      wins.set(d, b);
    });

    /* ---------- Pintar el estado ---------- */
    const LABEL = {
      today: (d) => `Día ${d}: hoy. Ábrela.`,
      opened: (d, i) => `Día ${d}: abierta. ${i.title}.`,
      missed: (d, i) => `Día ${d}: te la perdiste. Era: ${i.title}.`,
      locked: (d) => `Día ${d}: se abre el ${d} de diciembre.`,
    };
    function statusText() {
      if (phase === 'antes') return left <= 1 ? 'Mañana se abre la primera ventana' : `Se abre el 1 de diciembre · faltan ${left} días`;
      if (phase === 'fin') return 'El calendario ha terminado. Tus premios valen hasta el 6 de enero';
      if (st.open[today]) return today === 24 ? '¡Feliz Navidad! Ya has abierto la última' : `Ya has abierto la ventana ${today}. Vuelve mañana`;
      return today === 24 ? 'Hoy se abre la puerta grande' : `Hoy toca la ventana ${today}`;
    }
    // Aviso de la portada: [texto largo, texto corto para el móvil]
    function promoText() {
      if (phase === 'antes') return ['Calendario de adviento con premios · Se abre el 1 de diciembre', 'Calendario de adviento con premios'];
      if (phase === 'fin') return ['Calendario de adviento · Tus premios valen hasta el 6 de enero', 'Tus premios, hasta el 6 de enero'];
      if (st.open[today]) return today === 24 ? ['Calendario de adviento · ¡Feliz Navidad!', 'Calendario · ¡Feliz Navidad!'] : [`Calendario de adviento · Mañana, la ventana ${today + 1}`, `Calendario: mañana, la ventana ${today + 1}`];
      return today === 24 ? ['Calendario de adviento · Hoy se abre la puerta grande', 'Calendario: hoy, la puerta grande'] : [`Calendario de adviento · Hoy toca la ventana ${today}`, `Calendario: hoy toca la ventana ${today}`];
    }
    const promoEl = $('[data-adv-promo]');
    const promoShortEl = $('[data-adv-promo-short]');
    function goalItem(g, n) {
      const li = document.createElement('li');
      const done = n >= g.n;
      li.className = done ? 'is-done' : '';
      li.innerHTML = `<b>${icon('star')}${g.n}</b><span>${g.title}</span>`;
      if (done && g.n < 20 && phase !== 'antes') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Reclamar';
        btn.addEventListener('click', () => openWA(goalMsg(g)));
        li.append(btn);
      } else if (done) li.insertAdjacentHTML('beforeend', '<em>Dentro</em>');
      return li;
    }
    function paint() {
      wins.forEach((b, d) => {
        const s = stateOf(d);
        const info = DAYS[d - 1];
        const shown = s === 'opened' || s === 'missed';
        b.classList.toggle('is-open', shown);
        b.classList.toggle('is-missed', s === 'missed');
        b.classList.toggle('is-today', s === 'today');
        b.classList.toggle('is-locked', s === 'locked');
        b.classList.toggle('is-gold', info.t === 'dorada' && shown);
        b.setAttribute('aria-label', LABEL[s](d, info));
        if (s === 'locked') b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      });
      const n = total();
      starsEl.textContent = n;
      fillEl.style.transform = `scaleX(${Math.min(1, n / 20)})`;
      const next = GOALS.find((g) => n < g.n);
      nextEl.textContent = next ? `Siguiente premio a las ${next.n}` : 'Ya participas en el gran sorteo';
      goalsEl.replaceChildren(...GOALS.map((g) => goalItem(g, n)));
      statusEl.textContent = statusText();
      if (promoEl) [promoEl.textContent, promoShortEl.textContent] = promoText();
    }

    /* ---------- Avisos y estrella que vuela al contador ---------- */
    let toastT = 0;
    const toast = (msg) => { toastEl.textContent = msg; toastEl.classList.add('is-on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('is-on'), 2600); };
    function flyStar(from, n) {
      if (reduceMotion.matches || !starsBox.getClientRects().length) return;
      const a = from.getBoundingClientRect();
      const b = starsBox.getBoundingClientRect();
      for (let i = 0; i < n; i++) {
        const s = document.createElement('span');
        s.className = 'adv-fly';
        s.innerHTML = icon('star');
        s.style.left = `${a.left + a.width / 2}px`;
        s.style.top = `${a.top + a.height / 2}px`;
        document.body.append(s);
        const dx = b.left + 20 - (a.left + a.width / 2);
        const dy = b.top + b.height / 2 - (a.top + a.height / 2);
        const anim = s.animate([
          { transform: 'translate(0, 0) scale(.3)', opacity: 0 },
          { transform: 'translate(0, -36px) scale(1.25)', opacity: 1, offset: 0.25 },
          { transform: `translate(${dx}px, ${dy}px) scale(.6)`, opacity: 0.9 },
        ], { duration: 950, delay: i * 170, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' });
        anim.onfinish = () => { s.remove(); starsBox.classList.remove('is-bump'); void starsBox.offsetWidth; starsBox.classList.add('is-bump'); };
      }
    }

    /* ---------- Ventana del regalo ---------- */
    let dlgBack = null;
    let dlgT = 0;
    function showDlg() {
      clearTimeout(dlgT);
      if (!dlg.open) {
        dlgBack = document.activeElement;
        if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
        document.documentElement.classList.add('is-locked');
        requestAnimationFrame(() => requestAnimationFrame(() => dlg.classList.add('is-open')));
      }
      dlg.scrollTop = 0;
      dTitle.focus({ preventScroll: true });
    }
    function closeDlg() {
      if (!dlg.open) return;
      dlg.classList.remove('is-open');
      clearTimeout(dlgT);
      dlgT = setTimeout(() => { if (dlg.open) dlg.close(); }, reduceMotion.matches ? 0 : 300);
    }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeDlg(); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) closeDlg(); });
    dlg.addEventListener('close', () => {
      document.documentElement.classList.remove('is-locked');
      if (dlgBack && document.contains(dlgBack)) dlgBack.focus({ preventScroll: true });
    });
    window.addEventListener('hashchange', closeDlg);

    function scratch(box, add) {
      const v = scratchValue();
      const code = `OBK-01-${v}-${st.id}`;
      const wrap = document.createElement('div');
      wrap.className = 'adv-scratch';
      wrap.innerHTML = `<p class="adv-scratch__val">${v} %<small>de descuento en tu pedido</small></p><canvas aria-hidden="true"></canvas>`;
      box.before(wrap);
      let claimed = false;
      const claim = () => {
        if (claimed) return;
        claimed = true;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn--wa-dark';
        b.innerHTML = `${icon('wa')}Reclamar por WhatsApp`;
        b.addEventListener('click', () => openWA(`Hola Obeket 🎄 En el rasca y gana del calendario de adviento me ha tocado un ${v} % de descuento. Mi código: ${code}`));
        box.replaceChildren(b);
        add(`<p class="adv-dlg__code">Tu código <code>${code}</code></p>`);
        add(`<p class="adv-dlg__note">Se reclama hoy y se usa en un pedido desde ${PEDIDO_MIN} hasta el 6 de enero. Se descuenta de los productos, no del envío. Uno por persona.</p>`);
      };
      const reveal = () => { st.scratch = v; save(); wrap.classList.add('is-done'); claim(); };
      if (st.scratch) { wrap.classList.add('is-done'); claim(); return; }
      // Para quien no pueda rascar (teclado o lector de pantalla)
      const skip = document.createElement('button');
      skip.type = 'button';
      skip.className = 'adv-scratch__skip';
      skip.textContent = 'Descubrir sin rascar';
      skip.addEventListener('click', reveal);
      box.append(skip);
      const cv = $('canvas', wrap);
      let ctx = null;
      let last = null;
      let moves = 0;
      const init = () => {
        const r = wrap.getBoundingClientRect();
        if (!r.width) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = Math.round(r.width * dpr);
        cv.height = Math.round(r.height * dpr);
        const x = cv.getContext('2d');
        x.scale(dpr, dpr);
        const g = x.createLinearGradient(0, 0, r.width, r.height);
        [[0, '#b8862b'], [0.35, '#f3d98a'], [0.55, '#d9a944'], [0.8, '#f6e2a6'], [1, '#a87a24']].forEach(([o, c]) => g.addColorStop(o, c));
        x.fillStyle = g;
        x.fillRect(0, 0, r.width, r.height);
        x.fillStyle = 'rgba(255, 255, 255, .4)';
        for (let i = 0; i < 70; i++) { x.beginPath(); x.arc(hash(`a${i}`) * r.width, hash(`b${i}`) * r.height, 0.6 + hash(`c${i}`) * 1.6, 0, Math.PI * 2); x.fill(); }
        x.fillStyle = 'rgba(84, 54, 8, .7)';
        x.font = `700 19px ${getComputedStyle(document.body).fontFamily}`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText('RASCA AQUÍ', r.width / 2, r.height / 2);
        x.globalCompositeOperation = 'destination-out';
        x.lineCap = 'round';
        x.lineJoin = 'round';
        x.lineWidth = 34;
        ctx = x;
      };
      const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const check = () => {
        if (!ctx || wrap.classList.contains('is-done')) return;
        const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
        let clear = 0;
        let all = 0;
        for (let i = 3; i < d.length; i += 4 * 23) { all += 1; if (d[i] === 0) clear += 1; }
        if (clear / all > 0.45) reveal();
      };
      cv.addEventListener('pointerdown', (e) => {
        if (!ctx) return;
        cv.setPointerCapture(e.pointerId);
        last = pos(e);
        ctx.beginPath();
        ctx.arc(last[0], last[1], 17, 0, Math.PI * 2);
        ctx.fill();
      });
      cv.addEventListener('pointermove', (e) => {
        if (!ctx || !last) return;
        const p = pos(e);
        ctx.beginPath();
        ctx.moveTo(last[0], last[1]);
        ctx.lineTo(p[0], p[1]);
        ctx.stroke();
        last = p;
        moves += 1;
        if (moves % 6 === 0) check();
      });
      const end = () => { last = null; check(); };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
      requestAnimationFrame(() => requestAnimationFrame(init));
    }

    function quiz(d, qs, add) {
      const wrap = add('<div class="adv-quiz"></div>');
      if (st.quiz[d] != null) { wrap.innerHTML = `<p class="adv-quiz__end">Ya has jugado: acertaste ${st.quiz[d]} de ${qs.length}.</p>`; return; }
      let i = 0;
      let ok = 0;
      const show = () => {
        const q = qs[i];
        wrap.innerHTML = `${qs.length > 1 ? `<p class="adv-quiz__n">Pregunta ${i + 1} de ${qs.length}</p>` : ''}<p class="adv-quiz__q">${q.q}</p><div class="adv-quiz__opts"></div><p class="adv-quiz__fb" aria-live="polite"></p>`;
        const opts = $('.adv-quiz__opts', wrap);
        q.opts.forEach((o, j) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = o;
          b.addEventListener('click', () => {
            $$('button', opts).forEach((x, k) => { x.disabled = true; if (k === q.ok) x.classList.add('is-right'); });
            if (j === q.ok) ok += 1; else b.classList.add('is-wrong');
            const fb = $('.adv-quiz__fb', wrap);
            fb.textContent = `${j === q.ok ? '¡Correcto! ' : 'Casi. '}${q.why}`;
            const lastQ = i === qs.length - 1;
            const next = document.createElement('button');
            next.type = 'button';
            next.className = 'btn btn--dark adv-quiz__next';
            next.textContent = lastQ ? 'Terminar' : 'Siguiente';
            next.addEventListener('click', () => {
              if (!lastQ) { i += 1; show(); return; }
              st.quiz[d] = ok;
              save();
              wrap.innerHTML = `<p class="adv-quiz__end">Has acertado ${ok} de ${qs.length}. ¡Las estrellas ya son tuyas!</p>`;
            });
            fb.after(next);
            next.focus({ preventScroll: true });
          });
          opts.append(b);
        });
      };
      show();
    }

    function actions(d, info, add) {
      const box = add('<div class="adv-dlg__actions"></div>');
      const btn = (label, cls, fn, ic) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn ${cls}`;
        b.innerHTML = `${ic ? icon(ic) : ''}${label}`;
        b.addEventListener('click', fn);
        box.append(b);
        return b;
      };
      const showCode = (c) => add(`<p class="adv-dlg__code">Tu código <code>${c}</code></p>`);
      const later = (fn) => { closeDlg(); setTimeout(fn, reduceMotion.matches ? 20 : 340); };
      switch (info.act) {
        case 'wa': {
          const c = `OBK-${pad(d)}-${st.id}`;
          let msg = `Hola Obeket 🎄 Reclamo la ventana del día ${d} del calendario de adviento: ${info.title}. Mi código: ${c}`;
          let label = 'Reclamar por WhatsApp';
          if (info.t === 'dorada') { msg = `Hola Obeket 🎄 ¡He abierto la puerta dorada del día ${d}! Quiero el premio: ${info.prize}. Mi código: ${c}`; label = 'Pedirlo por WhatsApp'; }
          if (info.t === 'especial') { msg = `Hola Obeket 🎄 Quiero participar en El Gordo de Obeket. Mi código: ${c}`; label = 'Participar por WhatsApp'; }
          btn(label, 'btn--wa-dark', () => openWA(msg), 'wa');
          showCode(c);
          if (info.t === 'premio') add(`<p class="adv-dlg__note">Se reclama hoy y se canjea con un pedido desde ${PEDIDO_MIN} (un premio por cada ${PEDIDO_MIN} de compra) hasta el 6 de enero. Uno por persona.</p>`);
          if (info.t === 'dorada') add(`<p class="adv-dlg__note">Solo para los 3 primeros que lo pidan, con su pedido desde ${PEDIDO_MIN}. Si llegas tarde, mañana hay otra ventana.</p>`);
          if (info.t === 'especial') add('<p class="adv-dlg__note">El ganador se anuncia en nuestras historias de Instagram.</p>');
          break;
        }
        case 'scratch': scratch(box, add); break;
        case 'design':
          btn('Diseñar el mío', 'btn--dark', () => later(() => {
            const sh = SHAPES[info.shape];
            if (configurator.load) configurator.load({ shape: info.shape, text: '', ...(sh && sh.preset) });
            go('#crea', true);
          }), 'pencil');
          add('<p class="adv-dlg__note">Ponle tu nombre y pídelo por WhatsApp desde «Crea tu llavero».</p>');
          break;
        case 'ig': btn('Votar en Instagram', 'btn--dark', () => window.open(IG, '_blank', 'noopener'), 'ig'); break;
        case 'quiz': quiz(d, info.quiz, add); break;
        case 'printer':
          btn('Imprimir mi nombre', 'btn--dark', () => later(() => { if (printer.open) printer.open(); }), 'play');
          add('<p class="adv-dlg__note">Al terminar, toca «Compártelo» y súbelo a tu historia mencionando a @obeket.co.</p>');
          break;
        case 'comodin': {
          let miss = 0;
          for (let x = 1; x < 13 && !miss; x++) if (!st.open[x]) miss = x;
          add(`<p class="adv-dlg__note">${miss ? `Has recuperado la estrella del día ${miss}.` : 'No te has perdido ninguna ventana: te la llevas igual.'}</p>`);
          break;
        }
        case 'final': {
          const n = total();
          if (n >= 20) {
            const c = `OBK-24-S${n}-${st.id}`;
            btn('Participar en el sorteo', 'btn--wa-dark', () => openWA(`Hola Obeket 🎄 Tengo ${n} estrellas y quiero participar en el gran sorteo de Navidad. Mi código: ${c}`), 'wa');
            showCode(c);
            add('<p class="adv-dlg__note">El ganador se anuncia en nuestras historias. ¡Feliz Navidad!</p>');
          } else add(`<p class="adv-dlg__note">Tienes ${n} estrellas: te faltan ${20 - n} para el sorteo. ¡Gracias por jugar y feliz Navidad!</p>`);
          break;
        }
        default: break;
      }
    }

    function openDialog(d, fresh, before) {
      const info = DAYS[d - 1];
      const s = stateOf(d);
      const isToday = phase === 'activo' && d === today;
      const missed = s === 'missed';
      dlg.classList.toggle('is-gold', info.t === 'dorada' && !missed);
      dlg.classList.toggle('is-missed', missed);
      dIcon.innerHTML = icon(info.ic || ICONS[info.t]);
      dKick.textContent = `Día ${d} · ${KICKER[info.t]}`;
      dTitle.textContent = info.title;
      dBody.replaceChildren();
      const add = (html) => { dBody.insertAdjacentHTML('beforeend', html); return dBody.lastElementChild; };
      if (missed) add('<p class="adv-dlg__missed">Te lo perdiste</p>');
      add(`<p class="adv-dlg__text">${info.text}</p>`);
      if (st.open[d]) add(`<p class="adv-dlg__stars">${icon('star')}${fresh ? '+' : ''}${starsOf(d)} ${starsOf(d) > 1 ? 'estrellas' : 'estrella'}</p>`);
      if (missed) add('<p class="adv-dlg__note">Cada ventana solo se abre su día. ¡Que no se te escape la de mañana!</p>');
      else if (!isToday) {
        let extra = '';
        if (info.act === 'scratch' && st.scratch) extra = ` Te tocó un ${st.scratch} % de descuento.`;
        if (info.act === 'quiz' && st.quiz[d] != null) extra = ` Acertaste ${st.quiz[d]} de ${info.quiz.length}.`;
        add(`<p class="adv-dlg__note">Esta ventana era del ${d} de diciembre.${extra} Los premios solo se reclaman el mismo día.</p>`);
      } else actions(d, info, add);
      if (fresh) {
        const now = total();
        GOALS.filter((g) => before < g.n && g.n <= now).forEach((g) => {
          const box = add(`<div class="adv-dlg__goal"><p class="adv-dlg__goal-t">${icon('star')}¡Has llegado a ${g.n} estrellas!</p><p>${g.n < 20 ? `Premio desbloqueado: ${g.title.toLowerCase()} con tu pedido desde ${PEDIDO_MIN}. Los premios de estrellas no se suman: ${g.n < 15 ? 'puedes canjear este o esperar al siguiente' : 'canjeas uno'}.` : 'Ya participas en el gran sorteo del día 24.'}</p></div>`);
          if (g.n < 20) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn--light';
            b.textContent = 'Reclamar premio';
            b.addEventListener('click', () => openWA(goalMsg(g)));
            box.append(b);
          }
        });
      }
      showDlg();
    }

    function onWindow(d, b) {
      const s = stateOf(d);
      if (s === 'locked') { toast(`Esta ventana se abre el ${d} de diciembre.`); return; }
      if (s === 'today') {
        const before = total();
        st.open[d] = Date.now();
        save();
        paint();
        flyStar(b, starsOf(d));
        setTimeout(() => openDialog(d, true, before), reduceMotion.matches ? 0 : 800);
        return;
      }
      openDialog(d, false, 0);
    }

    const refresh = () => fetchToday().then((d) => { setDate(d); paint(); });
    refresh();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  /* ==========================================================================
     Navidad (del 15 de noviembre al 7 de enero): adornos encima de la web.
     La clase .xmas la pone el <script> del <head> y los colores están en
     styles.css («Navidad»). Nada de esto cambia cómo funciona la web: todo es
     decorativo, no recibe clics y se para cuando no se ve.
     ========================================================================== */
  if (document.documentElement.classList.contains('xmas')) {
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const svgEl = (tag, a = {}) => { const n = document.createElementNS(SVG_NS, tag); Object.entries(a).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
    const r1 = (n) => Math.round(n * 10) / 10;
    // Aleatorio con semilla: los adornos salen siempre iguales
    const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const onResize = (fn) => { let t = 0; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fn, 180); }, { passive: true }); };
    const LIGHTS = ['#e8333d', '#f2b52c', '#2fa35f', '#f0623a']; // rojo, dorado, verde y naranja
    const LEAF = 'M0 0C4-6 8-4 10-8C12-4 16-6 18-9C20-4 24-5 27-8C28-3 33-4 40 0C33 4 28 3 27 8C24 5 20 4 18 9C16 6 12 4 10 8C8 4 4 6 0 0Z'; // hoja de acebo
    const holly = (parent, x, y, rot, k) => {
      const g = svgEl('g', { transform: `translate(${x} ${y}) rotate(${rot}) scale(${k})` });
      g.append(svgEl('path', { d: LEAF, fill: '#1f6e43', stroke: '#164f31', 'stroke-width': 0.9 }), svgEl('path', { d: 'M2 0H37', stroke: '#3f9a62', 'stroke-width': 1.1 }));
      parent.append(g);
    };
    const berries = (parent, pts, r) => pts.forEach(([x, y]) => parent.append(
      svgEl('circle', { cx: x, cy: y, r, fill: '#d42a32' }),
      svgEl('circle', { cx: r1(x - r * 0.32), cy: r1(y - r * 0.34), r: r1(r * 0.3), fill: '#ff9a8a' }),
    ));
    const star = (cx, cy, r) => {
      let d = '';
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.45 : r;
        d += `${i ? 'L' : 'M'}${r1(cx + Math.cos(a) * rr)} ${r1(cy + Math.sin(a) * rr)}`;
      }
      return `${d}Z`;
    };

    /* ---------- Luces colgando bajo la barra de arriba (en toda la web) ---------- */
    let lightsW = 0;
    function drawLights() {
      const w = document.documentElement.clientWidth;
      if (!w || Math.abs(w - lightsW) < 2) return;
      lightsW = w;
      const old = $('.xm-lights', nav);
      if (old) old.remove();
      const svg = svgEl('svg', { class: 'xm-lights', width: w, height: 24, viewBox: `0 0 ${w} 24`, 'aria-hidden': 'true', focusable: 'false' });
      const defs = svgEl('defs');
      LIGHTS.forEach((c, i) => {
        const g = svgEl('radialGradient', { id: `xm-glow-${i}` });
        g.append(svgEl('stop', { offset: '0', 'stop-color': c, 'stop-opacity': '.6' }), svgEl('stop', { offset: '1', 'stop-color': c, 'stop-opacity': '0' }));
        defs.append(g);
      });
      svg.append(defs);
      const span = w < 735 ? 112 : 150; // ancho de cada tramo de cable
      const sag = 7;
      const swags = Math.ceil(w / span);
      let d = 'M0 1';
      for (let i = 0; i < swags; i++) d += `Q${r1(i * span + span / 2)} ${1 + sag * 2} ${r1((i + 1) * span)} 1`;
      svg.append(svgEl('path', { d, fill: 'none', stroke: 'rgba(120, 120, 120, .6)', 'stroke-width': 1 }));
      let k = 0;
      for (let i = 0; i < swags; i++) {
        for (const t of [0.22, 0.5, 0.78]) {
          const x = i * span + span * t; // en estas curvas la x avanza de forma lineal
          const y = 1 + 4 * (1 - t) * t * sag; // altura del cable en ese punto
          if (x > w + 6) continue;
          const c = k % LIGHTS.length;
          // Se encienden una a una de izquierda a derecha y luego parpadean despacio
          const g = svgEl('g', { class: 'xm-bulb', style: `--d:${(0.3 + k * 0.035).toFixed(2)}s;--t:${(2.1 + ((k * 7) % 13) / 10).toFixed(1)}s` });
          g.append(
            svgEl('circle', { cx: r1(x), cy: r1(y + 9), r: 9, fill: `url(#xm-glow-${c})` }),
            svgEl('rect', { x: r1(x - 1.6), y: r1(y + 0.5), width: 3.2, height: 3.2, rx: 0.8, fill: '#8d8d8d' }),
            svgEl('ellipse', { cx: r1(x), cy: r1(y + 8.4), rx: 3, ry: 4.4, fill: LIGHTS[c] }),
          );
          svg.append(g);
          k += 1;
        }
      }
      nav.append(svg);
    }
    drawLights();
    onResize(drawLights);

    /* ---------- Nieve en los fondos oscuros (portada, El taller y Contacto) ---------- */
    // clearTop: franja de arriba sin nieve (en la portada, la fila de accesos, para que no parezcan puntos junto al texto)
    function snowIn(host, density, clearTop = () => 0) {
      if (!host || reduceMotion.matches) return;
      const cv = document.createElement('canvas');
      cv.className = 'xm-snow';
      cv.setAttribute('aria-hidden', 'true');
      host.prepend(cv);
      const ctx = cv.getContext('2d');
      let w = 0;
      let h = 0;
      let flakes = [];
      let raf = 0;
      let last = 0;
      let seen = false;
      let clear = 0;
      const flake = (top) => ({ x: Math.random() * w, y: top ? -4 : Math.random() * h, r: 0.6 + Math.random() * 1.7, v: 12 + Math.random() * 24, a: 0.25 + Math.random() * 0.5, ph: Math.random() * 6.28, sw: 6 + Math.random() * 14 });
      function size() {
        const nw = host.clientWidth;
        const nh = host.clientHeight;
        if (!nw || !nh) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = Math.round(nw * dpr);
        cv.height = Math.round(nh * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const fresh = !flakes.length || Math.abs(nw - w) > 40;
        w = nw;
        h = nh;
        clear = clearTop();
        if (fresh) flakes = Array.from({ length: Math.round(density * Math.min(1.4, w / 1000)) }, () => flake(false));
      }
      function tick(now) {
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
        last = now;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        flakes.forEach((f) => {
          f.y += f.v * dt;
          f.ph += dt * 0.9;
          if (f.y > h + 4) Object.assign(f, flake(true));
          if (f.y < clear) return;
          ctx.globalAlpha = f.a * Math.min(1, (f.y - clear) / 60); // aparece poco a poco bajo la franja
          ctx.beginPath();
          ctx.arc(f.x + Math.sin(f.ph) * f.sw, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        });
        raf = seen && !document.hidden ? requestAnimationFrame(tick) : 0;
      }
      const start = () => { if (!raf && seen && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } };
      new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) { size(); start(); } }).observe(host);
      document.addEventListener('visibilitychange', start);
      onResize(size);
    }

    /* ---------- Portada: ramas en las esquinas y tus bolas colgando junto a la figura ---------- */
    const hero = $('.hero');
    const heroMedia = hero && $('.hero__media', hero);
    if (hero && heroMedia) {
      // Ramas de pino con acebo (solo en pantallas grandes, donde hay hueco a los lados)
      const sprig = (side) => {
        const rnd = seeded(side === 'l' ? 11 : 23);
        const svg = svgEl('svg', { class: `xm-sprig xm-sprig--${side}`, viewBox: '0 0 260 190', 'aria-hidden': 'true', focusable: 'false' });
        const NEEDLES = ['#1c5236', '#24683f', '#2f7d4c', '#173f2b'];
        const branch = (x0, y0, len, ang, bend) => {
          const nx = -Math.sin(ang);
          const ny = Math.cos(ang);
          const pt = (t) => [x0 + Math.cos(ang) * len * t + nx * bend * len * t * t, y0 + Math.sin(ang) * len * t + ny * bend * len * t * t];
          const steps = Math.round(len / 3);
          let path = '';
          for (let i = 0; i <= steps; i++) { const [x, y] = pt(i / steps); path += `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`; }
          svg.append(svgEl('path', { d: path, fill: 'none', stroke: '#2a3b23', 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
          for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            const [x, y] = pt(t);
            const [xb, yb] = pt(Math.max(0, t - 0.01));
            const sa = Math.atan2(y - yb, x - xb);
            for (const s of [-1, 1]) {
              const a = sa + s * (0.95 + rnd() * 0.35);
              const L = (16 - 8 * t) * (0.75 + rnd() * 0.5);
              svg.append(svgEl('line', { x1: r1(x), y1: r1(y), x2: r1(x + Math.cos(a) * L), y2: r1(y + Math.sin(a) * L), stroke: NEEDLES[Math.floor(rnd() * 4)], 'stroke-width': 2, 'stroke-linecap': 'round' }));
            }
          }
        };
        branch(-6, 4, 250, 0.16, 0.08);
        branch(-4, 10, 190, 0.55, -0.05);
        branch(0, 0, 130, 1.05, 0.06);
        holly(svg, 48, 30, -20, 1.05);
        holly(svg, 50, 34, 35, 1.05);
        holly(svg, 46, 36, 105, 1.05);
        berries(svg, [[49, 33], [55, 30], [53, 37], [44, 37]], 4.2);
        return svg;
      };
      hero.append(sprig('l'), sprig('r'));

      // Bolas: la calada de Toñi a la izquierda de la figura y la de Blue a la derecha
      const bow = () => {
        const s = svgEl('svg', { class: 'xm-orn__bow', viewBox: '-22 -12 44 24', 'aria-hidden': 'true', focusable: 'false' });
        holly(s, 1, -1, -16, 0.5);
        holly(s, -1, -1, 196, 0.5);
        berries(s, [[0, 1], [-3.2, 3], [3, 3.4]], 2.6);
        return s;
      };
      const orns = [
        { src: 'assets/img/prod-bola-nombre.webp', w: 760, h: 1100, left: true, s: '4.9s', sd: '-1.2s' },
        { src: 'assets/img/prod-bola-mascota.webp', w: 647, h: 1100, left: false, s: '4.2s', sd: '-2.6s' },
      ].map((o) => {
        const node = document.createElement('div');
        node.className = 'xm-orn';
        node.setAttribute('aria-hidden', 'true');
        const swing = document.createElement('div');
        swing.className = 'xm-orn__swing';
        swing.style.setProperty('--s', o.s);
        swing.style.setProperty('--sd', o.sd);
        const str = document.createElement('i');
        str.className = 'xm-orn__str';
        const img = new Image(o.w, o.h);
        img.alt = '';
        img.decoding = 'async';
        img.src = o.src;
        swing.append(str, img);
        node.append(bow(), swing);
        hero.append(node);
        return { ...o, node, str };
      });
      const offsetIn = (n) => { let x = 0; let y = 0; while (n && n !== hero) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; } return [x, y]; };
      function layoutOrns() {
        const mw = heroMedia.offsetWidth;
        const mh = heroMedia.offsetHeight;
        if (!mw) return; // portada oculta: se coloca al volver a ella
        const [mx, my] = offsetIn(heroMedia);
        const mobile = window.innerWidth <= 834;
        const chap = $('.chapternav', hero);
        const chapBottom = chap ? chap.offsetTop + chap.offsetHeight : my;
        orns.forEach((o) => {
          const W = Math.round(mw * (mobile ? 0.16 : (o.left ? 0.22 : 0.25)));
          const cx = mx + mw * (o.left ? (mobile ? 0.07 : -0.05) : (mobile ? 0.93 : 1.06));
          const hookY = my + mh * (mobile ? -0.01 : (o.left ? 0.03 : -0.01));
          // En el ordenador cuelgan de la línea de los accesos; en el móvil, de un lazo de acebo sobre la figura
          const pivotY = mobile ? hookY - 30 : chapBottom - 1;
          o.node.style.cssText = `left:${Math.round(cx - W / 2)}px;top:${Math.round(pivotY)}px;width:${W}px`;
          o.str.style.height = `${Math.round(Math.max(14, hookY - pivotY))}px`;
        });
      }
      layoutOrns();
      onResize(layoutOrns);
    }
    snowIn(hero, 70, () => { const c = hero && $('.chapternav', hero); return c ? c.offsetTop + c.offsetHeight : 0; });
    $$('.s-dark').forEach((s) => snowIn(s, 45));

    /* ---------- Pie: árboles nevados a los lados ---------- */
    const footer = $('.footer');
    if (footer) {
      let treesW = 0;
      const drawTrees = () => {
        const w = footer.clientWidth;
        if (!w || Math.abs(w - treesW) < 2) return;
        treesW = w;
        const old = $('.xm-trees', footer);
        if (old) old.remove();
        const small = w < 735;
        const H = small ? 58 : 72;
        const base = H - 7;
        const svg = svgEl('svg', { class: 'xm-trees', viewBox: `0 0 ${w} ${H}`, 'aria-hidden': 'true', focusable: 'false' });
        const GREENS = ['#1d5c3a', '#24704a', '#185033', '#2b7d52'];
        const left = small ? [[0.06, 34], [0.14, 48], [0.22, 28]] : [[0.03, 44], [0.065, 62], [0.1, 38], [0.135, 52]];
        const right = small ? [[0.78, 30], [0.86, 46], [0.94, 36]] : [[0.865, 50], [0.9, 36], [0.935, 64], [0.97, 42]];
        // Nieve del suelo bajo cada grupo de árboles
        [[-12, w * (small ? 0.29 : 0.17)], [w * (small ? 0.71 : 0.83), w + 12]].forEach(([x0, x1]) => {
          svg.append(svgEl('rect', { x: r1(x0), y: base - 1, width: r1(x1 - x0), height: H - base + 2, rx: 6, fill: '#fff' }));
        });
        [...left, ...right].forEach(([fx, h], i) => {
          const x = fx * w;
          const tw = h * 0.64;
          const top = base - h;
          svg.append(
            svgEl('rect', { x: r1(x - tw * 0.06), y: r1(top + h * 0.86), width: r1(tw * 0.12), height: r1(h * 0.16), fill: '#7a5536' }),
            svgEl('path', { d: `M${r1(x)} ${r1(top)}L${r1(x + tw * 0.3)} ${r1(top + h * 0.32)}H${r1(x + tw * 0.16)}L${r1(x + tw * 0.42)} ${r1(top + h * 0.6)}H${r1(x + tw * 0.26)}L${r1(x + tw * 0.5)} ${r1(top + h * 0.88)}H${r1(x - tw * 0.5)}L${r1(x - tw * 0.26)} ${r1(top + h * 0.6)}H${r1(x - tw * 0.42)}L${r1(x - tw * 0.16)} ${r1(top + h * 0.32)}H${r1(x - tw * 0.3)}Z`, fill: GREENS[i % 4] }),
            svgEl('path', { d: `M${r1(x)} ${r1(top)}L${r1(x + tw * 0.13)} ${r1(top + h * 0.14)}Q${r1(x)} ${r1(top + h * 0.19)} ${r1(x - tw * 0.13)} ${r1(top + h * 0.14)}Z`, fill: '#fff' }),
          );
        });
        // El árbol más alto de cada lado lleva estrella y lucecitas
        const tallest = (arr) => arr.reduce((a, b) => (b[1] > a[1] ? b : a));
        [tallest(left), tallest(right)].forEach(([fx, h], j) => {
          const x = fx * w;
          const top = base - h;
          const tw = h * 0.64;
          svg.append(svgEl('path', { d: star(x, top - 2, 5.5), fill: '#f2b52c' }));
          [[0.42, -0.1], [0.55, 0.14], [0.68, -0.2], [0.78, 0.06], [0.84, 0.3]].forEach(([fy, fo], i) => {
            svg.append(svgEl('circle', { class: 'xm-bulb', style: `--d:${(0.4 + i * 0.12 + j * 0.3).toFixed(2)}s;--t:${(1.8 + i * 0.3).toFixed(1)}s`, cx: r1(x + fo * tw), cy: r1(top + fy * h), r: 1.9, fill: LIGHTS[(i + j) % LIGHTS.length] }));
          });
        });
        footer.prepend(svg);
      };
      drawTrees();
      onResize(drawTrees);
    }
  }

  /* ==========================================================================
     Apartados: cada sección del menú se abre como una página propia, con su
     dirección (#empresas, #taller…), para que la web no sea un scroll eterno.
     Sin JavaScript se ve todo seguido, como una web de una sola página.
     ========================================================================== */
  const viewSections = $$('section[data-view]');
  const VIEW_TITLES = {
    servicios: 'Servicios', productos: 'Productos', crea: 'Crea tu llavero', adviento: 'Calendario de adviento', empresas: 'Empresas',
    taller: 'El taller', proceso: 'Cómo funciona', contacto: 'Contacto',
  };
  const baseTitle = document.title;
  const viewLinks = $$('.gnav__links a, .mmenu__links a, .chapternav__item');
  const viewOf = (el) => { const s = el && el.closest('section[data-view]'); return s ? s.dataset.view : null; };
  const byId = (id) => { try { return document.getElementById(decodeURIComponent(id)); } catch { return null; } };

  function scrollToY(y, smooth) {
    if (smooth && !reduceMotion.matches) { window.scrollTo({ top: y, behavior: 'smooth' }); return; }
    const html = document.documentElement;
    const prev = html.style.scrollBehavior;
    html.style.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    html.style.scrollBehavior = prev;
  }

  function route(hash, { initial = false, focus = false } = {}) {
    const id = (hash || '').replace(/^#/, '') || 'inicio';
    let target = byId(id);
    let view = viewOf(target);
    if (!view) { target = byId('inicio'); view = 'inicio'; }
    const changed = initial || view !== currentView;
    if (changed) {
      viewSections.forEach((s) => {
        s.hidden = s.dataset.view !== view;
        s.classList.remove('view-enter', 'is-first');
      });
      const firstSec = viewSections.find((s) => !s.hidden);
      if (firstSec) firstSec.classList.add('is-first');
      currentView = view;
      document.title = VIEW_TITLES[view] ? `${VIEW_TITLES[view]} · Obeket` : baseTitle;
      viewLinks.forEach((a) => {
        const on = a.getAttribute('href') === `#${view}`;
        a.classList.toggle('is-current', on);
        if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      });
      window.dispatchEvent(new Event('resize')); // galería, pestañas y configurador se recolocan
    }
    const first = viewSections.find((s) => !s.hidden);
    const atTop = target === first || id === view;
    const y = atTop ? 0 : Math.max(0, target.getBoundingClientRect().top + window.scrollY - nav.offsetHeight);
    scrollToY(y, !changed);
    if (changed && !initial && !reduceMotion.matches) {
      viewSections.forEach((s) => { if (!s.hidden) { void s.offsetWidth; s.classList.add('view-enter'); } });
    }
    if (focus) {
      const f = atTop ? $('h1, h2', first) : target;
      if (f) {
        if (!f.matches('a, button, input, select, textarea, summary, [tabindex]')) f.setAttribute('tabindex', '-1');
        f.focus({ preventScroll: true });
      }
    }
    // obeket.com/#imprime abre directamente «Imprime tu nombre» (enlace para las historias)
    if (id === 'imprime' && printer.open) printer.open();
    else if (printer.close) printer.close(true);
    requestFrame();
  }

  function go(hash, focus = false) {
    if (location.hash !== hash) history.pushState(null, '', hash);
    route(hash, { focus });
  }

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const hash = a.getAttribute('href');
    if (hash.length < 2 || !viewOf(byId(hash.slice(1)))) return;
    e.preventDefault();
    go(hash, true);
  });
  window.addEventListener('hashchange', () => route(location.hash));
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  route(location.hash, { initial: true });

  requestFrame();
  window.__obk = true; // todo cargado: desactiva el plan B de index.html
})();
