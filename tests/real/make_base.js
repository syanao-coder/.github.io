// AdGuard（addons.mozilla.org の公式版・ext/sum で照合）を入れ、フィルターの読み込みまで済ませたひな形プロファイルを作る
const { start, T } = require('./floorp'); const path = require('path'), fs = require('fs');
(async () => {
  const dir = path.resolve(process.argv[2] || path.join(T, 'profile-base'));
  if (fs.existsSync(dir)) throw new Error('すでにある: ' + dir);
  const s = await start({ profile: dir, addon: null }); const d = s.d;
  try {
    const main = await d.getWindowHandle(); await d.installAddon(path.join(T, 'ext/adguard.xpi'), false);
    let last = '';
    for (let i = 0; i < 60; i++) {
      await d.sleep(1000); let now = [];
      for (const h of await d.getAllWindowHandles()) { await d.switchTo().window(h); now.push(await d.getCurrentUrl() + ' | ' + await d.getTitle()); }
      if (now.join() !== last) { last = now.join(); console.log(i + 1 + '秒', now); }
      if (i > 5 && !now.some(x => /post-install/.test(x))) break;
    }
    for (const h of await d.getAllWindowHandles()) if (h !== main) { await d.switchTo().window(h); fs.writeFileSync(path.join(T, 'out-base.png'), await d.takeScreenshot(), 'base64'); await d.close(); }
    await d.switchTo().window(main);
  } finally { await s.stop(); }
})().catch(e => { console.error(e); process.exit(1); });
