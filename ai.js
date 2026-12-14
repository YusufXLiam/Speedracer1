export function initAiAnalysis(video) {
  const panel = document.createElement('section');
  panel.className = 'card ai-card';
  panel.innerHTML = `
    <div class="ai-head"><div><div class="ai-tag">COMPUTER VISION</div><h2>KI-Laufanalyse</h2><p class="sub">Personenerkennung, Pose-Tracking und Bewegungsdaten direkt in deinem Browser.</p></div><span class="ai-chip">BETA · LOKAL</span></div>
    <div class="ai-actions"><button class="btn" id="aiLoad">KI-Modell laden</button><button class="btn secondary" id="aiCalibrate" disabled>Referenz markieren</button><button class="btn secondary" id="aiRun" disabled>Video analysieren</button></div>
    <div class="field"><label for="aiDistance">Bekannte Referenzlänge zwischen zwei Punkten (Meter)</label><input id="aiDistance" type="number" min="0.1" step="0.1" placeholder="z. B. 5"></div>
    <p class="hint">Nach dem Laden zwei Punkte einer bekannten Strecke im Videobild antippen. Die Referenz muss möglichst auf derselben Bodenebene wie der Läufer liegen.</p>
    <div id="aiStatus" class="status">KI-Modell noch nicht geladen.</div>
    <div class="metrics">
      <div class="metric"><span>KI-Durchschnitt</span><strong id="aiAvg">–</strong></div>
      <div class="metric"><span>KI-Höchstwert</span><strong id="aiMax">–</strong></div>
      <div class="metric"><span>Schrittfrequenz¹</span><strong id="aiCadence">–</strong></div>
      <div class="metric"><span>Erkannte Bilder</span><strong id="aiFrames">0</strong></div>
    </div>
    <div class="ai-chart-wrap"><canvas id="aiChart" width="900" height="220" aria-label="Geschwindigkeitsdiagramm"></canvas></div>
    <p class="hint">¹ Schrittfrequenz ist eine Schätzung aus den sichtbaren Fußbewegungen. Geschwindigkeit ist eine 2D-Schätzung und nur bei stabiler Kamera, passender Kalibrierung und ähnlicher Lauftiefe brauchbar.</p>
    <button class="btn secondary" id="aiExport" disabled>KI-Daten als CSV exportieren</button>
  `;
  video.insertAdjacentElement('afterend', panel);

  const overlay = document.createElement('canvas');
  overlay.id = 'poseOverlay';
  const frame = document.createElement('div');
  frame.className = 'video-frame';
  video.parentNode.insertBefore(frame, video);
  frame.append(video, overlay);
  const $ = id => document.getElementById(id);
  const status = (msg, type='') => { $('aiStatus').textContent = msg; $('aiStatus').className = 'status' + (type ? ' '+type : ''); };
  let landmarker = null, calibrating = false, points = [], pxPerMeter = null, samples = [], poseFrames = 0, lastPose = null, lastPoseAt = null;
  video.addEventListener('loadedmetadata', () => { if (landmarker) $('aiRun').disabled = false; });

  function resizeOverlay() {
    const w = Math.max(1, video.clientWidth), h = Math.max(1, video.clientHeight);
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  }
  function drawPose(landmarks) {
    resizeOverlay();
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0,0,overlay.width,overlay.height);
    if (!landmarks) return;
    const links = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[27,29],[29,31],[24,26],[26,28],[28,30],[30,32]];
    ctx.lineWidth = Math.max(2, overlay.width/250); ctx.strokeStyle = '#b8f34a'; ctx.fillStyle = '#fff';
    for (const [a,b] of links) {
      const p=landmarks[a], q=landmarks[b];
      if (p && q && (p.visibility ?? 1)>.35 && (q.visibility ?? 1)>.35) {
        ctx.beginPath(); ctx.moveTo(p.x*overlay.width,p.y*overlay.height); ctx.lineTo(q.x*overlay.width,q.y*overlay.height); ctx.stroke();
      }
    }
    for (const p of landmarks) if ((p.visibility ?? 1)>.4) {
      ctx.beginPath(); ctx.arc(p.x*overlay.width,p.y*overlay.height,Math.max(2,overlay.width/180),0,Math.PI*2); ctx.fill();
    }
    points.forEach((p,i)=>{ctx.fillStyle=i===0?'#ffcf5a':'#ff7777';ctx.beginPath();ctx.arc(p.x*overlay.width,p.y*overlay.height,7,0,Math.PI*2);ctx.fill();});
  }
  function choosePose(poses, previous) {
    if (!poses?.length) return null;
    const center = p => ({x:(p[23].x+p[24].x)/2,y:(p[23].y+p[24].y)/2});
    if (previous) return poses.map(p=>({p,d:Math.hypot(center(p).x-previous.x,center(p).y-previous.y)})).sort((a,b)=>a.d-b.d)[0].p;
    return poses.map(p=>({p,score:[11,12,23,24].reduce((s,i)=>s+(p[i]?.visibility??0),0)})).sort((a,b)=>b.score-a.score)[0].p;
  }
  function drawChart() {
    const c=$('aiChart'),ctx=c.getContext('2d'),w=c.width,h=c.height;
    ctx.clearRect(0,0,w,h); ctx.strokeStyle='#40513f';ctx.lineWidth=1;
    for(let i=1;i<5;i++){const y=i*h/5;ctx.beginPath();ctx.moveTo(35,y);ctx.lineTo(w-10,y);ctx.stroke();}
    if(samples.length<2){ctx.fillStyle='#9aaba0';ctx.font='20px system-ui';ctx.fillText('Nach der Analyse erscheint hier dein Tempo.',35,110);return;}
    const vals=samples.filter(s=>Number.isFinite(s.speed)).map(s=>s.speed);
    const max=Math.max(1,...vals)*1.15;
    ctx.strokeStyle='#b8f34a';ctx.lineWidth=4;ctx.beginPath();
    samples.forEach((s,i)=>{const x=35+(w-50)*i/(samples.length-1),y=h-15-(h-35)*(s.speed/max);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});
    ctx.stroke();ctx.fillStyle='#9aaba0';ctx.font='14px system-ui';ctx.fillText('km/h · Zeitverlauf',35,20);ctx.fillText(max.toFixed(1)+' km/h',w-110,20);
  }
  $('aiLoad').addEventListener('click', async()=>{
    try {
      $('aiLoad').disabled=true; status('Lade das kostenlose Pose-Modell …');
      const vision=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset=await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
      try {
        landmarker=await vision.PoseLandmarker.createFromOptions(fileset,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',delegate:'GPU'},runningMode:'VIDEO',numPoses:4, minPoseDetectionConfidence:.45,minPosePresenceConfidence:.45,minTrackingConfidence:.45});
      } catch {
        landmarker=await vision.PoseLandmarker.createFromOptions(fileset,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},runningMode:'VIDEO',numPoses:4,minPoseDetectionConfidence:.45,minPosePresenceConfidence:.45,minTrackingConfidence:.45});
      }
      $('aiCalibrate').disabled=false; $('aiRun').disabled=!video.src; status('KI bereit. Lade ein Video und kalibriere eine bekannte Strecke.','good');
    } catch(e) { $('aiLoad').disabled=false; status('KI konnte nicht geladen werden: '+e.message+' Prüfe deine Internetverbindung oder nutze einen aktuellen Browser.','error'); }
  });
  $('aiCalibrate').addEventListener('click',()=>{
    if(!video.src){status('Bitte zuerst ein Video laden.','warn');return;}
    const d=Number($('aiDistance').value);
    if(!(d>0)){status('Bitte zuerst die bekannte Referenzlänge in Metern eingeben.','warn');return;}
    calibrating=true;points=[];status('Tippe jetzt nacheinander auf die zwei Endpunkte der bekannten Strecke im Videobild.','warn');
  });
  overlay.addEventListener('click',e=>{
    if(!calibrating)return;
    const r=overlay.getBoundingClientRect();
    points.push({x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height});
    drawPose(lastPose);
    if(points.length===2){
      const dist=Math.hypot((points[0].x-points[1].x)*overlay.width,(points[0].y-points[1].y)*overlay.height);
      pxPerMeter=dist/Number($('aiDistance').value);calibrating=false;
      $('aiRun').disabled=false;status('Kalibrierung gesetzt: '+pxPerMeter.toFixed(1)+' Bildpunkte pro Meter.','good');
    } else status('Erster Punkt markiert. Tippe auf den zweiten Endpunkt.','warn');
  });
  $('aiRun').addEventListener('click',async()=>{
    if(!landmarker||!video.src||!(pxPerMeter>0)){status('Modell, Video und Kalibrierung werden benötigt.','error');return;}
    const oldTime=video.currentTime, wasPaused=video.paused;
    samples=[];poseFrames=0;lastPose=null;lastPoseAt=null;$('aiRun').disabled=true;$('aiExport').disabled=true;
    const duration=video.duration;
    if(!Number.isFinite(duration)||duration<=0){status('Videolänge konnte nicht gelesen werden.','error');$('aiRun').disabled=false;return;}
    const step=1/6, total=Math.ceil(duration/step);
    const seekTo=t=>new Promise(resolve=>{
      if(Math.abs(video.currentTime-t)<.001){resolve();return;}
      const done=()=>resolve();video.addEventListener('seeked',done,{once:true});video.currentTime=t;
    });
    try {
      video.pause();
      for(let i=0;i<total;i++){
        const t=Math.min(i*step,Math.max(0,duration-.01));
        await seekTo(t);
        const result=landmarker.detectForVideo(video,Math.round(t*1000));
        const pose=choosePose(result.landmarks,lastPose?{x:(lastPose[23].x+lastPose[24].x)/2,y:(lastPose[23].y+lastPose[24].y)/2}:null);
        if(pose){
          const hip={x:(pose[23].x+pose[24].x)/2,y:(pose[23].y+pose[24].y)/2};
          const ankles=[pose[27],pose[28]].filter(p=>(p.visibility??0)>.4);
          let speed=0;
          if(lastPose&&lastPoseAt!==null){
            const prev={x:(lastPose[23].x+lastPose[24].x)/2,y:(lastPose[23].y+lastPose[24].y)/2};
            const dt=Math.max(.001,t-lastPoseAt);
            const dx=(hip.x-prev.x)*overlay.width,dy=(hip.y-prev.y)*overlay.height;
            speed=Math.hypot(dx,dy)/pxPerMeter/dt*3.6;
          }
          samples.push({time:t,speed,hipX:hip.x,hipY:hip.y,ankleY:ankles.length?ankles.reduce((s,p)=>s+p.y,0)/ankles.length:null});
          lastPose=pose;lastPoseAt=t;poseFrames++;drawPose(pose);
        } else samples.push({time:t,speed:0,hipX:null,hipY:null,ankleY:null});
        if(i%12===0){$('aiFrames').textContent=String(poseFrames);status('Analysiere Video: '+Math.round((i+1)/total*100)+' % · erkannte Posen: '+poseFrames);}
      }
      const speeds=samples.map(s=>s.speed).filter(s=>s>0&&Number.isFinite(s));
      const avg=speeds.length?speeds.reduce((a,b)=>a+b,0)/speeds.length:0,max=speeds.length?Math.max(...speeds):0;
      $('aiAvg').textContent=speeds.length?avg.toFixed(2)+' km/h':'–';
      $('aiMax').textContent=speeds.length?max.toFixed(2)+' km/h':'–';
      const foot=samples.map(s=>s.ankleY).filter(v=>v!==null);
      let peaks=0;for(let i=2;i<foot.length;i++)if(foot[i-1]<foot[i-2]&&foot[i-1]<foot[i])peaks++;
      const mins=samples.length?Math.max(1,(samples[samples.length-1].time-samples[0].time)/60):1;
      $('aiCadence').textContent=foot.length>8?Math.round(peaks/mins)+' /min':'–';
      $('aiFrames').textContent=String(poseFrames);drawChart();$('aiExport').disabled=!samples.length;
      status('Analyse fertig. '+poseFrames+' Bilder mit erkennbarer Pose. Werte sind Schätzungen, keine geeichte Messung.','good');
      video.currentTime=oldTime;if(!wasPaused)await video.play().catch(()=>{});
    } catch(e){status('Analysefehler: '+e.message,'error');}
    finally{$('aiRun').disabled=false;}
  });
  $('aiExport').addEventListener('click',()=>{
    const rows=[['Zeit_s','Geschwindigkeit_kmh','Hüfte_X','Hüfte_Y'],...samples.map(s=>[s.time.toFixed(3),s.speed.toFixed(3),s.hipX??'',s.hipY??''])];
    const blob=new Blob(['\ufeff'+rows.map(r=>r.join(';')).join('\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='speed-racer-ki-analyse.csv';a.click();URL.revokeObjectURL(url);
  });
  drawChart();
  return { getSamples:()=>samples };
}
