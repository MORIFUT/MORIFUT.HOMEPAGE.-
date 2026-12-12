(function () {
  'use strict';
  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var validEventId = /^[A-Za-z0-9_-]{4,128}$/.test(eventId);
  var connection = document.getElementById('connection-state');
  var tournament = null, scoreMap = {};

  function setConnection(text, error) {
    connection.textContent = text;
    connection.className = 'connection' + (error ? ' is-error' : '');
  }
  function render() {
    var standings = document.getElementById('standings-content');
    var matchesRoot = document.getElementById('match-content');
    var champion = document.getElementById('champion-banner');
    if (!tournament || tournament.format !== MoriFutCupLeague.FORMAT) {
      document.getElementById('event-title').textContent = '大会速報';
      document.getElementById('event-meta').textContent = '大会情報を確認しています。';
      standings.innerHTML = '<div class="empty-state">この大会の結果はまだ公開されていません。運営がチーム編成を設定すると、ここに順位と試合結果が表示されます。</div>';
      matchesRoot.innerHTML = '';
      document.getElementById('team-count').textContent = '—';
      document.getElementById('match-progress').textContent = '未公開';
      document.getElementById('round-summary').textContent = '—';
      champion.hidden = true;
      return;
    }
    document.title = (tournament.eventName || '大会速報') + ' | MORIFUT';
    document.getElementById('event-title').textContent = tournament.eventName || '大会速報';
    document.getElementById('event-meta').textContent = [tournament.eventDate, tournament.eventTime, tournament.eventVenue].filter(Boolean).join(' ・ ');
    var result = MoriFutCupLeague.calculateStandings(tournament, scoreMap);
    document.getElementById('team-count').textContent = String(tournament.teamCount || 0);
    document.getElementById('match-progress').textContent = result.completed + ' / ' + result.total;
    document.getElementById('round-summary').textContent = result.completed === result.total ? '全試合終了' : (result.completed ? '進行中' : '試合前');
    if (result.champion) {
      champion.hidden = false;
      champion.innerHTML = '<span>CHAMPION</span><b>優勝　' + esc(result.champion.name) + '</b><small>勝ち点 ' + result.champion.points + ' ・ 得失点差 ' + (result.champion.goalDiff > 0 ? '+' : '') + result.champion.goalDiff + '</small>';
    } else if (result.tied) {
      champion.hidden = false;
      champion.innerHTML = '<span>TOURNAMENT COMPLETE</span><b>首位は同順位</b><small>勝ち点と得失点差が同じため、同率で表示しています。</small>';
    } else {
      champion.hidden = true;
      champion.innerHTML = '';
    }
    standings.innerHTML = result.teams.map(function (row) {
      return '<article class="standings-row' + (row.rank === 1 ? ' rank-first' : '') + '"><span class="rank-number">' + row.rank + '</span>' +
        '<div><div class="rank-team">' + esc(row.name) + '</div><div class="rank-detail">' + row.played + '試合　勝 ' + row.wins + ' ・ 分 ' + row.draws + ' ・ 負 ' + row.losses + '　得点 ' + row.goalsFor + '／失点 ' + row.goalsAgainst + '　得失 ' + (row.goalDiff > 0 ? '+' : '') + row.goalDiff + '</div></div>' +
        '<div class="rank-points"><b>' + row.points + '</b><small>勝ち点</small></div></article>';
    }).join('') || '<div class="empty-state">順位データはありません。</div>';
    var lastRound = 0, html = '';
    result.matches.forEach(function (match) {
      if (match.round !== lastRound) {
        if (lastRound) html += '</div>';
        html += '<h3 class="round-heading">第' + match.round + '節</h3><div class="match-list">';
        lastRound = match.round;
      }
      var teams = tournament.teams || {}, a = teams[match.teamAId] || {}, b = teams[match.teamBId] || {};
      html += '<article class="fixture-card' + (match.complete ? ' is-complete' : '') + '"><div class="fixture-head"><span>' + esc(match.title || ('第' + match.round + '節')) + '</span><span class="fixture-state">' + (match.complete ? '試合終了' : '試合前') + '</span></div>' +
        '<div class="fixture-body"><span class="fixture-team">' + esc(a.name || 'チーム') + '</span><span class="fixture-score">' + (match.complete ? match.scoreA + '<span class="dash">—</span>' + match.scoreB : '— : —') + '</span><span class="fixture-team">' + esc(b.name || 'チーム') + '</span></div></article>';
    });
    if (lastRound) html += '</div>';
    matchesRoot.innerHTML = html || '<div class="empty-state">対戦データがありません。</div>';
    setConnection('リアルタイム更新中', false);
  }
  if (!validEventId) { setConnection('大会IDなし', true); document.getElementById('standings-content').innerHTML = '<div class="empty-state">大会IDがURLにありません。</div>'; return; }
  if (!window.db) { setConnection('接続エラー', true); document.getElementById('standings-content').innerHTML = '<div class="empty-state">Firebaseに接続できません。</div>'; return; }
  db.ref('morifutCupTournaments/' + eventId).on('value', function (snapshot) { tournament = snapshot.val(); render(); }, function (error) { console.error(error); setConnection('読込エラー', true); });
  db.ref('morifutCupScores/' + eventId).on('value', function (snapshot) { scoreMap = snapshot.val() || {}; render(); }, function (error) { console.error(error); setConnection('読込エラー', true); });
})();
