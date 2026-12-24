/* ============================================================
   BUYMO 本部システム 共通モジュール（HQ）
   - 案件データ（buymo_cases）と加盟店（buymo_stores）を localStorage で共有
   - ENDPOINT 設定時は GAS と読み書き（doGet action=cases / doPost type:"case"）
   - 各HQ画面（ダッシュボード/ボード/リード/加盟店/レポート）が利用
   ============================================================ */
window.HQ = (function () {
  'use strict';
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbxO8sl8moAF6lFwliBm-0JQAdJcv17TAcw_gq2KOt-2fPkLqsh1wP3CZE2NJKT62lVBsw/exec';
  // 機密GET用のアクセスキー（本部/加盟店端末に保存）。未設定なら空＝従来動作。
  // GAS側でScript Property「API_SECRET」を設定した場合のみ有効になります。
  function keyQS() { try { var k = localStorage.getItem('buymo_api_key') || ''; return k ? ('&key=' + encodeURIComponent(k)) : ''; } catch (e) { return ''; } }
  var STAGES = ['新規受付', '査定中', '商談中', '後追い', '契約', '入金待ち', '完了', '失注'];
  var WON = ['契約', '入金待ち', '完了'];
  var CKEY = 'buymo_cases', SKEY = 'buymo_stores';

  /* ============================================================
     料金設定（将来ここを書き換えるだけで全画面に反映）
     ・franchiseMonthly … 加盟店の月額（積立）標準額
     ・auctionSystemFee … オークション システム利用料（出品代行）
     ・directHqFee ……… 直販の本部手数料（一律・税抜）
     ・auctionRate …… オークション成約手数料（粗利 × 率）
     ============================================================ */
  var FEES = {
    franchiseMonthly: 55000, // 加盟店 月額（税別）＝月会費33,000＋オークションシステム利用料22,000
    auctionSystemFee: 10000, // オークション 出品代行費（税抜）※旧システム利用料を¥10,000に統合
    directHqFee: 30000,      // 直販 本部手数料（一律・税抜）
    auctionRate: 0.05,       // オークション 成約手数料＝粗利 × 5%
    transferFee: 550         // 加盟店への振込手数料（清算時に差引）
  };

  /* ============================================================
     共有カレンダー（本部・加盟店で同じGoogleカレンダーを表示）
     設定方法：
       1) Googleカレンダーを1つ作成（例：「BUYMO 本部・加盟店 共有」）
       2) 設定 → 「予定のアクセス権限」で共有範囲を決める
          ・全加盟店に見せる → 「一般公開して誰でも利用（予定の表示のみ）」
            もしくは 各加盟店のGoogleアカウントに「予定の表示（すべての詳細）」で共有
       3) 設定 → 「カレンダーの統合」→「カレンダーID」をコピーして下の id に貼付
       ※ id が空の間は、画面に設定手順カードが表示されます。
     ============================================================ */
  var CALENDAR = {
    id: '',              // 例: 'abcd1234@group.calendar.google.com'（空だと設定手順を表示）
    timezone: 'Asia/Tokyo',
    mode: 'MONTH',       // MONTH / WEEK / AGENDA
    height: 600
  };

  function calendarEmbedUrl() {
    if (!CALENDAR.id) return '';
    var p = 'src=' + encodeURIComponent(CALENDAR.id) +
      '&ctz=' + encodeURIComponent(CALENDAR.timezone) +
      '&mode=' + encodeURIComponent(CALENDAR.mode) +
      '&showTitle=0&showPrint=0&showTabs=1&showCalendars=0&showTz=0';
    return 'https://calendar.google.com/calendar/embed?' + p;
  }

  // 共有カレンダーを指定要素に描画。id未設定なら設定手順を表示。
  function mountCalendar(elId) {
    var host = (typeof elId === 'string') ? document.getElementById(elId) : elId;
    if (!host) return;
    var url = calendarEmbedUrl();
    if (url) {
      var addLink = 'https://calendar.google.com/calendar/u/0/r?cid=' + encodeURIComponent(CALENDAR.id);
      host.innerHTML =
        '<div class="cal-embed">' +
          '<iframe src="' + url + '" title="共有カレンダー" loading="lazy" ' +
            'style="border:0;width:100%;height:' + CALENDAR.height + 'px;border-radius:12px;"></iframe>' +
        '</div>' +
        '<div class="cal-actions">' +
          '<a class="cal-open" href="' + addLink + '" target="_blank" rel="noopener">＋ Googleカレンダーで予定を追加/開く</a>' +
        '</div>';
    } else {
      host.innerHTML =
        '<div class="cal-setup">' +
          '<p class="cal-setup-t">共有カレンダー（本部・加盟店）を表示するには初期設定が必要です</p>' +
          '<ol class="cal-setup-steps">' +
            '<li>Googleカレンダーで共有用カレンダーを1つ作成（例：「BUYMO 本部・加盟店 共有」）</li>' +
            '<li>カレンダー設定 →「予定のアクセス権限」で共有範囲を設定<br>' +
              '<span class="cal-setup-sub">全加盟店に見せる場合：「一般公開して予定の表示のみ」、または各加盟店のGoogleアカウントへ「予定の表示（すべての詳細）」で共有</span></li>' +
            '<li>設定 →「カレンダーの統合」→「カレンダーID」をコピー</li>' +
            '<li><code>assets/js/hq-common.js</code> の <code>CALENDAR.id</code> にIDを貼り付け（1か所）</li>' +
          '</ol>' +
          '<p class="cal-setup-note">設定後、本部・加盟店の両ダッシュボードに同じ共有カレンダーが表示されます。本部が予定を追加、加盟店は閲覧（共有設定次第で追加も可）。</p>' +
        '</div>';
    }
  }

  function seedCases() {
    return [
      { id: 'CS-7001', date: '2026/06/27', name: '佐藤 様', tel: '090-1111-2222', email: 'sato@example.com', genre: '廃車', assignee: 'いわき店', stage: '新規受付', amount: 0, memo: '不動車・引取希望' },
      { id: 'CS-7002', date: '2026/06/26', name: '田中 様', tel: '080-2222-3333', email: 'tanaka@example.com', genre: '事故車', assignee: 'いわき店', stage: '査定中', amount: 120000, memo: '前方損傷' },
      { id: 'CS-7003', date: '2026/06/25', name: '鈴木 様', tel: '070-3333-4444', email: 'suzuki@example.com', genre: 'SUV', assignee: '郡山店', stage: '商談中', amount: 1820000, memo: '他社相見積中' },
      { id: 'CS-7004', date: '2026/06/23', name: '山田 様', tel: '090-4444-5555', email: 'yamada@example.com', genre: '軽', assignee: 'いわき店', stage: '契約', amount: 740000, memo: '' },
      { id: 'CS-7005', date: '2026/06/21', name: '高橋 様', tel: '080-5555-6666', email: 'takahashi@example.com', genre: 'EV', assignee: '郡山店', stage: '入金待ち', amount: 1180000, memo: '書類待ち' },
      { id: 'CS-7006', date: '2026/06/18', name: '伊藤 様', tel: '070-6666-7777', email: 'ito@example.com', genre: 'セダン', assignee: 'いわき店', stage: '完了', amount: 1500000, memo: '' },
      { id: 'CS-7007', date: '2026/06/16', name: '渡辺 様', tel: '080-7777-8888', email: 'watanabe@example.com', genre: '軽トラ', assignee: '郡山店', stage: '査定中', amount: 0, memo: '連絡つかず・再架電要' }
    ];
  }
  function seedStores() {
    return [
      { name: 'いわき店', area: '福島県いわき市', tel: '0246-00-0000', email: '', slack: '', status: '稼働中' },
      { name: '郡山店',   area: '福島県郡山市',  tel: '024-000-0000', email: '', slack: '', status: '稼働中' },
      { name: '仙台店',   area: '宮城県仙台市',  tel: '022-000-0000', email: '', slack: '', status: '準備中' }
    ];
  }
  function readLS(k, seed) { try { var a = JSON.parse(localStorage.getItem(k)); return (a && a.length) ? a : seed(); } catch (e) { return seed(); } }

  function loadCases(cb) {
    // ① まず手元のデータを即表示（体感速度）② 裏でサーバー最新を取得できたら再表示
    cb(readLS(CKEY, seedCases));
    if (!ENDPOINT) return;
    fetch(ENDPOINT + '?action=cases' + keyQS())
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var list = (d && d.length) ? d : [];
        if (list.length) { saveCases(list); cb(list); } // サーバーに実データがある時だけ更新
      })
      .catch(function () {});
  }
  function getCasesLS() { return readLS(CKEY, seedCases); }
  function saveCases(arr) { try { localStorage.setItem(CKEY, JSON.stringify(arr)); } catch (e) {} }
  /* 売却申請（清算）履歴を GAS「売却申請」シートから取得。未接続時は空配列。 */
  function loadSales(cb) {
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=sales' + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb(Array.isArray(d) ? d : []); })
        .catch(function () { cb([]); });
    } else { cb([]); }
  }
  /* 加盟店 支払い/積立（hq-payments）をシートと同期。未接続時は localStorage のみ。 */
  function loadPayments(cb) {
    var local = {}; try { local = JSON.parse(localStorage.getItem('buymo_payments')) || {}; } catch (e) {}
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=payments' + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && !d.error && typeof d === 'object' && !Array.isArray(d)) ? d : local); })
        .catch(function () { cb(local); });
    } else { cb(local); }
  }
  function savePayment(store, data) {
    if (!ENDPOINT || !store) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'payment_save', token: authToken(), store: store, data: data }) }).catch(function () {});
  }
  function upsertCase(c) {
    var arr = getCasesLS();
    var i = -1, k; for (k = 0; k < arr.length; k++) if (arr[k].id === c.id) { i = k; break; }
    if (i >= 0) { var m; for (m in c) arr[i][m] = c[m]; } else { arr.unshift(c); }
    saveCases(arr); postCase(c);
  }
  function deleteCase(id) {
    saveCases(getCasesLS().filter(function (c) { return c.id !== id; }));
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'case_delete', token: authToken(), id: id }) }).catch(function () {});
  }
  function authToken() { return (window.AUTH && AUTH.token) ? AUTH.token() : ''; }

  /* ===== オークション出品・清算データ（案件ごと・本部/加盟店で共有）=====
     GAS「オークション」シートに case id をキーに保存。localStorage即時 → 裏でサーバー同期。
     data: {venue, transport, dropoffDate, listWeek, status, result, venueFee, rolloverFrom, saleMethod, salePrice, ...} */
  function loadAuction(id, cb) {
    var lk = 'buymo_auction_' + id;
    var local = {}; try { local = JSON.parse(localStorage.getItem(lk)) || {}; } catch (e) {}
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=auction&id=' + encodeURIComponent(id) + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && !d.error && typeof d === 'object' && !Array.isArray(d)) ? d : local); })
        .catch(function () { cb(local); });
    } else cb(local);
  }
  function saveAuction(id, data) {
    try { localStorage.setItem('buymo_auction_' + id, JSON.stringify(data)); } catch (e) {}
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'auction_save', token: authToken(), id: id, data: data }) }).catch(function () {});
  }
  // 本部の可視化用：全オークションデータ（[{id, ...data}]）
  function loadAuctions(cb) {
    if (!ENDPOINT) { cb([]); return; }
    fetch(ENDPOINT + '?action=auctions' + keyQS())
      .then(function (r) { return r.json(); })
      .then(function (d) { cb(Array.isArray(d) ? d : []); })
      .catch(function () { cb([]); });
  }

  /* ===== 加盟店募集 教育ファネル ===== */
  function loadRecruitLeads(cb) {
    if (!ENDPOINT) { cb([]); return; }
    fetch(ENDPOINT + '?action=recruit_leads' + keyQS())
      .then(function (r) { return r.json(); })
      .then(function (d) { cb(Array.isArray(d) ? d : []); })
      .catch(function () { cb([]); });
  }
  function saveRecruitLead(id, data) {
    if (!ENDPOINT || !id) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'recruit_lead', token: authToken(), id: id, data: data }) }).catch(function () {});
  }
  function loadRecruitConfig(cb) {
    var local = {}; try { local = JSON.parse(localStorage.getItem('buymo_recruit_cfg')) || {}; } catch (e) {}
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=recruit_config' + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && !d.error && typeof d === 'object' && !Array.isArray(d)) ? d : local); })
        .catch(function () { cb(local); });
    } else cb(local);
  }
  function saveRecruitConfig(data) {
    try { localStorage.setItem('buymo_recruit_cfg', JSON.stringify(data)); } catch (e) {}
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'recruit_config', token: authToken(), data: data }) }).catch(function () {});
  }

  /* ===== 紹介手数料（リード引き受け 1件¥1,000）=====
     加盟店が案件を引き受けたら1件分を記録。localStorageで即時管理し、
     GAS接続時は type:'referral_fee' も送信（サーバー側で月末請求に集計）。 */
  function loadReferrals() { try { return JSON.parse(localStorage.getItem('buymo_referrals')) || []; } catch (e) { return []; } }
  function saveReferrals(a) { try { localStorage.setItem('buymo_referrals', JSON.stringify(a)); } catch (e) {} }
  function getReferrals(partner) { var a = loadReferrals(); return partner ? a.filter(function (r) { return r.partner === partner; }) : a; }
  function addReferral(partner, caseId, amount) {
    var a = loadReferrals();
    if (a.some(function (r) { return String(r.caseId) === String(caseId); })) return false; // 1案件1回
    var d = new Date(); function p(n) { return ('0' + n).slice(-2); }
    var rec = { partner: partner || '', caseId: caseId, amount: Number(amount) || 1000,
      date: d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()),
      month: d.getFullYear() + '-' + p(d.getMonth() + 1) };
    a.push(rec); saveReferrals(a);
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'referral_fee', token: authToken(), partner: rec.partner, caseId: caseId, amount: rec.amount, date: rec.date }) }).catch(function () {});
    return true;
  }

  function postCase(c) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'case', token: authToken(), id: c.id, name: c.name, phone: c.tel, email: c.email, genre: c.genre, assignee: c.assignee, stage: c.stage, amount: c.amount, memo: c.memo,
        saleMethod: c.saleMethod || '', salePrice: c.salePrice || 0, shipping: c.shipping || 0, claimCost: c.claimCost || 0, reListFee: c.reListFee || 0, reListed: c.reListed ? 1 : 0,
        hqFee: c.hqFee || 0, partnerNet: c.partnerNet || 0, saleApplied: c.saleApplied ? 1 : 0, saleAppliedAt: c.saleAppliedAt || '' }) }).catch(function () {});
  }

  /* 売却申請（加盟店→本部）。GAS「売却申請」シートに記録＋本部へメール通知。 */
  function postSaleApplication(c) {
    if (!ENDPOINT) return;
    var r = calcSale(c);
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'sale_apply', token: authToken(), id: c.id, name: c.name || '', assignee: c.assignee || '',
        method: r.method, buyP: r.buyP, salePrice: r.saleP, profit: r.profit, agencyFee: r.agencyFee, commission: r.commission,
        shipping: r.shipping, claimCost: r.claimCost, reListFee: r.reListFee, hqFee: r.hqFee, partnerNet: r.partnerNet, at: c.saleAppliedAt || '' }) }).catch(function () {});
  }

  /* 売却手数料の計算（本部手数料・加盟店取り分）— board.js と書類発行で共通利用 */
  function calcSale(c) {
    var method = (c && c.saleMethod) || '';
    var buyP = Number(c && c.amount) || 0;
    var saleP = Number(c && c.salePrice) || 0;
    var profit = saleP - buyP;
    var shipping = Number(c && c.shipping) || 0;
    var claimCost = Number(c && c.claimCost) || 0;
    var reListFee = (c && c.reListed) ? (Number(c.reListFee) || 0) : 0;
    var venueFee = Number(c && c.venueFee) || 0;        // 会場費（オークション会場に支払う）
    var actual = shipping + claimCost + reListFee;       // 実費（陸送・クレーム・再出品）
    var agencyFee = 0, commission = 0, hqFee = 0, transferFee = 0, partnerNet = 0;
    if (method === '直販') {
      hqFee = FEES.directHqFee; // 一律（税抜）
      partnerNet = profit - hqFee;
    } else if (method === 'オークション') {
      agencyFee = FEES.auctionSystemFee;  // 出品代行費（税抜）
      commission = Math.round(Math.max(0, profit) * FEES.auctionRate); // 成約手数料＝粗利×5%
      transferFee = FEES.transferFee;     // 振込手数料
      hqFee = agencyFee + commission;     // BUYMO本部の収益（手数料合計）
      // 加盟店お渡し額（振込額）＝落札額 − 会場費 − 実費 − 出品代行費 − 成約手数料 − 振込手数料
      partnerNet = saleP - venueFee - actual - agencyFee - commission - transferFee;
    }
    return { method: method, buyP: buyP, saleP: saleP, profit: profit, agencyFee: agencyFee, commission: commission,
      shipping: shipping, claimCost: claimCost, reListFee: reListFee, venueFee: venueFee, actual: actual,
      transferFee: transferFee, hqFee: hqFee, partnerNet: partnerNet };
  }
  // 売却の申請が必要な状態か（売却方法を選択済みだが未申請）
  function needsSaleApp(c) { return !!(c && c.saleMethod && !c.saleApplied); }

  function note(id, text) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'note', token: (window.AUTH && AUTH.token) ? AUTH.token() : '', id: id, text: text }) }).catch(function () {});
  }
  function postFollowup(caseId, fuId, at, template, msg) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'followup', token: authToken(), caseId: caseId, fuId: fuId, at: at, template: template, msg: msg }) }).catch(function () {});
  }

  function getStores() { return readLS(SKEY, seedStores); }
  function saveStores(arr) { try { localStorage.setItem(SKEY, JSON.stringify(arr)); } catch (e) {} }
  function postStore(s) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'store', token: authToken(), name: s.name, area: s.area, tel: s.tel, email: s.email || '', slack: s.slack || '', status: s.status }) }).catch(function () {});
  }
  // 加盟店ごとの書類・情報（契約書/免許証/保証人/古物商）。免許証等はDrive等のリンクで管理。
  function loadPartnerDocs(store, cb) {
    var lk = 'buymo_docs_' + store;
    var local = {}; try { local = JSON.parse(localStorage.getItem(lk)) || {}; } catch (e) {}
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=partner_docs&store=' + encodeURIComponent(store) + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && !d.error && typeof d === 'object') ? d : local); })
        .catch(function () { cb(local); });
    } else cb(local);
  }
  function savePartnerDocs(store, data) {
    try { localStorage.setItem('buymo_docs_' + store, JSON.stringify(data)); } catch (e) {}
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'partner_docs', token: authToken(), store: store, data: data }) }).catch(function () {});
  }
  // 加盟店ごとの進捗カルテ（研修状況/違反/本部コメント/総合ステータス）。本部で編集し共有。
  function loadPartnerProgress(store, cb) {
    var lk = 'buymo_progress_' + store;
    var local = {}; try { local = JSON.parse(localStorage.getItem(lk)) || {}; } catch (e) {}
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=partner_progress&store=' + encodeURIComponent(store) + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && !d.error && typeof d === 'object' && !Array.isArray(d)) ? d : local); })
        .catch(function () { cb(local); });
    } else cb(local);
  }
  function savePartnerProgress(store, data) {
    try { localStorage.setItem('buymo_progress_' + store, JSON.stringify(data)); } catch (e) {}
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'partner_progress', token: authToken(), store: store, data: data }) }).catch(function () {});
  }
  // 加盟店 コンテンツ閲覧履歴（本部が閲覧）
  function loadPartnerViews(store, cb, limit) {
    if (!ENDPOINT) { cb([]); return; }
    fetch(ENDPOINT + '?action=partner_views&store=' + encodeURIComponent(store) + '&limit=' + (limit || 80) + keyQS())
      .then(function (r) { return r.json(); })
      .then(function (d) { cb(Array.isArray(d) ? d : []); })
      .catch(function () { cb([]); });
  }
  // 加盟店ポータルの閲覧を記録（role=partner のとき自動送信・1ページ30分に1回）
  function logView(item, kind) {
    try {
      if (!ENDPOINT) return;
      var s = (window.AUTH && AUTH.get) ? AUTH.get() : null;
      if (!s || s.role !== 'partner' || !s.store) return;
      var it = item || document.title || location.pathname;
      var mk = 'buymo_vlog_' + s.store + '_' + it;
      var lastT = 0; try { lastT = Number(localStorage.getItem(mk)) || 0; } catch (e) {}
      if (Date.now() - lastT < 30 * 60 * 1000) return; // 30分デデュープ
      try { localStorage.setItem(mk, String(Date.now())); } catch (e) {}
      fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ type: 'partner_view', token: authToken(), store: s.store, item: it, kind: kind || 'page' }) }).catch(function () {});
    } catch (e) {}
  }
  // 店舗を削除（一覧＝localStorageから除去し、シートの店舗レジストリからも削除）
  function deleteStore(name) {
    saveStores(getStores().filter(function (s) { return s.name !== name; }));
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'store_delete', token: authToken(), name: name }) }).catch(function () {});
  }

  /* 本部→加盟店 お知らせ */
  var NKEY = 'buymo_notices';
  function seedNotices() {
    return [
      { id: 'N-1004', t: '【重要】査定金額は根拠の提示を徹底してください', b: '提示時は装備・人気・相場の根拠を一言添えると成約率・満足度が上がります。減点項目は出品票にも正直に記載し、クレームを防ぎましょう。', lv: 'warn', date: '2026/06/26' },
      { id: 'N-1003', t: 'ジャンル別LP・地域別LPを大幅拡充しました', b: '廃車・ハイエース・ランクル等25ジャンル＋主要都市の掛け合わせページを公開。各ジャンルからの送客が増えます。対応の勘所はアカデミー〈ジャンル別の買取知識〉をご確認ください。', lv: 'info', date: '2026/06/25' },
      { id: 'N-1002', t: 'アカデミーに新コースを追加しました', b: '〈ジャンル別の買取知識〉コース（全5レッスン＋修了テスト）を公開しました。受講・修了をお願いします。', lv: 'info', date: '2026/06/24' },
      { id: 'N-1001', t: '年末年始の査定受付について', b: '12/30〜1/3は査定業務をお休みします。オンライン受付は通常どおりです。', lv: 'info', date: '2026/06/20' }
    ];
  }
  function getNotices() { return readLS(NKEY, seedNotices); }
  // GAS（共有）からお知らせを取得。未接続/失敗時はローカルにフォールバック。
  function loadNotices(cb) {
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=notices' + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var list = (d && d.length) ? d : [];
          if (list.length) saveNotices(list);
          cb(list.length ? list : readLS(NKEY, seedNotices));
        })
        .catch(function () { cb(readLS(NKEY, seedNotices)); });
    } else { cb(readLS(NKEY, seedNotices)); }
  }
  function saveNotices(a) { try { localStorage.setItem(NKEY, JSON.stringify(a)); } catch (e) {} }
  function addNotice(n) { var a = getNotices(); a.unshift(n); saveNotices(a); if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ type: 'notice', token: authToken(), id: n.id, title: n.t, body: n.b, level: n.lv, date: n.date }) }).catch(function () {}); }
  function deleteNotice(id) { saveNotices(getNotices().filter(function (n) { return n.id !== id; })); if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ type: 'notice_delete', token: authToken(), id: id }) }).catch(function () {}); }

  /* アカデミー PDF資料＋解説（共有：GAS「教材資料」シート） */
  function loadMaterials(cb) {
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=materials' + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && d.length) ? d : []); })
        .catch(function () { cb(null); });
    } else { cb(null); }
  }
  function addMaterial(m) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'material', token: authToken(), id: m.id, cat: m.cat, title: m.t, body: m.b, url: m.url, date: m.date }) }).catch(function () {});
  }
  function deleteMaterial(id) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'material_delete', token: authToken(), id: id }) }).catch(function () {});
  }

  /* 加盟店アカウント管理（本部）：GAS「加盟店アカウント」シート */
  function loadPartners(cb) {
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=partners' + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && d.length) ? d : []); })
        .catch(function () { cb(null); });
    } else { cb(null); }
  }
  function partnerAction(type, payload) {
    if (!ENDPOINT) return;
    var body = { type: type, token: authToken() };
    for (var k in payload) body[k] = payload[k];
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }).catch(function () {});
  }
  function addPartner(email, store, pw) { partnerAction('partner_add', { email: email, store: store, pw: pw || '' }); }
  function withdrawPartner(email) { partnerAction('partner_withdraw', { email: email }); }
  function restorePartner(email) { partnerAction('partner_restore', { email: email }); }
  function reissuePartner(email) { partnerAction('partner_reissue', { email: email }); }
  function setPartnerPw(email, pw) { partnerAction('partner_setpw', { email: email, pw: pw }); }

  /* 加盟店コミュニティ（共有：GAS「コミュニティ」シート） */
  function loadCommunity(cb) {
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=community' + keyQS())
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && d.length) ? d : null); })
        .catch(function () { cb(null); });
    } else { cb(null); }
  }
  function addCommunityPost(p) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'community', token: authToken(), id: p.id, who: p.who, tag: p.tag, title: p.t, body: p.b, time: p.time }) }).catch(function () {});
  }
  function likeCommunity(id) {
    if (!ENDPOINT) return;
    fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'community_like', token: authToken(), id: id }) }).catch(function () {});
  }

  /* ============================================================
     店舗ページ内容＆ブログ（加盟店が編集→公開店舗ページに反映）
     GAS優先で読み、無ければlocalStorage。保存はlocalStorage＋GASへPOST。
     ============================================================ */
  function scKey(s) { return 'buymo_storecontent_' + s; }
  function blogKey(s) { return 'buymo_blog_' + s; }
  function loadStoreContent(slug, cb) {
    var local = {}; try { local = JSON.parse(localStorage.getItem(scKey(slug))) || {}; } catch (e) {}
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=storecontent&store=' + encodeURIComponent(slug))
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && (d.intro !== undefined || d.catch !== undefined)) ? d : local); })
        .catch(function () { cb(local); });
    } else cb(local);
  }
  function saveStoreContent(slug, data) {
    try { localStorage.setItem(scKey(slug), JSON.stringify(data)); } catch (e) {}
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'store_content', token: authToken(), store: slug, data: data }) }).catch(function () {});
  }
  function loadBlog(slug, cb) {
    var local = []; try { local = JSON.parse(localStorage.getItem(blogKey(slug))) || []; } catch (e) {}
    if (ENDPOINT) {
      fetch(ENDPOINT + '?action=blog&store=' + encodeURIComponent(slug))
        .then(function (r) { return r.json(); })
        .then(function (d) { cb((d && d.length !== undefined) ? d : local); })
        .catch(function () { cb(local); });
    } else cb(local);
  }
  function addBlog(slug, post) {
    var a = []; try { a = JSON.parse(localStorage.getItem(blogKey(slug))) || []; } catch (e) {}
    post.id = post.id || ('b' + Date.now());
    a.unshift(post);
    try { localStorage.setItem(blogKey(slug), JSON.stringify(a)); } catch (e) {}
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'blog_post', token: authToken(), store: slug, post: post }) }).catch(function () {});
    return post;
  }
  function deleteBlog(slug, id) {
    var a = []; try { a = JSON.parse(localStorage.getItem(blogKey(slug))) || []; } catch (e) {}
    a = a.filter(function (p) { return p.id !== id; });
    try { localStorage.setItem(blogKey(slug), JSON.stringify(a)); } catch (e) {}
    if (ENDPOINT) fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'blog_delete', token: authToken(), store: slug, id: id }) }).catch(function () {});
  }

  function yen(n) { return '¥' + (Number(n) || 0).toLocaleString('en-US'); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function stageIdx(s) { var i = STAGES.indexOf(s); return i < 0 ? 0 : i; }

  function nav(active) {
    var el = document.getElementById('hqNav');
    if (!el) return;
    try { document.body.classList.add('has-sidenav'); } catch (e) {} // 左サイドメニュー化（PC）
    var r = (window.AUTH && AUTH.role) ? AUTH.role() : null;
    // グループ [ラベル, [ [key,表示名,href,アイコン], ... ] ]
    var groups = (r === 'partner') ? [
      ['業務', [
        ['flow', '仕事の流れ', 'partner-flow.html', ''],
        ['board', '案件ボード', 'hq.html?role=partner', ''],
        ['leadmarket', '案件マーケット', 'partner-leads.html', ''],
        ['sales', '売上・請求', 'partner-sales.html', ''],
        ['documents', '書類発行', 'hq-documents.html', ''],
        ['mystore', 'マイ店舗ページ', 'partner-mystore.html', '']
      ]],
      ['学ぶ・支援', [
        ['info', '現場サポート', 'partner-info.html', ''],
        ['downloads', 'ダウンロード', 'partner-downloads.html', ''],
        ['promo', '販促ツール', 'partner-promo.html', ''],
        ['academy', 'アカデミー', 'partner-academy.html', ''],
        ['scripts', 'スクリプト', 'partner-scripts.html', ''],
        ['chatassist', '接客アシスト', 'hq-chat-assist.html', ''],
        ['chatbot', 'AIに相談', 'partner-chatbot.html', ''],
        ['community', 'コミュニティ', 'partner-community.html', '']
      ]],
      ['その他', [
        ['guide', '使い方', 'partner-guide.html', '']
      ]]
    ] : [
      ['今日', [
        ['today', '今日やること', 'hq-today.html', ''],
        ['dashboard', '数字のまとめ', 'hq-dashboard.html', '']
      ]],
      ['お客様・案件', [
        ['board', '案件ボード', 'hq.html?role=hq', ''],
        ['leads', '案件の一覧', 'hq-leads.html', ''],
        ['kaitoriline', '車買取LINE', 'hq-kaitori-line.html', ''],
        ['chatassist', '接客アシスト', 'hq-chat-assist.html', '']
      ]],
      ['書類・お金', [
        ['documents', '書類発行', 'hq-documents.html', ''],
        ['auctions', 'オークション', 'hq-auctions.html', ''],
        ['billing', '請求書', 'hq-billing.html', '', 'admin'],
        ['payments', '支払い管理', 'hq-payments.html', '', 'admin']
      ]],
      ['加盟店', [
        ['stores', '加盟店', 'hq-stores.html', ''],
        ['activity', '加盟店の動き', 'hq-partner-activity.html', ''],
        ['recruit', '加盟店募集', 'hq-recruit.html', '']
      ]],
      ['発信', [
        ['notices', 'お知らせ', 'hq-notices.html', ''],
        ['column', 'コラム', 'hq-column.html', ''],
        ['academy', 'アカデミー管理', 'hq-academy.html', ''],
        ['chatbot', 'チャットボット/ナレッジ', 'partner-chatbot.html', ''],
        ['promo', '販促ツール', 'partner-promo.html', ''],
        ['community', 'コミュニティ', 'partner-community.html', '']
      ]],
      ['使い方', [
        ['manual', '本部の使い方', 'hq-manual.html', ''],
        ['report', '営業レポート', 'report.html', '']
      ]]
    ];
    // お金の画面（'admin' の印）は、本部スタッフには出さない
    var admin = !(window.AUTH && AUTH.isAdmin) || AUTH.isAdmin() || r === 'partner';
    groups = groups.map(function (g) { return [g[0], g[1].filter(function (it) { return admin || it[4] !== 'admin'; })]; }).filter(function (g) { return g[1].length; });
    var flat = [];
    var html = '<div class="side-search"><input type="search" id="navSearch" placeholder="案件ID・顧客名・加盟店名" autocomplete="off"><div class="side-results" id="navResults" hidden></div></div>';
    groups.forEach(function (grp) {
      html += '<div class="nav-group"><div class="nav-group-h">' + esc(grp[0]) + '</div>';
      html += grp[1].map(function (it) {
        flat.push(it);
        return '<a href="' + it[2] + '"' + (it[0] === active ? ' aria-current="page"' : '') + '><span class="nav-ic" aria-hidden="true">' + (it[3] || '') + '</span>' + esc(it[1]) + '</a>';
      }).join('');
      html += '</div>';
    });
    el.innerHTML = html;
    if (r !== 'partner') { pageIntro(active); mountAI(active); }
    else pageIntro(active, PARTNER_GUIDE);
    wireNavSearch(r);
    mountGlobalSearch(r, flat);
    mountMenuFab();
    // 加盟店がコンテンツページを開いたら閲覧履歴を記録（本部の進捗把握用）
    if (r === 'partner') {
      var cur = null; for (var q = 0; q < flat.length; q++) if (flat[q][0] === active) { cur = flat[q]; break; }
      logView(cur ? cur[1] : (document.title || active), 'page');
    }
  }
  // スマホで本部/加盟店メニューを開く「≡」ボタン（画面左下）＋ボトムシート
  function mountMenuFab() {
    if (document.getElementById('navFab')) return;
    var fab = document.createElement('button');
    fab.id = 'navFab'; fab.type = 'button'; fab.setAttribute('aria-label', 'メニューを開く');
    fab.innerHTML = '<span></span><span></span><span></span>';
    var sheet = document.createElement('div'); sheet.id = 'navSheet';
    sheet.innerHTML = '<div class="ns-backdrop" data-nsclose></div>' +
      '<div class="ns-panel"><div class="ns-head">メニュー<button class="ns-close" type="button" aria-label="閉じる" data-nsclose>×</button></div>' +
      '<div class="ns-body" id="navSheetBody"></div></div>';
    document.body.appendChild(fab); document.body.appendChild(sheet);
    function open() {
      var src = document.getElementById('hqNav');
      var body = document.getElementById('navSheetBody');
      body.innerHTML = src ? src.innerHTML : '';
      var ss = body.querySelector('.side-search'); if (ss) ss.remove(); // 検索欄（id重複）はシートから除去
      sheet.classList.add('open'); document.body.style.overflow = 'hidden';
    }
    function close() { sheet.classList.remove('open'); document.body.style.overflow = ''; }
    fab.addEventListener('click', open);
    sheet.addEventListener('click', function (e) {
      if (e.target.hasAttribute('data-nsclose') || e.target.closest('a')) close();
    });
  }
  /* ---------- 本部の各画面の「この画面でやること」と「次はここ」 ----------
     本部の使い方（hq-manual.html）もこの内容から作る。順番＝仕事の流れ */
  var PAGE_GUIDE = [
    { key: 'today', title: '今日やること', href: 'hq-today.html', group: '今日',
      do: ['朝いちばんに開く。上から順に片づける', '赤＝今日中、黄＝早めに、青＝確認だけ', '押すと、その案件・その方の画面に移る'],
      next: ['案件ボード', 'hq.html?role=hq'] },
    { key: 'board', title: '案件ボード', href: 'hq.html?role=hq', group: 'お客様・案件',
      do: ['新しい申込は「新規受付」に入る。まず「未割当」で担当（加盟店）を決める', 'カードを左右に動かすとステージが変わる（車買取LINEのお客様には自動でお知らせ）', 'カードをタップすると、写真・メモ・書類・売却の管理がすべて見られる'],
      next: ['車買取LINE', 'hq-kaitori-line.html'] },
    { key: 'leads', title: '案件の一覧', href: 'hq-leads.html', group: 'お客様・案件',
      do: ['案件を表で探す・絞り込む（ステージ・担当・日付）', '滞留（5日以上動いていない）を見つけて手を打つ', 'CSV で書き出せる'],
      next: ['案件ボード', 'hq.html?role=hq'] },
    { key: 'kaitoriline', title: '車買取LINE', href: 'hq-kaitori-line.html', group: 'お客様・案件',
      do: ['「対応が必要」の人から順に、LINE のチャットで返信する', '査定額へのお返事（売りたい・相談したい）と、引取りの日時をここで管理', 'サイトや電話の案件は、案件IDを入れて LINE と結びつける'],
      next: ['書類発行', 'hq-documents.html'] },
    { key: 'chatassist', title: '接客アシスト', href: 'hq-chat-assist.html', group: 'お客様・案件',
      do: ['お客様に送る前の文を貼って、AI で添削する', '言い回し・敬語・抜けを直してから送る'],
      next: ['車買取LINE', 'hq-kaitori-line.html'] },
    { key: 'documents', title: '書類発行', href: 'hq-documents.html', group: '書類・お金',
      do: ['案件を選ぶと、お名前・車の情報が書類に入る', '車検証・印鑑証明の写真を AI が読み取って転記できる（AI で読み取る）', '中身を確かめて印刷・PDF にする'],
      next: ['オークション', 'hq-auctions.html'] },
    { key: 'auctions', title: 'オークション', href: 'hq-auctions.html', group: '書類・お金',
      do: ['どの車を、いつ、どの会場へ出すかを記録', '落札・流れの結果を入れる'],
      next: ['今日やること', 'hq-today.html'] },
    { key: 'billing', title: '請求書', href: 'hq-billing.html', group: '書類・お金', admin: true,
      do: ['加盟店への請求を月ごとに作る（自動計算のあと調整できる）'], next: ['支払い管理', 'hq-payments.html'] },
    { key: 'payments', title: '支払い管理', href: 'hq-payments.html', group: '書類・お金', admin: true,
      do: ['加盟店ごとの入金・積立・残高を管理する'], next: ['今日やること', 'hq-today.html'] },
    { key: 'stores', title: '加盟店', href: 'hq-stores.html', group: '加盟店',
      do: ['加盟店の一覧と実績を見る', '新しい加盟店を追加し、ログインのご案内を送る'], next: ['加盟店の動き', 'hq-partner-activity.html'] },
    { key: 'activity', title: '加盟店の動き', href: 'hq-partner-activity.html', group: '加盟店',
      do: ['加盟店がどの資料・研修を見ているかを確認', '止まっている加盟店に声をかける'], next: ['加盟店募集', 'hq-recruit.html'] },
    { key: 'recruit', title: '加盟店募集', href: 'hq-recruit.html', group: '加盟店',
      do: ['加盟を考えている方（オルタナティブライフ LINE）の流れを見る', '個別相談の結果・開業までの手続きをここで進める'], next: ['お知らせ', 'hq-notices.html'] },
    { key: 'notices', title: 'お知らせ', href: 'hq-notices.html', group: '発信',
      do: ['加盟店の画面の上に出すお知らせを書く'], next: ['今日やること', 'hq-today.html'] }
  ];
  // 本部の AI（右下の「AI」）を読み込む
  function mountAI(key) {
    if (window.HQAI) { HQAI.mount(key); return; }
    if (document.getElementById('hqAiJs')) return;
    var x = document.createElement('script'); x.id = 'hqAiJs'; x.src = 'assets/js/hq-ai.js?v=1';
    x.onload = function () { if (window.HQAI) HQAI.mount(key); };
    document.body.appendChild(x);
  }
  // 加盟店の画面の「この画面でやること」（仕事の流れ partner-flow.html のどのステップで使うか）
  var PARTNER_GUIDE = [
    { key: 'board', do: ['自分の店に割り当てられた案件が並ぶ（タップで詳しく）', 'カードを動かしてステージを進める（契約・完了など）', '車を売ったら、案件を開いて「売却の管理」から申請する'], next: ['仕事の流れ', 'partner-flow.html'] },
    { key: 'documents', do: ['案件を選ぶと、お名前・車の情報が書類に入る', '売買契約書・委任状などを A4 で印刷・PDF にする'], next: ['必要書類のチェック', 'partner-checklist.html'] },
    { key: 'scripts', do: ['場面ごとの話し方。ボタンでコピーしてそのまま使える', '初回の連絡・査定額の伝え方・断られたとき などがある'], next: ['仕事の流れ', 'partner-flow.html'] },
    { key: 'chatbot', do: ['わからないことを、ふつうの言葉で聞く', '本部のノウハウにない質問は、AI が一般的な知識で答える（料金や決まりごとは本部に確認）', '役に立った答えは「ノウハウに登録」で次から早く出る'], next: ['仕事の流れ', 'partner-flow.html'] },
    { key: 'sales', do: ['売れた車の清算・入金予定と明細を確認する'], next: ['仕事の流れ', 'partner-flow.html'] },
    { key: 'info', do: ['オークション会場・陸送の手配先と、困ったときの連絡先'], next: ['仕事の流れ', 'partner-flow.html'] },
    { key: 'checklist', do: ['買取の流れと、普通車・軽自動車・ローン残債などの必要書類', 'お客様と一緒にチェックしながら、書類の抜けを防ぐ'], next: ['書類発行', 'hq-documents.html'] }
  ];
  function pageIntro(key, list) {
    var g = null;
    list = list || PAGE_GUIDE;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) g = list[i];
    if (!g) return;
    var h1 = document.querySelector('main h1, .portal-main h1');
    if (!h1 || document.getElementById('pageIntro')) return;
    var closed = false; try { closed = localStorage.getItem('buymo_intro_' + key) === '0'; } catch (e) {}
    var box = document.createElement('details');
    box.id = 'pageIntro'; box.className = 'page-intro'; if (!closed) box.open = true;
    box.innerHTML = '<summary>この画面でやること</summary><ol>' + g.do.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' +
      (g.next ? '<p class="page-intro-next">次はここ → <a href="' + g.next[1] + '">' + esc(g.next[0]) + '</a>　｜　<a href="hq-manual.html">本部の使い方</a></p>' : '');
    box.addEventListener('toggle', function () { try { localStorage.setItem('buymo_intro_' + key, box.open ? '1' : '0'); } catch (e) {} });
    // 見出しが横並びの枠（イラストと並ぶ等）の中にあるときは、その枠の下に入れる
    var anchor = h1;
    try { var pd = getComputedStyle(h1.parentNode).display; if (/flex|grid/.test(pd) && !h1.parentNode.classList.contains('container')) anchor = h1.parentNode; } catch (e) {}
    anchor.parentNode.insertBefore(box, anchor.nextSibling);
    if (!document.getElementById('pageIntroCss')) {
      var st = document.createElement('style'); st.id = 'pageIntroCss';
      st.textContent = '.page-intro{background:#F2FAF5;border:1px solid #CFE8D9;border-radius:10px;padding:8px 14px;margin:8px 0 14px;font-size:13px;}' +
        '.page-intro summary{cursor:pointer;font-weight:700;color:#0A6B3C;}.page-intro ol{margin:6px 0 4px 1.2em;padding:0;line-height:1.7;}' +
        '.page-intro-next{margin:4px 0 0;color:#556;}.page-intro-next a{color:#0A6B3C;font-weight:700;}';
      document.head.appendChild(st);
    }
  }

  // サイド検索：案件ID・顧客名・加盟店名で横断 → 該当ページへジャンプ
  function wireNavSearch(role) {
    var inp = document.getElementById('navSearch'), box = document.getElementById('navResults');
    if (!inp || !box) return;
    var boardHref = 'hq.html?role=' + (role === 'partner' ? 'partner' : 'hq');
    function run() {
      var q = (inp.value || '').trim().toLowerCase();
      if (!q) { box.hidden = true; box.innerHTML = ''; return; }
      var out = [];
      var cases = getCasesLS() || [];
      cases.forEach(function (c) {
        if (out.length >= 8) return;
        var hay = ((c.id || '') + ' ' + (c.name || '') + ' ' + (c.genre || '') + ' ' + (c.assignee || '')).toLowerCase();
        if (hay.indexOf(q) >= 0) out.push({ t: '' + (c.id || '') + '　' + (c.name || ''), s: (c.assignee || '担当未定') + '・' + (c.stage || ''), href: boardHref + '&case=' + encodeURIComponent(c.id) });
      });
      var stores = getStores() || [];
      stores.forEach(function (s) {
        if (out.length >= 8) return;
        if (((s.name || '') + ' ' + (s.area || '')).toLowerCase().indexOf(q) >= 0)
          out.push({ t: '' + (s.name || ''), s: (s.area || ''), href: 'hq-stores.html?store=' + encodeURIComponent(s.name) });
      });
      if (!out.length) { box.innerHTML = '<div class="side-res-none">該当なし</div>'; box.hidden = false; return; }
      box.innerHTML = out.map(function (o) {
        return '<a class="side-res" href="' + o.href + '"><span class="side-res-t">' + esc(o.t) + '</span><span class="side-res-s">' + esc(o.s) + '</span></a>';
      }).join('');
      box.hidden = false;
    }
    inp.addEventListener('input', run);
    inp.addEventListener('focus', run);
    document.addEventListener('click', function (e) { if (!e.target.closest('.side-search')) { box.hidden = true; } });
  }

  // ========= 全画面 横断検索（ヘッダー・全幅対応：案件／加盟店／メニュー） =========
  function mountGlobalSearch(role, flat) {
    if (window.__gsMounted) { window.__gsMenu = flat || window.__gsMenu; window.__gsRole = role; return; }
    window.__gsMounted = true;
    window.__gsMenu = flat || [];
    window.__gsRole = role;
    var isP = (role === 'partner');
    var portalUrl = isP ? 'partner-login.html' : 'https://buymo.me/login?redirect=/admin';

    // ヘッダーに ボタンを差し込む（ログアウトの直前）
    var cont = document.querySelector('.portal-header .container');
    if (cont && !document.getElementById('gsBtn')) {
      var btn = document.createElement('button');
      btn.id = 'gsBtn'; btn.type = 'button'; btn.className = 'gs-btn';
      btn.setAttribute('aria-label', '検索');
      btn.title = '検索（ / または Ctrl+K）';
      btn.innerHTML = '<span class="gs-ico" aria-hidden="true"></span><span class="gs-btn-t">検索</span>';
      var logout = cont.querySelector('.portal-logout');
      if (logout) cont.insertBefore(btn, logout); else cont.appendChild(btn);
      btn.addEventListener('click', openGS);
    }

    // オーバーレイ（1回だけ生成）
    if (!document.getElementById('gsOverlay')) {
      var ov = document.createElement('div');
      ov.id = 'gsOverlay'; ov.className = 'gs-overlay'; ov.hidden = true;
      ov.innerHTML =
        '<div class="gs-modal" role="dialog" aria-modal="true" aria-label="横断検索">' +
          '<div class="gs-bar"><span class="gs-bar-ico" aria-hidden="true"></span>' +
          '<input type="search" id="gsInput" autocomplete="off" placeholder="案件ID・顧客名・加盟店名・メニューで検索…" />' +
          '<button type="button" class="gs-close" id="gsClose" aria-label="閉じる"></button></div>' +
          '<div class="gs-results" id="gsResults"></div>' +
          '<div class="gs-foot"><span><b>Enter</b> 先頭を開く</span><span><b>Esc</b> 閉じる</span><span><b>/</b> または <b>Ctrl+K</b> で検索</span></div>' +
        '</div>';
      document.body.appendChild(ov);
      ov.addEventListener('click', function (e) { if (e.target === ov) closeGS(); });
      document.getElementById('gsClose').addEventListener('click', closeGS);
      var gi = document.getElementById('gsInput');
      gi.addEventListener('input', runGS);
      gi.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          var first = document.querySelector('#gsResults .gs-res');
          if (first) { window.location.href = first.getAttribute('href'); }
        }
      });
    }

    // キーボードショートカット（1回だけ）
    if (!window.__gsKeys) {
      window.__gsKeys = true;
      document.addEventListener('keydown', function (e) {
        var ov = document.getElementById('gsOverlay');
        if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openGS(); return; }
        if (e.key === 'Escape' && ov && !ov.hidden) { closeGS(); return; }
        if (e.key === '/' && ov && ov.hidden) {
          var t = e.target, tag = (t && t.tagName || '').toLowerCase();
          if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !(t && t.isContentEditable)) { e.preventDefault(); openGS(); }
        }
      });
    }

    function openGS() {
      var ov = document.getElementById('gsOverlay'); if (!ov) return;
      ov.hidden = false; document.body.style.overflow = 'hidden';
      var gi = document.getElementById('gsInput');
      setTimeout(function () { gi && gi.focus(); }, 20);
      runGS();
    }
    function closeGS() {
      var ov = document.getElementById('gsOverlay'); if (!ov) return;
      ov.hidden = true; document.body.style.overflow = '';
    }
    function runGS() {
      var gi = document.getElementById('gsInput'), box = document.getElementById('gsResults');
      if (!gi || !box) return;
      var q = (gi.value || '').trim().toLowerCase();
      var role2 = window.__gsRole, boardHref = 'hq.html?role=' + (role2 === 'partner' ? 'partner' : 'hq');
      var groups = [];

      // メニュー（コマンドパレット的にページへジャンプ）
      var menu = (window.__gsMenu || []).filter(function (it) {
        if (!q) return true;
        return (it[1] || '').toLowerCase().indexOf(q) >= 0;
      }).slice(0, 8).map(function (it) {
        return { t: (it[3] || '') + ' ' + it[1], s: 'メニューを開く', href: it[2] };
      });
      if (menu.length) groups.push({ label: 'メニュー', items: menu });

      if (q) {
        // 案件
        var caseItems = [];
        (getCasesLS() || []).forEach(function (c) {
          if (caseItems.length >= 8) return;
          var hay = ((c.id || '') + ' ' + (c.name || '') + ' ' + (c.genre || '') + ' ' + (c.assignee || '') + ' ' + (c.stage || '')).toLowerCase();
          if (hay.indexOf(q) >= 0) caseItems.push({ t: '' + (c.id || '') + '　' + (c.name || ''), s: (c.assignee || '担当未定') + '・' + (c.stage || '') + (c.genre ? '・' + c.genre : ''), href: boardHref + '&case=' + encodeURIComponent(c.id) });
        });
        if (caseItems.length) groups.push({ label: '案件', items: caseItems });

        // 加盟店（本部のみ店舗管理ページへ、加盟店ロールでも表示）
        var storeItems = [];
        (getStores() || []).forEach(function (s) {
          if (storeItems.length >= 8) return;
          if (((s.name || '') + ' ' + (s.area || '')).toLowerCase().indexOf(q) >= 0)
            storeItems.push({ t: '' + (s.name || ''), s: (s.area || '') + (isP ? '' : '・加盟店管理を開く'), href: isP ? boardHref : 'hq-stores.html?store=' + encodeURIComponent(s.name) });
        });
        if (storeItems.length) groups.push({ label: '加盟店', items: storeItems });
      }

      if (!groups.length) {
        box.innerHTML = '<div class="gs-none">' + (q ? 'キーワードに一致する項目がありません。' : '案件ID・顧客名・加盟店名、またはメニュー名を入力してください。') + '</div>';
        return;
      }
      box.innerHTML = groups.map(function (g) {
        return '<div class="gs-group"><div class="gs-group-h">' + esc(g.label) + '</div>' +
          g.items.map(function (o) {
            return '<a class="gs-res" href="' + o.href + '"><span class="gs-res-t">' + esc(o.t) + '</span><span class="gs-res-s">' + esc(o.s) + '</span></a>';
          }).join('') + '</div>';
      }).join('');
    }

    // 外から呼べるように公開
    window.__openGlobalSearch = openGS;
  }

  return {
    PAGE_GUIDE: PAGE_GUIDE, intro: function (key) { var r = (window.AUTH && AUTH.role) ? AUTH.role() : null; pageIntro(key, r === 'partner' ? PARTNER_GUIDE : PAGE_GUIDE); }, ENDPOINT: ENDPOINT, STAGES: STAGES, WON: WON, FEES: FEES, CALENDAR: CALENDAR,
    mountCalendar: mountCalendar, calendarEmbedUrl: calendarEmbedUrl,
    loadCases: loadCases, loadSales: loadSales, getCasesLS: getCasesLS, saveCases: saveCases, upsertCase: upsertCase, deleteCase: deleteCase,
    loadPayments: loadPayments, savePayment: savePayment,
    addReferral: addReferral, getReferrals: getReferrals,
    getStores: getStores, saveStores: saveStores, postStore: postStore, deleteStore: deleteStore, loadPartnerDocs: loadPartnerDocs, savePartnerDocs: savePartnerDocs,
    loadPartnerProgress: loadPartnerProgress, savePartnerProgress: savePartnerProgress, loadPartnerViews: loadPartnerViews, logView: logView,
    loadAuction: loadAuction, saveAuction: saveAuction, loadAuctions: loadAuctions,
    loadRecruitLeads: loadRecruitLeads, saveRecruitLead: saveRecruitLead, loadRecruitConfig: loadRecruitConfig, saveRecruitConfig: saveRecruitConfig, note: note, postFollowup: postFollowup,
    postSaleApplication: postSaleApplication, calcSale: calcSale, needsSaleApp: needsSaleApp,
    getNotices: getNotices, loadNotices: loadNotices, addNotice: addNotice, deleteNotice: deleteNotice,
    loadCommunity: loadCommunity, addCommunityPost: addCommunityPost, likeCommunity: likeCommunity,
    loadStoreContent: loadStoreContent, saveStoreContent: saveStoreContent,
    loadBlog: loadBlog, addBlog: addBlog, deleteBlog: deleteBlog,
    loadMaterials: loadMaterials, addMaterial: addMaterial, deleteMaterial: deleteMaterial,
    loadPartners: loadPartners, addPartner: addPartner, withdrawPartner: withdrawPartner, restorePartner: restorePartner, reissuePartner: reissuePartner, setPartnerPw: setPartnerPw,
    yen: yen, esc: esc, stageIdx: stageIdx, nav: nav,
    openSearch: function () { if (window.__openGlobalSearch) window.__openGlobalSearch(); }
  };
})();
