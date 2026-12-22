(() => {
  if (!window.fetch || !window.AbortController) return;

  // GitHub allows 60 calls an hour per address, and releases.js needs some of them.
  const interval = 30 * 60 * 1000;
  const counters = document.querySelectorAll('[data-stars]');
  const tallyLink = document.querySelector('.stars-link');
  const heading = document.querySelector('[data-stars-heading]');
  const downloads = document.querySelector('[data-apk-downloads]');

  function validCount(count) {
    return Number.isSafeInteger(count) && count >= 0;
  }

  function validPair(phone, tv) {
    return validCount(phone) && validCount(tv) && validCount(phone + tv);
  }

  function displayStars(snapshot) {
    const counts = { phone: snapshot.phone, tv: snapshot.tv, total: snapshot.phone + snapshot.tv };
    for (const counter of counters) {
      const value = counts[counter.dataset.stars];
      counter.textContent = value.toLocaleString();
      counter.title = value.toLocaleString() + ' GitHub stars · Last checked ' + new Date(snapshot.checkedAt).toLocaleString();
      counter.hidden = false;
    }
    heading.textContent = 'Combined GitHub stars';
    const fact = tallyLink.closest('.fact-stars');
    if (fact) fact.classList.remove('pending');
  }

  let shown = 0;
  function countUp(total) {
    const from = shown || Math.round(total * .97);
    shown = total;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { downloads.textContent = total.toLocaleString(); return; }
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, Math.max(0, now - start) / 900);
      downloads.textContent = Math.round(from + (total - from) * (1 - (1 - t) ** 3)).toLocaleString();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    // Frames stop in a background tab; the number must still be right.
    setTimeout(() => { downloads.textContent = shown.toLocaleString(); }, 1000);
  }

  function displayDownloads({phone, tv, checkedAt}) {
    countUp(phone + tv);
    downloads.title = 'Last checked ' + new Date(checkedAt).toLocaleString();
    downloads.parentElement.classList.remove('pending');
  }

  async function countStars(repo, get) {
    const {data} = await get(repo);
    return data.stargazers_count;
  }

  async function countDownloads(repo, get) {
    const perPage = 100;
    let total = 0;
    for (let page = 1; ; page++) {
      const {data, headers} = await get(repo + '/releases?per_page=' + perPage + '&page=' + page);
      if (!Array.isArray(data)) throw new Error('Invalid release list');
      for (const release of data) {
        if (release.draft || release.published_at === null) continue;
        if (!Array.isArray(release.assets)) throw new Error('Invalid release assets');
        for (const asset of release.assets) {
          if (typeof asset.name !== 'string') throw new Error('Missing asset name');
          if (!asset.name.toLowerCase().endsWith('.apk')) continue;
          if (!validCount(asset.download_count)) throw new Error('Invalid APK download count');
          total += asset.download_count;
        }
      }

      const links = headers.get('link');
      const hasNext = links ? links.includes('rel="next"') : data.length === perPage;
      if (!hasNext) return total;
    }
  }

  async function text(url) {
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(url + ': ' + response.status);
    return response.text();
  }

  // Shown when GitHub's hourly limit is used up and this browser has no saved numbers yet.
  // ponytail: shields.io rounds from 1,000 stars up ("1.2k"), good enough for a backup.
  async function backupStars() {
    const [phone, tv] = await Promise.all(['meetube', 'meetube-tv'].map(async repo => {
      const { value } = JSON.parse(await text('https://img.shields.io/github/stars/yashoncode/' + repo + '.json'));
      return Math.round(parseFloat(value) * (/k$/i.test(value) ? 1000 : 1));
    }));
    return () => { if (validPair(phone, tv)) displayStars({ phone, tv, checkedAt: Date.now() }); };
  }

  // Phone from the README badge (APKs only), TV from shields.io (its releases hold nothing but APKs).
  // Both are rounded, hence the plus.
  async function backupDownloads() {
    const [badge, tv] = await Promise.all([
      text('https://raw.githubusercontent.com/yashoncode/meetube/badges/downloads.svg'),
      text('https://img.shields.io/github/downloads/yashoncode/meetube-tv/total.json')
    ]);
    const thousands = count => parseFloat(count) * (/m$/i.test(count) ? 1000 : /k$/i.test(count) ? 1 : .001);
    const total = Math.floor(thousands(/>([\d.]+[KM]?)</i.exec(badge)?.[1]) + thousands(JSON.parse(tv).value));
    return () => {
      if (!(total > 0)) return;
      downloads.textContent = (total < 1000 ? total + 'K' : Math.floor(total / 10) / 100 + 'M') + '+';
      downloads.parentElement.classList.remove('pending');
    };
  }

  // Each stat has its own last complete pair, in-flight requests and retry deadline.
  function pollPair(key, countFor, display, backup) {
    let nextRefresh = 0;
    let snapshot = null;
    let timer;
    let pending = false;

    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Number.isFinite(saved?.nextRefresh)) nextRefresh = saved.nextRefresh;
      const pair = saved?.snapshot;
      if (pair && validPair(pair.phone, pair.tv) && Number.isFinite(pair.checkedAt)) {
        snapshot = pair;
        display(snapshot);
      }
    } catch { /* Storage is optional on local files and private tabs. */ }

    function fillIn() {
      if (!snapshot) backup().then(show => { if (!snapshot) show(); }).catch(() => { /* The stat stays hidden. */ });
    }
    if (nextRefresh > Date.now()) fillIn();

    async function get(path) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch('https://api.github.com/repos/yashoncode/' + path, {
          credentials: 'omit', cache: 'no-cache', signal: controller.signal
        });
        if (!response.ok) {
          if (response.status === 429 || response.status === 403) {
            const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
            const wait = Number(response.headers.get('retry-after')) * 1000;
            if (Number.isFinite(reset)) nextRefresh = Math.max(nextRefresh, reset);
            if (Number.isFinite(wait)) nextRefresh = Math.max(nextRefresh, Date.now() + wait);
          }
          throw new Error('GitHub request failed: ' + response.status);
        }
        return {data: await response.json(), headers: response.headers};
      } finally {
        clearTimeout(timeout);
      }
    }

    function schedule() {
      clearTimeout(timer);
      if (!document.hidden && !pending) timer = setTimeout(refresh, Math.max(0, nextRefresh - Date.now()));
    }
    async function refresh() {
      if (document.hidden || pending) return;
      pending = true;
      nextRefresh = Date.now() + interval;
      try {
        const [phone, tv] = await Promise.all(['meetube', 'meetube-tv'].map(repo =>
          countFor(repo, get).catch(() => null)
        ));
        if (validPair(phone, tv)) {
          snapshot = {phone, tv, checkedAt: Date.now()};
          display(snapshot);
        } else fillIn();
      } finally {
        pending = false;
        try { localStorage.setItem(key, JSON.stringify({nextRefresh, snapshot})); } catch { /* Memory is sufficient. */ }
        schedule();
      }
    }
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('pageshow', schedule);
    schedule();
  }

  if (counters.length) pollPair('meetube.github-stars.pair.v2', countStars, displayStars, backupStars);
  if (downloads) pollPair('meetube.apk-downloads.pair.v1', countDownloads, displayDownloads, backupDownloads);
})();
