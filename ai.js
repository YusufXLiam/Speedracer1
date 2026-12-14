export function initAiAnalysis(video) {
  const panel = document.createElement('section');
  panel.className = 'card ai-card';
  panel.innerHTML = `
    <div class="ai-head"><div><div class="ai-tag">COMPUTER VISION · PRO</div><h2>KI-Laufanalyse</h2><p class="sub">Pose-Erkennung, Personenverfolgung und perspektivkorrigierte Bodenmessung.</p></div><span class="ai-chip">LOKAL IM BROWSER</span></div>
    <div class="ai-actions"><button class="btn" id="aiLoad">KI-Modell laden</button><button class="btn secondary" id="aiCalibrate" disabled>4 Bodenpunkte setzen</button><button class="btn secondary" id="aiRun" disabled>Präzise Analyse starten</button></div>
    <div class="field"><label for="aiLength">Länge des Boden-Rechtecks (Meter)</label><input id="aiLength" type="number" min="0.5" step="0.1" placeholder="z. B. 20"></div>
    <div class="field"><label for="aiWidth">Breite des Boden-Rechtecks (Meter)</label><input id="aiWidth" type="number" min="0.5" step="0.1" placeholder="z. B. 4"></div>
    <p class="hint">Markiere anschließend im Video die vier Ecken einer rechteckigen Fläche auf dem Boden: vorne links, vorne rechts, hinten rechts, hinten links. Die Maße müssen bekannt sein. Die Fläche sollte möglichst die Laufbahn abdecken.</p>
    <div id="aiStatus" class="status">KI-Modell noch nicht geladen.</div>
    <div class="metrics">
      <div class="metric"><span>Durchschnittstempo</span><strong id="aiAvg">–</strong></div>
      <div class="metric"><span>Höchsttempo (geglättet)</span><strong id="aiMax">–</strong></div>
      <div class="metric"><span>Zurückgelegte Strecke</span><strong id="aiTravel">–</strong></div>
      <div class="metric"><span>Erkannte Videobilder</span><strong id="aiFrames">0</strong></div>
    </div>
    <div class="ai-chart-wrap"><canvas id="aiChart" width="900" height="240" aria-label="Geschwindigkeitsdiagramm"></canvas></div>
    <p class="hint">Die KI schätzt die Bodenposition aus den sichtbaren Füßen. Verdeckte Füße, starke Kamerabewegung, schiefe oder falsch markierte Bodenflächen können die Werte verfälschen. Für beste Ergebnisse: feste Kamera, ganzer Körper sichtbar, gute Beleuchtung und eine rechteckige Kalibrierfläche auf derselben Ebene wie die Laufbahn.</p>
    <button class="btn secondary" id="aiExport" disabled>Messpunkte als CSV exportieren</button>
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
  let landmarker = null, calibrating = false, corners = [], homography = null;
  let samples = [], selectedTrack = null, poseFrames = 0;

  function resizeOverlay() {
    const w = Math.max(1, video.clientWidth), h = Math.max(1, video.clientHeight);
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  }
  function solveLinear(A, b) {
    const n=b.length, m=A.map((row,i)=>[...row,b[i]]);
    for(let c=0;c<n;c++){
      let pivot=c;
      for(let r=c+1;r<n;r++) if(Math.abs(m[r][c])>Math.abs(m[pivot][c])) pivot=r;
      if(Math.abs(m[pivot][c])<1e-10) throw new Error('Die vier Punkte bilden kein brauchbares Rechteck. Bitte neu markieren.');
      [m[c],m[pivot]]=[m[pivot],m[c]];
      const div=m[c][c]; for(let j=c;j<=n;j++) m[c][j]/=div;
      for(let r=0;r<n;r++) if(r!==c){const f=m[r][c];for(let j=c;j<=n;j++)m[r][j]-=f*m[c][j];}
    }
    return m.map(row=>row[n]);
  }
  function makeHomography(src, length, width) {
    const dst=[[0,0],[length,0],[length,width],[0,width]];
    const A=[], b=[];
    for(let i=0;i<4;i++){
      const [x,y]=src[i], [u,v]=dst[i];
      A.push([x,y,1,0,0,0,-u*x,-u*y]); b.push(u);
      A.push([0,0,0,x,y,1,-v*x,-v*y]); b.push(v);
    }
    return [...solveLinear(A,b),1];
  }
  function project(point) {
    if(!homography)return null;
    const [a,b,c,d,e,f,g,h]=homography, {x,y}=point;
    const den=g*x+h*y+1;
    if(Math.abs(den)<1e-9)return null;
    return {x:(a*x+b*y+c)/den,y:(d*x+e*y+f)/den};
  }
  function draw(landmarks=null) {
    resizeOverlay();
    const ctx=overlay.getContext('2d');
    ctx.clearRect(0,0,overlay.width,overlay.height);
    if(landmarks){
      const links=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[27,29],[29,31],[24,26],[26,28],[28,30],[30,32]];
      ctx.lineWidth=Math.max(2,overlay.width/250);ctx.strokeStyle='#b8f34a';ctx.fillStyle='#fff';
      for(const [a,b] of links){const p=landmarks[a],q=landmarks[b];if(p&&q&&(p.visibility??1)>.45&&(q.visibility??1)>.45){ctx.beginPath();ctx.moveTo(p.x*overlay.width,p.y*overlay.height);ctx.lineTo(q.x*overlay.width,q.y*overlay.height);ctx.stroke();}}
      for(const p of landmarks)if((p.visibility??1)>.5){ctx.beginPath();ctx.arc(p.x*overlay.width,p.y*overlay.height,Math.max(2,overlay.width/190),0,Math.PI*2);ctx.fill();}
    }
    corners.forEach((p,i)=>{ctx.fillStyle='#ffcf5a';ctx.beginPath();ctx.arc(p.x*overlay.width,p.y*overlay.height,7,0,Math.PI*2);ctx.fill();ctx.fillText(String(i+1),p.x*overlay.width+9,p.y*overlay.height-9);});
    if(corners.length===4){ctx.strokeStyle='#ffcf5a';ctx.lineWidth=2;ctx.beginPath();corners.forEach((p,i)=>i?ctx.lineTo(p.x*overlay.width,p.y*overlay.height):ctx.moveTo(p.x*overlay.width,p.y*overlay.height));ctx.closePath();ctx.stroke();}
  }
  function chart() {
    const c=$('aiChart'),ctx=c.getContext('2d'),w=c.width,h=c.height;
    ctx.clearRect(0,0,w,h);ctx.strokeStyle='#354638';ctx.lineWidth=1;
    for(let i=1;i<5;i++){const y=20+i*(h-35)/5;ctx.beginPath();ctx.moveTo(42,y);ctx.lineTo(w-12,y);ctx.stroke();}
    const valid=samples.filter(s=>Number.isFinite(s.speed));
    if(valid.length<2){ctx.fillStyle='#9aaba0';ctx.font='20px system-ui';ctx.fillText('Nach der Analyse erscheint hier dein Tempo.',35,120);return;}
    const max=Math.max(1,...valid.map(s=>s.speed))*1.15;
    ctx.strokeStyle='#b8f34a';ctx.lineWidth=4;ctx.beginPath();
    valid.forEach((s,i)=>{const x=42+(w-55)*i/(valid.length-1),y=h-15-(h-35)*s.speed/max;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();
    ctx.fillStyle='#9aaba0';ctx.font='14px system-ui';ctx.fillText('km/h · Zeitverlauf',42,17);ctx.fillText(max.toFixed(1)+' km/h',w-115,17);
  }
  function median(values){const a=[...values].sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:0;}
  function pickPose(poses, previous) {
    if(!poses?.length)return null;
    const candidates=poses.map(p=>{
      const required=[23,24,27,28], confidence=required.reduce((s,i)=>s+(p[i]?.visibility??0),0)/required.length;
      const hip={x:(p[23].x+p[24].x)/2,y:(p[23].y+p[24].y)/2};
      const distance=previous?Math.hypot(hip.x-previous.x,hip.y-previous.y):0;
      return {pose:p,hip,confidence,distance};
    }).filter(x=>x.confidence>.35);
    if(!candidates.length)return null;
    if(previous)return candidates.sort((a,b)=>(a.distance-0.8*(a.confidence-b.confidence))-(b.distance-0.8*(b.confidence-a.confidence)))[0];
    return candidates.sort((a,b)=>b.confidence-a.confidence)[0];
  }
  $('aiLoad').addEventListener('click',async()=>{
    try{
      $('aiLoad').disabled=true;status('Lade MediaPipe Pose Landmarker …');
      const vision=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset=await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
      const options={baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',delegate:'GPU'},runningMode:'VIDEO',numPoses:3,minPoseDetectionConfidence:.55,minPosePresenceConfidence:.55,minTrackingConfidence:.55};
      try{landmarker=await vision.PoseLandmarker.createFromOptions(fileset,options);}
      catch{options.baseOptions.delegate='CPU';landmarker=await vision.PoseLandmarker.createFromOptions(fileset,options);}
      $('aiCalibrate').disabled=false;$('aiRun').disabled=!video.src;
      status('KI-Modell bereit. Video laden und Bodenfläche kalibrieren.','good');
    }catch(e){$('aiLoad').disabled=false;status('KI konnte nicht geladen werden: '+e.message,'error');}
  });
  $('aiCalibrate').addEventListener('click',()=>{
    const length=Number($('aiLength').value),width=Number($('aiWidth').value);
    if(!video.src){status('Bitte zuerst ein Video laden.','warn');return;}
    if(!(length>0&&width>0)){status('Bitte Länge und Breite der bekannten Bodenfläche eingeben.','warn');return;}
    corners=[];homography=null;calibrating=true;
    status('Markiere vier Bodenecken in Reihenfolge: vorne links → vorne rechts → hinten rechts → hinten links.','warn');
  });
  overlay.addEventListener('click',e=>{
    if(!calibrating)return;
    const r=overlay.getBoundingClientRect();
    corners.push({x:(e.clientX-r.left)/r.width*video.videoWidth,y:(e.clientY-r.top)/r.height*video.videoHeight});
    draw();
    if(corners.length===4){
      try{
        homography=makeHomography(corners,Number($('aiLength').value),Number($('aiWidth').value));
        calibrating=false;$('aiRun').disabled=false;
        status('Perspektiv-Kalibrierung gesetzt. Achte darauf, dass die Laufbahn innerhalb der markierten Bodenfläche liegt.','good');
      }catch(err){corners=[];calibrating=false;draw();status(err.message,'error');}
    }else status('Punkt '+corners.length+' von 4 markiert.','warn');
  });
  video.addEventListener('loadedmetadata',()=>{$('aiRun').disabled=!landmarker||!homography;});
  $('aiRun').addEventListener('click',async()=>{
    if(!landmarker||!video.src||!homography){status('Bitte KI laden, Video wählen und die Bodenfläche kalibrieren.','error');return;}
    const oldTime=video.currentTime,wasPaused=video.paused,duration=video.duration;
    if(!Number.isFinite(duration)||duration<=0){status('Videolänge konnte nicht gelesen werden.','error');return;}
    samples=[];selectedTrack=null;poseFrames=0;$('aiRun').disabled=true;$('aiExport').disabled=true;
    const interval=1/8,total=Math.ceil(duration/interval);
    const seek=t=>new Promise((resolve,reject)=>{
      if(Math.abs(video.currentTime-t)<.002){resolve();return;}
      const done=()=>{clearTimeout(timer);resolve();};
      const timer=setTimeout(()=>{video.removeEventListener('seeked',done);reject(new Error('Video konnte nicht schnell genug gelesen werden.'));},5000);
      video.addEventListener('seeked',done,{once:true});video.currentTime=t;
    });
    try{
      video.pause();
      for(let i=0;i<total;i++){
        const t=Math.min(i*interval,Math.max(0,duration-.001));
        await seek(t);
        const result=landmarker.detectForVideo(video,Math.round(t*1000));
        const picked=pickPose(result.landmarks,selectedTrack);
        if(picked){
          selectedTrack=picked.hip;poseFrames++;
          const feet=[picked.pose[27],picked.pose[28]].filter(p=>(p.visibility??0)>.45);
          const foot=feet.length?{x:feet.reduce((s,p)=>s+p.x,0)/feet.length*video.videoWidth,y:feet.reduce((s,p)=>s+p.y,0)/feet.length*video.videoHeight}:null;
          const ground=foot?project(foot):null;
          samples.push({time:t,x:ground?.x??null,y:ground?.y??null,confidence:picked.confidence,speed:null});
          draw(picked.pose);
        }else samples.push({time:t,x:null,y:null,confidence:0,speed:null});
        if(i%10===0){$('aiFrames').textContent=String(poseFrames);status('Analysiere '+Math.round((i+1)/total*100)+' % · erkannte Posen: '+poseFrames);}
      }
      const raw=[];
      for(let i=1;i<samples.length;i++){
        const a=samples[i-1],b=samples[i],dt=b.time-a.time;
        if(a.x!==null&&b.x!==null&&dt>0){
          const displacement=Math.hypot(b.x-a.x,b.y-a.y);
          const speed=displacement/dt*3.6;
          raw.push({index:i,speed});
        }
      }
      for(const item of raw){
        const nearby=raw.filter(v=>Math.abs(v.index-item.index)<=2).map(v=>v.speed);
        samples[item.index].speed=median(nearby);
      }
      let distance=0,speedSum=0,speedCount=0,max=0;
      for(let i=1;i<samples.length;i++){
        const a=samples[i-1],b=samples[i],dt=b.time-a.time;
        if(a.x!==null&&b.x!==null&&dt>0){
          const d=Math.hypot(b.x-a.x,b.y-a.y);distance+=d;
          if(b.speed!==null&&b.speed<45){speedSum+=b.speed;speedCount++;max=Math.max(max,b.speed);}
        }
      }
      const avg=speedCount?speedSum/speedCount:0;
      $('aiAvg').textContent?$('aiAvg').textContent=speedCount?avg.toFixed(2)+' km/h':'–':null;
      $('aiMax').textContent=speedCount?max.toFixed(2)+' km/h':'–';
      $('aiTravel').textContent=distance.toFixed(2)+' m';
      $('aiFrames').textContent=String(poseFrames);chart();$('aiExport').disabled=!samples.length;
      status('Analyse fertig. '+poseFrames+' Bilder mit erkennbarer Pose. Werte bleiben KI-Schätzungen und sollten mit einer bekannten Strecke gegengeprüft werden.','good');
    }catch(e){status('Analysefehler: '+e.message,'error');}
    finally{video.currentTime=oldTime;if(!wasPaused)await video.play().catch(()=>{});$('aiRun').disabled=false;}
  });
  $('aiExport').addEventListener('click',()=>{
    const rows=[['Zeit_s','Position_X_m','Position_Y_m','Geschwindigkeit_kmh','Pose_Vertrauen'],...samples.map(s=>[s.time.toFixed(3),s.x??'',s.y??'',s.speed??'',s.confidence.toFixed(3)])];
    const blob=new Blob(['\ufeff'+rows.map(r=>r.join(';')).join('\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='speed-racer-ki-analyse.csv';a.click();URL.revokeObjectURL(url);
  });
  chart();
  return {getSamples:()=>samples};
}
