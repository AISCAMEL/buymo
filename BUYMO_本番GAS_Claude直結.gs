/* ============================================================
   BUYMO 本番 GAS — ホームページのチャット・接客アシストを Claude API に直接つなぐ（Claude直結.gs）
   ------------------------------------------------------------
   本番 GAS（サイト・案件ボード）に「新しいファイル」として足す（ファイル名「Claude直結」）。
   元からある「コード.gs」の AI を呼ぶ関数（新しい版は callClaude、古い版は callOpenRouter）の先頭に、次の1行を足す：
       if (typeof claudeDirect_ === 'function' && claudeKey_()) return claudeDirect_(messages, system);
   （このファイルは、ほかのファイルの関数を使わずに動く。本番 GAS の版が違っても使える）
   スクリプトプロパティ ANTHROPIC_API_KEY が入っていれば Claude API、なければ今までどおり OpenRouter を使う。
   CLAUDE_MODEL（任意）：使うモデル。空なら claude-opus-5-5
   ============================================================ */

// スクリプトプロパティを読む（このファイルだけで完結させるため、自前で持つ）
function claudeProp_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }
function claudeKey_() { return claudeProp_('ANTHROPIC_API_KEY'); }

function claudeDirect_(messages, system) {
  var key = claudeKey_();
  if (!key) return null;
  var model = claudeProp_('CLAUDE_MODEL') || 'claude-opus-5-5';
  // 会話は user から始め、同じ役割が続くときはまとめる
  var msgs = [];
  (messages || []).forEach(function (m) {
    var role = m && m.role === 'assistant' ? 'assistant' : 'user';
    var text = String((m && m.content) || '').trim();
    if (!text) return;
    if (!msgs.length && role === 'assistant') return;
    var last = msgs[msgs.length - 1];
    if (last && last.role === role) last.content += '\n' + text;
    else msgs.push({ role: role, content: text });
  });
  if (!msgs.length) return null;
  try {
    var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01'
      },
      payload: JSON.stringify({
        model: model,
        max_tokens: 2000,
        system: String(system || ''),
        output_config: { effort: 'low' },   // チャットの短い受け答え：速く・安く
        fallbacks: 'default',
        messages: msgs
      }),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    if (code !== 200) {
      Logger.log('Claude API ' + code + ': ' + res.getContentText().slice(0, 300));
      return null;
    }
    var data = JSON.parse(res.getContentText());
    if (data.stop_reason === 'refusal') return 'すみません、その内容にはお答えできません。車の売却や査定のことなら、お気軽にどうぞ。';
    var text = (data.content || []).filter(function (b) { return b.type === 'text'; })
      .map(function (b) { return b.text; }).join('').trim();
    return text || null;
  } catch (e) {
    Logger.log('claudeDirect_: ' + e.message);
    return null;
  }
}

// エディタから実行：Claude API につながるか（ログに返事が出ればOK）
function testClaudeDirect() {
  var k = claudeKey_();
  if (!k) { Logger.log('✗ スクリプトプロパティ ANTHROPIC_API_KEY が入っていません'); return; }
  if (k.indexOf('sk-ant-') !== 0) Logger.log('⚠ ANTHROPIC_API_KEY の値が sk-ant- で始まっていません。コピーし直してください');
  var a = claudeDirect_([{ role: 'user', content: '動作確認です。「OK」とだけ答えてください。' }], 'あなたは動作確認の係です。');
  Logger.log(a ? '✓ Claude API の返事：' + a : '✗ 返事がありません（キー・残高を確認）');
  // AI を呼ぶ関数（新しい版は callClaude、古い版は callOpenRouter）に1行を足したかの確認
  var name = typeof callClaude === 'function' ? 'callClaude' : typeof callOpenRouter === 'function' ? 'callOpenRouter' : '';
  if (!name) {
    Logger.log('★ コード.gs に callClaude も callOpenRouter も見つかりません。「openrouter」で検索して、その少し上の function の行を教えてください');
    return;
  }
  var src = String(name === 'callClaude' ? callClaude : callOpenRouter);
  Logger.log(src.indexOf('claudeDirect_') >= 0
    ? '✓ ' + name + ' から Claude API を使う設定になっています（ホームページのチャットは Claude で動きます）'
    : '★ コード.gs の「function ' + name + '(messages, system) {」のすぐ下の行に、1行を足してください');
}
