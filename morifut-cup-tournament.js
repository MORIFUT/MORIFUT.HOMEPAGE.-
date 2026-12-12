(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MoriFutCupLeague = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  var FORMAT = 'round-robin-points-v1';
  var MIN_TEAMS = 3;
  var MAX_TEAMS = 5;
  var MAX_GOALS = 99;

  function list(value) {
    if (Array.isArray(value)) return value.filter(Boolean);
    if (value && typeof value === 'object') return Object.keys(value).sort().map(function (key) { return value[key]; }).filter(Boolean);
    return [];
  }

  function newVersion() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function makeFixtures(teams) {
    if (!Array.isArray(teams) || teams.length < MIN_TEAMS || teams.length > MAX_TEAMS) {
      throw new Error('参加チームは3〜5チームで設定してください。');
    }
    var ids = teams.map(function (team) { return String(team && team.id || ''); });
    if (ids.some(function (id) { return !/^team-0[1-5]$/.test(id); }) || new Set(ids).size !== ids.length) {
      throw new Error('チームIDが正しくありません。');
    }

    var rotation = ids.slice();
    if (rotation.length % 2) rotation.push(null);
    var rounds = rotation.length - 1;
    var fixtures = [];
    for (var round = 0; round < rounds; round++) {
      for (var i = 0; i < rotation.length / 2; i++) {
        var a = rotation[i], b = rotation[rotation.length - 1 - i];
        if (a && b) {
          var sequence = fixtures.length + 1;
          fixtures.push({
            id: 'match-' + String(sequence).padStart(2, '0'),
            round: round + 1,
            sequence: sequence,
            teamAId: a,
            teamBId: b,
            title: '第' + (round + 1) + '節・第' + (i + 1) + '試合'
          });
        }
      }
      rotation = [rotation[0]].concat([rotation[rotation.length - 1]], rotation.slice(1, rotation.length - 1));
    }
    return fixtures;
  }

  function buildSnapshot(event, teams, previous) {
    if (!event || !event.id) throw new Error('開催情報を確認できません。');
    if (!Array.isArray(teams) || teams.length < MIN_TEAMS || teams.length > MAX_TEAMS) {
      throw new Error('参加チームは3〜5チームで設定してください。');
    }
    var teamMap = {};
    var cleanTeams = teams.map(function (team, index) {
      var id = 'team-' + String(index + 1).padStart(2, '0');
      var name = String(team && team.name || '').trim().slice(0, 40);
      if (!name) throw new Error('チーム名を入力してください。');
      teamMap[id] = { id: id, name: name, order: index + 1 };
      return teamMap[id];
    });
    var matches = {};
    makeFixtures(cleanTeams).forEach(function (match) { matches[match.id] = match; });
    var now = Date.now();
    return {
      version: 1,
      format: FORMAT,
      eventId: String(event.id),
      eventName: String(event.name || '大会').slice(0, 100),
      eventDate: String(event.date || '').slice(0, 40),
      eventTime: String(event.time || '').slice(0, 60),
      eventVenue: String(event.venue || '').slice(0, 120),
      drawVersion: newVersion(),
      teamCount: cleanTeams.length,
      teams: teamMap,
      matches: matches,
      createdAt: previous && Number(previous.createdAt) || now,
      updatedAt: now
    };
  }

  function validScore(value) {
    return Number.isInteger(value) && value >= 0 && value <= MAX_GOALS;
  }

  function scoreFor(match, scoreMap, drawVersion) {
    var record = scoreMap && scoreMap[match.id];
    if (!record || record.drawVersion !== drawVersion || !validScore(Number(record.scoreA)) || !validScore(Number(record.scoreB))) return null;
    return { a: Number(record.scoreA), b: Number(record.scoreB) };
  }

  function calculateStandings(snapshot, scoreMap) {
    if (!snapshot || snapshot.format !== FORMAT) return { teams: [], matches: [], completed: 0, total: 0, champion: null, tied: false };
    var teams = list(snapshot.teams).sort(function (a, b) { return Number(a.order) - Number(b.order); });
    var teamMap = {};
    var rows = teams.map(function (team, index) {
      var row = { id: team.id, name: team.name || 'チーム ' + (index + 1), played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0, rank: 0 };
      teamMap[row.id] = row;
      return row;
    });
    var matches = list(snapshot.matches).sort(function (a, b) { return Number(a.sequence) - Number(b.sequence); }).map(function (match) {
      var score = scoreFor(match, scoreMap, snapshot.drawVersion);
      return Object.assign({}, match, { scoreA: score ? score.a : null, scoreB: score ? score.b : null, complete: !!score });
    });
    matches.forEach(function (match) {
      if (!match.complete || !teamMap[match.teamAId] || !teamMap[match.teamBId]) return;
      var a = teamMap[match.teamAId], b = teamMap[match.teamBId];
      a.played++; b.played++;
      a.goalsFor += match.scoreA; a.goalsAgainst += match.scoreB;
      b.goalsFor += match.scoreB; b.goalsAgainst += match.scoreA;
      if (match.scoreA > match.scoreB) { a.wins++; b.losses++; a.points += 3; }
      else if (match.scoreB > match.scoreA) { b.wins++; a.losses++; b.points += 3; }
      else { a.draws++; b.draws++; a.points++; b.points++; }
    });
    rows.forEach(function (row) { row.goalDiff = row.goalsFor - row.goalsAgainst; });
    rows.sort(function (a, b) { return b.points - a.points || b.goalDiff - a.goalDiff || Number(a.id.slice(-2)) - Number(b.id.slice(-2)); });
    rows.forEach(function (row, index) {
      var prev = rows[index - 1];
      row.rank = prev && prev.points === row.points && prev.goalDiff === row.goalDiff ? prev.rank : index + 1;
    });
    var allComplete = matches.length > 0 && matches.every(function (match) { return match.complete; });
    var tied = rows.length > 1 && rows[0].points === rows[1].points && rows[0].goalDiff === rows[1].goalDiff;
    return { teams: rows, matches: matches, completed: matches.filter(function (match) { return match.complete; }).length, total: matches.length, champion: allComplete && !tied ? rows[0] : null, tied: allComplete && tied };
  }

  function isTeamTournamentEvent(event) {
    if (!event) return false;
    var normalizedName = String(event.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    var isCup = typeof event.isCup === 'boolean' ? event.isCup : normalizedName.indexOf('MORIFUTCUP') >= 0;
    return isCup && normalizedName.indexOf('MORIFUTCUP') >= 0;
  }

  return { FORMAT: FORMAT, MIN_TEAMS: MIN_TEAMS, MAX_TEAMS: MAX_TEAMS, MAX_GOALS: MAX_GOALS, list: list, makeFixtures: makeFixtures, buildSnapshot: buildSnapshot, calculateStandings: calculateStandings, isTeamTournamentEvent: isTeamTournamentEvent };
});
