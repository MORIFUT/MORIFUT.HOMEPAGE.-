(function () {
  'use strict';
  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var auth = firebase.auth();
  var loginPanel = document.getElementById('login-panel');
  var scorePanel = document.getElementById('score-panel');
  var loginMessage = document.getElementById('login-message');
  var content = document.getElementById('score-content');
  var status = document.getElementById('connection-status');
  var selectedStage = 0;
  var attachedRef = null;
  var currentBracket = null;

  var events = window.events || {};
  var teamsData = window.teamsData || {};
  window.events = events;
  window.teamsData = teamsData;

  function setStatus(text, error) {
    status.textContent = text;
    status.style.background = error ? '#fff0f0' : '';
    status.style.color = error ? '#a52b35' : '';
  }
  function showLogin(message) {
    loginPanel.classList.remove('hidden');
    scorePanel.classList.add('hidden');
    document.getElementById('logout').classList.add('hidden');
    loginMessage.textContent = message || '';
  }
  function detach() {
    if (attachedRef) { attachedRef.off('value'); attachedRef = null; }
  }
  function showDenied(user) {
    document.getElementById('logout').classList.remove('hidden');
    var email = String(user.email || '').toLowerCase();
    if (email === ADMIN_EMAIL && !user.emailVerified) {
      showLogin('運営アカウントのメール確認が必要です。メール内の確認リンクを開いてからログインし直してください。');
      document.getElementById('logout').classList.remove('hidden');
    } else {
      showLogin('ログイン中のアカウントには得点入力権限がありません。運営アカウント ' + ADMIN_EMAIL + ' でログインしてください。');
      document.getElementById('logout').classList.remove('hidden');
    }
  }
  function stages(bracket) {
    return [
      { id: 'groups', label: 'グループ戦', title: 'グループステージ', groups: bracket.groups || [] },
      { id: 'repechage', label: '敗者復活', title: '敗者復活戦', matches: (((bracket.repechage || {}).rounds) || []).reduce(function (all, round) { return all.concat(round || []); }, []) },
      { id: 'playin', label: 'プレーイン', title: 'プレーイン', matches: bracket.finalTournament && bracket.finalTournament.playIn ? [bracket.finalTournament.playIn] : [] },
      { id: 'semifinals', label: '準決勝', title: '準決勝', matches: (bracket.finalTournament || {}).semifinals || [] },
      { id: 'final', label: '決勝', title: '決勝', matches: bracket.finalTournament && bracket.finalTournament.final ? [bracket.finalTournament.final] : [] }
    ];
  }
  function stageDone(stage) {
    var matches = stage.id === 'groups' ? stage.groups.reduce(function (all, group) { return all.concat(group.matches || []); }, []) : stage.matches || [];
    return matches.length > 0 && matches.every(function (match) { return match.status === 'complete'; });
  }
  function stageReady(stage) {
    var matches = stage.id === 'groups' ? stage.groups.reduce(function (all, group) { return all.concat(group.matches || []); }, []) : stage.matches || [];
    return matches.some(function (match) { return match.aId && match.bId; });
  }
  function render(bracket) {
    currentBracket = bracket;
    if (!bracket || bracket.version !== 2 || !Array.isArray(bracket.groups)) {
      content.innerHTML = '<div class="error">確定済みの大会組合せがありません。運営管理画面で組合せを作成・確定してください。</div>';
      setStatus('組合せ未確定', true);
      return;
    }
    if (bracket.drawConfirmed === false) {
      content.innerHTML = '<div class="error">組合せが未確定です。運営管理画面で「この組合せを確定して保存」を押してください。</div>';
      setStatus('組合せ未確定', true);
      return;
    }
    setStatus('リアルタイム接続中', false);
    var list = stages(bracket);
    selectedStage = Math.max(0, Math.min(selectedStage, list.length - 1));
    var stage = list[selectedStage];
    var tabs = list.map(function (item, index) {
      return '<button type="button" class="stage-tab' + (index === selectedStage ? ' active' : '') + (stageDone(item) ? ' done' : '') + '" data-score-stage="' + index + '">' + esc(item.label) + '</button>';
    }).join('');
    var html = '<div class="event-title">' + esc(bracket.eventName || 'PK大会') + '</div><div class="muted">' + esc(bracket.eventDate || '') + (bracket.eventVenue ? '　' + esc(bracket.eventVenue) : '') + '</div><div class="stage-tabs">' + tabs + '</div>';
    html += '<section aria-label="' + esc(stage.title) + '"><h2 style="margin:0 0 10px;color:#0b2442;font-size:18px">' + esc(stage.title) + '</h2>';
    if (stage.id === 'groups') {
      html += '<div class="stage-content">' + stage.groups.map(function (group) {
        return '<section class="stage-group"><h2>' + esc(group.id) + '組</h2><div class="matches">' + (group.matches || []).map(function (match) { return pkMatchHTML(bracket, match); }).join('') + '</div></section>';
      }).join('') + '</div>';
    } else if (stage.matches && stage.matches.length) {
      html += '<div class="matches">' + stage.matches.map(function (match) { return pkMatchHTML(bracket, match); }).join('') + '</div>';
    } else html += '<div class="spinner">対戦カードはまだ確定していません。</div>';
    html += '</section>';
    content.innerHTML = html;
  }
  window.pkScoringRender = render;
  content.addEventListener('click', function (event) {
    var button = event.target.closest('[data-score-stage]');
    if (!button) return;
    selectedStage = Number(button.getAttribute('data-score-stage')) || 0;
    if (currentBracket) render(currentBracket);
  });
  document.getElementById('login-google').addEventListener('click', function () {
    loginMessage.textContent = '';
    var provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ login_hint: ADMIN_EMAIL });
    auth.signInWithPopup(provider).catch(function (error) {
      var code = String(error && error.code || '');
      loginMessage.textContent = code.indexOf('unauthorized-domain') >= 0 ? 'このドメインではログインが許可されていません。Firebase Authenticationの承認済みドメインを確認してください。' : 'ログインできませんでした。通信状態とGoogleアカウントを確認してください。' + (code ? ' (' + code + ')' : '');
    });
  });
  document.getElementById('logout').addEventListener('click', function () { detach(); auth.signOut(); });
  auth.onAuthStateChanged(function (user) {
    detach();
    if (!user) { showLogin(''); return; }
    if (String(user.email || '').toLowerCase() !== ADMIN_EMAIL || !user.emailVerified) { showDenied(user); return; }
    if (!/^[A-Za-z0-9_-]{4,128}$/.test(eventId)) {
      loginPanel.classList.add('hidden'); scorePanel.classList.remove('hidden');
      content.innerHTML = '<div class="error">大会IDがURLにありません。運営管理画面の「得点入力専用ページ」から開いてください。</div>';
      setStatus('大会IDなし', true); return;
    }
    loginPanel.classList.add('hidden'); scorePanel.classList.remove('hidden');
    document.getElementById('logout').classList.remove('hidden');
    document.getElementById('pk-event-select').innerHTML = '<option value="' + esc(eventId) + '" selected>' + esc(eventId) + '</option>';
    attachedRef = db.ref('teams/' + eventId + '/pkTournament');
    setStatus('大会データ読込中', false);
    attachedRef.on('value', function (snapshot) {
      var value = snapshot.val();
      teamsData[eventId] = Object.assign({}, teamsData[eventId] || {}, { pkTournament: value });
      if (value && !currentBracket) {
        var list = stages(value);
        for (var i = 0; i < list.length; i++) { if (stageReady(list[i]) && !stageDone(list[i])) { selectedStage = i; break; } }
      }
      render(value);
    }, function (error) {
      console.error('Scoring tournament read failed', error);
      content.innerHTML = '<div class="error">大会データを読み込めません。管理者権限またはFirebase Databaseルールを確認してください。</div>';
      setStatus('読込エラー', true);
    });
  });
  window.toast = window.toast || function (message, isError) {
    var root = document.getElementById('toast-root');
    root.innerHTML = '<div class="toast" style="' + (isError ? 'background:#9f2733;' : '') + '">' + esc(message) + '</div>';
    setTimeout(function () { root.innerHTML = ''; }, 3200);
  };
})();
