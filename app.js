import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
import { D } from './data.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const configured = SUPABASE_URL.includes('supabase.co') && !SUPABASE_ANON_KEY.startsWith('YOUR_');
const sb = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const IT = Object.fromEntries(D.items.map(i => [i.id, i])),
      SECS = D.secs,
      LV = ['مبتدئ', 'متوسط', 'متقدم'];

// ربط الآيات بأمثلة الدروس الموجودة في البيانات (سورة التين، آية 5 → ت-ghunna)
const ARDIG = '٠١٢٣٤٥٦٧٨٩';
const west = s => String(s).replace(/[٠-٩]/g, d => ARDIG.indexOf(d));
const SURAH = new Map(D.q.map((x, i) => [x.name, i + 1]));
const AYAH_LESSONS = (() => {
  const m = new Map();
  const add = (loc, id) => {
    const t = west(loc || '').match(/سورة\s+(.+?)\s*،\s*آية\s+(\d+)/);
    if (!t || !IT[id]) return;
    const sn = SURAH.get(t[1].trim()), ay = +t[2];
    if (!sn || !ay) return;
    const k = sn + ':' + ay;
    if (!m.has(k)) m.set(k, []);
    if (!m.get(k).includes(id)) m.get(k).push(id);
  };
  D.items.forEach(i => {
    (i.ex || []).forEach(e => add(e.loc, i.id));
    (i.qr || []).forEach(q => add(q.loc, i.id));
    const g = i.g && D.games[i.g];
    if (g) g.forEach(x => add(x.loc, i.id));
  });
  return m;
})();
const lessonsFor = (surah, ayah) => AYAH_LESSONS.get(surah + ':' + ayah) || [];
// عكس الخريطة: من الدرس إلى الآيات التي يمكن تسجيل تلاوة لها
const LESSON_AYAHS = (() => {
  const m = new Map();
  for (const [key, ids] of AYAH_LESSONS) {
    const [surah, ayah] = key.split(':').map(Number);
    ids.forEach(id => {
      if (!m.has(id)) m.set(id, []);
      if (!m.get(id).some(x => x.surah === surah && x.ayah === ayah)) m.get(id).push({surah, ayah});
    });
  }
  return m;
})();
const $ = s => document.querySelector(s),
      app = $('#app'),
      N = n => (+n).toLocaleString('ar-EG');
const E = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const safeGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* التخزين متوقف */ } };
const sh = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- مواعيد المهام وإشعارات الاستحقاق ---------- */
const DAY_MS = 86400000;
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DAY_NUM = Object.fromEntries(DAYS.map((n, i) => [n, i]));
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDay = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return Number.isNaN(dt.getTime()) ? null : dt;
};
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
function dueDateOf(a) {
  const saved = parseDay(a.date);
  if (saved) return saved;
  const text = String(a.due || '').trim();
  if (Object.prototype.hasOwnProperty.call(DAY_NUM, text)) {
    const now = new Date();
    return addDays(now, (DAY_NUM[text] - now.getDay() + 7) % 7);
  }
  if (text === 'اليوم') return new Date();
  if (text === 'غداً' || text === 'غدا') return addDays(new Date(), 1);
  return null;
}
function dueInfo(a) {
  const dt = dueDateOf(a);
  if (!dt) return {label: E(a.due || 'بلا موعد'), short: E(a.due || 'بلا موعد'), days: null, level: 'none'};
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((dt - today) / DAY_MS);
  const short = days < 0 ? `متأخرة ${N(-days)} يوم` : days === 0 ? 'اليوم' : days === 1 ? 'غداً' : `بعد ${N(days)} أيام`;
  const level = days < 0 ? 'late' : days <= 3 ? 'soon' : 'none';
  return {label: dt.toLocaleDateString('ar-EG', {weekday: 'long', day: 'numeric', month: 'long'}), short, days, level};
}
const dueTag = a => {
  const i = dueInfo(a);
  return i.level === 'none' ? '' : `<span class="tag ${i.level === 'late' ? 'late' : 'w'}">${E(i.short)}</span>`;
};
function nearTasks(forStudent = null) {
  return assigns.filter(a => {
    const people = tgt(a);
    if (forStudent && !people.some(s => s.id === forStudent)) return false;
    if (!people.some(s => !done[s.id].has(a.id))) return false;
    const info = dueInfo(a);
    return info.days !== null && info.days <= 3;
  }).sort((a, b) => (dueInfo(a).days ?? 99) - (dueInfo(b).days ?? 99));
}
function notifyPanel(list, mode = 'plain') {
  if (!list.length) return '';
  const rows = list.map(a => {
    const info = dueInfo(a), left = tgt(a).filter(s => !done[s.id].has(a.id)).length;
    const action = mode === 'student'
      ? `<button class="btn alt mini" data-o="${a.id}">ابدأ</button>`
      : mode === 'teacher' && a === list[0]
        ? `<button class="btn alt mini" id="gn">عرض المهام</button>` : '';
    return `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>${E(IT[a.id]?.t || a.id)}</b><div class="m">${E(info.label)} · ${N(left)} متبقٍ</div></div>${dueTag(a)}${action}</div>`;
  }).join('');
  return `<div class="card notif"><div class="row"><b>🔔 مهام قريبة الاستحقاق</b><span class="grow"></span><span class="tag w">${N(list.length)}</span></div>${rows}</div>`;
}

/* ---------- متأخرات تسليم التلاوات ---------- */
function recCovers(r, lessonId) {
  if (!r) return false;
  return r.lesson_id === lessonId || (r.quiz_lessons || []).includes(lessonId) || recLessons(r).includes(lessonId);
}
function lateRecitations(forStudent = null) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const out = [];
  assigns.forEach(a => {
    // فقط الدروس التي يمكن تسجيل تلاوة لها (لها آية في أمثلة data.js)
    if (!LESSON_AYAHS.has(a.id)) return;
    const due = dueDateOf(a);
    if (!due || due >= today) return;
    tgt(a).forEach(s => {
      if (forStudent && s.id !== forStudent) return;
      if (done[s.id]?.has(a.id)) return; // الدرس منجز: لا تنبيه
      const recs = recitations.filter(r => r.student_id === s.id && recCovers(r, a.id));
      if (!recs.length) {
        out.push({a, s, rec: null, state: 'missing', days: Math.round((today - due) / DAY_MS)});
        return;
      }
      const first = recs.map(r => ({r, day: parseDay(isoDay(new Date(r.created_at)))}))
                        .sort((x, y) => x.day - y.day)[0];
      const days = Math.round((first.day - due) / DAY_MS);
      if (days > 0) out.push({a, s, rec: first.r, state: 'late', days});
    });
  });
  return out.sort((x, y) => y.days - x.days);
}
function lateRecPanel(list, mode = 'plain') {
  if (!list.length) return '';
  const rows = list.map(x => {
    const status = x.state === 'missing'
      ? '<span class="tag late">لم تُسلّم</span>'
      : `<span class="tag late">سُلّمت متأخرة ${N(x.days)} يوم</span>`;
    const detail = `${mode === 'student' ? '' : E(x.s.n) + ' · '}${E(dueInfo(x.a).label)}`;
    const action = mode === 'student'
      ? `<button class="btn alt mini" data-lateo="${x.a.id}">سجّل التلاوة</button>`
      : `<button class="btn alt mini" data-latev="${x.s.id}">عرض الطالب</button>`;
    return `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>${E(IT[x.a.id]?.t || x.a.id)}</b><div class="m">${detail}</div></div>${status}${action}</div>`;
  }).join('');
  return `<div class="card notif warn"><div class="row"><b>⏰ متأخرات تسليم التلاوات</b><span class="grow"></span><span class="tag late">${N(list.length)}</span></div>${rows}</div>`;
}
function wireLate() {
  app.querySelectorAll('[data-latev]').forEach(b => b.onclick = () => {
    mode = 'S'; sid = b.dataset.latev; go({p: 'home'});
  });
  app.querySelectorAll('[data-lateo]').forEach(b => b.onclick = () => {
    const ay = LESSON_AYAHS.get(b.dataset.lateo)?.[0];
    if (!ay) return;
    if (view.p !== 'quran' || view.n !== ay.surah) go({p: 'quran', n: ay.surah});
    reciteDlg(ay.surah, ay.ayah, D.q[ay.surah - 1]?.name || '');
  });
}

/* ---------- إعادات التلاوات بعد مراجعة المعلّم ---------- */
function redoRequests(forStudent = null) {
  const out = [];
  recitations.filter(r => r.status === 'review').forEach(r => {
    if (forStudent && r.student_id !== forStudent) return;
    const since = new Date(r.reviewed_at || r.created_at).getTime();
    // تسجيل جديد لنفس الآية/السورة بعد طلب الإعادة يُعدّ استجابةً للطالب
    const answered = recitations.some(x => x.student_id === r.student_id && x.id !== r.id &&
      new Date(x.created_at).getTime() > since &&
      ((x.scope === r.scope && x.surah === r.surah && (r.scope === 'surah' || x.ayah === r.ayah)) ||
       (r.scope === 'ayah' && x.scope === 'surah' && x.surah === r.surah)));
    if (answered) return;
    const day = new Date(since); day.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    out.push({r, s: students.find(z => z.id === r.student_id),
      days: Math.max(0, Math.round((today - day) / DAY_MS))});
  });
  return out.sort((a, b) => b.days - a.days);
}
function redoPanel(list, mode = 'plain') {
  if (!list.length) return '';
  const rows = list.map(x => {
    const note = x.r.teacher_note ? E(x.r.teacher_note) : '';
    const title = mode === 'student' ? recWhere(x.r) : E(x.s?.n || x.r.student_id);
    const detail = mode === 'student'
      ? `${note ? note + ' · ' : ''}اطلب المعلّم إعادة التسجيل · لم تُعِد بعد`
      : `${recWhere(x.r)}${note ? ' · ' + note : ''} · لم يُعِد بعد`;
    const wait = x.days ? `<span class="tag w">منذ ${N(x.days)} يوم</span>` : '<span class="tag w">اليوم</span>';
    const action = mode === 'student'
      ? `<button class="btn alt mini" data-redo="${x.r.id}">🎙️ إعادة التسجيل</button>`
      : `<button class="btn alt mini" data-redov="${x.r.student_id}">عرض الطالب</button>`;
    return `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>${title}</b><div class="m">${detail}</div></div>${wait}${action}</div>`;
  }).join('');
  return `<div class="card notif retry"><div class="row"><b>🔁 إعادات مطلوبة بعد المراجعة</b><span class="grow"></span><span class="tag w">${N(list.length)}</span></div>${rows}</div>`;
}
function wireRedo() {
  app.querySelectorAll('[data-redov]').forEach(b => b.onclick = () => {
    mode = 'S'; sid = b.dataset.redov; go({p: 'home'});
  });
  app.querySelectorAll('[data-redo]').forEach(b => b.onclick = () => {
    const r = recitations.find(x => x.id === +b.dataset.redo);
    if (!r || !D.q[r.surah - 1]) return;
    if (view.p !== 'quran' || view.n !== r.surah) go({p: 'quran', n: r.surah});
    reciteDlg(r.surah, r.scope === 'surah' ? 1 : r.ayah, D.q[r.surah - 1]?.name || '', r.scope);
  });
}

const auth = $('#auth');
let students = [], done = {}, assigns = [], roles = [], recitations = [], liveClasses = [], attendance = [];
let liveRoomTimer = null, liveApi = null, jitsiApiPromise = null, liveApiGen = 0;
let quranAudio = null, sessionGen = 0;
let mode = 'T', sid = null, view = {p: 'home'}, user = null, role = 'teacher';
const reportFilter = {q: '', lv: '', sort: 'pct'};
const isTeacher = () => role === 'teacher';

/* ---------- الحصص المباشرة (تدريس عن بعد عبر Jitsi) ---------- */
const uidPart = () => (globalThis.crypto?.randomUUID
  ? crypto.randomUUID().replace(/-/g, '')
  : String(Date.now()) + Math.random().toString(36).slice(2));
const newRoom = () => 'manara-' + uidPart().slice(0, 10);
const liveStart = c => new Date(c.starts_at);
const liveWhen = c => liveStart(c).toLocaleString('ar-EG', {weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit'});
const liveMine = c => (mode === 'T' && isTeacher()) || c.target === 'all' || c.target === sid;
const liveTargetNames = c => c.target === 'all' ? 'كل الطلاب' : (students.find(s => s.id === c.target)?.n || c.target);
const liveCount = id => attendance.filter(a => a.class_id === id).length;
const liveWindow = c => {
  const now = Date.now(), s = liveStart(c).getTime(), e = s + (c.duration_min || 45) * 60000;
  return now >= s - 15 * 60000 && now <= e + 15 * 60000;
};
const liveStatusLabel = c => ({scheduled: 'مجدولة', live: 'جارية الآن', ended: 'انتهت', cancelled: 'ملغاة'})[c.status] || c.status;

/* إعدادات غرفة Jitsi: نُخفي شاشة الدخول للطلاب وأزرار الترويج/الدعوة،
   ونترك للمعلّم شاشة الدخول لتسجيل الدخول كمُدير */
const JITSI_DOMAIN = 'meet.jit.si';
const JITSI_TOOLBAR = ['microphone', 'camera', 'desktop', 'chat', 'raisehand', 'tileview',
  'fullscreen', 'hangup', 'settings', 'stats', 'shortcuts', 'participants-pane',
  'videoquality', 'filmstrip', 'noisesuppression'];
const jitsiConfig = teacher => ({
  prejoinPageEnabled: !!teacher,
  prejoinConfig: {enabled: !!teacher},
  enableWelcomePage: false,
  disableDeepLinking: true,
  disableInviteFunctions: true,
  hideConferenceSubject: true,
  toolbarButtons: JITSI_TOOLBAR
});
const jitsiIface = () => ({
  SHOW_JITSI_WATERMARK: false,
  SHOW_WATERMARK_FOR_GUESTS: false,
  SHOW_BRAND_WATERMARK: false,
  SHOW_POWERED_BY: false,
  MOBILE_APP_PROMO: false,
  DISABLE_JOIN_LEAVE_NOTIFICATIONS: true
});
const jitsiHash = cfg => [
  ...Object.entries(cfg).map(([k, v]) => `config.${k}=${encodeURIComponent(typeof v === 'object' ? JSON.stringify(v) : String(v))}`),
  ...Object.entries(jitsiIface()).map(([k, v]) => `interfaceConfig.${k}=${encodeURIComponent(String(v))}`)
].join('&');
const jitsiLink = (room, teacher = true) =>
  `https://${JITSI_DOMAIN}/${encodeURIComponent(room)}#${jitsiHash(jitsiConfig(teacher))}`;
function livePanel() {
  const next = liveClasses.filter(c => liveMine(c) && !['ended', 'cancelled'].includes(c.status))
    .sort((a, b) => liveStart(a) - liveStart(b))[0];
  if (!next) return '';
  return `<div class="card"><div class="row"><div class="grow"><b>🎥 الحصة القادمة: ${E(next.title)}</b><div class="m">${E(liveWhen(next))} · ${E(liveStatusLabel(next))}</div></div><button class="btn" id="glive">فتح الحصص</button></div></div>`;
}
function stopLiveRoomWatch() {
  liveApiGen++;
  if (liveRoomTimer) { clearInterval(liveRoomTimer); liveRoomTimer = null; }
  if (liveApi) {
    const api = liveApi; liveApi = null;
    try { api.dispose(); } catch { /* تجاهل أخطاء الإغلاق */ }
  }
}
function loadJitsiApi() {
  if (globalThis.JitsiMeetExternalAPI) return Promise.resolve(globalThis.JitsiMeetExternalAPI);
  if (jitsiApiPromise) return jitsiApiPromise;
  const s = document.createElement('script');
  s.src = `https://${JITSI_DOMAIN}/external_api.js`;
  s.async = true;
  jitsiApiPromise = new Promise((resolve, reject) => {
    s.onload = () => globalThis.JitsiMeetExternalAPI
      ? resolve(globalThis.JitsiMeetExternalAPI)
      : reject(new Error('واجهة Jitsi غير جاهزة'));
    s.onerror = () => reject(new Error('تعذّر تحميل واجهة Jitsi'));
    document.head.appendChild(s);
  }).catch(err => {
    s.remove();
    jitsiApiPromise = null; // السماح بإعادة المحاولة بعد فشل تحميل مؤقت
    throw err;
  });
  return jitsiApiPromise;
}

function toast(t) {
  const e = $('#toast');
  e.textContent = t;
  e.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => e.classList.remove('show'), 2600);
}

/* ---------- Celebrations ---------- */
const CHEERS = {
  star: {icon: '⭐', emojis: ['⭐', '✨', '🌟', '💫'], title: 'نجمة جديدة!', sub: 'عمل رائع، واصل التألق ✨'},
  party: {icon: '🎉', emojis: ['🎉', '🎊', '🎈', '🍬', '🌈'], title: 'أحسنت!', sub: 'احتفل بتقدّمك 🎉'},
  lantern: {icon: '🏮', emojis: ['🏮', '⭐', '✨', '🕯️'], title: 'أنهيت الدرس!', sub: 'أُضيف فانوس لسجل إنجازك 🏮'}
};
const RIBBON_COLORS = ['#f2b134', '#1c8a86', '#b4442f', '#7c3aed', '#2563eb', '#17745a'];
const SOUND_NOTES = {
  star: [[523, .12], [659, .12], [784, .12], [1046, .22]],
  party: [[523, .1], [659, .1], [784, .1], [1046, .14], [784, .1], [1046, .24]],
  lantern: [[392, .16], [523, .16], [659, .3]],
  spark: [[880, .07], [1175, .09]]
};
let celebrateTimer = null, audioCtx = null;
let soundOn = safeGet('manara.sound') !== 'off';
function tone(freq, at, dur, type, vol) {
  if (!audioCtx) return;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(.0002, vol), at + .012);
  g.gain.exponentialRampToValueAtTime(.0001, at + dur);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(at); o.stop(at + dur + .02);
}
function cheerSound(kind = 'party') {
  if (!soundOn) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime + .01;
    (SOUND_NOTES[kind] || SOUND_NOTES.party).forEach(([f, d], i) =>
      tone(f, t + i * .085, d, kind === 'spark' ? 'sine' : 'triangle', (kind === 'spark' ? .025 : .055)));
  } catch (e) {}
}
function updateSoundBtn() {
  const b = $('#ch-mute');
  if (!b) return;
  const label = soundOn ? 'كتم أصوات الاحتفال' : 'تشغيل أصوات الاحتفال';
  b.textContent = soundOn ? '🔊' : '🔇';
  b.title = label; b.setAttribute('aria-label', label);
  b.setAttribute('aria-pressed', String(!soundOn));
  b.classList.toggle('off', !soundOn);
}
function celebrate(kind = 'party', title, sub) {
  const host = $('#celebrate');
  if (!host) return;
  cheerSound(kind);
  const c = CHEERS[kind] || CHEERS.party;
  host.innerHTML = `<div class="msg"><b>${c.icon} ${E(title || c.title)}</b>${(sub || c.sub) ? `<span class="m">${E(sub || c.sub)}</span>` : ''}</div>`;
  for (let i = 0; i < 26; i++) {
    const p = document.createElement(i % 4 === 0 ? 'i' : 'span');
    if (i % 4 === 0) { p.className = 'rb'; p.style.background = RIBBON_COLORS[i % RIBBON_COLORS.length]; }
    else { p.className = 'pt'; p.textContent = c.emojis[Math.floor(Math.random() * c.emojis.length)]; }
    p.style.left = (Math.random() * 100) + '%';
    p.style.animationDelay = (Math.random() * 0.7) + 's';
    p.style.animationDuration = (1.6 + Math.random() * 1.3) + 's';
    p.style.setProperty('--dx', Math.round(Math.random() * 160 - 80) + 'px');
    p.style.setProperty('--rot', Math.round(Math.random() * 900 - 450) + 'deg');
    host.appendChild(p);
  }
  clearTimeout(celebrateTimer);
  celebrateTimer = setTimeout(() => { host.innerHTML = ''; }, 2700);
}
function sparkleAt(el) {
  const host = $('#celebrate');
  if (!host || !el) return;
  const now = Date.now();
  if (now - (sparkleAt.lastSound || 0) > 160) { cheerSound('spark'); sparkleAt.lastSound = now; }
  const r = el.getBoundingClientRect();
  for (let i = 0; i < 9; i++) {
    const s = document.createElement('span');
    s.className = 'spark';
    s.textContent = ['✨', '⭐', '💫'][i % 3];
    s.style.left = (r.left + r.width / 2) + 'px';
    s.style.top = (r.top + r.height / 2) + 'px';
    s.style.setProperty('--bx', Math.round(Math.random() * 120 - 60) + 'px');
    s.style.setProperty('--by', Math.round(Math.random() * 120 - 60) + 'px');
    s.style.animationDelay = (Math.random() * 0.12) + 's';
    host.appendChild(s);
  }
  clearTimeout(sparkleAt.t);
  sparkleAt.t = setTimeout(() => host.querySelectorAll('.spark').forEach(x => x.remove()), 950);
}

/* ---------- Supabase layer ---------- */
async function loadData() {
  const [{data: st, error: e1}, {data: cp, error: e2}, {data: as, error: e3}, {data: ro, error: e4}, {data: rc, error: e5}, {data: lc, error: e6}, {data: at, error: e7}] = await Promise.all([
    sb.from('students').select('*').order('id'),
    sb.from('completions').select('*'),
    sb.from('assignments').select('*').order('created_at'),
    sb.from('user_roles').select('user_id, role, student_id, email'),
    sb.from('recitations').select('*').order('created_at', {ascending: false}),
    sb.from('live_classes').select('*').order('starts_at'),
    sb.from('live_attendance').select('*')
  ]);
  if (e1 || e2 || e3 || e4 || e5 || e6 || e7) {
    console.error(e1 || e2 || e3 || e4 || e5 || e6 || e7);
    toast('تعذّر تحميل البيانات من Supabase');
  }
  students = (st || []).map(r => ({id: r.id, n: r.name, lv: r.level}));
  roles = ro || [];
  recitations = rc || [];
  liveClasses = lc || [];
  attendance = at || [];
  done = Object.fromEntries(students.map(s => [s.id, new Set()]));
  (cp || []).forEach(r => { if (done[r.student_id]) done[r.student_id].add(r.lesson_id); });
  assigns = (as || []).map(r => ({dbId: r.id, id: r.lesson_id, to: r.target, due: r.due || 'بلا موعد', date: r.due_date || null}));
  // الطالب لا يستطيع تبديل الهوية: حسابه مرتبط بسجل طالب واحد. إن لم يُربط أو حُذف سجله لا ننتحل هوية طالب آخر.
  if (!isTeacher()) {
    const mine = roles.find(r => r.user_id === user?.id && r.role === 'student');
    sid = mine?.student_id && students.find(s => s.id === mine.student_id) ? mine.student_id : null;
  }
  if (!students.find(s => s.id === sid)) sid = isTeacher() ? (students[0]?.id || null) : null;
}

async function persistCompletion(lessonId) {
  const {error} = await sb.from('completions')
    .upsert({student_id: sid, lesson_id: lessonId}, {onConflict: 'student_id,lesson_id'});
  if (error) { console.error(error); toast('تعذّر حفظ الإنجاز: ' + error.message); }
}

async function persistAssign(a) {
  const {error} = await sb.from('assignments')
    .insert({lesson_id: a.id, target: a.to, due: a.due, due_date: a.date || null});
  if (error) { console.error(error); toast('تعذّر حفظ الإسناد: ' + error.message); }
}

async function updateDue(dbId, text, date) {
  const {error} = await sb.from('assignments')
    .update({due: text, due_date: date}).eq('id', dbId);
  if (error) { console.error(error); toast('تعذّر حفظ الموعد: ' + error.message); return false; }
  return true;
}

async function persistPromotion(s) {
  const {error} = await sb.from('students').update({level: s.lv}).eq('id', s.id);
  if (error) { console.error(error); toast('تعذّر حفظ الترقية: ' + error.message); }
}

async function persistStudent(s, isNew) {
  const row = {id: s.id, name: s.n, level: s.lv};
  const {error} = isNew
    ? await sb.from('students').insert(row)
    : await sb.from('students').update({name: s.n, level: s.lv}).eq('id', s.id);
  if (error) { console.error(error); toast('تعذّر حفظ الطالب: ' + error.message); return false; }
  return true;
}

async function removeStudent(id) {
  const {error} = await sb.from('students').delete().eq('id', id);
  if (error) { console.error(error); toast('تعذّر حذف الطالب: ' + error.message); return false; }
  return true;
}

async function removeAssign(dbId) {
  const {error} = await sb.from('assignments').delete().eq('id', dbId);
  if (error) { console.error(error); toast('تعذّر حذف المهمة: ' + error.message); return false; }
  return true;
}

async function persistLiveClass(c) {
  const {data, error} = await sb.from('live_classes').insert(c).select().single();
  if (error) { console.error(error); toast('تعذّر جدولة الحصة: ' + error.message); return null; }
  return data;
}
async function setLiveStatus(id, status) {
  const {error} = await sb.from('live_classes').update({status}).eq('id', id);
  if (error) { console.error(error); toast('تعذّر تحديث حالة الحصة: ' + error.message); return false; }
  return true;
}
async function removeLiveClass(id) {
  const {error} = await sb.from('live_classes').delete().eq('id', id);
  if (error) { console.error(error); toast('تعذّر حذف الحصة: ' + error.message); return false; }
  return true;
}
async function markAttendance(classId) {
  // معاينة المعلّم لوضع الطالب للعرض فقط، لا تُسجّل حضوراً حقيقياً.
  if ((isTeacher() && mode !== 'T') || !sid) return false;
  const {error} = await sb.from('live_attendance')
    .upsert({class_id: classId, student_id: sid}, {onConflict: 'class_id,student_id'});
  if (error) { console.error(error); toast('تعذّر تسجيل الحضور: ' + error.message); return false; }
  if (!attendance.some(a => a.class_id === classId && a.student_id === sid))
    attendance.push({class_id: classId, student_id: sid, joined_at: new Date().toISOString(), left_at: null});
  return true;
}

async function seedDemo() {
  const demoStudents = [
    {id: 's1', name: 'أحمد', level: 'مبتدئ'},
    {id: 's2', name: 'مريم', level: 'متوسط'},
    {id: 's3', name: 'سلمى', level: 'مبتدئ'},
    {id: 's4', name: 'زياد', level: 'متقدم'},
    {id: 's5', name: 'ريم', level: 'مبتدئ'},
    {id: 's6', name: 'هدى', level: 'مبتدئ'}
  ];
  const demoDone = {
    s1: ['t-intro', 'a-salam', 'l-0'],
    s2: ['t-ghunna', 's-hira'],
    s3: ['a-food'],
    s4: ['t-madd-lazim'],
    s5: [],
    s6: ['l-1', 'l-2']
  };
  const demoAssigns = [
    {lesson_id: 's-hira', target: 'all', due: 'الخميس', due_date: isoDay(dueDateOf({due: 'الخميس'}))},
    {lesson_id: 't-noon-tanween', target: 's1', due: 'السبت', due_date: isoDay(dueDateOf({due: 'السبت'}))}
  ];
  const e1 = await sb.from('students').upsert(demoStudents);
  const e2 = await sb.from('completions').upsert(
    Object.entries(demoDone).flatMap(([s, ids]) => ids.map(lesson_id => ({student_id: s, lesson_id}))),
    {onConflict: 'student_id,lesson_id'}
  );
  const e3 = await sb.from('assignments').upsert(demoAssigns, {onConflict: 'lesson_id,target'});
  if (e1.error || e2.error || e3.error) {
    console.error(e1.error || e2.error || e3.error);
    toast('تعذّر تحميل البيانات التجريبية');
    return;
  }
  await loadData();
  toast('تم تحميل البيانات التجريبية');
  render();
}

/* ---------- Auth ---------- */
let registering = false;
function friendlySetupError(msg) {
  const m = String(msg || '');
  return /student_invites|schema cache|self_register_student|Could not find the function/i.test(m)
    ? 'التسجيل الذاتي غير مفعّل بعد في Supabase. تواصل مع المعلّم لتنفيذ supabase/student_signup.sql.'
    : m;
}
function setRegisterMode(on) {
  registering = on;
  $('#regFields').hidden = !on;
  $('#regToggle').hidden = on;
  $('#loginToggle').hidden = !on;
  $('#sin').textContent = on ? 'إنشاء حساب الطالب' : 'دخول';
  $('#pw').autocomplete = on ? 'new-password' : 'current-password';
  $('#pw').minLength = on ? 8 : 0;
  $('#authIntro').textContent = on
    ? 'أنشئ حساب طالب برمز الدعوة الذي أرسله معلّمك.'
    : 'دخول المعلّم لإدارة الطلاب والمهام وحفظ التقدّم سحابياً.';
  $('#pw').placeholder = on ? '٨ أحرف فأكثر' : '••••••••';
  $('#amsg').textContent = '';
  (on ? $('#rn') : $('#em'))?.focus();
}
$('#regToggle').onclick = () => setRegisterMode(true);
$('#loginToggle').onclick = () => setRegisterMode(false);
function setBackgroundInert(on) {
  document.querySelectorAll('header, .demo, .shell, #cheer').forEach(el => {
    el.inert = on;
    if (on) el.setAttribute('aria-hidden', 'true');
    else el.removeAttribute('aria-hidden');
  });
}
function showAuth(msg) {
  setBackgroundInert(true);
  auth.hidden = false;
  if (msg) $('#amsg').textContent = msg;
  $('#em')?.focus();
}
function resetSessionState() {
  setRegisterMode(false);
  sessionGen++;
  stopLiveRoomWatch();
  if (quranAudio) { quranAudio.pause(); quranAudio.removeAttribute('src'); quranAudio.load(); quranAudio = null; }
  if (boardSaveTimer) { clearTimeout(boardSaveTimer); boardSaveTimer = null; }
  clearTimeout(celebrateTimer); clearTimeout(toast.t);
  students = []; done = {}; assigns = []; roles = []; recitations = []; liveClasses = []; attendance = [];
  mode = 'T'; sid = null; view = {p: 'home'}; user = null; role = 'teacher';
  app.innerHTML = ''; $('#side').innerHTML = '';
}
async function startApp(u) {
  const gen = ++sessionGen;
  user = u;
  const {data: r, error} = await sb.from('user_roles')
    .select('role, student_id').eq('user_id', u.id).maybeSingle();
  if (gen !== sessionGen || !sb) return; // تسجيل خروج أثناء التحميل
  if (error) { user = null; showAuth('تعذّر قراءة دور الحساب: ' + error.message); return; }
  if (!r) { user = null; showAuth('حسابك غير مرتبط بدور. تواصل مع المعلّم.'); return; }
  role = r.role;
  mode = isTeacher() ? 'T' : 'S';
  view = {p: 'home'};
  setBackgroundInert(false);
  auth.hidden = true;
  await loadData();
  if (gen !== sessionGen || !sb) return;
  render();
}
async function boot() {
  if (!sb) {
    $('#sin').disabled = true; $('#out').disabled = true; $('#regToggle').hidden = true;
    showAuth('يرجى تعبئة SUPABASE_URL و SUPABASE_ANON_KEY في config.js أولاً.');
    return;
  }
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { resetSessionState(); showAuth(); $('#amsg').textContent = ''; return; }
    if (['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED'].includes(event)) {
      if (session?.user) {
        if (!user || user.id !== session.user.id || !auth.hidden) startApp(session.user);
      } else if (event === 'INITIAL_SESSION') showAuth();
    }
  });
}

$('#authform').addEventListener('submit', async e => {
  e.preventDefault();
  if (!sb) { showAuth('يرجى تعبئة إعدادات Supabase أولاً.'); return; }
  const email = $('#em').value.trim(), password = $('#pw').value;
  $('#sin').disabled = true;
  if (registering) {
    const name = $('#rn').value.trim(), code = $('#rc').value.trim().toUpperCase();
    if (name.length < 2) { $('#sin').disabled = false; $('#amsg').textContent = 'اكتب اسم الطالب (حرفان على الأقل).'; return; }
    if (!/^[A-Z0-9-]{6,40}$/.test(code)) { $('#sin').disabled = false; $('#amsg').textContent = 'رمز الدعوة غير صالح.'; return; }
    const {error} = await sb.rpc('self_register_student', {
      p_name: name, p_email: email, p_password: password, p_code: code
    });
    $('#sin').disabled = false;
    if (error) { $('#amsg').textContent = friendlySetupError(error.message || 'تعذّر إنشاء الحساب.'); return; }
    setRegisterMode(false);
    $('#em').value = email; $('#pw').value = password;
    const {error: signErr} = await sb.auth.signInWithPassword({email, password});
    if (signErr) $('#amsg').textContent = 'تم إنشاء الحساب. سجّل الدخول الآن.';
    return;
  }
  const {error} = await sb.auth.signInWithPassword({email, password});
  $('#sin').disabled = false;
  if (error) { $('#amsg').textContent = error.message; return; }
  $('#amsg').textContent = '';
});
$('#out').onclick = async () => {
  if (!sb) return;
  await sb.auth.signOut();
  resetSessionState(); showAuth(); $('#amsg').textContent = '';
};

/* ---------- Core navigation ---------- */
const me = () => students.find(s => s.id === sid);
const tgt = a => a.to === 'all' ? students : students.filter(s => s.id === a.to);
const lvIt = lv => D.items.filter(i => i.lv === lv);
function prog(s) {
  const l = lvIt(s.lv), d = l.filter(i => done[s.id].has(i.id)).length;
  return {d, t: l.length, pct: l.length ? Math.round(d / l.length * 100) : 0};
}
const STAR_BADGES = [
  {at: 0, icon: '🌱', name: 'بداية متألّقة'},
  {at: 5, icon: '⭐', name: 'نجم مبتدئ'},
  {at: 15, icon: '🌟', name: 'نجم مجتهد'},
  {at: 30, icon: '🏆', name: 'نجم متألّق'},
  {at: 50, icon: '🏮', name: 'فانوس منارة'}
];
function starsOf(id) {
  const lessons = done[id]?.size || 0;
  const recs = recitations.filter(r => r.student_id === id && r.status === 'approved').length;
  const quizzes = recitations.filter(r => r.student_id === id && r.quiz_passed).length;
  const total = lessons + recs + quizzes;
  const badge = [...STAR_BADGES].reverse().find(b => total >= b.at) || STAR_BADGES[0];
  const next = STAR_BADGES.find(b => total < b.at) || null;
  return {lessons, recs, quizzes, total, badge, next};
}
function go(v) {
  view = v; render(); window.scrollTo(0, 0);
  const h = $('#app h1');
  if (h) { h.tabIndex = -1; h.focus({preventScroll: true}); }
}
function render() {
  // الطالب لا يصل إلى صفحات المعلّم حتى لو تغيّرت حالة الواجهة
  if (!isTeacher() && ['students', 'cur', 'tasks', 'reports', 'recitations'].includes(view.p)) view = {p: 'home'};
  if (view.p !== 'liveRoom') stopLiveRoomWatch(); // لا تبقى غرفة الفيديو مفتوحة بعد الخروج/الانتهاء
  if (view.p !== 'quran' && quranAudio) {
    quranAudio.pause(); quranAudio.removeAttribute('src'); quranAudio.load(); quranAudio = null;
  }
  // حساب الطالب غير المربوط لا ينتحل هوية أي طالب آخر.
  if (!isTeacher() && !sid) {
    $('#bT').style.display = 'none'; $('#bS').style.display = 'none'; $('#st').style.display = 'none';
    $('#cheer').classList.remove('on');
    document.body.classList.remove('board-focus');
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) Promise.resolve(exit.call(document)).catch(() => {});
    }
    $('#side').innerHTML = '';
    app.innerHTML = `<div class="card"><h1 style="margin-top:0">الحساب غير مرتبط بطالب</h1>
      <div class="m">تواصل مع المعلّم لربط حسابك بسجل طالب، أو سجّل الخروج وجرّب حساباً آخر.</div>
      <div class="row" style="margin-top:14px"><button class="btn" id="uout">خروج</button></div></div>`;
    $('#uout').onclick = () => $('#out').click();
    return;
  }
  const toggle = isTeacher() ? '' : 'none';
  $('#bT').style.display = toggle;
  $('#bS').style.display = toggle;
  $('#bT').classList.toggle('on', mode === 'T');
  $('#bS').classList.toggle('on', mode === 'S');
  $('#st').style.display = isTeacher() && mode === 'S' ? '' : 'none';
  $('#st').innerHTML = students.map(s => `<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>${E(s.n)}</option>`).join('');
  // المعلّم يرى أزرار التشجيع في كل الصفحات، والطالب داخل الدرس فقط.
  $('#cheer').classList.toggle('on', isTeacher() || view.p === 'lesson');
  if (view.p !== 'board') {
    if ($('#boardShell')?.classList.contains('board-fs')) setFakeFull(false);
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) Promise.resolve(exit.call(document)).catch(() => {});
    }
  }
  document.body.classList.toggle('board-focus', view.p === 'board');
  side();
  ({home: () => mode === 'T' ? thome() : shome(), students: tstud, cur: tcur, tasks: ttasks, reports: treports, recitations: trec, live: () => mode === 'T' && isTeacher() ? tlive() : slive(), liveRoom: liveRoomView, quran, board: boardView, stars: starsView, sec: ssec, lesson})[view.p]();
}
function side() {
  const it = mode === 'T'
    ? [['home', '🏠', 'الرئيسية'], ['students', '👥', 'الطلاب'], ['cur', '📚', 'المنهج'], ['tasks', '✅', 'المهام'], ['reports', '📊', 'التقارير'], ['recitations', '🎙️', 'التلاوات'], ['live', '🎥', 'الحصص المباشرة'], ['quran', '📖', 'القرآن'], ['board', '🖊️', 'السبورة']]
    : [['home', '🏠', 'الرئيسية'], ['quran', '📖', 'القرآن'], ['live', '🎥', 'الحصص المباشرة'], ['board', '🖊️', 'السبورة'], ['stars', '🏆', 'إنجازاتي'], ...SECS.map(s => ['sec:' + s.id, s.icon, s.t])];
  const cur = view.p === 'sec' ? 'sec:' + view.sec : view.p;
  const near = nearTasks(mode === 'T' ? null : sid).length;
  const late = lateRecitations(mode === 'T' ? null : sid).length;
  const redo = redoRequests(mode === 'T' ? null : sid).length;
  const liveSoon = liveClasses.filter(c => liveMine(c) && liveWindow(c) && !['ended', 'cancelled'].includes(c.status)).length;
  $('#side').innerHTML = `<div class="nv">` + it.map(([k, ic, t]) => {
    let bell = '';
    if (near && (k === 'home' || k === 'tasks')) bell += ` <span class="nav-bell"><span class="ic">🔔</span>${N(near)}</span>`;
    if (late && (k === 'home' || k === 'tasks' || (mode === 'S' && k === 'quran')))
      bell += ` <span class="nav-bell late"><span class="ic">⏰</span>${N(late)}</span>`;
    if (redo && (k === 'home' || (mode === 'T' ? k === 'recitations' : (!isTeacher() && k === 'quran'))))
      bell += ` <span class="nav-bell retry"><span class="ic">🔁</span>${N(redo)}</span>`;
    if (liveSoon && (k === 'home' || k === 'live'))
      bell += ` <span class="nav-bell"><span class="ic">🎥</span>${N(liveSoon)}</span>`;
    return `<button data-k="${k}" class="${cur === k ? 'on' : ''}" ${cur === k ? 'aria-current="page"' : ''}><span><span class="nav-ic">${ic}</span>${t}</span>${bell}</button>`;
  }).join('') + `</div>`;
  $('#side').querySelectorAll('button').forEach(b => b.onclick = () => {
    const k = b.dataset.k;
    go(k.startsWith('sec:') ? {p: 'sec', sec: k.slice(4)} : {p: k});
  });
}
$('#bT').onclick = () => { mode = 'T'; go({p: 'home'}); };
$('#bS').onclick = () => { mode = 'S'; go({p: 'home'}); };
$('#st').onchange = e => { sid = e.target.value; go({p: 'home'}); };

/* ---------- Theme (light / dark) ---------- */
const themeBtn = $('#theme');
const systemDark = () => matchMedia('(prefers-color-scheme:dark)').matches;
function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : systemDark();
}
function applyTheme() {
  const saved = safeGet('manara.theme');
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
  const dark = isDark();
  themeBtn.textContent = dark ? '☀️' : '🌙';
  themeBtn.setAttribute('aria-label', dark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي');
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#07262c' : '#0e3b43');
}
applyTheme();
themeBtn.onclick = () => {
  safeSet('manara.theme', isDark() ? 'light' : 'dark');
  applyTheme();
};
matchMedia('(prefers-color-scheme:dark)').addEventListener?.('change', () => {
  if (!safeGet('manara.theme')) applyTheme();
});
$('#ch-star').onclick = () => celebrate('star');
$('#ch-party').onclick = () => celebrate('party');
$('#ch-lantern').onclick = () => celebrate('lantern');
updateSoundBtn();
$('#ch-mute').onclick = () => {
  soundOn = !soundOn;
  safeSet('manara.sound', soundOn ? 'on' : 'off');
  updateSoundBtn();
  if (soundOn) cheerSound('star');
};

/* ---------- Smart board ---------- */
const BOARD_COLORS = ['#12292e', '#b4442f', '#1c8a86', '#17745a', '#d97706', '#7c3aed', '#2563eb', '#ffffff'];
let board = null, boardLoadToken = 0, boardSaveTimer = null;
let boardCompact = safeGet('manara.board.compact') !== 'off';
const boardIsFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement ||
  document.querySelector('#boardShell')?.classList.contains('board-fs'));
function syncFullBtn() {
  const b = $('#bfull');
  if (!b) return;
  const on = boardIsFull();
  b.innerHTML = on ? '⤢ <span class="tlbl">خروج من ملء الشاشة</span>' : '⛶ <span class="tlbl">ملء الشاشة</span>';
  b.title = on ? 'الخروج من ملء الشاشة' : 'ملء الشاشة';
  b.setAttribute('aria-label', b.title);
  b.classList.toggle('on', on);
}
function setFakeFull(on) {
  const shell = $('#boardShell');
  if (!shell) return;
  shell.classList.toggle('board-fs', on);
  document.body.classList.toggle('board-fs-open', on);
  $('#btextform')?.remove();
  syncFullBtn();
  if ($('#board')) boardRedraw();
}
const onFullChange = () => { $('#btextform')?.remove(); syncFullBtn(); if ($('#board')) boardRedraw(); };
document.addEventListener('fullscreenchange', onFullChange);
document.addEventListener('webkitfullscreenchange', onFullChange);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#boardShell')?.classList.contains('board-fs')) setFakeFull(false);
});
// المعلّم لوحته الخاصة 'teacher'، والطالب لوحته بمعرّفه. معاينة المعلّم لطالب تبقى محلية.
const boardOwner = () => mode === 'T' ? 'teacher' : (isTeacher() ? null : (sid || null));
const boardKey = () => boardOwner()
  ? 'manara.board.cloud.' + boardOwner()
  : 'manara.board.' + (sid || 'guest');
const BOARD_TOOLS = ['pen', 'erase', 'highlight', 'line', 'rect', 'ellipse', 'arrow', 'text'];
const BOARD_TOOL_NAMES = {pen: 'فرشاة', erase: 'ممحاة', highlight: 'تلوين',
  line: 'خط', rect: 'مستطيل', ellipse: 'دائرة', arrow: 'سهم', text: 'نص'};
const BOARD_SHAPES = ['line', 'rect', 'ellipse', 'arrow'];
const boardToolName = t => BOARD_TOOL_NAMES[t] || 'فرشاة';
function boardPack(data) {
  return {
    owner: boardOwner(), key: boardKey(),
    strokes: Array.isArray(data?.strokes)
      ? data.strokes.filter(s => s && typeof s === 'object' && typeof s.t === 'string').slice(-400) : [],
    color: typeof data?.color === 'string' ? data.color : BOARD_COLORS[0],
    width: +data?.width > 0 ? Math.min(28, Math.max(2, +data.width)) : 4,
    tool: BOARD_TOOLS.includes(data?.tool) ? data.tool : 'pen',
    grid: !!data?.grid,
    redo: []
  };
}
function boardSave() {
  const data = {strokes: board.strokes.slice(-400), color: board.color,
    width: board.width, tool: board.tool, grid: board.grid};
  try { safeSet(board.key, JSON.stringify(data)); } catch (e) {}
  const saveEl = $('#bsave');
  if (board.owner && sb) {
    const owner = board.owner;
    if (saveEl) saveEl.textContent = 'جارٍ الحفظ…';
    clearTimeout(boardSaveTimer);
    boardSaveTimer = setTimeout(async () => {
      const {error} = await sb.from('boards').upsert(
        {...data, owner, updated_at: new Date().toISOString()}, {onConflict: 'owner'}
      );
      if (error) { console.error(error); if (saveEl && saveEl.isConnected) saveEl.textContent = 'تعذّر الحفظ السحابي — محفوظ محلياً'; }
      else if (saveEl && saveEl.isConnected) saveEl.textContent = 'محفوظ في Supabase ✓';
    }, 600);
  } else if (saveEl) saveEl.textContent = 'محفوظ في هذا المتصفح';
}
function boardCtx() {
  const cv = $('#board');
  if (!cv) return null;
  const r = cv.getBoundingClientRect(), dpr = Math.max(1, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return {ctx, w: r.width, h: r.height};
}
function boardDot(ctx, x, y, radius, color, erase, alpha) {
  ctx.save();
  ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  ctx.globalAlpha = erase ? 1 : (alpha || 1);
  ctx.fillStyle = erase ? '#000' : color;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function boardSegment(ctx, a, b, w, h, s) {
  ctx.save();
  ctx.globalCompositeOperation = s.t === 'erase' ? 'destination-out' : 'source-over';
  ctx.globalAlpha = s.t === 'highlight' ? .38 : 1;
  ctx.strokeStyle = s.t === 'erase' ? '#000' : s.c;
  ctx.lineWidth = s.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(a[0] * w, a[1] * h); ctx.lineTo(b[0] * w, b[1] * h); ctx.stroke();
  ctx.restore();
}
function boardShape(ctx, s, w, h) {
  if (!Array.isArray(s.a) || !Array.isArray(s.b)) return;
  const x1 = s.a[0] * w, y1 = s.a[1] * h, x2 = s.b[0] * w, y2 = s.b[1] * h;
  ctx.save();
  ctx.strokeStyle = s.c; ctx.lineWidth = s.w || 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (s.t === 'line') {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  } else if (s.t === 'rect') {
    ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  } else if (s.t === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (s.t === 'arrow') {
    const ang = Math.atan2(y2 - y1, x2 - x1), head = Math.max(11, (s.w || 4) * 4);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
    ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
    ctx.closePath(); ctx.fillStyle = s.c; ctx.fill();
  }
  ctx.restore();
}
function boardTextSize(s) { return Math.max(18, Math.min(44, +(s?.size || 26))); }
function boardTextLines(ctx, s, w) {
  const size = boardTextSize(s);
  const maxW = Math.max(60, (s.x || 0.95) * w - 12);
  const lines = [];
  String(s.text || '').split('\n').forEach(raw => {
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); return; }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = line + ' ' + words[i];
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = words[i]; }
      else line = test;
    }
    lines.push(line);
  });
  return {lines, size};
}
function boardText(ctx, s, w, h) {
  if (typeof s.x !== 'number' || typeof s.y !== 'number' || !s.text) return;
  ctx.save();
  ctx.fillStyle = s.c; ctx.font = `600 ${boardTextSize(s)}px system-ui, sans-serif`;
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
  const {lines, size} = boardTextLines(ctx, s, w);
  lines.forEach((line, i) => ctx.fillText(line, s.x * w, s.y * h + i * size * 1.25));
  ctx.restore();
}
function boardDrawStroke(ctx, s, w, h) {
  if (!s || typeof s.t !== 'string') return;
  if (BOARD_SHAPES.includes(s.t)) { boardShape(ctx, s, w, h); return; }
  if (s.t === 'text') { boardText(ctx, s, w, h); return; }
  if (!Array.isArray(s.p) || !s.p.length) return;
  if (s.p.length === 1) {
    boardDot(ctx, s.p[0][0] * w, s.p[0][1] * h, s.w / 2, s.c,
      s.t === 'erase', s.t === 'highlight' ? .38 : 1); return;
  }
  ctx.save();
  ctx.globalCompositeOperation = s.t === 'erase' ? 'destination-out' : 'source-over';
  ctx.globalAlpha = s.t === 'highlight' ? .38 : 1;
  ctx.strokeStyle = s.t === 'erase' ? '#000' : s.c;
  ctx.lineWidth = s.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  s.p.forEach((p, i) => i ? ctx.lineTo(p[0] * w, p[1] * h) : ctx.moveTo(p[0] * w, p[1] * h));
  ctx.stroke(); ctx.restore();
}
function boardBounds(s, w, h) {
  if (s?.t === 'text' && typeof s.x === 'number' && typeof s.y === 'number') {
    const ctx = boardCtx()?.ctx;
    if (ctx) {
      ctx.save(); ctx.font = `600 ${boardTextSize(s)}px system-ui, sans-serif`;
      const {lines, size} = boardTextLines(ctx, s, w);
      const wide = Math.max(1, ...lines.map(l => ctx.measureText(l).width));
      ctx.restore();
      const right = s.x * w, top = s.y * h;
      return [right - wide, top, right, top + lines.length * size * 1.25];
    }
    const size = boardTextSize(s), lines = String(s.text || '').split('\n');
    const right = s.x * w, top = s.y * h;
    const wide = Math.max(1, ...lines.map(l => l.length)) * size * .72;
    return [right - wide, top, right, top + lines.length * size * 1.25];
  }
  let pts = Array.isArray(s?.p) ? s.p : (Array.isArray(s?.a) && Array.isArray(s?.b) ? [s.a, s.b] : []);
  if (!pts.length) return null;
  return [Math.min(...pts.map(p => p[0] * w)), Math.min(...pts.map(p => p[1] * h)),
    Math.max(...pts.map(p => p[0] * w)), Math.max(...pts.map(p => p[1] * h))];
}
function boardHit(s, pts, pad, w, h) {
  const b = boardBounds(s, w, h);
  if (!b) return false;
  return pts.some(p => {
    const x = p[0] * w, y = p[1] * h;
    return x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
  });
}
function boardErase(pts, pad) {
  const c = boardCtx();
  if (!c || !pts?.length) return false;
  const removed = [];
  board.strokes.forEach((s, i) => { if (boardHit(s, pts, pad, c.w, c.h)) removed.push({i, s}); });
  if (!removed.length) return false;
  removed.reverse().forEach(({i}) => board.strokes.splice(i, 1));
  board.redo.push({k: 'erase', items: removed});
  return true;
}
function boardStatus() {
  const el = $('#bstat');
  if (el) el.textContent = `${N(board.strokes.length)} عنصر · ${boardToolName(board.tool)}`;
}
function boardRedraw() {
  const c = boardCtx();
  if (!c) return;
  c.ctx.clearRect(0, 0, c.w, c.h);
  board.strokes.forEach(s => boardDrawStroke(c.ctx, s, c.w, c.h));
  if (board.drag?.preview) boardDrawStroke(c.ctx, board.drag.preview, c.w, c.h);
  boardStatus();
}
function boardUndo() {
  if (!board.strokes.length) return;
  board.redo.push({k: 'add', s: board.strokes.pop()});
  boardSave(); boardRedraw();
}
function boardRedoLast() {
  if (!board.redo.length) return;
  const r = board.redo.pop();
  if (r && r.k === 'erase') {
    r.items.slice().sort((a, b) => a.i - b.i)
      .forEach(({i, s}) => board.strokes.splice(Math.min(i, board.strokes.length), 0, s));
  } else board.strokes.push(r?.s || r);
  boardSave(); boardRedraw();
}
async function boardView() {
  const token = ++boardLoadToken;
  app.innerHTML = `<div class="card m">جارٍ تحميل السبورة…</div>`;
  const owner = boardOwner(), key = boardKey();
  let data = null;
  if (owner && sb) {
    const {data: row, error} = await sb.from('boards')
      .select('strokes,color,width,tool,grid').eq('owner', owner).maybeSingle();
    if (error) { console.error(error); toast('تعذّر تحميل السبورة من Supabase — سيُستخدم الحفظ المحلي'); }
    else data = row || null;
  }
  if (!data) {
    // localStorage يبقى نسخة احتياطية، ويُرفع إلى Supabase عند أول تعديل.
    const legacy = [key, owner ? 'manara.board.' + owner : ''].filter(Boolean);
    for (const k of legacy) {
      try { const v = JSON.parse(safeGet(k) || 'null'); if (v) { data = v; break; } } catch (e) {}
    }
  }
  if (token !== boardLoadToken || view.p !== 'board') return;
  board = boardPack(data);
  board.drag = null;
  app.innerHTML = `<h1>السبورة الذكية</h1><div class="board-shell" id="boardShell">
    <div class="board-tools ${boardCompact ? 'compact' : ''}" role="toolbar" aria-label="أدوات السبورة">
      <b class="board-tools-title">🖊️ الأدوات</b>
      <div class="tool-grid">
        <button class="btn" id="bback" title="العودة للرئيسية" aria-label="العودة للرئيسية">🏠 <span class="tlbl">رجوع</span></button>
        ${[['pen','bp','🖊️'],['highlight','bmark','🖍️'],['erase','be','🧽'],['text','btext','🅰️'],
           ['line','bline','╱'],['arrow','barrow','➚'],['rect','brect','▭'],['ellipse','bellipse','◯']]
          .map(([t,id,ic]) => `<button class="btn alt tool-btn ${board.tool === t ? 'on' : ''}" data-tool="${t}" id="${id}" title="${boardToolName(t)}" aria-label="${boardToolName(t)}">${ic} <span class="tlbl">${boardToolName(t)}</span></button>`).join('')}
      </div>
      <div class="sep"></div>
      <div class="swatches">${BOARD_COLORS.map(c => `<button class="sw ${c === board.color ? 'on' : ''}" style="background:${c}" data-c="${c}" aria-label="اختر اللون" title="${c}"></button>`).join('')}</div>
      <div class="sep"></div>
      <label for="bw">السمك <b id="bwv">${board.width}</b></label>
      <input id="bw" type="range" min="2" max="28" value="${board.width}" aria-label="سمك الفرشاة والأشكال">
      <div class="sep"></div>
      <button class="btn alt ${board.grid ? 'on' : ''}" id="bg" title="شبكة تساعد على التناسق" aria-label="شبكة">▦ <span class="tlbl">شبكة</span></button>
      <button class="btn alt" id="bu" title="تراجع Ctrl+Z" aria-label="تراجع">↶ <span class="tlbl">تراجع</span></button>
      <button class="btn alt" id="br" title="إعادة Ctrl+Y" aria-label="إعادة">↷ <span class="tlbl">إعادة</span></button>
      <button class="btn alt" id="bpng" title="تنزيل اللوحة صورة" aria-label="تنزيل صورة">⬇️ <span class="tlbl">صورة</span></button>
      <button class="btn alt" id="bquran" title="فتح المصحف" aria-label="فتح المصحف">📖 <span class="tlbl">المصحف</span></button>
      <button class="btn" id="bfull" title="ملء الشاشة" aria-label="ملء الشاشة">⛶ <span class="tlbl">ملء الشاشة</span></button>
      <button class="btn lamp" id="bc" title="مسح السبورة" aria-label="مسح السبورة">🗑️ <span class="tlbl">مسح</span></button>
      <button class="btn alt" id="bcompact" title="${boardCompact ? 'إظهار أسماء الأدوات' : 'تصغير الأدوات'}" aria-label="${boardCompact ? 'توسيع الأدوات' : 'تصغير الأدوات'}">${boardCompact ? '🔼' : '🔽'} <span class="tlbl">${boardCompact ? 'توسيع' : 'تصغير'}</span></button>
    </div>
    <div class="card board-canvas">
      <canvas id="board" class="${board.grid ? 'grid' : ''}" aria-label="لوحة الرسم"></canvas>
      <div class="board-foot"><span class="m" id="bstat"></span><span class="m">ارسم أو اكتب بالنقر · اسحب لرسم شكل · الممحاة تحذف العناصر</span><span class="m" id="bsave">${board.owner ? 'جاهز للحفظ في Supabase' : 'محفوظ في هذا المتصفح'}</span></div>
    </div>
  </div>`;
  wireBoard();
  boardRedraw();
}
function boardQuranDlg() {
  const surahN = +(safeGet('manara.board.quran.surah') || 1);
  const ayahN = +(safeGet('manara.board.quran.ayah') || 1);
  let boardTajweedOn = safeGet('manara.board.quran.tajweed') !== '0';
  const s = D.q[surahN - 1] || D.q[0];
  const ay = Math.min(Math.max(ayahN, 1), s.v.length);
  const ayText = s.v[ay - 1] || '';
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">📖 المصحف على السبورة</h2>
    <div class="row" style="margin-bottom:10px">
      <label style="margin:0;flex:1">السورة<select id="bqs">${D.q.map(x => `<option value="${x.id}" ${x.id === s.id ? 'selected' : ''}>${N(x.id)}. ${E(x.name)}</option>`).join('')}</select></label>
      <label style="margin:0;width:120px">الآية<select id="bqa">${s.v.map((_, i) => `<option value="${i + 1}" ${i + 1 === ay ? 'selected' : ''}>${N(i + 1)}</option>`).join('')}</select></label>
    </div>
    <label style="display:flex;align-items:center;gap:6px;margin:0 0 8px"><input type="checkbox" id="bqtj" ${boardTajweedOn ? 'checked' : ''}> تلوين أحكام التجويد</label>
    <div class="card ar qtxt" id="bqprev" style="margin:0;line-height:2.1">${E(ayText)} ﴿${N(ay)}﴾</div>
    <div id="bqlegend">${boardTajweedOn ? tajweedLegend() : ''}</div>
    <div class="row" style="margin-top:14px;flex-wrap:wrap">
      <button class="btn" id="bqadd">إضافة للسبورة</button>
      <button class="btn alt" id="bqgo">فتح صفحة القرآن</button>
      <button class="btn alt" id="bqx">إغلاق</button>
    </div>`;
  d.showModal();
  let bqReq = 0;
  const refresh = async () => {
    const sn = +$('#bqs').value;
    const ss = D.q[sn - 1];
    const prevA = +($('#bqa').value || 1);
    $('#bqa').innerHTML = ss.v.map((_, i) => `<option value="${i + 1}" ${i + 1 === Math.min(prevA, ss.v.length) ? 'selected' : ''}>${N(i + 1)}</option>`).join('');
    const an = +$('#bqa').value;
    const prev = $('#bqprev');
    prev.textContent = (ss.v[an - 1] || '') + ' ﴿' + N(an) + '﴾';
    prev.classList.remove('tajweed-text');
    $('#bqlegend').innerHTML = boardTajweedOn ? tajweedLegend() : '';
    safeSet('manara.board.quran.surah', String(sn));
    safeSet('manara.board.quran.ayah', String(an));
    if (!boardTajweedOn) return;
    const req = ++bqReq;
    try {
      const map = await fetchTajweedSurah(sn);
      if (req !== bqReq || !d.open) return;
      const html = map.get(an);
      if (html) { prev.innerHTML = sanitizeTajweed(html); prev.classList.add('tajweed-text'); }
    } catch (err) {
      console.error('Tajweed:', err);
      if (req === bqReq) toast('تعذّر تحميل تلوين التجويد؛ يُعرض النص العادي.');
    }
  };
  $('#bqs').onchange = refresh;
  $('#bqa').onchange = refresh;
  $('#bqtj').onchange = e => {
    boardTajweedOn = e.target.checked;
    safeSet('manara.board.quran.tajweed', boardTajweedOn ? '1' : '0');
    refresh();
  };
  refresh();
  $('#bqx').onclick = () => d.close();
  $('#bqgo').onclick = () => { d.close(); go({p: 'quran', n: +$('#bqs').value}); };
  $('#bqadd').onclick = () => {
    const sn = +$('#bqs').value, an = +$('#bqa').value;
    const ss = D.q[sn - 1], txt = ss.v[an - 1] || '';
    const size = Math.max(22, Math.min(38, board.width * 5));
    board.strokes.push({
      t: 'text', x: 0.95, y: 0.12 + Math.min(board.strokes.filter(s => s.t === 'text').length * 0.1, 0.6),
      text: `${txt} ﴿${N(an)}﴾  [${ss.name}]`, c: board.color, size
    });
    if (board.strokes.length > 400) board.strokes.shift();
    board.redo = [];
    boardSave();
    boardRedraw();
    safeSet('manara.board.quran.surah', String(sn));
    safeSet('manara.board.quran.ayah', String(an));
    d.close();
    toast('أُضيفت الآية إلى السبورة');
  };
}
function wireBoard() {
  const cv = $('#board');
  const shell = $('#boardShell');
  if ($('#bback')) $('#bback').onclick = () => go({p: 'home'});
  if ($('#bcompact')) $('#bcompact').onclick = () => {
    boardCompact = !boardCompact;
    try { safeSet('manara.board.compact', boardCompact ? 'on' : 'off'); } catch (e) {}
    $('.board-tools').classList.toggle('compact', boardCompact);
    const b = $('#bcompact');
    b.innerHTML = boardCompact ? '🔼 <span class="tlbl">توسيع</span>' : '🔽 <span class="tlbl">تصغير</span>';
    b.title = boardCompact ? 'إظهار أسماء الأدوات' : 'تصغير الأدوات';
    b.setAttribute('aria-label', boardCompact ? 'توسيع الأدوات' : 'تصغير الأدوات');
    boardRedraw();
  };
  if ($('#bquran')) $('#bquran').onclick = boardQuranDlg;
  if ($('#bfull') && shell) $('#bfull').onclick = async () => {
    if (boardIsFull()) {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {}
      }
      setFakeFull(false);
      return;
    }
    const req = shell.requestFullscreen || shell.webkitRequestFullscreen;
    if (!req) { setFakeFull(true); return; }
    try { await req.call(shell); }
    catch (e) { setFakeFull(true); } // وضع بديل ملء الشاشة إن منع المتصفح Fullscreen API
  };
  syncFullBtn();
  const point = e => {
    const r = cv.getBoundingClientRect();
    const clamp = v => Math.min(1, Math.max(0, v));
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  };
  const closeTextForm = commit => {
    const f = $('#btextform');
    if (!f) return;
    const val = f.querySelector('textarea')?.value.trim() || '';
    f.remove();
    if (!commit || !val) return;
    board.strokes.push({t: 'text', x: +f.dataset.x, y: +f.dataset.y, text: val, c: board.color,
      size: Math.max(18, Math.min(44, board.width * 5))});
    if (board.strokes.length > 400) board.strokes.shift();
    board.redo = []; boardSave(); boardRedraw();
  };
  const openTextForm = p => {
    $('#btextform')?.remove();
    const wrap = $('.board-canvas'), cr = wrap.getBoundingClientRect(), br = cv.getBoundingClientRect();
    const f = document.createElement('div');
    f.id = 'btextform'; f.className = 'board-text-form';
    f.dataset.x = p[0]; f.dataset.y = p[1];
    f.style.left = `${br.left - cr.left + Math.max(4, Math.min(p[0] * br.width - 190, br.width - 210))}px`;
    f.style.top = `${br.top - cr.top + Math.max(4, Math.min(p[1] * br.height, br.height - 100))}px`;
    f.innerHTML = `<textarea dir="rtl" placeholder="اكتب النص هنا..."></textarea>
      <div style="display:flex;flex-direction:column;gap:6px">
        <button class="btn lamp" type="button" data-ok>إضافة</button>
        <button class="btn alt" type="button" data-no>إلغاء</button>
      </div>`;
    wrap.appendChild(f);
    const ta = f.querySelector('textarea');
    f.querySelector('[data-ok]').onclick = () => closeTextForm(true);
    f.querySelector('[data-no]').onclick = () => closeTextForm(false);
    ta.onkeydown = e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeTextForm(true); }
      if (e.key === 'Escape') { e.preventDefault(); closeTextForm(false); }
    };
    ta.focus();
  };
  cv.addEventListener('pointerdown', e => {
    e.preventDefault();
    const p = point(e);
    if (board.tool === 'text') { openTextForm(p); return; }
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    if (BOARD_SHAPES.includes(board.tool)) {
      const s = {t: board.tool, c: board.color, w: board.width, a: p, b: p};
      board.drag = {id: e.pointerId, shape: true, stroke: s, preview: s};
      boardRedraw(); return;
    }
    const width = board.tool === 'erase' || board.tool === 'highlight' ? Math.max(12, board.width * 3) : board.width;
    board.drag = {id: e.pointerId, stroke: {c: board.color, w: width, t: board.tool, p: [p]}};
    const c = boardCtx();
    boardDot(c.ctx, p[0] * c.w, p[1] * c.h, width / 2, board.color,
      board.tool === 'erase', board.tool === 'highlight' ? .38 : 1);
  });
  cv.addEventListener('pointermove', e => {
    const d = board.drag;
    if (!d || d.id !== e.pointerId) return;
    e.preventDefault();
    const p = point(e);
    if (d.shape) { d.stroke.b = p; d.preview = d.stroke; boardRedraw(); return; }
    const last = d.stroke.p[d.stroke.p.length - 1];
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 0.001) return;
    d.stroke.p.push(p);
    const c = boardCtx();
    boardSegment(c.ctx, last, p, c.w, c.h, d.stroke);
  });
  const end = e => {
    const d = board.drag;
    if (!d || d.id !== e.pointerId) return;
    board.drag = null;
    if (d.shape) {
      if (Math.abs(d.stroke.b[0] - d.stroke.a[0]) + Math.abs(d.stroke.b[1] - d.stroke.a[1]) < .012) {
        boardRedraw(); return;
      }
      board.strokes.push(d.stroke);
      if (board.strokes.length > 400) board.strokes.shift();
      board.redo = []; boardSave(); boardRedraw(); return;
    }
    if (d.stroke.t === 'erase') {
      if (boardErase(d.stroke.p || [], Math.max(18, board.width * 3) / 2)) boardSave();
      boardRedraw(); return;
    }
    board.strokes.push(d.stroke);
    if (board.strokes.length > 400) board.strokes.shift();
    board.redo = [];
    boardSave(); boardRedraw();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  const setTool = t => {
    if (!BOARD_TOOLS.includes(t)) return;
    board.tool = t;
    app.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    if ($('#btextform')) closeTextForm(false);
    boardSave(); boardStatus();
  };
  app.querySelectorAll('.tool-btn').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  app.querySelectorAll('.sw').forEach(b => b.onclick = () => {
    board.color = b.dataset.c;
    app.querySelectorAll('.sw').forEach(x => x.classList.toggle('on', x === b));
    if (board.tool === 'erase') setTool('pen'); else { boardSave(); boardStatus(); }
  });
  $('#bw').oninput = e => { board.width = +e.target.value; $('#bwv').textContent = board.width; boardSave(); };
  $('#bg').onclick = () => {
    board.grid = !board.grid;
    cv.classList.toggle('grid', board.grid);
    $('#bg').classList.toggle('on', board.grid);
    boardSave();
  };
  $('#bu').onclick = boardUndo;
  $('#br').onclick = boardRedoLast;
  $('#bc').onclick = () => {
    if (!board.strokes.length || !confirm('مسح كل ما رسمته على السبورة؟')) return;
    board.redo.push({k: 'erase', items: board.strokes.map((s, i) => ({i, s}))});
    board.strokes = []; boardSave(); boardRedraw(); toast('تم مسح السبورة');
  };
  $('#bpng').onclick = () => {
    const out = document.createElement('canvas');
    out.width = cv.width; out.height = cv.height;
    const c = out.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    if (board.grid) {
      const r = cv.getBoundingClientRect(), step = 24 * (out.width / Math.max(1, r.width));
      c.fillStyle = '#cbd8d6';
      for (let x = 0; x < out.width; x += step) for (let y = 0; y < out.height; y += step) {
        c.beginPath(); c.arc(x, y, Math.max(1, step / 24), 0, Math.PI * 2); c.fill();
      }
    }
    c.drawImage(cv, 0, 0);
    const a = document.createElement('a');
    a.download = 'سبورة-منارة.png'; a.href = out.toDataURL('image/png'); a.click();
  };
}
addEventListener('keydown', e => {
  if (view.p !== 'board' || !board || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); boardUndo(); }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); boardRedoLast(); }
});
addEventListener('resize', () => { if (view.p === 'board') boardRedraw(); });

/* ---------- Teacher views ---------- */
function thome() {
  const rd = students.filter(s => prog(s).pct >= 80 && s.lv !== 'متقدم');
  const pending = recitations.filter(r => r.status === 'pending').length;
  const soon = nearTasks(), late = lateRecitations(), redo = redoRequests();
  const tot = assigns.reduce((a, x) => a + tgt(x).length, 0),
        dn = assigns.reduce((a, x) => a + tgt(x).filter(s => done[s.id].has(x.id)).length, 0);
  app.innerHTML = `<h1>أهلاً بك يا معلم</h1><div class="stats">
    <div class="card stat"><i class="si">👥</i><b>${N(students.length)}</b><span>طالب</span></div>
    <div class="card stat"><i class="si">📌</i><b>${N(assigns.length)}</b><span>مهمة مُسندة</span></div>
    <div class="card stat c-good"><i class="si">✅</i><b>${N(dn)} / ${N(tot)}</b><span>تسليمات أُنجزت</span></div>
    <div class="card stat c-warn"><i class="si">⬆️</i><b>${N(rd.length)}</b><span>جاهزون للترقية</span></div>
    <div class="card stat c-warn"><i class="si">🎙️</i><b>${N(pending)}</b><span>تلاوات بانتظار</span></div>
    <div class="card stat c-bad"><i class="si">🔁</i><b>${N(redo.length)}</b><span>إعادات مطلوبة</span></div></div>` +
    (pending ? `<div class="card" style="border:2px solid var(--lamp)"><b>${N(pending)} تلاوة بانتظار المراجعة</b><p class="m" style="margin:4px 0 8px">استمع إليها واعتمدها أو اطلب إعادة التسجيل.</p><button class="btn lamp" id="gr">فتح التلاوات</button></div>` : '') +
    notifyPanel(soon, 'teacher') +
    livePanel() +
    lateRecPanel(late) +
    redoPanel(redo) +
    (rd.length ? `<div class="card" style="border:2px solid var(--lamp)"><b>أنهوا معظم مستواهم</b>${rd.map(s => `<div class="row" style="margin-top:6px"><span class="grow">${E(s.n)} (${prog(s).pct}%)</span><button class="btn lamp" data-up="${s.id}">ترقية إلى ${LV[LV.indexOf(s.lv) + 1]}</button></div>`).join('')}</div>` : '') +
    (students.length ? `<div class="card"><p style="margin:0 0 10px">من «المنهج» تعاين الدروس وتسندها، ومن «الطلاب» ترى تقدم كل طالب.</p><button class="btn" id="g1">فتح المنهج</button></div>`
      : `<div class="card"><p style="margin:0">لا يوجد طلاب بعد. أضف طالباً جديداً من الزر أعلاه، أو شغّل بيانات تجريبية في بيئة منفصلة فقط.</p></div>`);
  if ($('#g1')) $('#g1').onclick = () => go({p: 'cur'});
  if ($('#glive')) $('#glive').onclick = () => go({p: 'live'});
  if ($('#gr')) $('#gr').onclick = () => go({p: 'recitations'});
  if ($('#gn')) $('#gn').onclick = () => go({p: 'tasks'});
  if ($('#seed')) $('#seed').onclick = seedDemo;
  wireLate(); wireRedo();
  app.querySelectorAll('[data-up]').forEach(b => b.onclick = () => {
    const s = students.find(x => x.id === b.dataset.up);
    s.lv = LV[LV.indexOf(s.lv) + 1];
    toast('تمت الترقية');
    render();
    persistPromotion(s);
  });
}
function tstud() {
  app.innerHTML = `<h1>الطلاب</h1><div class="row" style="margin-bottom:10px"><div class="grow m">${N(students.length)} طالب مسجّل · ${N(roles.filter(r => r.role === 'student').length)} حساب طالب</div><button class="btn alt" id="invites">🔗 رموز الدعوة</button><button class="btn" id="adds">+ إضافة طالب</button></div><div class="card tbl"><table><thead><tr><th>الطالب</th><th>المستوى</th><th>التقدم في مستواه</th><th>أنجز</th><th>الحساب</th><th>إجراءات</th></tr></thead><tbody>${students.map(s => {
    const p = prog(s), acc = roles.find(r => r.student_id === s.id);
    return `<tr><td><b>${E(s.n)}</b></td><td><span class="tag">${s.lv}</span></td><td><div class="bar" title="${p.pct}%"><i style="width:${p.pct}%"></i></div></td><td>${N(done[s.id].size)} درساً</td><td>${acc ? `<span class="tag">${E(acc.email || 'مربوط')}</span>` : '<span class="m">—</span>'}</td><td class="row" style="gap:4px;flex-wrap:wrap"><button class="btn alt" data-p="${s.id}">ملف</button><button class="btn alt" data-v="${s.id}">عرض</button><button class="btn alt" data-e="${s.id}">تعديل</button><button class="btn alt" data-ac="${s.id}">حساب</button><button class="btn alt" data-d="${s.id}">حذف</button></td></tr>`;
  }).join('')}</tbody></table></div>`;
  app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => profileDlg(b.dataset.p));
  app.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { mode = 'S'; sid = b.dataset.v; go({p: 'home'}); });
  app.querySelectorAll('[data-e]').forEach(b => b.onclick = () => studentDlg(b.dataset.e));
  app.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => accountDlg(b.dataset.ac));
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => {
    const s = students.find(x => x.id === b.dataset.d);
    if (!confirm(`حذف الطالب «${s.n}» وكل إنجازاته؟`)) return;
    if (await removeStudent(s.id)) {
      students = students.filter(x => x.id !== s.id);
      delete done[s.id];
      if (sid === s.id) sid = students[0]?.id || null;
      toast('تم حذف الطالب');
      render();
    }
  });
  $('#adds').onclick = () => studentDlg(null);
  $('#invites').onclick = inviteDlg;
}
function genInviteCode() {
  return 'MAN-' + uidPart().replace(/-/g, '').slice(0, 8).toUpperCase();
}
async function inviteDlg() {
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">رموز دعوة الطلاب</h2>
    <div class="m">شارك الرمز مع الطالب ليستخدمه في شاشة الدخول ← «سجّل كطالب». الرمز ينشئ حساب طالب فقط، ولا يمنح صلاحية المعلّم.</div>
    <div id="inviteList" class="card" style="margin-top:12px">جارٍ التحميل…</div>
    <h3>إنشاء رمز جديد</h3>
    <label>عدد الطلاب المسموح لهم</label><input id="ivUses" type="number" min="1" max="100" value="1">
    <label>مدة الصلاحية بالأيام (0 = بلا انتهاء)</label><input id="ivDays" type="number" min="0" max="365" value="7">
    <div class="row" style="margin-top:14px"><button class="btn" id="ivGen">إنشاء رمز</button><button class="btn alt" id="ivClose">إغلاق</button></div>`;
  d.showModal();
  $('#ivClose').onclick = () => d.close();
  const list = $('#inviteList');
  const refresh = async () => {
    const {data, error} = await sb.from('student_invites')
      .select('id,code,uses,max_uses,expires_at,active,created_at')
      .order('created_at', {ascending: false});
    if (error) { list.innerHTML = `<div class="m">${E(friendlySetupError(error.message))}</div>`; return; }
    list.innerHTML = data.length ? data.map(v => {
      const exp = v.expires_at ? new Date(v.expires_at).toLocaleDateString('ar-EG') : 'بلا انتهاء';
      return `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="grow"><b dir="ltr">${E(v.code)}</b><div class="m">${N(v.uses)} / ${N(v.max_uses)} · ${E(exp)}${v.active ? '' : ' · معطّل'}</div></div><button class="btn alt mini" data-ivcopy="${E(v.code)}">نسخ</button><button class="btn alt mini" data-ivdel="${E(v.id)}">حذف</button></div>`;
    }).join('') : `<div class="m">لا توجد رموز بعد. أنشئ رمزاً وأرسله للطلاب.</div>`;
    list.querySelectorAll('[data-ivcopy]').forEach(b => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.ivcopy); toast('تم نسخ الرمز'); }
      catch { prompt('رمز الدعوة:', b.dataset.ivcopy); }
    });
    list.querySelectorAll('[data-ivdel]').forEach(b => b.onclick = async () => {
      if (!confirm('حذف هذا الرمز؟')) return;
      const {error} = await sb.from('student_invites').delete().eq('id', b.dataset.ivdel);
      if (error) { toast(friendlySetupError(error.message)); return; }
      toast('تم حذف الرمز'); await refresh();
    });
  };
  await refresh();
  $('#ivGen').onclick = async () => {
    const btn = $('#ivGen'); btn.disabled = true;
    const uses = Math.min(100, Math.max(1, +$('#ivUses').value || 1));
    const days = Math.min(365, Math.max(0, +$('#ivDays').value || 0));
    const expires_at = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
    let code = genInviteCode(), tries = 0;
    while (tries++ < 3) {
      const {error} = await sb.from('student_invites')
        .insert({code, max_uses: uses, expires_at, created_by: user.id});
      if (!error) { toast('تم إنشاء الرمز'); btn.disabled = false; await refresh(); return; }
      if (error.code === '23505') { code = genInviteCode(); continue; }
      toast(friendlySetupError(error.message)); btn.disabled = false; return;
    }
    toast('تعذّر توليد رمز فريد، حاول مرة أخرى'); btn.disabled = false;
  };
}
function studentDlg(id) {
  const s = id ? students.find(x => x.id === id) : null;
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">${s ? 'تعديل الطالب' : 'إضافة طالب'}</h2><label>الاسم</label><input id="sn" value="${E(s?.n || '')}" placeholder="اسم الطالب"><label>المستوى</label><select id="sl">${LV.map(l => `<option value="${l}" ${s?.lv === l ? 'selected' : ''}>${l}</option>`).join('')}</select><div class="row" style="margin-top:14px"><button class="btn" id="ok">حفظ</button><button class="btn alt" id="x">إلغاء</button></div>`;
  d.showModal();
  $('#x').onclick = () => d.close();
  $('#ok').onclick = async () => {
    const name = $('#sn').value.trim();
    if (!name) { toast('اكتب اسم الطالب'); return; }
    const rec = {id: s?.id || ('s' + Date.now()), n: name, lv: $('#sl').value};
    const ok = await persistStudent(rec, !s);
    if (!ok) return;
    if (s) { s.n = rec.n; s.lv = rec.lv; }
    else { students.push(rec); done[rec.id] = new Set(); }
    d.close();
    toast('تم حفظ الطالب');
    render();
  };
}
function profileDlg(id) {
  const s = students.find(x => x.id === id);
  if (!s) return;
  const p = prog(s), acc = roles.find(r => r.student_id === id);
  const myAssigns = assigns.filter(a => tgt(a).includes(s));
  const myRec = recitations.filter(r => r.student_id === id);
  const late = lateRecitations(id).length, redo = redoRequests(id).length;
  const stars = starsOf(id);
  const subs = SECS.map(x => {
    const it = D.items.filter(i => i.sec === x.id);
    const c = it.filter(i => done[id].has(i.id)).length;
    return {x, c, t: it.length, pct: it.length ? Math.round(c / it.length * 100) : 0};
  });
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">ملف الطالب: ${E(s.n)}</h2>
    <div class="card"><div class="row"><div class="grow"><b>${E(s.lv)}</b><div class="m">${acc ? E(acc.email || 'حساب مربوط') : 'لا يوجد حساب دخول'}</div></div><span class="tag">${N(p.pct)}% في مستواه</span></div></div>
    <div class="stats" style="margin:10px 0">
      <div class="card stat"><b>${N(done[id].size)}</b><span>درس منجز</span></div>
      <div class="card stat c-warn"><i class="si">⭐</i><b>${N(stars.total)}</b><span>نجمة إنجاز</span></div>
      <div class="card stat"><b>${N(myRec.filter(r => r.status === 'approved').length)}</b><span>تلاوة مقبولة</span></div>
      <div class="card stat"><b>${N(myRec.filter(r => r.status === 'pending').length)}</b><span>بانتظار المراجعة</span></div>
      <div class="card stat"><b>${N(late)}</b><span>تأخير تلاوة</span></div>
      <div class="card stat"><b>${N(redo)}</b><span>إعادة مطلوبة</span></div>
    </div>
    <h3 style="margin:12px 0 4px">تقدّم المواد</h3>
    <div class="card">${subs.map(x => `<div class="row" style="margin:6px 0"><div class="grow">${x.x.icon} ${E(x.x.t)} <span class="m">${N(x.c)}/${N(x.t)}</span></div><div style="width:40%"><div class="bar" title="${x.pct}%"><i style="width:${x.pct}%"></i></div></div><b>${N(x.pct)}%</b></div>`).join('')}</div>
    <h3 style="margin:12px 0 4px">المهام المسندة</h3>
    <div class="card">${myAssigns.length ? myAssigns.map(a => `<div class="row" style="margin:5px 0"><div class="grow">${E(IT[a.id]?.t || a.id)}<div class="m">${E(dueInfo(a).label)}</div></div>${done[id].has(a.id) ? '<span class="tag ok">✓ منجز</span>' : dueTag(a)}</div>`).join('') : '<div class="m">لا توجد مهام مسندة.</div>'}</div>
    <h3 style="margin:12px 0 4px">التلاوات</h3>
    <div class="card">${myRec.length ? myRec.map(r => `<div class="row" style="margin:5px 0;flex-wrap:wrap"><div class="grow">${recWhere(r)}<div class="m">${new Date(r.created_at).toLocaleString('ar-EG')}</div></div><span class="tag ${r.status === 'approved' ? '' : 'w'}">${RECT[r.status] || r.status}</span>${quizTag(r)}</div>`).join('') : '<div class="m">لا توجد تلاوات مسجّلة.</div>'}</div>
    <div class="row" style="margin-top:14px"><button class="btn" id="px">إغلاق</button></div>`;
  d.showModal();
  $('#px').onclick = () => d.close();
}

function accountDlg(id) {
  const s = students.find(x => x.id === id);
  const acc = roles.find(r => r.student_id === id);
  const d = $('#dlg');
  if (!acc) {
    d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">حساب ${E(s.n)}</h2><p class="m">سيستطيع الطالب الدخول ومشاهدة تقدّمه ومهامه فقط.</p><label>بريد الطالب</label><input id="ae" type="email" placeholder="student@example.com"><label>كلمة المرور</label><input id="ap" type="password" placeholder="6 أحرف على الأقل"><div class="row" style="margin-top:14px"><button class="btn" id="ok">إنشاء الحساب</button><button class="btn alt" id="x">إلغاء</button></div>`;
    d.showModal();
    $('#x').onclick = () => d.close();
    $('#ok').onclick = async () => {
      const email = $('#ae').value.trim(), password = $('#ap').value;
      const {data, error} = await sb.rpc('create_student_account', {p_student_id: id, p_email: email, p_password: password});
      if (error) { toast(error.message); return; }
      roles.push({user_id: data, role: 'student', student_id: id, email: email.toLowerCase()});
      d.close(); toast('تم إنشاء حساب الطالب'); render();
    };
  } else {
    d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">حساب ${E(s.n)}</h2><div class="card"><b>${E(acc.email || '—')}</b><div class="m">حساب طالب مرتبط</div></div><label>كلمة مرور جديدة</label><input id="np" type="password" placeholder="اتركها فارغة للإبقاء على الحالية"><div class="row" style="margin-top:14px;flex-wrap:wrap"><button class="btn" id="rst">تحديث كلمة المرور</button><button class="btn alt" id="rm">إلغاء الربط</button><button class="btn alt" id="x">إغلاق</button></div>`;
    d.showModal();
    $('#x').onclick = () => d.close();
    $('#rst').onclick = async () => {
      const password = $('#np').value;
      if (!password) { toast('اكتب كلمة مرور جديدة'); return; }
      const {error} = await sb.rpc('reset_student_password', {p_student_id: id, p_password: password});
      if (error) { toast(error.message); return; }
      d.close(); toast('تم تحديث كلمة المرور');
    };
    $('#rm').onclick = async () => {
      if (!confirm('إلغاء ربط الحساب بالطالب؟ سيُحذف حساب الدخول ويبقى تقدّمه محفوظاً.')) return;
      const {error} = await sb.rpc('remove_student_account', {p_student_id: id});
      if (error) { toast(error.message); return; }
      roles = roles.filter(r => r.student_id !== id);
      d.close(); toast('تم إلغاء الربط'); render();
    };
  }
}
function tcur() {
  const sec = view.sec || SECS[0].id;
  app.innerHTML = `<h1>المنهج</h1><div class="row tabs">${SECS.map(s => `<button class="chip ${s.id === sec ? 'on' : ''}" data-s="${s.id}">${s.icon} ${s.t}</button>`).join('')}</div>` +
    D.items.filter(i => i.sec === sec).map(i => `<div class="card it"><div class="grow"><b>${E(i.t)}</b> <span class="tag">${i.lv}</span> <span class="tag w">مسودة</span></div><button class="btn alt" data-v="${i.id}">معاينة</button><button class="btn" data-a="${i.id}">إسناد</button></div>`).join('');
  app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => go({p: 'cur', sec: b.dataset.s}));
  app.querySelectorAll('[data-v]').forEach(b => b.onclick = () => go({p: 'lesson', id: b.dataset.v, back: view}));
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => assign(b.dataset.a));
}
function assign(id) {
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">إسناد: ${E(IT[id]?.t || id)}</h2><label>إلى</label><select id="to"><option value="all">كل الطلاب</option>${students.map(s => `<option value="${s.id}">${E(s.n)} (${s.lv})</option>`).join('')}</select>` +
    `<label>التاريخ (للتذكير التلقائي)</label><input id="dd" type="date">` +
    `<label>نص الموعد (اختياري، يقبل اسماً مثل الخميس)</label><input id="due" type="text" placeholder="مثلاً: الخميس"><div class="row" style="margin-top:14px"><button class="btn" id="ok">إسناد</button><button class="btn alt" id="x">إلغاء</button></div>`;
  d.showModal();
  $('#x').onclick = () => d.close();
  $('#ok').onclick = () => {
    const date = $('#dd').value || null;
    const typed = $('#due').value.trim();
    const dt = date ? parseDay(date) : dueDateOf({due: typed});
    const due = date ? DAYS[dt.getDay()] : (typed || (dt ? DAYS[dt.getDay()] : 'بلا موعد'));
    const a = {id, to: $('#to').value, due, date: dt ? isoDay(dt) : null};
    assigns.push(a);
    d.close();
    toast('تم الإسناد مع الموعد');
    go({p: 'tasks'});
    persistAssign(a);
  };
}

function dueDlg(dbId) {
  const a = assigns.find(x => x.dbId === dbId);
  if (!a) return;
  const current = dueDateOf(a);
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">تعديل موعد: ${E(IT[a.id]?.t || a.id)}</h2><label>التاريخ</label><input id="ed" type="date" value="${current ? isoDay(current) : ''}">` +
    `<label>نص الموعد (اختياري)</label><input id="et" type="text" value="${E(a.due === 'بلا موعد' ? '' : a.due)}" placeholder="مثلاً: الخميس"><div class="row" style="margin-top:14px"><button class="btn" id="ok">حفظ</button><button class="btn alt" id="x">إلغاء</button></div>`;
  d.showModal();
  $('#x').onclick = () => d.close();
  $('#ok').onclick = async () => {
    const date = $('#ed').value || null;
    const typed = $('#et').value.trim();
    const dt = date ? parseDay(date) : dueDateOf({due: typed});
    const text = date ? DAYS[dt.getDay()] : (typed || (dt ? DAYS[dt.getDay()] : 'بلا موعد'));
    if (!await updateDue(dbId, text, dt ? isoDay(dt) : null)) return;
    Object.assign(a, {due: text, date: dt ? isoDay(dt) : null});
    d.close(); toast('تم تحديث الموعد'); render();
  };
}

function liveDlg() {
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">جدولة حصة مباشرة</h2>
    <label>عنوان الحصة</label><input id="lt" type="text" placeholder="مثلاً: شرح الوحدة الأولى">
    <label>الدرس المرتبط (اختياري)</label><select id="ll"><option value="">بدون درس محدد</option>${D.items.map(i => `<option value="${i.id}">${E(i.t)} (${i.lv})</option>`).join('')}</select>
    <label>إلى</label><select id="lo"><option value="all">كل الطلاب</option>${students.map(s => `<option value="${s.id}">${E(s.n)} (${s.lv})</option>`).join('')}</select>
    <label>التاريخ</label><input id="ld" type="date" value="${isoDay(new Date())}">
    <label>الوقت</label><input id="lm" type="time" value="17:00">
    <label>المدة بالدقائق</label><input id="lx" type="number" min="5" max="240" value="45">
    <div class="row" style="margin-top:14px"><button class="btn" id="ok">جدولة</button><button class="btn alt" id="x">إلغاء</button></div>`;
  d.showModal();
  $('#x').onclick = () => d.close();
  $('#ok').onclick = async () => {
    const title = $('#lt').value.trim(), date = $('#ld').value, time = $('#lm').value;
    if (!title || !date || !time) { toast('اكتب العنوان واختر التاريخ والوقت'); return; }
    const starts = new Date(`${date}T${time}:00`);
    if (Number.isNaN(starts.getTime())) { toast('التاريخ أو الوقت غير صالح'); return; }
    const row = {
      teacher: user.id,
      title,
      lesson_id: $('#ll').value || null,
      target: $('#lo').value,
      starts_at: starts.toISOString(),
      duration_min: Math.min(240, Math.max(5, +$('#lx').value || 45)),
      room_name: newRoom(),
      status: 'scheduled'
    };
    const saved = await persistLiveClass(row);
    if (!saved) return;
    liveClasses.push(saved);
    d.close();
    toast('تم جدولة الحصة');
    go({p: 'live'});
  };
}
function ttasks() {
  app.innerHTML = `<h1>المهام</h1>` + notifyPanel(nearTasks()) + lateRecPanel(lateRecitations()) +
    (assigns.length ? assigns.map(a => {
      const t = tgt(a), n = t.filter(s => done[s.id].has(a.id)).length, info = dueInfo(a);
      const label = info.days === null ? E(a.due) : E(info.label) + (a.due && a.due !== DAYS[parseDay(a.date)?.getDay()] && info.label.indexOf(a.due) < 0 ? ` (${E(a.due)})` : '');
      return `<div class="card it"><div class="grow"><b>${E(IT[a.id]?.t || a.id)}</b><div class="m">إلى: ${a.to === 'all' ? 'كل الطلاب' : E(t[0]?.n || '—')} · الموعد: ${label}</div></div>${dueTag(a)}<span class="tag">${N(n)} / ${N(t.length)} سلّموا</span><button class="btn alt" data-edue="${a.dbId}">تعديل الموعد</button><button class="btn alt" data-del="${a.dbId}">حذف</button></div>`;
    }).join('') : `<div class="card">لا توجد مهام بعد.</div>`);
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('حذف هذه المهمة؟')) return;
    if (await removeAssign(+b.dataset.del)) {
      assigns = assigns.filter(x => x.dbId !== +b.dataset.del);
      toast('تم حذف المهمة');
      render();
    }
  });
  app.querySelectorAll('[data-edue]').forEach(b => b.onclick = () => dueDlg(+b.dataset.edue));
  wireLate();
}

function tlive() {
  const rows = [...liveClasses].sort((a, b) => liveStart(a) - liveStart(b));
  app.innerHTML = `<h1>الحصص المباشرة</h1><div class="row" style="margin-bottom:10px"><div class="grow m">غرفة فيديو وصوت لكل حصة داخل منارة، وحضور الطلاب محفوظ في Supabase.</div><button class="btn" id="nlive">+ جدولة حصة</button></div>` +
    (rows.length ? rows.map(c => {
      const actions = [
        c.status === 'scheduled' ? `<button class="btn" data-lstart="${c.id}">▶️ ابدأ الحصة</button>` : '',
        c.status === 'live' ? `<button class="btn" data-lopen="${c.id}">🎥 دخول الغرفة</button><button class="btn alt" data-lend="${c.id}">إنهاء</button>` : '',
        `<button class="btn alt" data-llink="${c.id}">🔗 نسخ الرابط</button>`,
        `<button class="btn alt" data-ldel="${c.id}">🗑️ حذف</button>`
      ].join('');
      return `<div class="card task"><div class="grow"><b>${E(c.title)}</b><div class="m">${E(liveWhen(c))} · ${E(liveTargetNames(c))} · ${N(liveCount(c.id))} حضور</div>${c.lesson_id ? `<div class="m">الدرس: ${E(IT[c.lesson_id]?.t || c.lesson_id)}</div>` : ''}</div><span class="tag ${c.status === 'live' ? 'ok' : 'w'}">${E(liveStatusLabel(c))}</span><div class="row" style="gap:4px;flex-wrap:wrap">${actions}</div></div>`;
    }).join('') : `<div class="card">لا توجد حصص مجدولة بعد. ابدأ بجدولة حصة جديدة.</div>`);
  $('#nlive').onclick = () => liveDlg();
  app.querySelectorAll('[data-lstart]').forEach(b => b.onclick = async () => {
    const c = liveClasses.find(x => x.id === b.dataset.lstart);
    if (!c || !await setLiveStatus(c.id, 'live')) return;
    c.status = 'live';
    c._liveOpenedAt = Date.now();
    toast('بدأت الحصة');
    go({p: 'liveRoom', id: c.id});
  });
  app.querySelectorAll('[data-lopen]').forEach(b => b.onclick = () => go({p: 'liveRoom', id: b.dataset.lopen}));
  app.querySelectorAll('[data-lend]').forEach(b => b.onclick = async () => {
    const c = liveClasses.find(x => x.id === b.dataset.lend);
    if (!c || !await setLiveStatus(c.id, 'ended')) return;
    c.status = 'ended'; toast('انتهت الحصة'); render();
  });
  app.querySelectorAll('[data-llink]').forEach(b => b.onclick = async () => {
    const c = liveClasses.find(x => x.id === b.dataset.llink);
    if (!c) return;
    const link = jitsiLink(c.room_name, true);
    try { await navigator.clipboard.writeText(link); toast('تم نسخ رابط الحصة'); }
    catch { prompt('رابط الحصة:', link); }
  });
  app.querySelectorAll('[data-ldel]').forEach(b => b.onclick = async () => {
    if (!confirm('حذف هذه الحصة وبيانات حضورها؟')) return;
    if (!await removeLiveClass(b.dataset.ldel)) return;
    liveClasses = liveClasses.filter(x => x.id !== b.dataset.ldel);
    attendance = attendance.filter(a => a.class_id !== b.dataset.ldel);
    toast('تم حذف الحصة'); render();
  });
}

function reportData() {
  const subs = SECS.map(x => {
    const it = D.items.filter(i => i.sec === x.id);
    const total = students.length * it.length;
    const cnt = students.reduce((a, s) => a + it.filter(i => done[s.id].has(i.id)).length, 0);
    return {x, it, total, cnt, pct: total ? Math.round(cnt / total * 100) : 0};
  });
  const rows = students.map(s => {
    const r = {name: s.n, level: s.lv, pct: prog(s).pct, done: done[s.id].size,
      rec: recitations.filter(x => x.student_id === s.id && x.status === 'approved').length,
      stars: starsOf(s.id).total};
    subs.forEach(({x, it}) => {
      const c = it.filter(i => done[s.id].has(i.id)).length;
      r[x.id] = it.length ? Math.round(c / it.length * 100) : 0;
      r[x.id + '_cnt'] = `${c}/${it.length}`;
    });
    return r;
  });
  const allDone = students.reduce((a, s) => a + done[s.id].size, 0);
  const allStars = students.reduce((a, s) => a + starsOf(s.id).total, 0);
  const allPct = students.length ? Math.round(students.reduce((a, s) => a + prog(s).pct, 0) / students.length) : 0;
  const ready = students.filter(s => prog(s).pct >= 80 && s.lv !== 'متقدم').length;
  const approved = recitations.filter(r => r.status === 'approved').length;
  const pending = recitations.filter(r => r.status === 'pending').length;
  return {subs, rows, allDone, allStars, allPct, ready, approved, pending};
}
const csvCell = v => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // منع صيغ Excel/Sheets الخطرة
  return `"${s.replace(/"/g, '""')}"`;
};
function exportCSV() {
  const {subs, allPct, allDone, allStars, ready, approved, pending} = reportData();
  const rows = reportRows();
  const head = ['الطالب', 'المستوى', 'الإنجاز العام %', 'الدروس المنجزة', 'تلاوات مقبولة', 'النجوم',
    ...subs.flatMap(({x}) => [`${x.t} %`, `${x.t} (منجز/إجمالي)`])];
  const lines = [
    ['تقرير منارة', new Date().toLocaleString('ar-EG')],
    ['الإنجاز العام %', allPct], ['الدروس المنجزة', allDone], ['إجمالي النجوم', allStars], ['جاهزون للترقية', ready],
    ['تلاوات مقبولة', approved], ['تلاوات بانتظار المراجعة', pending],
    ['النتائج المعروضة', `${rows.length} من ${students.length}`],
    ['البحث', reportFilter.q || '—'], ['المستوى', reportFilter.lv || 'الكل'],
    [], head,
    ...rows.map(r => [r.name, r.level, r.pct, r.done, r.rec, r.stars,
      ...subs.flatMap(({x}) => [r[x.id], r[x.id + '_cnt']])
    ])
  ];
  const csv = '\ufeff' + lines.map(r => r.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
  const a = document.createElement('a');
  a.href = url; a.download = `manara-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('تم تنزيل التقرير CSV');
}
function printPDF() {
  const old = document.title;
  document.title = `منارة — تقرير ${new Date().toLocaleDateString('ar-EG')}`;
  let restored = false;
  const restore = () => { if (restored) return; restored = true; document.title = old; };
  window.addEventListener('afterprint', restore, {once: true});
  window.print();
  setTimeout(restore, 5000);
}
function reportRows() {
  const q = reportFilter.q.trim().toLowerCase();
  const rows = reportData().rows.filter(r =>
    (!q || r.name.toLowerCase().includes(q)) && (!reportFilter.lv || r.level === reportFilter.lv));
  const by = {
    pct: (a, b) => b.pct - a.pct,
    name: (a, b) => a.name.localeCompare(b.name, 'ar'),
    done: (a, b) => b.done - a.done,
    rec: (a, b) => b.rec - a.rec,
    stars: (a, b) => b.stars - a.stars
  };
  return rows.sort(by[reportFilter.sort] || by.pct);
}
function refreshReportTable() {
  const body = $('#rbody');
  if (!body) return;
  const rows = reportRows();
  body.innerHTML = rows.length ? rows.map(r => `<tr><td><b>${E(r.name)}</b></td><td>${E(r.level)}</td><td>⭐ ${N(r.stars)}</td><td><div class="bar" title="${r.pct}%"><i style="width:${r.pct}%"></i></div></td>${SECS.map(x => `<td><div class="bar" title="${r[x.id]}%"><i style="width:${r[x.id]}%"></i></div></td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${SECS.length + 4}" class="m">لا توجد نتائج مطابقة للبحث أو التصفية.</td></tr>`;
  const c = $('#rcount');
  if (c) c.textContent = `${N(rows.length)} من ${N(students.length)} طالب`;
}
function treports() {
  const {subs, allDone, allStars, allPct, ready, approved, pending} = reportData();
  app.innerHTML = `<div class="print-head"><h1>منارة — تقرير المتابعة</h1><p>تاريخ التقرير: ${new Date().toLocaleString('ar-EG')}</p></div>
    <h1>التقارير</h1>
    <div class="row" style="margin-bottom:10px;flex-wrap:wrap;gap:6px">
      <input id="rq" aria-label="بحث باسم الطالب" placeholder="ابحث باسم الطالب" value="${E(reportFilter.q)}" style="max-width:220px">
      <select id="rl" aria-label="تصفية حسب المستوى"><option value="">كل المستويات</option>${LV.map(l => `<option value="${l}" ${reportFilter.lv === l ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="rsort" aria-label="ترتيب النتائج">
        <option value="pct" ${reportFilter.sort === 'pct' ? 'selected' : ''}>الأعلى إنجازاً</option>
        <option value="name" ${reportFilter.sort === 'name' ? 'selected' : ''}>حسب الاسم</option>
        <option value="done" ${reportFilter.sort === 'done' ? 'selected' : ''}>الأكثر دروساً</option>
        <option value="rec" ${reportFilter.sort === 'rec' ? 'selected' : ''}>الأكثر تلاوات</option>
        <option value="stars" ${reportFilter.sort === 'stars' ? 'selected' : ''}>الأكثر نجوماً</option>
      </select>
      <span class="grow m" id="rcount"></span>
      <button class="btn alt" id="excsv">تصدير CSV</button><button class="btn" id="expdf">حفظ PDF</button>
    </div>
    <div class="stats"><div class="card stat"><b>${N(allPct)}%</b><span>إنجاز عام</span></div><div class="card stat"><b>${N(allDone)}</b><span>درس منجز</span></div><div class="card stat c-warn"><i class="si">⭐</i><b>${N(allStars)}</b><span>إجمالي النجوم</span></div><div class="card stat"><b>${N(ready)}</b><span>جاهز للترقية</span></div><div class="card stat"><b>${N(approved)}</b><span>تلاوات مقبولة</span></div><div class="card stat"><b>${N(pending)}</b><span>تلاوات بانتظار</span></div></div>
    <h2>إنجاز المواد</h2><div class="card">${subs.map(s => `<div class="row" style="margin:8px 0"><div class="grow"><b>${E(s.x.icon)} ${E(s.x.t)}</b><div class="m">${N(s.cnt)} / ${N(s.total)} درس</div></div><div style="width:55%"><div class="bar" title="${s.pct}%"><i style="width:${s.pct}%"></i></div></div><b>${N(s.pct)}%</b></div>`).join('')}</div>
    <h2>تقدّم الطلاب</h2><div class="card tbl"><table><thead><tr><th>الطالب</th><th>المستوى</th><th>⭐</th><th>عام</th>${SECS.map(x => `<th>${x.icon}</th>`).join('')}</tr></thead><tbody id="rbody"></tbody></table></div>`;
  $('#rq').oninput = e => { reportFilter.q = e.target.value; refreshReportTable(); };
  $('#rl').onchange = e => { reportFilter.lv = e.target.value; refreshReportTable(); };
  $('#rsort').onchange = e => { reportFilter.sort = e.target.value; refreshReportTable(); };
  $('#excsv').onclick = exportCSV;
  $('#expdf').onclick = printPDF;
  refreshReportTable();
}

/* ---------- Student views ---------- */
function shome() {
  const s = me();
  if (!s) { app.innerHTML = `<div class="card">حسابك غير مرتبط بسجل طالب. تواصل مع المعلّم.</div>`; return; }
  const mine = assigns.filter(a => tgt(a).includes(s) && !done[s.id].has(a.id)), n = done[s.id].size;
  const soon = nearTasks(s.id);
  const myRec = recitations.filter(r => r.student_id === s.id);
  const pend = myRec.filter(r => r.status !== 'approved');
  const recOk = myRec.filter(r => r.status === 'approved').length;
  const recWait = myRec.filter(r => r.status === 'pending').length, recRev = redoRequests(s.id).length;
  const quizRecs = myRec.filter(r => r.status === 'approved' && (!r.quiz_at || !r.quiz_passed));
  const quizDone = myRec.filter(r => r.status === 'approved' && r.quiz_passed);
  const stars = starsOf(s.id);
  app.innerHTML = `<div class="hero"><h1>أهلاً يا ${E(s.n)}</h1><div>مستواك: ${s.lv}</div><div class="m">تلاواتك: ${N(recOk)} مقبولة · ${N(recWait)} بانتظار المراجعة${recRev ? ' · ' + N(recRev) + ' تحتاج إعادة' : ''}</div><div class="lanterns" aria-label="${n} دروس">${[0, 1, 2, 3, 4, 5, 6].map(i => `<div class="ln ${i < n ? 'lit' : ''}"></div>`).join('')}</div><button class="btn lamp" id="home-stars" style="margin-top:10px">🏆 لوحة نجومي (${N(stars.total)})</button></div>
  <div class="stats">
    <div class="card stat c-good"><i class="si">📚</i><b>${N(n)}</b><span>دروس منجزة</span></div>
    <div class="card stat c-good"><i class="si">✅</i><b>${N(recOk)}</b><span>تلاوات مقبولة</span></div>
    <div class="card stat c-warn"><i class="si">⭐</i><b>${N(stars.total)}</b><span>نجمة إنجاز</span></div>
    <div class="card stat c-warn"><i class="si">⏳</i><b>${N(recWait)}</b><span>بانتظار المراجعة</span></div>
    <div class="card stat c-bad"><i class="si">🔁</i><b>${N(recRev)}</b><span>تحتاج إعادة</span></div></div>
  ${notifyPanel(soon, 'student')}
  ${livePanel()}
  ${lateRecPanel(lateRecitations(s.id), 'student')}
  ${redoPanel(redoRequests(s.id), 'student')}
  ${(quizRecs.length || quizDone.length) ? `<h2>اختبارات التلاوات</h2>` + quizRecs.map(r => `<div class="card task"><div class="grow"><b>${recWhere(r)}</b> <span class="tag w">📝 ${r.quiz_at ? `أعد ${N(r.quiz_correct)}/${N(r.quiz_total)}` : 'بانتظار الاختبار'}</span><div class="m">أُعتمدت التلاوة — أجب عن أسئلة قصيرة لتحديد إنجازك.</div></div><button class="btn" data-quiz="${r.id}">ابدأ الاختبار</button></div>`).join('') + (quizDone.length ? `<div class="card"><span class="tag ok">✅ أنهيت ${N(quizDone.length)} اختبار تلاوة</span></div>` : '') : ''}
  ${pend.length ? `<h2>تلاوات تحتاج متابعة</h2>` + pend.map(r => `<div class="card task"><div class="grow"><b>${recWhere(r)}</b> <span class="tag ${r.status === 'approved' ? '' : 'w'}">${RECT[r.status] || r.status}</span><div class="m">أُرسلت ${new Date(r.created_at).toLocaleString('ar-EG')}${r.teacher_note ? ' · ' + E(r.teacher_note) : ''}</div></div>${r.status === 'review' ? `<button class="btn" data-redo="${r.id}">🎙️ إعادة</button>` : ''}<button class="btn alt" data-rd="${r.id}">🗑️ حذف</button></div>`).join('') : ''}
  <h2>مطلوب منك</h2>` + (mine.length ? mine.map(a => `<div class="card task"><div class="grow"><b>${E(IT[a.id]?.t || a.id)}</b><div class="m">الموعد: ${E(dueInfo(a).label)}</div></div>${dueTag(a)}<button class="btn" data-o="${a.id}">ابدأ</button></div>`).join('') : `<div class="card">لا مهام الآن. اختر مادة من القائمة.</div>`) +
    `<h2>موادي</h2><div class="grid">${SECS.map(x => {
      const it = D.items.filter(i => i.sec === x.id && LV.indexOf(i.lv) <= LV.indexOf(s.lv));
      return `<button class="sub" data-sec="${x.id}"><span class="em">${x.icon}</span><b>${x.t}</b><div class="m">${N(it.filter(i => done[s.id].has(i.id)).length)} / ${N(it.length)}</div></button>`;
    }).join('')}<button class="sub" data-q="1"><span class="em">📖</span><b>القرآن</b><div class="m">رواية حفص</div></button></div>`;
  app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => go({p: 'lesson', id: b.dataset.o, back: view}));
  if ($('#home-stars')) $('#home-stars').onclick = () => go({p: 'stars'});
  if ($('#glive')) $('#glive').onclick = () => go({p: 'live'});
  app.querySelectorAll('[data-quiz]').forEach(b => b.onclick = () => quizDlg(+b.dataset.quiz));
  app.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => deleteRecitation(+b.dataset.rd));
  wireLate(); wireRedo();
  app.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => go({p: 'sec', sec: b.dataset.sec}));
  app.querySelector('[data-q]').onclick = () => go({p: 'quran'});
}

function slive() {
  const s = me();
  if (!s) { app.innerHTML = `<div class="card">حسابك غير مرتبط بسجل طالب. تواصل مع المعلّم.</div>`; return; }
  const rows = liveClasses.filter(liveMine).sort((a, b) => liveStart(a) - liveStart(b));
  app.innerHTML = `<h1>الحصص المباشرة</h1>` +
    (rows.length ? rows.map(c => {
      const open = c.status === 'live' && liveWindow(c);
      const attended = attendance.some(a => a.class_id === c.id && a.student_id === s.id);
      return `<div class="card task"><div class="grow"><b>${E(c.title)}</b><div class="m">${E(liveWhen(c))} · ${E(liveTargetNames(c))}</div>${c.lesson_id ? `<div class="m">الدرس: ${E(IT[c.lesson_id]?.t || c.lesson_id)}</div>` : ''}</div><span class="tag ${c.status === 'live' ? 'ok' : 'w'}">${E(liveStatusLabel(c))}</span>${attended ? '<span class="tag ok">✅ حضرت</span>' : ''}${open ? `<button class="btn" data-ljoin="${c.id}">🎥 انضم</button>` : ''}</div>`;
    }).join('') : `<div class="card">لا توجد حصص مجدولة لك الآن.</div>`);
  app.querySelectorAll('[data-ljoin]').forEach(b => b.onclick = async () => {
    if (!await markAttendance(b.dataset.ljoin)) return;
    go({p: 'liveRoom', id: b.dataset.ljoin});
  });
}

function liveRoomView() {
  stopLiveRoomWatch();
  const gen = liveApiGen;
  const c = liveClasses.find(x => x.id === view.id);
  if (!c || !liveMine(c)) { app.innerHTML = `<div class="card">الحصة غير متاحة.</div>`; return; }
  const back = () => go({p: 'live'});
  // بعد انتهاء الحصة لا يُعرض موقع الفيديو إطلاقاً
  if (['ended', 'cancelled'].includes(c.status)) {
    app.innerHTML = `<div class="card"><h1 style="margin-top:0">انتهت الحصة</h1>
      <div class="m">غرفة الفيديو غير متاحة بعد انتهاء الدرس.</div>
      <div class="row" style="margin-top:14px"><button class="btn" id="lback">العودة للحصص</button></div></div>`;
    $('#lback').onclick = back;
    return;
  }
  // الطالب لا يدخل الغرفة قبل أن يبدأ المعلّم الحصة رغم فتح نافذة الوقت.
  if (mode !== 'T' && c.status !== 'live') {
    app.innerHTML = `<div class="card"><h1 style="margin-top:0">لم تبدأ الحصة بعد</h1>
      <div class="m">غرفة الفيديو تُفتح حين يضغط المعلّم «▶️ ابدأ الحصة».</div>
      <div class="row" style="margin-top:14px"><button class="btn" id="lback">العودة للحصص</button></div></div>`;
    $('#lback').onclick = back;
    return;
  }
  const teacher = mode === 'T' && isTeacher();
  const s = me();
  const displayName = teacher
    ? (user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'المعلّم')
    : (s?.n || 'طالب');
  const link = jitsiLink(c.room_name, teacher);
  const brand = `<div class="jitsi-brand" aria-hidden="true"><img src="assets/manara-emblem-160.jpg" alt=""> منارة</div>`;
  let finished = false;
  app.innerHTML = `<div class="live-room"><h1>🎥 ${E(c.title)}</h1>
    <div class="row" style="margin-bottom:10px"><div class="grow m">${E(liveWhen(c))} · ${E(liveTargetNames(c))} · ${E(liveStatusLabel(c))}</div><button class="btn alt" id="lback">العودة للحصص</button>${teacher ? '<button class="btn" id="lend">إنهاء الحصة</button>' : ''}</div>
    <div class="card"><div id="jitsi-wrap" class="jitsi-wrap">${brand}<div id="jitsi-loading" class="jitsi-loading">جارٍ فتح غرفة الحصة…</div></div>
      <div class="row" style="margin-top:10px"><div class="grow m">إن لم تفتح الغرفة، <button class="linkbtn" id="lretry">أعد المحاولة</button>. يُنصح باستخدام سماعة ومايك.</div></div></div></div>`;
  $('#lback').onclick = back;
  $('#lretry').onclick = () => { stopLiveRoomWatch(); liveRoomView(); };
  if ($('#lend')) $('#lend').onclick = async () => {
    if (!await setLiveStatus(c.id, 'ended')) return;
    c.status = 'ended'; toast('انتهت الحصة'); back();
  };
  if (!teacher) markAttendance(c.id);

  // يغلق الغرفة فور مغادرة المعلّم من زر Jitsi نفسه، فلا تظهر صفحة ما بعد الاجتماع.
  // على meet.jit.si قد يُطلق videoConferenceLeft/readyToClose بشكل زائف أثناء الانضمام؛
  // نتجاهلها حتى ينضم المستخدم فعلياً، أو بعد مهلة سماح قصيرة كشبكة أمان.
  const finish = async (byJitsi) => {
    if (finished || gen !== liveApiGen) return;
    if (byJitsi) {
      const joined = !!c._liveJoinedAt;
      const elapsed = Date.now() - (c._liveOpenedAt || Date.now());
      if (!joined && elapsed < 45000) return; // لم ينضم بعد — تجاهل أحداث الإغلاق الزائفة
    }
    finished = true;
    stopLiveRoomWatch(); // إزالة الإطار قبل أي انتظار شبكي
    if (teacher && byJitsi) {
      if (await setLiveStatus(c.id, 'ended')) c.status = 'ended';
      toast('انتهت الحصة، أُغلقت الغرفة');
    } else if (!teacher) {
      toast('غادرت الغرفة');
    }
    back();
  };
  const fallback = () => {
    if (gen !== liveApiGen || finished) return;
    const wrap = $('#jitsi-wrap');
    if (wrap) wrap.innerHTML = `<iframe src="${E(link)}" allow="camera; microphone; fullscreen; display-capture; autoplay" referrerpolicy="no-referrer" title="غرفة الحصة"></iframe>${brand}`;
  };

  loadJitsiApi().then(API => {
    if (gen !== liveApiGen || finished) return;
    const wrap = $('#jitsi-wrap');
    if (!wrap) return;
    liveApi = new API(JITSI_DOMAIN, {
      roomName: c.room_name,
      parentNode: wrap,
      userInfo: {displayName: displayName},
      configOverwrite: jitsiConfig(teacher),
      interfaceConfigOverwrite: jitsiIface()
    });
    const load = $('#jitsi-loading'); if (load) load.remove();
    c._liveOpenedAt = Date.now();
    liveApi.addEventListener('videoConferenceJoined', () => { c._liveJoinedAt = Date.now(); });
    liveApi.addEventListener('videoConferenceLeft', () => finish(true));
    liveApi.addEventListener('readyToClose', () => finish(true));
    liveApi.addEventListener('errorOccurred', e => {
      console.error('Jitsi:', e);
      const load = $('#jitsi-loading');
      if (load) load.textContent = 'تعذّر الاتصال بالغرفة. استخدم «أعد المحاولة».';
    });
  }).catch(err => { console.error(err); fallback(); });

  // إغلاق الغرفة تلقائياً لكل الحاضرين حين ينهي المعلّم الحصة أو تنقضي مدتها
  liveRoomTimer = setInterval(async () => {
    if (!sb || view.p !== 'liveRoom' || view.id !== c.id) { stopLiveRoomWatch(); return; }
    const {data, error} = await sb.from('live_classes').select('status').eq('id', c.id).maybeSingle();
    if (error) { console.error(error); return; }
    const over = Date.now() > liveStart(c).getTime() + (c.duration_min || 45) * 60000 + 15 * 60000;
    if (data && over && teacher && data.status === 'live' && await setLiveStatus(c.id, 'ended')) data.status = 'ended';
    if (!data || ['ended', 'cancelled'].includes(data.status)) {
      if (c) c.status = data?.status || 'ended';
      if (!finished) { finished = true; toast(data ? 'انتهت الحصة، أُغلقت الغرفة' : 'الحصة غير متاحة'); }
      back();
    }
  }, 5000);
}
function starsView() {
  const s = me();
  if (!s) { app.innerHTML = `<div class="card">حسابك غير مرتبط بسجل طالب. تواصل مع المعلّم.</div>`; return; }
  const st = starsOf(s.id);
  const cells = Math.min(40, Math.max(12, st.total));
  const lit = Math.min(st.total, cells);
  const span = st.next ? Math.max(1, st.next.at - st.badge.at) : 1;
  const pct = st.next ? Math.min(100, Math.max(0, Math.round((st.total - st.badge.at) / span * 100))) : 100;
  app.innerHTML = `<h1>🏆 لوحة نجوم ${E(s.n)}</h1>
  <div class="hero">
    <div class="row" style="align-items:center"><div class="grow"><h1 style="margin:0">${N(st.total)} نجمة</h1><div class="m">كل إنجاز يضيف نجمة إلى لوحتك.</div></div><span class="star-badge">${st.badge.icon} ${st.badge.name}</span></div>
    ${st.next ? `<div class="m" style="margin-top:10px">الوسم التالي: ${st.next.icon} ${E(st.next.name)} — تحتاج ${N(Math.max(0, st.next.at - st.total))} نجمة</div><div class="bar" style="margin-top:6px"><i style="width:${pct}%"></i></div>` : `<div class="m" style="margin-top:10px">أعلى وسط بلوحتك 🎉</div>`}
    ${isTeacher() ? `<div class="m" style="margin-top:6px">معاينة للطالب — لوحته تُحسب من بياناته المحفوظة.</div>` : ''}
  </div>
  <div class="stats">
    <div class="card stat c-good"><i class="si">📚</i><b>${N(st.lessons)}</b><span>درس منجز = نجمة</span></div>
    <div class="card stat c-warn"><i class="si">🎙️</i><b>${N(st.recs)}</b><span>تلاوة مقبولة = نجمة</span></div>
    <div class="card stat c-good"><i class="si">📝</i><b>${N(st.quizzes)}</b><span>اختبار ناجح = نجمة</span></div>
  </div>
  <div class="card"><h3 style="margin:0 0 4px">نجومك</h3><div class="stars-board" aria-label="${N(st.total)} نجمة">${Array.from({length: cells}, (_, i) => `<div class="star-cell ${i < lit ? 'lit' : ''}">⭐</div>`).join('')}</div>${st.total > cells ? `<div class="m" style="margin-top:8px">و${N(st.total - cells)} نجمة إضافية محفوظة في سجلك.</div>` : ''}</div>
  <div class="card"><b>كيف تحصل على النجوم؟</b><div class="m" style="margin-top:4px">أنهي درساً، أو تُعتمد تلاوتك، أو تنجح في اختبار التلاوة. اللوحة تُحدَّث تلقائياً من بياناتك في Supabase.</div><div class="row" style="margin-top:10px"><button class="btn" id="stars-home">العودة للرئيسية</button>${!isTeacher() ? `<button class="btn alt" id="celebrate-me">🎉 احتفل بنجاحك</button>` : ''}</div></div>`;
  $('#stars-home').onclick = () => go({p: 'home'});
  if ($('#celebrate-me')) $('#celebrate-me').onclick = () => celebrate('party', 'أنت نجم!', `${N(st.total)} نجمة في لوحتك 🎉`);
}
function ssec() {
  const s = me();
  if (!s) { app.innerHTML = `<div class="card">لا يوجد طلاب بعد.</div>`; return; }
  const x = SECS.find(z => z.id === view.sec);
  app.innerHTML = `<h1>${x.icon} ${x.t}</h1>` + D.items.filter(i => i.sec === x.id).map(i => {
    const lock = LV.indexOf(i.lv) > LV.indexOf(s.lv), ok = done[s.id].has(i.id);
    return `<div class="card it"><div class="grow"><b>${E(i.t)}</b> <span class="tag">${i.lv}</span> ${ok ? '✓' : ''}${lock ? ' 🔒' : ''}</div><button class="btn" data-o="${i.id}" ${lock ? 'disabled' : ''}>${ok ? 'راجع' : 'ابدأ'}</button></div>`;
  }).join('') + `<p class="note">🔒 يُفتح المستوى التالي بعد أن يرقّيك معلمك.</p>`;
  app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => go({p: 'lesson', id: b.dataset.o, back: view}));
}

/* ---------- Quiz, games, lesson ---------- */
function quiz(items, fin) {
  const box = document.createElement('div');
  let n = 0, sc = 0;
  items.forEach(q => {
    const c = document.createElement('div'); c.className = 'card';
    c.innerHTML = (q.top ? `<p class="m">${E(q.top)}</p>` : '') + (q.big ? `<div class="bigq ar">${E(q.big)}</div>` : '') + (q.q ? `<b>${E(q.q)}</b>` : '') + `<div class="opts"></div><div></div>`;
    const ob = c.children[c.children.length - 2];
    q.o.forEach((t, k) => {
      const b = document.createElement('button');
      b.className = 'opt'; b.textContent = t;
      b.onclick = () => {
        ob.querySelectorAll('.opt').forEach((x, j) => { x.disabled = true; if (j === q.a) { x.classList.add('ok'); x.textContent = '✓ ' + x.textContent; } });
        const ok = k === q.a;
        if (ok) { sc++; sparkleAt(b); } else { b.classList.add('no'); b.textContent = '✗ ' + b.textContent; }
        c.lastChild.innerHTML = `<div class="fb"><b>${ok ? 'أحسنت!' : 'لا بأس، لنتعلّم معاً.'}</b> ${E(q.whys ? q.whys[k] : (q.why || ''))}</div>`;
        if (++n === items.length) fin(sc);
      };
      ob.appendChild(b);
    });
    box.appendChild(c);
  });
  return box;
}
const R5 = ['إظهار', 'إدغام بغنة', 'إدغام بلا غنة', 'إقلاب', 'إخفاء'];
function gameItems(g) {
  const G = D.games;
  if (g === 'taj') return sh(G.taj).slice(0, 8).map(x => ({top: 'ما حكم النون الساكنة أو التنوين؟ (' + x.loc + ')', big: x.w, o: R5, a: R5.indexOf(x.ans), why: x.hint + '.'}));
  if (g === 'verse') return sh(G.verse).slice(0, 8).map(x => {
    const o = sh(x.opts.map((t, k) => ({t, k: k === x.ans})));
    return {top: 'اختر الكلمة الناقصة (' + x.loc + ')', big: (x.pre ? x.pre + ' ' : '') + 'ـــــــ' + (x.post ? ' ' + x.post : ''), o: o.map(z => z.t), a: o.findIndex(z => z.k), why: 'الآية كاملة: ' + [x.pre, x.opts[x.ans], x.post].filter(Boolean).join(' ')};
  });
  return sh(G.adab).slice(0, 8).map(x => ({top: x.sc, big: x.ch, o: ['تصرّف حسن', 'ليس الأحسن'], a: x.ok ? 0 : 1, why: x.fb + ' ' + x.adab}));
}
const NJ = 'ادذرزو', Z = '\u200d';
function lesson() {
  const it = IT[view.id];
  if (!it) { app.innerHTML = `<div class="card">الدرس غير متاح أو حُذف من المنهج. تواصل مع المعلّم.</div>`; return; }
  const prev = mode === 'T';
  let b = '', qs = null, manual = false;
  if (it.kind === 'taj') {
    b = `<div class="card"><b>الهدف:</b> ${E(it.goal)}</div>` + it.expl.map(p => `<div class="card">${E(p)}</div>`).join('') + `<h2>نقاط مهمة</h2><div class="card">${it.keys.map(k => '• ' + E(k)).join('<br>')}</div>` + (it.ex.length ? `<h2>أمثلة من القرآن</h2>` + it.ex.map(e => `<div class="card"><b>${E(e.text)}</b> ${e.note ? '<span class="tag">' + E(e.note) + '</span>' : ''}<div class="m">${E(e.loc)}</div><div class="ex ar">${E(e.v)}</div></div>`).join('') : '');
    qs = it.quiz;
  } else if (it.kind === 'story') {
    b = `<div class="card">${E(it.intro)}</div>` + it.scenes.map((t, i) => `<div class="card"><span class="tag">${N(i + 1)}</span> ${E(t)}</div>`).join('') + `<div class="fb"><b>ماذا نتعلم؟</b> ${E(it.learn)}<br><b>أطبّق اليوم:</b> ${E(it.apply)}</div>`;
    qs = it.quiz;
  } else if (it.kind === 'adab') {
    b = `<div class="card">${E(it.scen)}</div>`;
    qs = [{q: 'ماذا تفعل؟', o: it.ch.map(c => c.t), a: it.ch.findIndex(c => c.ok), whys: it.ch.map(c => c.fb + ' ' + it.adab)}];
  } else if (it.kind === 'ltr') {
    manual = true;
    b = it.letters.map(l => {
      const f = NJ.includes(l.c) ? [['منفرد', l.c], ['آخر', Z + l.c]] : [['منفرد', l.c], ['أول', l.c + Z], ['وسط', Z + l.c + Z], ['آخر', Z + l.c]];
      return `<div class="card"><div class="big ar">${l.c}</div><div class="forms">${f.map(([n, t]) => `<div><b class="ar">${t}</b><span class="m">${n}</span></div>`).join('')}</div><div class="wd"><span class="em">${l.e}</span><span class="ar"><mark>${l.w[0]}</mark>${E(l.w.slice(1))}</span></div></div>`;
    }).join('');
  } else {
    qs = gameItems(it.g);
  }
  app.innerHTML = `<div class="top row"><button class="btn alt" id="bk">رجوع</button><div class="grow m">${prev ? 'معاينة المعلم: لا تُسجَّل النتائج' : ''}</div></div><h1>${E(it.t)}</h1>` + b + (it.kind === 'adab' ? `<h2>الدليل</h2>` + it.qr.map(q => `<div class="card"><div class="m">${E(q.loc)}</div><div class="ex ar">${E(q.text)}</div></div>`).join('') + `<div class="card"><b>أحفظ:</b> ${E(it.mem)}<br><b>أطبّق هذا الأسبوع:</b> ${E(it.week)}</div>` : '') + `<div id="qz"></div><div id="fin"></div>` + (prev && it.tn ? `<div class="fb"><b>ملاحظة للمعلم:</b> ${E(it.tn)}</div>` : '');
  $('#bk').onclick = () => go(view.back || {p: 'home'});
  const fin = () => {
    if (!prev && sid && !done[sid].has(it.id)) {
      done[sid].add(it.id); toast('أحسنت! أُضيف فانوس 🏮'); persistCompletion(it.id);
      celebrate('lantern', 'أنهيت الدرس!', 'أُضيف فانوس جديد لسجل إنجازك 🏮');
    } else if (!prev) celebrate('party', 'راجعت الدرس 👏', 'كل مراجعة تزيد إتقانك');
    $('#fin').innerHTML = `<div class="fb"><b>${prev ? 'انتهت المعاينة.' : 'أنهيتَ الدرس 🏮'}</b></div>`;
  };
  if (qs) $('#qz').appendChild(quiz(qs, fin));
  if (manual) {
    $('#qz').innerHTML = `<button class="btn" id="dn">${prev ? '(في المنصة يؤكد المعلم الإتقان)' : 'أتقنتُ هذه الحروف'}</button>`;
    $('#dn').onclick = fin;
  }
}

/* ---------- Quran ---------- */
const RECITERS = [
  ['ar.alafasy', 'مشاري العفاسي'],
  ['ar.husary', 'محمود خليل الحصري'],
  ['ar.minshawi', 'محمد صديق المنشاوي']
];
const RECT = {pending: 'قيد المراجعة', approved: 'مقبولة', review: 'تحتاج إعادة'};
const recWhere = r => `${N(r.surah)}. ${E(D.q[r.surah - 1]?.name || r.surah)} — ${r.scope === 'surah' ? 'السورة كاملة' : 'الآية ' + N(r.ayah)}`;
function recLessons(r) {
  if (!r) return [];
  if (r.scope === 'surah') {
    const len = D.q[r.surah - 1]?.v.length || 1;
    return [...new Set(Array.from({length: len}, (_, i) => lessonsFor(r.surah, i + 1)).flat())];
  }
  return lessonsFor(r.surah, r.ayah);
}

/* ---------- تسجيل تلاوة الطالب (آية أو سورة كاملة) ---------- */
function reciteDlg(surah, ayah, surahName, scope = 'ayah') {
  const d = $('#dlg'), full = scope === 'surah';
  const cand = recLessons({surah, ayah, scope});
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">${full ? 'تسجيل السورة كاملة' : 'تسجيل تلاوة'}</h2><p class="m">${E(surahName)} — ${full ? 'السورة كاملة' : 'الآية ' + N(ayah)}</p>` +
    `<p class="m" style="margin:6px 0">بعد اعتماد المعلّم ستجري اختباراً قصيراً (${N(cand.length)} سؤال) لتحديد الدرس أو الدروس التي تُضاف لإنجازك.</p>` +
    `<div class="card" id="rstat">اضغط «ابدأ التسجيل» ثم ${full ? 'تلا السورة من أولها إلى آخرها' : 'تلا الآية'} بصوت واضح.</div><div class="row" style="margin-top:14px;flex-wrap:wrap"><button class="btn" id="rgo">ابدأ التسجيل</button><button class="btn alt" id="rsend" disabled>إرسال للمعلّم</button><button class="btn alt" id="rx">إغلاق</button></div>`;
  d.showModal();
  const stat = $('#rstat'), goBtn = $('#rgo'), sendBtn = $('#rsend');
  let mr = null, stream = null, chunks = [], blob = null;
  const ext = t => /mp4/.test(t) ? 'm4a' : /ogg/.test(t) ? 'ogg' : /wav/.test(t) ? 'wav' : 'webm';
  const stopStream = () => { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } };
  const cleanupRecording = () => {
    if (mr && mr.state !== 'inactive') { try { mr.stop(); } catch { /* تجاهل */ } }
    stopStream();
    mr = null;
  };
  $('#rx').onclick = () => { cleanupRecording(); d.close(); };
  // Escape يغلق <dialog> دون تفعيل زر الإغلاق؛ أوقف المايكروفون في كل الأحوال.
  d.addEventListener('close', cleanupRecording, {once: true});
  goBtn.onclick = async () => {
    if (mr?.state === 'recording') { mr.stop(); return; }
    try {
      stopStream(); chunks = []; blob = null; sendBtn.disabled = true;
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('هذا المتصفح لا يدعم تسجيل الصوت');
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const rec = new MediaRecorder(stream); mr = rec;
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stopStream();
        blob = new Blob(chunks, {type: rec.mimeType || 'audio/webm'});
        if (!blob.size) { stat.textContent = 'لم يُسجَّل صوت. حاول مرة أخرى.'; return; }
        if (blob.size > 5 * 1024 * 1024) { stat.textContent = 'التسجيل كبير جداً (أكثر من 5 ميغابايت). أعد التسجيل بمدة أقصر.'; blob = null; return; }
        stat.textContent = `تم التسجيل (${N(Math.round(blob.size / 1024))} كيلوبايت). أرسله للمعلّم أو أعد التسجيل.`;
        sendBtn.disabled = false;
        goBtn.textContent = 'إعادة التسجيل';
      };
      rec.start();
      stat.textContent = full ? 'جارٍ التسجيل... تلا السورة ثم اضغط «إيقاف التسجيل».'
        : 'جارٍ التسجيل... اقرأ الآية ثم اضغط «إيقاف التسجيل».';
      goBtn.textContent = 'إيقاف التسجيل';
    } catch (err) {
      stat.textContent = 'تعذّر التسجيل: ' + err.message;
      stopStream();
    }
  };
  sendBtn.onclick = async () => {
    if (!blob || !sid) return;
    sendBtn.disabled = true;
    const path = `${sid}/${surah}-${full ? 'full' : ayah}-${Date.now()}.${ext(blob.type)}`;
    const {error: ue} = await sb.storage.from('recitations').upload(path, blob, {contentType: (blob.type || 'audio/webm').split(';')[0], upsert: false});
    if (ue) { toast('تعذّر رفع التلاوة: ' + ue.message); sendBtn.disabled = false; return; }
    const {data, error: ie} = await sb.from('recitations')
      .insert({student_id: sid, surah, ayah: full ? 1 : ayah, scope,
               storage_path: path, status: 'pending'})
      .select().single();
    if (ie) {
      await sb.storage.from('recitations').remove([path]);
      toast('تعذّر حفظ التلاوة: ' + ie.message); sendBtn.disabled = false; return;
    }
    recitations.unshift(data);
    d.close(); toast('أُرسلت التلاوة بانتظار مراجعة المعلّم');
  };
}

/* ---------- اختبار قصير يحدد دروس التلاوة المقبولة ---------- */
function quizQuestions(r) {
  return recLessons(r).map(id => {
    const it = IT[id], q = it?.quiz?.[0];
    if (!q || !q.o?.length) return null;
    return {id, title: it.t, q: q.q, why: q.why || '', correct: q.a,
            opts: sh(q.o.map((text, i) => ({text, i})))};
  }).filter(Boolean);
}
function quizTag(r) {
  if (r.quiz_passed) return `<span class="tag ok">📝 نجح ${N(r.quiz_correct)}/${N(r.quiz_total)}</span>`;
  if (r.quiz_at) return `<span class="tag late">📝 أعد ${N(r.quiz_correct)}/${N(r.quiz_total)}</span>`;
  if (r.status === 'approved') return `<span class="tag w">📝 بانتظار الاختبار</span>`;
  return '';
}
function quizDlg(id) {
  const r = recitations.find(x => x.id === id);
  if (!r || r.status !== 'approved') return;
  const qs = quizQuestions(r);
  if (!qs.length) { toast('لا يوجد اختبار مرتبط بهذه التلاوة'); return; }
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0;color:var(--ink)">اختبار قصير: ${recWhere(r)}</h2>` +
    `<p class="m" style="margin:4px 0 10px">لكل إجابة صحيحة يُضاف درسها إلى إنجازك. يمكنك إعادة الاختبار إذا لم تُصب أي إجابة.</p>` +
    qs.map((q, i) => `<div class="card" data-quizq="${i}"><b>${N(i + 1)}. ${E(q.q)}</b><div class="m">من درس: ${E(q.title)}</div>` +
      q.opts.map(o => `<label class="opt" style="display:flex;gap:8px;align-items:center"><input type="radio" name="q${i}" value="${o.i}"><span>${E(o.text)}</span></label>`).join('') +
      `<div class="fb" data-fb="${i}" hidden></div></div>`).join('') +
    `<div class="row" style="margin-top:12px"><button class="btn" id="qok">إرسال الإجابات</button><button class="btn alt" id="qx">إغلاق</button></div>`;
  d.showModal();
  $('#qx').onclick = () => d.close();
  const submit = $('#qok');
  const check = async () => {
    const answers = qs.map((q, i) => {
      const sel = d.querySelector(`input[name="q${i}"]:checked`);
      const val = sel ? +sel.value : -1;
      return {q, ok: val === q.correct};
    });
    answers.forEach((a, i) => {
      const fb = d.querySelector(`[data-fb="${i}"]`);
      fb.hidden = false;
      fb.className = 'fb ' + (a.ok ? 'ok' : 'no');
      fb.textContent = a.ok
        ? `✅ إجابة صحيحة — أُضيف درس «${a.q.title}».`
        : `❌ الإجابة الصحيحة: ${a.q.opts.find(o => o.i === a.q.correct)?.text || ''}${a.q.why ? ' — ' + a.q.why : ''}`;
    });
    const lessons = answers.filter(a => a.ok).map(a => a.q.id);
    submit.disabled = true;
    const {error} = await sb.rpc('submit_recitation_quiz', {
      p_recitation_id: r.id, p_lessons: lessons,
      p_correct: lessons.length, p_total: qs.length
    });
    if (error) { toast('تعذّر حفظ الاختبار: ' + error.message); submit.disabled = false; return; }
    Object.assign(r, {quiz_lessons: lessons, quiz_correct: lessons.length,
      quiz_total: qs.length, quiz_passed: lessons.length > 0, quiz_at: new Date().toISOString()});
    lessons.forEach(l => done[r.student_id]?.add(l));
    toast(lessons.length ? `أُضيف ${N(lessons.length)} درس لإنجازك 🏮` : 'لم تُصب أي إجابة. يمكنك إعادة الاختبار.');
    if (lessons.length) celebrate('star', 'نجحت في الاختبار!', `أُضيف ${N(lessons.length)} درس لإنجازك 🏮`);
    if (lessons.length) {
      submit.disabled = false;
      submit.textContent = 'إغلاق';
      submit.onclick = () => { d.close(); render(); };
    } else {
      submit.textContent = 'إعادة المحاولة';
      submit.disabled = false;
      submit.onclick = check;
    }
  };
  submit.onclick = check;
}

/* ---------- حذف التلاوة قبل المراجعة (الطالب فقط) ---------- */
async function deleteRecitation(id) {
  const r = recitations.find(x => x.id === id);
  if (!r || r.status === 'approved') return;
  if (!confirm('حذف هذه التلاوة؟ يمكنك تسجيلها من جديد.')) return;
  // حذف السجل أولاً؛ سياسة التخزين تسمح بحذف الملف بعد أن يصبح يتيماً
  const {error} = await sb.from('recitations').delete().eq('id', id);
  if (error) { toast('تعذّر حذف التلاوة: ' + error.message); return; }
  const {error: se} = await sb.storage.from('recitations').remove([r.storage_path]);
  if (se) console.error('تعذّر حذف ملف التلاوة:', se);
  recitations = recitations.filter(x => x.id !== id);
  toast('تم حذف التلاوة');
  render();
}

/* ---------- مراجعة التلاوات (المعلّم) ---------- */
function trec() {
  const list = recitations.slice();
  const pending = list.filter(r => r.status === 'pending').length;
  const redo = redoRequests();
  app.innerHTML = `<h1>التلاوات</h1><div class="row" style="margin-bottom:10px"><div class="grow m">${N(list.length)} تسجيل · ${N(pending)} بانتظار المراجعة · ${N(redo.length)} إعادة مطلوبة</div><button class="btn alt" id="rf">تحديث</button></div>` +
    lateRecPanel(lateRecitations()) +
    redoPanel(redo) +
    (list.length ? list.map(r => {
      const s = students.find(x => x.id === r.student_id);
      const ln = r.lesson_id ? (IT[r.lesson_id]?.t || r.lesson_id) : '';
      return `<div class="card"><div class="row"><div class="grow"><b>${E(s?.n || r.student_id)}</b> <span class="tag">${recWhere(r)}</span>${ln ? ` <span class="tag">📘 ${E(ln)} (قديم)</span>` : ''}${quizTag(r)} <span class="tag ${r.status === 'approved' ? '' : 'w'}">${RECT[r.status] || r.status}</span><div class="m">${new Date(r.created_at).toLocaleString('ar-EG')}${r.teacher_note ? ' · ' + E(r.teacher_note) : ''}</div></div></div><audio controls data-rec="${r.id}" style="width:100%;margin:10px 0"></audio><div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" data-ap="${r.id}">اعتماد</button><button class="btn alt" data-rv="${r.id}">يحتاج إعادة</button></div></div>`;
    }).join('') : `<div class="card">لا توجد تلاوات بعد. يستطيع الطالب تسجيل تلاوته من صفحة القرآن.</div>`);
  $('#rf').onclick = () => loadData().then(render);
  wireLate(); wireRedo();
  list.forEach(async r => {
    const {data, error} = await sb.storage.from('recitations').createSignedUrl(r.storage_path, 3600);
    const el = app.querySelector(`[data-rec="${r.id}"]`);
    if (!error && data?.signedUrl && el) el.src = data.signedUrl;
    else if (error && el) el.outerHTML = `<p class="m">تعذّر تحميل التلاوة: ${E(error.message)}</p>`;
  });
  const review = async (id, status) => {
    const note = status === 'approved'
      ? (prompt('ملاحظة للمعلّم (اختياري):', '') || '')
      : (prompt('سبب الإعادة (مثلاً: مخارج الحروف):', '') || '');
    const reviewed_at = new Date().toISOString();
    const {error} = await sb.from('recitations')
      .update({status, teacher_note: note, reviewed_at}).eq('id', id);
    if (error) { toast('تعذّر حفظ المراجعة: ' + error.message); return; }
    const r = recitations.find(x => x.id === id);
    if (r) Object.assign(r, {status, teacher_note: note, reviewed_at});
    const legacy = r?.lesson_id && status === 'approved';
    if (legacy) done[r.student_id]?.add(r.lesson_id);
    toast(status === 'approved'
      ? (legacy ? 'تم الاعتماد وأُضيف إنجاز الدرس 🏮' : 'تم الاعتماد — على الطالب إجراء الاختبار القصير 📝')
      : 'تم تسجيل ملاحظة الإعادة — سيظهر تنبيه للطالب 🔁');
    render();
  };
  app.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => review(+b.dataset.ap, 'approved'));
  app.querySelectorAll('[data-rv]').forEach(b => b.onclick = () => review(+b.dataset.rv, 'review'));
}

/* ---------- تلوين أحكام التجويد ---------- */
const TAJWEED_CLASSES = [
  'ham_wasl', 'laam_shamsiyah', 'slnt', 'madda_normal', 'madda_permissible',
  'madda_obligatory', 'madda_necessary', 'qalaqah', 'ghunnah', 'ikhafa',
  'ikhafa_shafawi', 'idgham_ghunnah', 'idgham_wo_ghunnah', 'idgham_shafawi',
  'idgham_mutajanisayn', 'idgham_mutaqaribayn', 'iqlab'
];
const TAJWEED_LABELS = {
  ham_wasl: 'همزة وصل', laam_shamsiyah: 'لام شمسية', slnt: 'حرف لا يُلفظ',
  madda_normal: 'مد طبيعي', madda_permissible: 'مد جائز', madda_obligatory: 'مد واجب',
  madda_necessary: 'مد لازم', qalaqah: 'قلقلة', ghunnah: 'غنّة', ikhafa: 'إخفاء',
  ikhafa_shafawi: 'إخفاء شفوي', idgham_ghunnah: 'إدغام بغنة', idgham_wo_ghunnah: 'إدغام بغير غنة',
  idgham_shafawi: 'إدغام شفوي', idgham_mutajanisayn: 'إدغام متجانسين',
  idgham_mutaqaribayn: 'إدغام متقاربين', iqlab: 'إقلاب'
};
const TAJWEED_COLORS = {
  ham_wasl: '--tj-ham', laam_shamsiyah: '--tj-laam', slnt: '--tj-silent',
  madda_normal: '--tj-madd-normal', madda_permissible: '--tj-madd-permissible',
  madda_obligatory: '--tj-madd-obligatory', madda_necessary: '--tj-madd-necessary',
  qalaqah: '--tj-qalaqah', ghunnah: '--tj-ghunnah', ikhafa: '--tj-ikhafa',
  ikhafa_shafawi: '--tj-ikhafa-shafawi', idgham_ghunnah: '--tj-idgham-ghunnah',
  idgham_wo_ghunnah: '--tj-idgham', idgham_shafawi: '--tj-idgham-shafawi',
  idgham_mutajanisayn: '--tj-idgham-mutajanisayn',
  idgham_mutaqaribayn: '--tj-idgham-mutaqaribayn', iqlab: '--tj-iqlab'
};
let quranTajweedOn = safeGet('manara.tajweed') !== '0';
let quranDrawToken = 0;
const tajweedCache = new Map();
async function fetchTajweedSurah(n) {
  if (tajweedCache.has(n)) return tajweedCache.get(n);
  const res = await fetch(`https://api.quran.com/api/v4/quran/verses/uthmani_tajweed?chapter_number=${n}`, {cache: 'force-cache'});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  const map = new Map();
  (j.verses || []).forEach(v => {
    const [s, a] = String(v.verse_key || '').split(':').map(Number);
    if (s === n && a) map.set(a, v.text_uthmani_tajweed || '');
  });
  tajweedCache.set(n, map);
  return map;
}
function sanitizeTajweed(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const allowed = new Set(TAJWEED_CLASSES);
  const walk = node => {
    if (node.nodeType === 3) return E(node.nodeValue || '');
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    const cls = String(node.getAttribute('class') || '').trim();
    const kids = [...node.childNodes].map(walk).join('');
    if (tag === 'tajweed' && allowed.has(cls)) return `<tajweed class="${cls}">${kids}</tajweed>`;
    if (tag === 'span' && cls === 'end') return `<span class="end">${kids}</span>`;
    return kids;
  };
  return [...doc.body.firstChild.childNodes].map(walk).join('');
}
function tajweedLegend() {
  return `<details class="tajweed-legend"><summary>دليل ألوان أحكام التجويد</summary><div class="tj-chips">` +
    TAJWEED_CLASSES.map(c => `<span class="tj-chip" style="color:var(${TAJWEED_COLORS[c]})"><i></i>${E(TAJWEED_LABELS[c])}</span>`).join('') +
    `</div></details>`;
}

function quran() {
  let n = Math.min(Math.max(+(view.n || 1) || 1, 1), D.q.length), hide = false;
  let reciter = safeGet('manara.reciter') || 'ar.alafasy';
  let rate = +(safeGet('manara.rate') || 1);
  let auto = safeGet('manara.auto') === '1';
  const audio = new Audio();
  quranAudio = audio;
  audio.preload = 'none';
  audio.style.display = 'none';
  let current = null, keys = [], playToken = 0;
  const src = g => `https://cdn.islamic.network/quran/audio/128/${reciter}/${g}.mp3`;

  function sync() {
    app.querySelectorAll('[data-akey]').forEach(b => {
      const on = !!current && b.dataset.akey === current.key && !audio.paused;
      b.classList.toggle('on', on);
      b.textContent = on ? '❚❚' : '▶';
      b.setAttribute('aria-label', on ? 'إيقاف التلاوة' : 'تشغيل التلاوة');
    });
  }
  function stop() { playToken++; audio.pause(); audio.currentTime = 0; current = null; sync(); }
  function play(g, key, chain = false) {
    if (!chain && current?.key === key && !audio.paused) { stop(); return; }
    const token = ++playToken;
    current = {g, key};
    audio.src = src(g);
    audio.playbackRate = rate;
    audio.play()
      .then(() => { if (token === playToken) sync(); })
      .catch(err => {
        if (token !== playToken) return;
        toast('تعذّر تشغيل التلاوة: ' + err.message);
        current = null; sync();
      });
    sync();
  }
  audio.onended = () => {
    if (!auto || !current) { current = null; sync(); return; }
    const i = keys.findIndex(k => k.key === current.key), nx = keys[i + 1];
    if (nx) play(nx.g, nx.key, true); else { current = null; sync(); }
  };
  audio.onerror = () => { toast('تعذّر تحميل التلاوة. جرّب قارئاً آخر أو تحقق من الاتصال.'); current = null; sync(); };

  function applyTajweed(sn, token) {
    fetchTajweedSurah(sn).then(map => {
      if (token !== quranDrawToken || view.p !== 'quran') return;
      map.forEach((html, a) => {
        const sp = document.querySelector(`#qt .ay[data-ayah="${a}"]`);
        if (!sp) return;
        sp.innerHTML = sanitizeTajweed(html);
        sp.classList.add('tajweed-text');
      });
    }).catch(err => {
      console.error('Tajweed:', err);
      if (token === quranDrawToken) toast('تعذّر تحميل تلوين التجويد؛ يُعرض النص العادي.');
    });
  }
  function draw() {
    const token = ++quranDrawToken;
    stop(); // لا يبقى الصوت القديم يعمل بعد تغيير السورة أو إخفاء الآيات
    const s = D.q[n - 1];
    const surRec = !isTeacher() && sid
      ? recitations.filter(r => r.student_id === sid && r.surah === n && r.scope === 'surah').slice(-1)[0]
      : null;
    const base = D.q.slice(0, n - 1).reduce((a, x) => a + x.v.length, 0);
    keys = s.v.map((_, i) => ({g: base + i + 1, key: 'ay' + i}));
    app.innerHTML = `<h1>القرآن (رواية حفص)</h1>
      ${!isTeacher() && sid ? redoPanel(redoRequests(sid), 'student') : ''}
      <div class="row qbar">
        <select id="sf" aria-label="السورة">${D.q.map(x => `<option value="${x.id}" ${x.id === n ? 'selected' : ''}>${N(x.id)}. ${x.name}</option>`).join('')}</select>
        <label>القارئ <select id="rc" aria-label="القارئ">${RECITERS.map(([id, name]) => `<option value="${id}" ${id === reciter ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
        <label>السرعة <select id="rt" aria-label="سرعة التلاوة">${[0.75, 1, 1.25, 1.5].map(v => `<option value="${v}" ${v === rate ? 'selected' : ''}>${v}×</option>`).join('')}</select></label>
        <label><input type="checkbox" id="au" ${auto ? 'checked' : ''}> تتابع تلقائي</label>
        <label><input type="checkbox" id="tj" ${quranTajweedOn ? 'checked' : ''}> تلوين التجويد</label>
        <button class="btn alt" id="plall">▶ تلاوة السورة</button><button class="btn alt" id="stp">■ إيقاف</button>
        ${!isTeacher() && sid ? `<button class="btn" id="rsur">🎙️ تسجيل السورة كاملة</button>${surRec ? `<span class="tag">${RECT[surRec.status] || surRec.status}</span>${surRec.status === 'approved' && !surRec.quiz_passed ? `<button class="btn mini" id="qzs" title="اختبار قصير لتحديد الدرس" aria-label="اختبار قصير لتحديد الدرس">📝 اختبار</button>` : ''}${surRec.status !== 'approved' ? `<button class="btn alt mini" id="drs" title="حذف تسجيل السورة" aria-label="حذف تسجيل السورة">🗑️</button>` : ''}` : ''}` : ''}
        <label style="margin-inline-start:auto"><input type="checkbox" id="hd" ${hide ? 'checked' : ''}> وضع الحفظ: إخفاء الآيات (اضغط على الآية لإظهارها)</label>
      </div>
      <div class="card ar qtxt" id="qt" style="margin-top:12px"></div>
      <div id="tjlegend">${quranTajweedOn ? tajweedLegend() : ''}</div>
      <p class="note">نص القرآن: مشروع Tanzil (tanzil.net)، رواية حفص، دون أي تعديل. التلاوة من خدمة التلاوة القرآنية (cdn.islamic.network) بالقارئ المختار، وتحتاج اتصالاً بالإنترنت. تلوين أحكام التجويد يُحمّل من واجهة Quran.com عند تفعيله ويحتاج اتصالاً بالإنترنت. للطالب: زر 🎙️ بجانب كل آية، أو «🎙️ تسجيل السورة كاملة» أعلى الصفحة، يرسل التسجيل إلى المعلّم للمراجعة؛ وبعد الاعتماد يُجري اختباراً قصيراً يُحدد الدرس الذي يُضاف لسجل الإنجاز. لم تُراجَع النصوص بعد من مختص.</p>`;
    const qt = $('#qt');
    if (n !== 1 && n !== 9) {
      const wrap = document.createElement('div'); wrap.className = 'row basm-row';
      const p = document.createElement('span'); p.className = 'ar'; p.textContent = D.basm;
      const b = document.createElement('button'); b.className = 'btn alt mini'; b.dataset.akey = 'basm'; b.dataset.g = '1'; b.textContent = '▶'; b.title = 'استمع إلى البسملة'; b.setAttribute('aria-label', 'استمع إلى البسملة');
      wrap.append(p, b); qt.appendChild(wrap);
    }
    s.v.forEach((t, i) => {
      const row = document.createElement('div'); row.className = 'ay-row';
      const sp = document.createElement('span');
      sp.className = 'ay' + (hide ? ' hid' : '');
      sp.dataset.ayah = i + 1;
      sp.textContent = t + ' ﴿' + N(i + 1) + '﴾ ';
      sp.onclick = () => sp.classList.toggle('hid');
      const b = document.createElement('button'); b.className = 'btn alt mini'; b.dataset.akey = 'ay' + i; b.dataset.g = keys[i].g; b.textContent = '▶'; b.title = 'استمع إلى الآية ' + N(i + 1); b.setAttribute('aria-label', 'استمع إلى الآية ' + N(i + 1));
      row.append(sp, b);
      if (!isTeacher() && sid) {
        const rb = document.createElement('button'); rb.className = 'btn alt mini'; rb.textContent = '🎙️'; rb.title = 'سجّل تلاوة هذه الآية'; rb.setAttribute('aria-label', 'سجّل تلاوة الآية ' + N(i + 1));
        rb.onclick = () => reciteDlg(n, i + 1, s.name);
        row.appendChild(rb);
      }
      const mine = !isTeacher() && sid
        ? recitations.filter(r => r.student_id === sid && r.surah === n && r.ayah === i + 1 && r.scope !== 'surah').slice(-1)[0]
        : null;
      if (mine) {
        const tag = document.createElement('span'); tag.className = 'tag'; tag.style.alignSelf = 'center'; tag.textContent = RECT[mine.status] || mine.status;
        row.appendChild(tag);
        if (!isTeacher() && sid && mine.status === 'approved' && !mine.quiz_passed) {
          const qb = document.createElement('button'); qb.className = 'btn mini'; qb.textContent = '📝 اختبار';
          qb.title = 'اختبار قصير لتحديد الدرس'; qb.setAttribute('aria-label', 'اختبار تلاوة الآية ' + N(i + 1));
          qb.onclick = () => quizDlg(mine.id);
          row.appendChild(qb);
        }
        if (!isTeacher() && sid && mine.status !== 'approved') {
          const db = document.createElement('button'); db.className = 'btn alt mini'; db.textContent = '🗑️';
          db.title = 'حذف التلاوة قبل المراجعة'; db.setAttribute('aria-label', 'حذف تلاوة الآية ' + N(i + 1));
          db.onclick = () => deleteRecitation(mine.id);
          row.appendChild(db);
        }
      }
      qt.appendChild(row);
    });
    app.appendChild(audio);
    qt.querySelectorAll('[data-g]').forEach(b => b.onclick = () => play(+b.dataset.g, b.dataset.akey));
    $('#sf').onchange = e => { n = +e.target.value; view.n = n; stop(); draw(); };
    $('#rc').onchange = e => { reciter = e.target.value; safeSet('manara.reciter', reciter); stop(); };
    $('#rt').onchange = e => { rate = +e.target.value; safeSet('manara.rate', String(rate)); audio.playbackRate = rate; };
    $('#au').onchange = e => { auto = e.target.checked; safeSet('manara.auto', auto ? '1' : '0'); };
    $('#tj').onchange = e => {
      quranTajweedOn = e.target.checked;
      safeSet('manara.tajweed', quranTajweedOn ? '1' : '0');
      draw();
    };
    $('#hd').onchange = e => { hide = e.target.checked; draw(); };
    $('#plall').onclick = () => { if (keys[0]) play(keys[0].g, keys[0].key); };
    $('#stp').onclick = stop;
    if ($('#rsur')) $('#rsur').onclick = () => reciteDlg(n, 1, s.name, 'surah');
    if ($('#qzs')) $('#qzs').onclick = () => quizDlg(surRec.id);
    if ($('#drs')) $('#drs').onclick = () => deleteRecitation(surRec.id);
    wireRedo();
    sync();
    if (quranTajweedOn) applyTajweed(n, token);
  }
  draw();
}

boot();
