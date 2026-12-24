/* ============================================================
   BUYMO 認証（フロント）
   - 業務ページにログインゲートをかける
   - 本部のログインは閉鎖（2026-12-24）。本部は https://buymo.me/login（管理者アカウント）を使う
   - 加盟店は、本部が発行したメール＋パスワード（GAS「加盟店アカウント」）で確認する
   - このファイルは公開される。メールアドレスなどの登録情報は書かないこと
   - 会員（お客様）マイページは別方式（member 側で GAS の authcheck を使用）
   ============================================================ */
window.AUTH = (function () {
  'use strict';
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbxO8sl8moAF6lFwliBm-0JQAdJcv17TAcw_gq2KOt-2fPkLqsh1wP3CZE2NJKT62lVBsw/exec';
  var KEY = 'buymo_session';
  var TTL = 8 * 3600 * 1000;

  function now() { return new Date().getTime(); }
  function get() { try { var s = JSON.parse(localStorage.getItem(KEY)); return (s && s.exp > now()) ? s : null; } catch (e) { return null; } }
  function set(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function clear() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function role() { var s = get(); return s ? s.role : null; }
  function token() { var s = get(); return s ? s.token : ''; }

  var HQ_LOGIN = 'https://buymo.me/login?redirect=/admin';
  function home(r) { return r === 'partner' ? 'partner-flow.html' : (r === 'member' ? 'member.html' : HQ_LOGIN); }

  // JSONP（GASからログイン結果を受け取る）
  function jsonp(url, cb) {
    var name = '__buymo_cb_' + Math.random().toString(36).slice(2);
    var s = document.createElement('script');
    var done = false;
    window[name] = function (data) { done = true; try { delete window[name]; } catch (e) { window[name] = undefined; } if (s.parentNode) s.parentNode.removeChild(s); cb(data); };
    s.onerror = function () { if (!done) { done = true; try { delete window[name]; } catch (e) {} if (s.parentNode) s.parentNode.removeChild(s); cb(null); } };
    s.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'callback=' + name;
    (document.body || document.documentElement).appendChild(s);
    setTimeout(function () { if (!done) { s.onerror(); } }, 12000);
  }
  function setSession(email, store) {
    set({ token: 'staff-' + Math.random().toString(36).slice(2), role: 'partner', level: '', name: email, email: email, store: store || '', exp: now() + TTL });
    try { localStorage.setItem('buymo_role', 'partner'); localStorage.setItem('buymo_who', store || ''); } catch (e) {}
  }

  // 加盟店ログイン：GAS「加盟店アカウント」でメール＋パスワードを検証（退会はブロック）
  function login(email, pw, r, cb) {
    email = (email || '').trim();
    pw = (pw || '').trim();
    if (r === 'hq') { cb(false, 'この本部ログインは閉鎖しました。https://buymo.me/login からログインしてください。'); return; }
    if (!email) { cb(false, 'メールアドレスを入力してください'); return; }
    // GAS管理の加盟店アカウント（メール＋パスワード）
    if (!ENDPOINT) { cb(false, '登録されていないメールアドレスです。本部にご確認ください。'); return; }
    if (!pw) { cb(false, 'パスワードを入力してください（本部発行のパスワード）。'); return; }
    jsonp(ENDPOINT + '?action=partner_login&email=' + encodeURIComponent(email) + '&pw=' + encodeURIComponent(pw), function (res) {
      if (res && res.ok) { setSession(email, res.store || ''); cb(true); return; }
      var reason = res && res.reason;
      var msg = reason === 'withdrawn' ? 'このアカウントは退会済みのためログインできません。本部にご確認ください。'
        : reason === 'badpw' ? 'パスワードが違います。もう一度お試しください。'
        : reason === 'notfound' ? '登録されていないメールアドレスです。本部にご確認ください。'
        : '接続できませんでした。通信環境をご確認のうえ、再度お試しください。';
      cb(false, msg);
    });
  }

  function logout() {
    var s = get(); clear();
    try { localStorage.removeItem('buymo_who'); localStorage.removeItem('buymo_role'); } catch (e) {}
    if (ENDPOINT && s) { var x = document.createElement('script'); x.src = ENDPOINT + '?action=logout&t=' + encodeURIComponent(s.token); (document.body || document.documentElement).appendChild(x); }
  }

  function allowed(s, req) {
    if (!s) return false;
    if (!req || req === 'any') return true;
    if (req === 'hqadmin') return s.role === 'hq' && s.level !== 'staff';   // お金の画面：本部の管理者だけ
    if (s.role === 'hq') return true;              // 本部は全権限
    if (req === 'staff') return s.role === 'partner' || s.role === 'hq';
    return s.role === req;
  }
  // 入口（ログイン画面）は、本部・加盟店・お客様で分けている
  function loginPage(req) { return req === 'hq' || req === 'hqadmin' ? HQ_LOGIN : req === 'partner' ? 'partner-login.html' : 'portal-login.html'; }
  function guard(req) {
    var s = get();
    if (allowed(s, req)) return true;
    if (s) { location.replace(home(s.role)); }     // ログイン済だが権限不足→自分のホームへ
    else {                                         // 未ログイン→その画面の入口へ（ログインしたら元の画面に戻る）
      var here = location.pathname.split('/').pop() + location.search;
      var page = loginPage(req);
      location.replace(page === HQ_LOGIN ? page : page + (here ? '?next=' + encodeURIComponent(here) : ''));
    }
    return false;
  }

  // ログアウトリンクの共通処理
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.portal-logout,[data-logout]');
    if (a) { e.preventDefault(); var r = role(); logout(); location.replace(r === 'hq' ? HQ_LOGIN : r === 'partner' ? 'partner-login.html' : 'portal-login.html'); }
  });

  // 本部の管理者か（スタッフは false）。お金の画面・数字の表示を出し分けるのに使う
  function isAdmin() { var s = get(); return !!s && s.role === 'hq' && s.level !== 'staff'; }
  return { login: login, logout: logout, guard: guard, role: role, token: token, get: get, home: home, isAdmin: isAdmin };
})();
