(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var eventId = params.get('event') || '';
  var validEventId = /^[A-Za-z0-9_-]{4,128}$/.test(eventId);
  var picker = document.getElementById('event-picker');
  var operationPanel = document.getElementById('operation-panel');
  var eventSelect = document.getElementById('control-event-select');
  var pickerMessage = document.getElementById('picker-message');
  var teamRoot = document.getElementById('team-editor');
  var groupRoot = document.getElementById('group-editor');
  var teamStatus = document.getElementById('control-status');
  var baseSnapshot = null;
  var groupDraft = null;
  var groupDraftBaseSignature = '';
  var groupSaving = false;
  var renameBusy = {};

  function setTeamStatus(message, isError) {
    teamStatus.textContent = message;
    teamStatus.className = 'control-status' + (isError ? ' is-error' : '');
  }
  function teamsFor(snapshot) {
    return pkBracketFromPublicSnapshot(snapshot);
  }
  function groupSignature(bracket) {
    return JSON.stringify((bracket && bracket.groups || []).map(function (group) { return group.teamIds || []; }));
  }
  function resetGroupDraft(bracket) {
    groupDraft = (bracket.groups || []).map(function (group) { return (group.teamIds || []).slice(); });
    groupDraftBaseSignature = groupSignature(bracket);
  }
  function currentNames(bracket) {
    var names = {};
    (bracket.teams || []).forEach(function (team) { names[team.id] = team.name || team.id; });
    return names;
  }
  function groupOf(bracket, teamId) {
    var group = (bracket.groups || []).find(function (item) { return (item.teamIds || []).indexOf(teamId) >= 0; });
    return group ? group.id : '—';
  }
  function renderTeamInputs(bracket) {
    var html = '';
    (bracket.teams || []).forEach(function (team) {
      var busy = !!renameBusy[team.id];
      html += '<div class="team-edit-row"><div class="team-edit-field"><label for="team-name-' + esc(team.id) + '"><span class="group-badge">' + esc(groupOf(bracket, team.id)) + '</span><span>' + esc(team.id.replace('team-', 'チーム ')) + '</span></label>' +
        '<input id="team-name-' + esc(team.id) + '" maxlength="40" value="' + esc(team.name || '') + '" aria-label="' + esc(team.name || 'チーム') + ' の表示名"></div>' +
        '<button class="control-save-team" type="button" onclick="controlSaveTeamName(\'' + esc(team.id) + '\')"' + (busy ? ' disabled' : '') + '>' + (busy ? '保存中…' : '名前を保存') + '</button></div>';
    });
    teamRoot.innerHTML = html || '<p>チーム情報がありません。</p>';
  }
  function renderGroupSlots(bracket) {
    var names = currentNames(bracket), html = '';
    (bracket.groups || []).forEach(function (group, gi) {
      html += '<article class="group-edit-card"><h3><span class="group-badge">' + esc(group.id) + '</span>' + esc(group.id) + '組</h3>';
      for (var si = 0; si < (group.teamIds || []).length; si++) {
        var selected = groupDraft && groupDraft[gi] ? groupDraft[gi][si] : (group.teamIds || [])[si];
        html += '<div class="group-edit-slot"><label for="group-slot-' + gi + '-' + si + '">' + (si + 1) + '番目</label><select id="group-slot-' + gi + '-' + si + '" aria-label="' + esc(group.id) + '組 ' + (si + 1) + '番目" onchange="controlSetGroupSlot(' + gi + ',' + si + ',this.value)">';
        (bracket.teams || []).forEach(function (team) {
          html += '<option value="' + esc(team.id) + '"' + (selected === team.id ? ' selected' : '') + '>' + esc(team.name || team.id) + '</option>';
        });
        html += '</select></div>';
      }
      html += '</article>';
    });
    groupRoot.innerHTML = html || '<p>組分け情報がありません。</p>';
  }
  function render(snapshot) {
    baseSnapshot = snapshot || null;
    var bracket = teamsFor(baseSnapshot);
    if (!bracket || Number(baseSnapshot.version) !== 1) {
      operationPanel.hidden = false;
      teamRoot.innerHTML = '<div class="control-empty">大会データがありません。運営管理画面でPKの組合せを確定してください。</div>';
      groupRoot.innerHTML = '';
      setTeamStatus('大会データ未公開。運営管理画面で組合せを確定してください。', true);
      return;
    }
    var signature = groupSignature(bracket);
    if (!groupDraft || signature !== groupDraftBaseSignature) resetGroupDraft(bracket);
    renderTeamInputs(bracket);
    renderGroupSlots(bracket);
    setTeamStatus(bracket.teams.length + 'チーム（' + (Number(baseSnapshot.teamCount) === 16 ? 16 : 12) + 'チーム形式）・4グループを同期中。変更はこの画面を開いている全員にすぐ反映されます。', false);
    var saveButton = document.getElementById('save-groups');
    if (saveButton) saveButton.disabled = groupSaving || signature === JSON.stringify(groupDraft || []);
  }
  function openForEvent(snapshot) {
    picker.hidden = true;
    operationPanel.hidden = false;
    var statusLink = document.getElementById('control-status-link');
    if (statusLink) statusLink.href = 'tournament.html?event=' + encodeURIComponent(eventId);
    document.title = 'PK大会 操作サイト | MORIFUT';
    if (typeof window.db === 'undefined' || !window.db) {
      setTeamStatus('Firebaseに接続できません。ページを再読み込みしてください。', true);
      return;
    }
    db.ref('publicTournaments/' + eventId).on('value', function (value) {
      var data = value.val();
      if (data) render(data);
      else render(null);
    }, function (error) {
      console.error('Public tournament control read failed', error);
      setTeamStatus('大会データを読み込めません。Firebaseの公開大会読み取りルールを確認してください。', true);
    });
  }
  function applyRename(teamId, newName) {
    var ref = db.ref('publicTournaments/' + eventId);
    var changed = false;
    ref.transaction(function (current) {
      var bracket = teamsFor(current);
      if (!bracket) return;
      var team = (bracket.teams || []).find(function (item) { return item.id === teamId; });
      if (!team) return;
      team.name = newName;
      team.publicName = true;
      pkRecompute(bracket);
      changed = true;
      return pkPublicSnapshot(bracket);
    }, function (error, committed, snapshot) {
      delete renameBusy[teamId];
      if (error) {
        console.error('Team name save failed', error);
        setTeamStatus('名前を保存できませんでした。Firebaseの公開編集ルールを確認してください。', true);
      } else if (!committed || !changed) {
        setTeamStatus('チーム名を変更できませんでした。最新の大会データを確認してください。', true);
      } else {
        if (snapshot && snapshot.val()) baseSnapshot = snapshot.val();
        setTeamStatus('チーム名を保存しました。管理画面・スコア入力・大会状況ページに同期しました。', false);
      }
      render(baseSnapshot);
    }, false);
  }
  function groupMatchesDraft() {
    return JSON.stringify(groupDraft || []) !== groupDraftBaseSignature;
  }
  function setGroupSlot(groupIndex, slotIndex, teamId) {
    if (!groupDraft || groupSaving) return;
    var oldId = groupDraft[groupIndex] && groupDraft[groupIndex][slotIndex];
    if (!oldId || oldId === teamId) return;
    var other = null;
    groupDraft.forEach(function (ids, gi) {
      ids.forEach(function (id, si) { if (id === teamId) other = { group: gi, slot: si }; });
    });
    if (other) groupDraft[other.group][other.slot] = oldId;
    groupDraft[groupIndex][slotIndex] = teamId;
    var bracket = teamsFor(baseSnapshot);
    renderGroupSlots(bracket);
    var saveButton = document.getElementById('save-groups');
    if (saveButton) saveButton.disabled = !groupMatchesDraft();
  }
  function clearScoreInputs(bracket, done) {
    var updates = {};
    pkAllMatches(bracket).forEach(function (match) {
      updates['publicTournamentScoreInputs/' + eventId + '/' + match.id] = null;
    });
    if (!Object.keys(updates).length) { done(null); return; }
    db.ref().update(updates).then(function () { done(null); }).catch(function (error) { done(error); });
  }
  function saveGroups() {
    if (!baseSnapshot || !groupDraft || groupSaving || !groupMatchesDraft()) return;
    var ids = groupDraft.reduce(function (all, group) { return all.concat(group); }, []);
    var bracketNow = teamsFor(baseSnapshot);
    var expectedCount = Number(baseSnapshot.teamCount) === 16 ? 16 : 12;
    if (ids.length !== expectedCount || new Set(ids).size !== expectedCount || ids.some(function (id) { return !(bracketNow.teams || []).some(function (team) { return team.id === id; }); })) {
      setTeamStatus(expectedCount + 'チームを重複なく配置してください。', true); return;
    }
    if (!window.confirm('組分けを変更します。以前のPK記録はすべてリセットされ、結果は大会状況ページにも反映されます。よろしいですか？')) return;
    groupSaving = true;
    var saveButton = document.getElementById('save-groups');
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = '組分けを保存中…'; }
    var requestedDraft = groupDraft.map(function (group) { return group.slice(); });
    var stale = false;
    db.ref('publicTournaments/' + eventId).transaction(function (current) {
      var bracket = teamsFor(current);
      if (!bracket || groupSignature(bracket) !== groupDraftBaseSignature) { stale = true; return; }
      bracket.groups.forEach(function (group, gi) {
        group.teamIds = requestedDraft[gi].slice();
        group.matches = pkGroupFixtures(group.id, group.teamIds);
        group.standings = [];
        group.complete = false;
      });
      bracket.groupStageComplete = false;
      bracket.groupWinnerSeeds = [];
      bracket.groupWinnerSeedStats = [];
      bracket.drawVersion = pkNewDrawVersion();
      pkRecompute(bracket);
      return pkPublicSnapshot(bracket);
    }, function (error, committed, snapshot) {
      if (error || !committed) {
        groupSaving = false;
        if (saveButton) { saveButton.textContent = 'この組分けを保存'; saveButton.disabled = false; }
        setTeamStatus(error ? '組分けを保存できませんでした。Firebaseの公開編集ルールを確認してください。' : stale ? '別の運営者が組分けを更新しました。最新データに読み替えてから、もう一度操作してください。' : '組分けを保存できませんでした。', true);
        return;
      }
      var updatedBracket = teamsFor(snapshot.val());
      clearScoreInputs(updatedBracket, function (clearError) {
        groupSaving = false;
        if (saveButton) { saveButton.textContent = 'この組分けを保存'; saveButton.disabled = true; }
        if (clearError) {
          console.error('Score reset after group change failed', clearError);
          setTeamStatus('組分けは保存されましたが、以前のPK記録を消去できませんでした。全試合の記録を確認してください。', true);
        } else setTeamStatus('新しい組分けを保存し、PK記録をリセットしました。3画面に反映されています。', false);
        render(snapshot.val());
      });
    }, false);
  }

  window.controlOpenSelected = function () {
    var id = eventSelect && eventSelect.value;
    if (id) window.location.href = 'tournament-control.html?event=' + encodeURIComponent(id);
  };
  window.controlSaveTeamName = function (teamId) {
    if (!validEventId || renameBusy[teamId]) return;
    var field = document.getElementById('team-name-' + teamId);
    var name = (field && field.value || '').trim();
    if (!name || name.length > 40) { setTeamStatus('チーム名は1〜40文字で入力してください。', true); return; }
    var bracket = teamsFor(baseSnapshot);
    if (!bracket || !(bracket.teams || []).some(function (team) { return team.id === teamId; })) return;
    if (name === (bracket.teams.find(function (team) { return team.id === teamId; }) || {}).name) return;
    renameBusy[teamId] = true;
    setTeamStatus('チーム名を保存しています…', false);
    renderTeamInputs(bracket);
    applyRename(teamId, name);
  };
  window.controlSetGroupSlot = setGroupSlot;
  window.controlSaveGroups = saveGroups;

  if (!validEventId) {
    operationPanel.hidden = true;
    picker.hidden = false;
    if (!window.db) { pickerMessage.textContent = 'Firebaseに接続できません。'; return; }
    db.ref('publicTournaments').on('value', function (snapshot) {
      var records = snapshot.val() || {};
      var ids = Object.keys(records).filter(function (id) { return records[id] && records[id].format === 'groups-repechage-playin'; });
      ids.sort(function (a, b) { return String(records[a].eventDate || '').localeCompare(String(records[b].eventDate || '')); });
      eventSelect.innerHTML = ids.map(function (id) {
        var data = records[id], label = [data.eventDate, data.eventName || 'PK大会'].filter(Boolean).join(' ・ ');
        return '<option value="' + esc(id) + '">' + esc(label) + '</option>';
      }).join('');
      pickerMessage.textContent = ids.length ? '大会を選択して操作ページを開いてください。' : '現在、組合せが公開されているPK大会はありません。';
    }, function (error) { console.error(error); pickerMessage.textContent = '大会一覧を読み込めません。Firebaseの読み取りルールを確認してください。'; });
  } else openForEvent();
})();
