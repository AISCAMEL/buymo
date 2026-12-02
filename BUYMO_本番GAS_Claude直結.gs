/* ============================================================
   BUYMO 本番 GAS — ホームページのチャット・接客アシストを Claude API に直接つなぐ（Claude直結.gs）
   ------------------------------------------------------------
   ■ 使い方（このファイルを貼るだけ。「コード.gs」は変えなくてよい）
     1. 本番 GAS に「新しいファイル」を作る（名前「Claude直結」）→ このファイルを全部貼って保存
        ※ 左のファイル一覧で、このファイルが「コード」より下にあること（新しく作ると自動で下になる）
     2. スクリプトプロパティに ANTHROPIC_API_KEY（sk-ant- で始まる Claude のキー）を入れる
     3. 関数 testClaudeDirect を実行 → ログに「✓」が2つ出ればOK
     4. 「デプロイを管理」→ 鉛筆 →「新バージョン」
   ■ しくみ
     GAS は、あとのファイルにある同じ名前の関数が優先される。このファイルで、チャットの AI を呼ぶ関数
     （古い版の名前 callOpenRouter と、新しい版の名前 callClaude）を定義し直して、Claude API を使う。
     ANTHROPIC_API_KEY が空なら、今までどおり OpenRouter（OPENROUTER_API_KEY）を使う。
   ■ スクリプトプロパティ
     ANTHROPIC_API_KEY : Claude API のキー（必須）
     CLAUDE_MODEL      : 使うモデル（任意。空なら claude-opus-5-5）
   ============================================================ */

// スクリプトプロパティを読む（ほかのファイルの関数を使わずに動くよう、自前で持つ）
function claudeProp_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }
function claudeKey_() { return claudeProp_('ANTHROPIC_API_KEY'); }

// ---------- チャットの AI を呼ぶ関数（コード.gs の同じ名前の関数より優先される） ----------
function callOpenRouter(messages, system) { return aiChat_(messages, system); }   // 古い版の名前
function callClaude(messages, system) { return aiChat_(messages, system); }       // 新しい版の名前

function aiChat_(messages, system) {
  if (claudeKey_()) {
    var a = claudeDirect_(messages, system);
    if (a) return a;
    // Claude が答えられなかったとき、OpenRouter のキーがあればそちらで答える
  }
  return openRouterChat_(messages, system);
}

// ---------- Claude API ----------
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

// ---------- OpenRouter（ANTHROPIC_API_KEY が空のときだけ使う。今までと同じ呼び方） ----------
function openRouterChat_(messages, system) {
  var key = claudeProp_('OPENROUTER_API_KEY');
  if (!key) return null;
  var model = (typeof OPENROUTER_MODEL !== 'undefined' && OPENROUTER_MODEL) ? OPENROUTER_MODEL : 'anthropic/claude-haiku-4-5';
  try {
    var resp = UrlFetchApp.fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'post',
      headers: {
        'Authorization': 'Bearer ' + key,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://buymo.me',
        'X-Title': 'BUYMO Chat'
      },
      payload: JSON.stringify({
        model: model,
        max_tokens: 400,
        temperature: 0.7,
        messages: [{ role: 'system', content: String(system || '') }].concat(messages || [])
      }),
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) {
      Logger.log('OpenRouter ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 300));
      return null;
    }
    var d = JSON.parse(resp.getContentText());
    return (d.choices && d.choices[0]) ? d.choices[0].message.content : null;
  } catch (e) {
    Logger.log('openRouterChat_: ' + e.message);
    return null;
  }
}

// ---------- エディタから実行：つながっているかの確認 ----------
function testClaudeDirect() {
  var k = claudeKey_();
  if (!k) { Logger.log('✗ スクリプトプロパティ ANTHROPIC_API_KEY が入っていません'); return; }
  if (k.indexOf('sk-ant-') !== 0) Logger.log('⚠ ANTHROPIC_API_KEY の値が sk-ant- で始まっていません。コピーし直してください');
  var a = claudeDirect_([{ role: 'user', content: '動作確認です。「OK」とだけ答えてください。' }], 'あなたは動作確認の係です。');
  Logger.log(a ? '✓ Claude API の返事：' + a : '✗ Claude API から返事がありません（キー・残高を確認）');
  // チャットが、このファイルの関数を使っているか（このファイルが「コード」より下にあるか）
  var mine = String(callOpenRouter).indexOf('aiChat_') >= 0 && String(callClaude).indexOf('aiChat_') >= 0;
  Logger.log(mine
    ? '✓ ホームページのチャットは Claude API で動きます'
    : '★ 左のファイル一覧で「Claude直結」を「コード」より下に動かしてください（ファイル名の横の「︙」→「下に移動」）');
}
