(() => {
  'use strict';

  const STORAGE_KEY = 'pulsefit_local_iphone_state_v1';
  const ACTIVE_WK_KEY = 'pulsefit_local_iphone_active_wk_v1';
  const GIF_CACHE_NAME = 'pulsefit-gifs-v1';

  const CARDIO_EXERCISE_IDS = new Set([117, 118, 119, 120, 121, 122, 123, 124, 127, 137]);
  const FINAL_CARDIO_OPTIONS = [
    { id: 120, label: '🚴 Bici' },
    { id: 117, label: '🏃 Elíptica' },
    { id: 122, label: '🚣 Remo C2' },
    { id: 137, label: '⛷️ Esquí' },
    { id: 119, label: '🚶 Cinta' }
  ];
  const ISOLATION_EXERCISE_IDS = new Set([53, 59, 60, 62, 63, 65, 71, 72, 75, 76, 78, 82, 83, 85]);
  const PLANK_EXERCISE_IDS = new Set([87, 88]);
  // Abdominales sin carga externa y todos los estiramientos/movilidad (excluye poleas #90 Crunch Polea y #95 Pallof Polea)
  const BODYWEIGHT_NO_WEIGHT_IDS = new Set([
    87, 88, 89, 91, 92, 93, 96, 97,
    111, 112, 113, 114, 115, 116,
    125, 126, 132, 133
  ]);

  function isPlankExercise(exerciseId, name = '') {
    const id = Number(exerciseId);
    const lower = String(name || '').toLowerCase();
    return PLANK_EXERCISE_IDS.has(id) || lower.includes('plancha') || lower.includes('plank');
  }

  function isBodyweightNoWeight(exerciseId, name = '', muscleGroup = '') {
    const id = Number(exerciseId);
    if (id === 90 || id === 95 || id === 98) return false;
    if (BODYWEIGHT_NO_WEIGHT_IDS.has(id)) return true;
    const combined = `${name || ''} ${muscleGroup || ''}`.toLowerCase();
    if (/polea|mancuerna|barra|disco|máquina|maquina|kettlebell/.test(combined)) return false;
    return /estiramiento|movilidad|vuelta a la calma|plancha|plank|dead bug|bird-dog/.test(combined);
  }
  const TREADMILL_DEFAULTS = { minutes: 15, speedKmh: 4.5, inclinePct: 6 };

  function getTreadmillPrefs() {
    if (!appState) return { ...TREADMILL_DEFAULTS };
    if (!appState.treadmillPrefs || typeof appState.treadmillPrefs !== 'object') {
      appState.treadmillPrefs = { ...TREADMILL_DEFAULTS };
    }
    const p = appState.treadmillPrefs;
    return {
      minutes: [15, 20, 30].includes(Number(p.minutes)) ? Number(p.minutes) : 15,
      speedKmh: Number.isFinite(Number(p.speedKmh)) ? Math.min(12, Math.max(2, Number(p.speedKmh))) : 4.5,
      inclinePct: Number.isFinite(Number(p.inclinePct)) ? Math.min(15, Math.max(0, Math.round(Number(p.inclinePct)))) : 6
    };
  }
  // Ejercicios bilaterales con dos mancuernas: el usuario introduce el peso de 1 mancuerna y el volumen multiplica ×2.
  const BILATERAL_DUMBBELL_IDS = new Set([1, 4, 8, 9, 20, 43, 48, 50, 55, 57, 59, 62, 63, 67, 71, 72, 82, 98, 109]);
  // Ejercicios unilaterales con 1 mancuerna (por brazo/lado): las reps anotadas son por lado (×2 volumen total real).
  const UNILATERAL_PER_SIDE_IDS = new Set([19, 75, 85]);

  function isUnilateralPerSide(exerciseId, name = '') {
    const id = Number(exerciseId);
    const lower = String(name || '').toLowerCase();
    return UNILATERAL_PER_SIDE_IDS.has(id) ||
      (lower.includes('unilateral') && !lower.includes('pierna')) ||
      lower.includes('serrucho');
  }

  function volumeMultiplier(exerciseId, name = '') {
    if (isUnilateralPerSide(exerciseId, name)) return 2;
    const id = Number(exerciseId);
    const lower = String(name || '').toLowerCase();
    const isBilateral = BILATERAL_DUMBBELL_IDS.has(id) ||
      (lower.includes('mancuernas') && !lower.includes('barra') && !lower.includes('unilateral'));
    return isBilateral ? 2 : 1;
  }

  function formatKgVal(num) {
    if (!Number.isFinite(num)) return '';
    return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, '');
  }

  const EXERCISES = Array.isArray(window.PULSEFIT_EXERCISES) ? window.PULSEFIT_EXERCISES : [];
  const EX_MAP = new Map(EXERCISES.map((e) => [Number(e.id), e]));

  function exById(id) {
    return EX_MAP.get(Number(id)) || {
      id: Number(id),
      name: `Ejercicio #${id}`,
      muscleGroup: 'General',
      description: '',
      gifPath: `./gifs/ex_${id}.gif`,
      videoQuery: encodeURIComponent(`ejercicio ${id}`)
    };
  }

  // ================= SAFE DOM HELPERS =================
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'dataset' && typeof v === 'object') {
        for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = String(dv);
      } else if (v === true) {
        node.setAttribute(k, '');
      } else {
        node.setAttribute(k, String(v));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function formatDurationHm(sec) {
    const totalMins = Math.max(1, Math.round((sec || 0) / 60));
    if (totalMins >= 60) {
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      return m === 0 ? `${h}h` : `${h}h ${m}m`;
    }
    return `${totalMins}m`;
  }

  function formatDateCompact(iso) {
    try {
      return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  function getIsoWeekNumber(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  }

  function formatVolume(kg) {
    if (!kg || kg <= 0) return '0 kg';
    if (kg >= 1000) return `${(kg / 1000).toFixed(2).replace(/\.00$/, '')} t`;
    return `${Math.round(kg)} kg`;
  }

  function formatDateShort(iso) {
    try {
      return new Intl.DateTimeFormat('es-ES', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  // ================= AUDIO CHIME (iOS SAFE) =================
  let audioCtx = null;
  function unlockAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch {}
  }

  function playTone(freq = 880, durationMs = 180, delaySec = 0) {
    try {
      unlockAudio();
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime + delaySec);
      gain.gain.setValueAtTime(0.001, audioCtx.currentTime + delaySec);
      gain.gain.exponentialRampToValueAtTime(0.18, audioCtx.currentTime + delaySec + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + delaySec + durationMs / 1000);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(audioCtx.currentTime + delaySec);
      osc.stop(audioCtx.currentTime + delaySec + durationMs / 1000 + 0.02);
    } catch {}
  }

  function playChimeDone() {
    playTone(660, 130, 0);
    playTone(880, 140, 0.14);
    playTone(1046, 240, 0.28);
  }

  // ================= SCREEN WAKE LOCK =================
  let wakeLockSentinel = null;
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
      }
    } catch {}
  }

  async function releaseWakeLock() {
    try {
      if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
      }
    } catch {}
  }

  // ================= TOAST =================
  let toastTimer = null;
  function showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 2800);
  }

  // ================= ADAPTIVE PERSONALIZED WORKOUT GENERATOR =================
  const GOAL_LABELS = {
    tonificar: 'Tonificar y estilizar',
    gluteos: 'Glúteos y piernas fuertes',
    grasa: 'Perder grasa y energía',
    fuerza: 'Ganar fuerza y músculo',
    espalda: 'Espalda sana y postura'
  };

  const EQUIP_LABELS = {
    gym: 'Gimnasio completo',
    dumbbells: 'Mancuernas y banco',
    home: 'En casa / TRX'
  };

  function makeExItem(exerciseId, opts = {}) {
    const meta = exById(exerciseId);
    const forcedCardio = Boolean(opts.isCardio) || CARDIO_EXERCISE_IDS.has(Number(meta.id));
    const defaultMins = Number(meta.id) === 127 ? 5 : 15;
    return {
      exerciseId: meta.id,
      name: meta.name,
      targetSets: forcedCardio ? 1 : (opts.sets || 3),
      targetReps: forcedCardio ? `${opts.cardioMinutes || defaultMins} min` : (opts.reps || '10-12'),
      restSeconds: forcedCardio ? 0 : (opts.rest !== undefined ? opts.rest : 75),
      supersetGroup: forcedCardio ? '' : (opts.ss || ''),
      isCardio: forcedCardio,
      cardioMinutes: opts.cardioMinutes || defaultMins
    };
  }

  function pickPool(profile) {
    const eq = profile.equipment || 'gym';
    const care = new Set(profile.care || []);
    const kneeSafe = care.has('rodillas');
    const backSafe = care.has('lumbar');
    const shoulderSafe = care.has('hombros');
    const wristSafe = care.has('munecas');

    const pick = (gymIds, dbIds, homeIds) => {
      if (eq === 'home') return homeIds;
      if (eq === 'dumbbells') return dbIds;
      return gymIds;
    };

    return {
      warmup: eq === 'home' ? [111, 112] : [127],
      gluteMain: pick(
        kneeSafe ? [51, 52, 46] : [51, 48, 52],
        kneeSafe ? [43, 38, 97] : [43, 48, 50],
        kneeSafe ? [97, 112, 115] : [130, 114, 97]
      ),
      quadMain: pick(
        kneeSafe ? [39, 40, 52] : [33, 39, 50],
        kneeSafe ? [38, 43, 97] : [33, 49, 50],
        kneeSafe ? [112, 97, 115] : [136, 130, 114]
      ),
      hingeMain: pick(
        backSafe ? [47, 46, 51] : [43, 46, 31],
        backSafe ? [38, 97, 50] : [43, 38, 48],
        backSafe ? [97, 96, 112] : [97, 115, 130]
      ),
      pullVert: pick(
        [22, 23, 25],
        backSafe ? [20, 16, 19] : [19, 20, 16],
        [134, 30, 116]
      ),
      pullHoriz: pick(
        backSafe ? [26, 27, 65] : [26, 19, 27],
        backSafe ? [20, 63, 116] : [19, 20, 63],
        [30, 134, 116]
      ),
      pushHoriz: pick(
        wristSafe ? [6, 10, 11] : (shoulderSafe ? [6, 1, 10] : [1, 4, 6]),
        shoulderSafe ? [1, 8, 16] : [1, 4, 8],
        wristSafe ? [116, 113, 135] : [129, 14, 135]
      ),
      shoulder: pick(
        shoulderSafe ? [65, 116, 59] : [55, 59, 65],
        shoulderSafe ? [63, 116, 59] : [55, 59, 63],
        [116, 113, 111]
      ),
      arms: pick(
        wristSafe ? [76, 78, 72] : [71, 78, 72],
        [71, 83, 72],
        [134, 131, 129]
      ),
      core: backSafe
        ? [96, 97, 95, 87]
        : [87, 88, 96, 95],
      posture: [65, 116, 111, 112],
      cardio: eq === 'home'
        ? (kneeSafe ? [112, 111] : [102, 107])
        : (kneeSafe ? [117, 119, 122] : [119, 123, 117, 122])
    };
  }

  function generatePersonalizedPlan(profile) {
    const goal = profile.goal || 'tonificar';
    const eq = profile.equipment || 'gym';
    const exp = profile.experience || 'Principiante';
    const daysCount = Number(profile.daysPerWeek) || 3;
    const durationMin = Number(profile.durationMin) || 50;
    const focus = new Set(profile.focus || []);
    const pool = pickPool(profile);

    // Volume & reps tuned to experience & goal
    let sets = exp === 'Avanzado' ? 4 : 3;
    let reps = goal === 'fuerza' ? '8-10' : (exp === 'Principiante' ? '12-15' : '10-12');
    let rest = goal === 'fuerza' ? 90 : (goal === 'grasa' ? 45 : 75);
    const isShort = durationMin <= 40;
    const isLong = durationMin >= 60;
    const useCircuit = goal === 'grasa';

    const addWarmup = (list) => {
      if (eq === 'home') {
        list.push(makeExItem(pool.warmup[0], { sets: 2, reps: '10', rest: 20 }));
      } else {
        list.push(makeExItem(127, { isCardio: true, cardioMinutes: isShort ? 4 : 5, rest: 0 }));
      }
    };

    const addCardioFinisher = (list, dayNum) => {
      if (isShort && goal !== 'grasa') return;
      if (eq === 'home') {
        if (goal === 'grasa') {
          list.push(makeExItem(pool.cardio[dayNum % pool.cardio.length], { sets: 3, reps: '30s', rest: 30 }));
        }
        return;
      }
      const mins = goal === 'grasa' ? (isLong ? 18 : 15) : (isLong ? 15 : 10);
      const cId = pool.cardio[dayNum % pool.cardio.length];
      list.push(makeExItem(cId, { isCardio: true, cardioMinutes: mins, rest: 0 }));
    };

    const dedupe = (list) => {
      const seen = new Set();
      return list.filter((item) => {
        if (seen.has(item.exerciseId)) return false;
        seen.add(item.exerciseId);
        return true;
      });
    };

    const buildDay = (dayIndex, title, rawExercises, optional = false) => ({
      id: uid(`d${dayIndex}`),
      dayIndex,
      title,
      optional,
      exercises: dedupe(rawExercises)
    });

    const days = [];

    // ===== 2 DAYS PER WEEK: SMART FULL BODY A / B =====
    if (daysCount === 2) {
      const d1 = [];
      addWarmup(d1);
      d1.push(makeExItem(pool.gluteMain[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: useCircuit ? 'C' : 'A' }));
      d1.push(makeExItem(pool.pushHoriz[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: useCircuit ? 'C' : 'A' }));
      d1.push(makeExItem(pool.quadMain[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: useCircuit ? 'C' : 'B' }));
      d1.push(makeExItem(pool.pullVert[0], { sets, reps, rest: useCircuit ? 90 : rest, ss: useCircuit ? 'C' : 'B' }));
      if (!isShort) d1.push(makeExItem(focus.has('gluteos') ? pool.gluteMain[2] : pool.shoulder[1], { sets: 3, reps: '12-15', rest: 60 }));
      d1.push(makeExItem(pool.core[0], { sets: 3, reps: '40s', rest: 45 }));
      addCardioFinisher(d1, 0);
      days.push(buildDay(1, 'Día 1 — Full Body A (Glúteo y Empuje)', d1));

      const d2 = [];
      addWarmup(d2);
      d2.push(makeExItem(pool.hingeMain[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: useCircuit ? 'C' : 'A' }));
      d2.push(makeExItem(pool.pullHoriz[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: useCircuit ? 'C' : 'A' }));
      d2.push(makeExItem(pool.gluteMain[1], { sets, reps, rest: useCircuit ? 0 : rest, ss: useCircuit ? 'C' : 'B' }));
      d2.push(makeExItem(pool.shoulder[0], { sets, reps, rest: useCircuit ? 90 : rest, ss: useCircuit ? 'C' : 'B' }));
      if (!isShort) d2.push(makeExItem(focus.has('espalda') ? pool.posture[0] : pool.arms[0], { sets: 3, reps: '12-15', rest: 60 }));
      d2.push(makeExItem(pool.core[2] || pool.core[1], { sets: 3, reps: '12', rest: 45 }));
      addCardioFinisher(d2, 1);
      days.push(buildDay(2, 'Día 2 — Full Body B (Cadena Posterior y Espalda)', d2));
    }
    // ===== 4 DAYS PER WEEK: UPPER / LOWER OR GLUTE-PRIORITY SPLIT =====
    else if (daysCount >= 4) {
      // Day 1: Glúteo & Posterior
      const d1 = [];
      addWarmup(d1);
      d1.push(makeExItem(pool.gluteMain[0], { sets: Math.min(4, sets + 1), reps, rest }));
      d1.push(makeExItem(pool.hingeMain[0], { sets, reps, rest }));
      d1.push(makeExItem(pool.gluteMain[1], { sets, reps, rest: 75 }));
      d1.push(makeExItem(pool.gluteMain[2], { sets: 3, reps: '15', rest: 60 }));
      if (!isShort) d1.push(makeExItem(pool.core[0], { sets: 3, reps: '45s', rest: 45 }));
      addCardioFinisher(d1, 0);
      days.push(buildDay(1, 'Día 1 — Glúteos y Cadena Posterior', d1));

      // Day 2: Torso & Espalda
      const d2 = [];
      addWarmup(d2);
      d2.push(makeExItem(pool.pullVert[0], { sets, reps, rest: 60, ss: 'A' }));
      d2.push(makeExItem(pool.pushHoriz[0], { sets, reps, rest, ss: 'A' }));
      d2.push(makeExItem(pool.pullHoriz[0], { sets, reps, rest: 60, ss: 'B' }));
      d2.push(makeExItem(pool.shoulder[1], { sets: 3, reps: '12-15', rest: 60, ss: 'B' }));
      if (!isShort) d2.push(makeExItem(pool.posture[0], { sets: 3, reps: '15', rest: 45 }));
      if (isLong || focus.has('brazos')) d2.push(makeExItem(pool.arms[1], { sets: 3, reps: '12', rest: 45 }));
      days.push(buildDay(2, 'Día 2 — Espalda, Postura y Torso', d2));

      // Day 3: Cuádriceps, Pierna y Core
      const d3 = [];
      addWarmup(d3);
      d3.push(makeExItem(pool.quadMain[0], { sets: Math.min(4, sets + 1), reps, rest }));
      d3.push(makeExItem(pool.quadMain[1], { sets, reps, rest }));
      d3.push(makeExItem(pool.hingeMain[1], { sets: 3, reps: '12-15', rest: 60 }));
      if (!isShort) d3.push(makeExItem(pool.gluteMain[2], { sets: 3, reps: '15', rest: 60 }));
      d3.push(makeExItem(pool.core[2] || pool.core[1], { sets: 3, reps: '12', rest: 45 }));
      addCardioFinisher(d3, 1);
      days.push(buildDay(3, 'Día 3 — Piernas, Glúteo y Core', d3));

      // Day 4: Full Body / Hombros, Brazos & Metabólico
      const d4 = [];
      addWarmup(d4);
      d4.push(makeExItem(pool.pushHoriz[1] || pool.pushHoriz[0], { sets, reps, rest: 60, ss: 'A' }));
      d4.push(makeExItem(pool.pullHoriz[1] || pool.pullHoriz[0], { sets, reps, rest, ss: 'A' }));
      d4.push(makeExItem(pool.shoulder[0], { sets: 3, reps: '10-12', rest: 60, ss: 'B' }));
      d4.push(makeExItem(pool.arms[0], { sets: 3, reps: '12', rest: 60, ss: 'B' }));
      if (!isShort) d4.push(makeExItem(pool.core[1], { sets: 3, reps: '30s/lado', rest: 45 }));
      addCardioFinisher(d4, 2);
      days.push(buildDay(4, 'Día 4 — Hombros, Brazos y Energía', d4));
    }
    // ===== 3 DAYS PER WEEK: TAILORED TO GOAL =====
    else if (goal === 'gluteos' || (focus.has('gluteos') && !focus.has('espalda'))) {
      // Glute-priority 3 days
      const d1 = [];
      addWarmup(d1);
      d1.push(makeExItem(pool.gluteMain[0], { sets: Math.min(4, sets + 1), reps, rest }));
      d1.push(makeExItem(pool.hingeMain[0], { sets, reps, rest }));
      d1.push(makeExItem(pool.gluteMain[1], { sets, reps, rest: 75 }));
      d1.push(makeExItem(pool.gluteMain[2], { sets: 3, reps: '15', rest: 60 }));
      if (!isShort) d1.push(makeExItem(pool.core[0], { sets: 3, reps: '45s', rest: 45 }));
      addCardioFinisher(d1, 0);
      days.push(buildDay(1, 'Día 1 — Glúteo y Cadena Posterior', d1));

      const d2 = [];
      addWarmup(d2);
      d2.push(makeExItem(pool.pullVert[0], { sets, reps, rest: 60, ss: 'A' }));
      d2.push(makeExItem(pool.pushHoriz[0], { sets, reps, rest, ss: 'A' }));
      d2.push(makeExItem(pool.pullHoriz[0], { sets, reps, rest: 60, ss: 'B' }));
      d2.push(makeExItem(pool.shoulder[1], { sets: 3, reps: '12-15', rest: 60, ss: 'B' }));
      if (!isShort) {
        d2.push(makeExItem(pool.posture[0], { sets: 3, reps: '15', rest: 45, ss: 'C' }));
        d2.push(makeExItem(pool.arms[1], { sets: 3, reps: '12', rest: 60, ss: 'C' }));
      }
      d2.push(makeExItem(pool.core[2] || pool.core[1], { sets: 3, reps: '12', rest: 45 }));
      days.push(buildDay(2, 'Día 2 — Torso, Espalda y Brazos', d2));

      const d3 = [];
      addWarmup(d3);
      d3.push(makeExItem(pool.quadMain[0], { sets: Math.min(4, sets + 1), reps, rest }));
      d3.push(makeExItem(pool.quadMain[1], { sets, reps, rest }));
      d3.push(makeExItem(pool.hingeMain[1], { sets: 3, reps: '12-15', rest: 60 }));
      d3.push(makeExItem(pool.gluteMain[2], { sets: 3, reps: '15', rest: 60 }));
      if (!isShort) d3.push(makeExItem(pool.core[1], { sets: 3, reps: '30s/lado', rest: 45 }));
      addCardioFinisher(d3, 1);
      days.push(buildDay(3, 'Día 3 — Pierna Completa y Glúteo Medio', d3));
    } else if (goal === 'espalda') {
      // Posture, back & balanced health 3 days
      const d1 = [];
      addWarmup(d1);
      d1.push(makeExItem(111, { sets: 2, reps: '10', rest: 20 }));
      d1.push(makeExItem(pool.pullHoriz[0], { sets, reps, rest: 75, ss: 'A' }));
      d1.push(makeExItem(pool.gluteMain[0], { sets, reps, rest: 75, ss: 'A' }));
      d1.push(makeExItem(pool.posture[0], { sets: 3, reps: '15', rest: 60, ss: 'B' }));
      d1.push(makeExItem(pool.core[2] || pool.core[0], { sets: 3, reps: '12', rest: 45, ss: 'B' }));
      addCardioFinisher(d1, 0);
      days.push(buildDay(1, 'Día 1 — Espalda Alta, Postura y Glúteo', d1));

      const d2 = [];
      addWarmup(d2);
      d2.push(makeExItem(112, { sets: 2, reps: '10', rest: 20 }));
      d2.push(makeExItem(pool.pullVert[0], { sets, reps, rest: 75, ss: 'A' }));
      d2.push(makeExItem(pool.pushHoriz[0], { sets, reps, rest: 75, ss: 'A' }));
      d2.push(makeExItem(pool.quadMain[0], { sets, reps, rest: 75 }));
      d2.push(makeExItem(116, { sets: 3, reps: '12', rest: 45 }));
      d2.push(makeExItem(pool.core[0], { sets: 3, reps: '40s', rest: 45 }));
      days.push(buildDay(2, 'Día 2 — Estabilidad Escapular y Fuerza', d2));

      const d3 = [];
      addWarmup(d3);
      d3.push(makeExItem(pool.hingeMain[0], { sets, reps, rest: 75, ss: 'A' }));
      d3.push(makeExItem(pool.pullHoriz[1] || pool.pullHoriz[0], { sets, reps, rest: 75, ss: 'A' }));
      d3.push(makeExItem(pool.shoulder[1], { sets: 3, reps: '12-15', rest: 60 }));
      d3.push(makeExItem(97, { sets: 3, reps: '10/lado', rest: 45 }));
      addCardioFinisher(d3, 2);
      days.push(buildDay(3, 'Día 3 — Cadena Posterior y Core Profundo', d3));
    } else {
      // Full Body A / B / C (or Circuit PHA if goal === 'grasa')
      const ss1 = useCircuit ? 'C' : 'A';
      const ss2 = useCircuit ? 'C' : 'B';

      const d1 = [];
      addWarmup(d1);
      d1.push(makeExItem(pool.quadMain[0], { sets, reps, rest: useCircuit ? 0 : 60, ss: ss1 }));
      d1.push(makeExItem(pool.pushHoriz[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: ss1 }));
      d1.push(makeExItem(pool.gluteMain[0], { sets, reps, rest: useCircuit ? 0 : 60, ss: ss2 }));
      d1.push(makeExItem(pool.pullVert[0], { sets, reps, rest: useCircuit ? 90 : rest, ss: ss2 }));
      if (!isShort) d1.push(makeExItem(focus.has('gluteos') ? pool.gluteMain[2] : pool.shoulder[1], { sets: 3, reps: '12-15', rest: 60 }));
      d1.push(makeExItem(pool.core[0], { sets: 3, reps: '40s', rest: 45 }));
      addCardioFinisher(d1, 0);
      days.push(buildDay(1, useCircuit ? 'Día 1 — Circuito Metabólico A' : 'Día 1 — Full Body A (Glúteo y Empuje)', d1));

      const d2 = [];
      addWarmup(d2);
      d2.push(makeExItem(pool.hingeMain[0], { sets, reps, rest: useCircuit ? 0 : 60, ss: ss1 }));
      d2.push(makeExItem(pool.pushHoriz[1] || pool.pushHoriz[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: ss1 }));
      d2.push(makeExItem(pool.gluteMain[1], { sets, reps, rest: useCircuit ? 0 : 60, ss: ss2 }));
      d2.push(makeExItem(pool.pullHoriz[0], { sets, reps, rest: useCircuit ? 90 : rest, ss: ss2 }));
      if (!isShort) d2.push(makeExItem(pool.posture[0], { sets: 3, reps: '12-15', rest: 60 }));
      d2.push(makeExItem(pool.core[2] || pool.core[1], { sets: 3, reps: '12', rest: 45 }));
      addCardioFinisher(d2, 1);
      days.push(buildDay(2, useCircuit ? 'Día 2 — Circuito Metabólico B' : 'Día 2 — Full Body B (Posterior y Espalda)', d2));

      const d3 = [];
      addWarmup(d3);
      d3.push(makeExItem(pool.quadMain[1], { sets, reps, rest: useCircuit ? 0 : 60, ss: ss1 }));
      d3.push(makeExItem(pool.shoulder[0], { sets, reps, rest: useCircuit ? 0 : rest, ss: ss1 }));
      d3.push(makeExItem(pool.hingeMain[1], { sets, reps, rest: useCircuit ? 0 : 60, ss: ss2 }));
      d3.push(makeExItem(pool.pullHoriz[1] || pool.pullVert[1], { sets, reps, rest: useCircuit ? 90 : rest, ss: ss2 }));
      if (!isShort) {
        d3.push(makeExItem(pool.arms[0], { sets: 3, reps: '12', rest: 45, ss: useCircuit ? '' : 'D' }));
        d3.push(makeExItem(pool.arms[1], { sets: 3, reps: '12', rest: 60, ss: useCircuit ? '' : 'D' }));
      }
      addCardioFinisher(d3, 2);
      days.push(buildDay(3, useCircuit ? 'Día 3 — Circuito Metabólico C' : 'Día 3 — Full Body C (Pierna, Hombro y Brazos)', d3));
    }

    // Bonus optional day for 2 or 3 day schedules
    if (daysCount <= 3) {
      const bonus = [];
      if (eq !== 'home') {
        bonus.push(makeExItem(pool.cardio[0], { isCardio: true, cardioMinutes: 15, rest: 0 }));
      }
      bonus.push(makeExItem(112, { sets: 2, reps: '10', rest: 20 }));
      bonus.push(makeExItem(pool.core[2] || 96, { sets: 3, reps: '12', rest: 0, ss: 'S' }));
      bonus.push(makeExItem(pool.core[0], { sets: 3, reps: '45s', rest: 0, ss: 'S' }));
      bonus.push(makeExItem(pool.core[1], { sets: 3, reps: '30s/lado', rest: 60, ss: 'S' }));
      days.push(buildDay(days.length + 1, `Día ${days.length + 1} — Cardio, Movilidad y Core (Opcional)`, bonus, true));
    }

    const planName = `Mi Plan: ${GOAL_LABELS[goal] || 'Personalizado'} (${daysCount}d)`;
    return {
      id: uid('plan'),
      name: planName,
      goal: GOAL_LABELS[goal] || goal,
      cycleTotal: daysCount * 6,
      generatedFrom: {
        goal,
        equipment: eq,
        experience: exp,
        daysPerWeek: daysCount,
        durationMin,
        focus: Array.from(focus),
        care: Array.from(profile.care || [])
      },
      days
    };
  }

  // ================= GLOBAL STATE =================
  let appState = null;
  let activeWorkout = null;
  let currentTab = 'train';
  let historyScope = 'cycle'; // 'cycle' | 'month' | 'all'
  let historySubTab = 'sessions'; // 'sessions' | 'charts' | 'prs'
  let expandedHistoryIds = new Set();
  let lastAutoExpandedId = null;
  let selectedChartExerciseId = null;
  let exerciseFilterGroup = 'Todos';
  let exerciseSearchQuery = '';
  let cycleExpanded = false;
  let swapTargetExUid = null;
  let aiHistory = [];
  let aiLoading = false;

  // Timers
  let workoutTicker = null;
  let restTimerInterval = null;
  let restRemainingSec = 0;
  let restEndAtMs = 0;
  let cardioIntervals = {};

  // ================= LOCAL PERSISTENCE (100% ON DEVICE) =================
  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) appState = JSON.parse(raw);
    } catch {
      appState = null;
    }
    try {
      const rawWk = localStorage.getItem(ACTIVE_WK_KEY);
      if (rawWk) activeWorkout = JSON.parse(rawWk);
    } catch {
      activeWorkout = null;
    }
  }

  function saveLocalState() {
    if (!appState) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch {}
  }

  function saveActiveWorkoutLocal() {
    try {
      if (activeWorkout) localStorage.setItem(ACTIVE_WK_KEY, JSON.stringify(activeWorkout));
      else localStorage.removeItem(ACTIVE_WK_KEY);
    } catch {}
  }

  // ================= HELPERS: ACTIVE ROUTINE, PRS, PREVIOUS SETS =================
  function getActiveRoutine() {
    if (!appState || !appState.routines || !appState.routines.length) return null;
    return appState.routines.find((r) => r.id === appState.activeRoutineId) || appState.routines[0];
  }

  function computePRs() {
    const prs = new Map();
    if (!appState || !appState.workouts) return prs;
    for (const wk of appState.workouts) {
      for (const ex of (wk.exercises || [])) {
        if (ex.isCardio) continue;
        for (const s of (ex.sets || [])) {
          if (!s.done) continue;
          const w = parseFloat(s.weightKg);
          const r = parseInt(s.reps, 10) || 0;
          if (!Number.isFinite(w) || w <= 0) continue;
          const existing = prs.get(ex.exerciseId);
          if (!existing || w > existing.weightKg || (w === existing.weightKg && r > existing.reps)) {
            prs.set(ex.exerciseId, {
              exerciseId: ex.exerciseId,
              name: ex.name,
              weightKg: w,
              reps: r,
              date: wk.finishedAt
            });
          }
        }
      }
    }
    return prs;
  }

  function getExerciseHistorySessions(exerciseId) {
    const sessions = [];
    if (!appState || !appState.workouts) return sessions;
    for (const wk of appState.workouts) {
      const match = (wk.exercises || []).find((e) => Number(e.exerciseId) === Number(exerciseId) && !e.isCardio);
      if (match && match.sets) {
        const doneSets = match.sets.filter((s) => s.done && parseFloat(s.weightKg) > 0);
        if (doneSets.length) sessions.push(doneSets);
      }
    }
    return sessions;
  }

  function getPreviousSetsForExercise(exerciseId) {
    const sessions = getExerciseHistorySessions(exerciseId);
    return sessions.length ? sessions[0] : [];
  }

  /**
   * Progresión gradual segura (v1.2.0):
   * - Muestra el registro exacto de cada serie anterior en ANTERIOR.
   * - Propone peso inicial SOLO en la Serie 1 (dejando las siguientes libres para tu pirámide ascendente).
   * - Exige consolidar >= 3 sesiones con el mismo peso inicial antes de proponer una subida suave
   *   (+1 kg en aislamiento/cargas < 15 kg, +1.5 kg en medias, +2 kg en básicos >= 30 kg).
   * - Suaviza picos excesivos en la última serie de ejercicios de aislamiento para proteger la técnica.
   */
  function computeSmartProgression(exerciseId) {
    const sessions = getExerciseHistorySessions(exerciseId);
    if (!sessions.length) {
      return { prevSets: [], suggestedStartWeight: '', progressionHint: '', isProgressionUp: false };
    }
    const latest = sessions[0];
    const startW = parseFloat(latest[0]?.weightKg);
    if (!Number.isFinite(startW) || startW <= 0) {
      return { prevSets: latest, suggestedStartWeight: '', progressionHint: '', isProgressionUp: false };
    }

    const isIsolation = ISOLATION_EXERCISE_IDS.has(Number(exerciseId));

    let streakAtStart = 0;
    for (const sess of sessions) {
      const w0 = parseFloat(sess[0]?.weightKg);
      if (Number.isFinite(w0) && Math.abs(w0 - startW) <= 0.5) streakAtStart += 1;
      else break;
    }

    // Comprobar si en la última sesión hubo un salto demasiado brusco en la última serie de un ejercicio de aislamiento
    let isolationSoftNote = '';
    if (isIsolation && latest.length >= 3) {
      const lastW = parseFloat(latest[latest.length - 1]?.weightKg);
      const prevW = parseFloat(latest[latest.length - 2]?.weightKg);
      if (Number.isFinite(lastW) && Number.isFinite(prevW) && lastW >= startW * 1.45 && (lastW - prevW) >= 2) {
        const softCap = Math.round(((prevW + lastW) / 2) * 2) / 2;
        isolationSoftNote = ` • 🛡️ Última serie suavizada a ${formatKgVal(softCap)} kg para técnica limpia`;
      }
    }

    if (streakAtStart >= 3) {
      const gentleStep = (isIsolation || startW < 15) ? 1 : (startW >= 30 ? 2 : 1.5);
      const nextStart = Math.round((startW + gentleStep) * 2) / 2;
      return {
        prevSets: latest,
        suggestedStartWeight: formatKgVal(nextStart),
        progressionHint: `📈 Progresión suave: tras ${streakAtStart} sesiones consolidando ${formatKgVal(startW)} kg, prueba hoy a empezar en ${formatKgVal(nextStart)} kg (+${formatKgVal(gentleStep)} kg)${isolationSoftNote}`,
        isProgressionUp: true
      };
    }

    const remaining = Math.max(1, 3 - streakAtStart);
    return {
      prevSets: latest,
      suggestedStartWeight: formatKgVal(startW),
      progressionHint: `🎯 Consolidación (${streakAtStart}/3): inicia hoy en ${formatKgVal(startW)} kg (${remaining} ${remaining === 1 ? 'sesión' : 'sesiones'} más para subir)${isolationSoftNote}`,
      isProgressionUp: false
    };
  }

  function getNextSessionInfo() {
    const routine = getActiveRoutine();
    if (!routine) return { sessionNumber: 1, totalSessions: 18, completed: 0, day: null, mainDays: [] };
    const mainDays = routine.days.filter((d) => !d.optional);
    const total = routine.cycleTotal || Math.max(12, mainDays.length * 6);
    const completed = Math.min(total, appState.cycleCompleted || 0);
    const sessionNumber = completed >= total ? total : completed + 1;

    let day = mainDays.length ? mainDays[(sessionNumber - 1) % mainDays.length] : routine.days[0];
    // Avance fiable basado en el último día principal realmente completado
    const lastMainWk = (appState.workouts || []).find((w) => !w.optional);
    if (lastMainWk && mainDays.length) {
      let lastIdx = -1;
      if (lastMainWk.dayId) {
        lastIdx = mainDays.findIndex((d) => d.id === lastMainWk.dayId);
      }
      if (lastIdx < 0 && lastMainWk.dayTitle) {
        const normTitle = String(lastMainWk.dayTitle).trim().toLowerCase();
        lastIdx = mainDays.findIndex((d) => String(d.title || '').trim().toLowerCase() === normTitle);
        if (lastIdx < 0) {
          const m = normTitle.match(/día\s*(\d+)/i);
          if (m) {
            const num = parseInt(m[1], 10);
            lastIdx = mainDays.findIndex((d) => Number(d.dayIndex) === num);
          }
        }
      }
      if (lastIdx >= 0) {
        day = mainDays[(lastIdx + 1) % mainDays.length];
      }
    }

    return { sessionNumber, totalSessions: total, completed, day, mainDays };
  }

  // ================= NATIVE DIALOGS + SAFARI FALLBACK =================
  function setupDialogs() {
    // MANDATORY per modern-web-guidance (light-dismiss-a-dialog & dialog)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e, dialog)) dialog.close();
        });
      }
    }
    for (const dialog of document.querySelectorAll('dialog')) {
      dialog.addEventListener('close', () => {
        if (dialog.id !== 'confirmDialog') dialog.returnValue = '';
      });
    }
  }

  function showConfirm({ title, message, okText = 'Confirmar', danger = false }) {
    return new Promise((resolve) => {
      const dialog = document.getElementById('confirmDialog');
      document.getElementById('confirmDialogTitle').textContent = title;
      document.getElementById('confirmDialogMessage').textContent = message;
      const okBtn = document.getElementById('confirmDialogOkBtn');
      okBtn.textContent = okText;
      okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';

      const onClose = () => {
        const val = dialog.returnValue;
        dialog.returnValue = '';
        dialog.removeEventListener('close', onClose);
        resolve(val === 'confirm');
      };
      dialog.addEventListener('close', onClose);
      dialog.showModal();
    });
  }

  function openExerciseModal(exerciseId, fallbackName = '') {
    const meta = exById(exerciseId);
    const title = meta ? meta.name : (fallbackName || `Ejercicio #${exerciseId}`);
    document.getElementById('exDialogTitle').textContent = title;
    document.getElementById('exDialogGroup').textContent = meta.muscleGroup || 'Técnica';
    document.getElementById('exDialogDesc').textContent =
      meta.description || 'Controla el movimiento en todo el recorrido y respira de forma constante.';
    const img = document.getElementById('exDialogGif');
    img.src = meta.gifPath || `./gifs/ex_${exerciseId}.gif`;
    img.alt = title;
    document.getElementById('exDialogYoutube').href =
      `https://www.youtube.com/results?search_query=${meta.videoQuery || encodeURIComponent(title + ' tecnica correcta')}`;
    document.getElementById('exerciseDialog').showModal();
  }

  function openDayPreviewModal(routine, day) {
    const dialog = document.getElementById('dayPreviewDialog');
    if (!dialog) return;
    document.getElementById('dayPreviewTitle').textContent = day.title;
    const list = document.getElementById('dayPreviewList');
    clearNode(list);

    const groupCounters = {};
    for (const ex of (day.exercises || [])) {
      const meta = exById(ex.exerciseId);
      let badgeEl = null;
      if (ex.supersetGroup) {
        const g = ex.supersetGroup;
        groupCounters[g] = (groupCounters[g] || 0) + 1;
        badgeEl = el('span', { class: `ss-tag ss-${g}`, text: `${g}${groupCounters[g]}` });
      } else if (ex.isCardio) {
        badgeEl = el('span', { class: 'ss-tag badge-green', text: '🔥' });
      }

      const detailText = ex.isCardio
        ? `${ex.cardioMinutes || (Number(ex.exerciseId) === 127 ? 5 : 15)} min • Cardio`
        : `${ex.targetSets || 3} series × ${ex.targetReps || '10-12'}${ex.restSeconds ? ` • ${ex.restSeconds}s desc.` : ''}`;

      list.appendChild(
        el('div', { class: 'preview-ex-row' }, [
          el('button', {
            type: 'button',
            class: 'ex-thumb-btn',
            style: 'width:44px;height:44px;',
            'aria-label': `Ver técnica de ${ex.name}`,
            onClick: () => openExerciseModal(ex.exerciseId, ex.name)
          }, [
            el('img', { src: meta.gifPath || `./gifs/ex_${ex.exerciseId}.gif`, alt: '', class: 'ex-thumb-img', loading: 'lazy' })
          ]),
          el('div', { style: 'flex:1;min-width:0;' }, [
            el('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' }, [
              badgeEl,
              el('strong', { style: 'font-size:13px;color:var(--text);', text: ex.name })
            ]),
            el('div', { style: 'font-size:12px;color:var(--text-muted);margin-top:2px;', text: detailText })
          ])
        ])
      );
    }

    const startBtn = document.getElementById('btnStartFromPreview');
    startBtn.onclick = () => {
      dialog.close();
      startWorkout(routine, day);
    };
    dialog.showModal();
  }

  // ================= INSTALL HINTS & TOP BAR =================
  function isStandaloneMode() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function updateInstallHints() {
    const showHint = !isStandaloneMode();
    document.getElementById('obInstallHint').classList.toggle('hidden', !showHint);
    document.getElementById('btnInstallTop').classList.toggle('hidden', !showHint);
  }

  function updateTopBar() {
    if (!appState) return;
    const name = appState.profile?.name || 'Atleta';
    document.getElementById('topGreeting').textContent = `Hola, ${name}`;
    const info = getNextSessionInfo();
    document.getElementById('topSubstatus').textContent = `Sesión ${info.sessionNumber}/${info.totalSessions} • 100% local en tu móvil`;
  }

  function switchTab(tab) {
    currentTab = tab;
    const map = { train: 'tabTrain', history: 'tabHistory', exercises: 'tabExercises', profile: 'tabProfile' };
    for (const [k, id] of Object.entries(map)) {
      document.getElementById(id).classList.toggle('hidden', k !== tab);
    }
    for (const btn of document.querySelectorAll('.bottom-nav .nav-item')) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    if (tab === 'train') renderTrainTab();
    else if (tab === 'history') renderHistoryTab();
    else if (tab === 'exercises') renderExercisesTab();
    else if (tab === 'profile') renderProfileTab();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ================= TAB 1: ENTRENAR =================
  function renderTrainTab() {
    const root = document.getElementById('tabTrain');
    clearNode(root);
    const routine = getActiveRoutine();
    const info = getNextSessionInfo();

    if (activeWorkout) {
      root.appendChild(
        el('div', { class: 'resume-banner' }, [
          el('div', {}, [
            el('div', { class: 'resume-title', text: '● Entrenamiento en curso' }),
            el('div', { class: 'resume-sub', text: `${activeWorkout.dayTitle} • ${countCompletedSets(activeWorkout)}/${countTotalSets(activeWorkout)} series` })
          ]),
          el('button', {
            type: 'button',
            class: 'btn btn-success btn-sm',
            text: 'Volver ▶',
            onClick: () => openActiveWorkoutScreen()
          })
        ])
      );
    }

    // Cycle card
    const pct = Math.round(((info.completed || 0) / (info.totalSessions || 18)) * 100);
    const cycleCard = el('div', { class: 'cycle-card' });
    cycleCard.appendChild(
      el('div', {
        class: 'cycle-head',
        onClick: () => { cycleExpanded = !cycleExpanded; renderTrainTab(); }
      }, [
        el('div', {}, [
          el('div', { style: 'font-weight:800;font-size:15px;', text: `Tu ciclo: ${info.completed} de ${info.totalSessions} sesiones` }),
          el('div', { style: 'font-size:12px;color:var(--text-muted);', text: info.completed === 0 ? 'Empiezas hoy en la Sesión 1 — ¡a tu ritmo!' : `Siguiente recomendada: Sesión ${info.sessionNumber}` })
        ]),
        el('span', { class: 'badge badge-blue', text: cycleExpanded ? 'Ocultar ▲' : `${pct}% ▼` })
      ])
    );
    cycleCard.appendChild(
      el('div', { class: 'cycle-progress-track' }, [
        el('div', { class: 'cycle-progress-fill', style: `width: ${pct}%` })
      ])
    );

    if (cycleExpanded && routine) {
      const grid = el('div', { class: 'cycle-grid' });
      const mainDays = info.mainDays.length ? info.mainDays : routine.days;
      for (let i = 1; i <= info.totalSessions; i++) {
        const isDone = i <= info.completed;
        const isNext = i === info.sessionNumber && !isDone;
        const d = mainDays[(i - 1) % mainDays.length];
        grid.appendChild(
          el('button', {
            type: 'button',
            class: `cycle-cell ${isDone ? 'done' : (isNext ? 'next' : '')}`,
            onClick: () => openDayPreviewModal(routine, d)
          }, [
            el('div', { class: 'cycle-cell-num', text: isDone ? `✓ S${i}` : (isNext ? `▶ S${i} (Hoy)` : `S${i}`) }),
            el('div', { class: 'cycle-cell-day', text: d.title.replace(/^Día\s+\d+\s*[—-]\s*/, '') })
          ])
        );
      }
      cycleCard.appendChild(grid);
    }
    root.appendChild(cycleCard);

    // Adaptation summary box
    const prof = appState.profile || {};
    const tags = [
      el('span', { class: 'badge badge-blue', text: GOAL_LABELS[prof.goal] || prof.goal || 'Personalizado' }),
      el('span', { class: 'badge badge-muted', text: EQUIP_LABELS[prof.equipment] || 'Gimnasio' }),
      el('span', { class: 'badge badge-muted', text: `${prof.daysPerWeek || 3} días • ~${prof.durationMin || 50} min` })
    ];
    for (const c of (prof.care || [])) {
      tags.push(el('span', { class: 'badge badge-amber', text: `Cuidando: ${c}` }));
    }
    root.appendChild(
      el('div', { class: 'plan-summary-box' }, [
        el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
          el('strong', { style: 'color:var(--text);font-size:13px;', text: '✨ Plan adaptado a tus respuestas' }),
          el('button', {
            type: 'button',
            class: 'btn-link',
            style: 'padding:0;font-size:12px;',
            text: 'Ajustar plan',
            onClick: () => switchTab('profile')
          })
        ]),
        el('div', { class: 'plan-summary-tags' }, tags)
      ])
    );

    if (appState.routines.length > 1) {
      const chips = el('div', { class: 'program-chips' });
      for (const r of appState.routines) {
        chips.appendChild(
          el('button', {
            type: 'button',
            class: `chip ${r.id === routine.id ? 'active' : ''}`,
            text: r.name,
            onClick: () => {
              appState.activeRoutineId = r.id;
              saveLocalState();
              updateTopBar();
              renderTrainTab();
            }
          })
        );
      }
      root.appendChild(chips);
    }

    if (routine) {
      const mainDays = routine.days.filter((d) => !d.optional);
      const optDays = routine.days.filter((d) => d.optional);

      root.appendChild(
        el('div', { class: 'section-header' }, [
          el('h2', { class: 'section-title', text: routine.name }),
          el('span', { class: 'badge badge-muted', text: `${mainDays.length} días` })
        ])
      );

      for (const day of mainDays) {
        root.appendChild(buildDayCard(routine, day, info.day && info.day.id === day.id));
      }

      if (optDays.length) {
        root.appendChild(
          el('div', { class: 'section-header' }, [
            el('h2', { class: 'section-title', text: 'Día comodín opcional' })
          ])
        );
        for (const day of optDays) {
          root.appendChild(buildDayCard(routine, day, false));
        }
      }
    }
  }

  function buildDayCard(routine, day, isRecommended) {
    const card = el('article', { class: `day-card ${isRecommended ? 'recommended' : ''}` });
    const badges = [];
    if (isRecommended) badges.push(el('span', { class: 'badge badge-blue', text: '🎯 Toca hoy' }));
    if (day.optional) badges.push(el('span', { class: 'badge badge-amber', text: 'Opcional' }));

    card.appendChild(
      el('div', { class: 'day-card-top' }, [
        el('div', {}, [
          el('h3', { class: 'day-card-title', text: day.title }),
          el('div', { class: 'day-card-meta', text: `${day.exercises.length} ejercicios • puedes cambiar cualquiera al entrenar` })
        ]),
        el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;' }, badges)
      ])
    );

    const list = el('div', { class: 'day-preview-list' });
    const groupCounters = {};
    for (const ex of day.exercises) {
      let tagEl = null;
      if (ex.supersetGroup) {
        const g = ex.supersetGroup;
        groupCounters[g] = (groupCounters[g] || 0) + 1;
        tagEl = el('span', { class: `ss-tag ss-${g}`, text: `${g}${groupCounters[g]}` });
      } else if (ex.isCardio) {
        tagEl = el('span', { class: 'ss-tag badge-green', text: '🔥' });
      }
      const setsLabel = ex.isCardio ? `${ex.cardioMinutes || 5} min` : `${ex.targetSets}×${ex.targetReps}`;
      list.appendChild(
        el('div', { class: 'day-preview-item' }, [
          tagEl,
          el('span', { style: 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', text: ex.name }),
          el('span', { style: 'color:var(--text-dim);font-weight:700;flex-shrink:0;', text: setsLabel })
        ])
      );
    }
    card.appendChild(list);

    card.appendChild(
      el('div', { class: 'day-card-actions' }, [
        el('button', {
          type: 'button',
          class: 'btn btn-secondary',
          'aria-label': `Ver ejercicios de ${day.title} sin iniciar sesión`,
          text: '👁️ Ver',
          onClick: () => openDayPreviewModal(routine, day)
        }),
        el('button', {
          type: 'button',
          class: `btn ${isRecommended ? 'btn-primary' : 'btn-secondary'}`,
          text: '▶ Iniciar Entrenamiento',
          onClick: () => startWorkout(routine, day)
        })
      ])
    );
    return card;
  }

  // ================= ACTIVE WORKOUT ENGINE =================
  function extractDefaultReps(repStr) {
    if (!repStr) return '10';
    const m = String(repStr).match(/\d+/);
    return m ? m[0] : '10';
  }

  async function startWorkout(routine, day) {
    unlockAudio();
    if (activeWorkout) {
      // Si ya hay una sesión en curso de este mismo día, reanudarla sin perder ni el reloj ni el progreso
      if (activeWorkout.dayId === day.id) {
        openActiveWorkoutScreen();
        return;
      }
      const ok = await showConfirm({
        title: 'Ya hay una sesión en curso',
        message: `Tienes abierta "${activeWorkout.dayTitle}". ¿Quieres descartarla y empezar "${day.title}"?`,
        okText: 'Empezar nueva',
        danger: true
      });
      if (!ok) {
        openActiveWorkoutScreen();
        return;
      }
      stopAllWorkoutTimers();
    }

    const exercises = day.exercises.map((ex) => {
      const meta = exById(ex.exerciseId);
      const isCardio = Boolean(ex.isCardio) || CARDIO_EXERCISE_IDS.has(Number(ex.exerciseId));
      const isBw = !isCardio && isBodyweightNoWeight(ex.exerciseId, ex.name, meta.muscleGroup);
      const isPlank = !isCardio && isPlankExercise(ex.exerciseId, ex.name);
      const prog = (isCardio || isBw) ? { prevSets: [], suggestedStartWeight: '', progressionHint: '', isProgressionUp: false } : computeSmartProgression(ex.exerciseId);
      const prevSets = prog.prevSets;
      const count = isCardio ? 1 : (Number(ex.targetSets) || 3);
      const sets = [];
      for (let i = 0; i < count; i++) {
        const prev = prevSets[i];
        const defaultRepsVal = isPlank
          ? (Number(ex.exerciseId) === 88 ? '30' : '45')
          : extractDefaultReps(ex.targetReps);
        sets.push({
          id: uid('set'),
          // Proponer peso inicial SOLO en la Serie 1; en peso corporal/estiramientos no pedir peso
          weightKg: isBw ? '' : (i === 0 ? prog.suggestedStartWeight : ''),
          reps: prev ? String(prev.reps) : defaultRepsVal,
          prevLabel: prev ? (isBw ? (isPlank ? `${prev.reps}s` : `${prev.reps} reps`) : `${prev.weightKg}kg × ${prev.reps}`) : '—',
          prevWeight: prev ? prev.weightKg : null,
          prevReps: prev ? prev.reps : null,
          done: false,
          isPR: false
        });
      }
      const treadmillMins = getTreadmillPrefs().minutes;
      const cardioMins = Number(ex.exerciseId) === 127
        ? (Number(ex.cardioMinutes) || 5)
        : (Number(ex.exerciseId) === 119
          ? treadmillMins
          : (Number(ex.cardioMinutes) >= 5 ? Number(ex.cardioMinutes) : 15));
      return {
        uid: uid('ex'),
        exerciseId: ex.exerciseId,
        name: ex.name,
        targetReps: isCardio ? `${cardioMins} min` : (ex.targetReps || '10-12'),
        restSeconds: isCardio ? 0 : (ex.restSeconds !== undefined ? Number(ex.restSeconds) : 75),
        supersetGroup: isCardio ? '' : (ex.supersetGroup || ''),
        _origSupersetGroup: isCardio ? '' : (ex.supersetGroup || ''),
        _origRestSeconds: isCardio ? 0 : (ex.restSeconds !== undefined ? Number(ex.restSeconds) : 75),
        progressionHint: prog.progressionHint,
        isProgressionUp: prog.isProgressionUp,
        isCardio,
        cardioMinutes: cardioMins,
        cardioRemainingSec: cardioMins * 60,
        cardioRunning: false,
        cardioDone: false,
        sets
      };
    });

    const hasCircuitGroup = exercises.filter((e) => !e.isCardio && e.supersetGroup === 'C').length >= 3;

    activeWorkout = {
      id: uid('wk'),
      routineId: routine.id,
      routineName: routine.name,
      dayId: day.id,
      dayTitle: day.title,
      optional: Boolean(day.optional),
      circuitMode: hasCircuitGroup,
      startedAt: Date.now(),
      focusedExUid: exercises[0] ? exercises[0].uid : null,
      exercises
    };

    saveActiveWorkoutLocal();
    openActiveWorkoutScreen();
  }

  function countCompletedSets(wk) {
    let n = 0;
    for (const ex of wk.exercises) {
      if (ex.isCardio) { if (ex.cardioDone) n += 1; }
      else n += ex.sets.filter((s) => s.done).length;
    }
    return n;
  }

  function countTotalSets(wk) {
    let n = 0;
    for (const ex of wk.exercises) n += ex.isCardio ? 1 : ex.sets.length;
    return n;
  }

  function computeWorkoutVolume(wk) {
    let vol = 0;
    for (const ex of (wk.exercises || [])) {
      if (ex.isCardio) continue;
      const mult = volumeMultiplier(ex.exerciseId, ex.name);
      for (const s of (ex.sets || [])) {
        if (!s.done) continue;
        const w = parseFloat(s.weightKg);
        const r = parseInt(s.reps, 10);
        if (Number.isFinite(w) && w > 0 && Number.isFinite(r) && r > 0) vol += w * r * mult;
      }
    }
    return vol;
  }

  function toggleWorkoutCircuitMode() {
    if (!activeWorkout) return;
    const strengthList = activeWorkout.exercises.filter((e) => !e.isCardio && e.sets.length >= 2);
    if (strengthList.length < 2) {
      showToast('Necesitas al menos 2 ejercicios de fuerza para modo circuito');
      return;
    }
    const nextCircuit = !activeWorkout.circuitMode;
    activeWorkout.circuitMode = nextCircuit;
    if (nextCircuit) {
      strengthList.forEach((ex, idx) => {
        if (ex._origSupersetGroup === undefined) ex._origSupersetGroup = ex.supersetGroup || '';
        if (ex._origRestSeconds === undefined) ex._origRestSeconds = ex.restSeconds;
        ex.supersetGroup = 'C';
        ex.restSeconds = idx === strengthList.length - 1 ? 90 : 0;
      });
      showToast('🔁 Modo Circuito: 0s entre estaciones, 90s al completar vuelta');
    } else {
      strengthList.forEach((ex) => {
        const origG = ex._origSupersetGroup && ex._origSupersetGroup !== 'C' ? ex._origSupersetGroup : '';
        ex.supersetGroup = origG;
        ex.restSeconds = ex._origRestSeconds > 0 ? ex._origRestSeconds : 75;
      });
      showToast('🏋️ Modo Series: descanso entre series del mismo ejercicio');
    }
    saveActiveWorkoutLocal();
    renderActiveWorkout();
  }

  function openActiveWorkoutScreen() {
    if (!activeWorkout) return;
    document.getElementById('appShell').classList.add('hidden');
    document.getElementById('activeWorkoutView').classList.remove('hidden');
    requestWakeLock();
    startWorkoutClock();
    syncBackgroundTimersOnResume();
    renderActiveWorkout();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function minimizeActiveWorkout() {
    document.getElementById('activeWorkoutView').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    releaseWakeLock();
    renderTrainTab();
  }

  function startWorkoutClock() {
    clearInterval(workoutTicker);
    const update = () => {
      if (!activeWorkout) return;
      const elClock = document.getElementById('wkElapsed');
      if (elClock) elClock.textContent = formatDuration(Math.floor((Date.now() - activeWorkout.startedAt) / 1000));
    };
    update();
    workoutTicker = setInterval(update, 1000);
  }

  function stopAllWorkoutTimers() {
    clearInterval(workoutTicker);
    workoutTicker = null;
    stopRestTimer();
    for (const k of Object.keys(cardioIntervals)) {
      clearInterval(cardioIntervals[k]);
      delete cardioIntervals[k];
    }
    releaseWakeLock();
  }

  function startRestTimer(seconds) {
    if (!seconds || seconds <= 0) return;
    clearInterval(restTimerInterval);
    restRemainingSec = seconds;
    restEndAtMs = Date.now() + seconds * 1000;
    const bar = document.getElementById('restTimerBar');
    const txt = document.getElementById('restCountdown');
    bar.classList.remove('hidden');
    txt.textContent = formatDuration(restRemainingSec);

    restTimerInterval = setInterval(() => {
      restRemainingSec = Math.max(0, Math.ceil((restEndAtMs - Date.now()) / 1000));
      if (restRemainingSec <= 0) {
        stopRestTimer();
        playChimeDone();
        showToast('⏱️ ¡Descanso terminado! A por la siguiente serie');
      } else {
        txt.textContent = formatDuration(restRemainingSec);
      }
    }, 1000);
  }

  function adjustRestTimer(delta) {
    const baseRem = restEndAtMs > 0 ? Math.max(0, Math.ceil((restEndAtMs - Date.now()) / 1000)) : restRemainingSec;
    restRemainingSec = Math.max(5, baseRem + delta);
    restEndAtMs = Date.now() + restRemainingSec * 1000;
    document.getElementById('restCountdown').textContent = formatDuration(restRemainingSec);
  }

  function stopRestTimer() {
    clearInterval(restTimerInterval);
    restTimerInterval = null;
    restRemainingSec = 0;
    restEndAtMs = 0;
    document.getElementById('restTimerBar').classList.add('hidden');
  }

  function syncBackgroundTimersOnResume() {
    if (activeWorkout) {
      const elClock = document.getElementById('wkElapsed');
      if (elClock) elClock.textContent = formatDuration(Math.floor((Date.now() - activeWorkout.startedAt) / 1000));
      const view = document.getElementById('activeWorkoutView');
      if (view && !view.classList.contains('hidden')) {
        requestWakeLock();
      }
    }
    if (restEndAtMs > 0) {
      restRemainingSec = Math.max(0, Math.ceil((restEndAtMs - Date.now()) / 1000));
      const txt = document.getElementById('restCountdown');
      if (restRemainingSec <= 0) {
        stopRestTimer();
        playChimeDone();
        showToast('⏱️ ¡Descanso terminado! A por la siguiente serie');
      } else if (txt) {
        txt.textContent = formatDuration(restRemainingSec);
      }
    }
    if (!activeWorkout) return;
    let changed = false;
    for (const ex of activeWorkout.exercises) {
      if (!ex.isCardio || !ex.cardioRunning || ex.cardioDone) continue;
      if (ex.cardioEndAtMs && ex.cardioEndAtMs > 0) {
        const rem = Math.max(0, Math.ceil((ex.cardioEndAtMs - Date.now()) / 1000));
        ex.cardioRemainingSec = rem;
        const clock = document.getElementById(`cardioClock_${ex.uid}`);
        if (clock) clock.textContent = formatDuration(rem);
        if (rem <= 0) {
          clearInterval(cardioIntervals[ex.uid]);
          delete cardioIntervals[ex.uid];
          ex.cardioRunning = false;
          ex.cardioEndAtMs = 0;
          ex.cardioDone = true;
          changed = true;
          playChimeDone();
          showToast(`🔥 ¡${ex.name} completado automáticamente!`);
        } else if (!cardioIntervals[ex.uid]) {
          startCardioIntervalLoop(ex);
        }
      }
    }
    if (changed) {
      saveActiveWorkoutLocal();
      renderActiveWorkout();
    }
  }

  function computeActiveSupersetGPS() {
    if (!activeWorkout) return null;
    const groups = new Map();
    for (const ex of activeWorkout.exercises) {
      if (ex.isCardio || !ex.supersetGroup) continue;
      if (!groups.has(ex.supersetGroup)) groups.set(ex.supersetGroup, []);
      groups.get(ex.supersetGroup).push(ex);
    }

    const orderedKeys = [];
    const focusedEx = activeWorkout.exercises.find((e) => e.uid === activeWorkout.focusedExUid);
    if (focusedEx && focusedEx.supersetGroup && groups.has(focusedEx.supersetGroup)) {
      orderedKeys.push(focusedEx.supersetGroup);
    }
    for (const k of groups.keys()) {
      if (!orderedKeys.includes(k)) orderedKeys.push(k);
    }

    for (const groupKey of orderedKeys) {
      const members = groups.get(groupKey);
      if (members.length < 2) continue;
      const maxRounds = Math.max(...members.map((m) => m.sets.length));
      for (let r = 0; r < maxRounds; r++) {
        for (let idx = 0; idx < members.length; idx++) {
          const m = members[idx];
          if (m.sets[r] && !m.sets[r].done) {
            return { groupKey, isCircuit: members.length >= 3, round: r + 1, maxRounds, members, currentIdx: idx, currentEx: m };
          }
        }
      }
    }
    return null;
  }

  function scrollToExercise(exUid) {
    const card = document.querySelector(`[data-ex-uid="${exUid}"]`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderWorkoutHeaderAndGps() {
    if (!activeWorkout) return;
    document.getElementById('wkRoutineName').textContent = activeWorkout.routineName;
    document.getElementById('wkDaySubtitle').textContent = activeWorkout.dayTitle;
    document.getElementById('wkVolume').textContent = formatVolume(computeWorkoutVolume(activeWorkout));
    document.getElementById('wkSetsCount').textContent = `${countCompletedSets(activeWorkout)}/${countTotalSets(activeWorkout)}`;

    const modeRow = document.getElementById('workoutModeRow');
    if (modeRow) {
      clearNode(modeRow);
      const strengthCount = activeWorkout.exercises.filter((e) => !e.isCardio && e.sets.length >= 2).length;
      if (strengthCount >= 2) {
        modeRow.classList.remove('hidden');
        const isCirc = Boolean(activeWorkout.circuitMode);
        modeRow.appendChild(
          el('span', {
            class: 'wk-mode-hint',
            text: isCirc
              ? 'Sin pausa entre ejercicios • 90s al cerrar vuelta'
              : 'Descanso entre series del mismo ejercicio'
          })
        );
        modeRow.appendChild(
          el('button', {
            type: 'button',
            class: 'mode-toggle-btn',
            'aria-pressed': isCirc ? 'true' : 'false',
            text: isCirc ? '🔁 Circuito' : '🏋️ Series',
            onClick: () => toggleWorkoutCircuitMode()
          })
        );
      } else {
        modeRow.classList.add('hidden');
      }
    }

    const gpsEl = document.getElementById('supersetGpsBanner');
    clearNode(gpsEl);
    const gps = computeActiveSupersetGPS();
    if (!gps) {
      gpsEl.classList.add('hidden');
      return;
    }

    gpsEl.classList.remove('hidden');
    const label = gps.isCircuit
      ? `CIRCUITO ${gps.groupKey} • RONDA ${gps.round}/${gps.maxRounds}`
      : `SUPERSERIE ${gps.groupKey} • RONDA ${gps.round}/${gps.maxRounds}`;

    gpsEl.appendChild(
      el('div', { class: 'gps-top' }, [
        el('span', { class: 'gps-title', text: `▶ AHORA TOCA • ${label}` }),
        el('button', {
          type: 'button',
          class: 'btn-link',
          style: 'padding:0;font-size:12px;',
          text: 'Ir ↓',
          onClick: () => scrollToExercise(gps.currentEx.uid)
        })
      ])
    );

    gpsEl.appendChild(el('div', { class: 'gps-ex-name', text: gps.currentEx.name }));

    const pills = el('div', { class: 'gps-pills' });
    gps.members.forEach((m, idx) => {
      const doneInRound = m.sets[gps.round - 1] && m.sets[gps.round - 1].done;
      const isCurr = idx === gps.currentIdx;
      pills.appendChild(
        el('button', {
          type: 'button',
          class: `gps-pill ${doneInRound ? 'done' : (isCurr ? 'current' : '')}`,
          text: `${doneInRound ? '✓ ' : (isCurr ? '▶ ' : '')}${gps.groupKey}${idx + 1}`,
          onClick: () => {
            activeWorkout.focusedExUid = m.uid;
            scrollToExercise(m.uid);
          }
        })
      );
      if (idx < gps.members.length - 1) {
        pills.appendChild(el('span', { style: 'color:var(--text-dim);font-size:11px;', text: '→' }));
      }
    });
    gpsEl.appendChild(pills);
  }

  function renderActiveWorkout() {
    if (!activeWorkout) return;
    renderWorkoutHeaderAndGps();

    const container = document.getElementById('workoutExercisesContainer');
    clearNode(container);

    const prs = computePRs();
    const ssCounts = {};

    activeWorkout.exercises.forEach((ex, exIdx) => {
      let ssBadge = null;
      if (!ex.isCardio && ex.supersetGroup) {
        ssCounts[ex.supersetGroup] = (ssCounts[ex.supersetGroup] || 0) + 1;
        ssBadge = el('span', { class: `ss-tag ss-${ex.supersetGroup}`, text: `${ex.supersetGroup}${ssCounts[ex.supersetGroup]}` });
      }

      const cardClasses = ['wk-ex-card'];
      if (!ex.isCardio && ex.supersetGroup) cardClasses.push('has-ss', `ss-border-${ex.supersetGroup}`);
      if (activeWorkout.focusedExUid === ex.uid) cardClasses.push('is-focus');

      const card = el('article', { class: cardClasses.join(' '), dataset: { exUid: ex.uid } });

      const metaParts = [];
      if (ssBadge) metaParts.push(ssBadge);
      if (ex.isCardio) metaParts.push(el('span', { class: 'badge badge-green', text: `🔥 Cardio • ${ex.cardioMinutes} min` }));
      else metaParts.push(el('span', { text: `Obj: ${ex.targetReps} • Descanso ${ex.restSeconds}s` }));

      const actionBtns = [];
      if (!ex.isCardio) {
        actionBtns.push(
          el('button', {
            type: 'button',
            class: 'btn-icon',
            title: 'Cambiar por otro ejercicio',
            'aria-label': `Cambiar ${ex.name}`,
            text: '🔄',
            onClick: () => openSwapExerciseModal(ex.uid)
          })
        );
        actionBtns.push(
          el('button', {
            type: 'button',
            class: 'btn-icon',
            title: ex.supersetGroup ? 'Desvincular superserie' : 'Enlazar superserie',
            'aria-label': ex.supersetGroup ? 'Desvincular superserie' : 'Enlazar superserie',
            text: ex.supersetGroup ? '🔓' : '🔗',
            onClick: () => toggleSupersetLink(exIdx)
          })
        );
      }

      card.appendChild(
        el('div', { class: 'wk-ex-head' }, [
          el('button', {
            type: 'button',
            class: 'ex-thumb-btn',
            'aria-label': `Ver técnica 3D de ${ex.name}`,
            onClick: () => openExerciseModal(ex.exerciseId, ex.name)
          }, [
            el('img', { src: `./gifs/ex_${ex.exerciseId}.gif`, alt: '', class: 'ex-thumb-img', loading: 'lazy' })
          ]),
          el('div', { class: 'wk-ex-info' }, [
            el('h3', { class: 'wk-ex-name', text: ex.name }),
            el('div', { class: 'wk-ex-meta' }, metaParts)
          ]),
          el('div', { class: 'wk-ex-head-actions' }, actionBtns)
        ])
      );

      if (ex.isCardio) {
        card.appendChild(buildCardioBlock(ex));
      } else {
        card.appendChild(buildStrengthSetsTable(ex, prs));
        card.appendChild(
          el('div', { class: 'wk-ex-footer' }, [
            el('button', {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              text: '+ Añadir serie',
              onClick: () => {
                const last = ex.sets[ex.sets.length - 1];
                ex.sets.push({
                  id: uid('set'),
                  weightKg: last ? last.weightKg : '',
                  reps: last ? last.reps : extractDefaultReps(ex.targetReps),
                  prevLabel: '—',
                  prevWeight: null,
                  prevReps: null,
                  done: false,
                  isPR: false
                });
                saveActiveWorkoutLocal();
                renderActiveWorkout();
              }
            }),
            el('button', {
              type: 'button',
              class: 'btn-link',
              style: 'font-size:13px;',
              text: 'Ver GIF / YouTube',
              onClick: () => openExerciseModal(ex.exerciseId, ex.name)
            })
          ])
        );
      }
      container.appendChild(card);
    });

    container.appendChild(
      el('div', { class: 'workout-footer-actions' }, [
        el('button', {
          type: 'button',
          class: 'btn btn-secondary btn-full',
          text: '+ Añadir ejercicio extra a esta sesión',
          onClick: () => openAddExerciseModal()
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-success btn-lg btn-full',
          text: '✓ Finalizar y Guardar Entrenamiento',
          onClick: () => finishWorkoutFlow()
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-danger btn-full',
          text: 'Descartar sesión',
          onClick: () => discardWorkoutFlow()
        })
      ])
    );
  }

  function buildCardioBlock(ex) {
    const box = el('div', { class: `cardio-box ${ex.cardioDone ? 'completed' : ''}` });
    const clockEl = el('div', { class: 'cardio-clock', id: `cardioClock_${ex.uid}`, text: formatDuration(ex.cardioRemainingSec) });

    // Selector rápido de 5 máquinas para cualquier bloque de cardio final (no calentamiento #127)
    if (Number(ex.exerciseId) !== 127) {
      const picker = el('div', {
        class: 'cardio-machine-picker',
        role: 'group',
        'aria-label': 'Elegir máquina de cardio final'
      });
      for (const opt of FINAL_CARDIO_OPTIONS) {
        const isSelected = Number(ex.exerciseId) === opt.id;
        picker.appendChild(
          el('button', {
            type: 'button',
            class: 'cardio-opt-btn',
            'aria-pressed': isSelected ? 'true' : 'false',
            text: opt.label,
            onClick: () => {
              if (Number(ex.exerciseId) === opt.id) return;
              const meta = exById(opt.id);
              ex.exerciseId = meta.id;
              ex.name = meta.name;
              if (opt.id === 119 && !ex.cardioRunning) {
                const tp = getTreadmillPrefs();
                ex.cardioMinutes = tp.minutes;
                ex.cardioRemainingSec = tp.minutes * 60;
              }
              saveActiveWorkoutLocal();
              renderActiveWorkout();
              showToast(`Cardio cambiado a ${meta.name}`);
            }
          })
        );
      }
      box.appendChild(picker);
    }

    // Panel configurable de Cinta Inclinada + recordatorio Método 12-3-30
    if (Number(ex.exerciseId) === 119) {
      const tp = getTreadmillPrefs();
      const reached12330 = tp.minutes >= 30 && tp.speedKmh >= 4.75 && tp.inclinePct >= 12;
      const updateTreadmill = (patch) => {
        const next = { ...getTreadmillPrefs(), ...patch };
        next.speedKmh = Math.round(Math.min(12, Math.max(2, next.speedKmh)) * 10) / 10;
        next.inclinePct = Math.min(15, Math.max(0, Math.round(next.inclinePct)));
        appState.treadmillPrefs = next;
        if (patch.minutes !== undefined && !ex.cardioRunning) {
          ex.cardioMinutes = next.minutes;
          ex.cardioRemainingSec = next.minutes * 60;
        }
        saveLocalState();
        saveActiveWorkoutLocal();
        renderActiveWorkout();
      };

      const presets = el('div', { class: 'treadmill-presets', role: 'group', 'aria-label': 'Duración cinta inclinada' },
        [15, 20, 30].map((m) =>
          el('button', {
            type: 'button',
            class: 'treadmill-preset-btn',
            'aria-pressed': tp.minutes === m ? 'true' : 'false',
            text: `${m}m`,
            onClick: () => updateTreadmill({ minutes: m })
          })
        )
      );

      const speedStepper = el('div', { class: 'stepper-box' }, [
        el('button', {
          type: 'button',
          class: 'stepper-btn',
          'aria-label': 'Bajar velocidad',
          text: '−',
          onClick: () => updateTreadmill({ speedKmh: tp.speedKmh - 0.2 })
        }),
        el('div', { class: 'stepper-val' }, [
          el('strong', { text: `${tp.speedKmh.toFixed(1).replace('.', ',')} km/h` }),
          el('span', { text: 'Velocidad' })
        ]),
        el('button', {
          type: 'button',
          class: 'stepper-btn',
          'aria-label': 'Subir velocidad',
          text: '+',
          onClick: () => updateTreadmill({ speedKmh: tp.speedKmh + 0.2 })
        })
      ]);

      const inclineStepper = el('div', { class: 'stepper-box' }, [
        el('button', {
          type: 'button',
          class: 'stepper-btn is-amber',
          'aria-label': 'Bajar inclinación',
          text: '−',
          onClick: () => updateTreadmill({ inclinePct: tp.inclinePct - 1 })
        }),
        el('div', { class: 'stepper-val' }, [
          el('strong', { text: `${tp.inclinePct}%` }),
          el('span', { text: 'Inclinación' })
        ]),
        el('button', {
          type: 'button',
          class: 'stepper-btn is-amber',
          'aria-label': 'Subir inclinación',
          text: '+',
          onClick: () => updateTreadmill({ inclinePct: tp.inclinePct + 1 })
        })
      ]);

      box.appendChild(
        el('div', { class: 'treadmill-panel' }, [
          el('div', { class: 'treadmill-head' }, [
            el('strong', { style: 'font-size:13px;color:var(--text);', text: '🚶 Configuración de Cinta' }),
            presets
          ]),
          el('div', { class: 'treadmill-controls-row' }, [speedStepper, inclineStepper]),
          el('div', {
            class: `goal-12330-pill ${reached12330 ? 'is-reached' : ''}`,
            text: reached12330
              ? '🏆 ¡Objetivo 12-3-30 alcanzado! (30 min • 4,8 km/h • 12% inclinación)'
              : '🎯 Meta final (Método 12-3-30): 30 min • 4,8 km/h • 12% inclinación sin agarrarte a las barras'
          })
        ])
      );
    }

    box.appendChild(
      el('div', { class: 'cardio-timer-row' }, [
        clockEl,
        el('div', { class: 'cardio-actions' }, [
          el('button', {
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            text: '+1m',
            onClick: () => {
              if (ex.cardioRunning && ex.cardioEndAtMs > 0) {
                ex.cardioEndAtMs += 60000;
                ex.cardioRemainingSec = Math.max(1, Math.ceil((ex.cardioEndAtMs - Date.now()) / 1000));
              } else {
                ex.cardioRemainingSec += 60;
              }
              clockEl.textContent = formatDuration(ex.cardioRemainingSec);
              saveActiveWorkoutLocal();
            }
          }),
          el('button', {
            type: 'button',
            class: `btn ${ex.cardioRunning ? 'btn-secondary' : 'btn-primary'} btn-sm`,
            text: ex.cardioRunning ? '⏸ Pausar' : '▶ Iniciar',
            onClick: () => toggleCardioTimer(ex)
          })
        ])
      ])
    );

    box.appendChild(
      el('button', {
        type: 'button',
        class: `btn ${ex.cardioDone ? 'btn-success' : 'btn-secondary'} btn-full`,
        text: ex.cardioDone ? '✓ Bloque completado' : '✓ Marcar bloque como hecho',
        onClick: () => {
          unlockAudio();
          ex.cardioDone = !ex.cardioDone;
          if (ex.cardioDone && ex.cardioRunning) toggleCardioTimer(ex);
          saveActiveWorkoutLocal();
          renderActiveWorkout();
          if (ex.cardioDone) {
            const idx = activeWorkout.exercises.findIndex((e) => e.uid === ex.uid);
            const next = activeWorkout.exercises[idx + 1];
            if (next) {
              activeWorkout.focusedExUid = next.uid;
              setTimeout(() => scrollToExercise(next.uid), 140);
            }
          }
        }
      })
    );
    if (ex.cardioRunning && !ex.cardioDone) {
      box.appendChild(
        el('div', {
          style: 'font-size:11px;color:#22c55e;margin-top:6px;line-height:1.35;',
          text: '📺 Puedes cambiar a Netflix o bloquear pantalla: el reloj sigue por hora real y se marca ✓ al acabar.'
        })
      );
    }
    return box;
  }

  function startCardioIntervalLoop(ex) {
    clearInterval(cardioIntervals[ex.uid]);
    cardioIntervals[ex.uid] = setInterval(() => {
      if (!activeWorkout) {
        clearInterval(cardioIntervals[ex.uid]);
        delete cardioIntervals[ex.uid];
        return;
      }
      if (ex.cardioEndAtMs && ex.cardioEndAtMs > 0) {
        ex.cardioRemainingSec = Math.max(0, Math.ceil((ex.cardioEndAtMs - Date.now()) / 1000));
      } else {
        ex.cardioRemainingSec = Math.max(0, ex.cardioRemainingSec - 1);
      }
      const clock = document.getElementById(`cardioClock_${ex.uid}`);
      if (clock) clock.textContent = formatDuration(ex.cardioRemainingSec);
      if (ex.cardioRemainingSec <= 0) {
        clearInterval(cardioIntervals[ex.uid]);
        delete cardioIntervals[ex.uid];
        ex.cardioRunning = false;
        ex.cardioEndAtMs = 0;
        ex.cardioDone = true;
        playChimeDone();
        showToast(`🔥 ¡${ex.name} completado!`);
        saveActiveWorkoutLocal();
        renderActiveWorkout();
      }
    }, 1000);
  }

  function toggleCardioTimer(ex) {
    unlockAudio();
    if (ex.cardioRunning) {
      clearInterval(cardioIntervals[ex.uid]);
      delete cardioIntervals[ex.uid];
      if (ex.cardioEndAtMs && ex.cardioEndAtMs > 0) {
        ex.cardioRemainingSec = Math.max(0, Math.ceil((ex.cardioEndAtMs - Date.now()) / 1000));
      }
      ex.cardioEndAtMs = 0;
      ex.cardioRunning = false;
      saveActiveWorkoutLocal();
      renderActiveWorkout();
      return;
    }
    if (!ex.cardioRemainingSec || ex.cardioRemainingSec <= 0) {
      ex.cardioRemainingSec = (ex.cardioMinutes || 15) * 60;
    }
    ex.cardioRunning = true;
    ex.cardioEndAtMs = Date.now() + ex.cardioRemainingSec * 1000;
    saveActiveWorkoutLocal();
    renderActiveWorkout();
    startCardioIntervalLoop(ex);
  }

  function buildStrengthSetsTable(ex, prs) {
    const table = el('div', { class: 'sets-table' });
    const meta = exById(ex.exerciseId);
    const isBw = isBodyweightNoWeight(ex.exerciseId, ex.name, meta.muscleGroup);
    const isPlank = isPlankExercise(ex.exerciseId, ex.name);
    const isUnilateralSide = !isBw && isUnilateralPerSide(ex.exerciseId, ex.name);
    const isBilateralDb = !isBw && !isUnilateralSide && volumeMultiplier(ex.exerciseId, ex.name) > 1;

    if (isPlank) {
      const isSidePlank = Number(ex.exerciseId) === 88 || String(ex.name || '').toLowerCase().includes('lateral');
      const inSuperset = Boolean(ex.supersetGroup);
      const pending = ex.sets.filter((s) => !s.done).length || ex.sets.length;
      const defaultWork = parseInt(ex.sets.find((s) => !s.done)?.reps || ex.sets[0]?.reps, 10) || (isSidePlank ? 30 : 45);
      const subLabel = (inSuperset && isSidePlank)
        ? `${defaultWork}s/lado • 10s cambio de lado`
        : `${defaultWork}s trabajo / ${isSidePlank ? 20 : 35}s descanso × ${pending}`;

      table.appendChild(
        el('div', { class: 'plank-tabata-bar' }, [
          el('div', { style: 'min-inline-size:0;flex:1;' }, [
            el('div', { style: 'font-weight:800;font-size:12px;color:#FCA5A5;', text: inSuperset ? '🔥 Tábata Superserie Plancha' : '🔥 Tábata Automático Plancha' }),
            el('div', { style: 'font-size:11px;color:var(--text-muted);', text: subLabel })
          ]),
          el('button', {
            type: 'button',
            class: 'btn btn-danger btn-sm',
            text: '▶ Tábata',
            onClick: () => startPlankTabata(ex, inSuperset ? ex.sets.findIndex((s) => !s.done) : null)
          })
        ])
      );
    }

    if (!isBw && ex.progressionHint) {
      table.appendChild(
        el('div', {
          class: `progression-pill ${ex.isProgressionUp ? 'is-up' : ''}`,
          text: ex.progressionHint
        })
      );
    }

    if (isUnilateralSide) {
      table.appendChild(
        el('div', {
          class: 'bilateral-hint',
          text: '🏋️ Unilateral por lado (el volumen multiplica ×2 automáticamente)'
        })
      );
    } else if (isBilateralDb) {
      table.appendChild(
        el('div', {
          class: 'bilateral-hint',
          text: '🏋️ Peso por mancuerna (el volumen multiplica ×2 automáticamente)'
        })
      );
    } else if (Number(ex.exerciseId) === 53) {
      table.appendChild(
        el('div', {
          class: 'bilateral-hint',
          text: '🦶 Por pierna (en escalón sin peso o en máquina)'
        })
      );
    }

    table.appendChild(
      el('div', { class: `sets-header ${isBw ? 'no-weight' : ''}` }, [
        el('span', { text: 'Serie' }),
        el('span', { text: 'Anterior' }),
        !isBw ? el('span', { text: isUnilateralSide ? 'KG/LADO' : (isBilateralDb ? 'KG/MANC' : 'KG') }) : null,
        el('span', { text: isPlank ? 'SEG' : 'Reps' }),
        el('span', { text: '✓' })
      ])
    );

    const bestPR = prs.get(ex.exerciseId);

    ex.sets.forEach((set, idx) => {
      const row = el('div', { class: `set-row ${isBw ? 'no-weight' : ''} ${set.done ? 'done' : ''}` });

      const prevBtn = el('button', {
        type: 'button',
        class: 'set-prev-btn',
        title: 'Copiar marca anterior',
        text: set.prevLabel || '—',
        onClick: () => {
          if (!isBw && set.prevWeight !== null) {
            set.weightKg = String(set.prevWeight);
          }
          if (set.prevReps !== null) {
            set.reps = String(set.prevReps);
            saveActiveWorkoutLocal();
            renderActiveWorkout();
          }
        }
      });

      const weightInput = !isBw ? el('input', {
        type: 'number',
        step: '0.5',
        min: '0',
        max: '500',
        inputmode: 'decimal',
        class: 'set-input',
        placeholder: set.prevWeight !== null ? String(set.prevWeight) : '0',
        value: set.weightKg,
        'aria-label': isBilateralDb ? `Kilos por mancuerna serie ${idx + 1}` : `Kilos serie ${idx + 1}`,
        onInput: (e) => {
          set.weightKg = e.target.value;
          saveActiveWorkoutLocal();
          if (set.done) renderWorkoutHeaderAndGps();
        }
      }) : null;

      const repsInput = el('input', {
        type: 'number',
        step: '1',
        min: '0',
        max: '200',
        inputmode: 'numeric',
        class: 'set-input',
        placeholder: isPlank ? '45' : '10',
        value: set.reps,
        'aria-label': isPlank ? `Segundos serie ${idx + 1}` : `Repeticiones serie ${idx + 1}`,
        onInput: (e) => {
          set.reps = e.target.value;
          saveActiveWorkoutLocal();
          if (set.done) renderWorkoutHeaderAndGps();
        }
      });

      const checkBtn = el('button', {
        type: 'button',
        class: `set-check-btn ${set.done ? 'done' : ''}`,
        'aria-label': set.done ? `Desmarcar serie ${idx + 1}` : `Completar serie ${idx + 1}`,
        text: set.done ? '✓' : '○',
        onClick: () => handleCompleteSet(ex, set, idx, bestPR)
      });

      row.appendChild(el('div', { class: 'set-num', text: set.isPR ? '🏆' : String(idx + 1) }));
      row.appendChild(prevBtn);
      if (weightInput) row.appendChild(weightInput);
      row.appendChild(repsInput);
      row.appendChild(checkBtn);
      if (set.isPR && set.done) {
        const wNum = parseFloat(set.weightKg);
        const rNum = parseInt(set.reps, 10) || 1;
        const est1Rm = rNum > 1 ? Math.round(wNum * (1 + rNum / 30)) : Math.round(wNum);
        row.appendChild(
          el('div', {
            class: 'pr-banner-row',
            text: rNum > 1
              ? `🏆 ¡Mejor marca! ${formatKgVal(wNum)} kg × ${rNum} (máx. est. 1 rep: ${est1Rm} kg)`
              : `🏆 ¡Mejor marca! ${formatKgVal(wNum)} kg × ${rNum}`
          })
        );
      }
      table.appendChild(row);
    });

    return table;
  }

  function handleCompleteSet(ex, set, setIdx, bestPR) {
    unlockAudio();
    set.done = !set.done;

    const w = parseFloat(set.weightKg);
    const r = parseInt(set.reps, 10) || 1;
    if (set.done && Number.isFinite(w) && w > 0 && bestPR && w > bestPR.weightKg) {
      set.isPR = true;
      const est1Rm = r > 1 ? Math.round(w * (1 + r / 30)) : Math.round(w);
      showToast(
        r > 1
          ? `🏆 ¡Mejor marca en ${ex.name}! ${formatKgVal(w)} kg × ${r} (máx. est. 1 rep: ${est1Rm} kg)`
          : `🏆 ¡Mejor marca en ${ex.name}! ${formatKgVal(w)} kg × ${r}`
      );
    } else if (!set.done) {
      set.isPR = false;
    }

    activeWorkout.focusedExUid = ex.uid;

    if (set.done) {
      if (ex.supersetGroup) {
        const members = activeWorkout.exercises.filter((m) => !m.isCardio && m.supersetGroup === ex.supersetGroup);
        const myPos = members.findIndex((m) => m.uid === ex.uid);
        const isLast = myPos === members.length - 1;
        if (!isLast && members[myPos + 1]) {
          // 0s de descanso entre estaciones del circuito / superserie
          stopRestTimer();
          const nextMember = members[myPos + 1];
          activeWorkout.focusedExUid = nextMember.uid;
          saveActiveWorkoutLocal();
          renderActiveWorkout();
          if (isPlankExercise(nextMember.exerciseId, nextMember.name) && nextMember.sets[setIdx] && !nextMember.sets[setIdx].done) {
            startPlankTabata(nextMember, setIdx);
          } else {
            setTimeout(() => scrollToExercise(nextMember.uid), 120);
          }
          return;
        } else if (isLast && members.length >= 2) {
          const hasNextRound = Boolean(members[0].sets[setIdx + 1] && !members[0].sets[setIdx + 1].done);
          if (hasNextRound) {
            // 90s de descanso SOLO al acabar una vuelta cuando aún queda otra vuelta
            startRestTimer(ex.restSeconds > 0 ? ex.restSeconds : 90);
            activeWorkout.focusedExUid = members[0].uid;
            saveActiveWorkoutLocal();
            renderActiveWorkout();
            setTimeout(() => scrollToExercise(members[0].uid), 150);
            return;
          } else {
            // Última vuelta completada: 0s de descanso entre actividades
            stopRestTimer();
          }
        }
      } else {
        // Modo Series: descansar SOLO entre series del mismo ejercicio (nunca al cambiar de actividad)
        const hasMoreSetsInThisExercise = ex.sets.some((s, i) => i > setIdx && !s.done);
        if (hasMoreSetsInThisExercise && ex.restSeconds > 0) {
          startRestTimer(ex.restSeconds);
        } else {
          stopRestTimer();
          const curIdx = activeWorkout.exercises.findIndex((e) => e.uid === ex.uid);
          const nextEx = activeWorkout.exercises[curIdx + 1];
          if (nextEx && !nextEx.isCardio && isPlankExercise(nextEx.exerciseId, nextEx.name) && nextEx.sets.some((s) => !s.done)) {
            activeWorkout.focusedExUid = nextEx.uid;
            saveActiveWorkoutLocal();
            renderActiveWorkout();
            startPlankTabata(nextEx, null);
            return;
          }
        }
      }
    }

    saveActiveWorkoutLocal();
    renderActiveWorkout();
  }

  function toggleSupersetLink(exIdx) {
    const ex = activeWorkout.exercises[exIdx];
    if (!ex || ex.isCardio) return;

    if (ex.supersetGroup) {
      const oldGroup = ex.supersetGroup;
      ex.supersetGroup = '';
      const remaining = activeWorkout.exercises.filter((e) => e.supersetGroup === oldGroup);
      if (remaining.length === 1) remaining[0].supersetGroup = '';
      showToast('Superserie desvinculada');
    } else {
      const next = activeWorkout.exercises[exIdx + 1];
      const prev = activeWorkout.exercises[exIdx - 1];
      const partner = (next && !next.isCardio) ? next : ((prev && !prev.isCardio) ? prev : null);
      if (!partner) {
        showToast('No hay otro ejercicio cercano para enlazar');
        return;
      }
      if (partner.supersetGroup) {
        ex.supersetGroup = partner.supersetGroup;
      } else {
        const used = new Set(activeWorkout.exercises.map((e) => e.supersetGroup).filter(Boolean));
        const letter = ['A', 'B', 'C', 'D'].find((l) => !used.has(l)) || 'A';
        ex.supersetGroup = letter;
        partner.supersetGroup = letter;
      }
      showToast(`🔗 Enlazado en Superserie ${ex.supersetGroup}`);
    }
    saveActiveWorkoutLocal();
    renderActiveWorkout();
  }

  function openAddExerciseModal() {
    swapTargetExUid = null;
    document.getElementById('addExDialogTitle').textContent = 'Añadir ejercicio';
    const input = document.getElementById('addExSearch');
    input.value = '';
    renderAddExerciseList('');
    document.getElementById('addExerciseDialog').showModal();
  }

  function openSwapExerciseModal(exUid) {
    swapTargetExUid = exUid;
    const curr = activeWorkout.exercises.find((e) => e.uid === exUid);
    const meta = curr ? exById(curr.exerciseId) : null;
    const hintWord = meta && meta.muscleGroup ? meta.muscleGroup.split(/[•(/]/)[0].trim() : '';
    document.getElementById('addExDialogTitle').textContent = '🔄 Cambiar ejercicio';
    const input = document.getElementById('addExSearch');
    input.value = hintWord;
    renderAddExerciseList(hintWord);
    document.getElementById('addExerciseDialog').showModal();
  }

  function renderAddExerciseList(query) {
    const list = document.getElementById('addExList');
    clearNode(list);
    const q = (query || '').trim().toLowerCase();
    const filtered = EXERCISES.filter((e) =>
      !q || e.name.toLowerCase().includes(q) || (e.muscleGroup || '').toLowerCase().includes(q)
    ).slice(0, 45);

    for (const item of filtered) {
      const isCardio = CARDIO_EXERCISE_IDS.has(Number(item.id)) || /cardio|calentamiento/i.test(item.muscleGroup || '');
      list.appendChild(
        el('button', {
          type: 'button',
          class: 'ex-row',
          onClick: () => {
            if (!activeWorkout) return;
            const prog = isCardio ? { prevSets: [], suggestedStartWeight: '', progressionHint: '', isProgressionUp: false } : computeSmartProgression(item.id);
            const prevSets = prog.prevSets;

            if (swapTargetExUid) {
              const target = activeWorkout.exercises.find((e) => e.uid === swapTargetExUid);
              if (target) {
                target.exerciseId = item.id;
                target.name = item.name;
                target.progressionHint = prog.progressionHint;
                target.isProgressionUp = prog.isProgressionUp;
                target.sets.forEach((s, i) => {
                  const prev = prevSets[i];
                  if (i === 0 && !s.done && !s.weightKg) s.weightKg = prog.suggestedStartWeight;
                  s.prevLabel = prev ? `${prev.weightKg}kg × ${prev.reps}` : '—';
                  s.prevWeight = prev ? prev.weightKg : null;
                  s.prevReps = prev ? prev.reps : null;
                });
                // Also persist the swap in the active routine day so future sessions remember her preference!
                const routine = getActiveRoutine();
                const day = routine && routine.days.find((d) => d.id === activeWorkout.dayId);
                const idx = activeWorkout.exercises.findIndex((e) => e.uid === swapTargetExUid);
                if (day && day.exercises[idx]) {
                  day.exercises[idx].exerciseId = item.id;
                  day.exercises[idx].name = item.name;
                  saveLocalState();
                }
                showToast(`🔄 Cambiado a ${item.name}`);
              }
            } else {
              const sets = [];
              for (let i = 0; i < (isCardio ? 1 : 3); i++) {
                const prev = prevSets[i];
                sets.push({
                  id: uid('set'),
                  weightKg: i === 0 ? prog.suggestedStartWeight : '',
                  reps: prev ? String(prev.reps) : '10',
                  prevLabel: prev ? `${prev.weightKg}kg × ${prev.reps}` : '—',
                  prevWeight: prev ? prev.weightKg : null,
                  prevReps: prev ? prev.reps : null,
                  done: false,
                  isPR: false
                });
              }
              const cardioMins = Number(item.id) === 127 ? 5 : 15;
              activeWorkout.exercises.push({
                uid: uid('ex'),
                exerciseId: item.id,
                name: item.name,
                targetReps: isCardio ? `${cardioMins} min` : '10-12',
                restSeconds: isCardio ? 0 : 75,
                supersetGroup: '',
                progressionHint: prog.progressionHint,
                isProgressionUp: prog.isProgressionUp,
                isCardio,
                cardioMinutes: cardioMins,
                cardioRemainingSec: cardioMins * 60,
                cardioRunning: false,
                cardioDone: false,
                sets
              });
              showToast(`Añadido: ${item.name}`);
            }

            saveActiveWorkoutLocal();
            document.getElementById('addExerciseDialog').close();
            renderActiveWorkout();
          }
        }, [
          el('div', { class: 'ex-thumb-btn', style: 'pointer-events:none;width:44px;height:44px;' }, [
            el('img', { src: `./gifs/ex_${item.id}.gif`, alt: '', class: 'ex-thumb-img', loading: 'lazy' })
          ]),
          el('div', { class: 'ex-row-info' }, [
            el('div', { class: 'ex-row-name', text: item.name }),
            el('div', { class: 'ex-row-group', text: item.muscleGroup })
          ])
        ])
      );
    }
  }

  async function finishWorkoutFlow() {
    if (!activeWorkout) return;
    const done = countCompletedSets(activeWorkout);
    const ok = await showConfirm({
      title: '¿Finalizar entrenamiento?',
      message: done === 0
        ? 'No has marcado ninguna serie todavía. ¿Quieres guardarlo igualmente?'
        : `Has completado ${done} series con un volumen total de ${formatVolume(computeWorkoutVolume(activeWorkout))}.`,
      okText: 'Guardar sesión'
    });
    if (!ok) return;

    const durationSec = Math.max(60, Math.floor((Date.now() - activeWorkout.startedAt) / 1000));
    const log = {
      id: activeWorkout.id,
      routineName: activeWorkout.routineName,
      dayId: activeWorkout.dayId,
      dayTitle: activeWorkout.dayTitle,
      optional: activeWorkout.optional,
      startedAt: new Date(activeWorkout.startedAt).toISOString(),
      finishedAt: new Date().toISOString(),
      durationSec,
      volumeKg: computeWorkoutVolume(activeWorkout),
      completedSets: done,
      exercises: activeWorkout.exercises.map((ex) => ({
        exerciseId: ex.exerciseId,
        name: ex.name,
        isCardio: ex.isCardio,
        cardioDone: ex.cardioDone,
        cardioMinutes: ex.cardioMinutes,
        sets: ex.sets.filter((s) => s.done).map((s) => ({
          weightKg: parseFloat(s.weightKg) || 0,
          reps: parseInt(s.reps, 10) || 0,
          done: true
        }))
      })).filter((ex) => (ex.isCardio ? ex.cardioDone : ex.sets.length > 0))
    };

    appState.workouts.unshift(log);
    if (!activeWorkout.optional) {
      const routine = getActiveRoutine();
      const maxTotal = routine ? (routine.cycleTotal || 18) : 18;
      appState.cycleCompleted = Math.min(maxTotal, (appState.cycleCompleted || 0) + 1);
    }

    stopAllWorkoutTimers();
    activeWorkout = null;
    saveActiveWorkoutLocal();
    saveLocalState();

    document.getElementById('activeWorkoutView').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    updateTopBar();
    switchTab('history');
    playChimeDone();
    showToast('🎉 ¡Sesión guardada en tu teléfono!');

    if (appState.autoCloudBackupPrompt) {
      const saveCloud = await showConfirm({
        title: '☁️ Guardar copia en Google Drive / iCloud',
        message: '¿Quieres enviar ahora la copia actualizada de tus entrenamientos a Google Drive o Archivos?',
        okText: 'Guardar en Drive / iCloud'
      });
      if (saveCloud) shareOrExportBackupJson();
    }
  }

  async function discardWorkoutFlow() {
    const ok = await showConfirm({
      title: '¿Descartar entrenamiento?',
      message: 'Se perderán las series marcadas de esta sesión actual.',
      okText: 'Descartar',
      danger: true
    });
    if (!ok) return;
    stopAllWorkoutTimers();
    activeWorkout = null;
    saveActiveWorkoutLocal();
    document.getElementById('activeWorkoutView').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    renderTrainTab();
    showToast('Sesión descartada');
  }

  // ================= TAB 2: HISTORIAL, GRÁFICAS Y PR (v1.1.0) =================
  function computePRsFromWorkouts(workoutsList) {
    const prs = new Map();
    for (const wk of (workoutsList || [])) {
      for (const ex of (wk.exercises || [])) {
        if (ex.isCardio) continue;
        for (const s of (ex.sets || [])) {
          if (!s.done) continue;
          const w = parseFloat(s.weightKg);
          const r = parseInt(s.reps, 10) || 0;
          if (!Number.isFinite(w) || w <= 0) continue;
          const existing = prs.get(ex.exerciseId);
          if (!existing || w > existing.weightKg || (w === existing.weightKg && r > existing.reps)) {
            prs.set(ex.exerciseId, {
              exerciseId: ex.exerciseId,
              name: ex.name,
              weightKg: w,
              reps: r,
              date: wk.finishedAt
            });
          }
        }
      }
    }
    return prs;
  }

  function svgEl(tag, attrs = {}, children = []) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined) continue;
      node.setAttribute(k, String(v));
    }
    for (const c of (Array.isArray(children) ? children : [children])) {
      if (c) node.appendChild(c);
    }
    return node;
  }

  function buildEvolutionSvgChart(points, strokeColor, ariaLabel, emptyText) {
    if (!points.length) {
      return el('div', {
        class: 'chart-stage',
        style: 'text-align:center;padding:28px 14px;color:var(--text-muted);font-size:13px;',
        text: emptyText
      });
    }
    const visible = points.slice(-12);
    const maxVal = Math.max(...visible.map((p) => p.value));
    const minVal = Math.min(...visible.map((p) => p.value));
    const yTop = Math.max(10, maxVal * 1.15);
    const yBottom = (visible.length === 1 || maxVal === minVal) ? 0 : Math.max(0, minVal * 0.85);
    const ySpan = Math.max(1, yTop - yBottom);

    const W = 320;
    const H = 140;
    const padX = 18;
    const padY = 14;
    const innerW = W - padX * 2;
    const innerH = H - padY * 2;

    const coords = visible.map((pt, i) => {
      const x = visible.length === 1 ? W / 2 : padX + (i / (visible.length - 1)) * innerW;
      const norm = Math.min(0.95, Math.max(0.08, (pt.value - yBottom) / ySpan));
      const y = padY + innerH - norm * innerH;
      return { x, y, pt };
    });

    const gradId = uid('grad');
    const defs = svgEl('defs', {}, [
      svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' }, [
        svgEl('stop', { offset: '0%', 'stop-color': strokeColor, 'stop-opacity': '0.35' }),
        svgEl('stop', { offset: '100%', 'stop-color': strokeColor, 'stop-opacity': '0' })
      ])
    ]);

    const svgChildren = [defs];

    // 3 dashed gridlines
    for (let s = 0; s <= 2; s++) {
      const gy = padY + (innerH * s) / 2;
      svgChildren.push(
        svgEl('line', {
          x1: padX,
          y1: gy,
          x2: W - padX,
          y2: gy,
          stroke: 'rgba(255,255,255,0.1)',
          'stroke-width': '1',
          'stroke-dasharray': '4 4'
        })
      );
    }

    if (coords.length >= 2) {
      const lineD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
      const areaD = `M ${coords[0].x.toFixed(1)} ${H - padY} ` +
        coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
        ` L ${coords[coords.length - 1].x.toFixed(1)} ${H - padY} Z`;
      svgChildren.push(svgEl('path', { d: areaD, fill: `url(#${gradId})` }));
      svgChildren.push(
        svgEl('path', {
          d: lineD,
          fill: 'none',
          stroke: strokeColor,
          'stroke-width': '3',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        })
      );
    } else {
      svgChildren.push(
        svgEl('line', {
          x1: padX,
          y1: coords[0].y.toFixed(1),
          x2: W - padX,
          y2: coords[0].y.toFixed(1),
          stroke: strokeColor,
          'stroke-opacity': '0.35',
          'stroke-width': '2',
          'stroke-dasharray': '5 5'
        })
      );
    }

    coords.forEach((c, idx) => {
      const isLast = idx === coords.length - 1;
      svgChildren.push(svgEl('circle', { cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: isLast ? 8 : 5, fill: strokeColor, 'fill-opacity': '0.25' }));
      svgChildren.push(svgEl('circle', { cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: isLast ? 4.5 : 3.2, fill: strokeColor }));
      svgChildren.push(svgEl('circle', { cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: isLast ? 2 : 1.3, fill: '#171A21' }));
    });

    const svg = svgEl('svg', {
      class: 'chart-svg',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-label': ariaLabel
    }, svgChildren);

    const wrap = el('div', { class: 'chart-stage' }, [
      el('div', { style: 'display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);margin-bottom:4px;padding:0 4px;' }, [
        el('span', { text: `Máx: ${visible.reduce((a, b) => (b.value > a.value ? b : a), visible[0]).valueLabel}` }),
        el('span', { style: `font-weight:800;color:${strokeColor};`, text: `Último: ${visible[visible.length - 1].valueLabel}` })
      ]),
      svg
    ]);

    const axisPts = visible.length <= 4
      ? visible
      : [visible[0], visible[Math.floor(visible.length / 3)], visible[Math.floor((visible.length * 2) / 3)], visible[visible.length - 1]];
    wrap.appendChild(
      el('div', {
        class: 'chart-axis-row',
        style: visible.length === 1 ? 'justify-content:center;' : ''
      }, axisPts.map((p) => el('span', { text: `${p.dateLabel} (${p.valueLabel})` })))
    );

    return wrap;
  }

  function renderHistoryTab() {
    const root = document.getElementById('tabHistory');
    clearNode(root);

    const allWorkouts = appState.workouts || [];
    const routine = getActiveRoutine();
    const cycleCap = routine ? (routine.cycleTotal || 18) : 18;
    const now = new Date();

    const scopedWorkouts = allWorkouts.filter((w, idx) => {
      if (historyScope === 'all') return true;
      if (historyScope === 'cycle') return idx < cycleCap;
      if (historyScope === 'month') {
        const d = new Date(w.finishedAt || w.startedAt || 0);
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      }
      return true;
    });

    const sessionVol = (w) => {
      const recalc = computeWorkoutVolume(w);
      return recalc > 0 ? recalc : (w.volumeKg || 0);
    };
    const totalVol = scopedWorkouts.reduce((sum, w) => sum + sessionVol(w), 0);
    const totalSec = scopedWorkouts.reduce((sum, w) => sum + (w.durationSec || 60), 0);

    // Selector superior de periodo: Este ciclo | Este mes | Total
    const scopes = [
      ['cycle', 'Este ciclo'],
      ['month', 'Este mes'],
      ['all', 'Total']
    ];
    root.appendChild(
      el('div', { class: 'scope-bar', role: 'group', 'aria-label': 'Periodo del historial' }, scopes.map(([key, label]) =>
        el('button', {
          type: 'button',
          class: 'scope-btn',
          'aria-pressed': historyScope === key ? 'true' : 'false',
          text: label,
          onClick: () => {
            historyScope = key;
            expandedHistoryIds = new Set();
            lastAutoExpandedId = null;
            renderHistoryTab();
          }
        })
      ))
    );

    root.appendChild(
      el('div', { class: 'stats-grid' }, [
        el('div', { class: 'stat-box' }, [
          el('div', { class: 'stat-value', text: String(scopedWorkouts.length) }),
          el('div', { class: 'stat-label', text: 'Sesiones' })
        ]),
        el('div', { class: 'stat-box' }, [
          el('div', { class: 'stat-value', text: scopedWorkouts.length ? formatDurationHm(totalSec) : '0m' }),
          el('div', { class: 'stat-label', text: 'Tiempo' })
        ]),
        el('div', { class: 'stat-box' }, [
          el('div', { class: 'stat-value', text: formatVolume(totalVol) }),
          el('div', { class: 'stat-label', text: 'Volumen' })
        ])
      ])
    );

    root.appendChild(
      el('div', { class: 'segmented three-col' }, [
        el('button', {
          type: 'button',
          class: `seg-btn ${historySubTab === 'sessions' ? 'active' : ''}`,
          text: `Sesiones (${scopedWorkouts.length})`,
          onClick: () => { historySubTab = 'sessions'; renderHistoryTab(); }
        }),
        el('button', {
          type: 'button',
          class: `seg-btn ${historySubTab === 'charts' ? 'active' : ''}`,
          text: '📊 Gráficas',
          onClick: () => { historySubTab = 'charts'; renderHistoryTab(); }
        }),
        el('button', {
          type: 'button',
          class: `seg-btn ${historySubTab === 'prs' ? 'active' : ''}`,
          text: '🏆 Récords',
          onClick: () => { historySubTab = 'prs'; renderHistoryTab(); }
        })
      ])
    );

    if (historySubTab === 'sessions') {
      if (!scopedWorkouts.length) {
        root.appendChild(
          el('div', { class: 'empty-state' }, [
            el('div', { class: 'empty-icon', text: '🏁' }),
            el('h3', { class: 'empty-title', text: allWorkouts.length ? 'Sin sesiones en este periodo' : 'Tu historial empieza desde cero' }),
            el('p', { class: 'empty-text', text: allWorkouts.length ? 'Cambia el filtro superior a «Total» para ver todas tus sesiones.' : 'Cuando completes tu primera sesión verás aquí tus fechas, duración, volumen y progresión de kilos.' }),
            !allWorkouts.length
              ? el('button', {
                type: 'button',
                class: 'btn btn-primary',
                style: 'margin-top:14px;',
                text: 'Ir a Entrenar',
                onClick: () => switchTab('train')
              })
              : null
          ])
        );
      } else {
        // Desplegar SOLO la última sesión por defecto
        const latestId = scopedWorkouts[0].id;
        if (lastAutoExpandedId !== latestId) {
          expandedHistoryIds = new Set([latestId]);
          lastAutoExpandedId = latestId;
        }

        // Agrupar por Mes y Semana manteniendo orden descendente
        const groups = new Map();
        const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
        for (const wk of scopedWorkouts) {
          const d = new Date(wk.finishedAt || wk.startedAt || Date.now());
          const weekNum = getIsoWeekNumber(d);
          const key = `${d.getFullYear()}-${d.getMonth()}-${weekNum}`;
          if (!groups.has(key)) {
            const mName = monthFmt.format(d);
            groups.set(key, {
              title: `${mName.charAt(0).toUpperCase() + mName.slice(1)} • Semana ${weekNum}`,
              items: [],
              vol: 0
            });
          }
          const g = groups.get(key);
          g.items.push(wk);
          g.vol += sessionVol(wk);
        }

        for (const g of groups.values()) {
          root.appendChild(
            el('div', { class: 'period-group-head' }, [
              el('span', { text: g.title }),
              el('span', { class: 'period-group-vol', text: `${g.items.length} ${g.items.length === 1 ? 'sesión' : 'sesiones'} • ${formatVolume(g.vol)}` })
            ])
          );

          for (const wk of g.items) {
            const isExpanded = expandedHistoryIds.has(wk.id);
            const isLatest = wk.id === latestId;
            const vol = sessionVol(wk);
            const durText = formatDurationHm(wk.durationSec || 60);
            const shortDay = (wk.dayTitle || 'Sesión').split(/[—:]/)[0].trim();

            const card = el('article', { class: `session-card ${isLatest && isExpanded ? 'is-latest' : ''}` });
            const delIconBtn = el('button', {
              type: 'button',
              class: 'session-del-btn',
              'aria-label': `Eliminar sesión ${wk.dayTitle}`,
              title: 'Eliminar sesión',
              text: '🗑️',
              onClick: (ev) => {
                ev.stopPropagation();
                deleteHistoryWorkout(wk);
              }
            });
            const toggleBtn = el('button', {
              type: 'button',
              class: 'session-toggle-btn',
              'aria-expanded': isExpanded ? 'true' : 'false',
              onClick: () => {
                if (expandedHistoryIds.has(wk.id)) expandedHistoryIds.delete(wk.id);
                else expandedHistoryIds.add(wk.id);
                renderHistoryTab();
              }
            }, isExpanded
              ? [
                el('div', { style: 'min-inline-size:0;flex:1;' }, [
                  el('div', { style: 'font-weight:800;font-size:15px;', text: wk.dayTitle }),
                  el('div', { style: 'font-size:12px;color:var(--text-muted);margin-top:2px;', text: `${formatDateShort(wk.finishedAt)} • ⏱️ ${durText}` })
                ]),
                el('div', { style: 'display:flex;align-items:center;gap:6px;flex-shrink:0;' }, [
                  el('span', { class: 'badge badge-green', text: isLatest ? `★ ${formatVolume(vol)}` : formatVolume(vol) }),
                  el('span', { 'aria-hidden': 'true', style: 'color:var(--text-muted);font-size:14px;', text: '▲' })
                ])
              ]
              : [
                el('span', { class: 'session-compact-date', text: formatDateCompact(wk.finishedAt) }),
                el('span', { class: 'session-compact-day', text: shortDay }),
                el('span', { class: 'session-compact-meta' }, [
                  el('span', { text: `⏱️ ${durText}` }),
                  vol > 0 ? el('span', { style: 'color:#34D399;font-weight:800;', text: formatVolume(vol) }) : null,
                  el('span', { 'aria-hidden': 'true', text: '▼' })
                ])
              ]
            );
            if (!isExpanded) {
              // Botón eliminar a la izquierda del todo (lejos de la flecha desplegable ▼)
              card.appendChild(el('div', { class: 'session-card-head-row' }, [delIconBtn, toggleBtn]));
            } else {
              card.appendChild(toggleBtn);
            }

            if (isExpanded) {
              const body = el('div', { class: 'session-detail-body' });
              const exList = el('div', { style: 'display:flex;flex-direction:column;gap:6px;margin-top:10px;' });
              for (const ex of (wk.exercises || [])) {
                const isBwEx = !ex.isCardio && isBodyweightNoWeight(ex.exerciseId, ex.name);
                const isPlankEx = !ex.isCardio && isPlankExercise(ex.exerciseId, ex.name);
                const isUnilateral = !ex.isCardio && !isBwEx && isUnilateralPerSide(ex.exerciseId, ex.name);
                const isBilateral = !ex.isCardio && !isBwEx && !isUnilateral && volumeMultiplier(ex.exerciseId, ex.name) > 1;
                const unit = isUnilateral ? 'kg/lado' : (isBilateral ? 'kg/m' : 'kg');
                const summary = ex.isCardio
                  ? `${ex.cardioMinutes || 5} min ✓`
                  : (isBwEx
                    ? ex.sets.map((s) => (isPlankEx ? `${s.reps}s` : `${s.reps} reps`)).join(' · ')
                    : ex.sets.map((s) => `${s.weightKg}${unit}×${s.reps}`).join(' · '));
                exList.appendChild(
                  el('div', { style: 'font-size:13px;display:flex;justify-content:space-between;gap:8px;' }, [
                    el('span', { style: 'color:var(--text);font-weight:600;', text: ex.name }),
                    el('span', { style: 'color:var(--text-muted);text-align:right;', text: summary })
                  ])
                );
              }
              body.appendChild(exList);
              body.appendChild(
                el('div', { class: 'session-del-footer' }, [
                  el('button', {
                    type: 'button',
                    class: 'btn btn-danger btn-sm',
                    text: '🗑️ Eliminar sesión',
                    onClick: () => deleteHistoryWorkout(wk)
                  })
                ])
              );
              card.appendChild(body);
            }
            root.appendChild(card);
          }
        }
      }
    } else if (historySubTab === 'charts') {
      if (!scopedWorkouts.length) {
        root.appendChild(
          el('div', { class: 'empty-state' }, [
            el('div', { class: 'empty-icon', text: '📊' }),
            el('h3', { class: 'empty-title', text: 'Sin datos para graficar' }),
            el('p', { class: 'empty-text', text: 'Completa tus entrenamientos y verás aquí la evolución de tu volumen y tus kilos en cada ejercicio.' })
          ])
        );
      } else {
        const asc = [...scopedWorkouts].reverse();

        // 1. Gráfica de Volumen por Sesión
        const volPoints = asc
          .map((w) => {
            const v = sessionVol(w);
            return v > 0 ? { dateLabel: formatDateCompact(w.finishedAt), value: v, valueLabel: formatVolume(v) } : null;
          })
          .filter(Boolean);

        const volCard = el('article', { class: 'chart-card' });
        const avgVol = volPoints.length ? volPoints.reduce((s, p) => s + p.value, 0) / volPoints.length : 0;
        volCard.appendChild(
          el('div', { class: 'chart-head' }, [
            el('div', {}, [
              el('div', { style: 'font-weight:800;font-size:15px;', text: '📈 Evolución de Volumen' }),
              el('div', { style: 'font-size:12px;color:var(--text-muted);', text: 'Carga total por sesión (×2 en mancuernas)' })
            ]),
            volPoints.length ? el('span', { class: 'badge badge-green', text: `Media: ${formatVolume(avgVol)}` }) : null
          ])
        );
        volCard.appendChild(
          buildEvolutionSvgChart(
            volPoints,
            '#10B981',
            'Gráfica de evolución de volumen total por sesión',
            'Anota pesos en tus series para ver tu curva de volumen.'
          )
        );
        root.appendChild(volCard);

        // 2. Gráfica de Peso Máximo (kg) por Ejercicio
        const exCounts = new Map();
        const exNames = new Map();
        for (const w of asc) {
          const seenInWk = new Set();
          for (const ex of (w.exercises || [])) {
            if (ex.isCardio) continue;
            const hasWeight = (ex.sets || []).some((s) => s.done && parseFloat(s.weightKg) > 0);
            if (!hasWeight) continue;
            const id = Number(ex.exerciseId);
            exNames.set(id, ex.name);
            if (!seenInWk.has(id)) {
              seenInWk.add(id);
              exCounts.set(id, (exCounts.get(id) || 0) + 1);
            }
          }
        }

        const trackedEx = Array.from(exCounts.entries())
          .sort((a, b) => b[1] - a[1] || String(exNames.get(a[0])).localeCompare(String(exNames.get(b[0]))))
          .map(([id]) => ({ id, name: exNames.get(id) }));

        if (!selectedChartExerciseId || !trackedEx.some((e) => e.id === selectedChartExerciseId)) {
          selectedChartExerciseId = trackedEx.length ? trackedEx[0].id : null;
        }

        const exCard = el('article', { class: 'chart-card' });
        const selectedExObj = trackedEx.find((e) => e.id === selectedChartExerciseId);
        const isSelBilateral = selectedExObj && volumeMultiplier(selectedExObj.id, selectedExObj.name) > 1;

        const exPoints = [];
        if (selectedChartExerciseId) {
          for (const w of asc) {
            const match = (w.exercises || []).find((e) => !e.isCardio && Number(e.exerciseId) === selectedChartExerciseId);
            if (!match) continue;
            const validSets = (match.sets || []).filter((s) => s.done && parseFloat(s.weightKg) > 0);
            if (!validSets.length) continue;
            const best = validSets.reduce((a, b) => (parseFloat(b.weightKg) > parseFloat(a.weightKg) ? b : a), validSets[0]);
            const bw = parseFloat(best.weightKg);
            exPoints.push({
              dateLabel: formatDateCompact(w.finishedAt),
              value: bw,
              valueLabel: `${formatKgVal(bw)} kg`,
              subtitle: `${validSets.length} series • Mejor: ${formatKgVal(bw)} kg × ${best.reps}`
            });
          }
        }

        let deltaBadge = null;
        if (exPoints.length >= 2) {
          const delta = exPoints[exPoints.length - 1].value - exPoints[0].value;
          const sign = delta >= 0 ? '+' : '';
          deltaBadge = el('span', {
            class: `badge ${delta >= 0 ? 'badge-green' : 'badge-amber'}`,
            text: `${sign}${formatKgVal(delta)} kg`
          });
        }

        exCard.appendChild(
          el('div', { class: 'chart-head' }, [
            el('div', {}, [
              el('div', { style: 'font-weight:800;font-size:15px;', text: '🏋️ Evolución de Kilos por Ejercicio' }),
              el('div', { style: 'font-size:12px;color:var(--text-muted);', text: isSelBilateral ? 'Peso máximo por mancuerna en cada sesión' : 'Peso máximo levantado en cada sesión' })
            ]),
            deltaBadge
          ])
        );

        if (trackedEx.length) {
          const chips = el('div', { class: 'program-chips', style: 'margin-bottom:6px;' });
          for (const item of trackedEx) {
            const active = item.id === selectedChartExerciseId;
            chips.appendChild(
              el('button', {
                type: 'button',
                class: `chip ${active ? 'active' : ''}`,
                'aria-pressed': active ? 'true' : 'false',
                text: item.name.split('(')[0].trim(),
                onClick: () => {
                  selectedChartExerciseId = item.id;
                  renderHistoryTab();
                }
              })
            );
          }
          exCard.appendChild(chips);
        }

        exCard.appendChild(
          buildEvolutionSvgChart(
            exPoints,
            '#2F80ED',
            `Gráfica de evolución de peso en ${selectedExObj ? selectedExObj.name : 'ejercicio'}`,
            'Anota pesos en tus ejercicios para ver su progresión.'
          )
        );

        if (exPoints.length) {
          const rows = el('div', { style: 'margin-top:8px;display:flex;flex-direction:column;gap:5px;' });
          for (const pt of [...exPoints].reverse().slice(0, 5)) {
            rows.appendChild(
              el('div', { style: 'display:flex;justify-content:space-between;font-size:12px;' }, [
                el('span', { style: 'color:var(--text-muted);font-weight:700;', text: pt.dateLabel }),
                el('span', { style: 'color:var(--text);font-weight:600;', text: pt.subtitle })
              ])
            );
          }
          exCard.appendChild(rows);
        }
        root.appendChild(exCard);
      }
    } else {
      const prs = Array.from(computePRsFromWorkouts(scopedWorkouts).values()).sort((a, b) => b.weightKg - a.weightKg);
      if (!prs.length) {
        root.appendChild(
          el('div', { class: 'empty-state' }, [
            el('div', { class: 'empty-icon', text: '🏆' }),
            el('h3', { class: 'empty-title', text: 'Sin récords en este periodo' }),
            el('p', { class: 'empty-text', text: 'Anota tus kilos en cada sesión y PulseFit guardará tu mejor marca por ejercicio.' })
          ])
        );
      } else {
        for (const pr of prs) {
          const isBilateral = volumeMultiplier(pr.exerciseId, pr.name) > 1;
          const est1Rm = pr.reps > 1 ? Math.round(pr.weightKg * (1 + pr.reps / 30)) : Math.round(pr.weightKg);
          root.appendChild(
            el('div', { class: 'card', style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;' }, [
              el('div', {}, [
                el('div', { style: 'font-weight:800;font-size:14px;', text: pr.name }),
                el('div', {
                  style: 'font-size:12px;color:var(--text-muted);',
                  text: `${formatDateCompact(pr.date)} • máx. est. 1 rep: ${est1Rm} kg${isBilateral ? ' (por mancuerna)' : ''}`
                })
              ]),
              el('span', { class: 'badge badge-amber', text: `🏆 ${formatKgVal(pr.weightKg)} kg × ${pr.reps}` })
            ])
          );
        }
      }
    }

    root.appendChild(
      el('div', { style: 'margin-top:16px;' }, [
        el('button', {
          type: 'button',
          class: 'btn btn-ghost btn-full',
          text: '🔄 Reiniciar contador del ciclo a Sesión 1',
          onClick: async () => {
            const ok = await showConfirm({
              title: 'Reiniciar ciclo a Sesión 1',
              message: 'Volverás a la Sesión 1 manteniendo intacto tu historial y tus récords PR.',
              okText: 'Reiniciar ciclo'
            });
            if (!ok) return;
            appState.cycleCompleted = 0;
            saveLocalState();
            updateTopBar();
            showToast('Ciclo reiniciado a Sesión 1');
          }
        })
      ])
    );
  }

  // ================= TAB 3: EJERCICIOS (137 CON GIF 3D) =================
  function renderExercisesTab() {
    const root = document.getElementById('tabExercises');
    clearNode(root);

    root.appendChild(
      el('input', {
        type: 'search',
        class: 'search-input',
        placeholder: `Buscar entre ${EXERCISES.length} ejercicios...`,
        value: exerciseSearchQuery,
        onInput: (e) => {
          exerciseSearchQuery = e.target.value;
          renderExerciseResults();
        }
      })
    );

    const filters = ['Todos', 'Glúteo', 'Pierna', 'Pecho', 'Espalda', 'Hombro', 'Bíceps', 'Tríceps', 'Core', 'Cardio', 'TRX', 'Movilidad'];
    const chipBar = el('div', { class: 'program-chips', style: 'margin-top:10px;' });
    for (const f of filters) {
      chipBar.appendChild(
        el('button', {
          type: 'button',
          class: `chip ${exerciseFilterGroup === f ? 'active' : ''}`,
          text: f,
          onClick: () => {
            exerciseFilterGroup = f;
            renderExercisesTab();
          }
        })
      );
    }
    root.appendChild(chipBar);
    root.appendChild(el('div', { id: 'exerciseResultsList', class: 'ex-list' }));
    renderExerciseResults();
  }

  function renderExerciseResults() {
    const list = document.getElementById('exerciseResultsList');
    if (!list) return;
    clearNode(list);

    const q = exerciseSearchQuery.trim().toLowerCase();
    const g = exerciseFilterGroup.toLowerCase();
    const filtered = EXERCISES.filter((item) => {
      const hay = `${item.name} ${item.muscleGroup}`.toLowerCase();
      return (!q || hay.includes(q)) && (g === 'todos' || hay.includes(g));
    });

    if (!filtered.length) {
      list.appendChild(el('div', { class: 'empty-state' }, [el('p', { class: 'empty-text', text: 'No hay ejercicios con ese filtro.' })]));
      return;
    }

    for (const item of filtered) {
      list.appendChild(
        el('button', {
          type: 'button',
          class: 'ex-row',
          onClick: () => openExerciseModal(item.id, item.name)
        }, [
          el('div', { class: 'ex-thumb-btn', style: 'pointer-events:none;' }, [
            el('img', { src: item.gifPath, alt: '', class: 'ex-thumb-img', loading: 'lazy' })
          ]),
          el('div', { class: 'ex-row-info' }, [
            el('div', { class: 'ex-row-name', text: item.name }),
            el('div', { class: 'ex-row-group', text: item.muscleGroup })
          ]),
          el('span', { style: 'color:var(--text-dim);font-size:18px;', text: '›' })
        ])
      );
    }
  }

  // ================= TAB 4: PERFIL, REGENERADOR, SALUD Y OFFLINE =================
  function renderProfileTab() {
    const root = document.getElementById('tabProfile');
    clearNode(root);
    const prof = appState.profile || {};
    const selectedFocus = new Set(prof.focus || []);
    const selectedCare = new Set(prof.care || []);

    // 1. Perfil y Regenerar Plan Personalizado
    const focusOptions = [
      ['gluteos', '🍑 Glúteos'],
      ['piernas', '🦵 Piernas'],
      ['espalda', '🧘 Espalda'],
      ['core', '🔥 Core'],
      ['brazos', '💪 Brazos']
    ];
    const careOptions = [
      ['rodillas', 'Rodillas'],
      ['lumbar', 'Lumbar'],
      ['hombros', 'Hombros'],
      ['munecas', 'Muñecas']
    ];

    const focusWrap = el('div', { class: 'multi-chips' });
    for (const [val, label] of focusOptions) {
      const b = el('button', {
        type: 'button',
        class: `toggle-chip ${selectedFocus.has(val) ? 'selected' : ''}`,
        text: label,
        onClick: () => {
          if (selectedFocus.has(val)) selectedFocus.delete(val);
          else selectedFocus.add(val);
          b.classList.toggle('selected', selectedFocus.has(val));
        }
      });
      focusWrap.appendChild(b);
    }

    const careWrap = el('div', { class: 'multi-chips' });
    for (const [val, label] of careOptions) {
      const b = el('button', {
        type: 'button',
        class: `toggle-chip care-chip ${selectedCare.has(val) ? 'selected' : ''}`,
        text: label,
        onClick: () => {
          if (selectedCare.has(val)) selectedCare.delete(val);
          else selectedCare.add(val);
          b.classList.toggle('selected', selectedCare.has(val));
        }
      });
      careWrap.appendChild(b);
    }

    const profileForm = el('form', {
      class: 'card',
      onSubmit: (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        appState.profile = {
          name: String(fd.get('name') || '').trim() || 'Atleta',
          goal: String(fd.get('goal') || 'tonificar'),
          equipment: String(fd.get('equipment') || 'gym'),
          experience: String(fd.get('experience') || 'Principiante'),
          daysPerWeek: Number(fd.get('daysPerWeek')) || 3,
          durationMin: Number(fd.get('durationMin')) || 50,
          focus: Array.from(selectedFocus),
          care: Array.from(selectedCare)
        };
        const newPlan = generatePersonalizedPlan(appState.profile);
        appState.routines.unshift(newPlan);
        // Keep last 5 plans tidy
        appState.routines = appState.routines.slice(0, 5);
        appState.activeRoutineId = newPlan.id;
        appState.cycleCompleted = 0;
        saveLocalState();
        updateTopBar();
        showToast('✨ Nuevo plan personalizado creado');
        switchTab('train');
      }
    }, [
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;' }, [
        el('h3', { style: 'margin:0;font-size:16px;font-weight:800;', text: '✨ Tu Perfil y Plan a Medida' }),
        el('span', { class: 'badge badge-green', text: '🔒 Local' })
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 'profName', text: 'Nombre' }),
        el('input', { id: 'profName', name: 'name', type: 'text', value: prof.name || '', required: true })
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 'profGoal', text: 'Objetivo principal' }),
        el('select', { id: 'profGoal', name: 'goal' }, Object.entries(GOAL_LABELS).map(([k, v]) =>
          el('option', { value: k, text: v, selected: prof.goal === k })
        ))
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 'profEquip', text: 'Dónde entrenas' }),
        el('select', { id: 'profEquip', name: 'equipment' }, Object.entries(EQUIP_LABELS).map(([k, v]) =>
          el('option', { value: k, text: v, selected: prof.equipment === k })
        ))
      ]),
      el('div', { class: 'field-row three-col' }, [
        el('div', { class: 'field' }, [
          el('label', { for: 'profExp', text: 'Nivel' }),
          el('select', { id: 'profExp', name: 'experience' }, ['Principiante', 'Intermedio', 'Avanzado'].map((o) =>
            el('option', { value: o, text: o, selected: prof.experience === o })
          ))
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'profDays', text: 'Días' }),
          el('select', { id: 'profDays', name: 'daysPerWeek' }, [2, 3, 4].map((d) =>
            el('option', { value: d, text: `${d} días`, selected: Number(prof.daysPerWeek) === d })
          ))
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'profDur', text: 'Tiempo' }),
          el('select', { id: 'profDur', name: 'durationMin' }, [35, 50, 65].map((m) =>
            el('option', { value: m, text: `${m} min`, selected: Number(prof.durationMin) === m })
          ))
        ])
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Zonas prioritarias' }),
        focusWrap
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Zonas a cuidar' }),
        careWrap
      ]),
      el('button', { type: 'submit', class: 'btn btn-primary btn-full', text: '✨ Guardar y regenerar mi plan' })
    ]);
    root.appendChild(profileForm);

    // 2. Salud y Medidas
    const healthCard = el('div', { class: 'card' });
    healthCard.appendChild(el('h3', { style: 'margin:0 0 10px;font-size:16px;font-weight:800;', text: '⚖️ Salud y Medidas' }));
    healthCard.appendChild(
      el('form', {
        onSubmit: (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const w = parseFloat(fd.get('weightKg'));
          const h = parseFloat(fd.get('heightCm'));
          const waist = parseFloat(fd.get('waistCm'));
          const hip = parseFloat(fd.get('hipCm'));
          if (!Number.isFinite(w) && !Number.isFinite(waist) && !Number.isFinite(hip)) {
            showToast('Introduce al menos un dato');
            return;
          }
          appState.healthMetrics.unshift({
            id: uid('hm'),
            date: new Date().toISOString(),
            weightKg: Number.isFinite(w) ? w : null,
            heightCm: Number.isFinite(h) ? h : null,
            waistCm: Number.isFinite(waist) ? waist : null,
            hipCm: Number.isFinite(hip) ? hip : null
          });
          saveLocalState();
          renderProfileTab();
          showToast('✓ Medición guardada en tu móvil');
        }
      }, [
        el('div', { class: 'field-row' }, [
          el('div', { class: 'field' }, [
            el('label', { for: 'hmWeight', text: 'Peso (kg)' }),
            el('input', { id: 'hmWeight', name: 'weightKg', type: 'number', step: '0.1', inputmode: 'decimal', placeholder: 'Opcional' })
          ]),
          el('div', { class: 'field' }, [
            el('label', { for: 'hmHeight', text: 'Altura (cm)' }),
            el('input', { id: 'hmHeight', name: 'heightCm', type: 'number', step: '1', inputmode: 'numeric', placeholder: 'Opcional' })
          ])
        ]),
        el('div', { class: 'field-row' }, [
          el('div', { class: 'field' }, [
            el('label', { for: 'hmWaist', text: 'Cintura (cm)' }),
            el('input', { id: 'hmWaist', name: 'waistCm', type: 'number', step: '0.5', inputmode: 'decimal', placeholder: 'Opcional' })
          ]),
          el('div', { class: 'field' }, [
            el('label', { for: 'hmHip', text: 'Cadera (cm)' }),
            el('input', { id: 'hmHip', name: 'hipCm', type: 'number', step: '0.5', inputmode: 'decimal', placeholder: 'Opcional' })
          ])
        ]),
        el('button', { type: 'submit', class: 'btn btn-secondary btn-full', text: '+ Añadir medición' })
      ])
    );

    if (appState.healthMetrics && appState.healthMetrics.length > 0) {
      const list = el('div', { style: 'margin-top:12px;' });
      for (const m of appState.healthMetrics.slice(0, 8)) {
        const parts = [];
        if (m.weightKg) parts.push(`${m.weightKg} kg`);
        if (m.weightKg && m.heightCm) {
          parts.push(`IMC ${(m.weightKg / Math.pow(m.heightCm / 100, 2)).toFixed(1)}`);
        }
        if (m.waistCm) parts.push(`Cint. ${m.waistCm}cm`);
        if (m.hipCm) parts.push(`Cad. ${m.hipCm}cm`);
        list.appendChild(
          el('div', { class: 'metric-item' }, [
            el('span', { style: 'font-weight:700;', text: parts.join(' • ') }),
            el('span', { style: 'color:var(--text-muted);font-size:12px;', text: formatDateShort(m.date) })
          ])
        );
      }
      healthCard.appendChild(list);
    } else {
      healthCard.appendChild(el('p', { class: 'muted-note', style: 'margin-top:10px;', text: 'Sin mediciones guardadas aún. Empiezas desde cero.' }));
    }
    root.appendChild(healthCard);

    // 3. Modo Offline Completo (Descargar 137 GIFs)
    const offlineCard = el('div', { class: 'card' });
    offlineCard.appendChild(el('h3', { style: 'margin:0 0 6px;font-size:16px;font-weight:800;', text: '✈️ Modo Sin Cobertura (Gimnasio)' }));
    offlineCard.appendChild(el('p', { class: 'muted-note', style: 'margin-bottom:10px;', text: 'Descarga una vez los 137 GIFs animados en tu iPhone para que funcionen al instante aunque el gimnasio no tenga señal.' }));
    const progressWrap = el('div', { id: 'offlineProgressWrap', class: 'offline-progress-wrap hidden' }, [
      el('div', { class: 'cycle-progress-track' }, [
        el('div', { id: 'offlineProgressBar', class: 'cycle-progress-fill', style: 'width:0%' })
      ]),
      el('div', { id: 'offlineProgressText', class: 'offline-progress-text', text: '0 / 137' })
    ]);
    offlineCard.appendChild(
      el('button', {
        type: 'button',
        id: 'btnDownloadGifs',
        class: 'btn btn-secondary btn-full',
        text: '⬇️ Descargar los 137 GIFs para entrenar offline',
        onClick: () => downloadAllGifsOffline()
      })
    );
    offlineCard.appendChild(progressWrap);
    root.appendChild(offlineCard);

    // 4. Coach IA Opcional (clave Gemini guardada solo en el iPhone)
    const aiCard = el('div', { class: 'card' });
    aiCard.appendChild(el('h3', { style: 'margin:0 0 6px;font-size:16px;font-weight:800;', text: '🤖 Coach IA (Opcional)' }));
    if (!appState.geminiApiKey) {
      aiCard.appendChild(el('p', { class: 'muted-note', style: 'margin-bottom:10px;', text: 'Opcional: si algún día quieres chatear con un Coach IA desde cualquier sitio, pega aquí tu clave gratuita de Google Gemini (solo se guarda en tu iPhone).' }));
      aiCard.appendChild(
        el('form', {
          class: 'chat-input-row',
          onSubmit: (e) => {
            e.preventDefault();
            const v = document.getElementById('geminiKeyInput').value.trim();
            if (v.length < 15) {
              showToast('Introduce una clave Gemini válida');
              return;
            }
            appState.geminiApiKey = v;
            saveLocalState();
            renderProfileTab();
            showToast('✓ Coach IA activado');
          }
        }, [
          el('input', { id: 'geminiKeyInput', type: 'password', placeholder: 'AIzaSy... (opcional)' }),
          el('button', { type: 'submit', class: 'btn btn-primary btn-sm', text: 'Activar' })
        ])
      );
    } else {
      aiCard.appendChild(el('div', { id: 'aiChatBox', class: 'chat-box' }));
      aiCard.appendChild(
        el('form', {
          class: 'chat-input-row',
          onSubmit: (e) => {
            e.preventDefault();
            const inp = document.getElementById('aiChatInput');
            const msg = inp.value.trim();
            if (!msg || aiLoading) return;
            inp.value = '';
            sendDirectGeminiMessage(msg);
          }
        }, [
          el('input', { id: 'aiChatInput', type: 'text', placeholder: 'Pregunta a tu Coach IA...' }),
          el('button', { type: 'submit', class: 'btn btn-primary btn-sm', text: 'Enviar' })
        ])
      );
      aiCard.appendChild(
        el('button', {
          type: 'button',
          class: 'btn-link',
          style: 'font-size:12px;margin-top:6px;',
          text: 'Quitar clave Gemini',
          onClick: () => {
            appState.geminiApiKey = '';
            aiHistory = [];
            saveLocalState();
            renderProfileTab();
          }
        })
      );
      renderAiChatMessages();
    }
    root.appendChild(aiCard);

    // 5. Copias de seguridad e instalación
    const fileInput = el('input', {
      type: 'file',
      accept: 'application/json',
      class: 'hidden',
      onChange: (e) => importBackupJson(e.target.files && e.target.files[0])
    });

    root.appendChild(
      el('div', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px;' }, [
        el('h3', { style: 'margin:0 0 4px;font-size:16px;font-weight:800;', text: '☁️ Copias de Seguridad (Drive / iCloud)' }),
        el('p', {
          class: 'muted-note',
          text: 'Guarda tu copia en Google Drive o iCloud Drive con 1 toque desde la hoja de compartir de iOS.'
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-primary btn-full',
          text: '☁️ Guardar copia en Google Drive / iCloud',
          onClick: () => shareOrExportBackupJson()
        }),
        el('div', { class: 'cloud-toggle-row' }, [
          el('span', { text: 'Recordar subir copia al terminar cada entreno' }),
          el('button', {
            type: 'button',
            class: 'mode-toggle-btn',
            'aria-pressed': appState.autoCloudBackupPrompt ? 'true' : 'false',
            text: appState.autoCloudBackupPrompt ? '✓ Activo' : 'Activar',
            onClick: () => {
              appState.autoCloudBackupPrompt = !appState.autoCloudBackupPrompt;
              saveLocalState();
              renderProfileTab();
              showToast(appState.autoCloudBackupPrompt ? '☁️ Recordatorio de copia activado' : 'Recordatorio desactivado');
            }
          })
        ]),
        el('button', {
          type: 'button',
          class: 'btn btn-secondary btn-full',
          text: '📂 Restaurar copia de seguridad (JSON)',
          onClick: () => fileInput.click()
        }),
        fileInput,
        el('button', {
          type: 'button',
          class: 'btn btn-secondary btn-full',
          text: '📲 Cómo instalar en iPhone (Safari)',
          onClick: () => document.getElementById('installGuideDialog').showModal()
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-danger btn-full',
          text: '🗑️ Borrar perfil y empezar de cero',
          onClick: () => resetAllFromZero()
        })
      ])
    );
  }

  async function downloadAllGifsOffline() {
    if (!('caches' in window)) {
      showToast('Tu navegador no permite caché offline en este contexto');
      return;
    }
    const btn = document.getElementById('btnDownloadGifs');
    const wrap = document.getElementById('offlineProgressWrap');
    const bar = document.getElementById('offlineProgressBar');
    const txt = document.getElementById('offlineProgressText');
    if (btn) btn.disabled = true;
    if (wrap) wrap.classList.remove('hidden');

    try {
      const cache = await caches.open(GIF_CACHE_NAME);
      const total = EXERCISES.length;
      let done = 0;
      const batchSize = 8;
      for (let i = 0; i < total; i += batchSize) {
        const batch = EXERCISES.slice(i, i + batchSize);
        await Promise.all(batch.map(async (ex) => {
          const url = ex.gifPath;
          const hit = await cache.match(url);
          if (!hit) {
            try {
              const res = await fetch(url);
              if (res.ok) await cache.put(url, res);
            } catch {}
          }
          done += 1;
          const pct = Math.round((done / total) * 100);
          if (bar) bar.style.width = `${pct}%`;
          if (txt) txt.textContent = `${done} / ${total} animaciones listas offline`;
        }));
      }
      showToast('✅ ¡137 animaciones guardadas en tu móvil!');
    } catch {
      showToast('No se pudieron descargar todas las animaciones');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function renderAiChatMessages() {
    const box = document.getElementById('aiChatBox');
    if (!box) return;
    clearNode(box);
    if (!aiHistory.length) {
      box.appendChild(
        el('div', {
          class: 'chat-msg assistant',
          text: `¡Hola ${appState.profile?.name || ''}! Pregúntame dudas de técnica, alimentación o progresión adaptadas a tu perfil.`
        })
      );
      return;
    }
    for (const m of aiHistory) {
      box.appendChild(el('div', { class: `chat-msg ${m.role === 'user' ? 'user' : 'assistant'}`, text: m.message }));
    }
    if (aiLoading) box.appendChild(el('div', { class: 'chat-msg assistant', text: 'Pensando...' }));
    box.scrollTop = box.scrollHeight;
  }

  async function sendDirectGeminiMessage(message) {
    aiHistory.push({ role: 'user', message });
    aiLoading = true;
    renderAiChatMessages();
    const p = appState.profile || {};
    const sys = `Eres un entrenador personal cercano y claro en español. Alumna/o: ${p.name || 'Atleta'}, objetivo: ${GOAL_LABELS[p.goal] || p.goal}, material: ${EQUIP_LABELS[p.equipment] || p.equipment}, nivel: ${p.experience}, días/sem: ${p.daysPerWeek}, zonas prioritarias: ${(p.focus || []).join(', ') || 'equilibrado'}, zonas a cuidar: ${(p.care || []).join(', ') || 'ninguna'}.`;

    try {
      const contents = aiHistory.slice(-8).map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.message }]
      }));
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(appState.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: sys }] },
            contents
          })
        }
      );
      const data = await res.json();
      const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!reply) throw new Error(data?.error?.message || 'Sin respuesta');
      aiHistory.push({ role: 'assistant', message: reply.trim() });
    } catch (err) {
      aiHistory.push({ role: 'assistant', message: `No pude conectar con Gemini (${err.message}).` });
    } finally {
      aiLoading = false;
      renderAiChatMessages();
    }
  }

  async function shareOrExportBackupJson() {
    const clean = { ...appState };
    delete clean.geminiApiKey; // Never leak API key in backup file
    const fileName = `pulsefit-${(appState.profile?.name || 'backup').toLowerCase()}.json`;
    const jsonText = JSON.stringify(clean, null, 2);
    try {
      const file = new File([jsonText], fileName, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'Copia de seguridad PulseFit',
          text: 'Guárdala en Google Drive o Archivos (iCloud)',
          files: [file]
        });
        showToast('☁️ Copia enviada a Drive / Archivos');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    exportBackupJson();
  }

  function exportBackupJson() {
    const clean = { ...appState };
    delete clean.geminiApiKey; // Never leak API key in backup file
    const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulsefit-${(appState.profile?.name || 'backup').toLowerCase()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Copia de seguridad descargada');
  }

  async function importBackupJson(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !parsed.profile || !Array.isArray(parsed.routines)) {
        throw new Error('Archivo no válido');
      }
      appState = parsed;
      saveLocalState();
      updateTopBar();
      switchTab('train');
      showToast('✓ Copia de seguridad restaurada');
    } catch {
      showToast('El archivo JSON no es una copia válida de PulseFit');
    }
  }

  async function resetAllFromZero() {
    const ok = await showConfirm({
      title: '¿Empezar completamente desde cero?',
      message: 'Se borrará tu perfil, historial y mediciones de este teléfono.',
      okText: 'Borrar todo',
      danger: true
    });
    if (!ok) return;
    stopAllWorkoutTimers();
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(ACTIVE_WK_KEY);
    appState = null;
    activeWorkout = null;
    aiHistory = [];
    document.getElementById('appShell').classList.add('hidden');
    document.getElementById('activeWorkoutView').classList.add('hidden');
    document.getElementById('onboardingView').classList.remove('hidden');
  }

  async function deleteHistoryWorkout(wk) {
    const ok = await showConfirm({
      title: '¿Eliminar esta sesión?',
      message: `Se borrará "${wk.dayTitle}" (${formatDateShort(wk.finishedAt)} • ${formatDurationHm(wk.durationSec || 60)}) de tu historial y gráficas.`,
      okText: 'Eliminar',
      danger: true
    });
    if (!ok) return;
    appState.workouts = (appState.workouts || []).filter((w) => w.id !== wk.id);
    if (!wk.optional && (appState.cycleCompleted || 0) > 0) {
      appState.cycleCompleted = Math.max(0, (appState.cycleCompleted || 0) - 1);
    }
    expandedHistoryIds.delete(wk.id);
    saveLocalState();
    updateTopBar();
    renderHistoryTab();
    showToast('🗑️ Sesión eliminada del historial');
  }

  // ================= TABATA / HIIT (+ PLANCHAS AUTOMÁTICAS) =================
  const tabata = {
    running: false,
    phase: 'idle',
    remaining: 20,
    round: 1,
    totalRounds: 8,
    workSec: 20,
    restSec: 10,
    timerId: null,
    plankExUid: null,
    plankSupersetSetIdx: null
  };

  function startPlankTabata(ex, supersetSetIdx = null) {
    if (!ex) return;
    const isSidePlank = Number(ex.exerciseId) === 88 || String(ex.name || '').toLowerCase().includes('lateral');
    const pendingCount = ex.sets.filter((s) => !s.done).length || 1;
    const firstPending = ex.sets.find((s) => !s.done) || ex.sets[0];
    const workSec = parseInt(firstPending?.reps, 10) || (isSidePlank ? 30 : 45);
    const inSupersetMode = supersetSetIdx !== null && supersetSetIdx >= 0;
    const totalRounds = inSupersetMode ? (isSidePlank ? 2 : 1) : pendingCount;
    const restSec = inSupersetMode ? 10 : (isSidePlank ? 20 : 35);

    document.getElementById('tabataDialogTitle').textContent = `🔥 ${ex.name.split('(')[0].trim()}`;
    document.getElementById('tabataWork').value = String(workSec);
    document.getElementById('tabataRest').value = String(restSec);
    document.getElementById('tabataRounds').value = String(totalRounds);

    tabata.plankExUid = ex.uid;
    tabata.plankSupersetSetIdx = inSupersetMode ? supersetSetIdx : null;
    resetTabata();
    const dlg = document.getElementById('tabataDialog');
    if (!dlg.open) dlg.showModal();
    toggleTabata();
  }

  function finishPlankTabataWorkoutFlow() {
    const exUid = tabata.plankExUid;
    const supersetSetIdx = tabata.plankSupersetSetIdx;
    tabata.plankExUid = null;
    tabata.plankSupersetSetIdx = null;
    document.getElementById('tabataDialogTitle').textContent = '⏱️ Tábata / HIIT';
    const dlg = document.getElementById('tabataDialog');
    if (dlg.open) dlg.close();

    if (!activeWorkout || !exUid) return;
    const ex = activeWorkout.exercises.find((e) => e.uid === exUid);
    if (!ex) return;

    if (supersetSetIdx !== null && ex.sets[supersetSetIdx]) {
      ex.sets[supersetSetIdx].done = true;
      const members = ex.supersetGroup
        ? activeWorkout.exercises.filter((m) => !m.isCardio && m.supersetGroup === ex.supersetGroup)
        : [ex];
      const myPos = members.findIndex((m) => m.uid === ex.uid);
      const nextSameRound = members[myPos + 1];
      if (nextSameRound && nextSameRound.sets[supersetSetIdx] && !nextSameRound.sets[supersetSetIdx].done) {
        activeWorkout.focusedExUid = nextSameRound.uid;
        saveActiveWorkoutLocal();
        renderActiveWorkout();
        if (isPlankExercise(nextSameRound.exerciseId, nextSameRound.name)) {
          startPlankTabata(nextSameRound, supersetSetIdx);
        } else {
          setTimeout(() => scrollToExercise(nextSameRound.uid), 120);
        }
        return;
      }
      const hasNextRound = Boolean(members[0]?.sets[supersetSetIdx + 1] && !members[0].sets[supersetSetIdx + 1].done);
      if (hasNextRound) {
        startRestTimer(ex.restSeconds > 0 ? ex.restSeconds : 45);
        activeWorkout.focusedExUid = members[0].uid;
      }
    }
    saveActiveWorkoutLocal();
    renderActiveWorkout();
  }

  function renderTabataUI() {
    const disp = document.getElementById('tabataDisplay');
    disp.className = `tabata-display phase-${tabata.phase}`;
    const isSideSwitch = tabata.plankSupersetSetIdx !== null && tabata.totalRounds === 2;
    document.getElementById('tabataPhaseLabel').textContent =
      tabata.phase === 'work'
        ? (isSideSwitch ? `🔥 LADO ${tabata.round} DE 2` : '🔥 ¡TRABAJO!')
        : (tabata.phase === 'rest' ? (isSideSwitch ? '🔄 CAMBIA DE LADO' : '😮‍💨 DESCANSO') : 'LISTO');
    document.getElementById('tabataClock').textContent = formatDuration(tabata.remaining);
    document.getElementById('tabataRoundLabel').textContent = `Ronda ${tabata.round} / ${tabata.totalRounds}`;
    document.getElementById('btnTabataToggle').textContent = tabata.running ? '⏸ Pausar' : '▶ Iniciar';
  }

  function resetTabata() {
    clearInterval(tabata.timerId);
    tabata.timerId = null;
    tabata.running = false;
    tabata.phase = 'idle';
    tabata.workSec = Math.max(5, parseInt(document.getElementById('tabataWork').value, 10) || 20);
    tabata.restSec = Math.max(5, parseInt(document.getElementById('tabataRest').value, 10) || 10);
    tabata.totalRounds = Math.max(1, parseInt(document.getElementById('tabataRounds').value, 10) || 8);
    tabata.round = 1;
    tabata.remaining = tabata.workSec;
    renderTabataUI();
  }

  function toggleTabata() {
    unlockAudio();
    if (tabata.running) {
      clearInterval(tabata.timerId);
      tabata.timerId = null;
      tabata.running = false;
      renderTabataUI();
      return;
    }
    if (tabata.phase === 'idle') {
      resetTabata();
      tabata.phase = 'work';
      playTone(880, 180);
    }
    tabata.running = true;
    renderTabataUI();
    requestWakeLock();

    tabata.timerId = setInterval(() => {
      tabata.remaining -= 1;
      if (tabata.remaining > 0 && tabata.remaining <= 3) playTone(520, 90);
      if (tabata.remaining <= 0) {
        if (tabata.phase === 'work') {
          if (tabata.plankExUid && tabata.plankSupersetSetIdx === null && activeWorkout) {
            const pEx = activeWorkout.exercises.find((e) => e.uid === tabata.plankExUid);
            const nextPending = pEx?.sets.find((s) => !s.done);
            if (nextPending) {
              nextPending.done = true;
              nextPending.reps = String(tabata.workSec);
              saveActiveWorkoutLocal();
            }
          }
          if (tabata.round >= tabata.totalRounds) {
            clearInterval(tabata.timerId);
            tabata.timerId = null;
            tabata.running = false;
            tabata.phase = 'idle';
            playChimeDone();
            showToast('🔥 ¡Tábata completado!');
            renderTabataUI();
            if (tabata.plankExUid) finishPlankTabataWorkoutFlow();
            return;
          }
          tabata.phase = 'rest';
          tabata.remaining = tabata.restSec;
          playTone(440, 220);
        } else {
          tabata.round += 1;
          tabata.phase = 'work';
          tabata.remaining = tabata.workSec;
          playTone(880, 220);
        }
      }
      renderTabataUI();
    }, 1000);
  }

  // ================= ONBOARDING SETUP =================
  function setupOnboarding() {
    const selectedFocus = new Set();
    const selectedCare = new Set();

    for (const btn of document.querySelectorAll('#obFocusChips .toggle-chip')) {
      btn.addEventListener('click', () => {
        const val = btn.dataset.value;
        if (selectedFocus.has(val)) selectedFocus.delete(val);
        else selectedFocus.add(val);
        btn.classList.toggle('selected', selectedFocus.has(val));
      });
    }

    for (const btn of document.querySelectorAll('#obCareChips .toggle-chip')) {
      btn.addEventListener('click', () => {
        const val = btn.dataset.value;
        if (selectedCare.has(val)) selectedCare.delete(val);
        else selectedCare.add(val);
        btn.classList.toggle('selected', selectedCare.has(val));
      });
    }

    const form = document.getElementById('onboardingForm');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      unlockAudio();
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim() || 'Atleta';
      const profile = {
        name,
        goal: String(fd.get('goal') || 'tonificar'),
        equipment: String(fd.get('equipment') || 'gym'),
        experience: String(fd.get('experience') || 'Principiante'),
        daysPerWeek: Number(fd.get('daysPerWeek')) || 3,
        durationMin: Number(fd.get('durationMin')) || 50,
        focus: Array.from(selectedFocus),
        care: Array.from(selectedCare)
      };

      const customPlan = generatePersonalizedPlan(profile);
      const healthMetrics = [];
      const w = parseFloat(fd.get('weightKg'));
      const h = parseFloat(fd.get('heightCm'));
      if (Number.isFinite(w) || Number.isFinite(h)) {
        healthMetrics.push({
          id: uid('hm'),
          date: new Date().toISOString(),
          weightKg: Number.isFinite(w) ? w : null,
          heightCm: Number.isFinite(h) ? h : null,
          waistCm: null,
          hipCm: null
        });
      }

      appState = {
        version: 1,
        createdAt: new Date().toISOString(),
        profile,
        routines: [customPlan],
        activeRoutineId: customPlan.id,
        cycleCompleted: 0,
        workouts: [],
        healthMetrics,
        geminiApiKey: ''
      };

      saveLocalState();
      document.getElementById('onboardingView').classList.add('hidden');
      document.getElementById('appShell').classList.remove('hidden');
      updateTopBar();
      switchTab('train');
      showToast(`¡Bienvenida, ${name}! Tu plan a medida está listo`);
    });
  }

  // ================= BOOTSTRAP =================
  function init() {
    setupDialogs();
    setupOnboarding();
    updateInstallHints();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    for (const btn of document.querySelectorAll('.bottom-nav .nav-item')) {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    }

    document.getElementById('obInstallGuideBtn').addEventListener('click', () => {
      document.getElementById('installGuideDialog').showModal();
    });
    document.getElementById('btnInstallTop').addEventListener('click', () => {
      document.getElementById('installGuideDialog').showModal();
    });
    document.getElementById('btnQuickTabata').addEventListener('click', () => {
      resetTabata();
      document.getElementById('tabataDialog').showModal();
    });
    document.getElementById('tabataDialog').addEventListener('close', () => {
      clearInterval(tabata.timerId);
      tabata.timerId = null;
      tabata.running = false;
      if (!activeWorkout) releaseWakeLock();
    });
    document.getElementById('btnTabataToggle').addEventListener('click', toggleTabata);
    document.getElementById('btnTabataReset').addEventListener('click', resetTabata);
    for (const chip of document.querySelectorAll('.tabata-presets .chip')) {
      chip.addEventListener('click', () => {
        const [w, r, n] = chip.dataset.preset.split(',');
        document.getElementById('tabataWork').value = w;
        document.getElementById('tabataRest').value = r;
        document.getElementById('tabataRounds').value = n;
        resetTabata();
      });
    }

    document.getElementById('btnMinimizeWorkout').addEventListener('click', minimizeActiveWorkout);
    document.getElementById('btnFinishWorkout').addEventListener('click', finishWorkoutFlow);
    document.getElementById('btnRestMinus').addEventListener('click', () => adjustRestTimer(-15));
    document.getElementById('btnRestPlus').addEventListener('click', () => adjustRestTimer(15));
    document.getElementById('btnRestSkip').addEventListener('click', stopRestTimer);
    document.getElementById('addExSearch').addEventListener('input', (e) => renderAddExerciseList(e.target.value));

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncBackgroundTimersOnResume();
    });
    window.addEventListener('pageshow', () => syncBackgroundTimersOnResume());

    loadLocalState();
    if (!appState) {
      document.getElementById('onboardingView').classList.remove('hidden');
      document.getElementById('appShell').classList.add('hidden');
    } else {
      document.getElementById('onboardingView').classList.add('hidden');
      document.getElementById('appShell').classList.remove('hidden');
      updateTopBar();
      switchTab('train');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
