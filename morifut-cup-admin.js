(function () {
  'use strict';
  var currentEventId = '';
  var teamDraft = [];
  var busy = false;
  var content = document.getElementById('morifut-cup-admin-content');
  var select = document.getElementById('morifut-cup-event-select');

  function eventsForLeague() {
    return Object.keys(events || {}).map(function (id) { return Object.assign({ id: id }, events[id] || {}); }).filter(function (event) { return MoriFutCupLeague.isTeamTournamentEvent(event); });
  }
  function currentPublished(eventId) {
    return morifutCupTournamentsData && morifutCupTournamentsData[eventId] || null;
  }
  function readInputs() {
    if (!content) return;
    var rows = content.querySelectorAll('[data-cup-team-name]');
    rows.forEach(function (input) { var index = Number(input.getAttribute('data-cup-team-name')); if (teamDraft[index]) teamDraft[index].name = input.value; });
  }
  function safeNameFromRoster(team, index) {
    if (team && team.publicName && team.name) return String(team.name).trim().slice(0, 40);
    if (team && team.kind === 'individual') return '個人参加チーム' + (index ? ' ' + (index + 1) : '');
    return 'チーム ' + (index + 1);
  }
  function startingTeams(eventId, event, snapshot) {
    if (snapshot && snapshot.teams) return MoriFutCupLeague.list(snapshot.teams).sort(function (a, b) { return Number(a.order) - Number(b.order); }).map(function (team, index) { return { id: 'team-' + String(index + 1).padStart(2, '0'), name: String(team.name || 'チーム ' + (index + 1)) }; });
    var roster = typeof pkCurrentTeams === 'function' ? pkCurrentTeams(eventId) : [];
    return roster.map(function (team, index) { return { id: 'team-' + String(index + 1).padStart(2, '0'), name: safeNameFromRoster(team, index) }; });
  }
  function selectedEvent() { return (events || {})[currentEventId] || null; }
  function renderRoster() {
    if (!content) return;
    readInputs();
    var event = selectedEvent();
    if (!event) { content.innerHTML = '<div class="adm-box">対象の大会を選択してください。</div>'; return; }
    var snapshot = currentPublished(currentEventId);
    var roster = typeof pkCurrentTeams === 'function' ? pkCurrentTeams(currentEventId) : [];
    var suggestedCount = snapshot ? Number(snapshot.teamCount) : Math.max(3, Math.min(5, roster.length || 3));
    var countSelect = document.getElementById('morifut-cup-team-count');
    var count = countSelect ? Number(countSelect.value) : suggestedCount;
    count = Math.max(3, Math.min(5, count || suggestedCount));
    if (!teamDraft.length) teamDraft = startingTeams(currentEventId, event, snapshot);
    while (teamDraft.length < count) teamDraft.push({ id: '', name: 'チーム ' + (teamDraft.length + 1) });
    teamDraft = teamDraft.slice(0, count);
    var namesHtml = teamDraft.map(function (team, index) {
      return '<label class="morifut-admin-team"><span>チーム ' + (index + 1) + '</span><input class="fi" maxlength="40" data-cup-team-name="' + index + '" value="' + esc(team.name || '') + '" placeholder="例：MORIFUT FC"></label>';
    }).join('');
    var sourceText = roster.length ? '予約・チーム分けから ' + roster.length + 'チームを取得しました。' : '予約・チーム分けからチームを取得できませんでした。チーム名を入力して登録してください。';
    var links = snapshot ? '<div class="morifut-admin-links"><a class="btn-s" target="_blank" rel="noopener" href="morifut-cup-live.html?event=' + encodeURIComponent(currentEventId) + '">公開結果ページ</a><a class="btn-p" target="_blank" rel="noopener" href="morifut-cup-control.html?event=' + encodeURIComponent(currentEventId) + '">運営スコア入力</a></div>' : '';
    content.innerHTML = '<div class="adm-box"><div class="adm-h" style="margin-top:0;">' + esc(event.name || '大会') + ' の大会設定</div>' +
      '<div class="adm-sub">' + esc([fmtDate(event.date), event.time, event.venue].filter(Boolean).join(' ・ ')) + '</div>' +
      '<div class="morifut-admin-rule"><b>大会方式</b>　3〜5チームの総当たり戦 ／ 勝ち3点・引き分け1点・負け0点 ／ 勝ち点 → 得失点差</div>' +
      '<div class="morifut-admin-source">' + esc(sourceText) + ' 表示名に参加者個人の氏名は使わず、公開してよいチーム名を設定してください。</div>' +
      '<label class="fl" for="morifut-cup-team-count">参加チーム数</label><select id="morifut-cup-team-count" class="fi" style="max-width:170px;" onchange="renderMoriFutCupRoster()">' + [3, 4, 5].map(function (value) { return '<option value="' + value + '"' + (value === count ? ' selected' : '') + '>' + value + 'チーム</option>'; }).join('') + '</select>' +
      '<div class="morifut-admin-roster">' + namesHtml + '</div>' +
      '<button class="btn-p" type="button" onclick="publishMoriFutCupTournament()"' + (busy ? ' disabled' : '') + '>' + (busy ? '公開中…' : snapshot ? 'チーム編成を更新（過去スコアをリセット）' : 'このチーム編成で大会を公開') + '</button>' +
      '<div class="fi-hint" style="margin-top:8px;">全チームの組合せを自動作成します。公開後の得点入力は別画面で行い、公開ページへ即時反映します。</div>' + links +
      '<div id="morifut-cup-admin-status" class="morifut-admin-status" role="status"></div></div>';
  }
  function render() {
    if (!select || !content || !window.MoriFutCupLeague) return;
    var choices = eventsForLeague().sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')) || String(a.time || '').localeCompare(String(b.time || '')); });
    var today = typeof todayStr === 'function' ? todayStr() : new Date().toISOString().slice(0, 10);
    var recommended = choices.find(function (event) { return String(event.date || '') >= today; }) || choices[choices.length - 1] || null;
    var previous = currentEventId || select.value;
    var validPrevious = choices.some(function (event) { return event.id === previous; });
    if (!validPrevious) previous = recommended ? recommended.id : '';
    select.innerHTML = choices.map(function (event) { return '<option value="' + esc(event.id) + '"' + (event.id === previous ? ' selected' : '') + '>' + esc([fmtDate(event.date), event.name].filter(Boolean).join(' ・ ')) + '</option>'; }).join('');
    if (!choices.length) { currentEventId = ''; content.innerHTML = '<div class="adm-box">ホームページで「大会」と表示される開催はありません。</div>'; return; }
    if (previous !== currentEventId) { currentEventId = previous; teamDraft = startingTeams(currentEventId, selectedEvent(), currentPublished(currentEventId)); }
    if (busy) return;
    renderRoster();
  }
  function changeEvent() { readInputs(); currentEventId = select.value || ''; teamDraft = startingTeams(currentEventId, selectedEvent(), currentPublished(currentEventId)); renderRoster(); }
  async function publish() {
    if (busy || !selectedEvent()) return;
    if (typeof isAdminUser !== 'function' || !isAdminUser(auth.currentUser)) { alert('運営アカウントでログインしてください。'); return; }
    readInputs();
    var count = Number((document.getElementById('morifut-cup-team-count') || {}).value || teamDraft.length);
    if (count < 3 || count > 5 || teamDraft.length !== count) { alert('参加チームは3〜5チームで設定してください。'); return; }
    var names = teamDraft.map(function (team) { return String(team.name || '').trim(); });
    if (names.some(function (name) { return !name || name.length > 40; })) { alert('すべてのチームに40文字以内の表示名を入力してください。'); return; }
    if (new Set(names.map(function (name) { return name.toLocaleLowerCase(); })).size !== names.length) { alert('同じチーム名が重複しています。'); return; }
    var existing = currentPublished(currentEventId);
    var prompt = existing ? 'チーム編成を更新し、現在の全試合スコアをリセットします。続けますか？' : 'このチーム編成で大会を公開します。続けますか？';
    if (!window.confirm(prompt)) return;
    busy = true;
    renderRoster();
    try {
      var snapshot = MoriFutCupLeague.buildSnapshot(selectedEvent() && Object.assign({ id: currentEventId }, selectedEvent()), names.map(function (name) { return { name: name }; }), existing);
      var updates = {};
      updates['morifutCupTournaments/' + currentEventId] = snapshot;
      updates['morifutCupScores/' + currentEventId] = null;
      await db.ref().update(updates);
      morifutCupTournamentsData[currentEventId] = snapshot;
      teamDraft = names.map(function (name) { return { name: name }; });
      busy = false;
      render();
      toast('大会のチーム編成を公開しました。試合状況とスコア入力ページを利用できます。');
    } catch (error) {
      console.error('MORIFUTCUP publish failed', error);
      busy = false;
      render();
      var status = document.getElementById('morifut-cup-admin-status');
      if (status) status.textContent = '公開できませんでした。最新のFirebase Database Rulesが適用されているか確認してください。';
      toast('大会を公開できませんでした。Firebase Database Rulesを確認してください。', true);
    }
  }
  window.renderMoriFutCupAdmin = render;
  window.renderMoriFutCupRoster = renderRoster;
  window.changeMoriFutCupEvent = changeEvent;
  window.publishMoriFutCupTournament = publish;
  window.openMoriFutCupAdmin = function (eventId) {
    if (typeof switchTab === 'function') switchTab('sec-morifut-cup');
    setTimeout(function () { if (select && eventId) { select.value = eventId; changeEvent(); } }, 0);
  };
  if (select) select.addEventListener('change', changeEvent);
})();
