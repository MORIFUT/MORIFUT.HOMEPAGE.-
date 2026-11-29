(function () {
  'use strict';

  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var root = document.getElementById('tournament-content');
  var notice = document.getElementById('tournament-notice');
  var liveState = document.getElementById('live-state');
  var eventMeta = document.getElementById('event-meta');
  var eventTitle = document.getElementById('event-title');
  var previousMatches = null;
  var firstSnapshot = true;
  var groupColors = { A: '#d9ff3f', B: '#58d7ee', C: '#ffbf37', D: '#ff8290' };

  function setState(text, stateClass) {
    liveState.className = 'live-state' + (stateClass ? ' ' + stateClass : '');
    liveState.querySelector('b').textContent = text;
  }
  function setNotice(text, error) {
    notice.textContent = text;
    notice.className = 'notice' + (error ? ' is-error' : '');
  }
  function localTime(timestamp) {
    if (!Number(timestamp)) return '';
    return new Date(Number(timestamp)).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  }
  function eventDate(date) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    var bits = date.split('-').map(Number);
    var d = new Date(bits[0], bits[1] - 1, bits[2]);
    return (bits[1]) + '月' + bits[2] + '日（' + ['日', '月', '火', '水', '木', '金', '土'][d.getDay()] + '）';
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
    var now = {};
    allMatches(data).forEach(function (match) {
      now[match.id] = [match.teamAId || '', match.teamBId || '', match.status || '', match.scoreA || 0, match.scoreB || 0, (match.shotsA || []).join(''), (match.shotsB || []).join(''), match.winnerId || ''].join('|');
    });
    var changed = {};
    if (previousMatches) Object.keys(now).forEach(function (id) { if (previousMatches[id] !== now[id]) changed[id] = true; });
    previousMatches = now;
    return changed;
  }
  function teamLine(name, id, winner, right) {
    var cls = 'match-team' + (winner ? ' is-winner' : '');
    return '<div class="' + cls + '"' + (right ? ' style="justify-content:flex-end;text-align:right"' : '') + '><i class="team-dot" aria-hidden="true"></i><span>' + esc(name || '組合せ待ち') + '</span></div>';
  }
  function kickMarks(shots) {
    return (shots || []).map(function (mark) {
      return '<i class="kick-mark ' + (mark === 'O' ? 'is-goal' : mark === 'X' ? 'is-miss' : '') + '" aria-label="' + (mark === 'O' ? 'ゴール' : '失敗') + '">' + (mark === 'O' ? '○' : '×') + '</i>';
    }).join('');
  }
  function matchStatus(match) {
    if (match.status === 'complete') return { text: 'FINAL', cls: 'is-complete' };
    if (match.status === 'sudden-death') return { text: 'SUDDEN DEATH · LIVE', cls: 'is-live' };
    if (match.status === 'shootout') return { text: 'LIVE', cls: 'is-live' };
    if (!match.teamAId || !match.teamBId) return { text: 'WAITING FOR DRAW', cls: '' };
    return { text: 'UP NEXT', cls: '' };
  }
  function matchCard(match, changed) {
    var status = matchStatus(match);
    var hasTeams = !!(match.teamAId && match.teamBId);
    var scoreA = hasTeams ? Number(match.scoreA) || 0 : '—';
    var scoreB = hasTeams ? Number(match.scoreB) || 0 : '—';
    var complete = match.status === 'complete';
    var winnerA = complete && match.winnerId === match.teamAId;
    var winnerB = complete && match.winnerId === match.teamBId;
    var klass = 'match-card' + (complete ? ' is-complete' : '') + (changed && changed[match.id] ? ' is-animated' : '');
    var html = '<article class="' + klass + '"><div class="match-top"><span>' + esc(match.title || 'PK MATCH') + '</span><span class="match-status ' + status.cls + '">' + status.text + '</span></div>';
    html += '<div class="match-teams">' + teamLine(match.teamA, match.teamAId, winnerA, false) + '<div class="match-score">' + scoreA + '<em>—</em>' + scoreB + '</div>' + teamLine(match.teamB, match.teamBId, winnerB, true) + '</div>';
    if (hasTeams && ((match.shotsA || []).length || (match.shotsB || []).length)) html += '<div class="match-kicks" aria-label="PKの記録">' + kickMarks(match.shotsA) + '<em style="margin:0 5px;color:#9aa8b1;font-style:normal">/</em>' + kickMarks(match.shotsB) + '</div>';
    if (complete && match.winner) html += '<div class="match-winner">ADVANCES　' + esc(match.winner) + '</div>';
    return html + '</article>';
  }
  function standingsTable(group, teamsById) {
    var rows = group.standings || [];
    if (!rows.length) rows = (group.teams || []).map(function (id, index) { return { teamId: id, rank: index + 1, played: 0, wins: 0, goalDiff: 0, points: 0 }; });
    var html = '<div class="standings-scroll"><table class="standings"><thead><tr><th>RANK</th><th>TEAM</th><th>P</th><th>W</th><th>GD</th><th>PTS</th></tr></thead><tbody>';
    rows.forEach(function (row) {
      var rank = Number(row.rank) || 0;
      var rankClass = group.complete && rank === 1 ? ' class="rank-first"' : group.complete && rank === 2 ? ' class="rank-second"' : '';
      var name = (teamsById[row.teamId] || {}).name || 'チーム';
      html += '<tr' + rankClass + '><td><span class="rank-pill">' + (rank || '—') + '</span></td><th title="' + esc(name) + '">' + esc(name) + '</th><td>' + (Number(row.played) || 0) + '</td><td>' + (Number(row.wins) || 0) + '</td><td>' + (Number(row.goalDiff) > 0 ? '+' : '') + (Number(row.goalDiff) || 0) + '</td><td><b>' + (Number(row.points) || 0) + '</b></td></tr>';
    });
    return html + '</tbody></table></div>';
  }
  function renderGroups(data, changed, teamsById) {
    var html = '<section class="tournament-section"><div class="section-heading"><div><small>01 / GROUP STAGE</small><h2>グループリーグ</h2></div><p>各グループ3チーム総当たり。勝利3ポイント。各組1位が進出、2位は敗者復活戦へ。</p></div><div class="group-grid">';
    (data.groups || []).forEach(function (group) {
      var color = groupColors[group.id] || '#58d7ee';
      html += '<article class="group-card" style="--group-color:' + color + '"><header class="group-head"><span class="group-code">' + esc(group.id) + '</span><span class="group-title"><small>GROUP ' + esc(group.id) + '</small><b>' + (group.complete ? '順位確定' : 'グループ ' + esc(group.id)) + '</b></span><span class="group-complete ' + (group.complete ? 'is-done' : '') + '">' + (group.complete ? 'COMPLETE' : 'IN PLAY') + '</span></header>';
      html += standingsTable(group, teamsById) + '<div class="group-label"><span>GROUP MATCHES</span><span>' + ((group.matches || []).filter(function (match) { return match.status === 'complete'; }).length) + ' / 3 RESULTS</span></div><div class="group-games">';
      (group.matches || []).forEach(function (match) { html += matchCard(match, changed); });
      html += '</div></article>';
    });
    return html + '</div></section>';
  }
  function renderRepechage(data, changed) {
    var rounds = (data.repechage || {}).rounds || [];
    var semis = rounds[0] || [];
    var final = (rounds[1] || [])[0];
    return '<section class="tournament-section"><div class="section-heading"><div><small>02 / REPECHAGE</small><h2>敗者復活戦</h2></div><p>グループ各2位の4チームが準決勝と決勝を行い、勝者がプレーインへ。</p></div><div class="knockout-layout"><div class="knockout-column"><header><small>RUNNERS-UP · SEMI-FINALS</small><b>敗者復活 準決勝</b><span>各グループ2位の4チーム</span></header><div class="knockout-games">' + semis.map(function (match) { return matchCard(match, changed); }).join('') + '</div></div><div class="flow-arrow" aria-hidden="true">›</div><div class="knockout-column"><header><small>REPECHAGE FINAL</small><b>敗者復活 決勝</b><span>勝者がプレーインへ進出</span></header><div class="knockout-games">' + (final ? matchCard(final, changed) : '<div class="empty-state">対戦表準備中</div>') + '</div></div></div></section>';
  }
  function renderFinals(data, changed, teamsById) {
    var final = data.finalTournament || {};
    var seeds = final.groupWinnerSeeds || [];
    var seedHtml = seeds.map(function (id, index) { var team = teamsById[id] || {}; return '<span class="seed-chip"><i>' + (index + 1) + '</i>' + esc(team.name || '組1位') + '</span>'; }).join('');
    var champion = final.championId ? teamsById[final.championId] : null;
    return '<section class="tournament-section"><div class="section-heading"><div><small>03 / CHAMPIONSHIP</small><h2>決勝トーナメント</h2></div><p>組1位の成績順でシード。成績最下位の組1位と敗者復活勝者がプレーインを行います。</p></div>' +
      '<div class="seed-strip"><strong>GROUP WINNER SEEDS</strong><div class="seed-list">' + (seedHtml || '<span class="muted">グループ順位確定後にシードが決まります。</span>') + '</div></div>' +
      '<div class="finals-flow"><section class="finals-stage"><header><small>PLAY-IN</small><b>プレーイン</b></header>' + (final.playIn ? matchCard(final.playIn, changed) : '<div class="empty-state">組合せ待ち</div>') + '</section><div class="flow-arrow" aria-hidden="true">›</div>' +
      '<section class="finals-stage"><header><small>SEMI-FINALS</small><b>準決勝</b></header><div class="knockout-games">' + (final.semifinals || []).map(function (match) { return matchCard(match, changed); }).join('') + '</div></section><div class="flow-arrow" aria-hidden="true">›</div>' +
      '<section class="finals-stage is-final"><header><small>THE FINAL</small><b>決勝</b></header>' + (final.final ? matchCard(final.final, changed) : '<div class="empty-state">決勝進出チーム待ち</div>') + (champion ? '<div class="champion-banner"><small>TOURNAMENT CHAMPION</small><strong>' + esc(champion.name || '優勝チーム') + '</strong></div>' : '') + '</section></div></section>';
  }
  function render(data) {
    if (!data || data.format !== 'groups-repechage-playin' || Number(data.version) !== 1) {
      setState('NOT PUBLISHED', 'is-error');
      setNotice('この大会の公開トーナメントはまだ作成されていません。運営が4グループの抽選を作成すると表示されます。', false);
      eventTitle.textContent = '未公開';
      eventMeta.textContent = 'TOURNAMENT NOT PUBLISHED';
      root.innerHTML = '<div class="empty-state"><strong>大会情報は準備中です</strong>組分け公開後、対戦カードと結果がここに表示されます。</div>';
      return;
    }
    var changed = changedMatchIds(data);
    var teamsById = {};
    (data.teams || []).forEach(function (team) { teamsById[team.id] = team; });
    var matches = allMatches(data);
    var completed = matches.filter(function (match) { return match.status === 'complete'; }).length;
    var active = matches.some(function (match) { return match.status === 'shootout' || match.status === 'sudden-death'; });
    var champion = data.championId && teamsById[data.championId];
    eventTitle.textContent = data.eventName || 'MORIFUT PK CUP';
    eventMeta.textContent = [eventDate(data.eventDate), data.eventVenue].filter(Boolean).join('　·　') || 'MORIFUT PK CUP';
    if (champion) setState('CHAMPION CROWNED', 'is-live');
    else if (active) setState('LIVE', 'is-live');
    else if (completed > 0) setState('TOURNAMENT IN PROGRESS', 'is-live');
    else setState('DRAW READY', '');

    if (!data.groupStageComplete) setNotice('グループリーグ進行中 — 全12試合が確定すると、各組1位・2位の進出先とシードが自動で決まります。', false);
    else if (champion) setNotice('大会終了 — 優勝は ' + champion.name + '。ご参加ありがとうございました。', false);
    else setNotice('グループリーグ順位確定 — 敗者復活戦・プレーイン・決勝トーナメントを進行中です。', false);

    var html = '<div class="progress-strip"><span>TOURNAMENT PROGRESS</span><strong>' + completed + ' <i>/</i> ' + matches.length + '</strong><small>決着した試合</small></div>';
    html += renderGroups(data, changed, teamsById);
    html += renderRepechage(data, changed);
    html += renderFinals(data, changed, teamsById);
    if (data.updatedAt) html += '<div class="last-updated">LIVE DATA · UPDATED ' + esc(localTime(data.updatedAt)) + ' JST</div>';
    root.innerHTML = html;
    if (!firstSnapshot && Object.keys(changed).length) {
      var animated = root.querySelector('.match-card.is-animated');
      if (animated && typeof animated.scrollIntoView === 'function' && window.innerWidth < 680) animated.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    firstSnapshot = false;
  }

  if (!/^[A-Za-z0-9_-]{4,128}$/.test(eventId)) {
    setState('EVENT LINK REQUIRED', 'is-error');
    setNotice('大会別の公開URLが必要です。運営画面の「公開トーナメントサイト」から開いたリンクをご利用ください。', true);
    eventTitle.textContent = '大会リンクがありません';
    eventMeta.textContent = 'OPEN THE EVENT-SPECIFIC LINK';
    root.innerHTML = '<div class="empty-state"><strong>大会を指定してください</strong>運営画面で対象大会の公開リンクを開くと、ここにリアルタイムの対戦表が表示されます。</div>';
    return;
  }
  if (!window.db) {
    setState('CONNECTION ERROR', 'is-error');
    setNotice('Firebaseへ接続できません。ページを再読み込みしてください。', true);
    root.innerHTML = '<div class="empty-state">大会データに接続できませんでした。</div>';
    return;
  }

  setState('CONNECTING', '');
  db.ref('publicTournaments/' + eventId).on('value', function (snapshot) {
    render(snapshot.val());
  }, function (error) {
    console.error('Public tournament read failed', error);
    var code = String(error && (error.code || error.name) || 'unknown').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
    setState('ACCESS ERROR', 'is-error');
    setNotice('公開データを読み込めませんでした（Firebase: ' + code + '）。運営側でDatabase Rulesと接続先を確認してください。', true);
  });
})();
