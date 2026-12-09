// =============================================================
// MORIFUT PK CUP — 4グループ×3チーム + 敗者復活 + プレーイン
// 管理記録は teams/{eventId}、公開用の最小データは
// publicTournaments/{eventId} に分離して保存する。
// =============================================================
var pkSaving = {};
var PK_GROUP_IDS = ['A', 'B', 'C', 'D'];
var PK_TEAM_COUNT = 12;
var PK_SUPPORTED_TEAM_COUNTS = [12, 16];
var pkDraftGroups = {};

function isPkTournamentEvent(ev) {
  return !!ev && isCupEvent(ev) && /PK|PENALTY/i.test(String(ev.name || ''));
}
function openPkTournament(evId) {
  switchTab('sec-pk');
  var select = document.getElementById('pk-event-select');
  if (select) select.value = evId;
  renderPkTournament();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function pkTournamentEvents() { return evArr().filter(isPkTournamentEvent); }
function pkBookingKey(b) { return String(b.pub) + '/' + String(b.sec); }
function pkBracketTeamCount(bracket) {
  var count = Number(bracket && (bracket.teamCount || (bracket.teams || []).length));
  return count === 16 ? 16 : 12;
}
function pkExpectedTeamCount(evId) {
  var data = teamsData[evId] || {}, saved = Number(data.pkTournamentTeamCount);
  if (PK_SUPPORTED_TEAM_COUNTS.indexOf(saved) >= 0) return saved;
  var active = data.pkTournament && data.pkTournament.teams && data.pkTournament.teams.length;
  if (PK_SUPPORTED_TEAM_COUNTS.indexOf(Number(active)) >= 0) return Number(active);
  return Number((events[evId] || {}).cupMaxTeams) >= 16 ? 16 : 12;
}
function pkSetTournamentTeamCount(rawValue) {
  var select = document.getElementById('pk-event-select'), evId = select && select.value, count = Number(rawValue);
  if (!evId || PK_SUPPORTED_TEAM_COUNTS.indexOf(count) < 0) return;
  teamsData[evId] = Object.assign({}, teamsData[evId] || {}, { pkTournamentTeamCount: count });
  renderPkTournament();
  db.ref('teams/' + evId + '/pkTournamentTeamCount').set(count).then(function () {
    toast(count + 'チーム形式を保存しました。確定済みの組合せは変更されません。');
  }).catch(function (error) {
    console.error('PK team count save failed', error);
    toast('大会形式を保存できませんでした：' + (error.message || ''), true);
  });
}

function pkCurrentTeams(evId) {
  var ev = events[evId] || {};
  var rows = bookingsOf(evId).filter(function (b) { return !b.cupWaitlist; });
  var data = teamsData[evId] || {};
  var solo = rows.filter(function (b) { return b.cupEntryType === 'individual' && Number(b.cnt) >= 2 && Number(b.cnt) <= 10 || Number(b.cnt) === 1 && b.cupEntryType !== 'team' && !b.cupTeamName; });
  var groups = Array.isArray(data.individualTeams) ? data.individualTeams : (Array.isArray(data.individualTeamKeys) && data.individualTeamKeys.length ? [data.individualTeamKeys] : []);
  var selected = new Set();
  if (!groups.length && Array.isArray(ev.cupIndividualTeamPubs) && ev.cupIndividualTeamPubs.length) { var pubs = new Set(ev.cupIndividualTeamPubs.map(String)); solo.forEach(function (b) { if (pubs.has(String(b.pub))) selected.add(pkBookingKey(b)); }); if (selected.size) groups = [Array.from(selected)]; }
  if (!groups.length && solo.length >= cupIndividualTeamMin(ev)) { groups = [solo.map(pkBookingKey)]; }

  var result = [], used = new Set();
  groups.forEach(function (ids, groupIndex) {
    var members = solo.filter(function (b) { return ids.map(String).indexOf(pkBookingKey(b)) >= 0 && !used.has(pkBookingKey(b)); });
    if (!members.length) return;
    members.forEach(function (b) { used.add(pkBookingKey(b)); });
    result.push({ id: 'individual-team-' + groupIndex, name: '個人参加チーム' + (groups.length > 1 ? ' ' + (groupIndex + 1) : ''), count: members.reduce(function (n, b) { return n + (Number(b.cnt) || 1); }, 0), bookingKeys: members.map(pkBookingKey), kind: 'individual', publicName: false });
  });
  rows.forEach(function (b, index) {
    var key = pkBookingKey(b);
    if (used.has(key)) return;
    var isTeam = b.cupEntryType === 'team' || (b.cupEntryType !== 'individual' && (!!b.cupTeamName || Number(b.cnt) >= 2));
    if (isTeam) {
      used.add(key);
      var people = objToList(b.people);
      var fallback = people.map(function (p) { return p.name || ''; }).filter(Boolean).slice(0, 2).join('・');
      var explicitName = String(b.cupTeamName || '').trim();
      result.push({ id: 'booking-' + key.replace(/[^A-Za-z0-9_-]/g, '_'), name: explicitName || fallback || ('チーム ' + (index + 1)), count: Number(b.cnt) || people.length || 1, bookingKeys: [key], kind: 'team', publicName: !!explicitName });
    }
  });
  // 個人参加グループの成立に至らない申込も、予約単位で参加枠に含める。
  rows.forEach(function (b) {
    var key = pkBookingKey(b);
    if (used.has(key)) return;
    var people = objToList(b.people);
    result.push({ id: 'solo-' + key.replace(/[^A-Za-z0-9_-]/g, '_'), name: '個人参加：' + (people[0] && people[0].name || '参加者'), count: Number(b.cnt) || 1, bookingKeys: [key], kind: 'solo', publicName: false });
  });
  return result;
}
function pkSyncTeamNamesFromBookings(bracket, evId, overrides) {
  if (!bracket || !Array.isArray(bracket.teams) || typeof bookingsOf !== 'function') return 0;
  var rows = bookingsOf(evId).filter(function (booking) { return !booking.cupWaitlist && !booking.waitlist; });
  var byKey = {};
  rows.forEach(function (booking) {
    var key = pkBookingKey(booking), override = overrides && Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key] : null;
    byKey[key] = Object.assign({}, booking, override || {});
  });
  Object.keys(overrides || {}).forEach(function (key) {
    if (!byKey[key]) {
      var parts = key.split('/');
      byKey[key] = Object.assign({ pub: parts.shift(), sec: parts.join('/') }, overrides[key] || {});
    }
  });
  function list(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') return Object.keys(value).sort(function (a, b) { return Number(a) - Number(b); }).map(function (key) { return value[key]; });
    return [];
  }
  var changed = 0;
  bracket.teams.forEach(function (team, index) {
    if (!team || team.kind === 'individual' || team.kind === 'solo') return;
    var keys = list(team.bookingKeys).map(function (key) { return String(key).replace(':', '/'); });
    var booking = keys.map(function (key) { return byKey[key]; }).find(Boolean);
    if (!booking && team.id) {
      booking = rows.find(function (item) { return team.id === 'booking-' + pkBookingKey(item).replace(/[^A-Za-z0-9_-]/g, '_'); });
      if (booking) booking = byKey[pkBookingKey(booking)] || booking;
    }
    if (!booking) return;
    var explicit = String(booking.cupTeamName || '').trim();
    var people = typeof objToList === 'function' ? objToList(booking.people) : [];
    var fallback = people.map(function (person) { return String(person.name || '').trim(); }).filter(Boolean).slice(0, 2).join('・');
    var name = explicit || fallback || ('チーム ' + String(index + 1).padStart(2, '0'));
    var publicName = !!explicit;
    if (team.name !== name || !!team.publicName !== publicName) {
      team.name = name;
      team.publicName = publicName;
      changed++;
    }
  });
  if (changed) bracket.updatedAt = Date.now();
  return changed;
}
function pkClone(value) { return JSON.parse(JSON.stringify(value)); }
function pkNewDrawVersion() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
function pkTournamentState(evId) {
  var data = teamsData[evId] || {};
  var privateBracket = data.pkTournament && data.pkTournament.version === 2 ? data.pkTournament : null;
  var snapshot = typeof publicTournamentsData !== 'undefined' && publicTournamentsData[evId] ? publicTournamentsData[evId] : null;
  if (snapshot) return pkMergePublicSnapshot(privateBracket, snapshot);
  return privateBracket;
}
function pkTournamentDraftState(evId) {
  var data = teamsData[evId] || {};
  return data.pkTournamentDraft && data.pkTournamentDraft.version === 2 ? data.pkTournamentDraft : null;
}
function pkBracketFromPublicSnapshot(snapshot) {
  if (!snapshot || snapshot.format !== 'groups-repechage-playin') return null;
  function toMatch(match) {
    match = match || {};
    return { id: match.id, title: match.title || '', aId: match.teamAId || null, bId: match.teamBId || null,
      shotsA: (match.shotsA || []).slice(), shotsB: (match.shotsB || []).slice(), winnerId: match.winnerId || null,
      status: match.status || 'waiting', advanceAt: match.updatedAt || null };
  }
  var final = snapshot.finalTournament || {}, repechage = snapshot.repechage || {};
  return { version: 2, format: snapshot.format, teamCount: Number(snapshot.teamCount) || (snapshot.teams || []).length || 12, eventId: snapshot.eventId, eventName: snapshot.eventName || '',
    eventDate: snapshot.eventDate || '', eventVenue: snapshot.eventVenue || '',
    teams: (snapshot.teams || []).map(function (team) { return { id: team.id, name: team.name || '', kind: 'team', publicName: true }; }),
    groups: (snapshot.groups || []).map(function (group) { return { id: group.id, teamIds: (group.teams || []).slice(),
      matches: (group.matches || []).map(toMatch), standings: group.standings || [], complete: !!group.complete }; }),
    repechage: { rounds: ((repechage.rounds || []).map(function (round) { return (round || []).map(toMatch); })), championId: repechage.championId || null },
    finalTournament: { quarterfinals: (final.quarterfinals || []).map(toMatch), playIn: toMatch(final.playIn), semifinals: (final.semifinals || []).map(toMatch), thirdPlace: toMatch(final.thirdPlace || { id: 'third-place', title: '3位決定戦', status: 'waiting' }), final: toMatch(final.final), championId: final.championId || null },
    groupWinnerSeeds: (final.groupWinnerSeeds || []).slice(), groupStageComplete: !!snapshot.groupStageComplete,
    championId: snapshot.championId || null, updatedAt: snapshot.updatedAt || Date.now(), drawVersion: snapshot.drawVersion || 'legacy', regularKicks: 5, drawConfirmed: true };
}
function pkMergePublicSnapshot(privateBracket, snapshot) {
  var shared = pkBracketFromPublicSnapshot(snapshot);
  if (!shared || !privateBracket || privateBracket.teams.length !== shared.teams.length) return shared;
  var merged = pkClone(privateBracket), ids = {};
  shared.teams.forEach(function (sharedTeam, index) {
    var localTeam = merged.teams[index];
    if (!localTeam) return;
    ids[sharedTeam.id] = localTeam.id;
    localTeam.name = sharedTeam.name;
    localTeam.publicName = true;
  });
  function mapId(id) { return id ? (ids[id] || null) : null; }
  function mapMatch(match) {
    return { id: match.id, title: match.title || '', aId: mapId(match.aId), bId: mapId(match.bId),
      shotsA: (match.shotsA || []).slice(), shotsB: (match.shotsB || []).slice(), winnerId: mapId(match.winnerId),
      status: match.status || 'waiting', advanceAt: match.advanceAt || null };
  }
  merged.teamCount = shared.teamCount; merged.eventName = shared.eventName; merged.eventDate = shared.eventDate; merged.eventVenue = shared.eventVenue;
  merged.groups = shared.groups.map(function (group) {
    return { id: group.id, teamIds: group.teamIds.map(mapId), matches: group.matches.map(mapMatch),
      standings: (group.standings || []).map(function (row) { return Object.assign({}, row, { teamId: mapId(row.teamId) }); }), complete: !!group.complete };
  });
  merged.repechage = { rounds: shared.repechage.rounds.map(function (round) { return round.map(mapMatch); }), championId: mapId(shared.repechage.championId) };
  merged.finalTournament = { quarterfinals: shared.finalTournament.quarterfinals.map(mapMatch), playIn: mapMatch(shared.finalTournament.playIn),
    semifinals: shared.finalTournament.semifinals.map(mapMatch), thirdPlace: mapMatch(shared.finalTournament.thirdPlace), final: mapMatch(shared.finalTournament.final), championId: mapId(shared.finalTournament.championId) };
  merged.groupWinnerSeeds = (shared.groupWinnerSeeds || []).map(mapId);
  merged.groupStageComplete = !!shared.groupStageComplete; merged.championId = mapId(shared.championId);
  merged.updatedAt = shared.updatedAt || merged.updatedAt; merged.drawVersion = shared.drawVersion || 'legacy'; merged.drawConfirmed = true;
  return merged;
}
function pkApplyPublicScoreInputs(snapshot, scoreInputs) {
  var bracket = pkBracketFromPublicSnapshot(snapshot);
  if (!bracket) return snapshot;
  var drawVersion = snapshot.drawVersion || 'legacy';
  function applyInput(match) {
    var input = match && scoreInputs && scoreInputs[match.id];
    if (!match || !match.aId || !match.bId || !input || input.drawVersion !== drawVersion) return;
    if (typeof input.shotsA === 'string') match.shotsA = input.shotsA.split('').filter(function (mark) { return mark === 'O' || mark === 'X'; }).slice(0, 20);
    else if (Array.isArray(input.shotsA)) match.shotsA = input.shotsA.filter(function (mark) { return mark === 'O' || mark === 'X'; }).slice(0, 20);
    if (typeof input.shotsB === 'string') match.shotsB = input.shotsB.split('').filter(function (mark) { return mark === 'O' || mark === 'X'; }).slice(0, 20);
    else if (Array.isArray(input.shotsB)) match.shotsB = input.shotsB.filter(function (mark) { return mark === 'O' || mark === 'X'; }).slice(0, 20);
  }
  function applyInputs(matches) { (matches || []).forEach(applyInput); }

  // Group-stage inputs determine standings and therefore the later rounds' team IDs.
  applyInputs((bracket.groups || []).reduce(function (all, group) { return all.concat(group.matches || []); }, []));
  pkRecompute(bracket);
  applyInputs((bracket.finalTournament.quarterfinals || []));
  pkRecompute(bracket);
  (bracket.repechage.rounds || []).forEach(function (round) { applyInputs(round); pkRecompute(bracket); });
  applyInputs([bracket.finalTournament.playIn]);
  pkRecompute(bracket);
  applyInputs(bracket.finalTournament.semifinals);
  pkRecompute(bracket);
  applyInputs([bracket.finalTournament.thirdPlace]);
  pkRecompute(bracket);
  applyInputs([bracket.finalTournament.final]);
  pkRecompute(bracket);
  return pkPublicSnapshot(bracket);
}
async function pkSaveDraft(evId, bracket) {
  bracket.updatedAt = Date.now();
  try {
    await db.ref('teams/' + evId + '/pkTournamentDraft').set(bracket);
    teamsData[evId] = Object.assign({}, teamsData[evId] || {}, { pkTournamentDraft: bracket });
    toast('未確定の組合せドラフトを保存しました。確定までは現在の公開結果を維持します。');
  } catch (e) { console.error('PK draft save failed', e); toast('ドラフトを保存できませんでした：' + (e.message || ''), true); }
  renderPkTournament();
}
function pkLegacyTournament(evId) {
  var data = teamsData[evId] || {};
  return data.pkTournament && data.pkTournament.version === 1 ? data.pkTournament : null;
}
function pkScore(shots, count) { return (shots || []).slice(0, count == null ? undefined : count).filter(function (mark) { return mark === 'O'; }).length; }
function pkNewMatch(id, aId, bId, title) {
  return { id: id, title: title || '', aId: aId || null, bId: bId || null, shotsA: [], shotsB: [], winnerId: null, status: 'waiting' };
}
function pkSetParticipants(match, aId, bId) {
  aId = aId || null; bId = bId || null;
  if (match.aId !== aId || match.bId !== bId) {
    match.aId = aId; match.bId = bId;
    match.shotsA = []; match.shotsB = [];
    match.winnerId = null; match.status = 'waiting'; match.advanceAt = null;
  }
}
function pkLoserId(match) {
  if (!match || !match.winnerId) return null;
  if (match.winnerId === match.aId) return match.bId;
  if (match.winnerId === match.bId) return match.aId;
  return null;
}
function pkResolveMatch(match) {
  match.winnerId = null;
  match.status = 'waiting';
  if (!match.aId || !match.bId) return;
  var a = Array.isArray(match.shotsA) ? match.shotsA : [];
  var b = Array.isArray(match.shotsB) ? match.shotsB : [];
  match.shotsA = a; match.shotsB = b;
  if (a.length <= 5 && b.length <= 5) {
    var scoreA = pkScore(a, a.length), scoreB = pkScore(b, b.length);
    if (scoreA > scoreB + (5 - b.length)) { match.winnerId = match.aId; match.status = 'complete'; return; }
    if (scoreB > scoreA + (5 - a.length)) { match.winnerId = match.bId; match.status = 'complete'; return; }
  }
  if (a.length >= 5 && b.length >= 5) {
    var regularA = pkScore(a, 5), regularB = pkScore(b, 5);
    if (regularA !== regularB) { match.winnerId = regularA > regularB ? match.aId : match.bId; match.status = 'complete'; return; }
    for (var i = 5; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) { match.winnerId = a[i] === 'O' ? match.aId : match.bId; match.status = 'complete'; return; }
    }
    match.status = 'sudden-death'; return;
  }
  if (a.length || b.length) match.status = 'shootout';
  else match.status = 'pending';
}
function pkGroupFixtures(groupId, teamIds) {
  var ids = (teamIds || []).slice(), pairs = [];
  if (ids.length === 3) pairs = [[0, 1], [1, 2], [2, 0]];
  else if (ids.length === 4) pairs = [[0, 3], [1, 2], [0, 2], [3, 1], [0, 1], [2, 3]];
  return pairs.map(function (pair, index) {
    return pkNewMatch('group-' + groupId + '-' + (index + 1), ids[pair[0]], ids[pair[1]], groupId + '組 第' + (index + 1) + '試合');
  });
}
function pkFormatElapsed(minute) { return String(minute).padStart(2, '0') + '分'; }
function pkMatchScheduleInfo(bracket, match) {
  if (!bracket || !match) return null;
  var count = pkBracketTeamCount(bracket), slot = -1, courtIndex = 0;
  var groupMatch = /^group-([A-D])-([1-6])$/.exec(String(match.id || ''));
  if (groupMatch) {
    var groupIndex = PK_GROUP_IDS.indexOf(groupMatch[1]), matchIndex = Number(groupMatch[2]) - 1;
    var matchesPerGroup = bracket.groups[0] && bracket.groups[0].matches.length || 3;
    // Groups A/B run through their matches first; groups C/D follow, two courts in parallel.
    slot = (groupIndex >= 2 ? matchesPerGroup : 0) + matchIndex;
    courtIndex = groupIndex % 2;
  } else if (count === 16 && /^qf-[1-4]$/.test(String(match.id || ''))) {
    var qfIndex = Number(String(match.id).slice(3)) - 1;
    slot = 13 + Math.floor(qfIndex / 2); courtIndex = qfIndex % 2;
  } else if (/^repechage-semi-[12]$/.test(String(match.id || ''))) {
    var repechageIndex = Number(String(match.id).slice(-1)) - 1;
    slot = count === 16 ? 15 : 6; courtIndex = repechageIndex;
  } else if (match.id === 'repechage-final') slot = count === 16 ? 16 : 7;
  else if (match.id === 'play-in') slot = count === 16 ? 17 : 8;
  else if (/^semi-[12]$/.test(String(match.id || ''))) {
    var semiIndex = Number(String(match.id).slice(-1)) - 1;
    slot = count === 16 ? 18 : 9; courtIndex = semiIndex;
  } else if (match.id === 'final') slot = count === 16 ? 19 : 10;
  else if (match.id === 'third-place') { slot = count === 16 ? 19 : 10; courtIndex = 1; }
  if (slot < 0) return null;
  var start = 5 + slot * 5, end = start + 5;
  return { slot: slot + 1, court: courtIndex ? 'B面' : 'A面', startMinute: start, endMinute: end,
    startLabel: pkFormatElapsed(start), endLabel: pkFormatElapsed(end),
    label: (courtIndex ? 'B面' : 'A面') + ' ・ 第' + (slot + 1) + '枠 ・ 開始後' + pkFormatElapsed(start) + '〜' + pkFormatElapsed(end) };
}
function pkQFPerformance(match) {
  if (!match || !match.winnerId) return null;
  var winnerIsA = match.winnerId === match.aId || match.winnerId === match.teamAId;
  var winnerShots = (winnerIsA ? match.shotsA : match.shotsB) || [];
  var loserShots = (winnerIsA ? match.shotsB : match.shotsA) || [];
  var winnerGoals = pkScore(winnerShots, winnerShots.length), loserGoals = pkScore(loserShots, loserShots.length);
  return { teamId: match.winnerId, successes: winnerGoals,
    misses: winnerShots.filter(function (mark) { return mark === 'X'; }).length,
    goalDiff: winnerGoals - loserGoals, totalGoals: winnerGoals + loserGoals };
}
function pkSameQFPerformance(a, b) {
  return !!a && !!b && a.successes === b.successes && a.misses === b.misses && a.goalDiff === b.goalDiff && a.totalGoals === b.totalGoals;
}
function pkLotteryRank(teamId, drawVersion) {
  var text = String(drawVersion || 'legacy') + '|' + String(teamId || ''), hash = 2166136261;
  for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}
function pkCompareQFPerformance(a, b, drawVersion) {
  return b.successes - a.successes || a.misses - b.misses || b.goalDiff - a.goalDiff ||
    b.totalGoals - a.totalGoals || (a.lotteryRank == null ? pkLotteryRank(a.teamId, drawVersion) : a.lotteryRank) - (b.lotteryRank == null ? pkLotteryRank(b.teamId, drawVersion) : b.lotteryRank);
}
function pkPlayInTargetDecision(bracket) {
  var matches = bracket && bracket.finalTournament && bracket.finalTournament.quarterfinals || [];
  var records = matches.map(pkQFPerformance).filter(Boolean);
  if (records.length !== 4) return null;
  var teamOrder = {};
  (bracket.teams || []).forEach(function (team, index) { teamOrder[team.id] = index; });
  records.forEach(function (record) { record.lotteryRank = pkLotteryRank(teamOrder[record.teamId], bracket.drawVersion); });
  records.sort(function (a, b) { return pkCompareQFPerformance(a, b, bracket.drawVersion); });
  var worst = records[records.length - 1];
  var tied = records.filter(function (record) { return pkSameQFPerformance(record, worst); });
  return { teamId: worst.teamId, tiedTeamIds: tied.map(function (record) { return record.teamId; }),
    usedDraw: tied.length > 1, performance: worst, ranked: records };
}
function pkPlayInSummary(bracket) {
  if (pkBracketTeamCount(bracket) !== 16) return '';
  var decision = pkPlayInTargetDecision(bracket), text = '対象選出：準々決勝勝者のPK成功数が多い順→成功数が同じなら失敗数が少ない順→得失点差→総得点。全項目が同じ場合は抽選。';
  if (!decision) return text + ' 準々決勝4試合が確定すると対象チームを自動選出します。';
  var name = pkTeamName(bracket, decision.teamId);
  return text + ' プレーイン対象：' + name + (decision.usedDraw ? '（最終項目が同率のため抽選で決定）' : '（準々決勝成績の最下位）');
}
function pkAdvanceRounds(rounds) {
  rounds.forEach(function (round, ri) {
    if (ri > 0) {
      var previous = rounds[ri - 1];
      round.forEach(function (match, mi) {
        var left = previous[mi * 2] || {}, right = previous[mi * 2 + 1] || {};
        pkSetParticipants(match, left.winnerId, right.winnerId);
      });
    }
    round.forEach(function (match) {
      var oldWinner = match.winnerId;
      pkResolveMatch(match);
      if (match.winnerId && match.winnerId !== oldWinner) match.advanceAt = Date.now();
      else if (!match.winnerId) match.advanceAt = null;
    });
  });
}
function pkGroupStandings(group, teamsById) {
  var table = group.teamIds.map(function (teamId, seedIndex) {
    return { teamId: teamId, played: 0, wins: 0, losses: 0, points: 0, goalsFor: 0, goalsAgainst: 0, goalDiff: 0, seedIndex: seedIndex };
  });
  var byId = {};
  table.forEach(function (row) { byId[row.teamId] = row; });
  group.matches.forEach(function (match) {
    if (!match.winnerId || !byId[match.aId] || !byId[match.bId]) return;
    var a = byId[match.aId], b = byId[match.bId];
    var scoreA = pkScore(match.shotsA, (match.shotsA || []).length), scoreB = pkScore(match.shotsB, (match.shotsB || []).length);
    a.played++; b.played++;
    a.goalsFor += scoreA; a.goalsAgainst += scoreB;
    b.goalsFor += scoreB; b.goalsAgainst += scoreA;
    a.goalDiff = a.goalsFor - a.goalsAgainst; b.goalDiff = b.goalsFor - b.goalsAgainst;
    if (match.winnerId === a.teamId) { a.wins++; a.points += 3; b.losses++; }
    else { b.wins++; b.points += 3; a.losses++; }
  });
  table.sort(function (a, b) { return b.points - a.points || b.goalDiff - a.goalDiff || b.goalsFor - a.goalsFor || a.seedIndex - b.seedIndex; });
  return table.map(function (row, index) { return Object.assign({}, row, { rank: index + 1, name: teamsById[row.teamId] ? teamsById[row.teamId].name : '' }); });
}
function pkRecompute(bracket) {
  if (!bracket.teamCount) bracket.teamCount = (bracket.teams || []).length || PK_TEAM_COUNT;
  var teamsById = {};
  (bracket.teams || []).forEach(function (team) { teamsById[team.id] = team; });
  bracket.groups.forEach(function (group) {
    group.matches.forEach(function (match) {
      var oldWinner = match.winnerId;
      pkResolveMatch(match);
      if (match.winnerId && match.winnerId !== oldWinner) match.advanceAt = Date.now();
      else if (!match.winnerId) match.advanceAt = null;
    });
    group.standings = pkGroupStandings(group, teamsById);
    group.complete = group.matches.every(function (match) { return match.status === 'complete'; });
  });

  bracket.groupStageComplete = bracket.groups.every(function (group) { return group.complete; });
  var repechage = bracket.repechage, final = bracket.finalTournament;
  if (!final.thirdPlace) final.thirdPlace = pkNewMatch('third-place', null, null, '3位決定戦');
  if (!bracket.groupStageComplete) {
    repechage.rounds[0].forEach(function (match) { pkSetParticipants(match, null, null); });
    repechage.championId = null;
    bracket.groupWinnerSeeds = [];
    bracket.groupWinnerSeedStats = [];
    pkSetParticipants(final.playIn, null, null);
    (final.quarterfinals || []).forEach(function (match) { pkSetParticipants(match, null, null); });
    final.semifinals.forEach(function (match) { pkSetParticipants(match, null, null); });
    pkSetParticipants(final.thirdPlace, null, null);
    pkSetParticipants(final.final, null, null);
    pkAdvanceRounds(repechage.rounds);
    final.championId = null; bracket.championId = null;
    return;
  }

  if (pkBracketTeamCount(bracket) === 16) {
    pkRecompute16(bracket);
    return;
  }

  var rankedGroupWinners = bracket.groups.map(function (group, index) {
    return Object.assign({ groupId: group.id, groupIndex: index }, group.standings[0]);
  }).sort(function (a, b) { return b.points - a.points || b.goalDiff - a.goalDiff || b.goalsFor - a.goalsFor || a.groupIndex - b.groupIndex; });
  var runnersUp = bracket.groups.map(function (group) { return group.standings[1].teamId; });
  bracket.groupWinnerSeeds = rankedGroupWinners.map(function (row) { return row.teamId; });
  bracket.groupWinnerSeedStats = rankedGroupWinners.map(function (row) { return { teamId: row.teamId, groupId: row.groupId, points: row.points, goalDiff: row.goalDiff, goalsFor: row.goalsFor }; });

  pkSetParticipants(repechage.rounds[0][0], runnersUp[0], runnersUp[3]);
  pkSetParticipants(repechage.rounds[0][1], runnersUp[1], runnersUp[2]);
  pkAdvanceRounds(repechage.rounds);
  var repechageChampion = repechage.rounds[repechage.rounds.length - 1][0].winnerId || null;
  repechage.championId = repechageChampion;

  pkSetParticipants(final.playIn, bracket.groupWinnerSeeds[3], repechageChampion);
  var oldPlayInWinner = final.playIn.winnerId;
  pkResolveMatch(final.playIn);
  if (final.playIn.winnerId && final.playIn.winnerId !== oldPlayInWinner) final.playIn.advanceAt = Date.now();
  else if (!final.playIn.winnerId) final.playIn.advanceAt = null;
  pkSetParticipants(final.semifinals[0], bracket.groupWinnerSeeds[0], final.playIn.winnerId);
  pkSetParticipants(final.semifinals[1], bracket.groupWinnerSeeds[1], bracket.groupWinnerSeeds[2]);
  final.semifinals.forEach(function (match) {
    var oldWinner = match.winnerId;
    pkResolveMatch(match);
    if (match.winnerId && match.winnerId !== oldWinner) match.advanceAt = Date.now();
    else if (!match.winnerId) match.advanceAt = null;
  });
  pkSetParticipants(final.thirdPlace, pkLoserId(final.semifinals[0]), pkLoserId(final.semifinals[1]));
  var oldThirdPlaceWinner = final.thirdPlace.winnerId;
  pkResolveMatch(final.thirdPlace);
  if (final.thirdPlace.winnerId && final.thirdPlace.winnerId !== oldThirdPlaceWinner) final.thirdPlace.advanceAt = Date.now();
  else if (!final.thirdPlace.winnerId) final.thirdPlace.advanceAt = null;
  pkSetParticipants(final.final, final.semifinals[0].winnerId, final.semifinals[1].winnerId);
  var oldFinalWinner = final.final.winnerId;
  pkResolveMatch(final.final);
  if (final.final.winnerId && final.final.winnerId !== oldFinalWinner) final.final.advanceAt = Date.now();
  else if (!final.final.winnerId) final.final.advanceAt = null;
  final.championId = final.final.winnerId || null;
  bracket.championId = final.championId;
}
function pkRecompute16(bracket) {
  var groups = {}, final = bracket.finalTournament, qfs = final.quarterfinals || [];
  bracket.groups.forEach(function (group) { groups[group.id] = group; });
  var qfPairs = [['A', 0, 'B', 1], ['B', 0, 'A', 1], ['C', 0, 'D', 1], ['D', 0, 'C', 1]];
  qfs.forEach(function (match, index) {
    var pair = qfPairs[index], left = groups[pair[0]] && groups[pair[0]].standings[pair[1]], right = groups[pair[2]] && groups[pair[2]].standings[pair[3]];
    pkSetParticipants(match, left && left.teamId, right && right.teamId);
    var oldWinner = match.winnerId;
    pkResolveMatch(match);
    if (match.winnerId && match.winnerId !== oldWinner) match.advanceAt = Date.now();
    else if (!match.winnerId) match.advanceAt = null;
  });

  var thirdPlaces = bracket.groups.map(function (group) { return group.standings[2] && group.standings[2].teamId || null; });
  pkSetParticipants(bracket.repechage.rounds[0][0], thirdPlaces[0], thirdPlaces[1]);
  pkSetParticipants(bracket.repechage.rounds[0][1], thirdPlaces[2], thirdPlaces[3]);
  pkAdvanceRounds(bracket.repechage.rounds);
  var repechageChampion = bracket.repechage.rounds[bracket.repechage.rounds.length - 1][0].winnerId || null;
  bracket.repechage.championId = repechageChampion;

  var decision = pkPlayInTargetDecision(bracket);
  pkSetParticipants(final.playIn, decision && decision.teamId, repechageChampion);
  var oldPlayInWinner = final.playIn.winnerId;
  pkResolveMatch(final.playIn);
  if (final.playIn.winnerId && final.playIn.winnerId !== oldPlayInWinner) final.playIn.advanceAt = Date.now();
  else if (!final.playIn.winnerId) final.playIn.advanceAt = null;

  var completeQFs = qfs.length === 4 && qfs.every(function (match) { return !!match.winnerId; });
  if (completeQFs && decision) {
    var direct = decision.ranked.filter(function (record) { return record.teamId !== decision.teamId; });
    // プレ―イン勝者は直接進出3チームのうち最上位と当たらない配置にする。
    pkSetParticipants(final.semifinals[0], direct[0] && direct[0].teamId, direct[2] && direct[2].teamId);
    pkSetParticipants(final.semifinals[1], direct[1] && direct[1].teamId, final.playIn.winnerId);
  } else {
    final.semifinals.forEach(function (match) { pkSetParticipants(match, null, null); });
  }
  final.semifinals.forEach(function (match) {
    var oldWinner = match.winnerId;
    pkResolveMatch(match);
    if (match.winnerId && match.winnerId !== oldWinner) match.advanceAt = Date.now();
    else if (!match.winnerId) match.advanceAt = null;
  });
  pkSetParticipants(final.thirdPlace, pkLoserId(final.semifinals[0]), pkLoserId(final.semifinals[1]));
  var oldThirdPlaceWinner = final.thirdPlace.winnerId;
  pkResolveMatch(final.thirdPlace);
  if (final.thirdPlace.winnerId && final.thirdPlace.winnerId !== oldThirdPlaceWinner) final.thirdPlace.advanceAt = Date.now();
  else if (!final.thirdPlace.winnerId) final.thirdPlace.advanceAt = null;
  pkSetParticipants(final.final, final.semifinals[0].winnerId, final.semifinals[1].winnerId);
  var oldFinalWinner = final.final.winnerId;
  pkResolveMatch(final.final);
  if (final.final.winnerId && final.final.winnerId !== oldFinalWinner) final.final.advanceAt = Date.now();
  else if (!final.final.winnerId) final.final.advanceAt = null;
  final.championId = final.final.winnerId || null;
  bracket.championId = final.championId;

  var rankedGroupWinners = bracket.groups.map(function (group, index) {
    return Object.assign({ groupId: group.id, groupIndex: index }, group.standings[0]);
  }).sort(function (a, b) { return b.points - a.points || b.goalDiff - a.goalDiff || b.goalsFor - a.goalsFor || a.groupIndex - b.groupIndex; });
  bracket.groupWinnerSeeds = rankedGroupWinners.map(function (row) { return row.teamId; });
  bracket.groupWinnerSeedStats = rankedGroupWinners.map(function (row) { return { teamId: row.teamId, groupId: row.groupId, points: row.points, goalDiff: row.goalDiff, goalsFor: row.goalsFor }; });
}
function pkMakeBracket(ev, teams, teamCount) {
  teamCount = Number(teamCount) || (teams || []).length;
  if (PK_SUPPORTED_TEAM_COUNTS.indexOf(teamCount) < 0 || teams.length !== teamCount) return null;
  var draw = teams.slice();
  for (var i = draw.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = draw[i]; draw[i] = draw[j]; draw[j] = tmp;
  }
  var snapshots = draw.map(function (team) { return { id: team.id, name: team.name, count: team.count, bookingKeys: team.bookingKeys || [], kind: team.kind || 'team', publicName: !!team.publicName }; });
  var groups = PK_GROUP_IDS.map(function (groupId, groupIndex) {
    var groupSize = teamCount / 4, ids = draw.slice(groupIndex * groupSize, groupIndex * groupSize + groupSize).map(function (team) { return team.id; });
    return { id: groupId, teamIds: ids, matches: pkGroupFixtures(groupId, ids), standings: [], complete: false };
  });
  var bracket = {
    version: 2, format: 'groups-repechage-playin', teamCount: teamCount, eventId: ev.id, drawVersion: pkNewDrawVersion(),
    eventName: ev.name || 'PK大会', eventDate: ev.date || '', eventVenue: ev.venue || '',
    teams: snapshots, groups: groups,
    repechage: { rounds: [
      [pkNewMatch('repechage-semi-1', null, null, '敗者復活 準決勝 1'), pkNewMatch('repechage-semi-2', null, null, '敗者復活 準決勝 2')],
      [pkNewMatch('repechage-final', null, null, '敗者復活 決勝')]
    ], championId: null },
    finalTournament: {
      playIn: pkNewMatch('play-in', null, null, 'プレーイン'),
      semifinals: [pkNewMatch('semi-1', null, null, '準決勝 1'), pkNewMatch('semi-2', null, null, '準決勝 2')],
      thirdPlace: pkNewMatch('third-place', null, null, '3位決定戦'),
      final: pkNewMatch('final', null, null, '決勝'), championId: null
    },
    groupStageComplete: false, groupWinnerSeeds: [], championId: null,
    regularKicks: 5, createdAt: Date.now(), updatedAt: Date.now()
  };
  if (teamCount === 16) bracket.finalTournament.quarterfinals = [
    pkNewMatch('qf-1', null, null, '準々決勝 1（A1 vs B2）'),
    pkNewMatch('qf-2', null, null, '準々決勝 2（B1 vs A2）'),
    pkNewMatch('qf-3', null, null, '準々決勝 3（C1 vs D2）'),
    pkNewMatch('qf-4', null, null, '準々決勝 4（D1 vs C2）')
  ];
  pkRecompute(bracket);
  return bracket;
}
function pkAllMatches(bracket) {
  var out = [];
  (bracket.groups || []).forEach(function (group) { out = out.concat(group.matches || []); });
  ((bracket.repechage || {}).rounds || []).forEach(function (round) { out = out.concat(round || []); });
  var final = bracket.finalTournament || {};
  out = out.concat(final.quarterfinals || []);
  if (final.playIn) out.push(final.playIn);
  out = out.concat(final.semifinals || []);
  if (final.thirdPlace) out.push(final.thirdPlace);
  if (final.final) out.push(final.final);
  return out;
}
function pkFindMatch(bracket, matchId) { return pkAllMatches(bracket).find(function (match) { return match.id === matchId; }) || null; }
function pkDrawConfirmed(bracket) { return !!bracket && bracket.drawConfirmed !== false; }
function pkDraftFor(evId, bracket) {
  var draft = pkDraftGroups[evId];
  var groupSize = pkBracketTeamCount(bracket) / PK_GROUP_IDS.length;
  if (!draft || draft.length !== PK_GROUP_IDS.length || !draft.every(function (ids) { return Array.isArray(ids) && ids.length === groupSize; })) {
    draft = (bracket.groups || []).map(function (group) { return (group.teamIds || []).slice(); });
    pkDraftGroups[evId] = draft;
  }
  return draft;
}
function pkDraftPreview(bracket, draft) {
  var preview = pkClone(bracket);
  preview.groups.forEach(function (group, gi) {
    group.teamIds = draft[gi].slice();
    group.matches = pkGroupFixtures(group.id, group.teamIds);
    group.standings = []; group.complete = false;
  });
  pkRecompute(preview);
  return preview;
}
function pkSetDraftSlot(groupIndex, slotIndex, teamId) {
  var select = document.getElementById('pk-event-select'), evId = select && select.value, bracket = evId && pkTournamentDraftState(evId);
  if (!bracket || pkDrawConfirmed(bracket) || pkSaving[evId]) return;
  var draft = pkDraftFor(evId, bracket), previous = draft[groupIndex][slotIndex], other = null;
  draft.forEach(function (ids, gi) { ids.forEach(function (id, si) { if (id === teamId) other = { group: gi, slot: si }; }); });
  if (other) draft[other.group][other.slot] = previous;
  draft[groupIndex][slotIndex] = teamId;
  renderPkTournament();
}
function pkDraftEditor(bracket, evId, draft) {
  var html = '<div class="pk-draft-box"><div><b>組合せを調整</b><p>各枠のリストからチームを選べます。別の枠で選ばれているチームを選ぶと、2チームの枠が入れ替わります。確定までは公開されません。</p></div><div class="pk-draft-groups">';
  bracket.groups.forEach(function (group, gi) {
    html += '<fieldset><legend>' + esc(group.id) + '組</legend>';
    for (var si = 0; si < group.teamIds.length; si++) {
      html += '<label><span>' + (si + 1) + '番目</span><select aria-label="' + esc(group.id) + '組 ' + (si + 1) + '番目のチーム" onchange="pkSetDraftSlot(' + gi + ',' + si + ',this.value)">';
      bracket.teams.forEach(function (team) { html += '<option value="' + esc(team.id) + '"' + (draft[gi][si] === team.id ? ' selected' : '') + '>' + esc(team.name) + '</option>'; });
      html += '</select></label>';
    }
    html += '</fieldset>';
  });
  return html + '</div><button type="button" class="btn-p" onclick="pkConfirmDraw()"' + (pkSaving[evId] ? ' disabled' : '') + '>この組合せを確定して保存</button><small>確定すると別ページのPKスコア入力と大会確認画面に反映されます。</small></div>';
}
function pkConfirmDraw() {
  var select = document.getElementById('pk-event-select'), evId = select && select.value, current = evId && pkTournamentDraftState(evId);
  if (!current || pkSaving[evId]) return;
  var draft = pkDraftFor(evId, current), ids = draft.reduce(function (all, group) { return all.concat(group); }, []);
  var expected = pkBracketTeamCount(current);
  if (ids.length !== expected || new Set(ids).size !== expected || ids.some(function (id) { return !(current.teams || []).some(function (team) { return team.id === id; }); })) { alert(expected + 'チームを重複なく4グループに配置してください。'); return; }
  if (!confirm('この組合せを確定して保存します。新しい組合せを確定すると以前のPK記録は置き換わります。よろしいですか？')) return;
  var bracket = pkDraftPreview(current, draft);
  bracket.drawConfirmed = true; bracket.drawConfirmedAt = Date.now(); bracket.drawVersion = pkNewDrawVersion();
  bracket.repechage.rounds.forEach(function (round) { round.forEach(function (match) { pkSetParticipants(match, null, null); }); });
  (bracket.finalTournament.quarterfinals || []).forEach(function (match) { pkSetParticipants(match, null, null); });
  bracket.repechage.championId = null; pkSetParticipants(bracket.finalTournament.playIn, null, null);
  bracket.finalTournament.semifinals.forEach(function (match) { pkSetParticipants(match, null, null); }); if (bracket.finalTournament.thirdPlace) pkSetParticipants(bracket.finalTournament.thirdPlace, null, null); pkSetParticipants(bracket.finalTournament.final, null, null);
  bracket.groupStageComplete = false; bracket.groupWinnerSeeds = []; bracket.groupWinnerSeedStats = [];
  bracket.finalTournament.championId = null; bracket.championId = null;
  pkRecompute(bracket); pkDraftGroups[evId] = null;
  pkSaveBracket(evId, bracket, '組合せを確定して保存し、公開ページへ反映しました。', true);
}
function pkCreateTournament() {
  var select = document.getElementById('pk-event-select'), evId = select && select.value, ev = events[evId];
  if (!ev || !isPkTournamentEvent(ev)) { toast('PK大会を選択してください', true); return; }
  var teams = pkCurrentTeams(evId);
  var teamCount = pkExpectedTeamCount(evId);
  if (teams.length !== teamCount) { alert('4グループ×' + (teamCount / 4) + 'チームで開催するため、確定予約から取得できるチームが' + teamCount + 'チーム必要です。現在は' + teams.length + 'チームです。'); return; }
  var data = teamsData[evId] || {}, existing = data.pkTournamentDraft || data.pkTournament;
  if (existing && !confirm('新しい組合せのドラフトを作成します。現在公開中の確定組合せ・試合記録は、新しい組合せを確定するまで維持されます。新しい組合せの確定時には以前の記録が置き換わります。続けますか？')) return;
  var bracket = pkMakeBracket(Object.assign({ id: evId }, ev), teams, teamCount);
  bracket.drawConfirmed = false; pkDraftGroups[evId] = null;
  pkSaveDraft(evId, bracket);
}
function pkStartDrawEdit() {
  var select = document.getElementById('pk-event-select'), evId = select && select.value, active = evId && pkTournamentState(evId);
  if (!active) return pkCreateTournament();
  if (pkTournamentDraftState(evId)) { renderPkTournament(); return; }
  var draft = pkClone(active);
  draft.drawConfirmed = false; draft.drawConfirmedAt = null; draft.updatedAt = Date.now();
  pkDraftGroups[evId] = null;
  pkSaveDraft(evId, draft);
}
function pkPublicName(bracket, teamId) {
  var team = (bracket.teams || []).find(function (item) { return item.id === teamId; });
  if (!team) return '未決定';
  if (team.kind === 'individual' && !team.publicName) return '個人参加チーム';
  if (!team.publicName) return 'チーム ' + String((bracket.teams || []).indexOf(team) + 1).padStart(2, '0');
  return team.name || 'チーム ' + String((bracket.teams || []).indexOf(team) + 1).padStart(2, '0');
}
function pkPublicSnapshot(bracket) {
  var ids = {};
  bracket.teams.forEach(function (team, index) { ids[team.id] = 'team-' + String(index + 1).padStart(2, '0'); });
  function publicMatch(match) {
    return { id: match.id, title: match.title, teamAId: ids[match.aId] || null, teamBId: ids[match.bId] || null,
      teamA: pkPublicName(bracket, match.aId), teamB: pkPublicName(bracket, match.bId),
      shotsA: (match.shotsA || []).slice(), shotsB: (match.shotsB || []).slice(),
      scoreA: pkScore(match.shotsA, (match.shotsA || []).length), scoreB: pkScore(match.shotsB, (match.shotsB || []).length),
      winnerId: ids[match.winnerId] || null, winner: pkPublicName(bracket, match.winnerId), status: match.status || 'waiting', updatedAt: match.updatedAt || bracket.updatedAt || Date.now() };
  }
  var finalTournament = { groupWinnerSeeds: (bracket.groupWinnerSeeds || []).map(function (id) { return ids[id] || null; }),
    playIn: publicMatch(bracket.finalTournament.playIn), semifinals: bracket.finalTournament.semifinals.map(publicMatch),
    thirdPlace: publicMatch(bracket.finalTournament.thirdPlace || pkNewMatch('third-place', null, null, '3位決定戦')),
    final: publicMatch(bracket.finalTournament.final), championId: ids[bracket.finalTournament.championId] || null };
  if (pkBracketTeamCount(bracket) === 16) finalTournament.quarterfinals = (bracket.finalTournament.quarterfinals || []).map(publicMatch);
  return {
    version: 1, format: 'groups-repechage-playin', teamCount: pkBracketTeamCount(bracket), eventId: bracket.eventId,
    eventName: bracket.eventName, eventDate: bracket.eventDate, eventVenue: bracket.eventVenue,
    updatedAt: bracket.updatedAt || Date.now(), drawVersion: bracket.drawVersion || 'legacy', groupStageComplete: !!bracket.groupStageComplete,
    teams: bracket.teams.map(function (team) { return { id: ids[team.id], name: pkPublicName(bracket, team.id), groupId: (bracket.groups.find(function (group) { return group.teamIds.indexOf(team.id) >= 0; }) || {}).id || '' }; }),
    groups: bracket.groups.map(function (group) { return { id: group.id, complete: !!group.complete,
      teams: group.teamIds.map(function (id) { return ids[id]; }),
      standings: (group.standings || []).map(function (row) { return { teamId: ids[row.teamId], played: row.played, wins: row.wins, losses: row.losses, points: row.points, goalsFor: row.goalsFor, goalsAgainst: row.goalsAgainst, goalDiff: row.goalDiff, rank: row.rank }; }),
      matches: group.matches.map(publicMatch) }; }),
    repechage: { rounds: bracket.repechage.rounds.map(function (round) { return round.map(publicMatch); }), championId: ids[bracket.repechage.championId] || null },
    finalTournament: finalTournament,
    championId: ids[bracket.championId] || null
  };
}
function pkPreserveLatestPublicNames(bracket, snapshot) {
  if (!bracket || !snapshot || snapshot.format !== 'groups-repechage-playin' ||
      snapshot.eventId !== bracket.eventId || snapshot.drawVersion !== bracket.drawVersion) return;
  var sharedTeams = snapshot.teams || [];
  if (!Array.isArray(bracket.teams) || sharedTeams.length !== bracket.teams.length) return;
  sharedTeams.forEach(function (sharedTeam, index) {
    var localTeam = bracket.teams[index];
    if (!localTeam || !sharedTeam || typeof sharedTeam.name !== 'string' || !sharedTeam.name.trim()) return;
    localTeam.name = sharedTeam.name;
    localTeam.publicName = true;
  });
}
async function pkSaveBracket(evId, bracket, successMessage, clearDraft) {
  if (pkSaving[evId]) return;
  pkSaving[evId] = true; bracket.updatedAt = Date.now();
  try {
    if (pkDrawConfirmed(bracket)) {
      var latestPublic = await db.ref('publicTournaments/' + evId).once('value');
      pkPreserveLatestPublicNames(bracket, latestPublic.val());
    }
    var updates = {};
    updates['teams/' + evId + '/pkTournament'] = bracket;
    if (clearDraft) updates['teams/' + evId + '/pkTournamentDraft'] = null;
    if (pkDrawConfirmed(bracket)) {
      updates['publicTournaments/' + evId] = pkPublicSnapshot(bracket);
      updates['publicTournamentScoreInputs/' + evId] = null;
    }
    await db.ref().update(updates);
    teamsData[evId] = Object.assign({}, teamsData[evId] || {}, {
      pkTournament: bracket,
      pkTournamentDraft: clearDraft ? null : pkTournamentDraftState(evId)
    });
    if (pkDrawConfirmed(bracket) && typeof publicTournamentsData !== 'undefined') publicTournamentsData[evId] = pkPublicSnapshot(bracket);
    toast(successMessage || (pkDrawConfirmed(bracket) ? 'PK結果を保存し、公開ページへ同期しました' : 'ドラフトを運営用に保存しました。確定までは公開されません。'));
  } catch (e) {
    console.error('PK tournament save failed', e);
    toast('トーナメントの保存・公開同期に失敗しました。確定済みデータは変更していません：' + (e.message || ''), true);
  } finally {
    pkSaving[evId] = false;
    renderPkTournament();
  }
}
async function pkResyncPublic() {
  var select = document.getElementById('pk-event-select'), evId = select && select.value, bracket = evId && pkTournamentState(evId);
  if (!bracket || !pkDrawConfirmed(bracket)) { toast('組合せを確定してから公開できます', true); return; }
  if (pkSaving[evId]) { toast('保存処理が終わってから再同期してください', true); return; }
  try {
    var savedBracket = (teamsData[evId] || {}).pkTournament, publicRead = await db.ref('publicTournaments/' + evId).once('value');
    var currentPublic = publicRead.val() || pkPublicSnapshot(bracket);
    var scoreRead = await db.ref('publicTournamentScoreInputs/' + evId).once('value'), currentInputs = scoreRead.val() || null;
    if (currentInputs) currentPublic = pkApplyPublicScoreInputs(currentPublic, currentInputs);
    if (savedBracket && Number(savedBracket.version) === 2) bracket = pkMergePublicSnapshot(savedBracket, currentPublic) || bracket;
    else bracket = pkBracketFromPublicSnapshot(currentPublic) || bracket;
    var syncedNames = pkSyncTeamNamesFromBookings(bracket, evId), snapshot = pkPublicSnapshot(bracket);
    // The public resync action may be used from the operator interface without
    // admin privileges. Write only the public snapshot; a denied private teams
    // write in a multi-location update would reject the entire operation.
    await db.ref('publicTournaments/' + evId).set(snapshot);
    if (typeof publicTournamentsData !== 'undefined') publicTournamentsData[evId] = snapshot;
    renderPkTournament();
    toast('予約データを基準に ' + syncedNames + ' チーム名を全件同期し、最新の試合結果と一緒に公開しました');
  } catch (publicError) {
    console.error('Public tournament resync failed', publicError);
    var code = String(publicError && (publicError.code || publicError.name) || 'unknown').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
    toast('公開ページへの再同期に失敗しました（Firebase: ' + code + '）。ルールと接続先を確認してください。', true);
  }
}
function pkTeamName(bracket, id) {
  var team = (bracket.teams || []).find(function (item) { return item.id === id; });
  return team ? team.name : '組合せ未決定';
}
function pkMatchHTML(bracket, match) {
  var label = match.status === 'complete' ? '勝敗決定' : match.status === 'sudden-death' ? 'サドンデス' : match.status === 'shootout' ? '記録中' : match.aId && match.bId ? 'PK待ち' : '組合せ待ち';
  var ready = !!(match.aId && match.bId), klass = match.status === 'complete' ? ' complete' : '', advanced = match.advanceAt ? ' pk-advanced' : '';
  var schedule = pkMatchScheduleInfo(bracket, match);
  var h = '<article class="pk-match' + klass + advanced + '"><div class="pk-match-head"><b>' + esc(match.title || 'PK対戦') + '</b><span class="pk-match-status">' + label + '</span></div>' + (schedule ? '<div class="pk-match-schedule">' + esc(schedule.label) + '</div>' : '');
  if (ready) {
    h += pkReadOnlyKickRow(bracket, match, 'A') + pkReadOnlyKickRow(bracket, match, 'B');
    if (match.status === 'sudden-death') h += '<p class="pk-sudden-hint">5本終了で同点です。以降は1本ずつサドンデスを記録してください。</p>';
  } else h += '<div class="pk-pending">' + (match.aId || match.bId ? 'もう一方のチームの進出を待っています' : '前段階の結果が確定すると対戦相手が決まります') + '</div>';
  if (match.winnerId) h += '<div class="pk-advance-message">' + esc(pkTeamName(bracket, match.winnerId)) + ' が勝利</div>';
  return h + '</article>';
}
function pkReadOnlyKickRow(bracket, match, side) {
  var shots = side === 'A' ? (match.shotsA || []) : (match.shotsB || []), id = side === 'A' ? match.aId : match.bId;
  var marks = shots.map(function (mark) { return '<i class="pk-readonly-mark ' + (mark === 'O' ? 'is-goal' : 'is-miss') + '">' + (mark === 'O' ? '○' : '×') + '</i>'; }).join('');
  return '<div class="pk-score-row pk-readonly-row' + (match.winnerId === id ? ' pk-winner' : '') + '"><div class="pk-score-team"><b>' + esc(pkTeamName(bracket, id)) + '</b><small>' + pkScore(shots, shots.length) + '点' + (match.winnerId === id ? ' ・勝者' : '') + '</small></div><div class="pk-readonly-marks">' + (marks || '<span>未入力</span>') + '</div></div>';
}
function pkRefreshPublicQr(evId) {
  var holder = document.getElementById('pk-public-qr');
  if (!holder || !window.QRCode) return;
  var url = new URL('tournament.html?event=' + encodeURIComponent(evId), window.location.href).href;
  holder.innerHTML = '';
  new QRCode(holder, { text: url, width: 220, height: 220, colorDark: '#0b2442', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
}
function pkDownloadPublicQr() {
  var holder = document.getElementById('pk-public-qr'), canvas = holder && holder.querySelector('canvas');
  if (!canvas) { toast('QRコードを作成できませんでした。ページを再読み込みしてください。', true); return; }
  var link = document.createElement('a'), select = document.getElementById('pk-event-select');
  link.href = canvas.toDataURL('image/png'); link.download = 'MORIFUT-tournament-' + (select && select.value || 'event') + '.png';
  document.body.appendChild(link); link.click(); link.remove();
}
function pkStandingsHTML(bracket, group) {
  var h = '<div class="pk-standings-scroll"><table class="pk-standings"><thead><tr><th>位</th><th>チーム</th><th>試</th><th>勝</th><th>得失</th><th>点</th></tr></thead><tbody>';
  (group.standings || []).forEach(function (row) {
    var rankClass = group.complete && row.rank === 1 ? ' class="pk-rank-first"' : group.complete && row.rank === 2 ? ' class="pk-rank-second"' : '';
    h += '<tr' + rankClass + '><td>' + row.rank + '</td><th>' + esc(pkTeamName(bracket, row.teamId)) + '</th><td>' + row.played + '</td><td>' + row.wins + '</td><td>' + (row.goalDiff > 0 ? '+' : '') + row.goalDiff + '</td><td>' + row.points + '</td></tr>';
  });
  return h + '</tbody></table></div><div class="pk-tiebreak-hint">順位：勝点（勝利3）→得失点差→総ゴール数→抽選順</div>';
}
function pkStageColumn(bracket, title, subtitle, matches) {
  return '<section class="pk-stage-column"><header><small>MORIFUT PK CUP</small><b>' + esc(title) + '</b><span>' + esc(subtitle || '') + '</span></header><div class="pk-stage-matches">' + matches.map(function (match) { return pkMatchHTML(bracket, match); }).join('') + '</div></section>';
}
function renderPkTournament() {
  var root = document.getElementById('pk-tournament-content'), select = document.getElementById('pk-event-select');
  if (!root || !select) return;
  var options = pkTournamentEvents(), previous = select.value;
  select.innerHTML = options.map(function (ev) { return '<option value="' + esc(ev.id) + '">' + esc(fmtDate(ev.date) + ' ' + ev.name) + '</option>'; }).join('');
  if (options.some(function (ev) { return ev.id === previous; })) select.value = previous;
  if (!options.length) { root.innerHTML = '<div class="adm-box"><div class="pk-empty">現在、PK名を含む大会イベントが登録されていません。イベント管理から大会として登録し、開催名に「PK」を含めてください。</div></div>'; return; }
  var evId = select.value || options[0].id; select.value = evId;
  var ev = events[evId] || {}, currentTeams = pkCurrentTeams(evId), expectedCount = pkExpectedTeamCount(evId), activeBracket = pkTournamentState(evId), scoreInputs = typeof publicTournamentScoreInputs !== 'undefined' && publicTournamentScoreInputs[evId], scoreBracket = activeBracket && scoreInputs ? pkBracketFromPublicSnapshot(pkApplyPublicScoreInputs(pkPublicSnapshot(activeBracket), scoreInputs)) : null, draftBracket = pkTournamentDraftState(evId), bracket = draftBracket || scoreBracket || activeBracket, oldBracket = pkLegacyTournament(evId);
  var drawActions = draftBracket ? '<button type="button" class="btn-p" disabled>組合せを調整中</button><button type="button" class="btn-s" onclick="pkCreateTournament()">別の組合せを再抽選</button>' : activeBracket ? '<button type="button" class="btn-p" onclick="pkStartDrawEdit()">現在の組合せを調整</button><button type="button" class="btn-s" onclick="pkCreateTournament()">別の組合せを再抽選</button>' : '<button type="button" class="btn-p" onclick="pkCreateTournament()">' + expectedCount + 'チームを4グループに抽選</button>';
  var formatText = expectedCount === 16 ? '16チーム・4グループ×4チーム。各組1・2位が準々決勝、3位が敗者復活戦、4位は敗退。準々決勝の最下位勝者と敗者復活優勝チームがプレーインを行い、勝者が準決勝へ進みます。' : '12チーム・4グループ×3チーム。現行12チーム方式を維持します。';
  var activeCountText = activeBracket ? '公開中の組合せ ' + pkBracketTeamCount(activeBracket) + 'チーム' : '未抽選';
  var h = '<div class="adm-box pk-intro"><div class="adm-h" style="margin-top:0;">' + esc(ev.name || 'PK大会') + '｜' + esc(fmtDate(ev.date)) + '</div>' +
    '<div class="pk-format-picker"><label for="pk-format-select">次回の大会形式</label><select id="pk-format-select" onchange="pkSetTournamentTeamCount(this.value)"><option value="12"' + (expectedCount === 12 ? ' selected' : '') + '>12チーム（4グループ×3）</option><option value="16"' + (expectedCount === 16 ? ' selected' : '') + '>16チーム（4グループ×4）</option></select><small>選択した形式で抽選・進行します。既に公開中の組合せには影響しません。</small></div>' +
    '<p class="fi-hint">' + esc(formatText) + (expectedCount === 16 ? ' 対象チームの比較順は準々決勝PK成功数（多い順）・失敗数（少ない順）→得失点差→総得点、全項目同じ場合は抽選です。' : '') + '</p>' +
    '<p class="pk-public-note">公開サイトにはチーム表示名・組分け・順位・PK記録のみが表示されます。予約者の氏名・予約番号・連絡先は公開されません。チーム名欄に氏名や連絡先などの個人情報を入力しないでください。</p>' +
    '<div class="pk-overview"><strong>確定参加枠 <b>' + currentTeams.length + ' / ' + expectedCount + '</b></strong><span>大会形式 <b>' + activeCountText + '</b></span>' + (activeBracket ? '<span>グループ戦 <b>' + (activeBracket.groupStageComplete ? '全試合完了' : '進行中') + '</b></span>' : '') + '</div>' +
    '<div class="pk-actions">' + drawActions +
    (activeBracket ? '<a class="btn-s" target="_blank" rel="noopener" href="tournament.html?event=' + encodeURIComponent(evId) + '">大会状況ページ</a><a class="btn-p" target="_blank" rel="noopener" href="tournament-control.html?event=' + encodeURIComponent(evId) + '">PK大会操作サイト</a><button type="button" class="btn-s" onclick="pkResyncPublic()">予約名を全件同期・公開</button><button type="button" class="btn-s" onclick="pkExportResults()">対戦表をコピー</button>' : '') + '</div>' + (activeBracket ? '<section class="pk-share-card"><div id="pk-public-qr" aria-label="大会確認画面のQRコード"></div><div><b>参加者・保護者向け 大会確認QR</b><p>読み取ると公開の大会確認画面が開き、試合結果をリアルタイムで確認できます。</p><code>' + esc(new URL('tournament.html?event=' + encodeURIComponent(evId), window.location.href).href) + '</code><button type="button" class="btn-s" onclick="pkDownloadPublicQr()">QRコード画像を保存</button></div></section>' : '') + (draftBracket ? '<div class="pk-draw-state">編集中の組合せです。確定するまでは現在の公開組合せ・得点記録を維持します。</div>' : activeBracket ? '<div class="pk-draw-state is-confirmed">組合せ確定済み' + (activeBracket.drawConfirmedAt ? ' ・ ' + esc(new Date(activeBracket.drawConfirmedAt).toLocaleString('ja-JP')) : '') + '。変更する場合は新しいドラフトを作成してください。</div>' : '') + '</div>';
  if (currentTeams.length !== expectedCount) h += '<div class="warn-box">抽選には確定予約から取得できる参加チームが' + expectedCount + 'チーム必要です。現在は' + currentTeams.length + 'チームです。大会イベントの募集チーム上限も必要数に合わせてください。キャンセル待ちは含みません。</div>';
  if (activeBracket && pkBracketTeamCount(activeBracket) !== expectedCount) h += '<div class="warn-box">公開中の組合せは' + pkBracketTeamCount(activeBracket) + 'チーム形式です。形式変更は次回の新しい組合せから適用されます。</div>';
  if (oldBracket && !bracket) h += '<div class="warn-box">旧形式のトーナメント記録があります。4グループ方式に変更すると、旧形式の記録は新しい組分けへ引き継がれません。新しい抽選を行うと置き換わります。</div>';
  if (!bracket) { root.innerHTML = h; return; }

  var drawDraft = pkDrawConfirmed(bracket) ? null : pkDraftFor(evId, bracket);
  var viewBracket = drawDraft ? pkDraftPreview(bracket, drawDraft) : bracket;
  if (drawDraft) h += pkDraftEditor(bracket, evId, drawDraft);
  var actualCount = pkBracketTeamCount(viewBracket), groupSize = actualCount / 4, groupGameTotal = viewBracket.groups.reduce(function (n, group) { return n + group.matches.length; }, 0);
  h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>01 / GROUP STAGE</small><h2>グループリーグ</h2></div><p>各組' + groupSize + 'チーム総当たり・全' + groupGameTotal + '試合。各試合PK5本、同点はサドンデス。A面・B面の試合順と開始後の時間目安を表示します。</p></div><div class="pk-groups">';
  viewBracket.groups.forEach(function (group) {
    h += '<article class="pk-group-card"><header><span>GROUP</span><b>' + group.id + '</b><small>' + (group.complete ? 'QUALIFIED' : group.matches.length + ' MATCHES') + '</small></header>' + pkStandingsHTML(viewBracket, group) + '<div class="pk-group-games">' + group.matches.map(function (match) { return pkMatchHTML(viewBracket, match); }).join('') + '</div></article>';
  });
  h += '</div></section>';
  if (drawDraft) { root.innerHTML = h; pkRefreshPublicQr(evId); return; }
  if (!bracket.groupStageComplete) {
    h += '<div class="pk-next-gate"><span>GROUP STAGE IN PROGRESS</span><b>全' + groupGameTotal + '試合が確定すると、順位と次ステージの対戦カードが自動で決まります。</b></div>';
    root.innerHTML = h; pkRefreshPublicQr(evId); return;
  }
  if (actualCount === 16) {
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>02 / QUARTER-FINALS</small><h2>準々決勝</h2></div><p>A1 vs B2／B1 vs A2／C1 vs D2／D1 vs C2。各組1・2位が進出します。</p></div><div class="pk-qf-list">' + (bracket.finalTournament.quarterfinals || []).map(function (match) { return pkMatchHTML(bracket, match); }).join('') + '</div></section>';
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>03 / REPECHAGE</small><h2>敗者復活戦</h2></div><p>各組3位がA3 vs B3、C3 vs D3で対戦。勝者同士の決勝を制したチームはプレーインへ復帰します。</p></div><div class="pk-knockout-grid">';
    h += pkStageColumn(bracket,'敗者復活 準決勝','GROUP 3RD PLACE',bracket.repechage.rounds[0]);
    h += '<div class="pk-flow-arrow">›</div>' + pkStageColumn(bracket,'敗者復活 決勝','CHAMPION ADVANCES',bracket.repechage.rounds[1]);
    h += '</div></section>';
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>04 / PLAY-IN</small><h2>プレーイン</h2></div><p>準々決勝成績の最下位勝者と敗者復活優勝チームが対戦。勝者が準決勝へ。</p></div><div class="pk-selection-note">' + esc(pkPlayInSummary(bracket)) + '</div>' + pkMatchHTML(bracket, bracket.finalTournament.playIn) + '</section>';
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>05 / SEMI-FINALS</small><h2>準決勝</h2></div><p>直接進出3チームを成績順に配置。プレーイン勝者は直接進出チームの最上位と対戦しない組合せです。</p></div><div class="pk-qf-list">' + bracket.finalTournament.semifinals.map(function (match) { return pkMatchHTML(bracket, match); }).join('') + '</div></section>';
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>06 / THIRD PLACE</small><h2>3位決定戦</h2></div><p>準決勝で敗れた2チームが3位をかけて対戦します。</p></div>' + pkMatchHTML(bracket, bracket.finalTournament.thirdPlace) + '</section>';
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>07 / FINAL</small><h2>決勝</h2></div><p>準決勝の勝者が対戦します。</p></div>' + pkMatchHTML(bracket, bracket.finalTournament.final) + (bracket.championId ? '<div class="pk-champion"><span>TOURNAMENT CHAMPION</span><b>' + esc(pkTeamName(bracket, bracket.championId)) + '</b></div>' : '') + '</section>';
  } else {
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>02 / REPECHAGE</small><h2>敗者復活戦</h2></div><p>各グループ2位の4チームが準決勝2試合と決勝を行い、勝者1チームがプレーインへ。</p></div><div class="pk-knockout-grid">';
    h += pkStageColumn(bracket,'敗者復活 準決勝','GROUP RUNNERS-UP',bracket.repechage.rounds[0]);
    h += '<div class="pk-flow-arrow">›</div>' + pkStageColumn(bracket,'敗者復活 決勝','WINNER ADVANCES',bracket.repechage.rounds[1]);
    h += '</div></section>';
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>03 / FINAL TOURNAMENT</small><h2>決勝トーナメント</h2></div><p>組1位の成績順でシード。最下位の組1位と敗者復活勝者がプレーインを行い、勝者が準決勝へ。</p></div>';
    h += '<div class="pk-seed-strip"><b>GROUP WINNER SEEDS</b><div>' + bracket.groupWinnerSeeds.map(function (id, index) { return '<span><i>' + (index + 1) + '</i>' + esc(pkTeamName(bracket, id)) + '</span>'; }).join('') + '</div></div>';
    h += '<div class="pk-finals-flow"><section class="pk-flow-stage"><header><small>PLAY-IN</small><b>進出決定戦</b></header>' + pkMatchHTML(bracket, bracket.finalTournament.playIn) + '</section>';
    h += '<div class="pk-flow-arrow">›</div><section class="pk-flow-stage"><header><small>SEMI-FINALS</small><b>準決勝</b></header>' + bracket.finalTournament.semifinals.map(function (match) { return pkMatchHTML(bracket, match); }).join('') + '</section>';
    h += '<div class="pk-flow-arrow">›</div><section class="pk-flow-stage pk-final-stage"><header><small>FINAL</small><b>決勝</b></header>' + pkMatchHTML(bracket, bracket.finalTournament.final) + (bracket.championId ? '<div class="pk-champion"><span>TOURNAMENT CHAMPION</span><b>' + esc(pkTeamName(bracket, bracket.championId)) + '</b></div>' : '') + '</section></div></section>';
    h += '<section class="pk-stage-section"><div class="pk-section-title"><div><small>04 / THIRD PLACE</small><h2>3位決定戦</h2></div><p>準決勝で敗れた2チームが3位をかけて対戦します。</p></div>' + pkMatchHTML(bracket, bracket.finalTournament.thirdPlace) + '</section>';
  }
  root.innerHTML = h;
  pkRefreshPublicQr(evId);
}
function pkExportResults() {
  var select = document.getElementById('pk-event-select'), evId = select && select.value, bracket = evId && pkTournamentState(evId);
  if (!bracket) return;
  var teamCount = pkBracketTeamCount(bracket);
  var lines = ['【' + bracket.eventName + ' PK CUP】', teamCount + 'チーム／4グループ×' + (teamCount / 4) + 'チーム／二面・各試合5分目安'];
  function appendMatches(title, matches) {
    lines.push('', '■ ' + title);
    matches.forEach(function (match) {
      lines.push(match.title + '：' + pkTeamName(bracket, match.aId) + ' ' + pkScore(match.shotsA, (match.shotsA || []).length) + ' - ' + pkScore(match.shotsB, (match.shotsB || []).length) + ' ' + pkTeamName(bracket, match.bId) + (match.winnerId ? ' ／勝者 ' + pkTeamName(bracket, match.winnerId) : ' ／未決着'));
    });
  }
  bracket.groups.forEach(function (group) { appendMatches(group.id + '組', group.matches); });
  if (teamCount === 16) appendMatches('準々決勝（A1-B2／B1-A2／C1-D2／D1-C2）', bracket.finalTournament.quarterfinals || []);
  bracket.repechage.rounds.forEach(function (round, index) { appendMatches(index === 0 ? '敗者復活準決勝' : '敗者復活決勝', round); });
  appendMatches('プレーイン', [bracket.finalTournament.playIn]);
  appendMatches('準決勝', bracket.finalTournament.semifinals);
  appendMatches('3位決定戦', [bracket.finalTournament.thirdPlace]);
  appendMatches('決勝', [bracket.finalTournament.final]);
  if (bracket.championId) lines.push('', '優勝：' + pkTeamName(bracket, bracket.championId));
  var text = lines.join('\n');
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('対戦表をコピーしました'); }, function () { prompt('コピーしてください', text); });
  else prompt('コピーしてください', text);
}
