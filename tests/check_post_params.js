// 投稿の準備（chat_fetcher_main.js の loadPostParams）を偽の応答で確かめる（v2.20.2）。通信も投稿もしない。
// 使い方: node tests/check_post_params.js [エンジンのパス]
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(process.argv[2] || path.join(__dirname, '../addon/chat_fetcher_main.js'), 'utf8').replace(/\r\n/g, '\n');
function fn(head) { const i = src.indexOf(head); if (i < 0) throw new Error('見つからない: ' + head); return src.slice(i, src.indexOf('\n  }\n', i) + 5); }
const run = async (lcr, cookie = true) => {
  const f = new Function('fetchTimed', 'findInitialData', 'hasAuthCookie', 'cfgFromHtml', 'cfgFromPage', 'postParams', 'POST_TIMEOUT_MS',
    fn('  function plainText(') + fn('  function histFind(') + fn('  async function loadPostParams(') + 'return loadPostParams("x");');
  return f(async () => ({ res: { ok: true }, body: '' }), () => ({ contents: { liveChatRenderer: lcr } }), () => cookie, () => ({}), () => ({}), new Map(), 1);
};
const btn = ep => ({ button: { buttonRenderer: { navigationEndpoint: ep } } });
const input = { liveChatMessageInputRenderer: { sendButton: { buttonRenderer: { serviceEndpoint: { sendLiveChatMessageEndpoint: { params: 'P' } } } }, inputField: { liveChatTextInputFieldRenderer: { placeholder: { runs: [{ text: 'チャット...' }] } } } } };
const CASES = [
  ['チャンネルなし → その理由', { actionPanel: { messageRenderer: btn({ channelCreationFormEndpoint: {} }) } }, true, r => !r.canPost && !r.needLogin && /チャンネルがない/.test(r.reason)],
  ['文面あり → YouTube の文面のまま', { actionPanel: { liveChatRestrictedParticipationRenderer: { message: { runs: [{ text: 'メンバー限定' }] } } } }, true, r => !r.canPost && r.reason === 'メンバー限定'],
  ['文面なし → 従来の理由', { actionPanel: { messageRenderer: btn({ urlEndpoint: {} }) } }, true, r => !r.canPost && r.reason === 'この配信には今は投稿できません'],
  ['actionPanel なし → 従来の理由', {}, true, r => !r.canPost && /^ログインしていないか/.test(r.reason)],
  ['投稿できる', { actionPanel: input }, true, r => r.canPost && r.params === 'P' && r.placeholder === 'チャット...'],
  ['ログインなし → needLogin', { actionPanel: input }, false, r => !r.canPost && r.needLogin === true],
];
(async () => { let ng = 0; for (const [n, l, c, ok] of CASES) { const r = await run(l, c); const o = ok(r); if (!o) ng++; console.log(o ? '合格  ' : '不合格', n, o ? '' : JSON.stringify(r.reason)); } process.exit(ng ? 1 : 0); })();
