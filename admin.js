// =============================================================
// MORIFUT 運営管理画面（admin.html）
// ログインは Firebase Authentication。データの読み書き権限は
// database.rules.json で「運営アカウントのみ」に制限しています。
// =============================================================
var auth=firebase.auth();
var events={},seats={},settings=Object.assign({},DEFAULT_SETTINGS),bookings={},privateContacts={},publicTournamentsData={},publicTournamentScoreInputs={},morifutCupTournamentsData={},gallery=[];
var editingId=null,showPast=false,listeners=[],venuePhotoData='',adminCheckinBusy={};
var SEEN_KEY='morifut_adm_seen';
var summaryEventsReady=false,summaryBookingsReady=false,attendanceSummaryTimer=null;

function navToPage(id){
  document.querySelectorAll('.pg').forEach(function(p){p.classList.remove('on');});
  document.getElementById(id).classList.add('on');
}
function isAdminUser(u){return !!u&&(u.email||'').toLowerCase()===ADMIN_EMAIL&&u.emailVerified;}
function showErr(msg){const e=document.getElementById('l-err');e.textContent=msg;e.style.display=msg?'block':'none';}

// ===== ログイン =====
function authErrMsg(e){
  const c=(e&&e.code)||'';
  if(c.indexOf('too-many-requests')>=0)return 'ログインの試行回数が多すぎます。しばらく待ってから再度お試しください';
  if(c.indexOf('unauthorized-domain')>=0)return 'このドメインはログインが許可されていません（SETUP.md の手順1-5を確認してください）';
  if(c.indexOf('operation-not-allowed')>=0)return 'FirebaseのGoogleログインが有効になっていません（SETUP.md の手順1-4を確認してください）';
  if(c.indexOf('popup-blocked')>=0)return 'ポップアップがブロックされました。Safariでこのページを開き、ポップアップを許可して再試行してください';
  if(c.indexOf('popup-closed')>=0||c.indexOf('cancelled-popup')>=0)return '';
  if(c.indexOf('web-storage-unsupported')>=0||c.indexOf('disallowed-useragent')>=0)return 'アプリ内ブラウザではGoogleログインできない場合があります。Safariでページを開いてお試しください';
  if(c.indexOf('network-request-failed')>=0)return '通信に失敗しました。通信状態を確認してもう一度お試しください';
  return 'ログインできませんでした（'+c+'）';
}
function loginGoogle(){
  showErr('');
  const p=new firebase.auth.GoogleAuthProvider();
  p.setCustomParameters({login_hint:ADMIN_EMAIL});
  auth.signInWithPopup(p).catch(function(e){showErr(authErrMsg(e));});
}
function logout(){auth.signOut();}
function sendVerify(){
  auth.currentUser.sendEmailVerification().then(function(){alert('確認メールを送信しました。メール内のリンクを開いたあと、「確認が終わった」を押してください。');}).catch(function(e){alert('送信できませんでした：'+e.code);});
}
async function recheckVerify(){
  const u=auth.currentUser;if(!u)return;
  await u.reload();await u.getIdToken(true);
  onUser(auth.currentUser);
}

auth.onAuthStateChanged(onUser);
async function onUser(u){
  detachAll();
  if(!u){
    document.getElementById('l-form').style.display='block';
    document.getElementById('l-noadmin').style.display='none';
    document.getElementById('l-desc').textContent='運営アカウントのGoogleでログインしてください';
    navToPage('adm-login');return;
  }
  if(!isAdminUser(u)){
    document.getElementById('l-form').style.display='none';
    const box=document.getElementById('l-noadmin');box.style.display='block';
    document.getElementById('l-desc').textContent='このアカウントには運営権限がありません';
    const em=(u.email||'').toLowerCase();
    if(em===ADMIN_EMAIL&&!u.emailVerified){
      box.innerHTML='<div class="warn-box"><strong>メールアドレスの確認が必要です。</strong><br>'+esc(u.email)+' に確認メールを送り、メール内のリンクを開いてください。</div>'+
        '<button class="btn-p" onclick="sendVerify()">確認メールを送る</button><button class="btn-s" style="margin-top:8px;" onclick="recheckVerify()">確認が終わった</button><button class="btn-s" style="margin-top:8px;" onclick="logout()">別のアカウントでログイン</button>';
    }else{
      box.innerHTML='<div class="warn-box">ログイン中：<strong>'+esc(u.email||'(メールなし)')+'</strong><br>運営として使えるのは '+esc(ADMIN_EMAIL)+' のみです。</div><button class="btn-s" onclick="logout()">別のアカウントでログイン</button>';
    }
    navToPage('adm-login');return;
  }
  try { await u.getIdToken(true); } catch (tokenError) { console.error('Admin token refresh failed', tokenError); }
  u=auth.currentUser||u;
  if(!isAdminUser(u)){
    document.getElementById('l-form').style.display='none';
    document.getElementById('l-noadmin').style.display='block';
    document.getElementById('l-desc').textContent='このアカウントには運営権限がありません';
    navToPage('adm-login');return;
  }
  navToPage('adm-panel');
  document.getElementById('acct-info').innerHTML=esc(u.email)+'<br>他の端末からも、このアカウントでログインすれば同じ内容を編集できます。';
  attachAll();
  if(new URLSearchParams(window.location.search).get('checkin')==='1'){window.location.replace('reception.html');return;}
}

// ===== データ受信 =====
function listen(path,cb){
  const r=db.ref(path);
  let serverEventsLoaded=false,realtimeEventsLoaded=false;
  const onValue=function(s){
    if(path==='events'){
      const value=s.val()||{},hasEvents=Object.keys(value).length>0;
      if(hasEvents)realtimeEventsLoaded=true;
      else if(serverEventsLoaded&&!realtimeEventsLoaded)return;
    }
    cb(s);
  };
  const fn=r.on('value',onValue,function(e){
    console.error(path,e);
    const code=(e&&e.code)||'UNKNOWN';
    if(path==='privateContacts'){
      setStatus('読み込みエラー：privateContacts（'+code+'）。運営ログインが '+ADMIN_EMAIL+' であることと、Firebaseに最新のDatabase Rulesが適用済みか確認してください。',true);
    }else setStatus('読み込みエラー：'+path+'（'+code+'／Database Rulesを確認）',true);
  });
  if(path==='events')r.once('value').then(function(s){const value=s.val()||{};serverEventsLoaded=Object.keys(value).length>0;if(!realtimeEventsLoaded)cb(s);}).catch(function(e){console.error('Initial events read failed',e);});
  listeners.push(function(){r.off('value',fn);});
}
function detachAll(){listeners.forEach(function(f){f();});listeners=[];summaryEventsReady=false;summaryBookingsReady=false;if(attendanceSummaryTimer){clearTimeout(attendanceSummaryTimer);attendanceSummaryTimer=null;}}
function setStatus(t,err){const s=document.getElementById('sync-status');s.textContent=t;s.style.color=err?'#fca5a5':'';}
function publishAttendanceSummary(){
  if(!summaryEventsReady||!summaryBookingsReady||!isAdminUser(auth.currentUser))return;
  if(attendanceSummaryTimer)clearTimeout(attendanceSummaryTimer);
  attendanceSummaryTimer=setTimeout(function(){
    const summary={},today=todayStr();
    Object.keys(events).forEach(function(id){const ev=events[id]||{};if(ev.date>=today)summary[id]={date:ev.date,name:ev.name||'開催',total:0,checkedIn:0};});
    Object.keys(bookings).forEach(function(pub){Object.keys(bookings[pub]||{}).forEach(function(sec){
      const b=bookings[pub][sec]||{},row=summary[b.evId];if(!row||isWaitlistBookingAdmin(b)||(b.evDate&&b.evDate!==row.date))return;
      const people=Array.isArray(b.people)?b.people.filter(Boolean):Object.keys(b.people||{}).map(function(k){return b.people[k];}).filter(Boolean),count=people.length||Number(b.cnt)||0;
      row.total+=count;if(b.checkedIn)row.checkedIn+=count;
    });});
    db.ref('attendanceSummary').set(summary).catch(function(e){console.error('Public attendance summary write failed',e);setStatus('受付人数の公開集計に失敗しました（Database rulesを確認）',true);});
  },250);
}
function attachAll(){
  summaryEventsReady=false;summaryBookingsReady=false;
  setStatus('リアルタイム同期中 — 変更はすぐ公開ページに反映されます');
  listen('events',function(s){events=s.val()||{};summaryEventsReady=true;publishAttendanceSummary();syncWaitlistCounts();if(!editingId)renderAdmEv();refreshBkFilter();renderAdmBk();syncScheduleExport();if(typeof renderPkTournament==='function')renderPkTournament();if(typeof renderMoriFutCupAdmin==='function')renderMoriFutCupAdmin();});
  listen('seats',function(s){seats=s.val()||{};renderAdmEv();});
  listen('settings',function(s){settings=Object.assign({},DEFAULT_SETTINGS,s.val()||{});renderSettings();});
  listen('bookings',function(s){bookings=s.val()||{};summaryBookingsReady=true;publishAttendanceSummary();syncWaitlistCounts();renderCupWaitlists();renderAdmBk();renderAlert();renderAdmEv();});
  listen('privateContacts',function(s){privateContacts=s.val()||{};renderCupWaitlists();renderAdmBk();});
  listen('teams',function(s){teamsData=s.val()||{};if(typeof renderPkTournament==='function')renderPkTournament();});
  listen('publicTournaments',function(s){publicTournamentsData=s.val()||{};if(typeof renderPkTournament==='function')renderPkTournament();});
  listen('publicTournamentScoreInputs',function(s){publicTournamentScoreInputs=s.val()||{};if(typeof renderPkTournament==='function')renderPkTournament();});
  listen('morifutCupTournaments',function(s){morifutCupTournamentsData=s.val()||{};if(typeof renderMoriFutCupAdmin==='function')renderMoriFutCupAdmin();});
  listen('gallery',function(s){gallery=objToList(s.val()).sort(function(a,b){return (b.date||'').localeCompare(a.date||'')||(b.ts||0)-(a.ts||0);});renderAdmGal();});
  checkLegacy();
}

function switchTab(secId){
  document.querySelectorAll('.adm-tab').forEach(function(t){t.classList.toggle('on',t.dataset.sec===secId);});
  document.querySelectorAll('.adm-sec').forEach(function(s){s.classList.toggle('on',s.id===secId);});
  if(secId==='sec-bk'){renderAdmBk();markSeen();}
  if(secId==='sec-pk'&&typeof renderPkTournament==='function')renderPkTournament();
  if(secId==='sec-morifut-cup'&&typeof renderMoriFutCupAdmin==='function'){
    renderMoriFutCupAdmin();
    db.ref('events').once('value').then(function(s){events=s.val()||{};renderMoriFutCupAdmin();}).catch(function(e){console.error('MORIFUTCUP events read failed',e);setStatus('大会開催を読み込めませんでした。通信状態とFirebaseの読取ルールを確認してください。',true);});
  }
}

// ===== イベント管理 =====
function evArr(){return objToList(events).sort(function(a,b){return (a.date+a.time).localeCompare(b.date+b.time);});}
function bookingsOf(evId){return bkList().filter(function(b){return b.evId===evId;});}
function isWaitlistBookingAdmin(b){return !!(b&&(b.cupWaitlist||b.waitlist));}
function withPrivateContact(pub,sec,b){const copy=Object.assign({},b||{}),contact=privateContacts[pub]&&privateContacts[pub][sec];if(contact&&contact.email)copy.email=contact.email;return copy;}
function syncWaitlistCounts(){
  if(!summaryEventsReady||!summaryBookingsReady||!isAdminUser(auth.currentUser))return;
  const counts={};Object.keys(bookings||{}).forEach(function(pub){Object.keys(bookings[pub]||{}).forEach(function(sec){const b=bookings[pub][sec];if(b&&isWaitlistBookingAdmin(b)&&b.evId)counts[b.evId]=(counts[b.evId]||0)+1;});});
  const updates={};Object.keys(events||{}).forEach(function(id){const current=events[id]||{},next=counts[id]||0;if(Number(current.waitlistCount||0)!==next)updates['events/'+id+'/waitlistCount']=next||null;});
  if(Object.keys(updates).length)db.ref().update(updates).catch(function(e){console.error('Waitlist count sync failed',e);setStatus('キャンセル待ち件数の公開に失敗しました',true);});
}
function isCupEvent(ev){return ev&&typeof ev.isCup==='boolean'?ev.isCup:String(ev&&ev.name||'').toUpperCase().replace(/[^A-Z0-9]/g,'').includes('MORIFUTCUP');}
function defaultCupIndividualTeamMin(name){return String(name||'').toUpperCase().replace(/[^A-Z0-9]/g,'').includes('MORIFUTCUP')?5:3;}
function cupIndividualTeamMin(ev){return Math.max(2,Math.min(30,Number(ev&&ev.cupMinPlayers)||Number(ev&&ev.cupIndividualTeamMin)||defaultCupIndividualTeamMin(ev&&ev.name)));}
function cupTeamCount(ev){const seatMap=seats[ev.id]||{},groupCount=Object.keys(seatMap).filter(function(pub){return Number(seatMap[pub])>=2;}).length,soloPubs=Object.keys(seatMap).filter(function(pub){return Number(seatMap[pub])===1;}),individualPubs=Array.isArray(ev.cupIndividualTeamPubs)?ev.cupIndividualTeamPubs.filter(function(pub){return Number(seatMap[pub])===1;}):[],min=cupIndividualTeamMin(ev),hasIndividualTeam=individualPubs.length?individualPubs.length>=min:soloPubs.length>=min;return groupCount+(hasIndividualTeam?1:0);}
function evBadges(ev){
  const pr=evPricing(ev,settings),d=evPricing({},settings);
  let h='';
  if(ev.date<todayStr())h+='<span class="badge-s past">終了</span>';
  else if(ev.closed)h+='<span class="badge-s closed">受付停止中</span>';
  if(pr.flatOn||pr.adult!==d.adult||pr.student!==d.student)h+='<span class="badge-s price">'+(pr.flatOn?'参加費一律':'料金変更')+'</span>';
  if(pr.discOn!==d.discOn||(pr.discOn&&(pr.discMin!==d.discMin||pr.discAmt!==d.discAmt)))h+='<span class="badge-s price">'+(pr.discOn?'割引変更':'割引なし')+'</span>';
  if(ev.schoolMode)h+='<span class="badge-s price">小学校モード</span>';
  return h;
}
function evCard(ev){
  const cap=getCap(ev),p=seatCount(seats,ev),pr=evPricing(ev,settings);
  const webCnt=bookingsOf(ev.id).reduce(function(s,b){return s+(Number(b.cnt)||0);},0);
  const id=esc(ev.id);
  const cup=isCupEvent(ev),minPlayers=Math.max(1,Number(ev.cupMinPlayers)||1),maxPlayers=Math.max(minPlayers,Number(ev.cupMaxPlayers)||10),individualMin=cupIndividualTeamMin(ev);
  const cupPrice=pr.flatOn?'参加費一律 '+yen(pr.flat)+' /人':'一般 '+yen(pr.adult)+' / 学生 '+yen(pr.student)+(pr.discOn?'  |  '+pr.discMin+'名〜'+yen(pr.discAmt)+'引':'  |  割引なし');
  const eventMeta=cup?(ev.cupIndividualOnly?'<b style="color:#0369a1;">個人参加のみ</b>　|　参加 '+p+'/'+cap+'名（Web '+webCnt+'名'+(Number(ev.extraP)?' + LINE等 '+Number(ev.extraP)+'名':'')+'）　|　キャンセル待ち '+Number(ev.waitlistCount||0)+'件　|　1〜10名で通常予約　|　'+cupPrice:'<b style="color:#b45309;">募集 '+cupTeamCount(ev)+(Number(ev.cupMaxTeams)?' / '+Number(ev.cupMaxTeams):'')+'チーム</b>　|　1チーム '+minPlayers+'〜'+maxPlayers+'名　|　個人参加 '+individualMin+'名以上で1チーム　|　キャンセル待ち '+Number(ev.waitlistCount||0)+'件　|　Web '+webCnt+'名　|　'+cupPrice):'参加 <b style="color:var(--navy);">'+p+'/'+cap+'名</b>（Web '+webCnt+'名'+(Number(ev.extraP)?' + LINE等 '+Number(ev.extraP)+'名':'')+'）　|　キャンセル待ち '+Number(ev.waitlistCount||0)+'件  |  一般'+yen(pr.adult)+' / 学生'+yen(pr.student)+(pr.discOn?'  |  '+pr.discMin+'名〜'+yen(pr.discAmt)+'引':'  |  割引なし');
  return '<div class="ev-adm-card"><div class="ev-adm-top" style="margin-bottom:0;flex-wrap:wrap;">'+
    '<div style="flex:1;min-width:220px;"><div class="ev-adm-nm">'+tLabel(ev.type)+' — '+esc(ev.name)+evBadges(ev)+'</div>'+
    '<div class="ev-adm-meta">'+fmtDate(ev.date)+' '+esc(ev.time)+'  |  '+esc(ev.venue)+'</div>'+
    '<div class="ev-adm-meta" style="margin-top:3px;">'+eventMeta+'</div></div>'+
    '<div class="ev-adm-btns" style="flex-wrap:wrap;">'+
      (cup&&/PK|PENALTY/i.test(String(ev.name||''))?'<button class="btn-ed" onclick="openPkTournament(\''+id+'\')">PKトーナメント</button>':'')+
      '<button class="btn-ed" onclick="openEvForm(\''+id+'\')">編集</button>'+
      '<button class="btn-ed" onclick="dupEv(\''+id+'\')">複製</button>'+
      '<button class="btn-mini" onclick="toggleClosed(\''+id+'\')">'+(ev.closed?'受付再開':'受付停止')+'</button>'+
      '<button class="btn-dl" onclick="delEv(\''+id+'\')">削除</button>'+
    '</div></div></div>';
}
function renderAdmEv(){
  if(editingId)return;
  const t=todayStr(),all=evArr();
  const up=all.filter(function(e){return e.date>=t;}),past=all.filter(function(e){return e.date<t;}).reverse();
  let h=up.length?up.map(evCard).join(''):'<div class="adm-box" style="text-align:center;color:var(--text3);font-size:13px;">今後のイベントはありません。「新しいイベントを追加」から作成してください。</div>';
  if(past.length){
    h+='<button class="btn-mini" style="margin:10px 0;" onclick="showPast=!showPast;renderAdmEv()">'+(showPast?'▲ 過去のイベントを閉じる':'▼ 過去のイベント（'+past.length+'件）')+'</button>';
    if(showPast)h+=past.map(evCard).join('');
  }
  document.getElementById('ev-adm-list').innerHTML=h;
}
var scheduleExportInitialized=false,scheduleExportTimer=null,scheduleExportToken=0,scheduleExportBlobs={list:null,calendar:null},scheduleExportUrls={list:'',calendar:''};
function scheduleMonthTitle(month,period){const p=String(month||'').split('-'),suffix=period==='all'?'':period==='second-half'?'後半':'前半';return (Number(p[1])||new Date().getMonth()+1)+'月'+suffix+'開催スケジュール';}
function scheduleMonthEvents(month,period){return evArr().filter(function(ev){if(String(ev.date||'').slice(0,7)!==month)return false;const day=Number(String(ev.date||'').slice(8,10));return period==='first-half'?day>=1&&day<=15:period==='second-half'?day>=16: true;});}
function scheduleEventKind(ev){return isCupEvent(ev)||/(大会|カップ|CUP|TOURNAMENT)/i.test(String(ev&&ev.name||''))?'cup':ev.type==='soccer'?'soccer':'futsal';}
function scheduleKindLabel(kind){return kind==='cup'?'大会':kind==='soccer'?'サッカー':'フットサル';}
function scheduleMonthLabel(month){const p=String(month||'').split('-');return (p[0]||'')+'年 '+(Number(p[1])||'')+'月';}
function scheduleDateParts(date){const p=String(date||'').split('-').map(Number),d=new Date(p[0],(p[1]||1)-1,p[2]||1);return{month:p[1]||1,day:p[2]||1,weekday:['日曜日','月曜日','火曜日','水曜日','木曜日','金曜日','土曜日'][d.getDay()]};}
function syncScheduleExport(){
  const month=document.getElementById('schedule-export-month'),period=document.getElementById('schedule-export-period'),title=document.getElementById('schedule-export-title');if(!month||!period||!title)return;
  if(!scheduleExportInitialized){
    let saved={};try{saved=JSON.parse(localStorage.getItem('morifut_schedule_export')||'{}')||{};}catch(e){}
    const upcoming=evArr().find(function(ev){return ev.date>=todayStr();});
    month.value=/^\d{4}-\d{2}$/.test(saved.month||'')?saved.month:(upcoming?upcoming.date.slice(0,7):todayStr().slice(0,7));
    period.value=['first-half','second-half','all'].indexOf(saved.period)>=0?saved.period:'first-half';title.value=String(saved.title||'').slice(0,36)||scheduleMonthTitle(month.value,period.value);scheduleExportInitialized=true;
  }
  scheduleExportSoon();
}
function scheduleExportSavePrefs(){const month=document.getElementById('schedule-export-month'),period=document.getElementById('schedule-export-period'),title=document.getElementById('schedule-export-title');if(!month||!period||!title)return;try{localStorage.setItem('morifut_schedule_export',JSON.stringify({month:month.value,period:period.value,title:title.value}));}catch(e){}}
function scheduleExportMonthChanged(){const month=document.getElementById('schedule-export-month'),period=document.getElementById('schedule-export-period'),title=document.getElementById('schedule-export-title');if(!month||!period||!title)return;title.value=scheduleMonthTitle(month.value,period.value);scheduleExportSavePrefs();scheduleExportSoon();}
function scheduleExportPeriodChanged(){const month=document.getElementById('schedule-export-month'),period=document.getElementById('schedule-export-period'),title=document.getElementById('schedule-export-title');if(!month||!period||!title)return;title.value=scheduleMonthTitle(month.value,period.value);scheduleExportSavePrefs();scheduleExportSoon();}
function scheduleExportTitleChanged(){scheduleExportSavePrefs();scheduleExportSoon();}
function setScheduleExportReady(ready){document.querySelectorAll('[data-schedule-export-save]').forEach(function(button){button.disabled=!ready;});}
function scheduleExportSoon(){scheduleExportToken++;setScheduleExportReady(false);clearTimeout(scheduleExportTimer);scheduleExportTimer=setTimeout(renderScheduleExport,250);}
function scheduleArtHeader(title){const titleClass=title.length>24?' compact':title.length>16?' long':'',safeTitle=esc(title).replace(/(\d{1,2}月)/,'<span class="schedule-art-title-month">$1</span>');return '<header class="schedule-art-head"><div class="schedule-art-title'+titleClass+'">'+safeTitle+'</div></header>';}
function scheduleArtLegend(){return '<div class="schedule-art-legend"><span><i style="background:#0967c8"></i>フットサル</span><span><i style="background:#0b913e"></i>サッカー</span><span><i style="background:#e98c12"></i>大会</span></div>';}
function renderScheduleListArt(month,title,list){
  const root=document.getElementById('schedule-art-list'),compact=list.length>7?' dense':'',micro=list.length>11?' micro':'';
  const rows=list.map(function(ev){const kind=scheduleEventKind(ev),d=scheduleDateParts(ev.date),day=String(d.month)+'月'+String(d.day)+'日',venue=ev.venue||'会場未設定',venueHtml='<div class="schedule-art-venue"><span class="schedule-art-pin" aria-hidden="true"></span><span>'+esc(venue)+'</span></div>',timeHtml=ev.time?'<div class="schedule-art-time">'+esc(ev.time)+'</div>':'';return '<article class="schedule-art-row '+kind+'"><div class="schedule-art-date"><b>'+esc(day)+'</b><small>'+esc(d.weekday)+'</small></div><div class="schedule-art-copy">'+venueHtml+timeHtml+'</div><div class="schedule-art-kind"><span class="schedule-art-ball" aria-hidden="true"></span><div class="schedule-art-kind-copy"><small>'+esc(scheduleKindLabel(kind))+'</small><b>'+esc(ev.name||'開催')+'</b></div></div></article>';}).join('');
  root.innerHTML=scheduleArtHeader(title)+scheduleArtLegend()+'<section class="schedule-art-list'+compact+micro+'">'+rows+'</section><footer class="schedule-art-foot"><span>開催内容は変更になる場合があります</span><strong>MORIFUT</strong></footer>';
}
function renderScheduleCalendarArt(month,title,list){
  const root=document.getElementById('schedule-art-calendar'),p=month.split('-'),year=Number(p[0]),mon=Number(p[1]),first=new Date(year,mon-1,1),lastDay=new Date(year,mon,0).getDate(),weeks=Math.ceil((first.getDay()+lastDay)/7),byDay={};
  list.forEach(function(ev){(byDay[ev.date]=byDay[ev.date]||[]).push(ev);});
  const wds=['日','月','火','水','木','金','土'];let cells='';
  const eventCard=function(ev){const kind=scheduleEventKind(ev),time=String(ev.time||'').trim(),venue=String(ev.venue||'').trim(),timeHtml=time?'<div class="calendar-art-event-time">'+esc(time)+'</div>':'',venueHtml=venue?'<div class="calendar-art-event-venue">'+esc(venue)+'</div>':'';return '<article class="calendar-art-event '+kind+'"><b class="calendar-art-event-name">'+esc(ev.name||'開催')+'</b><div class="calendar-art-event-info">'+(timeHtml+venueHtml||'<div class="calendar-art-event-venue">開催情報未設定</div>')+'</div></article>';};
  for(let i=0;i<weeks*7;i++){const offset=i-first.getDay()+1,d=new Date(year,mon-1,offset),ds=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),out=d.getMonth()!==mon-1,kindClass=d.getDay()===0?' sun':d.getDay()===6?' sat':'',evs=out?[]:(byDay[ds]||[]),eventClass=evs.length?' has-event has-'+scheduleEventKind(evs[0]):'',multi=evs.length>1?' multi':'',cards=evs.map(eventCard).join('');cells+='<div class="calendar-art-day'+(out?' out':'')+kindClass+eventClass+multi+'"><div class="calendar-art-day-num">'+d.getDate()+'</div><div class="calendar-art-events">'+cards+'</div></div>';}
  const weekClass=weeks>5?' six-weeks':'';
  root.innerHTML=scheduleArtHeader(title)+'<div class="calendar-art-shell"><div class="calendar-art-month-panel"><div class="calendar-art-wd">'+wds.map(function(w){return '<span>'+w+'</span>';}).join('')+'</div><section class="calendar-art-grid'+weekClass+'" style="grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:repeat('+weeks+',minmax(0,1fr));">'+cells+'</section></div></div>'+scheduleArtLegend()+'<footer class="schedule-art-foot"><span>開催内容は変更になる場合があります</span><strong>MORIFUT</strong></footer>';
}
async function renderScheduleExport(){
  const month=document.getElementById('schedule-export-month'),titleBox=document.getElementById('schedule-export-title'),status=document.getElementById('schedule-export-status'),previews=document.getElementById('schedule-export-previews');if(!month||!titleBox||!status||!previews)return;
  const ym=month.value,period=document.getElementById('schedule-export-period').value,title=titleBox.value.trim()||scheduleMonthTitle(ym,period),list=scheduleMonthEvents(ym,period),token=++scheduleExportToken;
  scheduleExportSavePrefs();
  if(!ym){previews.style.display='none';scheduleExportBlobs={list:null,calendar:null};status.textContent='対象月を選択してください。';return;}
  if(!list.length){previews.style.display='none';scheduleExportBlobs={list:null,calendar:null};status.textContent=scheduleMonthLabel(ym)+'の選択した範囲に開催はありません。先にイベントを登録してください。';return;}
  renderScheduleListArt(ym,title,list);renderScheduleCalendarArt(ym,title,list);status.textContent=scheduleMonthLabel(ym)+'の開催 '+list.length+'件を画像プレビューに反映しています…';
  if(!window.htmlToImage||!window.htmlToImage.toBlob){previews.style.display='none';scheduleExportBlobs={list:null,calendar:null};status.textContent='画像変換ライブラリを読み込めませんでした。通信を確認して再読み込みしてください。';return;}
  try{
    if(document.fonts&&document.fonts.ready)await document.fonts.ready;
    const options={pixelRatio:2,cacheBust:true,backgroundColor:'#e8f1ff'};
    const outputs=await Promise.all([window.htmlToImage.toBlob(document.getElementById('schedule-art-list'),options),window.htmlToImage.toBlob(document.getElementById('schedule-art-calendar'),options)]);
    if(token!==scheduleExportToken)return;
    scheduleExportBlobs={list:outputs[0],calendar:outputs[1]};
    ['list','calendar'].forEach(function(key){if(scheduleExportUrls[key])URL.revokeObjectURL(scheduleExportUrls[key]);scheduleExportUrls[key]=URL.createObjectURL(scheduleExportBlobs[key]);document.getElementById(key==='list'?'schedule-export-list-img':'schedule-export-calendar-img').src=scheduleExportUrls[key];});
    previews.style.display='grid';status.textContent=scheduleMonthLabel(ym)+'の開催 '+list.length+'件を反映しました。タイトルを変更すると両方の画像に反映されます。';setScheduleExportReady(true);
  }catch(e){console.error('Schedule image rendering failed',e);if(token===scheduleExportToken){previews.style.display='none';scheduleExportBlobs={list:null,calendar:null};status.textContent='画像を作成できませんでした。画面を再読み込みしてもう一度お試しください。';}}
}
async function downloadScheduleExport(kind){
  const isCalendar=kind==='calendar',blob=scheduleExportBlobs[kind],title=document.getElementById('schedule-export-title').value.trim()||scheduleMonthTitle(document.getElementById('schedule-export-month').value,document.getElementById('schedule-export-period').value);if(!blob){toast('画像の作成が終わるまでお待ちください',true);return;}
  const safeTitle=title.replace(/[\\/:*?"<>|]/g,'_').slice(0,48),fileName=safeTitle+'_'+(isCalendar?'カレンダー':'スケジュール')+'.png';
  let file=null;try{if(typeof File==='function')file=new File([blob],fileName,{type:'image/png'});if(file&&navigator.canShare&&navigator.canShare({files:[file]})&&navigator.share){await navigator.share({files:[file],title:title});return;}}catch(e){if(e&&e.name==='AbortError')return;console.warn('Image share unavailable; falling back to download',e);}
  try{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fileName;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},1500);toast('PNG画像を保存しました');}
  catch(e){console.error(e);toast('画像を保存できませんでした。もう一度お試しください',true);}
}
function val(id){return document.getElementById(id).value;}
function setVal(id,v){document.getElementById(id).value=(v==null?'':v);}
var cupPhotoData='',cupIndividualMinTouched=false;
function setDefaultCupIndividualMin(){if(cupIndividualMinTouched)return;setVal('f-cupIndividualTeamMin',defaultCupIndividualTeamMin(val('f-name')));}
function onCupNameInput(){setDefaultCupIndividualMin();}
function toggleCupFields(){const on=document.getElementById('f-isCup').checked,individualOnly=on&&document.getElementById('f-cupIndividualOnly').checked;setDefaultCupIndividualMin();document.getElementById('cup-fields').style.display=on?'block':'none';document.getElementById('f-cap-row').style.display=on&&!individualOnly?'none':'';document.getElementById('f-extra-row').style.display=on&&!individualOnly?'none':'';['f-cup-max-teams-row','f-cup-team-limits','f-cup-individual-min-row','f-cup-team-hint'].forEach(function(id){const el=document.getElementById(id);if(el)el.style.display=individualOnly?'none':'';});document.getElementById('f-cup-price-fields').style.display=on?'block':'none';toggleCupPriceMode();}
function toggleCupPriceMode(){const on=document.getElementById('f-isCup').checked,flat=on&&val('f-cupPriceMode')==='flat';document.getElementById('f-variable-price-fields').style.display=flat?'none':'block';document.getElementById('f-cup-flat-fee-wrap').style.display=flat?'block':'none';}
function renderCupPhotoPreview(){const box=document.getElementById('f-cupPhotoPreview');if(box)box.innerHTML=cupPhotoData?'<div class="venue-admin-preview"><img src="'+esc(cupPhotoData)+'" alt="大会画像プレビュー"><button type="button" class="btn-mini" onclick="clearCupPhoto()">画像を削除</button></div>':'<div class="fi-hint">大会画像は未登録です。</div>';}
async function setCupPhoto(file){if(!file)return;if(!file.type||file.type.indexOf('image/')!==0){alert('画像ファイルを選択してください');return;}if(file.size>15*1024*1024){alert('15MB以下の画像を選んでください');return;}const prev=cupPhotoData;try{const img=await loadImg(file);cupPhotoData=resize(img,1280,.68);if(cupPhotoData.length>850000)cupPhotoData=resize(img,960,.58);if(cupPhotoData.length>850000){cupPhotoData='';throw new Error('画像が大きすぎます。別の画像を選んでください');}renderCupPhotoPreview();}catch(e){cupPhotoData=prev;renderCupPhotoPreview();alert(e.message||'画像を読み込めませんでした');}}
function clearCupPhoto(){cupPhotoData='';const input=document.getElementById('f-cupPhotoFile');if(input)input.value='';renderCupPhotoPreview();}
function renderVenuePhotoPreview(){
  const box=document.getElementById('f-venuePhotoPreview');if(!box)return;
  box.innerHTML=venuePhotoData?'<div class="venue-admin-preview"><img src="'+esc(venuePhotoData)+'" alt="会場写真プレビュー"><button type="button" class="btn-mini" onclick="clearVenuePhoto()">写真を削除</button></div>':'<div class="fi-hint">現在、写真は登録されていません。</div>';
}
async function setVenuePhoto(file){
  if(!file)return;
  if(!file.type||file.type.indexOf('image/')!==0){alert('画像ファイルを選択してください');return;}
  if(file.size>15*1024*1024){alert('15MB以下の画像を選んでください');return;}
  const previousPhoto=venuePhotoData;
  try{
    const img=await loadImg(file);venuePhotoData=resize(img,1280,.68);
    if(venuePhotoData.length>850000)venuePhotoData=resize(img,960,.58);
    if(venuePhotoData.length>850000){venuePhotoData='';throw new Error('画像が大きすぎます。別の画像を選んでください');}
    renderVenuePhotoPreview();
  }catch(e){venuePhotoData=previousPhoto;renderVenuePhotoPreview();console.error(e);alert(e.message||'画像を読み込めませんでした');}
}
function clearVenuePhoto(){venuePhotoData='';const input=document.getElementById('f-venuePhotoFile');if(input)input.value='';renderVenuePhotoPreview();}
function syncDiscInputs(){
  const on=document.getElementById('f-discOn').checked;
  document.getElementById('f-disc-wrap').style.opacity=on?1:.45;
  ['f-discMin','f-discAmt'].forEach(function(k){document.getElementById(k).disabled=!on;});
}
function fillDefaultPrice(){
  const d=evPricing({},settings);
  setVal('f-adult',d.adult);setVal('f-student',d.student);
  document.getElementById('f-discOn').checked=d.discOn;setVal('f-discMin',d.discMin);setVal('f-discAmt',d.discAmt);
  syncDiscInputs();
}
function onTypeChange(){if(!editingId||!val('f-cap'))setVal('f-cap',CAP[val('f-type')]);}
function toggleSchoolMode(){const enabled=!!document.getElementById('f-schoolMode').checked,wrap=document.getElementById('f-school-map-query-wrap');if(wrap)wrap.style.display=enabled?'block':'none';}
function openEvForm(id,copyFrom){
  editingId=id||null;
  cupIndividualMinTouched=false;
  const src=id?Object.assign({id:id},events[id]):(copyFrom?Object.assign({},events[copyFrom]):null);
  document.getElementById('ev-form-ttl').textContent=id?'イベント情報を編集':copyFrom?'イベントを複製して作成':'新規イベント作成';
  document.getElementById('ev-save-btn').textContent=id?'保存する':'作成する';
  venuePhotoData=src?(src.venuePhoto||''):'';cupPhotoData=src?(src.cupPhoto||''):'';document.getElementById('f-schoolMode').checked=!!(src&&src.schoolMode);setVal('f-schoolMapQuery',src&&src.schoolMapQuery||'');toggleSchoolMode();document.getElementById('f-isCup').checked=!!(src&&isCupEvent(src));document.getElementById('f-cupIndividualOnly').checked=!!(src&&src.cupIndividualOnly);setVal('f-cupDetail',src&&src.cupDetail||'');setVal('f-cupMaxTeams',src&&src.cupMaxTeams||'');setVal('f-cupMinPlayers',src&&src.cupMinPlayers||1);setVal('f-cupMaxPlayers',src&&src.cupMaxPlayers||10);setVal('f-cupFlatFee',src&&src.cupFlatFee!=null?src.cupFlatFee:1000);document.getElementById('f-cupPriceMode').value=src&&src.cupFlatFeeOn?'flat':'by-status';toggleCupFields();const cupInput=document.getElementById('f-cupPhotoFile');if(cupInput)cupInput.value='';renderCupPhotoPreview();
  const photoInput=document.getElementById('f-venuePhotoFile');if(photoInput)photoInput.value='';renderVenuePhotoPreview();
  if(src){
    const pr=evPricing(src,settings);
    setVal('f-name',src.name);setVal('f-cupIndividualTeamMin',src.cupIndividualTeamMin||defaultCupIndividualTeamMin(src.name));setVal('f-type',src.type||'futsal');setVal('f-date',copyFrom?'':src.date);setVal('f-time',src.time);setVal('f-venue',src.venue);setVal('f-venueCost',copyFrom?0:(src.venueCost||0));
    setVal('f-cap',getCap(src));setVal('f-extra',copyFrom?0:(src.extraP||0));
    setVal('f-adult',pr.adult);setVal('f-student',pr.student);document.getElementById('f-discOn').checked=pr.discOn;setVal('f-discMin',pr.discMin);setVal('f-discAmt',pr.discAmt);
    setVal('f-detail',src.detail);setVal('f-map',src.mapUrl);document.getElementById('f-closed').checked=copyFrom?false:!!src.closed;
  }else{
    ['f-name','f-date','f-time','f-venue','f-detail','f-map','f-schoolMapQuery'].forEach(function(k){setVal(k,'');});document.getElementById('f-schoolMode').checked=false;toggleSchoolMode();setVal('f-cupIndividualTeamMin',3);
    setVal('f-type','futsal');setVal('f-cap',CAP.futsal);setVal('f-extra',0);setVal('f-venueCost',0);document.getElementById('f-closed').checked=false;
    fillDefaultPrice();
  }
  syncDiscInputs();
  document.getElementById('ev-form').classList.add('open');
  document.getElementById('ev-add-trig').style.display='none';
  document.getElementById('ev-form').scrollIntoView({behavior:'smooth',block:'start'});
  if(copyFrom)setTimeout(function(){document.getElementById('f-date').focus();},400);
}
function closeEvForm(){
  editingId=null;
  document.getElementById('ev-form').classList.remove('open');
  document.getElementById('ev-add-trig').style.display='block';
  renderAdmEv();
}
function dupEv(id){openEvForm(null,id);}
function num(id,def){const v=val(id);return v===''?def:Number(v);}
async function saveEvForm(){
  const name=val('f-name').trim(),date=val('f-date'),time=val('f-time').trim(),venue=val('f-venue').trim();
  if(!name||!date||!time||!venue){alert('イベント名・日付・時間・会場は必須です');return;}
  const isCup=document.getElementById('f-isCup').checked,cupMinPlayers=Math.max(1,Math.min(30,num('f-cupMinPlayers',1))),cupMaxPlayers=Math.max(1,Math.min(30,num('f-cupMaxPlayers',10))),cupIndividualMin=Math.max(2,Math.min(30,num('f-cupIndividualTeamMin',defaultCupIndividualTeamMin(name))));
  const cupIndividualOnly=isCup&&document.getElementById('f-cupIndividualOnly').checked;
  if(isCup&&!cupIndividualOnly&&cupMinPlayers>cupMaxPlayers){alert('1チームの最少人数は最多人数以下にしてください');return;}
  if(isCup&&!cupIndividualOnly&&cupIndividualMin>cupMaxPlayers){alert('個人参加チームの成立人数は、1チームの最多人数以下にしてください');return;}
  const mapUrl=val('f-map').trim();
  if(mapUrl&&!safeUrl(mapUrl)){alert('地図のURLは https:// から始まるものを入力してください');return;}
  const d=evPricing({},settings);
  const ev={
    name:name,type:val('f-type'),date:date,time:time,venue:venue,
    cap:Math.max(1,num('f-cap',CAP[val('f-type')])),extraP:Math.max(0,num('f-extra',0)),venueCost:Math.max(0,num('f-venueCost',0)),
    priceAdult:Math.max(0,num('f-adult',d.adult)),priceStudent:Math.max(0,num('f-student',d.student)),
    discOn:document.getElementById('f-discOn').checked,discMin:Math.max(2,num('f-discMin',d.discMin)),discAmt:Math.max(0,num('f-discAmt',d.discAmt)),
    detail:val('f-detail').trim(),mapUrl:mapUrl,schoolMode:document.getElementById('f-schoolMode').checked,schoolMapQuery:val('f-schoolMapQuery').trim().slice(0,200),closed:document.getElementById('f-closed').checked,isCup:isCup,cupIndividualOnly:cupIndividualOnly,cupPhoto:cupPhotoData,cupDetail:val('f-cupDetail').trim().slice(0,1500),cupMaxTeams:Math.max(0,Math.min(64,num('f-cupMaxTeams',0))),cupMinPlayers:cupMinPlayers,cupMaxPlayers:cupMaxPlayers,cupIndividualTeamMin:cupIndividualMin,cupFlatFeeOn:isCup&&val('f-cupPriceMode')==='flat',cupFlatFee:Math.max(0,num('f-cupFlatFee',d.adult)),
    cancelBefore:dayStartJST(date),venuePhoto:venuePhotoData,updatedAt:Date.now()
  };
  try{
    if(editingId){
      const old=events[editingId]||{};
      ev.createdAt=old.createdAt||Date.now();
      ev.cupIndividualTeamPubs=ev.isCup&&Array.isArray(old.cupIndividualTeamPubs)?old.cupIndividualTeamPubs:[];
      await db.ref('events/'+editingId).set(ev);
      const n=bookingsOf(editingId).length;
      toast('イベントを更新しました'+(n&&old.date!==date?'（予約済み'+n+'件の日付表示は予約時のままです）':''));
    }else{
      ev.createdAt=Date.now();
      await db.ref('events').push(ev);
      toast('イベントを作成しました');
    }
    closeEvForm();
  }catch(e){console.error(e);toast('保存できませんでした：'+e.message,true);}
}
async function toggleClosed(id){
  try{await db.ref('events/'+id+'/closed').set(!events[id].closed);toast(events[id].closed?'受付を停止しました':'受付を再開しました');}
  catch(e){toast('変更できませんでした',true);}
}
async function delEv(id){
  const ev=events[id];if(!ev)return;
  const n=bookingsOf(id).length;
  if(!confirm('「'+ev.name+'（'+fmtDate(ev.date)+'）」を削除しますか？'+(n?'\n\nこのイベントにはWeb予約が'+n+'件あります。予約データは「予約一覧」に残ります。':'')))return;
  const up={};up['events/'+id]=null;up['seats/'+id]=null;
  try{await db.ref().update(up);toast('削除しました');}catch(e){toast('削除できませんでした',true);}
}

// ===== 予約一覧 =====
function bkList(){
  const l=[];
  Object.keys(bookings||{}).forEach(function(pub){
    const o=bookings[pub]||{};
    Object.keys(o).forEach(function(sec){const b=o[sec];if(b&&typeof b==='object'&&!isWaitlistBookingAdmin(b))l.push(Object.assign({pub:pub,sec:sec,resvNo:'MF-'+pub+'-'+sec,people:objToList(b.people)},withPrivateContact(pub,sec,b),{people:objToList(b.people)}));});
  });
  return l.sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0);});
}
function cupWaitlistRecords(){const list=[];Object.keys(bookings||{}).forEach(function(pub){const group=bookings[pub]||{};Object.keys(group).forEach(function(sec){const b=group[sec];if(b&&isWaitlistBookingAdmin(b))list.push(Object.assign({pub:pub,sec:sec,resvNo:'MF-'+pub+'-'+sec,people:objToList(b.people)},withPrivateContact(pub,sec,b),{people:objToList(b.people)}));});});return list.sort(function(a,b){return(a.createdAt||0)-(b.createdAt||0);});}
function renderCupWaitlists(){const area=document.getElementById('cup-waitlist-area');if(!area)return;const list=cupWaitlistRecords();area.innerHTML='<div class="adm-box" style="margin-bottom:14px;border-color:#f59e0b;"><div class="adm-h" style="margin-top:0;">キャンセル待ち一覧 <span style="font-size:12px;color:#b45309;">'+list.length+'件</span></div><p class="fi-hint">キャンセル待ちは参加確定予約ではなく、定員・売上・受付には含まれません。空きが出た場合は受付番号順にご連絡ください。</p>'+(list.length?list.map(function(b){const names=b.people.map(function(p){return p.name||'（氏名なし）';}).join('、');const d=b.createdAt?new Date(b.createdAt):null;const when=d?d.toLocaleString('ja-JP'):'';return '<div style="background:#fffaf0;border:1px solid #fde68a;border-radius:8px;padding:12px;margin:8px 0;"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><b>'+esc(b.evName)+'</b><span>'+fmtDate(b.evDate)+' '+esc(b.evTime)+'</span><span style="font-size:12px;color:var(--text3);">受付 '+esc(when)+'</span></div><div style="margin-top:6px;"><b>受付番号：</b>'+esc(b.resvNo)+'　'+(b.cupTeamName?'<b>チーム名：</b>'+esc(b.cupTeamName)+'　':'')+'<b>人数：</b>'+Number(b.cnt||0)+'名</div><div style="margin-top:4px;">参加者：'+esc(names)+'</div>'+(b.email?'<div style="margin-top:3px;">メール：<a href="mailto:'+esc(b.email)+'">'+esc(b.email)+'</a></div>':'')+(b.lineId?'<div style="margin-top:3px;">LINE：'+esc(b.lineId)+'</div>':'')+(b.igId?'<div style="margin-top:3px;">Instagram：@'+esc(b.igId)+'</div>':'')+(b.note?'<div style="margin-top:3px;white-space:pre-wrap;">備考：'+esc(b.note)+'</div>':'')+'<button class="btn-dl" style="margin-top:8px;" onclick="adminRemoveCupWaitlist(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\')">待機リストから削除</button></div>';}).join(''):'<div class="fi-hint">現在、キャンセル待ちはありません。</div>')+'</div>';}
async function adminRemoveCupWaitlist(pub,sec){const b=bookings[pub]&&bookings[pub][sec];if(!b||!isWaitlistBookingAdmin(b))return;if(!confirm('キャンセル待ち受付番号 MF-'+pub+'-'+sec+' を待機リストから削除しますか？'))return;try{const updates={};updates['bookings/'+pub+'/'+sec]=null;if(b.emailOnFile)updates['privateContacts/'+pub+'/'+sec]=null;await db.ref().update(updates);toast('キャンセル待ちを削除しました');}catch(e){toast('削除できませんでした：'+(e.message||''),true);}}
function getSeen(){try{return Number(localStorage.getItem(SEEN_KEY))||0;}catch(e){return 0;}}
function markSeen(){try{localStorage.setItem(SEEN_KEY,String(Date.now()));}catch(e){}renderAlert();}
function renderAlert(){
  const seen=getSeen(),nb=bkList().filter(function(b){return (b.createdAt||0)>seen;});
  const badge=document.getElementById('notif-n'),area=document.getElementById('alert-area');
  const onBk=document.getElementById('sec-bk').classList.contains('on');
  if(nb.length&&!onBk){
    badge.textContent=nb.length;badge.style.display='inline-flex';
    area.innerHTML='<div class="alert-row"><div class="alert-dot"></div><div><h4>新しい予約が'+nb.length+'件入っています</h4><p>'+nb.slice(-8).map(function(b){return esc((b.people[0]||{}).name||'')+(b.cnt>1?' 他'+(b.cnt-1)+'名':'')+'（'+esc(b.evName)+' '+fmtDate(b.evDate)+'）';}).join('、')+'</p></div></div>';
  }else{badge.style.display='none';area.innerHTML='';}
}
function refreshBkFilter(){
  const sel=document.getElementById('bk-filter'),cur=sel.value||'upcoming';
  const evs=evArr();
  let h='<option value="upcoming">今後の開催の予約</option><option value="all">すべての予約</option>';
  h+=evs.slice().reverse().map(function(e){return '<option value="'+esc(e.id)+'">'+fmtDate(e.date)+' '+esc(e.name)+'</option>';}).join('');
  sel.innerHTML=h;
  sel.value=Array.prototype.some.call(sel.options,function(o){return o.value===cur;})?cur:'upcoming';
}
function filteredBk(){
  const f=document.getElementById('bk-filter').value||'upcoming',t=todayStr();
  const q=(document.getElementById('bk-search')&&document.getElementById('bk-search').value||'').trim().toLowerCase();
  return bkList().filter(function(b){
    const eventMatch=f==='all'||(f==='upcoming'?(b.evDate||'')>=t:b.evId===f);
    const nameMatch=!q||b.people.some(function(p){return String(p.name||'').toLowerCase().indexOf(q)>=0;});
    return eventMatch&&nameMatch;
  });
}
function renderMonthlyProfit(){
  const input=document.getElementById('profit-month');if(!input)return;
  if(!input.value){const n=new Date();input.value=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0');}
  const month=input.value,all=bkList();
  const rev=all.filter(function(b){return (b.evDate||'').slice(0,7)===month;}).reduce(function(sum,b){return sum+(Number(b.total)||0);},0);
  const monthEvents=Object.keys(events).map(function(k){return Object.assign({id:k},events[k]);}).filter(function(e){return (e.date||'').slice(0,7)===month;}).sort(function(a,b){return (a.date||'').localeCompare(b.date||'');});
  const cost=monthEvents.reduce(function(sum,e){return sum+(Number(e.venueCost)||0);},0);
  const result=document.getElementById('monthly-profit-result');if(result)result.textContent='売上 '+yen(rev)+' − 会場費 '+yen(cost)+' ＝ 利益 '+yen(rev-cost);
  const area=document.getElementById('monthly-profit-breakdown');if(area)area.innerHTML=monthEvents.length?monthEvents.map(function(e){
    const bs=all.filter(function(b){return b.evId===e.id&&(b.evDate||'')===e.date;});
    const sales=bs.reduce(function(sum,b){return sum+(Number(b.total)||0);},0),expense=Number(e.venueCost)||0;
    return '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;background:#fff;border:1px solid var(--border);border-radius:8px;padding:10px 12px;"><div><b>'+esc(e.name)+'</b><span style="color:var(--text3);font-size:12px;margin-left:8px;">'+fmtDate(e.date)+'</span></div><div style="font-size:12px;text-align:right;">売上 '+yen(sales)+' − 会場費 '+yen(expense)+' ＝ <b style="color:'+(sales-expense<0?'#dc2626':'var(--mid)')+';">'+yen(sales-expense)+'</b></div></div>';
  }).join(''):'<div class="fi-hint">選択した月の開催はありません。</div>';
}
async function adminSetPersonFee(pub,sec,index,current){
  const raw=prompt('この参加者の参加費を入力してください（0円も設定できます）',String(Number(current)||0));
  if(raw===null)return;const fee=Number(raw);
  if(!Number.isFinite(fee)||fee<0){alert('0円以上の金額を入力してください');return;}
  const b=bookings[pub]&&bookings[pub][sec];if(!b)return;
  const people=(b.people||[]).map(function(p){return Object.assign({},p);});if(!people[index])return;
  people[index].fee=Math.round(fee);const sub=people.reduce(function(a,p){return a+(Number(p.fee)||0);},0);
  const disc=Math.min(Number(b.disc)||0,sub);const total=Math.max(0,sub-disc);
  try{await db.ref('bookings/'+pub+'/'+sec).update({people:people,sub:sub,disc:disc,total:total});toast('個人参加費を更新しました');renderAdmBk();}
  catch(e){console.error(e);alert('参加費を保存できませんでした。通信状態をご確認ください。');}
}
async function adminAddPerson(pub,sec){
  const initial=bookings[pub]&&bookings[pub][sec];if(!initial)return;
  if(isWaitlistBookingAdmin(initial)){toast('キャンセル待ち予約には参加者を追加できません',true);return;}
  if(initial.checkedIn){toast('受付済み予約には追加できません。受付記録との不整合を防ぐための制限です',true);return;}
  const nameRaw=prompt('追加する参加者のお名前（フルネーム）');if(nameRaw===null)return;
  const name=nameRaw.trim();if(!name||name.length>40){alert('お名前を1〜40文字で入力してください');return;}
  const genderRaw=prompt('性別を入力してください（男性／女性）','男性');if(genderRaw===null)return;
  const gender=genderRaw.trim();if(['男性','女性'].indexOf(gender)<0){alert('性別は「男性」または「女性」で入力してください');return;}
  const statusRaw=prompt('区分を入力してください（社会人／学生）','社会人');if(statusRaw===null)return;
  const status=statusRaw.trim();if(['社会人','学生'].indexOf(status)<0){alert('区分は「社会人」または「学生」で入力してください');return;}
  const areaRaw=prompt('居住地を入力してください（盛岡市内／盛岡市外）','盛岡市内');if(areaRaw===null)return;
  const area=areaRaw.trim();if(['盛岡市内','盛岡市外'].indexOf(area)<0){alert('居住地は「盛岡市内」または「盛岡市外」で入力してください');return;}
  const rankRaw=prompt('ランクを1〜5で入力してください（1：エントリー〜5：エリート）','3');if(rankRaw===null)return;
  const rank=Number(rankRaw);if(!Number.isInteger(rank)||rank<1||rank>5){alert('ランクは1〜5の整数で入力してください');return;}
  if(!confirm('参加者「'+name+'」を予約番号 MF-'+pub+'-'+sec+' に追加しますか？\n参加費は通常の料金設定から計算します。'))return;
  try{
    const bookingRef=db.ref('bookings/'+pub+'/'+sec),snap=await bookingRef.once('value'),latest=snap.val();
    if(!latest||isWaitlistBookingAdmin(latest))throw new Error('予約内容が変更されたか、予約が見つかりません');
    if(latest.checkedIn)throw new Error('この予約は受付済みです。受付済み予約には追加できません');
    const raw=latest.people||{},people=(Array.isArray(raw)?raw.filter(Boolean):Object.keys(raw).sort(function(a,b){return Number(a)-Number(b);}).map(function(k){return raw[k];}).filter(Boolean)).map(function(p){return Object.assign({},p);});
    if(people.length!==objToList(initial.people).length)throw new Error('予約内容が更新されています。画面を更新して再度お試しください');
    const ev=events[latest.evId]||{},cup=isCupEvent(ev),individualOnly=cup&&!!ev.cupIndividualOnly,entry=latest.cupEntryType||'';
    const seatSnap=await db.ref('seats/'+latest.evId).once('value'),seatMap=seatSnap.val()||{},currentSeat=Number(seatMap[pub])||Number(latest.cnt)||people.length;
    if(cup&&!individualOnly){
      const maxPlayers=Math.max(1,Number(ev.cupMaxPlayers)||10);
      if(people.length+1>maxPlayers)throw new Error('参加者の最多人数（'+maxPlayers+'名）を超えるため追加できません');
    }else{
      const cap=getCap(ev),seatState={};seatState[latest.evId]=seatMap;const used=seatCount(seatState,ev);
      if(used+1>cap)throw new Error('開催定員に空きがありません（'+used+' / '+cap+'名）');
    }
    const pr=evPricing(ev,settings),newPerson={name:name,gender:gender,status:status,area:area,rank:rank,fee:feeFor(pr,status)};
    people.push(newPerson);
    const sub=people.reduce(function(sum,p){return sum+(Number(p.fee)||0);},0),disc=pr.discOn&&people.length>=pr.discMin?Math.min(pr.discAmt,sub):0,total=Math.max(0,sub-disc);
    const updates={};updates['bookings/'+pub+'/'+sec+'/people']=people;updates['bookings/'+pub+'/'+sec+'/cnt']=people.length;updates['bookings/'+pub+'/'+sec+'/sub']=sub;updates['bookings/'+pub+'/'+sec+'/disc']=disc;updates['bookings/'+pub+'/'+sec+'/total']=total;
    updates['seats/'+latest.evId+'/'+pub]=currentSeat+1;
    await db.ref().update(updates);toast('参加者を1人追加しました（参加費 '+yen(newPerson.fee)+'、予約合計 '+yen(total)+'）');
  }catch(e){console.error(e);toast('参加者を追加できませんでした：'+(e.message||'通信状態をご確認ください'),true);}
}
function contactHTML(b){
  const l=[];
  if(b.email)l.push('<div class="contact-line"><b>メール</b><a href="mailto:'+esc(b.email)+'" style="color:var(--mid);">'+esc(b.email)+'</a></div>');
  if(b.lineId)l.push('<div class="contact-line"><b>LINE ID</b>'+esc(b.lineId)+'</div>');
  if(b.igId)l.push('<div class="contact-line"><b>Instagram</b><a href="https://www.instagram.com/'+encodeURIComponent(b.igId)+'/" target="_blank" rel="noopener" style="color:var(--mid);">@'+esc(b.igId)+'</a></div>');
  return l.length?'<div style="background:#fff;border:1px solid var(--border);border-radius:6px;padding:8px 12px;margin-top:4px;">'+l.join('')+'</div>':'';
}
async function makeReceptionQrBlob(code){
  if(!window.QRCode)throw new Error('QR library is unavailable');
  const holder=document.createElement('div');holder.style.position='fixed';holder.style.left='-10000px';holder.style.top='0';holder.style.width='320px';document.body.appendChild(holder);
  try{
    new QRCode(holder,{text:code,width:320,height:320,colorDark:'#0b2442',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});
    await new Promise(function(resolve){requestAnimationFrame(function(){requestAnimationFrame(resolve);});});
    const canvas=holder.querySelector('canvas');
    if(canvas)return await new Promise(function(resolve,reject){canvas.toBlob(function(blob){blob?resolve(blob):reject(new Error('QR image conversion failed'));},'image/png');});
    const img=holder.querySelector('img');if(!img)throw new Error('QR image was not generated');
    if(!img.complete)await new Promise(function(resolve,reject){img.onload=resolve;img.onerror=reject;});
    const response=await fetch(img.src);if(!response.ok)throw new Error('QR image could not be read');return await response.blob();
  }finally{holder.remove();}
}
function downloadReceptionQr(blob,resvNo){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=resvNo+'_QR.png';a.click();setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
}
function blobAsDataUrl(blob){
  return new Promise(function(resolve,reject){const reader=new FileReader();reader.onload=function(){resolve(reader.result);};reader.onerror=reject;reader.readAsDataURL(blob);});
}
async function makeReceptionShareBlob(resvNo){
  const qrBlob=await makeReceptionQrBlob(resvNo),qrData=await blobAsDataUrl(qrBlob);
  const img=new Image();img.src=qrData;
  if(!img.complete)await new Promise(function(resolve,reject){img.onload=resolve;img.onerror=reject;});
  const canvas=document.createElement('canvas');canvas.width=900;canvas.height=1200;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#0b2442';ctx.fillRect(0,0,canvas.width,170);
  ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='bold 44px sans-serif';ctx.fillText('QRコードチェックイン',450,78);
  ctx.drawImage(img,145,205,610,610);
  ctx.fillStyle='#173f70';ctx.font='bold 25px sans-serif';ctx.fillText('当日はこのQRコードを運営員に提示してください。',450,855);
  ctx.font='24px sans-serif';ctx.fillText('運営員がQRコードを読み取ることでチェックインが完了します。',450,895);
  ctx.fillStyle='#0b2442';ctx.font='bold 27px sans-serif';ctx.fillText('予約番号',450,963);
  ctx.font='bold 46px monospace';ctx.fillText(resvNo,450,1025);
  ctx.fillStyle='#334155';ctx.font='25px sans-serif';ctx.fillText('読み取れない場合は、番号を運営にお伝えください。',450,1085);
  ctx.font='24px sans-serif';ctx.fillText('予約グループ全員分の受付になります',450,1145);
  return new Promise(function(resolve,reject){canvas.toBlob(function(blob){blob?resolve(blob):reject(new Error('share image conversion failed'));},'image/png');});
}
async function adminCopyGroupReceptionInfo(pub,sec){
  const b=bookings[pub]&&bookings[pub][sec];if(!b)return;
  const resvNo='MF-'+pub+'-'+sec;
  const sharePromise=makeReceptionShareBlob(resvNo);
  try{
    if(navigator.clipboard&&navigator.clipboard.write&&window.ClipboardItem){
      try{
        const item=new ClipboardItem({'image/png':sharePromise});
        await navigator.clipboard.write([item]);toast('QRコード画像をコピーしました。公式LINEに貼り付けてください。');
      }catch(clipboardError){
        console.warn('Image clipboard write failed; downloading the combined image instead',clipboardError);
        downloadReceptionQr(await sharePromise,resvNo);
        toast('画像コピーに対応していないため、QR画像を保存しました。公式LINEの画像添付から選択してください。');
      }
    }else{
      downloadReceptionQr(await sharePromise,resvNo);
      toast('画像コピーに対応していないため、QR画像を保存しました。公式LINEの画像添付から選択してください。');
    }
  }catch(e){console.error(e);alert('コピーできませんでした。ブラウザーのクリップボード許可をご確認ください。');}
}
function renderAdmBk(){
  if(!document.getElementById('bk-filter').options.length)refreshBkFilter();
  renderMonthlyProfit();
  const list=filteredBk(),seen=getSeen();
  const ppl=[];list.forEach(function(b){b.people.forEach(function(p){ppl.push(p);});});
  const cnt=function(f){return ppl.filter(f).length;};
  document.getElementById('adm-stats').innerHTML=
    '<div class="stat-cell"><div class="stat-n">'+list.length+'</div><div class="stat-l">予約件数</div></div>'+
    '<div class="stat-cell"><div class="stat-n">'+ppl.length+'</div><div class="stat-l">参加者</div></div>'+
    '<div class="stat-cell"><div class="stat-n">'+cnt(function(p){return p.status==='社会人';})+'</div><div class="stat-l">社会人</div></div>'+
    '<div class="stat-cell"><div class="stat-n">'+cnt(function(p){return p.status==='学生';})+'</div><div class="stat-l">学生</div></div>'+
    '<div class="stat-cell"><div class="stat-n">'+cnt(function(p){return p.gender==='女性';})+'</div><div class="stat-l">女性</div></div>'+
    '<div class="stat-cell"><div class="stat-n">'+yen(list.reduce(function(s,b){return s+(Number(b.total)||0);},0))+'</div><div class="stat-l">合計金額</div></div>';
  const area=document.getElementById('bk-detail-area');
  if(!list.length){area.innerHTML='<div style="text-align:center;padding:40px;color:var(--text3);background:var(--surface);border-radius:12px;border:1px solid var(--border);">該当する予約はありません</div>';return;}
  const map={};
  list.forEach(function(b){const k=b.evId+'_'+b.evDate;(map[k]=map[k]||{evId:b.evId,evName:b.evName,evDate:b.evDate,evTime:b.evTime,list:[]}).list.push(b);});
  area.innerHTML=Object.values(map).sort(function(a,b){return (a.evDate||'').localeCompare(b.evDate||'');}).map(function(g){
    const hasNew=g.list.some(function(b){return (b.createdAt||0)>seen;});
    const n=g.list.reduce(function(s,b){return s+b.cnt;},0),tot=g.list.reduce(function(s,b){return s+(Number(b.total)||0);},0);
    const cupEvent=isCupEvent(events[g.evId]||{name:g.evName}),individualOnlyEvent=!!(events[g.evId]&&events[g.evId].cupIndividualOnly);
    const individualBookings=cupEvent?g.list.filter(function(b){return b.cupEntryType==='individual'||(Number(b.cnt)===1&&b.cupEntryType!=='team');}):[];
    const individualKeys=new Set(individualBookings.map(function(b){return b.pub+'/'+b.sec;}));
    const otherBookings=g.list.filter(function(b){return !individualKeys.has(b.pub+'/'+b.sec);});
    const renderBookingCards=function(records){return records.map(function(b){
      const isNew=(b.createdAt||0)>seen;
      const cupBooking=isCupEvent(events[b.evId]||{name:b.evName})&&!(events[b.evId]&&events[b.evId].cupIndividualOnly);
      const dt=b.createdAt?new Date(b.createdAt):null;
      const ds=dt?(dt.getMonth()+1)+'/'+dt.getDate()+' '+dt.getHours()+':'+String(dt.getMinutes()).padStart(2,'0'):'';
      const cards=b.people.map(function(p,i){
        const checked=!!b.checkedIn;
        const checkLabel=checked?'☑ 受付済み':'☐ 未受付';
        const checkStyle=checked?'background:#d1fae5;color:#047857;border-color:#86efac;':'background:#f1f5f9;color:#64748b;border-color:#cbd5e1;';
        return '<div style="background:#fff;border:1px solid var(--border);border-radius:8px;padding:12px 14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px;"><div style="flex:1;min-width:160px;"><div style="display:flex;align-items:center;gap:8px;font-weight:800;color:var(--navy);font-size:14px;margin-bottom:5px;"><span aria-label="'+(checked?'受付済み':'未受付')+'" style="display:inline-block;border:1px solid;border-radius:6px;padding:3px 7px;font-size:11px;font-weight:800;white-space:nowrap;'+checkStyle+'">'+checkLabel+'</span><span>'+esc(p.name)+'</span></div><div style="display:flex;gap:6px;flex-wrap:wrap;">'+personTags(p)+'</div></div><div style="font-size:14px;font-weight:900;color:var(--mid);">'+yen(p.fee)+'</div><button class="btn-mini" onclick="adminSetPersonFee(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\','+i+','+(Number(p.fee)||0)+')">参加費変更</button>'+(i===0&&!checked?'<button class="btn-mini" style="background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;" onclick="adminAddPerson(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\')">＋ 参加者を1人追加</button>':'')+'<button class="btn-mini" style="background:#fff5f5;color:#dc2626;border:1px solid #fecaca;" onclick="adminCancelPerson(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\','+i+')">この人をキャンセル</button></div>';
      }).join('');
      return '<div style="background:'+(isNew?'#f0fdf4':'var(--bg)')+';border:1px solid '+(isNew?'#86efac':'var(--border)')+';border-radius:10px;padding:14px;margin-bottom:12px;">'+
        '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">'+
        '<span style="background:var(--navy);color:#fff;font-size:12px;font-weight:800;padding:4px 10px;border-radius:6px;font-family:\'Courier New\',monospace;letter-spacing:1px;">'+esc(b.resvNo)+'</span>'+(cupBooking?'<span style="background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;font-size:11px;font-weight:800;padding:4px 9px;border-radius:6px;">'+(b.cupTeamName?'チーム：'+esc(b.cupTeamName):'チーム名未設定')+'</span><button class="btn-mini" onclick="adminSetCupTeamName(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\')">チーム名を編集</button>':'')+(b.checkedIn?'<span style="background:#d1fae5;color:#047857;font-size:10px;font-weight:800;padding:4px 8px;border-radius:5px;">受付済み</span>':'')+(isNew?'<span class="new-tag">NEW</span>':'')+
        '<span style="font-size:11px;color:var(--text3);">'+b.cnt+'名 / '+yen(b.total)+(b.disc?'（割引'+yen(b.disc)+'）':'')+' / '+ds+(b.legacyNo?' / 旧番号 '+esc(b.legacyNo):'')+'</span></div>'+
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">'+(b.checkedIn?'<span style="background:#d1fae5;color:#047857;border:1px solid #86efac;font-size:11px;font-weight:800;padding:6px 10px;border-radius:6px;">受付済み</span>':'<button class="btn-mini" style="background:#ecfdf5;color:#047857;border:1px solid #86efac;" onclick="adminManualCheckin(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\',this)">運営で手動受付</button>')+'<button class="btn-mini" onclick="adminCopyGroupReceptionInfo(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\')">グループのQR・予約番号をコピー</button><button onclick="adminCancel(\''+esc(b.pub)+'\',\''+esc(b.sec)+'\')" style="background:#fff5f5;color:#dc2626;border:1px solid #fecaca;font-size:11px;font-weight:700;padding:6px 14px;border-radius:6px;cursor:pointer;">予約全体をキャンセル</button></div></div>'+
        cards+contactHTML(b)+
        (b.note?'<div style="margin-top:6px;font-size:12px;color:var(--text2);background:#fff;border:1px dashed var(--border2);border-radius:6px;padding:8px 12px;line-height:1.6;white-space:pre-wrap;"><span style="font-weight:800;color:var(--mid);font-size:10px;letter-spacing:1px;">備考</span><br>'+esc(b.note)+'</div>':'')+
      '</div>';
    }).join('');};
    const individualCount=individualBookings.reduce(function(sum,b){return sum+(Number(b.cnt)||0);},0);
    const individualGroup=individualBookings.length?'<div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:12px;margin-bottom:14px;"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 2px 10px;"><span style="background:#0f766e;color:#fff;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:900;">'+(individualOnlyEvent?'個人参加':'個人参加チーム')+'</span><b style="color:#115e59;">'+individualCount+'名</b><span style="font-size:11px;color:#0f766e;">'+(individualOnlyEvent?'個人参加のみの予約です。予約番号・受付・取消は各予約ごとです。':'個別に申し込んだ個人参加者をまとめて表示しています。予約番号・受付・取消は各予約ごとです。')+'</span></div>'+renderBookingCards(individualBookings)+'</div>':'';
    const blocks=individualGroup+renderBookingCards(otherBookings);
    const attendanceRows=g.list.reduce(function(all,b){return all.concat(b.people.map(function(p){return{booking:b,person:p};}));},[]);
    const checkedCount=attendanceRows.filter(function(x){return !!x.booking.checkedIn;}).length;
    const attendanceTable='<div style="margin:0 0 14px;border:1px solid var(--border);border-radius:10px;overflow:hidden;"><div style="padding:10px 12px;background:#f8fafc;font-weight:900;color:var(--navy);">受付状況　<span style="color:#047857;">'+checkedCount+'名 受付済み</span> ／ <span style="color:#b45309;">'+(attendanceRows.length-checkedCount)+'名 未受付</span></div><div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;white-space:nowrap;font-size:12px;"><thead><tr style="background:#eef3f8;text-align:left;"><th style="padding:9px;border-bottom:1px solid var(--border);">受付</th><th style="padding:9px;border-bottom:1px solid var(--border);">参加者</th><th style="padding:9px;border-bottom:1px solid var(--border);">参加区分</th><th style="padding:9px;border-bottom:1px solid var(--border);">チーム名</th><th style="padding:9px;border-bottom:1px solid var(--border);">予約番号</th></tr></thead><tbody>'+attendanceRows.map(function(x){const b=x.booking,checked=!!b.checkedIn,individual=cupEvent&&(b.cupEntryType==='individual'||(Number(b.cnt)===1&&b.cupEntryType!=='team'));return '<tr style="background:'+(checked?'#f0fdf4':'#fff')+';"><td style="padding:9px;border-bottom:1px solid #e5e7eb;"><span style="display:inline-block;padding:4px 8px;border-radius:999px;font-weight:900;color:'+(checked?'#047857':'#b45309')+';background:'+(checked?'#dcfce7':'#fef3c7')+';">'+(checked?'✓ 受付済み':'● 未受付')+'</span></td><td style="padding:9px;border-bottom:1px solid #e5e7eb;font-weight:800;">'+esc(x.person.name||'（氏名なし）')+'</td><td style="padding:9px;border-bottom:1px solid #e5e7eb;">'+(individual?'個人参加チーム':b.cupEntryType==='team'?'チーム参加':'通常予約')+'</td><td style="padding:9px;border-bottom:1px solid #e5e7eb;">'+esc(b.cupTeamName||'—')+'</td><td style="padding:9px;border-bottom:1px solid #e5e7eb;font-family:monospace;">'+esc(b.resvNo)+'</td></tr>';}).join('')+'</tbody></table></div></div>';
    return '<div style="background:var(--surface);border:1px solid '+(hasNew?'#86efac':'var(--border)')+';border-radius:12px;overflow:hidden;margin-bottom:16px;box-shadow:var(--shadow);">'+
      '<div style="background:linear-gradient(90deg,var(--navy),var(--blue));padding:14px 18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">'+
      '<div><div style="font-size:15px;font-weight:800;color:#fff;">'+esc(g.evName)+'</div><div style="font-size:12px;color:rgba(255,255,255,.65);margin-top:3px;">'+fmtDate(g.evDate)+' '+esc(g.evTime)+'</div></div>'+
      '<div style="display:flex;align-items:center;gap:12px;"><div style="text-align:right;"><div style="font-size:20px;font-weight:900;color:#60a5fa;">'+n+'名</div><div style="font-size:11px;color:rgba(255,255,255,.5);">合計 '+yen(tot)+'</div></div>'+
      (events[g.evId]?'<button onclick="openTeam(\''+esc(g.evId)+'\')" style="background:#fff;color:var(--mid);border:none;font-size:12px;font-weight:800;padding:8px 14px;border-radius:6px;cursor:pointer;">チーム分け</button>':'')+'</div></div>'+
      '<div style="padding:14px;">'+attendanceTable+blocks+'</div></div>';
  }).join('');
}
async function adminSetCupTeamName(pub,sec){
  const b=bookings[pub]&&bookings[pub][sec];if(!b)return;
  if(!isCupEvent(events[b.evId]||{name:b.evName})){alert('大会予約ではありません');return;}
  const input=prompt('チーム名を入力してください（40文字以内。空欄で削除）',b.cupTeamName||'');if(input===null)return;
  const teamName=input.trim();
  if(teamName.length>40){alert('チーム名は40文字以内で入力してください');return;}
  try{
    const evId=b.evId,key=String(pub)+'/'+String(sec),bookingName=teamName||null;
    const people=objToList(b.people),fallbackName=people.map(function(p){return String(p.name||'').trim();}).filter(Boolean).slice(0,2).join('・')||'チーム名未設定';
    const updates={},tournamentSnap=evId?await db.ref('teams/'+evId).once('value'):null;
    const tournamentData=tournamentSnap&&tournamentSnap.val()||{};
    const publicSnap=evId?await db.ref('publicTournaments/'+evId).once('value'):null;
    let publicData=publicSnap&&publicSnap.val()||null,publicUpdated=false,activeLinked=false,draftLinked=false;
    const scoreSnap=publicData?await db.ref('publicTournamentScoreInputs/'+evId).once('value'):null;
    const scoreInputs=scoreSnap&&scoreSnap.val()||null;
    const overrides={};overrides[key]={cupTeamName:bookingName};
    function findBookingTeam(bracket){
      if(!bracket||Number(bracket.version)!==2||!Array.isArray(bracket.teams))return null;
      const generatedId='booking-'+key.replace(/[^A-Za-z0-9_-]/g,'_');
      const index=bracket.teams.findIndex(function(team){
        const keys=Array.isArray(team.bookingKeys)?team.bookingKeys:[];
        return keys.some(function(value){return String(value).replace(':','/')===key;})||team.id===generatedId;
      });
      return index<0?null:{team:bracket.teams[index],index:index};
    }
    function renameTeam(bracket,match){
      if(!match)return false;
      match.team.name=teamName||fallbackName;
      match.team.publicName=!!teamName;
      bracket.updatedAt=Date.now();
      return true;
    }
    updates['bookings/'+pub+'/'+sec+'/cupTeamName']=bookingName;
    const privateBracket=tournamentData.pkTournament;
    if(privateBracket&&Number(privateBracket.version)===2){
      let active=pkClone(privateBracket);
      const sameDraw=publicData&&publicData.drawVersion&&publicData.drawVersion===privateBracket.drawVersion;
      if(sameDraw){
        let currentPublic=publicData;
        if(scoreInputs&&typeof pkApplyPublicScoreInputs==='function')currentPublic=pkApplyPublicScoreInputs(currentPublic,scoreInputs);
        active=pkMergePublicSnapshot(privateBracket,currentPublic)||active;
      }
      const syncedCount=typeof pkSyncTeamNamesFromBookings==='function'?pkSyncTeamNamesFromBookings(active,evId,overrides):0;
      activeLinked=syncedCount>0||renameTeam(active,findBookingTeam(active));
      if(activeLinked){
        updates['teams/'+evId+'/pkTournament']=active;
        if(sameDraw&&typeof pkPublicSnapshot==='function'){
          updates['publicTournaments/'+evId]=pkPublicSnapshot(active);
          publicUpdated=true;
        }
      }
    }
    const draft=tournamentData.pkTournamentDraft;
    if(draft&&Number(draft.version)===2){
      const draftCopy=pkClone(draft);
      const syncedDraftCount=typeof pkSyncTeamNamesFromBookings==='function'?pkSyncTeamNamesFromBookings(draftCopy,evId,overrides):0;
      draftLinked=syncedDraftCount>0||renameTeam(draftCopy,findBookingTeam(draftCopy));
      if(draftLinked)updates['teams/'+evId+'/pkTournamentDraft']=draftCopy;
    }
    if(publicData&&!publicUpdated&&typeof pkBracketFromPublicSnapshot==='function'&&typeof pkPublicSnapshot==='function'){
      const priorNames=[];
      if(b.cupTeamName)priorNames.push(String(b.cupTeamName).trim());
      if(fallbackName)priorNames.push(fallbackName);
      const privateMatch=findBookingTeam(privateBracket);
      if(privateMatch&&privateMatch.team.name)priorNames.push(String(privateMatch.team.name).trim());
      const possibleNames=new Set(priorNames.filter(Boolean));
      const matches=(publicData.teams||[]).filter(function(team){return possibleNames.has(String(team.name||'').trim());});
      if(matches.length===1){
        const publicBracket=pkBracketFromPublicSnapshot(publicData),publicTeam=publicBracket&&publicBracket.teams.find(function(team){return team.id===matches[0].id;});
        if(publicTeam){publicTeam.name=teamName||fallbackName;publicTeam.publicName=!!teamName;publicBracket.updatedAt=Date.now();updates['publicTournaments/'+evId]=pkPublicSnapshot(publicBracket);publicUpdated=true;}
      }
    }
    await db.ref().update(updates);
    if(publicUpdated)toast(teamName?'チーム名を保存し、予約名を大会状況・操作画面へ同期しました':'チーム名を削除し、予約名を大会状況・操作画面へ同期しました');
    else if(activeLinked||draftLinked)toast(teamName?'チーム名を保存しました（下書きまたは運営用トーナメントに反映）':'チーム名を削除しました（下書きまたは運営用トーナメントに反映）');
    else if(publicData)toast('予約のチーム名を保存しました。現在のトーナメントで対応する予約チームが見つからないため、公開表は変更していません。',true);
    else toast(teamName?'チーム名を保存しました':'チーム名を削除しました');
  }
  catch(e){console.error(e);toast('チーム名を保存できませんでした',true);}
}
async function adminCancel(pub,sec){
  const b=(bookings[pub]||{})[sec];if(!b)return;
  const names=objToList(b.people).map(function(p){return p.name;}).join('、');
  if(!confirm('予約番号 MF-'+pub+'-'+sec+'\n（'+names+' / '+b.cnt+'名）\nこの予約をキャンセルします。よろしいですか？\nこの操作は元に戻せません。'))return;
  const up={};up['bookings/'+pub]=null;up['seats/'+b.evId+'/'+pub]=null;Object.keys(privateContacts[pub]||{}).forEach(function(secret){up['privateContacts/'+pub+'/'+secret]=null;});
  try{
    if(b.evId){
      const groupSnap=await db.ref('teams/'+b.evId+'/individualTeamKeys').once('value');
      const group=(groupSnap.val()||[]).filter(function(key){return key!==pub+':'+sec;});
      if(group.length!==(groupSnap.val()||[]).length)up['teams/'+b.evId+'/individualTeamKeys']=group.length?group:null;
    }
    await db.ref().update(up);toast('キャンセルしました');
  }catch(e){toast('キャンセルできませんでした',true);}
}
async function adminCancelPerson(pub,sec,index){
  const initial=bookings[pub]&&bookings[pub][sec];if(!initial)return;
  const initialPeople=objToList(initial.people),person=initialPeople[index];if(!person)return;
  const name=person.name||'（氏名なし）';
  if(!confirm('参加者「'+name+'」だけをキャンセルしますか？\n予約番号 MF-'+pub+'-'+sec+'\nこの操作は元に戻せません。'))return;
  try{
    const ref=db.ref('bookings/'+pub+'/'+sec),snap=await ref.once('value'),latest=snap.val();if(!latest)throw new Error('予約情報が見つかりません');
    const raw=latest.people||{},people=(Array.isArray(raw)?raw.filter(Boolean):Object.keys(raw).sort(function(a,b){return Number(a)-Number(b);}).map(function(k){return raw[k];}).filter(Boolean)).map(function(p){return Object.assign({},p);});
    if(index<0||index>=people.length||String(people[index].name||'')!==String(person.name||''))throw new Error('予約内容が更新されています。画面を確認してもう一度お試しください');
    people.splice(index,1);
    const updates={},seatPath='seats/'+latest.evId+'/'+pub,seatCountNow=Number((seats[latest.evId]||{})[pub])||Number(latest.cnt)||initialPeople.length;
    if(!people.length){
      updates['bookings/'+pub+'/'+sec]=null;
      if(latest.emailOnFile)updates['privateContacts/'+pub+'/'+sec]=null;
      updates[seatPath]=seatCountNow>1?seatCountNow-1:null;
      const teamSnap=await db.ref('teams/'+latest.evId).once('value'),teamData=teamSnap.val()||{},key=pub+'/'+sec;
      if(Array.isArray(teamData.individualTeamKeys)&&teamData.individualTeamKeys.indexOf(key)>=0){const next=teamData.individualTeamKeys.filter(function(x){return x!==key;});updates['teams/'+latest.evId+'/individualTeamKeys']=next.length?next:null;}
      if(Array.isArray(teamData.manualGroups)){const groups=teamData.manualGroups.map(function(group){return (Array.isArray(group)?group:objToList(group)).filter(function(x){return x!==key;});}).filter(function(group){return group.length>1;});if(JSON.stringify(groups)!==JSON.stringify(teamData.manualGroups))updates['teams/'+latest.evId+'/manualGroups']=groups.length?groups:null;}
    }else{
      const sub=people.reduce(function(sum,p){return sum+(Number(p.fee)||0);},0),pr=evPricing(events[latest.evId]||{},settings),disc=(pr.discOn&&people.length>=pr.discMin?Math.min(pr.discAmt,sub):0)+(Number(latest.bundleDiscountPerPerson)||0)*people.length;
      updates['bookings/'+pub+'/'+sec+'/people']=people;updates['bookings/'+pub+'/'+sec+'/cnt']=people.length;updates['bookings/'+pub+'/'+sec+'/sub']=sub;updates['bookings/'+pub+'/'+sec+'/disc']=disc;updates['bookings/'+pub+'/'+sec+'/total']=Math.max(0,sub-disc);
      updates[seatPath]=Math.max(1,seatCountNow-1);
    }
    await db.ref().update(updates);toast('「'+name+'」をキャンセルしました'+(people.length?'（予約は'+people.length+'名に更新）':''));
  }catch(e){console.error(e);toast('参加者をキャンセルできませんでした：'+(e.message||''),true);}
}
function csvCell(v){v=String(v==null?'':v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;}
function exportCsv(){
  const rows=[['予約番号','開催日','時間','イベント','氏名','性別','区分','居住地','ランク','参加費','予約合計','割引','メール','LINE ID','Instagram','備考','予約日時']];
  filteredBk().forEach(function(b){
    const ds=b.createdAt?new Date(b.createdAt).toLocaleString('ja-JP'):'';
    b.people.forEach(function(p){rows.push([b.resvNo,b.evDate,b.evTime,b.evName,p.name,p.gender,p.status,p.area,p.rank,p.fee,b.total,b.disc||0,b.email||'',b.lineId||'',b.igId?'@'+b.igId:'',b.note||'',ds]);});
  });
  if(rows.length===1){alert('書き出す予約がありません');return;}
  const blob=new Blob(['﻿'+rows.map(function(r){return r.map(csvCell).join(',');}).join('\r\n')],{type:'text/csv'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='morifut_bookings_'+todayStr()+'.csv';a.click();
}
function exportAttendanceCsv(){
  const rows=[['開催日','時間','イベント','受付状況','氏名','参加区分','チーム名','予約番号','性別','区分','居住地','ランク','参加費']];
  filteredBk().forEach(function(b){
    const ev=events[b.evId]||{name:b.evName},cup=isCupEvent(ev),individualOnly=cup&&ev.cupIndividualOnly,individual=cup&&(b.cupEntryType==='individual'||(Number(b.cnt)===1&&b.cupEntryType!=='team'));
    b.people.forEach(function(p){rows.push([b.evDate,b.evTime,b.evName,b.checkedIn?'受付済み':'未受付',p.name,individualOnly?'個人参加':individual?'個人参加チーム':b.cupEntryType==='team'?'チーム参加':'通常予約',b.cupTeamName||'',b.resvNo,p.gender,p.status,p.area,p.rank,p.fee]);});
  });
  if(rows.length===1){alert('書き出す参加者がいません');return;}
  const blob=new Blob(['\uFEFF'+rows.map(function(r){return r.map(csvCell).join(',');}).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='morifut_attendance_'+todayStr()+'.csv';a.click();setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
}

// ===== ギャラリー =====
function renderAdmGal(){
  document.getElementById('g-count').textContent='（'+gallery.length+'枚）';
  document.getElementById('g-ev-list').innerHTML=Array.from(new Set(evArr().map(function(e){return e.name;}))).map(function(n){return '<option value="'+esc(n)+'">';}).join('');
  const el=document.getElementById('adm-gal');
  if(!gallery.length){el.innerHTML='<div style="grid-column:1/-1;text-align:center;padding:30px;color:var(--text3);font-size:13px;background:var(--surface);border:1px solid var(--border);border-radius:10px;">まだ写真はありません。写真を追加すると、ホームに「Gallery」が表示されます。</div>';return;}
  el.innerHTML=gallery.map(function(g){
    return '<div class="adm-gal-item"><img src="'+esc(String(g.thumb||'').indexOf('data:image/')===0?g.thumb:'')+'" alt="">'+
      '<div class="cap">'+esc(g.caption||'（ひとことなし）')+'<br><span style="color:var(--text3);">'+(g.date?fmtDate(g.date):'')+' '+esc(g.evName||'')+'</span></div>'+
      '<div class="btns"><button class="btn-ed" onclick="editPhoto(\''+esc(g.id)+'\')">編集</button><button class="btn-dl" onclick="delPhoto(\''+esc(g.id)+'\')">削除</button></div></div>';
  }).join('');
}
function loadImg(file){
  return new Promise(function(res,rej){
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=function(){URL.revokeObjectURL(url);res(img);};
    img.onerror=function(){URL.revokeObjectURL(url);rej(new Error('画像を読み込めませんでした'));};
    img.src=url;
  });
}
function resize(img,max,q){
  const r=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
  const c=document.createElement('canvas');c.width=Math.round(img.naturalWidth*r);c.height=Math.round(img.naturalHeight*r);
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',q);
}
async function uploadPhotos(files){
  files=Array.from(files||[]);if(!files.length)return;
  const zone=document.getElementById('g-zone'),meta={date:val('g-date'),evName:val('g-ev').trim(),caption:val('g-cap').trim()};
  let ok=0;
  for(let i=0;i<files.length;i++){
    zone.textContent='アップロード中… '+(i+1)+' / '+files.length;
    try{
      const img=await loadImg(files[i]);
      const thumb=resize(img,640,.74),full=resize(img,1600,.82);
      const key=db.ref('gallery').push().key;
      const up={};
      up['gallery/'+key]=Object.assign({thumb:thumb,ts:Date.now()+i},meta);
      up['galleryFull/'+key]=full;
      await db.ref().update(up);ok++;
    }catch(e){console.error(e);toast((files[i].name||'写真')+' を追加できませんでした',true);}
  }
  zone.textContent='＋ 写真を選ぶ（複数選択できます）';
  document.getElementById('g-file').value='';
  if(ok)toast(ok+'枚の写真を追加しました');
}
async function editPhoto(id){
  const g=gallery.find(function(x){return x.id===id;});if(!g)return;
  const cap=prompt('ひとこと（空欄で削除）',g.caption||'');if(cap===null)return;
  const ev=prompt('開催名',g.evName||'');if(ev===null)return;
  const dt=prompt('撮影日（例：2026-11-20）',g.date||'');if(dt===null)return;
  if(dt&&!/^\d{4}-\d{2}-\d{2}$/.test(dt.trim())){alert('撮影日は 2026-11-20 の形式で入力してください');return;}
  try{await db.ref('gallery/'+id).update({caption:cap.trim().slice(0,60),evName:ev.trim(),date:dt.trim()});toast('更新しました');}catch(e){toast('更新できませんでした',true);}
}
async function delPhoto(id){
  if(!confirm('この写真を削除しますか？'))return;
  const up={};up['gallery/'+id]=null;up['galleryFull/'+id]=null;
  try{await db.ref().update(up);toast('削除しました');}catch(e){toast('削除できませんでした',true);}
}

// ===== 基本設定 =====
function renderSettings(){
  if(document.activeElement&&document.activeElement.id&&document.activeElement.id.indexOf('s-')===0)return;
  setVal('s-adult',settings.priceAdult);setVal('s-student',settings.priceStudent);
  document.getElementById('s-discOn').checked=!!settings.discOn;
  setVal('s-discMin',settings.discMin);setVal('s-discAmt',settings.discAmt);setVal('s-gas',settings.gasUrl);
}
async function saveSettings(){
  const gas=val('s-gas').trim();
  if(gas&&!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(gas)){if(!confirm('送信用URLの形式がGoogle Apps Scriptの「…/exec」ではないようです。このまま保存しますか？'))return;}
  const s={priceAdult:Math.max(0,num('s-adult',1000)),priceStudent:Math.max(0,num('s-student',500)),discOn:document.getElementById('s-discOn').checked,discMin:Math.max(2,num('s-discMin',3)),discAmt:Math.max(0,num('s-discAmt',500)),gasUrl:gas};
  try{await db.ref('settings').set(s);toast('設定を保存しました');}catch(e){toast('保存できませんでした：'+e.message,true);}
}

// ===== 旧データの移行 =====
var legacy=null;
async function checkLegacy(){
  try{legacy=(await db.ref('morifut_data').once('value')).val();}catch(e){legacy=null;}
  const box=document.getElementById('legacy-box');
  if(!legacy||(!legacy.events&&!legacy.bookings)){box.style.display='none';return;}
  const evN=objToList(legacy.events).length,bkN=objToList(legacy.bookings).length;
  box.style.display='block';
  box.innerHTML='<div class="adm-h" style="margin-top:0;">旧データの移行</div>'+
    '<div class="warn-box">以前の形式のデータ（イベント'+evN+'件・予約者'+bkN+'名分）が残っています。<br>「移行する」を押すと新しい形式にコピーします。移行後の予約には新しい予約番号が付きます（旧番号は予約一覧に併記されます）。</div>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn-mini" onclick="downloadLegacy()">① 念のためバックアップを保存</button><button class="btn-ed" onclick="migrateLegacy()">② 新しい形式に移行する</button><button class="btn-dl" onclick="deleteLegacy()">③ 旧データを削除</button></div>';
}
function downloadLegacy(){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(legacy,null,2)],{type:'application/json'}));a.download='morifut_backup_'+todayStr()+'.json';a.click();
}
async function migrateLegacy(){
  if(!legacy)return;
  if(objToList(events).some(function(e){return e.legacyId;})&&!confirm('すでに移行済みのデータがあります。もう一度移行すると重複します。続けますか？'))return;
  if(!confirm('旧データを新しい形式に移行します。よろしいですか？'))return;
  try{
    const oldEv=objToList(legacy.events),oldBk=objToList(legacy.bookings);
    const evMap={},evUp={};
    oldEv.forEach(function(e){
      const key=db.ref('events').push().key;evMap[String(e.id)]=key;
      const d=evPricing({},settings);
      evUp['events/'+key]={name:e.name||'',type:e.type||'futsal',date:e.date||todayStr(),time:e.time||'',venue:e.venue||'',
        cap:Number(e.customCap)||CAP[e.type]||20,extraP:0,priceAdult:d.adult,priceStudent:d.student,discOn:d.discOn,discMin:d.discMin,discAmt:d.discAmt,
        detail:'',mapUrl:'',closed:false,cancelBefore:dayStartJST(e.date||todayStr()),createdAt:Date.now(),legacyId:String(e.id)};
    });
    if(Object.keys(evUp).length)await db.ref().update(evUp);
    const groups={};
    oldBk.forEach(function(b){const k=b.resvNo||('ID'+b.id);(groups[k]=groups[k]||[]).push(b);});
    const bkUp={},webCnt={};
    Object.keys(groups).forEach(function(k){
      const l=groups[k],f=l[0],evKey=evMap[String(f.evId)];
      if(!evKey)return;
      const pub=rid(4),sec=rid(8);
      const sub=l.reduce(function(s,b){return s+(Number(b.fee)||0);},0);
      const total=Number(f.groupTotal)||sub;
      bkUp['bookings/'+pub+'/'+sec]={evId:evKey,evName:f.evName||'',evDate:f.evDate||'',evTime:f.evTime||'',venue:'',cnt:Math.min(10,l.length),sub:sub,disc:Math.max(0,sub-total),total:total,
        people:l.map(function(b){return{name:b.name||'',gender:b.gender||'',status:b.status||'社会人',area:b.area||'',rank:Number(b.rank)||1,fee:Number(b.fee)||0};}),
        note:String(f.note||'').slice(0,500),cancelBefore:dayStartJST(f.evDate||todayStr()),createdAt:Number(f.id)||Date.now(),legacyNo:k.indexOf('ID')===0?'':k};
      bkUp['seats/'+evKey+'/'+pub]=Math.min(10,l.length);
      webCnt[evKey]=(webCnt[evKey]||0)+Math.min(10,l.length);
    });
    // 旧データの参加人数（手動分を含む）との差を「LINE等の予約」に入れて表示人数を保つ
    oldEv.forEach(function(e){const k=evMap[String(e.id)];const diff=(Number(e.p)||0)-(webCnt[k]||0);if(diff>0)bkUp['events/'+k+'/extraP']=diff;});
    if(Object.keys(bkUp).length)await db.ref().update(bkUp);
    toast('移行が完了しました');
    alert('移行が完了しました。\nイベントと予約一覧の内容を確認してから、「③ 旧データを削除」を押してください。');
  }catch(e){console.error(e);alert('移行中にエラーが発生しました：'+e.message);}
}
async function deleteLegacy(){
  if(!confirm('旧データを削除します。移行とバックアップは済んでいますか？\nこの操作は元に戻せません。'))return;
  try{await db.ref('morifut_data').remove();legacy=null;checkLegacy();toast('旧データを削除しました');}catch(e){toast('削除できませんでした',true);}
}


// ===== チーム分け =====
var teamsData={},tm=null;
const TM_COLORS=['#facc15','#dc2626','#2563eb','#64748b'];
const TM_NAMES='ABCDEFGH';
const TM_BIBS=['黄色','赤','青','ビブなし'];
function tmColor(i){return TM_COLORS[i%TM_COLORS.length];}
function tmColorText(i){return i%TM_COLORS.length===0?'#713f12':'#fff';}
function tmParseExtra(text){
  const out=[];
  String(text||'').split('\n').forEach(function(line,li){
    line=line.trim();if(!line)return;
    const ppl=line.split(/[\/／]/).map(function(x){
      x=x.trim();if(!x)return null;
      const m=x.match(/^(.*?)[\s,、　]*([1-5])$/);
      const name=(m?m[1]:x).replace(/[,、\s　]+$/,'').trim()||x;
      return{name:name,rank:m?Number(m[2]):3,gender:'',status:''};
    }).filter(Boolean);
    if(ppl.length)out.push({key:'x'+li+'_'+ppl.map(function(p){return p.name;}).join('_'),people:ppl,src:'追加'});
  });
  return out;
}
function tmValues(value){
  if(Array.isArray(value))return value.slice();
  if(value&&typeof value==='object')return Object.keys(value).sort(function(a,b){return Number(a)-Number(b);}).map(function(k){return value[k];});
  return [];
}
function tmBookingKey(b){return String(b.pub)+'/'+String(b.sec);}
function tmIsIndividualBooking(b){return b&&b.cupEntryType==='individual'&&Number(b.cnt)>=2&&Number(b.cnt)<=10 || b&&Number(b.cnt)===1&&b.cupEntryType!=='team';}
function tmNormalizeIndividualTeams(value){return tmValues(value).map(function(group){return Array.from(new Set(tmValues(group).map(String).filter(Boolean)));}).filter(function(group){return group.length;});}
function tmDefaultIndividualTeams(records,min){const eligible=records.filter(tmIsIndividualBooking),groups=[],pending=[];let people=0;eligible.forEach(function(b){pending.push(tmBookingKey(b));people+=Number(b.cnt)||1;if(people>=min){groups.push(pending.splice(0));people=0;}});if(pending.length)groups.push(pending);return groups;}
function tmNormalizeManualGroups(value){
  return tmValues(value).map(function(group){return Array.from(new Set(tmValues(group).map(String).filter(Boolean)));}).filter(function(group){return group.length>1;});
}
function tmManualAssignKey(ids){return 'managed_'+ids.slice().sort().map(function(id){return String(id).replace(/[^A-Za-z0-9_-]/g,'_');}).join('_');}
function tmGroups(){
  const records=bookingsOf(tm.evId),byKey={},used={},web=[],pubCounts={};
  const individualMin=cupIndividualTeamMin(events[tm.evId]);
  if(isCupEvent(events[tm.evId])&&!(tm.individualTeams||[]).length&&(tm.individualTeamKeys||[]).length)tm.individualTeams=[tm.individualTeamKeys.slice()];
  if(isCupEvent(events[tm.evId])&&!(tm.individualTeams||[]).length)tm.individualTeams=tmDefaultIndividualTeams(records,individualMin);
  records.forEach(function(b){pubCounts[b.pub]=(pubCounts[b.pub]||0)+1;});
  records.forEach(function(b){byKey[tmBookingKey(b)]=b;});
  if(isCupEvent(events[tm.evId])&&Array.isArray(tm.individualTeams)){tm.individualTeams.forEach(function(ids,index){const members=ids.map(function(id){return byKey[id];}).filter(function(b){return b&&!used[tmBookingKey(b)]&&tmIsIndividualBooking(b);}),count=members.reduce(function(n,b){return n+(Number(b.cnt)||1);},0);if(members.length){members.forEach(function(b){used[tmBookingKey(b)]=true;});web.push({key:'cup_individual_team_'+index,refs:members.map(function(b){return{pub:b.pub,sec:b.sec};}),people:members.reduce(function(all,b){return all.concat(b.people.map(function(p){return{name:p.name,rank:Number(p.rank)||3,gender:p.gender,status:p.status};}));},[]),src:'個人参加まとめ'});}});}
  (tm.manualGroups||[]).forEach(function(ids){
    const members=ids.map(function(id){return byKey[id];}).filter(function(b){return b&&!used[tmBookingKey(b)];});
    if(members.length<2)return;
    members.forEach(function(b){used[tmBookingKey(b)]=true;});
    const keys=members.map(tmBookingKey);
    web.push({key:tmManualAssignKey(keys),refs:members.map(function(b){return{pub:b.pub,sec:b.sec};}),people:members.reduce(function(all,b){return all.concat(b.people.map(function(p){return{name:p.name,rank:Number(p.rank)||3,gender:p.gender,status:p.status};}));},[]),src:'運営グループ'});
  });
  records.forEach(function(b){if(used[tmBookingKey(b)])return;const key=pubCounts[b.pub]>1?'booking_'+tmManualAssignKey([tmBookingKey(b)]):b.pub;
    if(!isCupEvent(events[tm.evId])&&b.sameTeamRequested===false&&b.people.length>1){
      b.people.forEach(function(p,index){web.push({key:key+'_person_'+index,refs:[{pub:b.pub,sec:b.sec,personIndex:index}],people:[{name:p.name,rank:Number(p.rank)||3,gender:p.gender,status:p.status}],src:'Web',sameTeamRequested:false});});
      return;
    }
    web.push({key:key,refs:[{pub:b.pub,sec:b.sec}],people:b.people.map(function(p){return{name:p.name,rank:Number(p.rank)||3,gender:p.gender,status:p.status};}),src:'Web',cupTeamName:b.cupTeamName||'',sameTeamRequested:b.sameTeamRequested===true});
  });
  let g=web;if(document.getElementById('tm-bundle-solo').checked){const singles=web.filter(function(x){return x.src==='Web'&&x.people.length===1;}),others=web.filter(function(x){return x.src!=='Web'||x.people.length!==1;}),bundles=[];for(let i=0;i<singles.length;i+=2){const pair=singles.slice(i,i+2);bundles.push({key:'solo_'+pair.map(function(x){return x.key;}).join('_'),refs:pair.reduce(function(a,x){return a.concat(x.refs);},[]),people:pair.reduce(function(a,x){return a.concat(x.people);},[]),src:'個人参加まとめ'});}g=others.concat(bundles);}
  return g.concat(tmParseExtra(document.getElementById('tm-extra').value)).map(function(x){
    x.size=x.people.length;x.sum=x.people.reduce(function(s,p){return s+p.rank;},0);x.women=x.people.filter(function(p){return p.gender==='女性';}).length;return x;
  });
}
function tmRenderManualGroupControls(){
  const list=document.getElementById('tm-admin-group-list'),current=document.getElementById('tm-admin-group-current');if(!list||!current)return;
  const records=bookingsOf(tm.evId),byKey={},groupOf={};records.forEach(function(b){byKey[tmBookingKey(b)]=b;});
  (tm.manualGroups||[]).forEach(function(group,i){group.forEach(function(id){if(groupOf[id]===undefined)groupOf[id]=i;});});
  list.innerHTML=records.length?records.map(function(b){
    const id=tmBookingKey(b),gi=groupOf[id],names=b.people.map(function(p){return p.name||'（氏名なし）';}).join('、');
    return '<label style="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;background:var(--bg);border:1px solid var(--border);border-radius:8px;cursor:pointer;"><input class="tm-admin-group-check" type="checkbox" value="'+esc(id)+'" style="margin-top:3px;"><span style="min-width:0;"><b style="font-size:12px;color:var(--navy);">'+esc(b.resvNo||('MF-'+b.pub+'-'+b.sec))+'</b>'+(gi!==undefined?'<small style="margin-left:6px;padding:2px 6px;border-radius:999px;background:#e0f2fe;color:#0369a1;font-size:10px;font-weight:800;">運営グループ '+(gi+1)+'</small>':'')+'<br><span style="font-size:12px;color:var(--text2);">'+esc(names)+'</span></span></label>';
  }).join(''):'<div class="fi-hint">この開催のWeb予約がまだありません。</div>';
  const summaries=(tm.manualGroups||[]).map(function(group,i){
    const members=group.map(function(id){return byKey[id];}).filter(Boolean);if(!members.length)return '';
    const names=members.map(function(b){return b.people.map(function(p){return p.name||'（氏名なし）';}).join('、');}).join(' ／ ');
    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;"><span style="min-width:0;font-size:12px;color:var(--navy);"><b>運営グループ '+(i+1)+'</b>：'+esc(names)+'</span><button class="btn-mini" type="button" onclick="tmRemoveAdminGroup('+i+')">解除</button></div>';
  }).filter(Boolean).join('');
  current.innerHTML=summaries||'<div class="fi-hint">運営側で設定したグループはありません。</div>';
}
async function tmPersistManualGroups(next){
  const previous=tm.manualGroups.map(function(group){return group.slice();});
  tm.manualGroups=next;tmRefresh(false);
  try{await db.ref('teams/'+tm.evId+'/manualGroups').set(next);teamsData[tm.evId]=Object.assign({},teamsData[tm.evId]||{},{manualGroups:next.map(function(group){return group.slice();})});toast('運営グループを保存しました。チーム分けを再実行して確定してください');}
  catch(e){tm.manualGroups=previous;tmRefresh(false);toast('グループを保存できませんでした：'+(e.message||''),true);}
}
function tmMakeAdminGroup(){
  const selected=Array.from(document.querySelectorAll('#tm-admin-group-list .tm-admin-group-check:checked')).map(function(input){return input.value;});
  const available=new Set(bookingsOf(tm.evId).map(tmBookingKey));
  const merged=new Set(selected.filter(function(id){return available.has(id);}));
  if(merged.size<2){alert('同じグループにする予約を2件以上選択してください。');return;}
  let changed=true;while(changed){changed=false;(tm.manualGroups||[]).forEach(function(group){if(group.some(function(id){return merged.has(id);}))group.forEach(function(id){if(available.has(id)&&!merged.has(id)){merged.add(id);changed=true;}});});}
  const ids=Array.from(merged).sort(),same=(tm.manualGroups||[]).some(function(group){const existing=group.filter(function(id){return available.has(id);}).sort();return existing.length===ids.length&&existing.every(function(id,i){return id===ids[i];});});
  if(same){toast('選択した予約はすでに同じ運営グループです');return;}
  const next=(tm.manualGroups||[]).filter(function(group){return !group.some(function(id){return merged.has(id);});}).map(function(group){return group.slice();});next.push(ids);
  tmPersistManualGroups(next);
}
function tmRemoveAdminGroup(index){
  const group=tm.manualGroups[index];if(!group)return;
  if(!confirm('運営グループ '+(index+1)+' を解除しますか？予約自体は削除されず、運営グループ設定から外れます。「1名予約を2名ずつ同じグループ」がONの場合は、別の参加者と自動でペアになることがあります。'))return;
  tmPersistManualGroups(tm.manualGroups.filter(function(_,i){return i!==index;}).map(function(item){return item.slice();}));
}
function openTeam(evId){
  const ev=events[evId];if(!ev)return;
  const saved=teamsData[evId]||{};
  tm={evId:evId,sizes:saved.sizes?objToList(saved.sizes).map(Number):null,assign:saved.assign||null,manualGroups:tmNormalizeManualGroups(saved.manualGroups),individualTeamKeys:Array.isArray(saved.individualTeamKeys)?saved.individualTeamKeys.slice():[],individualTeams:tmNormalizeIndividualTeams(saved.individualTeams||(Array.isArray(saved.individualTeamKeys)&&saved.individualTeamKeys.length?[saved.individualTeamKeys]:[]))};
  document.getElementById('tm-title').textContent=fmtDate(ev.date)+' '+ev.name+' のチーム分け';
  document.getElementById('tm-extra').value=saved.extra||'';document.getElementById('tm-bundle-solo').checked=!!saved.bundleSolo;
  switchTab('sec-team');
  tmRefresh(true);
  window.scrollTo({top:0,behavior:'instant'});
}
function tmSoloToggle(){if(tm)tm.assign=null;tmRefresh(false);}
function tmRefresh(init){
  const gs=tmGroups(),N=gs.reduce(function(s,g){return s+g.size;},0);
  tm.groups=gs;tm.N=N;tmRenderCupTeamPanel();
  const multi=gs.filter(function(g){return g.size>1;}).length;
  document.getElementById('tm-info').innerHTML='参加者 <b style="color:var(--navy);">'+N+'名</b>（Web予約 '+bookingsOf(tm.evId).reduce(function(s,b){return s+b.cnt;},0)+'名'+(gs.some(function(g){return g.src==='追加';})?' ＋ 追加 '+gs.filter(function(g){return g.src==='追加';}).reduce(function(s,g){return s+g.size;},0)+'名':'')+'）／ 同時予約・運営グループなど '+multi+'組';
  const sel=document.getElementById('tm-n'),cur=tm.sizes?tm.sizes.length:(N>=21?3:2);
  let o='';for(let k=2;k<=8;k++)o+='<option value="'+k+'">'+k+'チーム</option>';
  sel.innerHTML=o;sel.value=String(Math.min(8,Math.max(2,cur)));
  // 参加人数が変わったときだけ人数配分を自動で作り直す（手で変えた 6-6-7 などは保持）
  const sizeSum=tm.sizes?tm.sizes.reduce(function(a,b){return a+b;},0):-1;
  if(!tm.sizes||(!init&&tm.prevN!==undefined&&tm.prevN!==N&&sizeSum!==N))tmAutoSizes();
  tm.prevN=N;
  tmRenderSizes();
  tmRenderManualGroupControls();
  tmRenderResult();
}
var tmExtraTimer=null;
function tmRenderCupTeamPanel(){
  const box=document.getElementById('tm-cup-team-panel');if(!box||!tm)return;const ev=events[tm.evId];if(!isCupEvent(ev)){box.innerHTML='';return;}
  const solo=bookingsOf(tm.evId).filter(tmIsIndividualBooking),valid=new Set(solo.map(tmBookingKey)),individualMin=cupIndividualTeamMin(ev);tm.individualTeams=tmNormalizeIndividualTeams(tm.individualTeams).map(function(g){return g.filter(function(id){return valid.has(id);});}).filter(function(g){return g.length;});if(!tm.individualTeams.length)tm.individualTeams=tmDefaultIndividualTeams(solo,individualMin);
  const minPlayers=Math.max(1,Number(ev.cupMinPlayers)||1),maxPlayers=Math.max(minPlayers,Number(ev.cupMaxPlayers)||10),groupOf={};tm.individualTeams.forEach(function(g,i){g.forEach(function(id){groupOf[id]=i;});});
  const summaries=tm.individualTeams.map(function(g,i){const count=g.reduce(function(n,id){const b=solo.find(function(x){return tmBookingKey(x)===id;});return n+(b?(Number(b.cnt)||1):0);},0);return '<span style="padding:4px 8px;background:#ccfbf1;border-radius:8px;font-size:12px;font-weight:800;">個人チーム '+(i+1)+'：'+count+'名</span>';}).join(' ');
  box.innerHTML='<div class="adm-box"><div class="adm-h" style="margin-top:0;">大会チーム受付</div><p class="fi-hint">募集条件：1チーム '+minPlayers+'〜'+maxPlayers+'名。チーム予約は1予約＝1チームです。個人参加は'+individualMin+'名以上を基本に自動分割し、運営で複数チームへ組み替えできます。</p><div style="display:grid;gap:6px;max-height:260px;overflow:auto;margin:10px 0;">'+(solo.length?solo.map(function(b){const key=tmBookingKey(b),names=b.people.map(function(p){return p.name||'（氏名なし）';}).join('、');return '<label style="display:flex;gap:8px;align-items:flex-start;padding:8px;background:var(--bg);border-radius:8px;"><input type="checkbox" class="cup-solo-check" value="'+esc(key)+'" '+(groupOf[key]!==undefined?'checked':'')+'><span>'+esc(names)+' <small>予約 '+esc(b.resvNo||('MF-'+b.pub+'-'+b.sec))+' ・ '+(Number(b.cnt)||1)+'名'+(groupOf[key]!==undefined?' ・チーム '+(groupOf[key]+1):'')+'</small></span></label>';}).join(''):'<div class="fi-hint">個人参加予約はまだありません。</div>')+'</div><button class="btn-ed" onclick="tmSaveIndividualTeam()">選択した個人参加者を自動分割して保存</button><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">'+(summaries||'<span class="fi-hint">未編成</span>')+'</div></div>';
}
async function tmSaveIndividualTeam(){const selected=Array.from(document.querySelectorAll('.cup-solo-check:checked')).map(function(x){return x.value;}),eligible=bookingsOf(tm.evId).filter(tmIsIndividualBooking),allowed=new Map(eligible.map(function(b){return[tmBookingKey(b),Number(b.cnt)||1];})),keys=Array.from(new Set(selected.filter(function(id){return allowed.has(id);}))),min=cupIndividualTeamMin(events[tm.evId]||{}),groups=[],pending=[];let count=0;keys.forEach(function(id){pending.push(id);count+=allowed.get(id);if(count>=min){groups.push(pending.splice(0));count=0;}});if(pending.length)groups.push(pending);tm.individualTeams=groups;tm.individualTeamKeys=[];const pubs=Array.from(new Set(keys.map(function(id){return id.split('/')[0];}))),updates={};updates['events/'+tm.evId+'/cupIndividualTeamPubs']=pubs.length?pubs:null;updates['teams/'+tm.evId+'/individualTeams']=groups.length?groups:null;updates['teams/'+tm.evId+'/individualTeamKeys']=null;try{await db.ref().update(updates);events[tm.evId].cupIndividualTeamPubs=pubs;renderAdmEv();tmRefresh(false);toast(groups.length?'個人参加を'+groups.length+'チームに分けて保存しました':'個人参加チームを解除しました');}catch(e){toast('個人参加チームを保存できませんでした：'+(e.message||''),true);}}
function tmExtraChanged(){clearTimeout(tmExtraTimer);tmExtraTimer=setTimeout(function(){tmRefresh(false);},400);}
function tmAutoSizes(){
  const k=Number(document.getElementById('tm-n').value)||2,N=tm.N||0,base=Math.floor(N/k),r=N%k;
  tm.sizes=[];for(let i=0;i<k;i++)tm.sizes.push(base+(i<r?1:0));
}
function tmRenderSizes(){
  const total=tm.sizes.reduce(function(a,b){return a+b;},0);
  document.getElementById('tm-sizes').innerHTML=tm.sizes.map(function(n,i){
    return '<span style="font-size:12px;font-weight:800;color:'+tmColor(i)+';background:'+tmColor(i)+'22;padding:3px 6px;border-radius:5px;">'+TM_NAMES[i]+'</span><input type="number" class="fi tm-size" min="1" max="30" value="'+n+'" onchange="tmSetSize('+i+',this.value)">';
  }).join('')+'<span class="tm-sum '+(total===tm.N?'ok':'ng')+'">合計 '+total+' / '+tm.N+'名'+(total===tm.N?' ✓':'（人数が合っていません）')+'</span>';
}
function tmSetSize(i,v){tm.sizes[i]=Math.max(1,Number(v)||1);tmRenderSizes();}

// 割り当てアルゴリズム：同時予約・運営グループはまとめて1つの塊として扱い、
// ランダム順の貪欲法＋入れ替えによる改善を何度も試して最も均等なものを採用
function tmCost(teams){
  const sums=teams.map(function(t){return t.sum;}),avg=sums.reduce(function(a,b){return a+b;},0)/teams.length;
  const range=Math.max.apply(null,sums)-Math.min.apply(null,sums);
  const sq=sums.reduce(function(s,x){return s+(x-avg)*(x-avg);},0);
  const w=teams.map(function(t){return t.women;});
  return range*1000+sq*10+(Math.max.apply(null,w)-Math.min.apply(null,w))*30;
}
function tmSolve(groups,sizes,tries,seedShift){
  let best=null;
  for(let t=0;t<tries;t++){
    const order=groups.slice();
    for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));const x=order[i];order[i]=order[j];order[j]=x;}
    order.sort(function(a,b){return b.size-a.size||(t%2?0:b.sum-a.sum);});
    const teams=sizes.map(function(c){return{cap:c,n:0,sum:0,women:0,items:[]};});
    let ok=true;
    for(const g of order){
      let pick=null;
      teams.forEach(function(tt){if(tt.cap-tt.n>=g.size&&(!pick||tt.sum<pick.sum||(tt.sum===pick.sum&&tt.cap-tt.n>pick.cap-pick.n)))pick=tt;});
      if(!pick){ok=false;break;}
      pick.items.push(g);pick.n+=g.size;pick.sum+=g.sum;pick.women+=g.women;
    }
    if(!ok)continue;
    // 同じ人数の塊どうしを入れ替えて改善
    let improved=true,guard=0;
    while(improved&&guard++<200){
      improved=false;const c0=tmCost(teams);
      outer:
      for(let a=0;a<teams.length;a++)for(let b=a+1;b<teams.length;b++){
        const A=teams[a],B=teams[b];
        for(let i=0;i<A.items.length;i++)for(let j=0;j<B.items.length;j++){
          const x=A.items[i],y=B.items[j];
          if(x.size!==y.size||(x.sum===y.sum&&x.women===y.women))continue;
          A.sum+=y.sum-x.sum;B.sum+=x.sum-y.sum;A.women+=y.women-x.women;B.women+=x.women-y.women;
          if(tmCost(teams)<c0){A.items[i]=y;B.items[j]=x;improved=true;break outer;}
          A.sum-=y.sum-x.sum;B.sum-=x.sum-y.sum;A.women-=y.women-x.women;B.women-=x.women-y.women;
        }
      }
    }
    const c=tmCost(teams);
    if(!best||c<best.cost||(seedShift&&c===best.cost&&Math.random()<.5))best={cost:c,teams:teams};
  }
  return best;
}
function tmRun(shuffle){
  tmRefresh(false);
  const gs=tm.groups,total=tm.sizes.reduce(function(a,b){return a+b;},0);
  if(!gs.length){alert('参加者がいません');return;}
  if(total!==tm.N){alert('各チームの人数の合計（'+total+'名）が参加者数（'+tm.N+'名）と合っていません');return;}
  const maxG=Math.max.apply(null,gs.map(function(g){return g.size;})),maxC=Math.max.apply(null,tm.sizes);
  if(maxG>maxC){alert(maxG+'名の同時予約または運営グループがあるため、どのチームにも入りきりません。チームの人数を増やしてください。');return;}
  const r=tmSolve(gs,tm.sizes,shuffle?300:600,!!shuffle);
  if(!r){alert('同時予約の人数の組み合わせの都合で、この人数配分では分けられませんでした。人数配分を変えてお試しください。');return;}
  tm.assign={};
  r.teams.forEach(function(t,i){t.items.forEach(function(g){tm.assign[g.key]=i;});});
  tmRenderResult();
  toast('チーム分けしました（まだ保存されていません）');
}
function tmMove(key,idx){tm.assign[key]=Number(idx);tmRenderResult();}
function tmBuild(){
  const teams=tm.sizes.map(function(c){return{cap:c,n:0,sum:0,women:0,items:[]};}),un=[];
  tm.groups.forEach(function(g){
    const i=tm.assign?tm.assign[g.key]:undefined;
    if(i===undefined||i===null||!teams[i])un.push(g);
    else{const t=teams[i];t.items.push(g);t.n+=g.size;t.sum+=g.sum;t.women+=g.women;}
  });
  return{teams:teams,un:un};
}
function tmGrpHTML(g,cur){
  const opts=tm.sizes.map(function(_,i){return '<option value="'+i+'"'+(i===cur?' selected':'')+'>'+TM_NAMES[i]+'へ</option>';}).join('');
  const groupLabel=g.sameTeamRequested?'同じチーム希望 '+g.size+'名':g.src==='運営グループ'?'運営グループ '+g.size+'名':g.src==='個人参加まとめ'?'個人参加まとめ '+g.size+'名':'同時予約 '+g.size+'名';
  return '<div class="tm-grp'+(g.size>1?' multi':'')+'"><div class="tm-ppl">'+(g.cupTeamName?'<div class="tm-tag" style="background:#fff7ed;color:#9a3412;">チーム：'+esc(g.cupTeamName)+'</div>':'')+(g.size>1?'<div class="tm-tag"'+(g.sameTeamRequested?' style="background:#dcfce7;color:#166534;"':'')+'>'+groupLabel+'</div>':'')+
    g.people.map(function(p){const ri=rankOf(p.rank);return '<div class="tm-p">'+esc(p.name)+'<small style="background:'+ri.bg+';color:'+ri.col+';">R'+p.rank+'</small>'+(p.gender==='女性'?'<small style="background:#fdf2f8;color:#db2777;">女</small>':'')+(g.src==='追加'?'<small style="background:var(--bg2);color:var(--text3);">追加</small>':g.src==='個人参加まとめ'?'<small style="background:#e0f2fe;color:#0369a1;">個人まとめ</small>':'')+'</div>';}).join('')+
    '</div><select class="tm-mv" onchange="tmMove(\''+esc(g.key)+'\',this.value)">'+(cur===-1?'<option value="">未割当</option>':'')+opts+'</select></div>';
}
function tmRenderResult(){
  const area=document.getElementById('tm-result');
  if(!tm.assign){area.innerHTML='';return;}
  const r=tmBuild(),sums=r.teams.map(function(t){return t.sum;});
  const range=r.teams.length?Math.max.apply(null,sums)-Math.min.apply(null,sums):0;
  let h='<div class="adm-box" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">'+
    '<div style="font-size:13px;color:var(--text2);">ランク合計の差：<b style="color:'+(range<=1?'#16a34a':range<=3?'#d97706':'#dc2626')+';font-size:16px;">'+range+'</b>'+(range<=1?'（ほぼ均等）':'')+'</div>'+
      '<div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="btn-mini" onclick="tmCopy()">LINE用にコピー</button><button class="btn-sv" onclick="tmSave()">チームを確定する</button></div></div>';
  if(r.un.length)h+='<div class="warn-box"><strong>まだチームに入っていない参加者がいます（予約追加またはグループ設定変更など）。</strong>「自動でチーム分け」をやり直すか、下で振り分けてください。</div><div class="tm-card" style="margin-bottom:12px;">'+r.un.map(function(g){return tmGrpHTML(g,-1);}).join('')+'</div>';
  h+='<div class="tm-grid">'+r.teams.map(function(t,i){
    const avg=t.n?(t.sum/t.n).toFixed(1):'-';
    const bib=TM_BIBS[i%TM_BIBS.length];
    return '<div class="tm-card"><div class="tm-hd" style="background:'+tmColor(i)+';color:'+tmColorText(i)+';"><b>'+TM_NAMES[i]+'チーム</b><span>'+t.n+'名'+(t.n!==t.cap?'（設定'+t.cap+'名）':'')+(t.women?'・女性'+t.women+'名':'')+'<br>ビブス：<b style="font-size:14px;">'+bib+'</b><br>ランク合計 <b style="font-size:13px;">'+t.sum+'</b>（平均'+avg+'）</span></div>'+
      (t.items.length?t.items.slice().sort(function(a,b){return b.size-a.size||b.sum-a.sum;}).map(function(g){return tmGrpHTML(g,i);}).join(''):'<div style="padding:14px;font-size:12px;color:var(--text3);">メンバーなし</div>')+'</div>';
  }).join('')+'</div>';
  const rounds=tmRoundRobin(r.teams.length),matchCount=r.teams.length*(r.teams.length-1)/2;
  h+='<div class="adm-box tm-schedule"><div class="tm-schedule-head"><div><div class="adm-h" style="margin:0;">総当り対戦表</div><div class="tm-schedule-sub">全チームと1回ずつ対戦。各ラウンドのカードが対戦の組み合わせです。</div></div><span class="tm-total-matches">全'+matchCount+'試合</span></div><div class="tm-round-list">'+
    rounds.map(function(round,ri){
      const played=round.reduce(function(all,pair){return all.concat(pair);},[]),idle=r.teams.map(function(_,i){return i;}).filter(function(i){return played.indexOf(i)<0;});
      return '<section class="tm-round"><div class="tm-round-head"><div><span class="tm-round-kicker">ROUND '+String(ri+1).padStart(2,'0')+'</span><h3>第'+(ri+1)+'ラウンド</h3></div><span class="tm-round-count">'+round.length+'試合</span></div><div class="tm-round-games">'+round.map(function(pair){
        function badge(i){return '<div class="tm-match-team"><span class="tm-match-swatch" style="background:'+tmColor(i)+';"></span><span class="tm-match-copy"><b>'+TM_NAMES[i]+'チーム</b><small>ビブス：'+TM_BIBS[i%TM_BIBS.length]+'</small></span></div>';}
        return '<div class="tm-match">'+badge(pair[0])+'<span class="tm-match-vs">VS</span>'+badge(pair[1])+'</div>';
      }).join('')+'</div>'+(idle.length?'<div class="tm-round-bye"><span>今ラウンドの休み</span><b>'+TM_NAMES[idle[0]]+'チーム</b></div>':'')+'</section>';
    }).join('')+'</div></div>';
  area.innerHTML=h;
}
function tmRoundRobin(teamCount){
  const rotation=Array.from({length:teamCount},function(_,i){return i;});
  if(rotation.length%2)rotation.push(-1);
  const rounds=[];
  for(let r=0;r<rotation.length-1;r++){
    const games=[];
    for(let i=0;i<rotation.length/2;i++){
      const a=rotation[i],b=rotation[rotation.length-1-i];if(a>=0&&b>=0)games.push([a,b]);
    }
    rounds.push(games);
    const tail=rotation.pop();rotation.splice(1,0,tail);
  }
  return rounds;
}
async function adminManualCheckin(pub,sec,button){
  const key=pub+'/'+sec;if(adminCheckinBusy[key])return;
  const initial=bookings[pub]&&bookings[pub][sec];if(!initial){toast('予約情報が見つかりません',true);return;}
  if(initial.checkedIn){toast('この予約はすでに受付済みです');return;}
  const people=objToList(initial.people),names=people.map(function(p){return p.name||'（氏名なし）';}).join('、');
  if(!confirm('運営による手動受付を行います。\n開催：'+(initial.evName||'')+' '+fmtDate(initial.evDate||'')+'\n参加者：'+names+'\n\nこの予約に含まれる'+people.length+'名全員が来場していることを確認し、予約全体を受付済みにします。よろしいですか？'))return;
  adminCheckinBusy[key]=true;const oldLabel=button?button.textContent:'';if(button){button.disabled=true;button.textContent='受付を記録中…';}
  try{
    const ref=db.ref('bookings/'+pub+'/'+sec),snap=await ref.once('value'),latest=snap.val();
    if(!latest)throw new Error('予約が見つかりません');
    if(latest.checkedIn){toast('この予約はすでに受付済みです');return;}
    await ref.update({checkedIn:true,checkedInAt:firebase.database.ServerValue.TIMESTAMP,checkedInBy:(auth.currentUser&&auth.currentUser.email)||ADMIN_EMAIL});
    toast('運営による手動受付を記録しました');
  }catch(e){console.error(e);toast('受付を記録できませんでした：'+(e.message||''),true);}
  finally{delete adminCheckinBusy[key];if(button&&button.isConnected){button.disabled=false;button.textContent=oldLabel;}}
}
async function tmSave(){
  const result=tmBuild();
  if(result.un.length){alert('未割当の参加者がいます。全員をチームに割り当ててから確定してください。');return;}
  const bibByTeam=tm.sizes.map(function(_,i){return TM_BIBS[i%TM_BIBS.length];});
  const data={sizes:tm.sizes,assign:tm.assign||{},bibByTeam:bibByTeam,extra:document.getElementById('tm-extra').value,bundleSolo:document.getElementById('tm-bundle-solo').checked,manualGroups:tm.manualGroups||[],individualTeamKeys:[],individualTeams:tm.individualTeams||[],pkTournament:(teamsData[tm.evId]||{}).pkTournament||null,pkTournamentDraft:(teamsData[tm.evId]||{}).pkTournamentDraft||null,savedAt:Date.now()};
  const updates={};updates['teams/'+tm.evId]=data;
  tm.groups.forEach(function(g){
    const teamIndex=tm.assign&&tm.assign[g.key];if(teamIndex===undefined||teamIndex===null)return;
    const bib=TM_BIBS[Number(teamIndex)%TM_BIBS.length];
    (g.refs||[]).forEach(function(ref){
      const booking=bookings[ref.pub]&&bookings[ref.pub][ref.sec];if(!booking)return;
      if(Number.isInteger(ref.personIndex)){updates['bookings/'+ref.pub+'/'+ref.sec+'/people/'+ref.personIndex+'/bibColor']=bib;}
      else objToList(booking.people).forEach(function(_,i){updates['bookings/'+ref.pub+'/'+ref.sec+'/people/'+i+'/bibColor']=bib;});
    });
  });
  try{await db.ref().update(updates);toast('チームを確定しました。セルフ受付後にビブス色を表示します');}catch(e){toast('保存できませんでした：'+e.message,true);}
}
function tmCopy(){
  const ev=events[tm.evId]||{},r=tmBuild();
  let t='【'+fmtDate(ev.date)+' '+(ev.name||'')+' チーム分け】\n';
  r.teams.forEach(function(tt,i){
    t+='\n■ '+TM_NAMES[i]+'チーム（'+tt.n+'名／ビブス：'+TM_BIBS[i%TM_BIBS.length]+'）\n';
    tt.items.forEach(function(g){g.people.forEach(function(p){t+='・'+p.name+'\n';});});
  });
  t+='\n【総当り対戦表】\n';
  tmRoundRobin(r.teams.length).forEach(function(round,ri){
    const played=round.reduce(function(all,pair){return all.concat(pair);},[]),idle=r.teams.map(function(_,i){return i;}).filter(function(i){return played.indexOf(i)<0;});
    t+='第'+(ri+1)+'ラウンド：'+round.map(function(pair){return TM_NAMES[pair[0]]+'チーム vs '+TM_NAMES[pair[1]]+'チーム';}).join(' ／ ')+(idle.length?'（休み：'+TM_NAMES[idle[0]]+'チーム）':'')+'\n';
  });
  if(navigator.clipboard)navigator.clipboard.writeText(t).then(function(){toast('コピーしました（ランクは含みません）');},function(){prompt('コピーしてください',t);});
  else prompt('コピーしてください',t);
}
