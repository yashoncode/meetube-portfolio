(() => {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Tabs: click, or the arrow keys like on a remote.
  for (const list of document.querySelectorAll('[role="tablist"]')) {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const pick = tab => {
      for (const other of tabs) {
        other.setAttribute('aria-selected', String(other === tab));
        other.tabIndex = other === tab ? 0 : -1;
        document.getElementById(other.getAttribute('aria-controls')).hidden = other !== tab;
      }
    };
    list.addEventListener('click', event => {
      const tab = event.target.closest('[role="tab"]');
      if (tab) pick(tab);
    });
    list.addEventListener('keydown', event => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
      pick(next);
      next.focus();
    });
  }

  // Tap the logo: the phone turns into MeeTune and back.
  const listen = document.querySelector('.listen');
  const buttons = listen.querySelectorAll('[data-music]');
  let touched = false;
  function setMusic(on) {
    listen.classList.toggle('is-music', on);
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(on));
      if (!button.classList.contains('logo-tap')) button.textContent = on ? 'Back to videos' : 'Tap for music';
    }
  }
  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener('click', () => { touched = true; setMusic(!listen.classList.contains('is-music')); });
  }
  if (!calm.matches && 'IntersectionObserver' in window) {
    setMusic(false);
    // It taps itself once, so everyone sees what the logo does.
    new IntersectionObserver((entries, observer) => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setTimeout(() => { if (!touched) setMusic(true); }, 1100);
    }, { threshold: .6 }).observe(listen.querySelector('.logo-phone'));
  }

  // The page as a video: the seek bar follows the scroll, scrubs it, and play tours the chapters.
  const bar = document.querySelector('.player-bar');
  const range = bar.querySelector('input');
  const play = bar.querySelector('.play-page');
  const now = bar.querySelector('[data-now]');
  const time = bar.querySelector('[data-time]');
  const line = bar.querySelector('.track-line');
  const chapters = [...document.querySelectorAll('[data-chapter]')];
  const root = document.documentElement;
  const length = 240;
  const clock = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  const end = () => Math.max(1, root.scrollHeight - innerHeight);
  const tops = () => chapters.map(chapter => chapter.getBoundingClientRect().top + scrollY - innerHeight / 3);

  function update() {
    const at = Math.min(1, Math.max(0, scrollY / end()));
    const starts = tops();
    let index = starts.findLastIndex(top => top <= scrollY);
    if (index < 0) index = 0;
    // At the top it would cover the download and star counts.
    bar.classList.toggle('away', scrollY < 60);
    range.value = Math.round(at * 1000);
    range.style.setProperty('--at', at);
    now.textContent = chapters[index].dataset.chapter;
    time.textContent = clock(at * length) + ' / ' + clock(length);
    range.setAttribute('aria-valuetext', now.textContent);
  }

  function mark() {
    line.querySelectorAll('i').forEach(tick => tick.remove());
    for (const top of tops().slice(1)) {
      if (top >= end()) continue;
      const tick = document.createElement('i');
      tick.style.setProperty('--at', top / end());
      line.append(tick);
    }
    update();
  }

  let queued = false;
  addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  }, { passive: true });
  range.addEventListener('input', () => {
    stop();
    scrollTo({ top: range.value / 1000 * end(), behavior: 'instant' });
  });

  let playing = 0;
  function stop() {
    if (!playing) return;
    cancelAnimationFrame(playing);
    playing = 0;
    play.classList.remove('is-playing');
    play.setAttribute('aria-label', 'Play the page');
  }
  play.addEventListener('click', () => {
    if (playing) return stop();
    let place = scrollY >= end() - 2 ? 0 : scrollY;
    let last = performance.now();
    const step = frame => {

      place += Math.min(50, frame - last) * .17;
      last = frame;
      scrollTo({ top: place, behavior: 'instant' });
      if (place >= end()) return stop();
      playing = requestAnimationFrame(step);
    };
    playing = requestAnimationFrame(step);
    play.classList.add('is-playing');
    play.setAttribute('aria-label', 'Pause the page');
  });
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    addEventListener(type, event => { if (!play.contains(event.target)) stop(); }, { passive: true });
  }

  if (calm.matches) play.hidden = true;
  bar.hidden = false;
  new ResizeObserver(mark).observe(document.body);
})();
