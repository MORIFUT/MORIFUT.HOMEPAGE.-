(function () {
  'use strict';

  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var root = document.getElementById('tournament-content');
  var notice = document.getElementById('tournament-notice');
  var liveState = document.getElementById('live-state');
  var progressStrip = document.getElementById('progress-strip');
  var previousMatches = null;
  var groupColors = { A: '#d9ff3f', B: '#58d7ee', C: '#ffbf37', D: '#ff8290' };

  function setState(text, stateClass) {
    liveState.className = 'live-state' + (stateClass ? ' ' + stateClass : '');
    liveState.querySelector('b').textContent = text;
  }
  function setNotice(text) {
    if (notice) notice.textContent = text;
  }
  function allMatches(data) {
    var matches = [];
    (data.groups || []).forEach(function (group) { matches = matches.concat(group.matches || []); });
    (((data.repechage || {}).rounds) || []).forEach(function (round) { matches = matches.concat(round || []); });
    var final = data.finalTournament || {};
    if (final.playIn) matches.push(final.playIn);
    matches = matches.concat(final.semifinals || []);
    if (final.final) matches.push(final.final);
    return matches;
  }
  function changedMatchIds(data) {
    var current = {};
    var changed = {};
    allMatches(data).forEach(function (match) {
      if (!match || !match.id) return;
      var scoreA = Number(match.scoreA) || 0;
      var scoreB = Number(match.scoreB) || 0;
      var previous = previousMatches && previousMatches[match.id];
      current[match.id] = { scoreA: scoreA, scoreB: scoreB };
      if (previous) {
        changed[match.id] = {
          scoreA: previous.scoreA !== scoreA,
          scoreB: previous.scoreB !== scoreB
        };
      }
    });
    previousMatches = current;
    return changed;
  }
  function matchStatus(match) {
    if (match.status === 'complete') return { text: '終了', cls: 'is-complete' };
    if (match.status === 'sudden-death') return { text: 'サドンデス', cls: 'is-live' };
    if (match.status === 'shootout') return { text: '試合中', cls: 'is-live' };
    if (!match.teamAId || !match.teamBId) return { text: '対戦待ち', cls: '' };
    return { text: '開始前', cls: '' };
  }
  function teamLine(name, winner, right) {
    var safeName = name || '対戦相手待ち';
    var cls = 'match-team' + (winner ? ' is-winner' : '') + (right ? ' is-right' : '');
    return '<div class="' + cls + '"><i class="team-dot" aria-hidden="true"></i><span title="' + esc(safeName) + '">' + esc(safeName) + '</span></div>';
  }
  function kickMarks(shots) {
    return (shots || []).map(function (mark) {
      return '<i class="kick-mark ' + (mark === 'O' ? 'is-goal' : mark === 'X' ? 'is-miss' : '') + '" aria-label="' + (mark === 'O' ? '成功' : '失敗') + '">' + (mark === 'O' ? '○' : '×') + '</i>';
    }).join('');
  }
  function matchCard(match, changed) {
    match = match || {};
    var status = matchStatus(match);
    var hasTeams = !!(match.teamAId && match.teamBId);
    var scoreA = hasTeams ? Number(match.scoreA) || 0 : '—';
    var scoreB = hasTeams ? Number(match.scoreB) || 0 : '—';
    var complete = match.status === 'complete';
    var winnerA = complete && match.winnerId === match.teamAId;
    var winnerB = complete && match.winnerId === match.teamBId;
    var scoreChanged = changed && changed[match.id];
    var cardClass = 'match-card result-match-card' + (complete ? ' is-complete' : '') +
      (scoreChanged && (scoreChanged.scoreA || scoreChanged.scoreB) ? ' is-score-changed' : '');
    var scoreClassA = 'score-number' + (scoreChanged && scoreChanged.scoreA ? ' is-score-updated' : '');
    var scoreClassB = 'score-number' + (scoreChanged && scoreChanged.scoreB ? ' is-score-updated' : '');
    var label = [match.teamA || '対戦相手待ち', scoreA, '対', scoreB, match.teamB || '対戦相手待ち'].join(' ');
    var html = '<article class="' + cardClass + '" aria-label="' + esc(label) + '"><div class="match-top"><span class="match-status ' + status.cls + '">' + status.text + '</span></div>';
    html += '<div class="match-teams">' + teamLine(match.teamA, winnerA, false) +
      '<div class="match-score"><span class="' + scoreClassA + '">' + scoreA + '</span><em>—</em><span class="' + scoreClassB + '">' + scoreB + '</span></div>' +
      teamLine(match.teamB, winnerB, true) + '</div>';
    if (hasTeams && ((match.shotsA || []).length || (match.shotsB || []).length)) {
      html += '<div class="match-kicks" aria-label="PK結果">' + kickMarks(match.shotsA) + '<em>／</em>' + kickMarks(match.shotsB) + '</div>';
    }
    return html + '</article>';
  }
  function renderGroup(group, changed) {
    var groupId = String(group.id || '').toUpperCase();
    var games = group.matches || [];
    var html = '<section class="group-card result-group" style="--group-color:' + (groupColors[groupId] || '#58d7ee') + '" aria-label="' + esc(groupId) + '組の試合結果">';
    html += '<h2 class="result-group-heading"><span>' + esc(groupId) + '</span>組</h2><div class="group-games">';
    if (games.length) html += games.map(function (match) { return matchCard(match, changed); }).join('');
    else html += '<div class="empty-match">試合結果なし</div>';
    return html + '</div></section>';
  }
  function renderKnockoutColumn(title, matches, changed) {
    var content = matches.length ? matches.map(function (match) { return matchCard(match, changed); }).join('') : '<div class="empty-match">対戦待ち</div>';
    return '<section class="knockout-column result-column"><h2>' + title + '</h2><div class="result-match-list">' + content + '</div></section>';
  }
  function renderOverview(data, changed) {
    var groups = data.groups || [];
    var finals = data.finalTournament || {};
    var rounds = ((data.repechage || {}).rounds) || [];
    var repechage = (rounds[0] || []).concat((rounds[1] || []).slice(0, 1));
    var playIn = finals.playIn ? [finals.playIn] : [];
    var semifinals = finals.semifinals || [];
    var final = finals.final ? [finals.final] : [];
    var html = '<div class="results-group-grid">' + groups.map(function (group) { return renderGroup(group, changed); }).join('') + '</div>';
    html += '<div class="results-knockout-grid">';
    html += renderKnockoutColumn('敗者復活', repechage, changed);
    html += renderKnockoutColumn('プレーイン', playIn, changed);
    html += renderKnockoutColumn('準決勝', semifinals, changed);
    html += renderKnockoutColumn('決勝', final, changed);
    html += '</div>';
    return html;
  }
  function render(data) {
    if (!data || data.format !== 'groups-repechage-playin' || Number(data.version) !== 1) {
      setState('未公開', 'is-error');
      setNotice('大会の公開データがありません。');
      progressStrip.innerHTML = '<span>試合終了</span><strong>—</strong><small>データ未公開</small>';
      root.innerHTML = '<div class="empty-state">大会結果はまだ公開されていません。</div>';
      return;
    }
    var changed = changedMatchIds(data);
    var matches = allMatches(data);
    var completed = matches.filter(function (match) { return match.status === 'complete'; }).length;
    var active = matches.some(function (match) { return match.status === 'shootout' || match.status === 'sudden-death'; });
    var championId = data.championId || (data.finalTournament || {}).championId;
    if (championId) setState('終了', 'is-live');
    else if (active) setState('試合中', 'is-live');
    else if (completed) setState('進行中', 'is-live');
    else setState('公開中', '');
    setNotice(completed + '試合終了');
    progressStrip.innerHTML = '<span>試合終了</span><strong>' + completed + '<i>／</i>' + matches.length + '</strong><small>試合</small>';
    root.innerHTML = renderOverview(data, changed);
  }

  if (!/^[A-Za-z0-9_-]{4,128}$/.test(eventId)) {
    setState('大会IDなし', 'is-error');
    setNotice('大会別の公開リンクをご利用ください。');
    progressStrip.innerHTML = '<span>試合終了</span><strong>—</strong><small>大会IDなし</small>';
    root.innerHTML = '<div class="empty-state">大会別の公開リンクを開いてください。</div>';
    return;
  }
  if (!window.db) {
    setState('接続エラー', 'is-error');
    setNotice('大会データに接続できません。');
    progressStrip.innerHTML = '<span>試合終了</span><strong>—</strong><small>接続できません</small>';
    root.innerHTML = '<div class="empty-state">大会データを読み込めませんでした。</div>';
    return;
  }

  setState('接続中', '');
  db.ref('publicTournaments/' + eventId).on('value', function (snapshot) {
    render(snapshot.val());
  }, function (error) {
    console.error('Public tournament read failed', error);
    var code = String(error && (error.code || error.name) || 'unknown').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
    setState('読込エラー', 'is-error');
    setNotice('公開データを読み込めませんでした。');
    progressStrip.innerHTML = '<span>試合終了</span><strong>—</strong><small>読込エラー ' + esc(code) + '</small>';
  });
})();
