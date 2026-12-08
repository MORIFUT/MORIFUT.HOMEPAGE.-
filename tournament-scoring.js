(function () {
  'use strict';
  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var root = document.getElementById('score-content');
  var message = document.getElementById('score-message');
  var state = document.getElementById('connection-state');
  var baseSnapshot = null, scoreInputs = {}, busyMatch = {}, saveFeedback = {};
  var validEventId = /^[A-Za-z0-9_-]{4,128}$/.test(eventId);
  var publicLink = document.getElementById('public-link');
  if (validEventId) publicLink.href = 'tournament.html?event=' + encodeURIComponent(eventId);

  function setStatus(text, error) {
    state.textContent = text;
    state.className = 'connection-state' + (error ? ' is-error' : '');
  }
  function currentSnapshot() { return baseSnapshot ? pkApplyPublicScoreInputs(baseSnapshot, scoreInputs) : null; }
  function score(markList) { return (markList || []).filter(function (mark) { return mark === 'O'; }).length; }
  function toShots(value, fallback) {
    if (typeof value === 'string') return value.split('').filter(function (mark) { return mark === 'O' || mark === 'X'; }).slice(0, 20);
    if (Array.isArray(value)) return value.filter(function (mark) { return mark === 'O' || mark === 'X'; }).slice(0, 20);
    return (fallback || []).slice(0, 20);
  }
  function safeText(value) { return esc(value == null ? '' : value); }
  function flattenMatches(data) {
    var all = [];
    (data.groups || []).forEach(function (group) { all = all.concat(group.matches || []); });
    ((data.repechage || {}).rounds || []).forEach(function (round) { all = all.concat(round || []); });
    var final = data.finalTournament || {};
    all = all.concat(final.quarterfinals || []);
    if (final.playIn) all.push(final.playIn);
    all = all.concat(final.semifinals || []);
    if (final.thirdPlace) all.push(final.thirdPlace);
    if (final.final) all.push(final.final);
    return all;
  }
  function statusLabel(match) {
    if (match.status === 'complete') return '勝敗決定';
    if (match.status === 'sudden-death') return 'サドンデス';
    if (match.status === 'shootout') return '入力中';
    return 'PK待ち';
  }
  function kickButtons(match, side) {
    var shots = side === 'A' ? (match.shotsA || []) : (match.shotsB || []);
    var opponent = side === 'A' ? (match.shotsB || []) : (match.shotsA || []);
    var count = Math.min(20, Math.max(5, Math.max((match.shotsA || []).length, (match.shotsB || []).length) + (match.status === 'sudden-death' ? 1 : 0)));
    var teamId = side === 'A' ? match.teamAId : match.teamBId;
    var teamName = side === 'A' ? match.teamA : match.teamB;
    var out = '';
    for (var i = 0; i < count; i++) {
      var mark = shots[i];
      var enabled = i < shots.length || (!match.winnerId && i === shots.length && (i < 5 || (shots.length >= 5 && opponent.length >= i)));
      var isNext = enabled && i === shots.length && !mark && !match.winnerId;
      var cls = 'kick-button' + (mark === 'O' ? ' is-goal' : mark === 'X' ? ' is-miss' : '') + (isNext ? ' is-next' : '');
      var buttonLabel = safeText(teamName) + ' ' + (i + 1) + '本目' + (isNext ? '、次に入力' : '');
      var buttonTitle = (i + 1) + '本目' + (isNext ? '：次に入力できます' : enabled ? '：タップで結果を修正' : '：前のキックを入力すると有効になります');
      var disabled = !enabled || busyMatch[match.id] ? ' disabled' : '';
      out += '<button type="button" class="' + cls + '" aria-label="' + buttonLabel + '" title="' + buttonTitle + '"' + disabled + ' onclick="scoreKick(\'' + safeText(match.id) + '\',\'' + side + '\',' + i + ',\'' + (mark === 'O' ? 'X' : 'O') + '\',\'' + (mark || '') + '\')">' + (mark === 'O' ? '○' : mark === 'X' ? '×' : '·') + '</button>';
    }
    return '<div class="score-team' + (match.winnerId === teamId ? ' is-winner' : '') + '"><div class="team-name"><b>' + safeText(teamName || '未決定') + '</b><small>' + score(shots) + '点' + (match.winnerId === teamId ? ' ・勝者' : '') + '</small></div><div class="kick-list">' + out + '</div></div>';
  }
  function renderMatch(match) {
    var ready = !!(match.teamAId && match.teamBId);
    var schedule = typeof pkMatchScheduleInfo === 'function' ? pkMatchScheduleInfo(baseSnapshot || {}, match) : null;
    var html = '<article class="score-match"><header><b>' + safeText(match.title || 'PK対戦') + '</b><span>' + statusLabel(match) + '</span></header>' + (schedule && schedule.label ? '<p class="match-schedule">' + safeText(schedule.label) + '</p>' : '');
    if (ready) {
      html += '<div class="score-match-teams">' + kickButtons(match, 'A') + '<div class="vs-score">' + score(match.shotsA) + '<i>:</i>' + score(match.shotsB) + '</div>' + kickButtons(match, 'B') + '</div>';
      if (match.status === 'sudden-death') html += '<p class="sudden-note">5本終了で同点です。以降は1本ずつサドンデスを記録します。</p>';
      if ((match.shotsA || []).length || (match.shotsB || []).length) html += '<button class="reset-button" type="button" onclick="scoreReset(\'' + safeText(match.id) + '\')"' + (busyMatch[match.id] ? ' disabled' : '') + '>この試合をリセット</button>';
    } else html += '<p class="waiting">前段階の結果が確定すると対戦相手が決まります。</p>';
    if (saveFeedback[match.id]) html += '<p class="match-save-status' + (saveFeedback[match.id].error ? ' is-error' : '') + '" role="status">' + safeText(saveFeedback[match.id].text) + '</p>';
    return html + '</article>';
  }
  function render(data) {
    if (!data || data.format !== 'groups-repechage-playin' || Number(data.version) !== 1) {
      root.innerHTML = '<div class="empty">大会データがありません。運営管理画面で組合せを確定してください。</div>';
      message.textContent = '大会データ未公開'; setStatus('未公開', true); return;
    }
    document.getElementById('event-title').textContent = data.eventName || 'PK大会';
    document.getElementById('event-meta').textContent = [data.eventDate || '', data.eventVenue || ''].filter(Boolean).join(' ・ ');
    var html = '';
    (data.groups || []).forEach(function (group) {
      html += '<section class="score-stage"><h2>' + safeText(group.id) + '組 <small>グループステージ</small></h2><div class="score-grid">' + (group.matches || []).map(renderMatch).join('') + '</div></section>';
    });
    var final = data.finalTournament || {};
    if (Number(data.teamCount) === 16 && final.quarterfinals && final.quarterfinals.length) html += '<section class="score-stage"><h2>準々決勝</h2><div class="score-grid">' + final.quarterfinals.map(renderMatch).join('') + '</div></section>';
    var rounds = ((data.repechage || {}).rounds) || [];
    rounds.forEach(function (round, index) { html += '<section class="score-stage"><h2>敗者復活' + (index === 0 ? ' 準決勝' : ' 決勝') + '</h2><div class="score-grid">' + round.map(renderMatch).join('') + '</div></section>'; });
    if (Number(data.teamCount) === 16) html += '<section class="score-stage"><h2>プレーイン選出基準</h2><p class="selection-info">' + safeText(typeof pkPlayInSummary === 'function' ? pkPlayInSummary(data) : '') + '</p></section>';
    if (final.playIn) html += '<section class="score-stage"><h2>プレーイン</h2><div class="score-grid">' + renderMatch(final.playIn) + '</div></section>';
    if (final.semifinals && final.semifinals.length) html += '<section class="score-stage"><h2>準決勝</h2><div class="score-grid">' + final.semifinals.map(renderMatch).join('') + '</div></section>';
    if (final.thirdPlace) html += '<section class="score-stage"><h2>3位決定戦</h2><p class="selection-info">準決勝で敗れた2チームが3位をかけて対戦します。</p><div class="score-grid">' + renderMatch(final.thirdPlace) + '</div></section>';
    if (final.final) html += '<section class="score-stage"><h2>決勝</h2><div class="score-grid">' + renderMatch(final.final) + '</div></section>';
    root.innerHTML = html || '<div class="empty">表示できる試合がありません。</div>';
    var matches = flattenMatches(data), completed = matches.filter(function (match) { return match.status === 'complete'; }).length;
    var groupMatches = (data.groups || []).reduce(function (all, group) { return all.concat(group.matches || []); }, []);
    var groupCompleted = groupMatches.filter(function (match) { return match.status === 'complete'; }).length;
    message.textContent = '終了 ' + completed + ' / ' + matches.length + ' 試合 ・ スコア変更は自動保存され、大会確認画面へ反映されます。' +
      (data.groupStageComplete ? '' : ' グループステージ ' + groupCompleted + ' / ' + groupMatches.length + ' 試合確定。全試合の勝敗が決まると、敗者復活準決勝など最初の対戦相手と入力ボタンが表示されます。');
    setStatus(Object.keys(busyMatch).some(function (id) { return busyMatch[id]; }) ? '保存中' : 'リアルタイム接続中', false);
  }
  function findMatch(data, matchId) {
    return flattenMatches(data).find(function (match) { return match.id === matchId; }) || null;
  }
  function saveMatch(matchId, side, kickIndex, mark, reset) {
    if (busyMatch[matchId] || !baseSnapshot || !window.db) return;
    var latest = currentSnapshot(), match = latest && findMatch(latest, matchId);
    if (!match || !match.teamAId || !match.teamBId) return;
    var oldInput = scoreInputs[matchId] || {};
    var expectedVersion = baseSnapshot.drawVersion || 'legacy';
    var inputMatchesVersion = oldInput.drawVersion === expectedVersion;
    var shotsA = inputMatchesVersion ? toShots(oldInput.shotsA, match.shotsA) : toShots(null, match.shotsA);
    var shotsB = inputMatchesVersion ? toShots(oldInput.shotsB, match.shotsB) : toShots(null, match.shotsB);
    var expectedResetA = shotsA.join(''), expectedResetB = shotsB.join(''), conflict = false;
    if (reset) { shotsA = []; shotsB = []; }
    else {
      var shots = side === 'A' ? shotsA : shotsB, opponent = side === 'A' ? shotsB : shotsA;
      if ((match.winnerId && kickIndex >= shots.length) || kickIndex > shots.length || (kickIndex === shots.length && !(kickIndex < 5 || (shots.length >= 5 && opponent.length >= kickIndex)))) return;
      shots[kickIndex] = mark;
    }
    busyMatch[matchId] = true; saveFeedback[matchId] = { text: '保存中…', error: false }; render(latest);
    db.ref('publicTournamentScoreInputs/' + eventId + '/' + matchId).transaction(function (current) {
      var currentVersion = current && current.drawVersion || '';
      var sameVersion = currentVersion === expectedVersion;
      var currentA = sameVersion ? toShots(current && current.shotsA, match.shotsA) : toShots(null, match.shotsA);
      var currentB = sameVersion ? toShots(current && current.shotsB, match.shotsB) : toShots(null, match.shotsB);
      if (reset) {
        if (sameVersion && (currentA.join('') !== expectedResetA || currentB.join('') !== expectedResetB)) { conflict = true; return; }
        currentA = []; currentB = [];
      }
      else {
        var currentShots = side === 'A' ? currentA : currentB;
        var currentOpponentShots = side === 'A' ? currentB : currentA;
        var transactionMatch = { aId: match.teamAId, bId: match.teamBId, shotsA: currentA, shotsB: currentB };
        pkResolveMatch(transactionMatch);
        var addingNextShot = kickIndex === currentShots.length;
        var nextShotAllowed = kickIndex < 5 || (currentShots.length >= 5 && currentOpponentShots.length >= kickIndex);
        if (kickIndex > currentShots.length || (addingNextShot && (transactionMatch.winnerId || !nextShotAllowed))) { conflict = true; return; }
        // 別端末の更新が先に届いても、最新の配列をベースに今回の指定結果を反映する。
        currentShots[kickIndex] = mark;
      }
      return { shotsA: currentA.join(''), shotsB: currentB.join(''), drawVersion: expectedVersion, updatedAt: Date.now() };
    }, function (error, committed, snapshot) {
      delete busyMatch[matchId];
      var resultMessage = '', resultError = false;
      if (error) {
        console.error('PK score write failed', error);
        resultMessage = '保存に失敗しました。Firebaseの publicTournamentScoreInputs ルールを適用してください。';
        resultError = true;
      } else if (!committed) {
        var latestInput = snapshot && snapshot.val();
        if (latestInput) scoreInputs[matchId] = latestInput;
        else delete scoreInputs[matchId];
        resultMessage = conflict ? '試合状況が更新されました。最新の記録を表示しました。次のキック枠を確認してください。' : '入力を反映できませんでした。最新データを表示しました。';
      } else scoreInputs[matchId] = snapshot.val();
      saveFeedback[matchId] = { text: resultMessage || '保存しました', error: resultError || !committed };
      render(currentSnapshot());
      if (resultMessage) message.textContent = resultMessage;
      if (resultError) setStatus('保存エラー', true);
      else if (!committed) setStatus(conflict ? '入力競合' : '未反映', true);
      else setTimeout(function () { delete saveFeedback[matchId]; render(currentSnapshot()); }, 2200);
    }, false);
  }
  window.scoreKick = function (matchId, side, kickIndex, mark) { saveMatch(matchId, side, kickIndex, mark, false); };
  window.scoreReset = function (matchId) {
    if (window.confirm('この試合のPK記録を消去しますか？勝ち上がり先が変わる場合、その後の記録も自動で更新されます。')) saveMatch(matchId, 'A', 0, '', true);
  };

  if (!validEventId) {
    root.innerHTML = '<div class="empty">大会IDがありません。運営から共有された大会別のスコア入力リンクを開いてください。</div>';
    message.textContent = '大会IDなし'; setStatus('大会IDなし', true); return;
  }
  if (!window.db) { message.textContent = 'Firebaseに接続できません。'; setStatus('接続エラー', true); return; }
  db.ref('publicTournaments/' + eventId).on('value', function (snapshot) { baseSnapshot = snapshot.val(); render(currentSnapshot()); }, function (error) { console.error(error); setStatus('読込エラー', true); message.textContent = '大会を読み込めません。'; });
  db.ref('publicTournamentScoreInputs/' + eventId).on('value', function (snapshot) { scoreInputs = snapshot.val() || {}; render(currentSnapshot()); }, function (error) { console.error(error); setStatus('読込エラー', true); message.textContent = '公開スコアを読み込めません。'; });
})();
