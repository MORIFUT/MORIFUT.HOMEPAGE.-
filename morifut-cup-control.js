(function () {
  'use strict';
  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var validEventId = /^[A-Za-z0-9_-]{4,128}$/.test(eventId);
  var root = document.getElementById('score-content');
  var message = document.getElementById('score-message');
  var connection = document.getElementById('connection-state');
  var title = document.getElementById('event-title');
  var meta = document.getElementById('event-meta');
  var progress = document.getElementById('match-progress');
  var publicLink = document.getElementById('public-link');
  var tournament = null, scoreMap = {}, busy = {};

  function setConnection(text, error) {
    connection.textContent = text;
    connection.className = 'connection' + (error ? ' is-error' : '');
  }
  function setMessage(text, error) {
    message.textContent = text;
    message.className = 'status-message' + (error ? ' is-error' : '');
  }
  function render() {
    if (!tournament || tournament.format !== MoriFutCupLeague.FORMAT) {
      root.innerHTML = '<div class="empty-state">大会のチーム編成がまだ公開されていません。運営管理画面から3〜5チームを登録してください。</div>';
      progress.textContent = '未公開';
      return;
    }
    title.textContent = tournament.eventName || '大会スコア入力';
    meta.textContent = [tournament.eventDate, tournament.eventTime, tournament.eventVenue].filter(Boolean).join(' ・ ');
    var view = MoriFutCupLeague.calculateStandings(tournament, scoreMap);
    progress.textContent = view.completed + ' / ' + view.total + ' 試合終了';
    var html = '';
    var priorRound = 0;
    view.matches.forEach(function (match) {
      if (match.round !== priorRound) {
        if (priorRound) html += '</div>';
        html += '<h3 class="round-heading">第' + match.round + '節</h3><div class="match-list">';
        priorRound = match.round;
      }
      var teams = tournament.teams || {}, a = teams[match.teamAId] || {}, b = teams[match.teamBId] || {};
      var saved = scoreMap[match.id] && scoreMap[match.id].drawVersion === tournament.drawVersion ? scoreMap[match.id] : null;
      var scoreA = saved && Number.isInteger(Number(saved.scoreA)) ? Number(saved.scoreA) : '';
      var scoreB = saved && Number.isInteger(Number(saved.scoreB)) ? Number(saved.scoreB) : '';
      var feedback = window.cupFeedback && window.cupFeedback[match.id];
      html += '<article class="fixture-card' + (match.complete ? ' is-complete' : '') + '">' +
        '<div class="fixture-head"><span>' + esc(match.title || ('第' + match.round + '節')) + '</span><span class="fixture-state">' + (match.complete ? '保存済み' : '未入力') + '</span></div>' +
        '<div class="score-input-row"><div class="score-team-control"><span class="score-input-team">' + esc(a.name || 'チーム') + '</span><button class="score-bump" type="button" aria-label="' + esc(a.name || 'Aチーム') + 'の得点を1点増やす" onclick="bumpMoriCupScore(\'' + esc(match.id) + '\',\'a\',1)">＋</button><input type="number" inputmode="numeric" min="0" max="99" step="1" value="' + scoreA + '" id="cup-score-a-' + esc(match.id) + '" aria-label="' + esc(a.name || 'Aチーム') + 'の得点"><button class="score-bump minus" type="button" aria-label="' + esc(a.name || 'Aチーム') + 'の得点を1点減らす" onclick="bumpMoriCupScore(\'' + esc(match.id) + '\',\'a\',-1)">−</button></div>' +
        '<span class="colon">—</span><div class="score-team-control"><span class="score-input-team">' + esc(b.name || 'チーム') + '</span><button class="score-bump" type="button" aria-label="' + esc(b.name || 'Bチーム') + 'の得点を1点増やす" onclick="bumpMoriCupScore(\'' + esc(match.id) + '\',\'b\',1)">＋</button><input type="number" inputmode="numeric" min="0" max="99" step="1" value="' + scoreB + '" id="cup-score-b-' + esc(match.id) + '" aria-label="' + esc(b.name || 'Bチーム') + 'の得点"><button class="score-bump minus" type="button" aria-label="' + esc(b.name || 'Bチーム') + 'の得点を1点減らす" onclick="bumpMoriCupScore(\'' + esc(match.id) + '\',\'b\',-1)">−</button></div></div>' +
        '<div class="fixture-actions"><button type="button" class="reset-score" onclick="resetMoriCupScore(\'' + esc(match.id) + '\')"' + (!saved || busy[match.id] ? ' disabled' : '') + '>入力を消去</button>' +
        '<button type="button" class="save-score" onclick="saveMoriCupScore(\'' + esc(match.id) + '\')"' + (busy[match.id] ? ' disabled' : '') + '>' + (busy[match.id] ? '保存中…' : 'スコアを保存') + '</button></div>' +
        '<p class="match-feedback' + (feedback && feedback.error ? ' is-error' : '') + '" id="cup-feedback-' + esc(match.id) + '" role="status">' + esc(feedback && feedback.text || '') + '</p></article>';
    });
    if (priorRound) html += '</div>';
    root.innerHTML = html || '<div class="empty-state">試合データがありません。</div>';
    setConnection(Object.keys(busy).some(function (id) { return busy[id]; }) ? '保存中' : 'リアルタイム接続中', false);
    if (view.completed === view.total && view.total) setMessage('全試合が終了しました。必要な訂正は該当スコアを入力し直して保存してください。', false);
    else setMessage('保存した結果は公開の順位表へすぐに反映されます。勝ち3点・引き分け1点・負け0点。', false);
  }
  function save(matchId, reset) {
    if (!tournament || !window.db || busy[matchId]) return;
    var match = (tournament.matches || {})[matchId];
    if (!match) return;
    var fieldA = document.getElementById('cup-score-a-' + matchId), fieldB = document.getElementById('cup-score-b-' + matchId);
    var aText = reset ? '' : String(fieldA && fieldA.value || '').trim();
    var bText = reset ? '' : String(fieldB && fieldB.value || '').trim();
    if ((aText === '') !== (bText === '')) { setMessage('スコアは両チーム分を入力してください。', true); return; }
    var payload = null;
    if (aText !== '') {
      var a = Number(aText), b = Number(bText);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > MoriFutCupLeague.MAX_GOALS || b > MoriFutCupLeague.MAX_GOALS) { setMessage('得点は0〜99の整数で入力してください。', true); return; }
      payload = { scoreA: a, scoreB: b };
    }
    var prior = scoreMap[matchId] && scoreMap[matchId].drawVersion === tournament.drawVersion ? scoreMap[matchId] : null;
    var expectedRevision = prior ? Number(prior.revision) || 0 : 0;
    var version = tournament.drawVersion, conflict = false;
    busy[matchId] = true;
    window.cupFeedback = window.cupFeedback || {};
    window.cupFeedback[matchId] = { text: '保存中…', error: false };
    render();
    db.ref('morifutCupScores/' + eventId + '/' + matchId).transaction(function (current) {
      if (current && current.drawVersion && current.drawVersion !== version) { conflict = true; return; }
      var actualRevision = current && current.drawVersion === version ? Number(current.revision) || 0 : 0;
      if (actualRevision !== expectedRevision) { conflict = true; return; }
      var next = { drawVersion: version, revision: expectedRevision + 1, updatedAt: Date.now() };
      if (payload) { next.scoreA = payload.scoreA; next.scoreB = payload.scoreB; }
      return next;
    }, function (error, committed, snapshot) {
      delete busy[matchId];
      if (error) {
        window.cupFeedback[matchId] = { text: '保存できません。Firebase Database Rulesを確認してください。', error: true };
        setConnection('保存エラー', true);
      } else if (!committed) {
        window.cupFeedback[matchId] = { text: conflict ? '別の端末で更新されました。最新表示を確認してから入力してください。' : '保存されませんでした。最新データを確認してください。', error: true };
        if (snapshot) { scoreMap[matchId] = snapshot.val(); }
      } else {
        scoreMap[matchId] = snapshot.val();
        window.cupFeedback[matchId] = { text: '保存しました。公開順位表にも反映済みです。', error: false };
      }
      render();
    }, false);
  }
  window.saveMoriCupScore = function (matchId) { save(matchId, false); };
  window.bumpMoriCupScore = function (matchId, side, delta) {
    var field = document.getElementById('cup-score-' + (side === 'b' ? 'b' : 'a') + '-' + matchId);
    if (!field) return;
    ['a', 'b'].forEach(function (teamSide) { var scoreField = document.getElementById('cup-score-' + teamSide + '-' + matchId); if (scoreField && scoreField.value === '') scoreField.value = '0'; });
    var value = field.value === '' ? 0 : Number(field.value);
    field.value = String(Math.max(0, Math.min(MoriFutCupLeague.MAX_GOALS, value + delta)));
  };
  window.resetMoriCupScore = function (matchId) { if (window.confirm('この試合の得点を消去しますか？')) save(matchId, true); };

  if (!validEventId) { root.innerHTML = '<div class="empty-state">大会IDがありません。運営管理画面から大会別のスコア入力ページを開いてください。</div>'; setConnection('大会IDなし', true); setMessage('大会IDなし', true); return; }
  publicLink.href = 'morifut-cup-live.html?event=' + encodeURIComponent(eventId);
  if (!window.db) { setConnection('接続エラー', true); setMessage('Firebaseに接続できません。', true); return; }
  db.ref('morifutCupTournaments/' + eventId).on('value', function (snapshot) { tournament = snapshot.val(); render(); }, function (error) { console.error(error); setConnection('読込エラー', true); setMessage('大会データを読み込めません。Database Rulesを確認してください。', true); });
  db.ref('morifutCupScores/' + eventId).on('value', function (snapshot) { scoreMap = snapshot.val() || {}; render(); }, function (error) { console.error(error); setConnection('読込エラー', true); setMessage('スコアを読み込めません。Database Rulesを確認してください。', true); });
})();
