(function () {
  'use strict';

  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var root = document.getElementById('tournament-content');
  var notice = document.getElementById('tournament-notice');
  var liveState = document.getElementById('live-state');
  var eventMeta = document.getElementById('event-meta');
  var eventTitle = document.getElementById('event-title');
  var progressStrip = document.getElementById('progress-strip');
  var stageRail = document.getElementById('stage-rail');
  var previousMatches = null;
  var latestData = null;
  var firstSnapshot = true;
  var activeStage = 0;
  var lastAutomaticStage = null;
  var stageNames = ['グループリーグ', '敗者復活戦', 'プレーイン', '準決勝', '決勝'];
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
    return new Date(Number(timestamp)).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function eventDate(date) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    var bits = date.split('-').map(Number);
    var d = new Date(bits[0], bits[1] - 1, bits[2]);
    return bits[1] + '月' + bits[2] + '日（' + ['日', '月', '火', '水', '木', '金', '土'][d.getDay()] + '）';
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
  function isResolved(match) {
    return !!match && (match.status === 'complete' || !!match.winnerId);
  }
  function isLive(match) {
    return !!match && (match.status === 'shootout' || match.status === 'sudden-death');
  }
  function automaticStage(data) {
    var repechageRounds = ((data.repechage || {}).rounds) || [];
    var repechageSemis = repechageRounds[0] || [];
    var repechageFinal = (repechageRounds[1] || [])[0];
    var finals = data.finalTournament || {};
    var playIn = finals.playIn;
    var semis = finals.semifinals || [];
    var final = finals.final;
    if (data.championId || finals.championId || isResolved(final) || isLive(final)) return 4;
    if (semis.length && semis.every(isResolved)) return 4;
    if (semis.some(function (match) { return isResolved(match) || isLive(match); })) return 3;
    if (isResolved(playIn)) return 3;
    if (isLive(playIn)) return 2;
    if (isResolved(repechageFinal)) return 2;
    if (isLive(repechageFinal) || repechageSemis.some(function (match) { return isResolved(match) || isLive(match); })) return 1;
    if (data.groupStageComplete) return 1;
    return 0;
  }
  function updateStageTabs(stage) {
    if (!stageRail) return;
    Array.prototype.forEach.call(stageRail.querySelectorAll('[data-stage]'), function (button) {
      var selected = Number(button.getAttribute('data-stage')) === stage;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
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
    if (match.status === 'complete') return { text: '試合終了', cls: 'is-complete' };
    if (match.status === 'sudden-death') return { text: 'サドンデス', cls: 'is-live' };
    if (match.status === 'shootout') return { text: '試合中', cls: 'is-live' };
    if (!match.teamAId || !match.teamBId) return { text: '対戦相手待ち', cls: '' };
    return { text: '次の試合', cls: '' };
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
    var klass = 'match-card' + (complete ? ' is-complete' : '') + (changed && changed[match.id] ? ' is-animated' : '');
    var html = '<article class="' + klass + '"><div class="match-top"><span>' + esc(match.title || 'PK対戦') + '</span><span class="match-status ' + status.cls + '">' + status.text + '</span></div>';
    html += '<div class="match-teams">' + teamLine(match.teamA, match.teamAId, winnerA, false) + '<div class="match-score">' + scoreA + '<em>—</em>' + scoreB + '</div>' + teamLine(match.teamB, match.teamBId, winnerB, true) + '</div>';
    if (hasTeams && ((match.shotsA || []).length || (match.shotsB || []).length)) html += '<div class="match-kicks" aria-label="PKの記録">' + kickMarks(match.shotsA) + '<em style="margin:0 5px;color:#9aa8b1;font-style:normal">／</em>' + kickMarks(match.shotsB) + '</div>';
    if (complete && match.winner) html += '<div class="match-winner">次のステージへ：' + esc(match.winner) + '</div>';
    return html + '</article>';
  }
  function standingsTable(group, teamsById) {
    var rows = group.standings || [];
    if (!rows.length) rows = (group.teams || []).map(function (id, index) { return { teamId: id, rank: index + 1, played: 0, wins: 0, goalDiff: 0, points: 0 }; });
    var html = '<div class="standings-scroll"><table class="standings"><thead><tr><th>順位</th><th>チーム</th><th>試合</th><th>勝</th><th>得失点</th><th>勝点</th></tr></thead><tbody>';
    rows.forEach(function (row) {
      var rank = Number(row.rank) || 0;
      var rankClass = group.complete && rank === 1 ? ' class="rank-first"' : group.complete && rank === 2 ? ' class="rank-second"' : '';
      var name = (teamsById[row.teamId] || {}).name || 'チーム';
      html += '<tr' + rankClass + '><td><span class="rank-pill">' + (rank || '—') + '</span></td><th title="' + esc(name) + '">' + esc(name) + '</th><td>' + (Number(row.played) || 0) + '</td><td>' + (Number(row.wins) || 0) + '</td><td>' + (Number(row.goalDiff) > 0 ? '+' : '') + (Number(row.goalDiff) || 0) + '</td><td><b>' + (Number(row.points) || 0) + '</b></td></tr>';
    });
    return html + '</tbody></table></div>';
  }
  function stageShell(stage, title, description, content) {
    return '<section class="tournament-section stage-page" data-stage-page="' + stage + '"><div class="section-heading"><div><small>ステージ ' + String(stage + 1).padStart(2, '0') + '／05</small><h2>' + title + '</h2></div><p>' + description + '</p></div>' + content + '</section>';
  }
  function renderGroups(data, changed, teamsById) {
    var html = '<div class="group-grid">';
    (data.groups || []).forEach(function (group) {
      var color = groupColors[group.id] || '#58d7ee';
      var matches = group.matches || [];
      var done = matches.filter(function (match) { return match.status === 'complete'; }).length;
      html += '<article class="group-card" style="--group-color:' + color + '"><header class="group-head"><span class="group-code">' + esc(group.id) + '</span><span class="group-title"><small>グループ ' + esc(group.id) + '</small><b>' + (group.complete ? '順位確定' : '順位未確定') + '</b></span><span class="group-complete ' + (group.complete ? 'is-done' : '') + '">' + (group.complete ? '確定' : '進行中') + '</span></header>';
      html += standingsTable(group, teamsById) + '<div class="group-label"><span>対戦結果</span><span>' + done + '／' + matches.length + '試合終了</span></div><div class="group-games">';
      matches.forEach(function (match) { html += matchCard(match, changed); });
      html += '</div></article>';
    });
    html += '</div>';
    return stageShell(0, 'グループリーグ', '各グループ3チームで総当たり戦を行います。試合結果と順位は自動で更新されます。', html);
  }
  function renderRepechage(data, changed) {
    var rounds = ((data.repechage || {}).rounds) || [];
    var semis = rounds[0] || [];
    var final = (rounds[1] || [])[0];
    var html = '<div class="repechage-layout"><section class="round-block"><header><b>敗者復活 準決勝</b><small>グループ各2位のチーム</small></header><div class="stage-match-list is-two">';
    html += semis.length ? semis.map(function (match) { return matchCard(match, changed); }).join('') : '<div class="empty-state">対戦相手が決まるまでお待ちください</div>';
    html += '</div></section><section class="round-block repechage-final"><header><b>敗者復活 決勝</b><small>勝者がプレーインへ進出</small></header><div class="stage-match-list">';
    html += final ? matchCard(final, changed) : '<div class="empty-state">準決勝終了後に対戦が決まります</div>';
    html += '</div></section></div>';
    return stageShell(1, '敗者復活戦', '各グループ2位の4チームが準決勝と決勝を行い、勝者が次のステージへ進みます。', html);
  }
  function renderPlayIn(data, changed) {
    var finals = data.finalTournament || {};
    var playIn = finals.playIn;
    var html = '<div class="stage-focus-wrap"><p class="stage-focus-note">敗者復活戦の勝者とグループ1位のチームが対戦します。勝者は準決勝へ進みます。</p><div class="stage-focus-card">';
    html += playIn ? matchCard(playIn, changed) : '<div class="empty-state">前のステージ終了後に対戦が決まります</div>';
    html += '</div></div>';
    return stageShell(2, 'プレーイン', '決勝トーナメントへ進むチームを決める一戦です。', html);
  }
  function renderSemifinals(data, changed, teamsById) {
    var finals = data.finalTournament || {};
    var seeds = (finals.groupWinnerSeeds || []).map(function (id, index) {
      var name = (teamsById[id] || {}).name || 'グループ1位';
      return '<span class="seed-chip"><i>' + (index + 1) + '</i>' + esc(name) + '</span>';
    }).join('');
    var semis = finals.semifinals || [];
    var html = seeds ? '<div class="seed-strip"><strong>グループ1位</strong><div class="seed-list">' + seeds + '</div></div>' : '';
    html += '<div class="stage-match-list is-two">' + (semis.length ? semis.map(function (match) { return matchCard(match, changed); }).join('') : '<div class="empty-state">前のステージ終了後に対戦が決まります</div>') + '</div>';
    return stageShell(3, '準決勝', '各試合の勝者が決勝へ進みます。対戦カードと結果はリアルタイムで更新されます。', html);
  }
  function renderFinal(data, changed, teamsById) {
    var finals = data.finalTournament || {};
    var final = finals.final;
    var championId = data.championId || finals.championId;
    var champion = championId && teamsById[championId];
    var html = '<div class="stage-focus-wrap"><p class="stage-focus-note">大会の優勝チームが決まる最終試合です。</p><div class="stage-focus-card stage-final-card">';
    html += final ? matchCard(final, changed) : '<div class="empty-state">準決勝終了後に対戦が決まります</div>';
    if (champion) html += '<div class="champion-banner"><small>優勝</small><strong>' + esc(champion.name || '優勝チーム') + '</strong></div>';
    html += '</div></div>';
    return stageShell(4, '決勝', '最後まで勝ち上がった2チームが優勝をかけて対戦します。', html);
  }
  function renderStage(data, changed, teamsById, stage) {
    if (stage === 1) return renderRepechage(data, changed);
    if (stage === 2) return renderPlayIn(data, changed);
    if (stage === 3) return renderSemifinals(data, changed, teamsById);
    if (stage === 4) return renderFinal(data, changed, teamsById);
    return renderGroups(data, changed, teamsById);
  }
  function updateProgress(data, stage) {
    var matches = allMatches(data);
    var completed = matches.filter(function (match) { return match.status === 'complete'; }).length;
    progressStrip.innerHTML = '<span>大会の進み具合</span><strong>' + completed + ' <i>／</i> ' + matches.length + '</strong><small>試合終了</small><span class="progress-current">表示中：' + stageNames[stage] + '</span>';
  }
  function renderCurrentStage() {
    if (!latestData) return;
    var teamsById = {};
    (latestData.teams || []).forEach(function (team) { teamsById[team.id] = team; });
    updateStageTabs(activeStage);
    updateProgress(latestData, activeStage);
    root.innerHTML = renderStage(latestData, {}, teamsById, activeStage);
  }
  function render(data) {
    if (!data || data.format !== 'groups-repechage-playin' || Number(data.version) !== 1) {
      latestData = null;
      setState('未公開', 'is-error');
      setNotice('この大会の公開データはまだありません。運営による組分けの公開後に表示されます。', false);
      eventTitle.textContent = '未公開の大会';
      eventMeta.textContent = '大会情報を準備中です';
      progressStrip.innerHTML = '<span>大会の進み具合</span><strong>—</strong><small>組分けの公開をお待ちください</small>';
      root.innerHTML = '<div class="empty-state"><strong>大会情報は準備中です</strong>運営が組分けを公開すると、試合と結果がここに表示されます。</div>';
      return;
    }
    latestData = data;
    var detectedStage = automaticStage(data);
    if (lastAutomaticStage === null || detectedStage !== lastAutomaticStage) activeStage = detectedStage;
    lastAutomaticStage = detectedStage;
    var changed = changedMatchIds(data);
    var teamsById = {};
    (data.teams || []).forEach(function (team) { teamsById[team.id] = team; });
    var matches = allMatches(data);
    var completed = matches.filter(function (match) { return match.status === 'complete'; }).length;
    var active = matches.some(isLive);
    var championId = data.championId || (data.finalTournament || {}).championId;
    var champion = championId && teamsById[championId];
    eventTitle.textContent = data.eventName || 'MORIFUT PK大会';
    eventMeta.textContent = [eventDate(data.eventDate), data.eventVenue].filter(Boolean).join('　・　') || 'MORIFUT PK大会';
    if (champion) setState('優勝決定', 'is-live');
    else if (active) setState('試合中', 'is-live');
    else if (completed > 0) setState('大会進行中', 'is-live');
    else setState('組合せ公開中', '');

    if (champion) setNotice('大会終了。優勝は「' + (champion.name || '優勝チーム') + '」です。ご参加ありがとうございました。', false);
    else if (activeStage === 0) setNotice('グループリーグ進行中です。試合結果が確定すると順位が自動で更新されます。', false);
    else if (activeStage === 1) setNotice('グループリーグ終了。敗者復活戦を行っています。', false);
    else if (activeStage === 2) setNotice('敗者復活戦終了。次はプレーインです。', false);
    else if (activeStage === 3) setNotice('プレーイン終了。準決勝を行っています。', false);
    else setNotice('準決勝終了。優勝を決める決勝を行います。', false);

    updateStageTabs(activeStage);
    updateProgress(data, activeStage);
    root.innerHTML = renderStage(data, changed, teamsById, activeStage);
    if (!firstSnapshot && Object.keys(changed).length && window.innerWidth < 680) {
      var animated = root.querySelector('.match-card.is-animated');
      if (animated && typeof animated.scrollIntoView === 'function') animated.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    firstSnapshot = false;
  }

  if (stageRail) stageRail.addEventListener('click', function (event) {
    var button = event.target.closest('[data-stage]');
    if (!button) return;
    activeStage = Number(button.getAttribute('data-stage'));
    updateStageTabs(activeStage);
    renderCurrentStage();
  });

  if (!/^[A-Za-z0-9_-]{4,128}$/.test(eventId)) {
    setState('大会IDが必要', 'is-error');
    setNotice('大会別の公開リンクを開いてください。運営画面から対象大会のリンクを共有できます。', true);
    eventTitle.textContent = '大会リンクがありません';
    eventMeta.textContent = '大会別リンクをご利用ください';
    progressStrip.innerHTML = '<span>大会の進み具合</span><strong>—</strong><small>大会IDを確認してください</small>';
    root.innerHTML = '<div class="empty-state"><strong>大会を指定してください</strong>運営画面で対象大会の公開リンクを開くと、試合と結果が表示されます。</div>';
    return;
  }
  if (!window.db) {
    setState('接続エラー', 'is-error');
    setNotice('大会データに接続できませんでした。ページを再読み込みしてください。', true);
    progressStrip.innerHTML = '<span>大会の進み具合</span><strong>—</strong><small>接続できません</small>';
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
    setNotice('公開データを読み込めませんでした（Firebase：' + code + '）。運営側で設定を確認します。', true);
    progressStrip.innerHTML = '<span>大会の進み具合</span><strong>—</strong><small>公開データを読めません</small>';
  });
})();
