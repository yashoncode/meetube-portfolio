// node releases.test.js   (checks the parsers against what is on GitHub right now)
const assert = require('assert');
const { projects, readRelease, readChangelog, readBadge, readFeatures, ago } = require('./releases.js');
const get = async url => { const r = await fetch(url); assert(r.ok, url + ' ' + r.status); return r; };

(async () => {
  for (const [platform, project] of Object.entries(projects)) {
    const raw = await (await get('https://api.github.com/repos/yashoncode/' + project.repo + '/releases/latest')).json();
    const release = readRelease(raw, project);
    assert(release, platform + ' release was rejected');
    assert(release.assets.main?.hash, platform + ' has no main file');
    assert(release.news.length, platform + ' has no news');
    assert(!JSON.stringify(release.news).match(/\*\*|\]\(|\(#/), 'markdown left in the news');
    console.log(platform, release.version, release.codename, '|', release.tagline, '|', ago(release.date), '|', Object.keys(release.assets).join(' '), '| fixes', release.fixes);
    console.log(release.news);
    assert.strictEqual(readRelease({ ...raw, prerelease: true }, project), null);
    assert(!readRelease({ ...raw, assets: raw.assets.map(a => ({ ...a, browser_download_url: 'https://evil.example/' + a.name })) }, project).assets.main);
  }
  for (const [platform, project] of Object.entries(projects)) {
    if (project.noChangelog) {
      assert(readBadge(await (await get('https://img.shields.io/github/v/release/yashoncode/' + project.repo + '.json')).text(), project)?.version, platform + ' badge was not read');
      continue;
    }
    const log = readChangelog(await (await get('https://raw.githubusercontent.com/yashoncode/' + project.repo + '/main/CHANGELOG.md')).text(), project);
    assert(log?.date && log.news.length && log.tagline, platform + ' changelog was not read');
    console.log(platform, 'changelog', log.version, log.codename, '|', log.tagline, '|', ago(log.date), '| news', log.news.length, '| fixes', log.fixes);
  }
  const features = readFeatures(await (await get('https://raw.githubusercontent.com/yashoncode/meetube/main/FEATURES.md')).text());
  assert(features.video.length > 8 && features.music.length > 8, JSON.stringify(features));
  console.log(features.video.map(f => f.title), features.music.map(f => f.title));
  const files = ['windows-x64-setup.exe', 'windows-x64-setup.exe.sha256', 'windows-x64.zip', 'linux-x86_64.tar.gz', 'macos12-arm64.dmg', 'macos12-x86_64.dmg'];
  const next = readRelease({ tag_name: 'v0.2.0', assets: files.map(f => 'MeeTube-0.2.0-' + f).map(name => ({ name, size: 1e6, browser_download_url: 'https://github.com/yashoncode/meetube-desktop/releases/download/v0.2.0/' + name })) }, projects.desktop);
  assert.deepStrictEqual(Object.keys(next.assets), ['windows', 'portable', 'linux', 'mac', 'mac-intel', 'main']);
  assert.strictEqual(ago('2026-01-01T00:00:00Z', Date.parse('2026-01-01T05:00:00Z')), '5 hours ago');
  assert.strictEqual(ago('2026-01-01T00:00:00Z', Date.parse('2026-01-02T01:00:00Z')), 'yesterday');
  assert.strictEqual(ago('2026-01-01', Date.parse('2026-01-01T20:00:00Z')), 'today');
  assert.strictEqual(ago('2026-01-01', Date.parse('2026-01-03T01:00:00Z')), '2 days ago');
  assert.strictEqual(ago(null), '');
  console.log('ok');
})();
