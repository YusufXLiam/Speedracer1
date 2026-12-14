import { supabase } from './supabase.js';
import { initAiAnalysis } from './ai.js';

const $ = (id) => document.getElementById(id);
const video = $('preview');
initAiAnalysis(video);
let objectUrl = null;
let startSeconds = null;
let endSeconds = null;
let currentUser = null;
let latestRun = null;

function showStatus(id, message, type = '') {
  const el = $(id);
  el.textContent = message;
  el.className = 'status' + (type ? ' ' + type : '');
}
function timeLabel(value) {
  if (value === null || !Number.isFinite(value)) return '–';
  return value.toFixed(2) + ' s';
}
function resetResult() {
  $('result').hidden = true;
  $('saveRun').disabled = true;
  latestRun = null;
}
function updateMarks() {
  $('startTime').textContent = timeLabel(startSeconds);
  $('endTime').textContent = timeLabel(endSeconds);
  $('calculate').disabled = !(startSeconds !== null && endSeconds !== null);
}
$('videoFile').addEventListener('change', () => {
  const file = $('videoFile').files?.[0];
  if (!file) return;
  if (!file.type.startsWith('video/')) {
    showStatus('analysisStatus', 'Bitte wähle eine Videodatei aus.', 'error');
    return;
  }
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  video.src = objectUrl;
  video.style.display = 'block';
  video.load();
  startSeconds = null;
  endSeconds = null;
  resetResult();
  $('markStart').disabled = false;
  $('markEnd').disabled = false;
  updateMarks();
  showStatus('analysisStatus', 'Video bereit. Spiele es ab und markiere Start und Ziel.');
});
$('markStart').addEventListener('click', () => {
  if (!video.src || !Number.isFinite(video.currentTime)) return;
  startSeconds = video.currentTime;
  endSeconds = null;
  resetResult();
  updateMarks();
  showStatus('analysisStatus', 'Start bei ' + timeLabel(startSeconds) + ' markiert.');
});
$('markEnd').addEventListener('click', () => {
  if (!video.src || !Number.isFinite(video.currentTime)) return;
  endSeconds = video.currentTime;
  resetResult();
  updateMarks();
  if (startSeconds !== null && endSeconds <= startSeconds) {
    showStatus('analysisStatus', 'Die Zielzeit muss nach der Startzeit liegen. Markiere das Ziel erneut.', 'error');
  } else {
    showStatus('analysisStatus', 'Ziel bei ' + timeLabel(endSeconds) + ' markiert.');
  }
});
$('calculate').addEventListener('click', () => {
  const distance = Number($('distance').value);
  const elapsed = endSeconds - startSeconds;
  if (!(distance > 0) || !Number.isFinite(distance)) {
    showStatus('analysisStatus', 'Bitte gib eine Strecke größer als 0 Meter ein.', 'error'); return;
  }
  if (!(elapsed > 0)) {
    showStatus('analysisStatus', 'Bitte markiere Start und Ziel in der richtigen Reihenfolge.', 'error'); return;
  }
  const mps = distance / elapsed;
  const kmh = mps * 3.6;
  latestRun = {
    distance_m: Number(distance.toFixed(2)),
    elapsed_s: Number(elapsed.toFixed(3)),
    average_speed_kmh: Number(kmh.toFixed(2)),
    max_speed_kmh: null,
    camera_type: 'unknown',
    notes: 'Manuell markierte Start- und Zielzeitpunkte'
  };
  $('avg').textContent = kmh.toFixed(2) + ' km/h';
  $('elapsed').textContent = elapsed.toFixed(2) + ' s';
  $('distanceOut').textContent = distance.toFixed(2) + ' m';
  $('mps').textContent = mps.toFixed(2);
  $('result').hidden = false;
  $('saveRun').disabled = !currentUser;
  showStatus('analysisStatus', 'Berechnung fertig. Das ist die Durchschnittsgeschwindigkeit zwischen deinen Markierungen.', 'good');
});
$('csv').addEventListener('click', () => {
  if (!latestRun) return;
  const rows = [['Strecke (m)','Zeit (s)','Durchschnitt (km/h)','Messmethode'],[latestRun.distance_m,latestRun.elapsed_s,latestRun.average_speed_kmh,'Manuelle Markierung']];
  const csv = rows.map(row => row.map(v => '"' + String(v).replaceAll('"','""') + '"').join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], {type:'text/csv;charset=utf-8'}));
  a.download = 'speed-racer-ergebnis.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});
$('print').addEventListener('click', () => window.print());

async function loadHistory() {
  if (!currentUser) return;
  $('historyBox').hidden = false;
  const { data, error } = await supabase.from('speed_runs')
    .select('id,created_at,distance_m,elapsed_s,average_speed_kmh')
    .order('created_at', {ascending:false}).limit(10);
  if (error) {
    $('historyList').textContent = 'Historie nicht verfügbar. Prüfe, ob du supabase/schema.sql im SQL Editor ausgeführt hast.';
    return;
  }
  if (!data?.length) {
    $('historyList').textContent = 'Noch keine gespeicherten Läufe.';
    return;
  }
  $('historyList').replaceChildren(...data.map(run => {
    const item = document.createElement('div');
    item.className = 'history-item';
    const date = document.createElement('span');
    date.textContent = new Date(run.created_at).toLocaleString('de-DE');
    const value = document.createElement('strong');
    value.textContent = Number(run.average_speed_kmh).toFixed(2) + ' km/h';
    item.append(date, value);
    return item;
  }));
}
async function refreshAuth(session) {
  currentUser = session?.user ?? null;
  $('signedOut').hidden = !!currentUser;
  $('signedIn').hidden = !currentUser;
  $('historyBox').hidden = !currentUser;
  if (currentUser) {
    $('userLabel').textContent = 'Angemeldet: ' + (currentUser.email || 'Konto');
    $('saveRun').disabled = !latestRun;
    await loadHistory();
  } else {
    $('saveRun').disabled = true;
  }
}
$('signUp').addEventListener('click', async () => {
  const email = $('email').value.trim();
  const password = $('password').value;
  if (!email || password.length < 6) {
    showStatus('authStatus', 'Gib eine gültige E-Mail und ein Passwort mit mindestens 6 Zeichen ein.', 'error'); return;
  }
  const { data, error } = await supabase.auth.signUp({email,password});
  if (error) { showStatus('authStatus', error.message, 'error'); return; }
  if (data.session) {
    await refreshAuth(data.session);
    showStatus('authStatus', 'Konto erstellt und angemeldet.', 'good');
  } else {
    showStatus('authStatus', 'Konto angelegt. Prüfe deine E-Mail, falls die Bestätigung aktiviert ist.', 'good');
  }
});
$('signIn').addEventListener('click', async () => {
  const email = $('email').value.trim();
  const password = $('password').value;
  const { data, error } = await supabase.auth.signInWithPassword({email,password});
  if (error) { showStatus('authStatus', error.message, 'error'); return; }
  await refreshAuth(data.session);
  showStatus('authStatus', 'Du bist angemeldet.', 'good');
});
$('signOut').addEventListener('click', async () => {
  const { error } = await supabase.auth.signOut();
  if (error) { showStatus('authStatus', error.message, 'error'); return; }
  await refreshAuth(null);
  showStatus('authStatus', 'Du wurdest abgemeldet.');
});
$('saveRun').addEventListener('click', async () => {
  if (!currentUser || !latestRun) return;
  const { error } = await supabase.from('speed_runs').insert({
    ...latestRun,
    user_id: currentUser.id
  });
  if (error) {
    showStatus('authStatus', 'Speichern fehlgeschlagen. Prüfe die SQL-Tabelle und RLS-Regeln: ' + error.message, 'error');
    return;
  }
  showStatus('authStatus', 'Ergebnis sicher in deinem Konto gespeichert.', 'good');
  await loadHistory();
});
supabase.auth.onAuthStateChange((_event, session) => {
  // Avoid awaiting Supabase calls inside the auth callback.
  setTimeout(() => refreshAuth(session), 0);
});
try {
  const { data: { session } } = await supabase.auth.getSession();
  await refreshAuth(session);
  showStatus('supabaseStatus', 'Supabase-Client geladen. Datenbankzugriff wird bei Bedarf geprüft.', 'good');
} catch (error) {
  showStatus('supabaseStatus', 'Supabase-Verbindung fehlgeschlagen: ' + error.message, 'error');
}
