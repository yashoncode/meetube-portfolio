// Fills versions, APK links, release notes and the feature list from GitHub, so a new
// release shows up here without touching the site. The HTML only holds links that never
// go stale ("latest"), so a visitor still gets the right file when GitHub cannot be reached.
const MeeTubeReleases = (() => {
  const projects = {
    phone: {
      repo: 'meetube', app: 'MeeTube', tag: /^v(\d+\.\d+\.\d+)$/, main: ['universal', 'arm64-v8a']
    },
    tv: {
      repo: 'meetube-tv', app: 'MeeTubeTV', tag: /^tv-v(\d+\.\d+\.\d+)$/, main: ['standard', 'universal']
    },
    desktop: {
      repo: 'meetube-desktop', app: 'MeeTube', tag: /^v(\d+\.\d+\.\d+)$/, main: ['windows'], noChangelog: true,
      files: {
        windows: /-windows-x64-setup\.exe$/, portable: /-windows-x64\.zip$/, linux: /-linux-x86_64\.tar\.gz$/,
        mac: /-macos[\d.]*-arm64\.dmg$/, 'mac-intel': /-macos[\d.]*-(?:x86_64|x64|intel)\.dmg$/
      }
    }
  };

  function plain(markdown) {
    return markdown
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]*>/g, '')
      .replace(/\s*\((?:#\d+(?:,\s*| and )?)+\)/g, '')
      .replace(/\*\*|`/g, '')
      .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
      .replace(/\s+/g, ' ').trim();
  }

  // "- **Title:** text", "- **Title**: text" or just "- text"
  function item(line) {
    const bold = /^\P{L}*?\*\*(.+?):?\*\*:?\s*(.*)$/u.exec(line);
    if (!bold || line.indexOf('**') > 4) return { title: '', text: plain(line) };
    const text = plain(bold[2]);
    return { title: plain(bold[1]), text: text.charAt(0).toUpperCase() + text.slice(1) };
  }

  function sections(body) {
    const found = [];
    for (const line of body.split(/\r?\n/)) {
      const heading = /^#{2,4}\s+(.*)/.exec(line);
      if (heading) found.push({ name: plain(heading[1]), items: [] });
      else if (/^[-*] /.test(line) && found.length) found[found.length - 1].items.push(item(line.slice(2)));
    }
    return found;
  }

  function readNotes(body) {
    const all = sections(body || '');
    const count = name => all.filter(s => s.name === name).reduce((sum, s) => sum + s.items.length, 0);
    const lead = all.find(s => /^(highlights|new)$/i.test(s.name) && s.items.length) ||
      all.find(s => /^(changed|faster|fixed)$/i.test(s.name) && s.items.length);
    const tagline = /^>\s*\*\*(.+?)\*\*/m.exec(body || '');
    return { news: lead ? lead.items : [], fixes: lead?.name === 'Fixed' ? 0 : count('Fixed'), tagline: tagline ? plain(tagline[1]) : '' };
  }

  function androidBuild(name, version, project) {
    if (!name.endsWith('.apk')) return '';
    if (/^MeeTuneTV_[\d.]+\.apk$/.test(name)) return 'meetune';
    return name.startsWith(project.app + '_' + version + '_') ? name.slice(project.app.length + version.length + 2, -4) : '';
  }

  function desktopBuild(name, version, project) {
    return name.startsWith(project.app + '-' + version + '-') && Object.keys(project.files).find(build => project.files[build].test(name));
  }

  function readRelease(release, project) {
    const version = project.tag.exec(release?.tag_name)?.[1];
    if (!version || release.draft || release.prerelease || !Array.isArray(release.assets)) return null;

    const base = 'https://github.com/yashoncode/' + project.repo + '/releases/';
    const folder = base + 'download/' + release.tag_name + '/';
    const assets = {};
    for (const asset of release.assets) {
      const name = String(asset?.name);
      // Builds come and go between releases, so each one stands on its own.
      const build = project.files ? desktopBuild(name, version, project) : androidBuild(name, version, project);
      if (!build || asset.browser_download_url !== folder + name || !(asset.size > 0)) continue;
      const hash = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest)?.[1] || '';
      assets[build] = { name, url: folder + name, hash, size: (asset.size / 1e6).toFixed(1) + ' MB' };
    }
    const main = project.main.find(build => assets[build]);
    if (main) assets.main = assets[main];

    const codename = String(release.name || '').split(version)[1]?.trim() || '';
    return { version, codename, date: release.published_at, notes: base + 'tag/' + release.tag_name, assets, ...readNotes(release.body) };
  }

  // GitHub's API allows 60 calls an hour per address, and a mobile network shares one address
  // between many people. The changelog has no such limit; it only lacks the APK sizes and hashes.
  function readChangelog(markdown, project) {
    const [, version, codename, body] = /^## (\d+\.\d+\.\d+)[ \t]*(.*)\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(markdown) || [];
    if (!version) return null;
    const date = /\b\d{4}-\d\d-\d\d\b/.exec(body)?.[0] || null;
    return { version, codename: plain(codename), date, notes: 'https://github.com/yashoncode/' + project.repo + '/releases/latest', assets: {}, ...readNotes(body) };
  }

  // MeeTube Desktop keeps no changelog, so its backup is only the version number.
  function readBadge(json, project) {
    const version = project.tag.exec(JSON.parse(json).value)?.[1];
    return version ? { version, codename: '', date: null, notes: 'https://github.com/yashoncode/' + project.repo + '/releases/latest', assets: {}, news: [], fixes: 0, tagline: '' } : null;
  }

  // FEATURES.md: the MeeTune bullets, then the "| **Title** | text |" table.
  function readFeatures(markdown) {
    const music = sections(markdown).find(s => s.name.startsWith('MeeTune'))?.items.filter(f => f.title && f.text) || [];
    const video = [...markdown.matchAll(/^\|[^|*]*\*\*(.+?)\*\*[^|]*\|(.+)\|\s*$/gm)].map(m => ({ title: plain(m[1]), text: plain(m[2]) }));
    return { video, music };
  }

  function ago(date, now = Date.now()) {
    const minutes = (Date.parse(date) - now) / 6e4;
    if (!Number.isFinite(minutes)) return '';
    const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
    if (date.length === 10) return format.format(Math.min(0, Math.round((Date.parse(date) - Math.floor(now / 864e5) * 864e5) / 864e5)), 'day');
    if (minutes > -60) return format.format(Math.min(-1, Math.round(minutes)), 'minute');
    if (minutes > -24 * 60) return format.format(Math.round(minutes / 60), 'hour');
    return format.format(Math.round(minutes / 1440), 'day');
  }

  return { projects, readRelease, readChangelog, readBadge, readFeatures, ago };
})();

if (typeof module !== 'undefined') module.exports = MeeTubeReleases;

if (typeof document !== 'undefined') (() => {
  const { projects, readRelease, readChangelog, readBadge, readFeatures, ago } = MeeTubeReleases;
  const fresh = 10 * 60 * 1000;

  async function get(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
      if (!response.ok) throw new Error(url + ': ' + response.status);
      return await response.text();
    } finally {
      clearTimeout(timeout);
    }
  }

  function make(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function fillList(list, items) {
    list.replaceChildren(...items.map(({ title, text }) => {
      const li = make('li');
      if (title) li.append(make('h3', title));
      if (text) li.append(make('p', text));
      return li;
    }));
  }

  function show(platform, release) {
    const put = (area, selector, text) => {
      for (const el of area.querySelectorAll(selector)) { el.textContent = text; el.hidden = !text; }
    };
    for (const area of document.querySelectorAll('[data-platform="' + platform + '"]')) {
      for (const link of area.querySelectorAll('[data-apk]')) {
        const asset = release.assets[link.dataset.apk];
        if (asset) link.href = asset.url;
        // A build this release does not have leaves the list.
        const row = link.closest('.build-list li');
        if (row && Object.keys(release.assets).length) row.hidden = !asset;
      }
      for (const link of area.querySelectorAll('[data-notes]')) link.href = release.notes;
      for (const el of area.querySelectorAll('[data-size]')) el.textContent = release.assets[el.dataset.size]?.size || '';
      put(area, '[data-version]', release.version);
      put(area, '[data-codename]', release.codename);
      put(area, '[data-tagline]', release.tagline);
      put(area, '[data-ago]', ago(release.date));
      put(area, '[data-fixes]', release.fixes ? 'Plus ' + release.fixes + (release.fixes === 1 ? ' fix.' : ' fixes.') : '');

      const news = area.querySelector('[data-news]');
      if (news && release.news.length) fillList(news, release.news.slice(0, 8));

      const sums = area.querySelector('[data-checksums]');
      const files = Object.entries(release.assets).filter(([build, asset]) => build !== 'main' && asset.hash);
      if (sums && files.length) {
        sums.replaceChildren(...files.map(([, asset]) => {
          const row = make('div');
          row.append(make('dt', asset.name), make('dd', asset.hash));
          return row;
        }));
        sums.closest('details').hidden = false;
      }
    }
  }

  async function refresh(platform) {
    const project = projects[platform];
    const key = 'meetube.release.' + platform + '.v1';
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Storage is optional. */ }
    if (saved?.release?.version) {
      show(platform, saved.release);
      if (Date.now() - saved.at < fresh) return;
    }
    try {
      const release = readRelease(JSON.parse(await get('https://api.github.com/repos/yashoncode/' + project.repo + '/releases/latest')), project);
      if (!release) throw new Error('Unreadable release');
      show(platform, release);
      try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), release })); } catch { /* Memory is enough. */ }
    } catch {
      try {
        const release = project.noChangelog
          ? readBadge(await get('https://img.shields.io/github/v/release/yashoncode/' + project.repo + '.json'), project)
          : readChangelog(await get('https://raw.githubusercontent.com/yashoncode/' + project.repo + '/main/CHANGELOG.md'), project);
        if (release && release.version !== saved?.release?.version) show(platform, release);
      } catch { /* The "latest" links in the HTML still work. */ }
    }
  }

  async function refreshFeatures() {
    const lists = document.querySelectorAll('[data-features]');
    if (!lists.length) return;
    try {
      const features = readFeatures(await get('https://raw.githubusercontent.com/yashoncode/meetube/main/FEATURES.md'));
      for (const list of lists) {
        const items = features[list.dataset.features];
        if (items.length > 3) fillList(list, items);
      }
    } catch { /* Keep the list in the HTML. */ }
  }

  refresh('phone');
  refresh('tv');
  refresh('desktop');
  refreshFeatures();
})();
