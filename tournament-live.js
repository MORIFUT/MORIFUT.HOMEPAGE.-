(function () {
  'use strict';

  var eventId = new URLSearchParams(window.location.search).get('event') || '';
  var root = document.getElementById('tournament-content');
  var notice = document.getElementById('tournament-notice');
  var liveState = document.getElementById('live-state');
  var progressStrip = document.getElementById('progress-strip');
  var previousMatches = null;
  var currentData = null;
  var currentStageIndex = 0;
  var stageSelectionMade = false;
  var manualHoldUntil = 0;
  var autoStageTimer = null;
  var groupRanksRevealed = false;
  var groupRanksRevealTimer = null;
  var championOverlay = null;
  var championReturnTimer = null;
  var celebratedChampions = {};
  var groupColors = { A: '#d9ff3f', B: '#58d7ee', C: '#ffbf37', D: '#ff8290' };

  function setState(text, stateClass) {
    liveState.className = 'live-state' + (stateClass ? ' ' + stateClass : '');
    liveState.querySelector('b').textContent = text;
  }
  function setNotice(text) {
    if (notice) notice.textContent = text;
  }
  function changedShotIndex(before, after) {
    var changedIndex = -1;
    var count = Math.max(before.length, after.length);
    for (var i = 0; i < count; i++) if ((before.charAt(i) || '') !== (after.charAt(i) || '')) changedIndex = i;
    return changedIndex;
  }
  function allMatches(data) {
    var matches = [];
    (data.groups || []).forEach(function (group) { matches = matches.concat(group.matches || []); });
    (((data.repechage || {}).rounds) || []).forEach(function (round) { matches = matches.concat(round || []); });
    var final = data.finalTournament || {};
    matches = matches.concat(final.quarterfinals || []);
    if (final.playIn) matches.push(final.playIn);
    matches = matches.concat(final.semifinals || []);
    if (final.thirdPlace) matches.push(final.thirdPlace);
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
      var shotsA = (match.shotsA || []).join('');
      var shotsB = (match.shotsB || []).join('');
      var previous = previousMatches && previousMatches[match.id];
      current[match.id] = { scoreA: scoreA, scoreB: scoreB, shotsA: shotsA, shotsB: shotsB,
        status: match.status || '', winnerId: match.winnerId || null };
      if (previous) {
        var scoreChangedA = previous.scoreA !== scoreA;
        var scoreChangedB = previous.scoreB !== scoreB;
        var winnerChanged = !!match.winnerId && previous.winnerId !== match.winnerId;
        changed[match.id] = {
          scoreA: scoreChangedA,
          scoreB: scoreChangedB,
          updated: scoreChangedA || scoreChangedB || previous.shotsA !== shotsA || previous.shotsB !== shotsB || previous.status !== (match.status || '') || previous.winnerId !== (match.winnerId || null),
          shotAIndex: changedShotIndex(previous.shotsA, shotsA),
          shotBIndex: changedShotIndex(previous.shotsB, shotsB),
          winnerChanged: winnerChanged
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
    return { text: '', cls: '' };
  }
  function teamLine(name, winner, right) {
    var safeName = name || '対戦相手待ち';
    var cls = 'match-team' + (winner ? ' is-winner' : '') + (right ? ' is-right' : '');
    return '<div class="' + cls + '"><i class="team-dot" aria-hidden="true"></i><span title="' + esc(safeName) + '">' + esc(safeName) + '</span></div>';
  }
  function kickMarks(shots, updatedIndex) {
    return (shots || []).map(function (mark, index) {
      return '<i class="kick-mark ' + (mark === 'O' ? 'is-goal' : mark === 'X' ? 'is-miss' : '') + (index === updatedIndex ? ' is-updated' : '') + '" aria-label="' + (mark === 'O' ? '成功' : '失敗') + '">' + (mark === 'O' ? '○' : '×') + '</i>';
    }).join('');
  }
  function matchCard(match, changed, knockout) {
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
      (scoreChanged && scoreChanged.updated ? ' is-score-changed' : '');
    var scoreClassA = 'score-number' + (scoreChanged && scoreChanged.scoreA ? ' is-score-updated' : '');
    var scoreClassB = 'score-number' + (scoreChanged && scoreChanged.scoreB ? ' is-score-updated' : '');
    var label = [match.teamA || '対戦相手待ち', scoreA, '対', scoreB, match.teamB || '対戦相手待ち'].join(' ');
    var statusHtml = status.text ? '<div class="match-top"><span class="match-status ' + status.cls + '">' + status.text + '</span></div>' : '';
    var html = '<article class="' + cardClass + '" aria-label="' + esc(label) + '">' + statusHtml;
    html += '<div class="match-teams">' + teamLine(match.teamA, winnerA, false) +
      '<div class="match-score"><span class="' + scoreClassA + '">' + scoreA + '</span><em>—</em><span class="' + scoreClassB + '">' + scoreB + '</span></div>' +
      teamLine(match.teamB, winnerB, true) + '</div>';
    if (knockout && complete && (winnerA || winnerB)) {
      var winnerName = winnerA ? match.teamA : match.teamB;
      var winnerLabel = match.id === 'final' ? '大会優勝' : match.id === 'third-place' ? '3位決定' : '勝ち上がり決定';
      var advances = match.id === 'final' || match.id === 'third-place' ? '' : '<small>次のステージへ進出</small>';
      html += '<div class="match-winner' + (scoreChanged && scoreChanged.winnerChanged ? ' is-revealed' : '') + '"><span>' + winnerLabel + '</span><b>' + esc(winnerName) + '</b>' + advances + '</div>';
    }
    if (hasTeams && ((match.shotsA || []).length || (match.shotsB || []).length)) {
      html += '<div class="match-kicks" aria-label="PK結果">' + kickMarks(match.shotsA, scoreChanged ? scoreChanged.shotAIndex : -1) + '<em>／</em>' + kickMarks(match.shotsB, scoreChanged ? scoreChanged.shotBIndex : -1) + '</div>';
    }
    return html + '</article>';
  }
  function renderGroup(group, changed) {
    var groupId = String(group.id || '').toUpperCase();
    var games = group.matches || [];
    var html = '<section class="group-card result-group" style="--group-color:' + (groupColors[groupId] || '#58d7ee') + '" aria-label="' + esc(groupId) + '組の試合結果">';
    html += '<h2 class="result-group-heading"><span>' + esc(groupId) + '</span>組</h2><div class="group-games">';
    if (games.length) html += games.map(function (match) { return matchCard(match, changed, false); }).join('');
    else html += '<div class="empty-match">試合結果なし</div>';
    return html + '</div></section>';
  }
  function renderKnockoutColumn(title, matches, changed) {
    var content = matches.length ? matches.map(function (match) { return matchCard(match, changed, true); }).join('') : '<div class="empty-match">対戦待ち</div>';
    return '<section class="knockout-column result-column"><h2>' + title + '</h2><div class="result-match-list">' + content + '</div></section>';
  }
  function renderGroupRanks(data, animate) {
    if (!data.groupStageComplete) return '';
    var teamNames = {};
    (data.teams || []).forEach(function (team) { teamNames[team.id] = team.name || '参加チーム'; });
    var cards = (data.groups || []).map(function (group) {
      var groupId = String(group.id || '').toUpperCase();
      var rows = (group.standings || []).map(function (row, index) {
        var goalDiff = Number(row.goalDiff) || 0;
        var diff = goalDiff > 0 ? '+' + goalDiff : String(goalDiff);
        return '<li class="group-rank-row rank-' + (index + 1) + '" style="--rank-index:' + index + '"><span class="group-rank-number">' + (row.rank || index + 1) + '</span><b>' + esc(teamNames[row.teamId] || row.name || '参加チーム') + '</b><small>勝点 ' + (Number(row.points) || 0) + ' ・ 得失 ' + diff + '</small></li>';
      }).join('');
      return '<article class="group-rank-card" style="--group-color:' + (groupColors[groupId] || '#58d7ee') + '"><h3><i>' + esc(groupId) + '</i>組 順位</h3><ol>' + rows + '</ol></article>';
    }).join('');
    return '<section class="group-rank-board' + (animate ? ' is-rank-reveal' : '') + '" aria-label="グループステージ最終順位"><header><small>GROUP STAGE COMPLETE</small><h2>グループ順位</h2><p>各グループの全試合が終了しました</p></header><div class="group-rank-grid">' + cards + '</div></section>';
  }
  function completedFinalPodium(data) {
    var finals = data && data.finalTournament || {};
    var finalMatch = finals.final || {}, thirdMatch = finals.thirdPlace || {};
    if (finalMatch.status !== 'complete' || thirdMatch.status !== 'complete' || !finalMatch.winnerId || !thirdMatch.winnerId) return null;
    var firstId = String(finalMatch.winnerId);
    var secondId = String(String(finalMatch.teamAId) === firstId ? finalMatch.teamBId || '' : finalMatch.teamAId || '');
    var thirdId = String(thirdMatch.winnerId);
    if (!secondId || firstId === secondId || firstId === thirdId || secondId === thirdId) return null;
    var teams = {};
    (data.teams || []).forEach(function (team) { if (team && team.id) teams[String(team.id)] = team.name || ''; });
    function nameFor(id, match) {
      if (teams[id]) return teams[id];
      return String(match.teamAId) === id ? (match.teamA || '参加チーム') : (match.teamB || '参加チーム');
    }
    return [
      { rank: 2, title: '2位', label: '準優勝', id: secondId, name: nameFor(secondId, finalMatch) },
      { rank: 1, title: '1位', label: '優勝', id: firstId, name: nameFor(firstId, finalMatch) },
      { rank: 3, title: '3位', label: '3位決定戦 勝者', id: thirdId, name: nameFor(thirdId, thirdMatch) }
    ];
  }
  function finalPodiumCard(result, className) {
    return '<article class="' + className + ' rank-' + result.rank + '" aria-label="' + result.title + ' ' + esc(result.name) + '"><span class="final-podium-place">' + result.title + '</span><small>' + esc(result.label) + '</small><b>' + esc(result.name) + '</b></article>';
  }
  function renderFinalPodium(data, animate) {
    var podium = completedFinalPodium(data);
    if (!podium) return '';
    var cards = podium.map(function (result) { return finalPodiumCard(result, 'final-podium-card'); }).join('');
    return '<section class="final-podium-board' + (animate ? ' is-podium-reveal' : '') + '" aria-label="大会最終順位"><header><small>大会最終結果</small><h2>大会最終順位</h2><p>1位・2位・3位が確定しました</p></header><div class="final-podium-grid">' + cards + '</div></section>';
  }
  function getStages(data) {
    var groups = data.groups || [];
    var finals = data.finalTournament || {};
    var rounds = ((data.repechage || {}).rounds) || [];
    var repechage = (rounds[0] || []).concat((rounds[1] || []).slice(0, 1));
    var quarterfinals = finals.quarterfinals || [];
    var is16 = Number(data.teamCount) === 16;
    var stages = [
      { id: 'groups', label: 'グループステージ', matches: groups.reduce(function (all, group) { return all.concat(group.matches || []); }, []), content: function (changed) {
        return '<div class="results-group-grid">' + groups.map(function (group) { return renderGroup(group, changed); }).join('') + '</div>';
      } },
      { id: 'repechage', label: '敗者復活戦', matches: repechage, content: function (changed) { return renderKnockoutColumn('敗者復活戦', repechage, changed); } },
      { id: 'playin', label: 'プレーイン', matches: finals.playIn ? [finals.playIn] : [], content: function (changed) {
        return '<div class="playin-stage">' + (is16 ? '<p class="selection-info">' + esc(typeof pkPlayInSummary === 'function' ? pkPlayInSummary(data) : '') + '</p>' : '') + renderKnockoutColumn('プレーイン', finals.playIn ? [finals.playIn] : [], changed) + '</div>';
      } },
      { id: 'semifinals', label: '準決勝', matches: finals.semifinals || [], content: function (changed) { return renderKnockoutColumn('準決勝', finals.semifinals || [], changed); } },
      { id: 'third-place', label: '3位決定戦', matches: finals.thirdPlace ? [finals.thirdPlace] : [], content: function (changed) { return renderKnockoutColumn('3位決定戦', finals.thirdPlace ? [finals.thirdPlace] : [], changed); } },
      { id: 'final', label: '決勝', matches: finals.final ? [finals.final] : [], content: function (changed) { return renderKnockoutColumn('決勝', finals.final ? [finals.final] : [], changed); } }
    ];
    if (is16) stages.splice(1, 0, { id: 'quarterfinals', label: '準々決勝', matches: quarterfinals, content: function (changed) { return renderKnockoutColumn('準々決勝', quarterfinals, changed); } });
    return stages;
  }
  function renderStageNavigation(stages, selectedIndex) {
    var tabs = stages.map(function (stage, index) {
      var selected = index === selectedIndex;
      var complete = stage.matches.length > 0 && stage.matches.every(function (match) { return match.status === 'complete'; });
      return '<button type="button" class="stage-step' + (selected ? ' is-active' : '') + (complete ? ' is-complete' : '') + '" data-stage-index="' + index + '" aria-current="' + (selected ? 'step' : 'false') + '"><span class="stage-step-number">' + String(index + 1).padStart(2, '0') + '</span><span class="stage-step-label">' + esc(stage.label) + '</span></button>';
    }).join('');
    var previousDisabled = selectedIndex === 0 ? ' disabled' : '';
    var nextDisabled = selectedIndex === stages.length - 1 ? ' disabled' : '';
    return '<nav class="stage-navigation" aria-label="大会の段階を選択">' +
      '<button type="button" class="stage-arrow" data-stage-index="' + (selectedIndex - 1) + '" aria-label="前の段階"' + previousDisabled + '>‹ <span>前へ</span></button>' +
      '<div class="stage-steps">' + tabs + '</div>' +
      '<button type="button" class="stage-arrow" data-stage-index="' + (selectedIndex + 1) + '" aria-label="次の段階"' + nextDisabled + '><span>次へ</span> ›</button>' +
      '</nav>';
  }
  function renderStageView(data, changed) {
    var stages = getStages(data);
    currentStageIndex = Math.max(0, Math.min(currentStageIndex, stages.length - 1));
    var stage = stages[currentStageIndex];
    var animateRanks = !!data.groupStageComplete && !groupRanksRevealed;
    var podiumChanged = changed && ((changed.final && changed.final.updated) || (changed['third-place'] && changed['third-place'].updated));
    if (animateRanks && !groupRanksRevealTimer) {
      groupRanksRevealTimer = setTimeout(function () { groupRanksRevealed = true; }, 2200);
    }
    root.innerHTML = renderGroupRanks(data, animateRanks) + renderFinalPodium(data, podiumChanged) + renderStageNavigation(stages, currentStageIndex) +
      '<section class="results-stage" aria-label="' + esc(stage.label) + 'の試合結果">' + stage.content(changed || {}) + '</section>';
  }
  root.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-stage-index]');
    if (!button || button.disabled) return;
    var nextIndex = Number(button.getAttribute('data-stage-index'));
    if (!Number.isInteger(nextIndex)) return;
    var stages = currentData ? getStages(currentData) : [];
    if (nextIndex < 0 || nextIndex >= stages.length || nextIndex === currentStageIndex) return;
    currentStageIndex = nextIndex;
    stageSelectionMade = true;
    manualHoldUntil = Date.now() + 12000;
    renderStageView(currentData, {});
    scheduleAutoAdvance(getStages(currentData));
  });
  function stageComplete(stage) {
    return !!stage && stage.matches.length > 0 && stage.matches.every(function (match) { return match.status === 'complete'; });
  }
  function stageHasParticipants(stage) {
    return !!stage && stage.matches.some(function (match) { return !!(match && match.teamAId && match.teamBId); });
  }
  function scheduleAutoAdvance(stages) {
    if (autoStageTimer) clearTimeout(autoStageTimer);
    autoStageTimer = null;
    var current = stages[currentStageIndex];
    if (!stageComplete(current) || currentStageIndex >= stages.length - 1) return;
    var nextIndex = currentStageIndex + 1;
    while (nextIndex < stages.length && !stageHasParticipants(stages[nextIndex])) nextIndex++;
    if (nextIndex >= stages.length) return;
    var delay = Math.max(7000, manualHoldUntil - Date.now() + 3500);
    autoStageTimer = setTimeout(function () {
      if (!currentData) return;
      var latest = getStages(currentData);
      if (stageComplete(latest[currentStageIndex])) {
        currentStageIndex = nextIndex;
        renderStageView(currentData, {});
        scheduleAutoAdvance(latest);
      }
    }, delay);
  }
  function initialStageIndex(stages) {
    for (var i = 0; i < stages.length; i++) {
      var stage = stages[i];
      if (stageHasParticipants(stage) && !stageComplete(stage)) return i;
    }
    for (var j = 0; j < stages.length; j++) if (stageHasParticipants(stages[j])) return j;
    return 0;
  }
  function showChampionCelebration(podium) {
    if (!podium || !podium.length) return;
    var podiumKey = 'morifut-podium-celebrated:' + eventId + ':' + podium.map(function (result) { return result.rank + '-' + result.id; }).join(':');
    var alreadyShown = celebratedChampions[podiumKey];
    try { alreadyShown = alreadyShown || window.sessionStorage.getItem(podiumKey) === '1'; } catch (error) { /* storage may be unavailable */ }
    if (alreadyShown) return;
    celebratedChampions[podiumKey] = true;
    try { window.sessionStorage.setItem(podiumKey, '1'); } catch (error) { /* in-memory guard remains */ }

    var overlay = document.createElement('section');
    overlay.className = 'champion-celebration';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '大会最終順位');
    var confetti = document.createElement('div');
    confetti.className = 'champion-confetti';
    confetti.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 64; i++) {
      var piece = document.createElement('i');
      piece.style.setProperty('--x', Math.round(Math.random() * 100) + 'vw');
      piece.style.setProperty('--delay', (Math.random() * 2.5).toFixed(2) + 's');
      piece.style.setProperty('--duration', (3.1 + Math.random() * 2.5).toFixed(2) + 's');
      piece.style.setProperty('--turn', Math.round(180 + Math.random() * 720) + 'deg');
      piece.className = 'confetti-piece color-' + (i % 5);
      confetti.appendChild(piece);
    }
    var content = document.createElement('div');
    content.className = 'champion-celebration-content';
    var eyebrow = document.createElement('p');
    eyebrow.className = 'champion-eyebrow';
    eyebrow.textContent = 'MORIFUT PK CUP · 最終結果';
    var trophy = document.createElement('div');
    trophy.className = 'champion-trophy';
    trophy.setAttribute('aria-hidden', 'true');
    trophy.textContent = '🏆';
    var title = document.createElement('h1');
    title.textContent = '最終順位';
    var ranks = document.createElement('div');
    ranks.className = 'final-podium-ceremony-grid';
    ranks.innerHTML = podium.map(function (result) { return finalPodiumCard(result, 'final-podium-ceremony-card'); }).join('');
    var subtitle = document.createElement('p');
    subtitle.className = 'champion-subtitle';
    subtitle.textContent = '1位・2位・3位が決定しました';
    var back = document.createElement('button');
    back.className = 'champion-return';
    back.type = 'button';
    back.textContent = '試合結果に戻る';
    back.addEventListener('click', dismissChampionCelebration);
    content.appendChild(eyebrow);
    content.appendChild(trophy);
    content.appendChild(title);
    content.appendChild(ranks);
    content.appendChild(subtitle);
    content.appendChild(back);
    overlay.appendChild(confetti);
    overlay.appendChild(content);
    document.body.appendChild(overlay);
    championOverlay = overlay;
    window.setTimeout(function () { if (championOverlay === overlay) overlay.classList.add('is-visible'); }, 30);
    championReturnTimer = window.setTimeout(dismissChampionCelebration, 18000);
  }
  function dismissChampionCelebration() {
    if (championReturnTimer) window.clearTimeout(championReturnTimer);
    championReturnTimer = null;
    if (!championOverlay) return;
    var overlay = championOverlay;
    championOverlay = null;
    overlay.classList.remove('is-visible');
    window.setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 350);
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
    var podium = completedFinalPodium(data);
    if (podium) showChampionCelebration(podium);
    if (podium) setState('終了', 'is-live');
    else if (active) setState('試合中', 'is-live');
    else if (completed) setState('進行中', 'is-live');
    else setState('公開中', '');
    setNotice(completed + '試合終了');
    progressStrip.innerHTML = '<span>試合終了</span><strong>' + completed + '<i>／</i>' + matches.length + '</strong><small>試合</small>';
    currentData = data;
    var stages = getStages(data);
    if (!stageSelectionMade) currentStageIndex = initialStageIndex(stages);
    renderStageView(data, changed);
    scheduleAutoAdvance(stages);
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
  var baseTournament = null, scoreInputs = null;
  db.ref('publicTournaments/' + eventId).on('value', function (snapshot) {
    baseTournament = snapshot.val();
    render(baseTournament ? pkApplyPublicScoreInputs(baseTournament, scoreInputs) : null);
  }, function (error) {
    console.error('Public tournament read failed', error);
    var code = String(error && (error.code || error.name) || 'unknown').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
    setState('読込エラー', 'is-error');
    setNotice('公開データを読み込めませんでした。');
    progressStrip.innerHTML = '<span>試合終了</span><strong>—</strong><small>読込エラー ' + esc(code) + '</small>';
  });
  db.ref('publicTournamentScoreInputs/' + eventId).on('value', function (snapshot) {
    scoreInputs = snapshot.val() || {};
    render(baseTournament ? pkApplyPublicScoreInputs(baseTournament, scoreInputs) : null);
  }, function (error) {
    console.error('Public tournament score read failed', error);
  });
})();
