// =============================================================
// MORIFUT PK大会トーナメント
// PKは各チーム5本ずつ。5本終了時に同点ならサドンデス。
// 状態は管理者限定の既存 teams/{eventId} 領域へ保存する。
// =============================================================
var pkSaving = {};

function isPkTournamentEvent(ev) {
  return !!ev && isCupEvent(ev) && /PK|PENALTY/i.test(String(ev.name || ''));
}

function openPkTournament(evId) {
  switchTab('sec-pk');
  const select = document.getElementById('pk-event-select');
  if (select) select.value = evId;
  renderPkTournament();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function pkTournamentEvents() {
  return evArr().filter(isPkTournamentEvent);
}

function pkBookingKey(b) {
  return String(b.pub) + '/' + String(b.sec);
}

function pkCurrentTeams(evId) {
  const ev = events[evId] || {};
  const rows = bookingsOf(evId).filter(function (b) { return !b.cupWaitlist; });
  const data = teamsData[evId] || {};
  const solo = rows.filter(function (b) { return Number(b.cnt) === 1 && b.cupEntryType !== 'team' && !b.cupTeamName; });
  const selected = new Set(Array.isArray(data.individualTeamKeys) ? data.individualTeamKeys.map(String) : []);
  if (!selected.size && Array.isArray(ev.cupIndividualTeamPubs) && ev.cupIndividualTeamPubs.length) {
    const pubs = new Set(ev.cupIndividualTeamPubs.map(String));
    solo.forEach(function (b) { if (pubs.has(String(b.pub))) selected.add(pkBookingKey(b)); });
  }
  if (!selected.size && solo.length >= cupIndividualTeamMin(ev)) solo.forEach(function (b) { selected.add(pkBookingKey(b)); });

  const result = [], used = new Set();
  const indiv = solo.filter(function (b) { return selected.has(pkBookingKey(b)); });
  if (indiv.length) {
    indiv.forEach(function (b) { used.add(pkBookingKey(b)); });
    result.push({ id: 'individual-team', name: '個人参加チーム', count: indiv.reduce(function (n, b) { return n + (Number(b.cnt) || 1); }, 0), bookingKeys: indiv.map(pkBookingKey), kind: 'individual' });
  }

  rows.forEach(function (b, index) {
    const key = pkBookingKey(b);
    if (used.has(key)) return;
    const isTeam = b.cupEntryType === 'team' || (b.cupEntryType !== 'individual' && (!!b.cupTeamName || Number(b.cnt) >= 2));
    if (isTeam) {
      used.add(key);
      const people = objToList(b.people);
      const fallback = people.map(function (p) { return p.name || ''; }).filter(Boolean).slice(0, 2).join('・');
      result.push({ id: 'booking-' + key.replace(/[^A-Za-z0-9_-]/g, '_'), name: String(b.cupTeamName || fallback || ('チーム ' + (index + 1))), count: Number(b.cnt) || people.length || 1, bookingKeys: [key], kind: 'team' });
    }
  });
  // 成立人数未満の個人予約も参加者を落とさないよう、予約単位で表示する。
  rows.forEach(function (b) {
    const key = pkBookingKey(b);
    if (used.has(key)) return;
    const people = objToList(b.people);
    result.push({ id: 'solo-' + key.replace(/[^A-Za-z0-9_-]/g, '_'), name: '個人参加：' + (people[0] && people[0].name || '参加者'), count: Number(b.cnt) || 1, bookingKeys: [key], kind: 'solo' });
  });
  return result;
}

function pkClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function pkTournamentState(evId) {
  const data = teamsData[evId] || {};
  return data.pkTournament && data.pkTournament.version === 1 ? data.pkTournament : null;
}

function pkScore(shots, count) {
  return (shots || []).slice(0, count).filter(function (mark) { return mark === 'O'; }).length;
}

function pkResolveMatch(match) {
  match.winnerId = null;
  match.status = 'pending';
  if (!match.aId && !match.bId) return;
  if (!match.aId || !match.bId) {
    match.winnerId = match.aId || match.bId;
    match.status = 'bye';
    return;
  }
  const a = Array.isArray(match.shotsA) ? match.shotsA : [];
  const b = Array.isArray(match.shotsB) ? match.shotsB : [];
  match.shotsA = a;
  match.shotsB = b;
  if (a.length <= 5 && b.length <= 5) {
    const scoreA = pkScore(a, a.length), scoreB = pkScore(b, b.length);
    if (scoreA > scoreB + (5 - b.length)) {
      match.winnerId = match.aId;
      match.status = 'complete';
      return;
    }
    if (scoreB > scoreA + (5 - a.length)) {
      match.winnerId = match.bId;
      match.status = 'complete';
      return;
    }
  }
  if (a.length >= 5 && b.length >= 5) {
    const scoreA = pkScore(a, 5), scoreB = pkScore(b, 5);
    if (scoreA !== scoreB) {
      match.winnerId = scoreA > scoreB ? match.aId : match.bId;
      match.status = 'complete';
      return;
    }
    for (let i = 5; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) {
        match.winnerId = a[i] === 'O' ? match.aId : match.bId;
        match.status = 'complete';
        return;
      }
    }
    match.status = 'sudden-death';
    return;
  }
  if (a.length || b.length) match.status = 'shootout';
}

function pkRecompute(bracket) {
  const rounds = bracket.rounds || [];
  rounds.forEach(function (round, ri) {
    if (ri > 0) {
      const previous = rounds[ri - 1];
      round.forEach(function (match, mi) {
        const left = previous[mi * 2] || {};
        const right = previous[mi * 2 + 1] || {};
        const nextA = left.winnerId || null, nextB = right.winnerId || null;
        if (match.aId !== nextA || match.bId !== nextB) {
          match.aId = nextA;
          match.bId = nextB;
          match.shotsA = [];
          match.shotsB = [];
        }
      });
    }
    round.forEach(function (match) {
      const oldWinner = match.winnerId;
      pkResolveMatch(match);
      if (match.winnerId && match.winnerId !== oldWinner) match.advanceAt = Date.now();
      else if (!match.winnerId) match.advanceAt = null;
    });
  });
  const finalRound = rounds[rounds.length - 1] || [];
  bracket.championId = finalRound[0] && finalRound[0].winnerId || null;
}

function pkNewMatch(index, aId, bId) {
  return { id: 'match-' + index, aId: aId || null, bId: bId || null, shotsA: [], shotsB: [], winnerId: null, status: 'pending' };
}

function pkMakeBracket(ev, teams) {
  const draw = teams.slice();
  for (let i = draw.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = draw[i]; draw[i] = draw[j]; draw[j] = tmp;
  }
  let size = 1;
  while (size < draw.length) size *= 2;
  const byeCount = size - draw.length;
  const first = [];
  for (let i = 0; i < byeCount; i++) first.push(pkNewMatch(i, draw[i].id, null));
  for (let i = byeCount, mi = byeCount; i < draw.length; i += 2, mi++) first.push(pkNewMatch(mi, draw[i].id, draw[i + 1] ? draw[i + 1].id : null));
  const rounds = [first];
  let count = first.length;
  while (count > 1) {
    count = Math.ceil(count / 2);
    rounds.push(Array.from({ length: count }, function (_, i) { return pkNewMatch(i, null, null); }));
  }
  const teamSnapshots = draw.map(function (team) { return { id: team.id, name: team.name, count: team.count, bookingKeys: team.bookingKeys, kind: team.kind }; });
  const bracket = { version: 1, eventId: ev.id, eventName: ev.name || 'PK大会', teams: teamSnapshots, rounds: rounds, regularKicks: 5, createdAt: Date.now(), updatedAt: Date.now(), championId: null };
  pkRecompute(bracket);
  return bracket;
}

function pkCreateTournament() {
  const select = document.getElementById('pk-event-select');
  const evId = select && select.value, ev = events[evId];
  if (!ev || !isPkTournamentEvent(ev)) { toast('PK大会を選択してください', true); return; }
  const teams = pkCurrentTeams(evId);
  if (teams.length < 2) { alert('トーナメント表を作るには、確定済みの参加チームが2チーム以上必要です。'); return; }
  const existing = pkTournamentState(evId);
  if (existing && !confirm('現在のトーナメント表を新しい組み合わせで作り直します。記録済みのPK結果も置き換わります。続けますか？')) return;
  const bracket = pkMakeBracket(Object.assign({ id: evId }, ev), teams);
  pkSaveBracket(evId, bracket, 'トーナメント表を作成しました。BYEは自動で次ラウンドへ進みます。');
}

async function pkSaveBracket(evId, bracket, successMessage) {
  if (pkSaving[evId]) return;
  pkSaving[evId] = true;
  bracket.updatedAt = Date.now();
  try {
    await db.ref('teams/' + evId + '/pkTournament').set(bracket);
    teamsData[evId] = Object.assign({}, teamsData[evId] || {}, { pkTournament: bracket });
    renderPkTournament();
    toast(successMessage || 'PK結果を保存しました');
  } catch (e) {
    console.error('PK tournament save failed', e);
    toast('トーナメントを保存できませんでした：' + (e.message || ''), true);
  } finally {
    pkSaving[evId] = false;
  }
}

function pkSetResult(roundIndex, matchIndex, side, kickIndex, mark) {
  const select = document.getElementById('pk-event-select'), evId = select && select.value;
  const current = evId && pkTournamentState(evId);
  if (!current || pkSaving[evId]) return;
  const bracket = pkClone(current), match = bracket.rounds[roundIndex] && bracket.rounds[roundIndex][matchIndex];
  if (!match || !match.aId || !match.bId) return;
  const shotsKey = side === 'A' ? 'shotsA' : 'shotsB';
  const shots = match[shotsKey] || [];
  const opponent = match[side === 'A' ? 'shotsB' : 'shotsA'] || [];
  if (match.winnerId && kickIndex >= shots.length) return;
  if (kickIndex > shots.length || (kickIndex >= 5 && (shots.length < kickIndex || opponent.length < kickIndex))) return;
  shots[kickIndex] = mark;
  match[shotsKey] = shots;
  pkRecompute(bracket);
  pkSaveBracket(evId, bracket);
}

function pkResetMatch(roundIndex, matchIndex) {
  const select = document.getElementById('pk-event-select'), evId = select && select.value;
  const current = evId && pkTournamentState(evId);
  if (!current) return;
  const bracket = pkClone(current), match = bracket.rounds[roundIndex] && bracket.rounds[roundIndex][matchIndex];
  if (!match) return;
  if (!confirm('この対戦のPK記録を消去しますか？勝ち上がり先で参加チームが変わる場合、その先の対戦記録も消去されます。')) return;
  match.shotsA = []; match.shotsB = [];
  pkRecompute(bracket);
  pkSaveBracket(evId, bracket, '対戦記録をリセットしました');
}

function pkTeamName(bracket, id) {
  const team = (bracket.teams || []).find(function (x) { return x.id === id; });
  return team ? team.name : '勝者未決定';
}

function pkRoundName(index, total) {
  const remaining = total - index - 1;
  if (remaining === 0) return '決勝';
  if (remaining === 1) return '準決勝';
  if (remaining === 2) return '準々決勝';
  return index === 0 ? '1回戦' : Math.pow(2, remaining + 1) + 'チーム戦';
}

function pkKickRow(bracket, match, ri, mi, side, label) {
  const shots = side === 'A' ? (match.shotsA || []) : (match.shotsB || []);
  const opponent = side === 'A' ? (match.shotsB || []) : (match.shotsA || []);
  const maxShots = Math.max((match.shotsA || []).length, (match.shotsB || []).length);
  const count = Math.max(5, maxShots + (match.status === 'sudden-death' ? 1 : 0));
  const score = pkScore(shots, shots.length);
  const teamId = side === 'A' ? match.aId : match.bId;
  const name = pkTeamName(bracket, teamId);
  let marks = '';
  for (let i = 0; i < count; i++) {
    const mark = shots[i];
    let enabled = false;
    if (i < shots.length) enabled = true;
    else if (!match.winnerId && i === shots.length) {
      enabled = i < 5 || (shots.length >= 5 && opponent.length >= 5);
    }
    const disabled = !enabled || pkSaving[bracket.eventId] ? ' disabled' : '';
    const selected = mark ? (mark === 'O' ? ' is-goal' : ' is-miss') : '';
    const value = mark || '·';
    marks += '<button type="button" class="pk-kick-mark' + selected + '" aria-label="' + esc(name) + ' ' + (i + 1) + '本目 ' + (mark === 'O' ? 'ゴール' : mark === 'X' ? '失敗' : '未記録') + '" title="' + (i + 1) + '本目：' + (mark === 'O' ? 'ゴール' : mark === 'X' ? '失敗' : '未記録') + '"' + disabled + ' onclick="pkSetResult(' + ri + ',' + mi + ',\'' + side + '\',' + i + ',\'' + (mark === 'O' ? 'X' : 'O') + '\')">' + value + '</button>';
  }
  return '<div class="pk-score-row' + (match.winnerId === teamId ? ' pk-winner' : '') + '"><div class="pk-score-team"><b>' + esc(name) + '</b><small>' + score + '点' + (match.winnerId === teamId ? ' ・勝者' : '') + '</small></div><div class="pk-kick-marks">' + marks + '</div></div>';
}

function pkMatchHTML(bracket, match, ri, mi) {
  const statusLabel = match.status === 'bye' ? '不戦勝' : match.status === 'complete' ? '勝敗決定' : match.status === 'sudden-death' ? 'サドンデス' : match.status === 'shootout' ? '記録中' : match.aId && match.bId ? 'PK待ち' : '勝ち上がり待ち';
  const stateClass = match.status === 'complete' ? ' complete' : match.status === 'bye' ? ' bye' : '';
  const teamsReady = !!(match.aId && match.bId);
  const advanceClass = ri > 0 && match.advanceAt ? ' pk-advanced' : '';
  let h = '<article class="pk-match' + stateClass + advanceClass + '"><div class="pk-match-head"><b>対戦 ' + (mi + 1) + '</b><span class="pk-match-status">' + statusLabel + '</span></div>';
  if (teamsReady) {
    h += pkKickRow(bracket, match, ri, mi, 'A', 'A') + pkKickRow(bracket, match, ri, mi, 'B', 'B');
    if (match.status === 'sudden-death') h += '<p class="pk-sudden-hint">5本終了で同点です。以降は1本ずつサドンデスを記録してください。</p>';
    if (match.status !== 'pending' || match.shotsA.length || match.shotsB.length) h += '<button type="button" class="pk-reset-result" onclick="pkResetMatch(' + ri + ',' + mi + ')">この試合の記録をリセット</button>';
  } else {
    const winner = match.winnerId ? pkTeamName(bracket, match.winnerId) : '';
    h += '<div class="pk-pending">' + (winner ? '<span class="pk-bye-label">BYE</span> ' + esc(winner) + ' が自動進出' : '前ラウンドの勝者が決まると対戦相手が表示されます') + '</div>';
  }
  if (match.winnerId && match.status === 'complete') h += '<div class="pk-advance-message">' + esc(pkTeamName(bracket, match.winnerId)) + ' が次ラウンドへ進出</div>';
  return h + '</article>';
}

function renderPkTournament() {
  const root = document.getElementById('pk-tournament-content'), select = document.getElementById('pk-event-select');
  if (!root || !select) return;
  const options = pkTournamentEvents();
  const previous = select.value;
  select.innerHTML = options.map(function (ev) { return '<option value="' + esc(ev.id) + '">' + esc(fmtDate(ev.date) + ' ' + ev.name) + '</option>'; }).join('');
  if (options.some(function (ev) { return ev.id === previous; })) select.value = previous;
  if (!options.length) {
    root.innerHTML = '<div class="adm-box"><div class="pk-empty">現在、PK名を含む大会イベントが登録されていません。イベント管理から大会として登録し、開催名に「PK」を含めてください。</div></div>';
    return;
  }
  const evId = select.value || options[0].id;
  select.value = evId;
  const ev = events[evId] || {}, currentTeams = pkCurrentTeams(evId), bracket = pkTournamentState(evId);
  const currentIds = currentTeams.map(function (x) { return x.id + '|' + x.name + '|' + x.count; }).sort();
  const savedIds = bracket ? (bracket.teams || []).map(function (x) { return x.id + '|' + x.name + '|' + x.count; }).sort() : [];
  const changed = bracket && (currentIds.length !== savedIds.length || currentIds.some(function (id, i) { return id !== savedIds[i]; }));
  let h = '<div class="adm-box pk-intro"><div class="adm-h" style="margin-top:0;">' + esc(ev.name || 'PK大会') + '｜' + esc(fmtDate(ev.date)) + '</div><p class="fi-hint">現在の確定予約からチーム名を集め、組み合わせを抽選して一発勝負のトーナメントを作成します。5人ずつPKを行い、同点ならサドンデスです。キャンセル待ちは含みません。</p><div class="pk-overview"><strong>現在の参加チーム <b>' + currentTeams.length + '</b></strong>' + (bracket ? '<span>トーナメント登録 <b>' + bracket.teams.length + '</b>チーム</span>' : '') + '</div><div class="pk-actions"><button type="button" class="btn-p" onclick="pkCreateTournament()">' + (bracket ? '新しい組み合わせで作り直す' : '全チームでトーナメントを作成') + '</button>' + (bracket ? '<button type="button" class="btn-s" onclick="pkExportResults()">対戦表をコピー</button>' : '') + '</div></div>';
  if (!currentTeams.length) h += '<div class="warn-box">この大会の確定予約から参加チームを取得できませんでした。チーム名付きの予約を確認してください。</div>';
  if (changed) h += '<div class="warn-box"><strong>現在の予約チーム数・構成が保存済みトーナメントと異なります。</strong>既存表は保存時の組み合わせを保持しています。現在のチームを反映する場合は「新しい組み合わせで作り直す」を選択してください。</div>';
  if (bracket) {
    const roundNodes = (bracket.rounds || []).map(function (round, ri) {
      return '<section class="pk-round"><header class="pk-round-head"><span>ROUND ' + String(ri + 1).padStart(2, '0') + '</span><b>' + pkRoundName(ri, bracket.rounds.length) + '</b><small>' + round.length + '試合</small></header><div class="pk-round-matches">' + round.map(function (match, mi) { return pkMatchHTML(bracket, match, ri, mi); }).join('') + '</div></section>';
    }).join('');
    h += '<div class="adm-box pk-bracket-wrap"><div class="pk-bracket-title"><div><div class="adm-h" style="margin:0;">シングルエリミネーション・トーナメント表</div><p class="fi-hint">各マスをタップしてゴール（○）／失敗（×）を記録します。記録は自動保存され、勝者は次の対戦へアニメーション付きで進出します。</p></div><span class="pk-kick-rule">各5本 → 同点はサドンデス</span></div><div class="pk-team-strip"><b>抽選された参加チーム</b><div>' + bracket.teams.map(function (team, i) { return '<span>' + (i + 1) + '. ' + esc(team.name) + ' <small>(' + Number(team.count || 0) + '名)</small></span>'; }).join('') + '</div></div><div class="pk-bracket-scroll"><div class="pk-bracket">' + roundNodes + '</div></div>' + (bracket.championId ? '<div class="pk-champion"><span>TOURNAMENT CHAMPION</span><b>' + esc(pkTeamName(bracket, bracket.championId)) + '</b></div>' : '') + '</div>';
  }
  root.innerHTML = h;
}

function pkExportResults() {
  const select = document.getElementById('pk-event-select'), evId = select && select.value, bracket = evId && pkTournamentState(evId);
  if (!bracket) return;
  let text = '【' + bracket.eventName + ' PKトーナメント】\n';
  (bracket.rounds || []).forEach(function (round, ri) {
    text += '\n■ ' + pkRoundName(ri, bracket.rounds.length) + '\n';
    round.forEach(function (match, mi) {
      const a = pkTeamName(bracket, match.aId), b = pkTeamName(bracket, match.bId);
      if (match.status === 'bye') text += (mi + 1) + '. ' + a + '（不戦勝）\n';
      else if (match.status === 'complete') text += (mi + 1) + '. ' + a + ' ' + pkScore(match.shotsA, match.shotsA.length) + ' - ' + pkScore(match.shotsB, match.shotsB.length) + ' ' + b + ' ／ 勝者：' + pkTeamName(bracket, match.winnerId) + '\n';
      else text += (mi + 1) + '. ' + a + ' vs ' + b + '（' + (match.status === 'sudden-death' ? 'サドンデス中' : '未決着') + '）\n';
    });
  });
  if (bracket.championId) text += '\n優勝：' + pkTeamName(bracket, bracket.championId);
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('対戦表をコピーしました'); }, function () { prompt('コピーしてください', text); });
  else prompt('コピーしてください', text);
}
