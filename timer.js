(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const minutesInput=$('minutes-input');
  const clockValue=$('clock-value');
  const clockPanel=document.querySelector('.clock-panel');
  const statusText=$('status-text');
  const progressFill=$('progress-fill');
  const progressTrack=document.querySelector('.progress-track');
  const progressPercent=$('progress-percent');
  const progressCaption=$('progress-caption');
  const startButton=$('start-button');
  const startLabel=$('start-label');
  const pauseButton=$('pause-button');
  const pauseLabel=$('pause-label');
  const resetButton=$('reset-button');
  const finalCall=$('final-call');
  const volumeRange=$('volume-range');
  const fullscreenButton=$('fullscreen-button');
  const toastElement=$('toast');

  let audioContext=null;
  let masterGain=null;
  let totalMs=7*60*1000;
  let remainingMs=totalMs;
  let deadline=0;
  let ticker=null;
  let state='ready';
  let lastCountdownSecond=null;
  let wakeLock=null;
  let toastTimer=null;
  let lastPlayBuffer=null;
  const lastPlayAssetBytes=fetch('assets/timer/last-one-play.wav').then(response=>response.ok?response.arrayBuffer():null).catch(()=>null);

  function currentVolume(){return Math.max(0,Math.min(1,Number(volumeRange.value)||0));}
  function showToast(text){
    toastElement.textContent=text;
    toastElement.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>toastElement.classList.remove('show'),3300);
  }
  function formatTime(ms){
    const seconds=Math.max(0,Math.ceil(ms/1000));
    const minutes=Math.floor(seconds/60);
    const sec=seconds%60;
    if(minutes>=60){const hours=Math.floor(minutes/60),mins=minutes%60;return String(hours).padStart(2,'0')+':'+String(mins).padStart(2,'0')+':'+String(sec).padStart(2,'0');}
    return String(minutes).padStart(2,'0')+':'+String(sec).padStart(2,'0');
  }
  function updateProgress(){
    const pct=totalMs?Math.max(0,Math.min(100,remainingMs/totalMs*100)):100;
    progressFill.style.width=pct+'%';
    progressPercent.textContent=Math.round(pct)+'%';
    progressTrack.setAttribute('aria-valuenow',String(Math.round(pct)));
  }
  function render(){
    clockValue.textContent=formatTime(remainingMs);
    updateProgress();
    clockPanel.classList.toggle('running',state==='running');
    clockPanel.classList.toggle('warning',state==='running'&&remainingMs<=5000&&remainingMs>0);
    clockPanel.classList.toggle('finished',state==='finished');
    minutesInput.disabled=state==='running'||state==='paused';
    document.querySelectorAll('.presets button').forEach(button=>button.disabled=state==='running'||state==='paused');
    startButton.disabled=state==='running'||state==='finished';
    startLabel.textContent=state==='paused'?'再開':state==='finished'?'終了':'スタート';
    pauseButton.disabled=state!=='running';
    pauseLabel.textContent='一時停止';
    statusText.textContent=state==='running'?'LIVE':state==='paused'?'PAUSED':state==='finished'?'TIME UP':'READY';
    progressCaption.textContent=state==='running'?(remainingMs<=5000?'FINAL COUNTDOWN':'MATCH IN PROGRESS'):state==='paused'?'TIMER PAUSED':state==='finished'?'FINAL PLAY':'READY TO PLAY';
    $('start-button').setAttribute('aria-label',startLabel.textContent+' タイマー');
  }
  async function ensureAudio(){
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)throw new Error('このブラウザはタイマー音に対応していません');
    if(!audioContext){
      audioContext=new Context();
      masterGain=audioContext.createGain();
      masterGain.gain.value=currentVolume();
      masterGain.connect(audioContext.destination);
    }
    const unlock=audioContext.state==='suspended'?audioContext.resume():Promise.resolve();
    const loadClip=lastPlayBuffer?Promise.resolve():lastPlayAssetBytes.then(bytes=>{
      if(!bytes||lastPlayBuffer)return;
      return audioContext.decodeAudioData(bytes.slice(0)).then(buffer=>{lastPlayBuffer=buffer;});
    }).catch(()=>{});
    await Promise.all([unlock,loadClip]);
  }
  function tone(frequency,duration,volume,shape){
    if(!audioContext||!masterGain)return;
    const now=audioContext.currentTime;
    const oscillator=audioContext.createOscillator();
    const envelope=audioContext.createGain();
    oscillator.type=shape||'sine';
    oscillator.frequency.setValueAtTime(frequency,now);
    envelope.gain.setValueAtTime(.0001,now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(.002,volume),now+.012);
    envelope.gain.setValueAtTime(Math.max(.002,volume),now+Math.max(.02,duration-.045));
    envelope.gain.exponentialRampToValueAtTime(.0001,now+duration);
    oscillator.connect(envelope);envelope.connect(masterGain);
    oscillator.start(now);oscillator.stop(now+duration+.02);
  }
  function whistle(duration){
    if(!audioContext||!masterGain)return;
    const now=audioContext.currentTime;
    const length=duration||.78;
    [2050,2670].forEach((frequency,index)=>{
      const oscillator=audioContext.createOscillator();
      const envelope=audioContext.createGain();
      const wobble=audioContext.createOscillator();
      const wobbleGain=audioContext.createGain();
      oscillator.type=index?'triangle':'sine';
      oscillator.frequency.setValueAtTime(frequency,now);
      wobble.type='sine';wobble.frequency.value=7.2;wobbleGain.gain.value=24;
      wobble.connect(wobbleGain);wobbleGain.connect(oscillator.frequency);
      envelope.gain.setValueAtTime(.0001,now);
      envelope.gain.exponentialRampToValueAtTime(index?.13:.23,now+.035);
      envelope.gain.setValueAtTime(index?.13:.23,now+length-.12);
      envelope.gain.exponentialRampToValueAtTime(.0001,now+length);
      oscillator.connect(envelope);envelope.connect(masterGain);
      wobble.start(now);oscillator.start(now);wobble.stop(now+length);oscillator.stop(now+length+.02);
    });
  }
  function countdownCue(second){
    const frequency=880+(5-second)*105;
    tone(frequency,.12,.68,'triangle');
    if(second===1)setTimeout(()=>tone(1530,.17,.8,'triangle'),145);
  }
  function speakLastPlay(){
    if(lastPlayBuffer&&audioContext&&masterGain){
      const source=audioContext.createBufferSource();
      source.buffer=lastPlayBuffer;
      source.connect(masterGain);
      source.start();
      return;
    }
    if(!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window)){
      tone(980,.24,.8,'triangle');setTimeout(()=>tone(1220,.24,.8,'triangle'),290);setTimeout(()=>tone(1580,.52,.85,'triangle'),580);
      showToast('音声合成に非対応のため、終了合図音でお知らせしました');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance=new SpeechSynthesisUtterance('ラストワンプレー');
    utterance.lang='ja-JP';utterance.rate=.9;utterance.pitch=1;utterance.volume=Math.max(.2,currentVolume());
    const voices=window.speechSynthesis.getVoices();
    const japanese=voices.find(voice=>/^ja([-_]|$)/i.test(voice.lang));
    if(japanese)utterance.voice=japanese;
    window.speechSynthesis.speak(utterance);
  }
  function applyMinutes(){
    const value=Number(minutesInput.value);
    if(!Number.isFinite(value)||value<=0){showToast('1分未満の小数を含め、0より大きい分数を入力してください');minutesInput.focus();return false;}
    totalMs=Math.round(value*60*1000);
    remainingMs=totalMs;
    document.querySelectorAll('.presets button').forEach(button=>button.classList.toggle('selected',Number(button.dataset.minutes)===value));
    finalCall.textContent='ラストワンプレー';
    finalCall.style.display='';
    render();
    return true;
  }
  function startTicker(){
    clearInterval(ticker);
    ticker=setInterval(tick,80);
    tick();
  }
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
  async function releaseWakeLock(){
    if(wakeLock){try{await wakeLock.release();}catch(_){}wakeLock=null;}
  }
  async function startOrResume(){
    if(state==='finished')return;
    try{await ensureAudio();}catch(error){showToast(error.message||'音声を有効にできませんでした');return;}
    if(state==='paused'){
      deadline=Date.now()+remainingMs;state='running';lastCountdownSecond=null;
      whistle(.48);requestWakeLock();startTicker();render();showToast('タイマーを再開しました');return;
    }
    if(!applyMinutes())return;
    lastCountdownSecond=null;deadline=Date.now()+remainingMs;state='running';
    whistle(.78);requestWakeLock();startTicker();render();
  }
  function pause(){
    if(state!=='running')return;
    remainingMs=Math.max(0,deadline-Date.now());
    clearInterval(ticker);ticker=null;state='paused';releaseWakeLock();render();
  }
  function finish(){
    if(state==='finished')return;
    clearInterval(ticker);ticker=null;remainingMs=0;state='finished';
    releaseWakeLock();render();
    whistle(.62);
    setTimeout(speakLastPlay,160);
    showToast('試合時間終了 — ラストワンプレー');
  }
  function reset(){
    clearInterval(ticker);ticker=null;
    if('speechSynthesis' in window)window.speechSynthesis.cancel();
    releaseWakeLock();state='ready';lastCountdownSecond=null;
    applyMinutes();
    render();
  }
  function setMinutes(value){
    if(state==='running'||state==='paused')return;
    minutesInput.value=String(value);applyMinutes();
  }
  async function toggleFullscreen(){
    try{
      if(!document.fullscreenElement){
        const target=document.documentElement;
        if(target.requestFullscreen)await target.requestFullscreen();
        if(screen.orientation&&screen.orientation.lock){try{await screen.orientation.lock('landscape');}catch(_){}}
      }else if(document.exitFullscreen){await document.exitFullscreen();}
    }catch(_){showToast('全画面表示はこのブラウザでは利用できません');}
    updateFullscreenButton();
  }
  function updateFullscreenButton(){
    const active=!!document.fullscreenElement;
    fullscreenButton.innerHTML=active?'<span aria-hidden="true">⤢</span><b>解除</b>':'<span aria-hidden="true">⛶</span><b>全画面</b>';
    fullscreenButton.setAttribute('aria-label',active?'全画面表示を解除する':'全画面表示にする');
  }

  startButton.addEventListener('click',startOrResume);
  pauseButton.addEventListener('click',pause);
  resetButton.addEventListener('click',reset);
  minutesInput.addEventListener('change',()=>{if(state!=='running'&&state!=='paused')applyMinutes();});
  minutesInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();minutesInput.blur();applyMinutes();}});
  document.querySelectorAll('.presets button').forEach(button=>button.addEventListener('click',()=>setMinutes(button.dataset.minutes)));
  volumeRange.addEventListener('input',()=>{if(masterGain)masterGain.gain.setTargetAtTime(currentVolume(),audioContext.currentTime,.025);});
  fullscreenButton.addEventListener('click',toggleFullscreen);
  document.addEventListener('fullscreenchange',updateFullscreenButton);
  document.addEventListener('visibilitychange',()=>{if(state==='running')tick();});
  if('speechSynthesis' in window)window.speechSynthesis.getVoices();
  applyMinutes();render();
})();
