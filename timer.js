(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const setupScreen=$('setup-screen');
  const timerScreen=$('timer-screen');
  const minutesInput=$('minutes-input');
  const clockValue=$('clock-value');
  const statusText=$('status-text');
  const progressFill=$('progress-fill');
  const progressTrack=$('progress-track');
  const progressPercent=$('progress-percent');
  const progressCaption=$('progress-caption');
  const startButton=$('start-button');
  const pauseButton=$('pause-button');
  const pauseLabel=$('pause-label');
  const resetButton=$('reset-button');
  const signalVolume=$('signal-volume');
  const musicVolume=$('music-volume');
  const fullscreenButton=$('fullscreen-button');
  const musicFileInput=$('music-file');
  const musicFileName=$('music-file-name');
  const musicToggleButton=$('music-toggle-button');
  const musicAudio=$('music-audio');
  const musicState=$('music-state');
  const toastElement=$('toast');

  let audioContext=null;
  let signalGain=null;
  let musicGain=null;
  let musicSource=null;
  let whistleBuffer=null;
  let lastPlayBuffer=null;
  let musicObjectUrl=null;
  let totalMs=7*60*1000;
  let remainingMs=totalMs;
  let deadline=0;
  let ticker=null;
  let state='ready';
  let lastCountdownSecond=null;
  let wakeLock=null;
  let toastTimer=null;
  let musicDuckedUntil=0;
  const whistleBytes=fetch('assets/timer/referee-whistle.mp3').then(r=>r.ok?r.arrayBuffer():null).catch(()=>null);
  const voiceBytes=fetch('assets/timer/last-one-play.wav').then(r=>r.ok?r.arrayBuffer():null).catch(()=>null);

  function signalLevel(){return Math.max(0,Math.min(1,Number(signalVolume.value)||0));}
  function musicLevel(){return Math.max(0,Math.min(1,Number(musicVolume.value)||0));}
  function showToast(text){
    toastElement.textContent=text;
    toastElement.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>toastElement.classList.remove('show'),3600);
  }
  function formatTime(ms){
    const seconds=Math.max(0,Math.ceil(ms/1000));
    const minutes=Math.floor(seconds/60);
    const sec=seconds%60;
    if(minutes>=60){const hours=Math.floor(minutes/60),mins=minutes%60;return String(hours).padStart(2,'0')+':'+String(mins).padStart(2,'0')+':'+String(sec).padStart(2,'0');}
    return String(minutes).padStart(2,'0')+':'+String(sec).padStart(2,'0');
  }
  function ensureAudioContext(){
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)throw new Error('このブラウザは音声再生に対応していません');
    if(!audioContext){
      try{if(navigator.audioSession)navigator.audioSession.type='ambient';}catch(_){}
      audioContext=new Context();
      signalGain=audioContext.createGain();
      signalGain.gain.value=signalLevel();
      signalGain.connect(audioContext.destination);
      musicGain=audioContext.createGain();
      musicGain.gain.value=musicLevel();
      musicGain.connect(audioContext.destination);
      musicSource=audioContext.createMediaElementSource(musicAudio);
      musicSource.connect(musicGain);
    }
    return audioContext.state==='suspended'?audioContext.resume():Promise.resolve();
  }
  async function ensureAudio(){
    const unlock=ensureAudioContext();
    const loadWhistle=whistleBuffer?Promise.resolve():whistleBytes.then(bytes=>bytes?audioContext.decodeAudioData(bytes.slice(0)):null).then(buffer=>{if(buffer)whistleBuffer=buffer;}).catch(()=>{});
    const loadVoice=lastPlayBuffer?Promise.resolve():voiceBytes.then(bytes=>bytes?audioContext.decodeAudioData(bytes.slice(0)):null).then(buffer=>{if(buffer)lastPlayBuffer=buffer;}).catch(()=>{});
    await Promise.all([unlock,loadWhistle,loadVoice]);
  }
  function refreshMusicGain(){
    if(!musicGain||!audioContext)return;
    const now=audioContext.currentTime;
    const target=now<musicDuckedUntil?musicLevel()*.28:musicLevel();
    musicGain.gain.cancelScheduledValues(now);
    musicGain.gain.setTargetAtTime(target,now,.04);
  }
  function duckMusic(seconds){
    if(!musicGain||!audioContext||musicAudio.paused||!musicAudio.src)return;
    const now=audioContext.currentTime;
    musicDuckedUntil=Math.max(musicDuckedUntil,now+Math.max(.15,seconds));
    musicGain.gain.cancelScheduledValues(now);
    musicGain.gain.setTargetAtTime(musicLevel()*.28,now,.025);
    musicGain.gain.setTargetAtTime(musicLevel(),musicDuckedUntil,.16);
  }
  function tone(frequency,duration,peak,shape){
    if(!audioContext||!signalGain)return;
    const now=audioContext.currentTime;
    const oscillator=audioContext.createOscillator();
    const envelope=audioContext.createGain();
    oscillator.type=shape||'sine';
    oscillator.frequency.setValueAtTime(frequency,now);
    envelope.gain.setValueAtTime(.0001,now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(.003,peak),now+.012);
    envelope.gain.setValueAtTime(Math.max(.003,peak),now+Math.max(.025,duration-.04));
    envelope.gain.exponentialRampToValueAtTime(.0001,now+duration);
    oscillator.connect(envelope);envelope.connect(signalGain);
    oscillator.start(now);oscillator.stop(now+duration+.02);
    duckMusic(duration+.12);
  }
  function playWhistle(){
    if(!audioContext||!signalGain)return;
    duckMusic(2.25);
    if(whistleBuffer){
      const source=audioContext.createBufferSource();
      const trim=audioContext.createGain();
      source.buffer=whistleBuffer;
      source.playbackRate.value=.94;
      trim.gain.value=1.12;
      source.connect(trim);trim.connect(signalGain);
      source.start();
      return;
    }
    const now=audioContext.currentTime;
    const osc=audioContext.createOscillator();
    const gain=audioContext.createGain();
    osc.type='triangle';osc.frequency.setValueAtTime(2250,now);
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.8,now+.04);gain.gain.setValueAtTime(.8,now+1.5);gain.gain.exponentialRampToValueAtTime(.0001,now+1.75);
    osc.connect(gain);gain.connect(signalGain);osc.start(now);osc.stop(now+1.8);
  }
  function countdownCue(second){
    const frequency=930+(5-second)*90;
    tone(frequency,.15,.72,'triangle');
    if(second===1)setTimeout(()=>tone(1500,.2,.9,'triangle'),165);
  }
  function playLastPlay(){
    duckMusic(1.8);
    if(lastPlayBuffer&&audioContext&&signalGain){
      const source=audioContext.createBufferSource();
      const trim=audioContext.createGain();
      source.buffer=lastPlayBuffer;
      trim.gain.value=1.08;
      source.connect(trim);trim.connect(signalGain);source.start();
      return;
    }
    if('speechSynthesis' in window&&'SpeechSynthesisUtterance' in window){
      window.speechSynthesis.cancel();
      const utterance=new SpeechSynthesisUtterance('ラストワンプレー！');
      utterance.lang='ja-JP';utterance.rate=.95;utterance.pitch=.9;utterance.volume=Math.max(.2,signalLevel());
      const voice=window.speechSynthesis.getVoices().find(v=>/^ja([-_]|$)/i.test(v.lang));
      if(voice)utterance.voice=voice;
      window.speechSynthesis.speak(utterance);
      return;
    }
    tone(980,.24,.9,'triangle');setTimeout(()=>tone(1350,.35,.95,'triangle'),270);
  }
  function updateProgress(){
    const pct=totalMs?Math.max(0,Math.min(100,remainingMs/totalMs*100)):100;
    progressFill.style.width=pct+'%';
    progressPercent.textContent=Math.round(pct)+'%';
    progressTrack.setAttribute('aria-valuenow',String(Math.round(pct)));
  }
  function render(){
    clockValue.textContent=formatTime(remainingMs);
    clockValue.classList.toggle('long',clockValue.textContent.length>5);
    updateProgress();
    timerScreen.classList.toggle('running',state==='running');
    timerScreen.classList.toggle('warning',state==='running'&&remainingMs<=5000&&remainingMs>0);
    timerScreen.classList.toggle('finished',state==='finished');
    timerScreen.classList.toggle('paused',state==='paused');
    minutesInput.disabled=state==='running'||state==='paused'||state==='starting';
    document.querySelectorAll('.presets button').forEach(button=>button.disabled=state==='running'||state==='paused'||state==='starting');
    startButton.disabled=state==='starting';
    pauseButton.disabled=state!=='running'&&state!=='paused';
    pauseLabel.textContent=state==='paused'?'再開':'一時停止';
    statusText.textContent=state==='running'?'LIVE':state==='paused'?'PAUSED':state==='finished'?'TIME UP':state==='starting'?'STARTING':'READY';
    statusText.classList.toggle('live',state==='running');
    statusText.classList.toggle('paused',state==='paused');
    statusText.classList.toggle('finished',state==='finished');
    progressCaption.textContent=state==='running'?(remainingMs<=5000?'ラスト5秒':'試合中'):state==='paused'?'一時停止中':state==='finished'?'試合終了':'試合準備完了';
    musicState.textContent=musicAudio.src&&!musicAudio.paused?'♫ BGM再生中':'';
    musicToggleButton.textContent=musicAudio.paused?'BGM試聴':'BGM停止';
    musicToggleButton.setAttribute('aria-pressed',String(!musicAudio.paused));
  }
  function applyMinutes(){
    const value=Number(minutesInput.value);
    if(!Number.isFinite(value)||value<=0){showToast('0より大きい分数を入力してください');minutesInput.focus();return false;}
    totalMs=Math.round(value*60*1000);remainingMs=totalMs;
    document.querySelectorAll('.presets button').forEach(button=>button.classList.toggle('selected',Number(button.dataset.minutes)===value));
    render();return true;
  }
  function startTicker(){clearInterval(ticker);ticker=setInterval(tick,80);tick();}
  function tick(){
    if(state!=='running')return;
    remainingMs=Math.max(0,deadline-Date.now());
    const sec=Math.ceil(remainingMs/1000);
    if(sec<=5&&sec>0&&sec!==lastCountdownSecond){lastCountdownSecond=sec;countdownCue(sec);}
    if(remainingMs<=0){finish();return;}
    render();
  }
  async function requestWakeLock(){
    if(!('wakeLock' in navigator))return;
    try{wakeLock=await navigator.wakeLock.request('screen');}catch(_){wakeLock=null;}
  }
  async function releaseWakeLock(){if(wakeLock){try{await wakeLock.release();}catch(_){}wakeLock=null;}}
  function requestLandscapeFullscreen(){
    if(document.fullscreenElement)return Promise.resolve();
    const target=document.documentElement;
    if(!target.requestFullscreen)return Promise.resolve();
    let request;
    try{request=target.requestFullscreen({navigationUI:'hide'});}catch(_){try{request=target.requestFullscreen();}catch(__){return Promise.resolve();}}
    return Promise.resolve(request).then(()=>{
      if(screen.orientation&&screen.orientation.lock)return screen.orientation.lock('landscape').catch(()=>{});
    }).catch(()=>{});
  }
  async function startOrResume(){
    if(state==='finished'||state==='starting')return;
    if(state==='paused'){resumeTimer();return;}
    if(!applyMinutes())return;
    const fullscreenPromise=requestLandscapeFullscreen();
    state='starting';render();
    const audioPromise=ensureAudio();
    const musicPromise=musicAudio.src&&!musicAudio.paused?Promise.resolve():musicAudio.src?musicAudio.play().catch(()=>null):Promise.resolve();
    try{await Promise.all([audioPromise,musicPromise]);await fullscreenPromise;}
    catch(error){state='ready';render();showToast(error.message||'音声を準備できませんでした');return;}
    lastCountdownSecond=null;deadline=Date.now()+remainingMs;state='running';playWhistle();requestWakeLock();
    setupScreen.hidden=true;timerScreen.hidden=false;document.body.classList.add('timer-active');
    startTicker();render();
  }
  function pause(){
    if(state!=='running')return;
    remainingMs=Math.max(0,deadline-Date.now());clearInterval(ticker);ticker=null;
    state='paused';releaseWakeLock();render();
  }
  async function resumeTimer(){
    const audioPromise=ensureAudio();
    const musicPromise=musicAudio.src&&!musicAudio.paused?Promise.resolve():musicAudio.src?musicAudio.play().catch(()=>null):Promise.resolve();
    try{await Promise.all([audioPromise,musicPromise]);}catch(_){}
    deadline=Date.now()+remainingMs;state='running';lastCountdownSecond=null;
    playWhistle();requestWakeLock();startTicker();render();
  }
  function finish(){
    if(state==='finished')return;
    clearInterval(ticker);ticker=null;remainingMs=0;state='finished';releaseWakeLock();render();
    playWhistle();setTimeout(playLastPlay,420);
    showToast('試合時間終了 — ラストワンプレー');
  }
  async function returnToSettings(){
    clearInterval(ticker);ticker=null;releaseWakeLock();
    if('speechSynthesis' in window)window.speechSynthesis.cancel();
    musicAudio.pause();state='ready';lastCountdownSecond=null;applyMinutes();
    timerScreen.hidden=true;setupScreen.hidden=false;document.body.classList.remove('timer-active');
    if(document.fullscreenElement&&document.exitFullscreen){try{await document.exitFullscreen();}catch(_){}}
    render();
  }
  function setMinutes(value){if(state==='running'||state==='paused'||state==='starting')return;minutesInput.value=String(value);applyMinutes();}
  async function toggleFullscreen(){
    try{
      if(!document.fullscreenElement){
        if(!document.documentElement.requestFullscreen)throw new Error('unsupported');
        await document.documentElement.requestFullscreen({navigationUI:'hide'});
        if(screen.orientation&&screen.orientation.lock)try{await screen.orientation.lock('landscape');}catch(_){}
      }else if(document.exitFullscreen)await document.exitFullscreen();
    }catch(_){showToast('この端末では全画面切替を利用できません');}
    updateFullscreenButton();
  }
  function updateFullscreenButton(){
    const active=!!document.fullscreenElement;
    fullscreenButton.innerHTML=active?'<span aria-hidden="true">⤢</span><b>解除</b>':'<span aria-hidden="true">⛶</span><b>全画面</b>';
    fullscreenButton.setAttribute('aria-label',active?'全画面表示を解除する':'全画面表示にする');
  }
  async function toggleMusic(){
    if(!musicAudio.src)return;
    if(!musicAudio.paused){musicAudio.pause();render();return;}
    const audioPromise=ensureAudio();
    const musicPromise=musicAudio.play();
    try{await Promise.all([audioPromise,musicPromise]);}catch(_){showToast('音楽を再生できませんでした。別の音声ファイルをお試しください');}
    render();
  }
  function chooseMusic(){
    const file=musicFileInput.files&&musicFileInput.files[0];
    if(!file)return;
    musicAudio.pause();
    if(musicObjectUrl)URL.revokeObjectURL(musicObjectUrl);
    musicObjectUrl=URL.createObjectURL(file);musicAudio.src=musicObjectUrl;musicAudio.load();
    musicFileName.textContent=file.name;musicToggleButton.disabled=false;
    render();showToast('BGMを選択しました。開始時にタイマー音と一緒に流れます');
  }

  startButton.addEventListener('click',startOrResume);
  pauseButton.addEventListener('click',()=>state==='paused'?resumeTimer():pause());
  resetButton.addEventListener('click',returnToSettings);
  minutesInput.addEventListener('change',()=>{if(state!=='running'&&state!=='paused')applyMinutes();});
  minutesInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();minutesInput.blur();applyMinutes();}});
  document.querySelectorAll('.presets button').forEach(button=>button.addEventListener('click',()=>setMinutes(button.dataset.minutes)));
  signalVolume.addEventListener('input',()=>{if(signalGain&&audioContext)signalGain.gain.setTargetAtTime(signalLevel(),audioContext.currentTime,.035);});
  musicVolume.addEventListener('input',refreshMusicGain);
  musicFileInput.addEventListener('change',chooseMusic);
  musicToggleButton.addEventListener('click',toggleMusic);
  musicAudio.addEventListener('play',render);musicAudio.addEventListener('pause',render);musicAudio.addEventListener('ended',render);
  fullscreenButton.addEventListener('click',toggleFullscreen);
  document.addEventListener('fullscreenchange',updateFullscreenButton);
  document.addEventListener('visibilitychange',()=>{if(state==='running')tick();});
  if(navigator.audioSession&&navigator.audioSession.addEventListener){
    navigator.audioSession.addEventListener('statechange',()=>{if(navigator.audioSession.state==='active'&&state==='running'&&audioContext&&audioContext.state==='suspended')audioContext.resume();});
  }
  applyMinutes();render();
})();
