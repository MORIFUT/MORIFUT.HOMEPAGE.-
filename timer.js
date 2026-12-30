(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const setupScreen=$('setup-screen');
  const timerScreen=$('timer-screen');
  const minutesInput=$('minutes-input');
  const clockValue=$('clock-value');
  const startButton=$('start-button');
  const pauseButton=$('pause-button');
  const pauseLabel=$('pause-label');
  const resetButton=$('reset-button');
  const signalVolume=$('signal-volume');
  const fullscreenButton=$('fullscreen-button');
  const toastElement=$('toast');

  let audioContext=null;
  let signalGain=null;
  let whistleBuffer=null;
  let totalMs=7*60*1000;
  let remainingMs=totalMs;
  let deadline=0;
  let ticker=null;
  let state='ready';
  let lastCountdownSecond=null;
  let wakeLock=null;
  let toastTimer=null;
  const whistleBytes=fetch('assets/timer/referee-whistle.mp3').then(r=>r.ok?r.arrayBuffer():null).catch(()=>null);

  function signalLevel(){return Math.max(0,Math.min(1,Number(signalVolume.value)||0));}
  function showToast(text){
    toastElement.textContent=text;
    toastElement.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>toastElement.classList.remove('show'),3200);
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
    }
    return audioContext.state==='suspended'?audioContext.resume():Promise.resolve();
  }
  async function ensureAudio(){
    const unlock=ensureAudioContext();
    const loadWhistle=whistleBuffer?Promise.resolve():whistleBytes.then(bytes=>bytes?audioContext.decodeAudioData(bytes.slice(0)):null).then(buffer=>{if(buffer)whistleBuffer=buffer;}).catch(()=>{});
    await Promise.all([unlock,loadWhistle]);
  }
  function tone(frequency,duration,peak,shape){
    if(!audioContext||!signalGain)return;
    const now=audioContext.currentTime;
    const oscillator=audioContext.createOscillator();
    const envelope=audioContext.createGain();
    oscillator.type=shape||'sine';
    oscillator.frequency.setValueAtTime(frequency,now);
    envelope.gain.setValueAtTime(.0001,now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(.003,peak),now+.018);
    envelope.gain.setValueAtTime(Math.max(.003,peak),now+Math.max(.03,duration-.055));
    envelope.gain.exponentialRampToValueAtTime(.0001,now+duration);
    oscillator.connect(envelope);envelope.connect(signalGain);
    oscillator.start(now);oscillator.stop(now+duration+.02);
  }
  function playWhistle(){
    if(!audioContext||!signalGain)return;
    if(whistleBuffer){
      const source=audioContext.createBufferSource();
      const trim=audioContext.createGain();
      source.buffer=whistleBuffer;
      source.playbackRate.value=.94;
      trim.gain.value=1.12;
      source.connect(trim);trim.connect(signalGain);source.start();
      return;
    }
    const now=audioContext.currentTime;
    const osc=audioContext.createOscillator();
    const gain=audioContext.createGain();
    osc.type='triangle';osc.frequency.setValueAtTime(2250,now);
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.8,now+.04);gain.gain.setValueAtTime(.8,now+1.5);gain.gain.exponentialRampToValueAtTime(.0001,now+1.75);
    osc.connect(gain);gain.connect(signalGain);osc.start(now);osc.stop(now+1.8);
  }
  function playShortWhistle(){
    if(!audioContext||!signalGain)return;
    if(!whistleBuffer){tone(2250,.18,.82,'triangle');return;}
    const duration=.22;
    const now=audioContext.currentTime;
    const source=audioContext.createBufferSource();
    const trim=audioContext.createGain();
    source.buffer=whistleBuffer;
    source.playbackRate.value=1.04;
    trim.gain.setValueAtTime(.0001,now);
    trim.gain.exponentialRampToValueAtTime(.92,now+.015);
    trim.gain.setValueAtTime(.92,now+duration-.045);
    trim.gain.exponentialRampToValueAtTime(.0001,now+duration);
    source.connect(trim);trim.connect(signalGain);
    source.start(now,0,duration);
  }
  function countdownCue(){
    playShortWhistle();
  }
  function render(){
    clockValue.textContent=formatTime(remainingMs);
    clockValue.classList.toggle('long',clockValue.textContent.length>5);
    timerScreen.classList.toggle('running',state==='running');
    timerScreen.classList.toggle('warning',state==='running'&&remainingMs<=5000&&remainingMs>0);
    timerScreen.classList.toggle('finished',state==='finished');
    timerScreen.classList.toggle('paused',state==='paused');
    minutesInput.disabled=state==='running'||state==='paused'||state==='starting';
    document.querySelectorAll('.presets button').forEach(button=>button.disabled=state==='running'||state==='paused'||state==='starting');
    startButton.disabled=state==='starting';
    pauseButton.disabled=state!=='running'&&state!=='paused';
    pauseLabel.textContent=state==='paused'?'再開':'一時停止';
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
    try{await Promise.all([ensureAudio(),fullscreenPromise]);}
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
    try{await ensureAudio();}catch(error){showToast(error.message||'音声を再生できませんでした');return;}
    deadline=Date.now()+remainingMs;state='running';lastCountdownSecond=null;
    playWhistle();requestWakeLock();startTicker();render();
  }
  function finish(){
    if(state==='finished')return;
    clearInterval(ticker);ticker=null;remainingMs=0;state='finished';releaseWakeLock();render();
    playWhistle();
  }
  async function returnToSettings(){
    clearInterval(ticker);ticker=null;releaseWakeLock();
    state='ready';lastCountdownSecond=null;applyMinutes();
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

  startButton.addEventListener('click',startOrResume);
  pauseButton.addEventListener('click',()=>state==='paused'?resumeTimer():pause());
  resetButton.addEventListener('click',returnToSettings);
  minutesInput.addEventListener('change',()=>{if(state!=='running'&&state!=='paused')applyMinutes();});
  minutesInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();minutesInput.blur();applyMinutes();}});
  document.querySelectorAll('.presets button').forEach(button=>button.addEventListener('click',()=>setMinutes(button.dataset.minutes)));
  signalVolume.addEventListener('input',()=>{if(signalGain&&audioContext)signalGain.gain.setTargetAtTime(signalLevel(),audioContext.currentTime,.035);});
  fullscreenButton.addEventListener('click',toggleFullscreen);
  document.addEventListener('fullscreenchange',updateFullscreenButton);
  document.addEventListener('visibilitychange',()=>{if(state==='running')tick();});
  if(navigator.audioSession&&navigator.audioSession.addEventListener){
    navigator.audioSession.addEventListener('statechange',()=>{if(navigator.audioSession.state==='active'&&state==='running'&&audioContext&&audioContext.state==='suspended')audioContext.resume();});
  }
  applyMinutes();render();
})();
