// 配信中でチャットが流れているライブの候補を出す（ID・視聴者数の文字だけ。題名や名前は出さない）。使い方: node find_live.js <検索語>
const { start, tempProfile } = require('./floorp');
(async () => {
  const s = await start({ profile: tempProfile(), addon: null }); const d = s.d;
  try { await d.get('https://www.youtube.com/results?search_query=' + encodeURIComponent(process.argv[2]) + '&sp=EgJAAQ%253D%253D'); await d.sleep(4000); console.log('URL:', (await d.getCurrentUrl()).split('?')[0]);
    console.log((await d.executeScript(`return [...document.querySelectorAll('ytd-video-renderer')].slice(0,10).map(e=>{const a=e.querySelector('a#thumbnail,a[href*="watch"]');const m=/v=([\\w-]{11})/.exec(a?a.href:'');const t=(e.querySelector('#metadata-line')||{}).textContent||'';return (m?m[1]:'?')+' '+t.replace(/\\s+/g,' ').trim()})`)).join('\n'));
  } finally { await s.stop(); } })().catch(e => { console.error(e.message); process.exit(1); });
