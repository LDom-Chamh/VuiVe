(() => {
  'use strict';

  // ==================== STORAGE & PERSISTENT STATE ====================
  const STORAGE_KEY = 'skyace_minigame_v1';
  const INITIAL_HISTORY = [
    1.75, 3.11, 3.37, 1.64, 1.80, 2.25, 2.63, 1.05, 1.80, 1.22,
    1.65, 55.08, 10.79, 2.01, 1.43, 4.81, 17.21, 8.03, 1.31, 43.25
  ];

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          balance: typeof parsed.balance === 'number' ? parsed.balance : 10000000,
          totalBets: parsed.totalBets || 0,
          bestMult: parsed.bestMult || 0,
          soundOn: parsed.soundOn !== false,
          musicOn: parsed.musicOn !== false,
          history: Array.isArray(parsed.history) && parsed.history.length ? parsed.history : [...INITIAL_HISTORY]
        };
      }
    } catch (_) {}
    return {
      balance: 10000000,
      totalBets: 0,
      bestMult: 0,
      soundOn: true,
      musicOn: true,
      history: [...INITIAL_HISTORY]
    };
  }

  const userState = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userState));
    } catch (_) {}
  }

  // ==================== AUDIO SYNTHESIZER & BGM ====================
  let audioCtx = null;
  let masterComp = null;

  function getAudioCtx(force = false) {
    if (!force && !userState.soundOn && !userState.musicOn) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        masterComp = audioCtx.createDynamicsCompressor();
        masterComp.threshold.setValueAtTime(-10, audioCtx.currentTime);
        masterComp.ratio.setValueAtTime(6, audioCtx.currentTime);
        masterComp.connect(audioCtx.destination);
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function ensureAudio() {
    if (!userState.soundOn) return null;
    return getAudioCtx();
  }

  function playTone(freq, duration, type = 'sine', gainVal = 0.08, slideTo = null) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(masterComp || ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playExplosionSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;

    // 1. Heavy sub-bass thump (đầm & sâu)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(125, now);
    subOsc.frequency.exponentialRampToValueAtTime(24, now + 0.68);
    subGain.gain.setValueAtTime(0.95, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    subOsc.connect(subGain);
    subGain.connect(dest);
    subOsc.start(now);
    subOsc.stop(now + 0.75);

    // 2. Low-mid punch layer
    const punchOsc = ctx.createOscillator();
    const punchGain = ctx.createGain();
    punchOsc.type = 'triangle';
    punchOsc.frequency.setValueAtTime(210, now);
    punchOsc.frequency.exponentialRampToValueAtTime(36, now + 0.38);
    punchGain.gain.setValueAtTime(0.55, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    punchOsc.connect(punchGain);
    punchGain.connect(dest);
    punchOsc.start(now);
    punchOsc.stop(now + 0.42);

    // 3. Deep booming explosion rumble
    const dur = 0.9;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.24));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(85, now + 0.85);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.9, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(dest);
    noise.start(now);
  }

  // --- Âm thanh ăn tiền: chuông "ting" ngân vang + tiếng xu rơi ---
  let reverbIn = null;

  function getReverb(ctx) {
    if (reverbIn) return reverbIn;
    const len = Math.floor(ctx.sampleRate * 1.8);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = buf;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    conv.connect(wet);
    wet.connect(masterComp || ctx.destination);
    reverbIn = conv;
    return conv;
  }

  // 1 tiếng chuông: nốt gốc + vài họa âm tắt nhanh hơn, có phần vang (reverb)
  function playBell(ctx, freq, at, vol, ring) {
    const dest = masterComp || ctx.destination;
    const rev = getReverb(ctx);
    [[1, 1, ring], [2.01, 0.38, ring * 0.6], [3.02, 0.2, ring * 0.35], [5.4, 0.08, ring * 0.18]]
      .forEach(([mul, amp, dec]) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * mul, at);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(vol * amp, at + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dec);
        osc.connect(g);
        g.connect(dest);
        g.connect(rev);
        osc.start(at);
        osc.stop(at + dec + 0.05);
      });
  }

  // 1 tiếng xu chạm nhau: nhiễu ngắn lọc băng cao
  function playCoinClink(ctx, at, vol) {
    const dest = masterComp || ctx.destination;
    const len = Math.floor(ctx.sampleRate * 0.06);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.008));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 6500 + Math.random() * 3000;
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(at);
    // thêm 1 nốt "ting" nhỏ cho mỗi đồng xu
    playBell(ctx, 2600 + Math.random() * 1400, at, vol * 0.22, 0.25);
  }

  // amount: số tiền ăn được. Càng lớn càng nhiều nốt + nhiều xu rơi.
  function playCashoutSound(amount = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const big = amount >= 5000000;
    const mid = amount >= 500000;

    // Arpeggio đi lên (C6 E6 G6 C7 [E7]) - nốt cuối ngân dài
    const notes = [1046.5, 1318.5, 1568.0, 2093.0];
    if (mid) notes.push(2637.0);
    if (big) notes.push(3136.0);
    notes.forEach((f, i) => {
      const last = i === notes.length - 1;
      playBell(ctx, f, t + i * 0.075, last ? 0.2 : 0.15, last ? 1.7 : 0.7);
    });

    // Xu rơi lách cách phía sau
    const coins = big ? 14 : (mid ? 9 : 5);
    for (let i = 0; i < coins; i++) {
      playCoinClink(ctx, t + 0.16 + i * (0.05 + Math.random() * 0.04), 0.1 + Math.random() * 0.08);
    }
  }

  // Hoàn tiền cân cửa: 2 tiếng "ting-ting" nhẹ, dịu hơn tiếng thắng
  function playRefundSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    playBell(ctx, 783.99, t, 0.14, 0.7);
    playBell(ctx, 1174.66, t + 0.11, 0.16, 1.1);
  }

  // Tiếng xúc xắc lắc trong bát: chuỗi tiếng "cạch" ngắn + tiếng đập khi dừng
  function playDiceClack(ctx, at, vol, freq) {
    const dest = masterComp || ctx.destination;
    const len = Math.floor(ctx.sampleRate * 0.05);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.007));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(at);
    // thân "cộc" của viên xúc xắc gỗ/nhựa
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 0.12, at);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.05, at + 0.05);
    og.gain.setValueAtTime(vol * 0.5, at);
    og.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
    osc.connect(og);
    og.connect(dest);
    osc.start(at);
    osc.stop(at + 0.07);
  }

  function playDiceRollSound(duration = 1.0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    let x = 0;
    while (x < duration - 0.1) {
      const fade = 1 - (x / duration) * 0.45; // nhỏ dần về cuối
      playDiceClack(ctx, t + x, (0.22 + Math.random() * 0.2) * fade, 1400 + Math.random() * 2200);
      x += 0.035 + Math.random() * 0.06;
    }
  }

  function playDiceLandSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    playDiceClack(ctx, t, 0.5, 900);
    playDiceClack(ctx, t + 0.07, 0.32, 1800);
    playDiceClack(ctx, t + 0.13, 0.2, 2600);
  }

  function playLaserSound() {
    playTone(1150, 0.18, 'sawtooth', 0.16, 180);
  }

  // Background Music Sequencer (Chill Electronic / Arcade Loop)
  const BGM_CHORDS = [
    [220.0, 261.63, 329.63], // Am
    [174.61, 220.0, 261.63], // F
    [130.81, 164.81, 196.0], // C
    [196.0, 246.94, 293.66]  // G
  ];
  const BGM_ARP = [440, 523.25, 659.25, 523.25, 349.23, 440, 523.25, 440, 261.63, 329.63, 392.0, 329.63, 392.0, 493.88, 587.33, 493.88];
  let bgmStep = 0;
  let bgmTimer = null;

  function tickBgm() {
    if (!userState.musicOn) return;
    const ctx = getAudioCtx(true);
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;

    // Soft pad every 4 steps
    if (bgmStep % 4 === 0) {
      const chordIdx = Math.floor(bgmStep / 4) % BGM_CHORDS.length;
      BGM_CHORDS[chordIdx].forEach(freq => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.028, now + 0.18);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
        osc.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + 1.6);
      });
    }

    // Soft pluck arpeggio
    const note = BGM_ARP[bgmStep % BGM_ARP.length];
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(note, now);
    g.gain.setValueAtTime(0.026, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.34);

    bgmStep = (bgmStep + 1) % 16;
  }

  function startBgmLoop() {
    if (bgmTimer) return;
    bgmTimer = setInterval(tickBgm, 400);
  }

  // Unlock Web Audio on first user interaction
  document.addEventListener('pointerdown', () => {
    getAudioCtx(true);
    startBgmLoop();
  }, { once: true });

  // ==================== FORMAT HELPERS ====================
  function fmtNum(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function fmtCompact(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(2).replace(/\.00$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(0) + 'K';
    return String(Math.round(n));
  }

  function parseBetInput(str) {
    const digits = String(str).replace(/[^\d]/g, '');
    return digits ? parseInt(digits, 10) : 0;
  }

  function pillClass(m) {
    if (m >= 20) return 'mega';
    if (m >= 10) return 'high';
    if (m >= 2) return 'mid';
    return 'low';
  }

  // ==================== DOM ELEMENTS ====================
  const lobbyScreen = document.getElementById('lobby-screen');
  const gameScreen = document.getElementById('game-screen');

  const lobbyBalanceEl = document.getElementById('lobby-balance');
  const statBalanceEl = document.getElementById('stat-balance');
  const statBetsEl = document.getElementById('stat-bets');
  const statBestMultEl = document.getElementById('stat-best-mult');
  const statLastCrashEl = document.getElementById('stat-last-crash');

  const gameBalanceEl = document.getElementById('game-balance');
  const roundIdEl = document.getElementById('round-id');
  const roundTotalBetEl = document.getElementById('round-total-bet');
  const playersListEl = document.getElementById('players-list');

  const historyStripEl = document.getElementById('history-strip');
  const historyDropdownEl = document.getElementById('history-dropdown');
  const historyGridEl = document.getElementById('history-grid');

  const canvas = document.getElementById('flight-canvas');
  const ctx = canvas.getContext('2d');
  const multiplierEl = document.getElementById('multiplier-display');
  const phaseStatusEl = document.getElementById('phase-status-text');
  const waitingBoxEl = document.getElementById('waiting-box');
  const waitingBarFillEl = document.getElementById('waiting-bar-fill');
  const stageToastEl = document.getElementById('stage-toast');

  const chatMessagesEl = document.getElementById('chat-messages');
  const chatFormEl = document.getElementById('chat-form');
  const chatInputEl = document.getElementById('chat-input');
  const onlineCountEl = document.getElementById('online-count');

  const soundBtns = [
    document.getElementById('btn-lobby-sound'),
    document.getElementById('btn-game-sound')
  ];
  const musicBtns = [
    document.getElementById('btn-lobby-music'),
    document.getElementById('btn-game-music')
  ];

  // ==================== TOAST ====================
  let toastTimer = null;
  function showToast(msg, type = '') {
    stageToastEl.textContent = msg;
    stageToastEl.className = `stage-toast ${type}`;
    stageToastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      stageToastEl.classList.add('hidden');
    }, 2600);
  }

  // ==================== UI SYNC ====================
  function syncBalanceAndStats() {
    const formatted = fmtNum(userState.balance);
    lobbyBalanceEl.textContent = formatted;
    statBalanceEl.textContent = formatted;
    gameBalanceEl.textContent = formatted;
    statBetsEl.textContent = fmtNum(userState.totalBets);
    statBestMultEl.textContent = userState.bestMult.toFixed(2) + 'x';
    statLastCrashEl.textContent = userState.history.length
      ? userState.history[0].toFixed(2) + 'x'
      : '--';

    soundBtns.forEach(btn => {
      if (btn) btn.classList.toggle('is-off', !userState.soundOn);
    });
    musicBtns.forEach(btn => {
      if (btn) btn.classList.toggle('is-off', !userState.musicOn);
    });
    saveState();
  }

  function renderHistory() {
    historyStripEl.innerHTML = '';
    historyGridEl.innerHTML = '';
    userState.history.slice(0, 22).forEach(val => {
      const span = document.createElement('span');
      span.className = `hist-pill ${pillClass(val)}`;
      span.textContent = `${val.toFixed(2)}x`;
      historyStripEl.appendChild(span);
    });
    userState.history.slice(0, 60).forEach(val => {
      const span = document.createElement('span');
      span.className = `hist-pill ${pillClass(val)}`;
      span.textContent = `${val.toFixed(2)}x`;
      historyGridEl.appendChild(span);
    });
  }

  // Custom Balance Editor Modal (Lobby)
  const balanceModal = document.getElementById('balance-modal');
  const customBalanceInput = document.getElementById('custom-balance-input');

  document.getElementById('btn-edit-balance').addEventListener('click', () => {
    customBalanceInput.value = fmtNum(userState.balance);
    balanceModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-balance-modal').addEventListener('click', () => {
    balanceModal.classList.add('hidden');
  });
  balanceModal.addEventListener('click', e => {
    if (e.target === balanceModal) balanceModal.classList.add('hidden');
  });

  customBalanceInput.addEventListener('input', () => {
    const val = parseBetInput(customBalanceInput.value);
    customBalanceInput.value = val ? fmtNum(val) : '';
  });

  document.querySelectorAll('.preset-bal-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      customBalanceInput.value = fmtNum(Number(btn.dataset.val));
    });
  });

  document.getElementById('btn-save-balance').addEventListener('click', () => {
    const newBal = parseBetInput(customBalanceInput.value);
    userState.balance = Math.max(0, newBal);
    syncBalanceAndStats();
    balanceModal.classList.add('hidden');
    playCashoutSound();
  });

  // ==================== LOBBY / SCREEN NAVIGATION ====================
  let gameLoopStarted = false;
  function enterCrashGame() {
    lobbyScreen.classList.remove('active');
    gameScreen.classList.add('active');
    resizeCanvas();
    if (!gameLoopStarted) {
      gameLoopStarted = true;
      startWaitingPhase();
      requestAnimationFrame(loop);
    }
  }

  function backToLobby() {
    historyDropdownEl.classList.add('hidden');
    gameScreen.classList.remove('active');
    lobbyScreen.classList.add('active');
    syncBalanceAndStats();
  }

  document.getElementById('btn-enter-crash').addEventListener('click', enterCrashGame);
  document.querySelector('[data-game="crash"]').addEventListener('click', enterCrashGame);
  document.getElementById('btn-back-lobby').addEventListener('click', backToLobby);
  document.getElementById('btn-game-close').addEventListener('click', backToLobby);

  soundBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      userState.soundOn = !userState.soundOn;
      syncBalanceAndStats();
    });
  });

  musicBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      userState.musicOn = !userState.musicOn;
      if (userState.musicOn) {
        getAudioCtx(true);
        startBgmLoop();
      }
      syncBalanceAndStats();
    });
  });

  // Rules Modal
  const rulesModal = document.getElementById('rules-modal');
  document.getElementById('btn-show-rules').addEventListener('click', () => rulesModal.classList.remove('hidden'));
  document.getElementById('btn-game-help').addEventListener('click', () => rulesModal.classList.remove('hidden'));
  document.getElementById('btn-close-rules').addEventListener('click', () => rulesModal.classList.add('hidden'));
  rulesModal.addEventListener('click', e => {
    if (e.target === rulesModal) rulesModal.classList.add('hidden');
  });

  // History Dropdown
  document.getElementById('btn-toggle-history').addEventListener('click', () => {
    historyDropdownEl.classList.toggle('hidden');
  });
  document.getElementById('btn-close-history').addEventListener('click', () => {
    historyDropdownEl.classList.add('hidden');
  });

  // ==================== CRASH GAME ENGINE ====================
  const WAITING_DURATION = 5500; // ms
  const CRASHED_PAUSE = 2400; // ms

  const game = {
    phase: 'waiting', // 'waiting' | 'flying' | 'crashed'
    roundId: 6653635,
    phaseStart: performance.now(),
    crashPoint: 2.0,
    multiplier: 1.0,
    totalBetPool: 0,
    bots: [],
    particles: [],
    shockwave: null,
    enemyBullets: [],
    nextFakeShotAt: 0,
    crashLaser: null,
    stars: Array.from({ length: 55 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.5 + 0.4,
      speed: Math.random() * 0.04 + 0.015
    }))
  };

  // Two independent bet panels
  const panels = [0, 1].map(idx => ({
    idx,
    amount: 10000,
    activeBet: 0,
    queuedBet: 0,
    cashedOut: false,
    cashoutMult: 0,
    autoBet: false,
    autoCash: false,
    autoCashMult: 2.00,
    inputEl: document.getElementById(`bet-input-${idx}`),
    btnEl: document.getElementById(`bet-btn-${idx}`),
    autoBetEl: document.getElementById(`auto-bet-${idx}`),
    autoCashEl: document.getElementById(`auto-cash-${idx}`),
    autoMultValEl: document.getElementById(`auto-mult-val-${idx}`)
  }));

  // Điểm nổ chạy theo chu kỳ: lúc "nhả" (nhiều tay 2x-5x, hay có tay to) rồi tới lúc "ăn"
  // (cụm 1.0x-1.6x liên tiếp). Chu kỳ chỉ phụ thuộc số ván, KHÔNG phụ thuộc tiền người chơi cược.
  // Chỉnh weights để dễ/khó hơn: mỗi số là tỉ lệ rơi vào từng khoảng trong CRASH_BUCKETS.
  const CRASH_BUCKETS = [[1.0, 1.2], [1.2, 1.5], [1.5, 2], [2, 3], [3, 5], [5, 10], [10, 45], [45, 150]];
  const CRASH_REGIMES = {
    nha: { weights: [3, 7, 11, 27, 26, 14, 11.3, 0.7], rounds: [3, 6] },
    an:  { weights: [21, 25, 22, 16, 8, 5, 2.7, 0.3], rounds: [4, 8] }
  };
  let crashRegime = Math.random() < 0.5 ? 'nha' : 'an';
  let crashRegimeLeft = 0;

  function pickWeightedIndex(weights) {
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  function generateCrashPoint() {
    if (crashRegimeLeft <= 0) {
      crashRegime = crashRegime === 'nha' ? 'an' : 'nha';
      const [lo, hi] = CRASH_REGIMES[crashRegime].rounds;
      crashRegimeLeft = lo + Math.floor(Math.random() * (hi - lo + 1));
    }
    crashRegimeLeft -= 1;

    const idx = pickWeightedIndex(CRASH_REGIMES[crashRegime].weights);
    const [lo, hi] = CRASH_BUCKETS[idx];
    if (idx === 0 && Math.random() < 0.1) return 1.00; // thỉnh thoảng nổ ngay 1.00x
    const v = lo * Math.pow(hi / lo, Math.random());    // rải đều theo log trong khoảng
    return Math.min(150.0, Math.max(1.01, Math.floor(v * 100) / 100));
  }

  // ==================== SIMULATED PLAYERS & CHAT ====================
  const BOT_NAMES = [
    'Doanh1...', 'Bkjlug...', 'Bjshsj...', 'fghfjj...', 'Bullet1...',
    'Ngay21...', 'ckmen6...', 'Nhilop...', 'anhckn...', 'Messi7...',
    'Nvt329...', 'Pearl9...', 'Yeuxuu...', 'Chuotk...', 'Minh2k...'
  ];

  const CHAT_LINES = [
    'đm nhà cái',
    'vcl bịp rõ',
    'hết tay này nghỉ đm',
    'năm này mất nhiều lắm rồi',
    'đm bay nữa đi',
    'cầu l gì gãy liên tục',
    'sợ thế đm',
    'nổ như bom luôn vcl',
    'cay vcl còn cái nịt',
    'ai kéo nó rớt đi đm',
    'x2 thôi rút vội ae ơi',
    'đm vừa rút xong nó nổ',
    'bịp thế này chơi cc gì nữa',
    'húp nhẹ đm thơm',
    'nốt tay cuối gỡ lại vốn'
  ];

  function appendChat(user, text, isMe = false) {
    const div = document.createElement('div');
    div.className = 'chat-msg';
    div.innerHTML = `<span class="chat-user ${isMe ? 'me' : ''}">${user}:</span><span>${escapeHtml(text)}</span>`;
    chatMessagesEl.appendChild(div);
    while (chatMessagesEl.children.length > 45) {
      chatMessagesEl.removeChild(chatMessagesEl.firstChild);
    }
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  // Seed initial chat
  [
    ['Nhilop', 'Mất top luôn rồi đm'],
    ['hoinnmed', 'Sợ thế vcl'],
    ['Nvt329', 'đm nhà cái bịp rõ'],
    ['Messi7', 'năm này mất nhiều lắm rồi, hết tay này nghỉ đm']
  ].forEach(([u, t]) => appendChat(u, t));

  setInterval(() => {
    if (!gameScreen.classList.contains('active')) return;
    if (Math.random() < 0.45) {
      const name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)].replace('...', '');
      const msg = CHAT_LINES[Math.floor(Math.random() * CHAT_LINES.length)];
      appendChat(name, msg);
    }
    const baseOnline = 115 + Math.floor(Math.random() * 20);
    onlineCountEl.textContent = String(baseOnline);
  }, 3500);

  chatFormEl.addEventListener('submit', e => {
    e.preventDefault();
    const txt = chatInputEl.value.trim();
    if (!txt) return;
    appendChat('Bạn', txt, true);
    chatInputEl.value = '';
  });

  function spawnBotsForRound() {
    const count = 11 + Math.floor(Math.random() * 5);
    const shuffled = [...BOT_NAMES].sort(() => Math.random() - 0.5).slice(0, count);
    game.bots = shuffled.map(name => {
      const chips = [100000, 200000, 500000, 510000, 1010000, 1420000, 2010000, 3510000];
      const bet = chips[Math.floor(Math.random() * chips.length)];
      const targetMult = +(1.2 + Math.random() * 6.5).toFixed(2);
      return {
        name,
        bet,
        targetMult,
        cashedOut: false,
        cashMult: 0
      };
    });
    recomputeTotalBet();
    renderPlayersList();
  }

  function recomputeTotalBet() {
    let total = game.bots.reduce((sum, b) => sum + b.bet, 0);
    panels.forEach(p => {
      total += p.activeBet;
    });
    game.totalBetPool = total;
    roundTotalBetEl.textContent = fmtNum(total);
  }

  function renderPlayersList() {
    playersListEl.innerHTML = '';

    // Show user's active bets at top
    panels.forEach(p => {
      if (p.activeBet > 0) {
        const row = document.createElement('div');
        row.className = `player-row is-me ${p.cashedOut ? 'cashed' : ''}`;
        row.innerHTML = `
          <span class="player-name">Bạn (Cửa ${p.idx + 1})</span>
          <span class="player-bet-info">
            <span class="p-bet">${fmtCompact(p.activeBet)}</span>
            ${p.cashedOut ? `<span class="p-mult">${p.cashoutMult.toFixed(2)}x</span><span class="p-win">${fmtCompact(p.activeBet * p.cashoutMult)}</span>` : ''}
          </span>
        `;
        playersListEl.appendChild(row);
      }
    });

    game.bots.forEach(b => {
      const row = document.createElement('div');
      row.className = `player-row ${b.cashedOut ? 'cashed' : ''}`;
      row.innerHTML = `
        <span class="player-name">${b.name}</span>
        <span class="player-bet-info">
          <span class="p-bet">${fmtCompact(b.bet)}</span>
          ${b.cashedOut ? `<span class="p-mult">${b.cashMult.toFixed(2)}x</span><span class="p-win">${fmtCompact(b.bet * b.cashMult)}</span>` : ''}
        </span>
      `;
      playersListEl.appendChild(row);
    });
  }

  // ==================== BETTING LOGIC ====================
  function placeBetNow(p, amount) {
    if (amount < 1000) {
      showToast('Cược tối thiểu là 1,000 xu!', 'error');
      return false;
    }
    if (userState.balance < amount) {
      showToast('Không đủ số dư! Hãy bấm + Nạp Demo.', 'error');
      return false;
    }
    userState.balance -= amount;
    userState.totalBets += 1;
    p.activeBet = amount;
    p.cashedOut = false;
    p.cashoutMult = 0;
    syncBalanceAndStats();
    recomputeTotalBet();
    renderPlayersList();
    playTone(440, 0.06, 'sine', 0.07);
    return true;
  }

  function cashOutPanel(p, mult) {
    if (p.activeBet <= 0 || p.cashedOut || game.phase !== 'flying') return;
    p.cashedOut = true;
    p.cashoutMult = mult;
    const winAmount = Math.round(p.activeBet * mult);
    userState.balance += winAmount;
    if (mult > userState.bestMult) {
      userState.bestMult = mult;
    }
    syncBalanceAndStats();
    renderPlayersList();
    updateBetButtons();
    playCashoutSound(winAmount);
    showToast(`Rút thành công ${mult.toFixed(2)}x (+${fmtNum(winAmount)} xu)`, 'win');
  }

  function updateBetButtons() {
    panels.forEach(p => {
      const btn = p.btnEl;
      const titleEl = btn.querySelector('.btn-title');
      const subEl = btn.querySelector('.btn-sub');

      btn.classList.remove('state-bet', 'state-cancel', 'state-cashout');

      if (game.phase === 'waiting') {
        if (p.activeBet > 0) {
          btn.classList.add('state-cancel');
          titleEl.textContent = 'HỦY';
          subEl.textContent = fmtNum(p.activeBet);
        } else {
          btn.classList.add('state-bet');
          titleEl.textContent = 'CƯỢC';
          subEl.textContent = '';
        }
      } else if (game.phase === 'flying') {
        if (p.activeBet > 0 && !p.cashedOut) {
          btn.classList.add('state-cashout');
          titleEl.textContent = 'RÚT';
          subEl.textContent = fmtNum(p.activeBet * game.multiplier);
        } else if (p.queuedBet > 0) {
          btn.classList.add('state-cancel');
          titleEl.textContent = 'HỦY';
          subEl.textContent = 'Phiên sau';
        } else {
          btn.classList.add('state-bet');
          titleEl.textContent = 'CƯỢC';
          subEl.textContent = 'Phiên sau';
        }
      } else {
        // crashed
        if (p.queuedBet > 0) {
          btn.classList.add('state-cancel');
          titleEl.textContent = 'HỦY';
          subEl.textContent = 'Phiên sau';
        } else {
          btn.classList.add('state-bet');
          titleEl.textContent = 'CƯỢC';
          subEl.textContent = 'Phiên sau';
        }
      }
    });
  }

  // Bind Bet Panel Events
  panels.forEach(p => {
    p.inputEl.addEventListener('input', () => {
      const val = parseBetInput(p.inputEl.value);
      p.amount = val;
      p.inputEl.value = val ? fmtNum(val) : '';
    });

    p.inputEl.addEventListener('blur', () => {
      if (p.amount < 1000) p.amount = 1000;
      p.inputEl.value = fmtNum(p.amount);
    });

    p.btnEl.addEventListener('click', () => {
      const inputAmt = parseBetInput(p.inputEl.value) || p.amount;
      p.amount = inputAmt;

      if (game.phase === 'waiting') {
        if (p.activeBet > 0) {
          // Cancel bet
          userState.balance += p.activeBet;
          p.activeBet = 0;
          syncBalanceAndStats();
          recomputeTotalBet();
          renderPlayersList();
          updateBetButtons();
        } else {
          placeBetNow(p, p.amount);
          updateBetButtons();
        }
      } else if (game.phase === 'flying' && p.activeBet > 0 && !p.cashedOut) {
        cashOutPanel(p, game.multiplier);
      } else {
        // Queue for next round
        if (p.queuedBet > 0) {
          userState.balance += p.queuedBet;
          p.queuedBet = 0;
          syncBalanceAndStats();
          updateBetButtons();
        } else {
          if (p.amount < 1000) {
            showToast('Cược tối thiểu là 1,000 xu!', 'error');
            return;
          }
          if (userState.balance < p.amount) {
            showToast('Không đủ số dư!', 'error');
            return;
          }
          userState.balance -= p.amount;
          p.queuedBet = p.amount;
          syncBalanceAndStats();
          updateBetButtons();
        }
      }
    });

    p.autoBetEl.addEventListener('change', () => {
      p.autoBet = p.autoBetEl.checked;
    });

    p.autoCashEl.addEventListener('change', () => {
      p.autoCash = p.autoCashEl.checked;
    });
  });

  document.querySelectorAll('.chip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.panel);
      const p = panels[idx];
      if (btn.dataset.action === 'allin') {
        if (userState.balance < 1000) {
          showToast('Không đủ số dư để ALL-IN!', 'error');
          return;
        }
        p.amount = userState.balance;
      } else {
        const addAmt = Number(btn.dataset.amount);
        const current = parseBetInput(p.inputEl.value) || p.amount || 0;
        p.amount = current + addAmt;
      }
      p.inputEl.value = fmtNum(p.amount);
      playTone(520, 0.04, 'sine', 0.04);
    });
  });

  document.querySelectorAll('.step-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.panel);
      const action = btn.dataset.action;
      const p = panels[idx];
      if (action === 'reset') {
        p.amount = 10000;
      } else {
        const current = parseBetInput(p.inputEl.value) || p.amount;
        p.amount = Math.max(1000, current - 10000);
      }
      p.inputEl.value = fmtNum(p.amount);
      playTone(460, 0.04, 'sine', 0.04);
    });
  });

  // ==================== AUTO CASHOUT MODAL PICKER ====================
  const autoModal = document.getElementById('auto-modal');
  const pickerPreviewEl = document.getElementById('picker-preview');
  const intWheelEl = document.getElementById('int-wheel');
  const decWheelEl = document.getElementById('dec-wheel');
  let activePickerPanel = 0;
  let pickerInt = 2;
  let pickerDec = 0;

  function renderPickerWheels() {
    const val = (pickerInt + pickerDec / 100).toFixed(2);
    pickerPreviewEl.textContent = `${val}X`;

    intWheelEl.innerHTML = '';
    for (let offset = -2; offset <= 2; offset++) {
      const v = pickerInt + offset;
      const cell = document.createElement('div');
      cell.className = `wheel-cell ${offset === 0 ? 'active' : ''}`;
      if (v >= 1 && v <= 99) {
        cell.textContent = String(v);
        cell.addEventListener('click', () => {
          pickerInt = v;
          if (pickerInt === 1 && pickerDec < 1) pickerDec = 1;
          renderPickerWheels();
        });
      }
      intWheelEl.appendChild(cell);
    }

    decWheelEl.innerHTML = '';
    for (let offset = -2; offset <= 2; offset++) {
      const v = (pickerDec + offset + 100) % 100;
      const cell = document.createElement('div');
      cell.className = `wheel-cell ${offset === 0 ? 'active' : ''}`;
      cell.textContent = '.' + String(v).padStart(2, '0');
      cell.addEventListener('click', () => {
        pickerDec = v;
        if (pickerInt === 1 && pickerDec < 1) pickerDec = 1;
        renderPickerWheels();
      });
      decWheelEl.appendChild(cell);
    }
  }

  document.querySelectorAll('.auto-mult-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      activePickerPanel = Number(btn.dataset.panel);
      const cur = panels[activePickerPanel].autoCashMult;
      pickerInt = Math.floor(cur);
      pickerDec = Math.round((cur - pickerInt) * 100);
      renderPickerWheels();
      autoModal.classList.remove('hidden');
    });
  });

  document.getElementById('int-prev').addEventListener('click', () => {
    pickerInt = Math.max(1, pickerInt - 1);
    if (pickerInt === 1 && pickerDec < 1) pickerDec = 1;
    renderPickerWheels();
  });
  document.getElementById('int-next').addEventListener('click', () => {
    pickerInt = Math.min(99, pickerInt + 1);
    renderPickerWheels();
  });
  document.getElementById('dec-prev').addEventListener('click', () => {
    pickerDec = (pickerDec - 1 + 100) % 100;
    if (pickerInt === 1 && pickerDec < 1) pickerDec = 1;
    renderPickerWheels();
  });
  document.getElementById('dec-next').addEventListener('click', () => {
    pickerDec = (pickerDec + 1) % 100;
    if (pickerInt === 1 && pickerDec < 1) pickerDec = 1;
    renderPickerWheels();
  });

  document.getElementById('btn-picker-reset').addEventListener('click', () => {
    pickerInt = 2;
    pickerDec = 0;
    renderPickerWheels();
  });

  document.getElementById('btn-picker-save').addEventListener('click', () => {
    const val = Math.max(1.01, +(pickerInt + pickerDec / 100).toFixed(2));
    panels[activePickerPanel].autoCashMult = val;
    panels[activePickerPanel].autoMultValEl.textContent = val.toFixed(2);
    autoModal.classList.add('hidden');
  });

  document.getElementById('btn-close-auto-modal').addEventListener('click', () => {
    autoModal.classList.add('hidden');
  });
  autoModal.addEventListener('click', e => {
    if (e.target === autoModal) autoModal.classList.add('hidden');
  });

  // ==================== ROUND LIFECYCLE ====================
  function startWaitingPhase() {
    game.phase = 'waiting';
    game.roundId += 1;
    game.phaseStart = performance.now();
    game.multiplier = 1.00;
    game.particles = [];
    game.shockwave = null;

    roundIdEl.textContent = `#${game.roundId}`;
    multiplierEl.classList.remove('crashed');
    multiplierEl.classList.add('hidden');
    phaseStatusEl.classList.add('hidden');
    waitingBoxEl.classList.remove('hidden');

    // Convert queued bets or auto-bets into active bets
    panels.forEach(p => {
      p.activeBet = 0;
      p.cashedOut = false;
      p.cashoutMult = 0;
      if (p.queuedBet > 0) {
        p.activeBet = p.queuedBet;
        p.queuedBet = 0;
        userState.totalBets += 1;
      } else if (p.autoBet) {
        const amt = parseBetInput(p.inputEl.value) || p.amount;
        if (amt >= 1000 && userState.balance >= amt) {
          placeBetNow(p, amt);
        } else if (userState.balance < amt) {
          p.autoBet = false;
          p.autoBetEl.checked = false;
          showToast('Không đủ tiền bật Auto cược!', 'error');
        }
      }
    });

    spawnBotsForRound();
    updateBetButtons();
  }

  function startFlyingPhase() {
    game.phase = 'flying';
    game.phaseStart = performance.now();
    game.crashPoint = generateCrashPoint();
    game.multiplier = 1.00;
    game.enemyBullets = [];
    game.crashLaser = null;
    game.nextFakeShotAt = performance.now() + 4200 + Math.random() * 3500;

    waitingBoxEl.classList.add('hidden');
    phaseStatusEl.classList.add('hidden');
    multiplierEl.classList.remove('hidden', 'crashed');
    multiplierEl.textContent = '1.00x';
    updateBetButtons();
  }

  function triggerCrash() {
    game.phase = 'crashed';
    game.phaseStart = performance.now();
    game.multiplier = game.crashPoint;

    multiplierEl.textContent = `${game.crashPoint.toFixed(2)}x`;
    multiplierEl.classList.add('crashed');
    phaseStatusEl.classList.remove('hidden');

    userState.history.unshift(game.crashPoint);
    if (userState.history.length > 60) userState.history.pop();
    renderHistory();
    syncBalanceAndStats();
    updateBetButtons();
    playLaserSound();
    playExplosionSound();

    // Spawn huge green laser from fixed corner jet + explosion particles at F-35
    const { px, py } = getPlaneScreenPos();
    const { ex, ey } = getEnemyPos(px, py);
    game.crashLaser = { x1: ex + 20, y1: ey - 2, x2: px, y2: py, life: 1.0 };
    game.shockwave = { x: px, y: py, r: 8, alpha: 1 };
    for (let i = 0; i < 42; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 6.0;
      game.particles.push({
        x: px,
        y: py,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        size: 2 + Math.random() * 4.5,
        color: Math.random() < 0.35 ? '#22ff66' : (Math.random() < 0.5 ? '#ef4444' : '#fbbf24')
      });
    }
  }

  // ==================== CANVAS DRAWING ====================
  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(300, Math.floor(rect.width * dpr));
    canvas.height = Math.max(220, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resizeCanvas);

  function getPlaneScreenPos() {
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 340;
    if (game.phase === 'waiting') {
      return { px: w * 0.14, py: h * 0.78, angle: -0.15 };
    }
    const elapsed = (performance.now() - game.phaseStart) / 1000;
    const progress = Math.min(1, elapsed / 7.5);
    const startX = w * 0.08;
    const endX = w * 0.80;
    const startY = h * 0.86;
    const endY = h * 0.22;

    const px = startX + (endX - startX) * (1 - Math.pow(1 - progress, 1.4));
    const py = startY - (startY - endY) * Math.pow(progress, 1.15);
    const angle = -0.22 - progress * 0.25;
    return { px, py, angle };
  }

  function drawPlane(x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Thruster flame
    const flicker = 12 + Math.random() * 10;
    const flameGrad = ctx.createLinearGradient(-22, 0, -22 - flicker, 0);
    flameGrad.addColorStop(0, '#fef08a');
    flameGrad.addColorStop(0.5, '#f97316');
    flameGrad.addColorStop(1, 'rgba(239,68,68,0)');
    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(-18, -4);
    ctx.lineTo(-18 - flicker, 0);
    ctx.lineTo(-18, 4);
    ctx.closePath();
    ctx.fill();

    // Fuselage
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(4, -7);
    ctx.lineTo(-20, -5);
    ctx.lineTo(-16, 4);
    ctx.lineTo(8, 5);
    ctx.closePath();
    ctx.fill();

    // Red/Amber accent stripe
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(-14, -2);
    ctx.lineTo(-14, 2);
    ctx.closePath();
    ctx.fill();

    // Wing & Tail
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(4, -2);
    ctx.lineTo(-12, -16);
    ctx.lineTo(-18, -16);
    ctx.lineTo(-8, -2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(-14, -4);
    ctx.lineTo(-24, -14);
    ctx.lineTo(-20, -2);
    ctx.closePath();
    ctx.fill();

    // Cockpit
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.ellipse(8, -3, 6, 2.5, 0.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function getEnemyPos(px, py) {
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 340;
    const ex = w * 0.10;
    const ey = h * 0.16;
    const aimAngle = Math.atan2(py - ey, px - ex);
    return { ex, ey, aimAngle };
  }

  function drawEnemyJet(x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const flicker = 8 + Math.random() * 7;
    ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
    ctx.beginPath();
    ctx.moveTo(-15, -3);
    ctx.lineTo(-15 - flicker, 0);
    ctx.lineTo(-15, 3);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(2, -6);
    ctx.lineTo(-16, -4);
    ctx.lineTo(-13, 4);
    ctx.lineTo(6, 4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(2, -1);
    ctx.lineTo(-10, -13);
    ctx.lineTo(-15, -13);
    ctx.lineTo(-7, -1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#22ff66';
    ctx.beginPath();
    ctx.arc(20, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawScene(now) {
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 340;
    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    const gridSize = 48;
    for (let gx = 0; gx < w; gx += gridSize) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Moving stars
    const speedFactor = game.phase === 'flying' ? 2.8 : 0.35;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    game.stars.forEach(s => {
      s.x -= s.speed * 0.004 * speedFactor;
      if (s.x < 0) {
        s.x = 1;
        s.y = Math.random();
      }
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    });

    if (game.phase === 'flying') {
      const { px, py, angle } = getPlaneScreenPos();
      const startX = w * 0.08;
      const startY = h * 0.86;
      const ctrlX = startX + (px - startX) * 0.55;
      const ctrlY = startY;

      // Area under curve
      const grad = ctx.createLinearGradient(0, py, 0, startY);
      grad.addColorStop(0, 'rgba(239, 68, 68, 0.38)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, px, py);
      ctx.lineTo(px, startY);
      ctx.closePath();
      ctx.fill();

      // Red curve line
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, px, py);
      ctx.stroke();

      // Fixed corner enemy fighter aimed at F-35
      const { ex, ey, aimAngle } = getEnemyPos(px, py);
      drawEnemyJet(ex, ey, aimAngle);

      // Rare fake-out yellow warning shots (not spammed)
      if (now >= game.nextFakeShotAt) {
        game.nextFakeShotAt = now + 4500 + Math.random() * 3800;
        for (let b = 0; b < 3; b++) {
          const spreadY = (Math.random() - 0.5) * 34;
          const dx = (px - ex) + 30;
          const dy = (py - ey) + spreadY;
          const len = Math.hypot(dx, dy) || 1;
          game.enemyBullets.push({
            x: ex + 20 + b * 12,
            y: ey + (Math.random() - 0.5) * 4,
            vx: (dx / len) * 11.5,
            vy: (dy / len) * 11.5,
            life: 1
          });
        }
        playTone(720, 0.05, 'square', 0.04, 360);
      }

      for (let i = game.enemyBullets.length - 1; i >= 0; i--) {
        const blt = game.enemyBullets[i];
        blt.x += blt.vx;
        blt.y += blt.vy;
        blt.life -= 0.032;
        if (blt.life <= 0) {
          game.enemyBullets.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(250, 204, 21, ${blt.life})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(blt.x, blt.y);
        ctx.lineTo(blt.x - blt.vx * 1.8, blt.y - blt.vy * 1.8);
        ctx.stroke();
      }

      drawPlane(px, py, angle);
    } else if (game.phase === 'waiting') {
      const { px, py, angle } = getPlaneScreenPos();
      const bob = Math.sin(now / 260) * 3;
      drawPlane(px, py + bob, angle);
    }

    // Massive thick green crash laser beam
    if (game.crashLaser) {
      const l = game.crashLaser;
      ctx.save();
      ctx.globalAlpha = l.life;
      ctx.strokeStyle = 'rgba(34, 255, 102, 0.42)';
      ctx.lineWidth = 34;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();

      ctx.strokeStyle = '#22ff66';
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      ctx.restore();

      l.life -= 0.04;
      if (l.life <= 0) game.crashLaser = null;
    }

    // Explosion particles & shockwave
    if (game.shockwave) {
      game.shockwave.r += 4.2;
      game.shockwave.alpha *= 0.92;
      ctx.strokeStyle = `rgba(248, 113, 113, ${game.shockwave.alpha})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(game.shockwave.x, game.shockwave.y, game.shockwave.r, 0, Math.PI * 2);
      ctx.stroke();
      if (game.shockwave.alpha < 0.03) game.shockwave = null;
    }

    for (let i = game.particles.length - 1; i >= 0; i--) {
      const pt = game.particles[i];
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.life -= 0.025;
      if (pt.life <= 0) {
        game.particles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = pt.life;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // ==================== MAIN ANIMATION LOOP ====================
  function loop(now) {
    if (gameScreen.classList.contains('active')) {
      const elapsed = now - game.phaseStart;

      if (game.phase === 'waiting') {
        const pct = Math.max(0, 100 - (elapsed / WAITING_DURATION) * 100);
        waitingBarFillEl.style.width = `${pct}%`;
        if (elapsed >= WAITING_DURATION) {
          startFlyingPhase();
        }
      } else if (game.phase === 'flying') {
        const sec = elapsed / 1000;
        game.multiplier = Math.floor(Math.exp(0.072 * sec) * 100) / 100;

        if (game.multiplier >= game.crashPoint) {
          triggerCrash();
        } else {
          multiplierEl.textContent = `${game.multiplier.toFixed(2)}x`;

          // Check auto cashout for user panels
          panels.forEach(p => {
            if (p.activeBet > 0 && !p.cashedOut && p.autoCash && game.multiplier >= p.autoCashMult) {
              cashOutPanel(p, p.autoCashMult);
            }
          });

          // Check bot cashouts
          let botChanged = false;
          game.bots.forEach(b => {
            if (!b.cashedOut && game.multiplier >= b.targetMult) {
              b.cashedOut = true;
              b.cashMult = b.targetMult;
              botChanged = true;
            }
          });
          if (botChanged) renderPlayersList();

          updateBetButtons();
        }
      } else if (game.phase === 'crashed') {
        if (elapsed >= CRASHED_PAUSE) {
          startWaitingPhase();
        }
      }

      drawScene(now);
    }

    requestAnimationFrame(loop);
  }

  // ==================== INIT ====================
  syncBalanceAndStats();
  renderHistory();

  // ==================== DRAGGABLE FLOATING ICON & TÀI XỈU MINI GAME ====================
  const floatingBtn = document.getElementById('floating-minigame-btn');
  const fmStatusPill = document.getElementById('fm-status-pill');
  const txPopup = document.getElementById('taixiu-popup');
  const txDragHandle = document.getElementById('tx-drag-handle');

  function makeDraggable(el, handleEl, onClickWithoutDrag) {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    handleEl.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = el.getBoundingClientRect();
      origLeft = rect.left;
      origTop = rect.top;
      el.style.left = `${origLeft}px`;
      el.style.top = `${origTop}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.transform = 'none';
      handleEl.setPointerCapture(e.pointerId);
    });

    handleEl.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
      if (moved) {
        // nếu có khung chat nằm bên hông (màn rộng) thì chừa chỗ cho nó khi kéo
        const sideChat = el.querySelector(':scope > .tx-chat');
        const extraW = sideChat && getComputedStyle(sideChat).position === 'absolute' ? sideChat.offsetWidth + 12 : 0;
        const maxLeft = window.innerWidth - el.offsetWidth - extraW;
        const maxTop = window.innerHeight - el.offsetHeight;
        el.style.left = `${Math.max(0, Math.min(maxLeft, origLeft + dx))}px`;
        el.style.top = `${Math.max(0, Math.min(maxTop, origTop + dy))}px`;
      }
    });

    handleEl.addEventListener('pointerup', e => {
      if (!dragging) return;
      dragging = false;
      try { handleEl.releasePointerCapture(e.pointerId); } catch (_) {}
      if (!moved && onClickWithoutDrag) onClickWithoutDrag();
    });
  }

  makeDraggable(floatingBtn, floatingBtn, () => {
    txPopup.classList.toggle('hidden');
  });
  makeDraggable(txPopup, txDragHandle, null);

  // Làm mờ tối nền phía sau khi mở Tài Xỉu để tập trung vào minigame
  const txScrim = document.getElementById('tx-scrim');
  const syncTxScrim = () => txScrim.classList.toggle('show', !txPopup.classList.contains('hidden'));
  new MutationObserver(syncTxScrim).observe(txPopup, { attributes: true, attributeFilter: ['class'] });
  syncTxScrim();

  document.getElementById('tx-btn-close').addEventListener('click', () => {
    txPopup.classList.add('hidden');
  });

  // Tài Xỉu State & Logic
  // Chỉ phát tiếng / hiện popup Tài Xỉu khi đang mở bảng, hoặc khi mình có cược trong ván này
  const txIsOpen = () => !txPopup.classList.contains('hidden');
  const txIsActive = () => txIsOpen() || tx.myBets.length > 0;
  const TX_BET_SECONDS = 30;
  const TX_RESULT_SECONDS = 12; // Extra delay after result for Mở Bát
  const TX_PAYOUT = 1.98;       // Đặt 1K thắng nhận 1.98K (nhà cái thu phí 2%)

  const tx = {
    roundId: 4239434,
    phase: 'betting',
    secondsLeft: TX_BET_SECONDS,
    selectedSide: null,
    pendingAmount: 0,
    betTai: 0,
    betXiu: 0,
    poolTai: 420150000,
    poolXiu: 398420000,
    playersTai: 1420,
    playersXiu: 1385,
    moBat: true,
    revealed: false,
    myBets: [],
    dice: [3, 3, 5],
    visibleDiceLines: [true, true, true],
    history: [
      { round: 4239433, dice: [3, 3, 5], sum: 11, res: 'tai' },
      { round: 4239432, dice: [1, 2, 4], sum: 7, res: 'xiu' },
      { round: 4239431, dice: [5, 4, 3], sum: 12, res: 'tai' },
      { round: 4239430, dice: [2, 2, 5], sum: 9, res: 'xiu' },
      { round: 4239429, dice: [6, 4, 2], sum: 12, res: 'tai' },
      { round: 4239428, dice: [1, 1, 3], sum: 5, res: 'xiu' },
      { round: 4239427, dice: [4, 4, 3], sum: 11, res: 'tai' },
      { round: 4239426, dice: [6, 5, 3], sum: 14, res: 'tai' },
      { round: 4239425, dice: [2, 3, 5], sum: 10, res: 'xiu' },
      { round: 4239424, dice: [3, 3, 4], sum: 10, res: 'xiu' },
      { round: 4239423, dice: [5, 3, 3], sum: 11, res: 'tai' },
      { round: 4239422, dice: [2, 4, 4], sum: 10, res: 'xiu' },
      { round: 4239421, dice: [6, 3, 3], sum: 12, res: 'tai' },
      { round: 4239420, dice: [1, 3, 3], sum: 7, res: 'xiu' }
    ]
  };

  const txRoundIdEl = document.getElementById('tx-round-id');
  const txTimerEl = document.getElementById('tx-timer');
  const txDiceGroupEl = document.getElementById('tx-dice-group');
  const txLidEl = document.getElementById('tx-lid');
  const txResultTextEl = document.getElementById('tx-result-text');
  const txSideTaiEl = document.getElementById('tx-side-tai');
  const txSideXiuEl = document.getElementById('tx-side-xiu');
  const txPickTaiBtn = document.getElementById('tx-pick-tai');
  const txPickXiuBtn = document.getElementById('tx-pick-xiu');
  const txTaiPlayersEl = document.getElementById('tx-tai-players');
  const txXiuPlayersEl = document.getElementById('tx-xiu-players');
  const txTaiPoolEl = document.getElementById('tx-tai-pool');
  const txXiuPoolEl = document.getElementById('tx-xiu-pool');
  const txTaiMyBetEl = document.getElementById('tx-tai-mybet');
  const txXiuMyBetEl = document.getElementById('tx-xiu-mybet');
  const txSelectedSideLabelEl = document.getElementById('tx-selected-side-label');
  const txPendingAmountEl = document.getElementById('tx-pending-amount');
  const txHistoryDotsEl = document.getElementById('tx-history-dots');
  const txHistoryModalEl = document.getElementById('tx-history-modal');
  const txChartSummaryEl = document.getElementById('tx-chart-summary');
  const txSumCanvas = document.getElementById('tx-sum-chart');
  const txDiceCanvas = document.getElementById('tx-dice-chart');
  const txBtnHand = document.getElementById('tx-btn-hand');
  const svgHandOn = document.getElementById('svg-hand-on');
  const svgHandOff = document.getElementById('svg-hand-off');

  function createDiceSvg(val) {
    const pips = {
      1: [[16, 16]],
      2: [[9, 9], [23, 23]],
      3: [[9, 9], [16, 16], [23, 23]],
      4: [[9, 9], [23, 9], [9, 23], [23, 23]],
      5: [[9, 9], [23, 9], [16, 16], [9, 23], [23, 23]],
      6: [[9, 8], [23, 8], [9, 16], [23, 16], [9, 24], [23, 24]]
    }[val] || [[16, 16]];

    const circles = pips.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="3.1" fill="#fff"/>`).join('');
    return `<svg viewBox="0 0 32 32" width="32" height="32">
      <rect x="1" y="1" width="30" height="30" rx="6" fill="#dc2626" stroke="#fca5a5" stroke-width="1.2"/>
      ${circles}
    </svg>`;
  }

  function drawTxCharts() {
    const recent = tx.history.slice(0, 16).reverse();
    if (!recent.length) return;
    const latest = recent[recent.length - 1];
    const phaseLabel = tx.phase === 'betting' ? `Phiên #${tx.roundId}: ${tx.secondsLeft}s` : `Phiên #${tx.roundId}: Đang mở bát`;
    txChartSummaryEl.textContent = `Gần nhất #${latest.round}: ${latest.res === 'tai' ? 'TÀI' : 'XỈU'} (${latest.dice.join('-')})  •  ${phaseLabel}`;

    // 1. Sum Chart (3 - 18)
    const sCtx = txSumCanvas.getContext('2d');
    const sw = txSumCanvas.width;
    const sh = txSumCanvas.height;
    sCtx.clearRect(0, 0, sw, sh);

    const padL = 26, padR = 14, padT = 14, padB = 14;
    const plotW = sw - padL - padR;
    const plotH = sh - padT - padB;

    sCtx.strokeStyle = 'rgba(255,255,255,0.12)';
    sCtx.fillStyle = '#94a3b8';
    sCtx.font = '10px system-ui';
    [3, 6, 9, 12, 15, 18].forEach(val => {
      const y = padT + plotH - ((val - 3) / 15) * plotH;
      sCtx.beginPath();
      sCtx.moveTo(padL, y);
      sCtx.lineTo(sw - padR, y);
      sCtx.stroke();
      sCtx.fillText(String(val), 4, y + 3);
    });

    const stepX = recent.length > 1 ? plotW / (recent.length - 1) : plotW;
    sCtx.strokeStyle = 'rgba(255,255,255,0.75)';
    sCtx.lineWidth = 1.6;
    sCtx.beginPath();
    recent.forEach((h, i) => {
      const x = padL + i * stepX;
      const y = padT + plotH - ((h.sum - 3) / 15) * plotH;
      if (i === 0) sCtx.moveTo(x, y);
      else sCtx.lineTo(x, y);
    });
    sCtx.stroke();

    recent.forEach((h, i) => {
      const x = padL + i * stepX;
      const y = padT + plotH - ((h.sum - 3) / 15) * plotH;
      const isNewest = i === recent.length - 1;
      if (isNewest) {
        sCtx.beginPath();
        sCtx.arc(x, y, 11.5, 0, Math.PI * 2);
        sCtx.strokeStyle = 'rgba(34, 197, 94, 0.75)';
        sCtx.lineWidth = 2;
        sCtx.stroke();
      }
      sCtx.beginPath();
      sCtx.arc(x, y, 8.5, 0, Math.PI * 2);
      sCtx.fillStyle = h.res === 'tai' ? '#0f172a' : '#f8fafc';
      sCtx.fill();
      sCtx.lineWidth = 1.5;
      sCtx.strokeStyle = h.res === 'tai' ? '#fbbf24' : '#94a3b8';
      sCtx.stroke();
      sCtx.fillStyle = h.res === 'tai' ? '#fbbf24' : '#0f172a';
      sCtx.font = 'bold 9px system-ui';
      sCtx.textAlign = 'center';
      sCtx.textBaseline = 'middle';
      sCtx.fillText(String(h.sum), x, y + 0.5);
    });
    sCtx.textAlign = 'left';
    sCtx.textBaseline = 'alphabetic';

    // 2. 3-Dice Chart (1 - 6)
    const dCtx = txDiceCanvas.getContext('2d');
    const dw = txDiceCanvas.width;
    const dh = txDiceCanvas.height;
    dCtx.clearRect(0, 0, dw, dh);
    const dPlotH = dh - padT - padB;

    dCtx.strokeStyle = 'rgba(255,255,255,0.12)';
    dCtx.fillStyle = '#94a3b8';
    dCtx.font = '10px system-ui';
    [1, 2, 3, 4, 5, 6].forEach(val => {
      const y = padT + dPlotH - ((val - 1) / 5) * dPlotH;
      dCtx.beginPath();
      dCtx.moveTo(padL, y);
      dCtx.lineTo(dw - padR, y);
      dCtx.stroke();
      dCtx.fillText(String(val), 8, y + 3);
    });

    const dieColors = ['#c026d3', '#eab308', '#ef4444'];
    [0, 1, 2].forEach(dieIdx => {
      if (!tx.visibleDiceLines[dieIdx]) return;
      const clr = dieColors[dieIdx];
      dCtx.strokeStyle = clr;
      dCtx.lineWidth = 1.8;
      dCtx.beginPath();
      recent.forEach((h, i) => {
        const x = padL + i * stepX;
        const y = padT + dPlotH - ((h.dice[dieIdx] - 1) / 5) * dPlotH;
        if (i === 0) dCtx.moveTo(x, y);
        else dCtx.lineTo(x, y);
      });
      dCtx.stroke();

      recent.forEach((h, i) => {
        const x = padL + i * stepX;
        const y = padT + dPlotH - ((h.dice[dieIdx] - 1) / 5) * dPlotH;
        dCtx.beginPath();
        dCtx.arc(x, y, 4, 0, Math.PI * 2);
        dCtx.fillStyle = clr;
        dCtx.fill();
      });
    });
  }

  function renderTxHistory() {
    txHistoryDotsEl.innerHTML = '';
    tx.history.slice(0, 14).forEach(h => {
      const dot = document.createElement('span');
      dot.className = `tx-dot ${h.res}`;
      dot.title = `#${h.round}: ${h.sum} (${h.res === 'tai' ? 'TÀI' : 'XỈU'})`;
      txHistoryDotsEl.appendChild(dot);
    });
    drawTxCharts();
  }

  function renderTxUI() {
    txRoundIdEl.textContent = `#${tx.roundId}`;
    txTaiPlayersEl.textContent = String(tx.playersTai);
    txXiuPlayersEl.textContent = String(tx.playersXiu);
    txTaiPoolEl.textContent = fmtNum(tx.poolTai);
    txXiuPoolEl.textContent = fmtNum(tx.poolXiu);
    // Xanh = đã đặt hẳn. Xám trong box = đang chọn, chưa bấm ĐẶT CƯỢC.
    const myBetHtml = (bet, side) => {
      const confirmed = bet > 0 ? `<span class="tx-mybet-confirmed">${fmtNum(bet)}</span>` : '';
      const showPending = tx.phase === 'betting' && tx.selectedSide === side && tx.pendingAmount > 0;
      const pending = showPending
        ? `<span class="tx-mybet-pending">${bet > 0 ? '+' : ''}${fmtNum(tx.pendingAmount)}</span>`
        : '';
      return confirmed + pending;
    };
    txTaiMyBetEl.innerHTML = myBetHtml(tx.betTai, 'tai');
    txXiuMyBetEl.innerHTML = myBetHtml(tx.betXiu, 'xiu');

    txSideTaiEl.classList.toggle('selected', tx.selectedSide === 'tai');
    txSideXiuEl.classList.toggle('selected', tx.selectedSide === 'xiu');
    txPickTaiBtn.textContent = tx.selectedSide === 'tai' ? '✓ ĐÃ CHỌN' : 'ĐẶT CƯỢC';
    txPickXiuBtn.textContent = tx.selectedSide === 'xiu' ? '✓ ĐÃ CHỌN' : 'ĐẶT CƯỢC';

    txSelectedSideLabelEl.textContent = tx.selectedSide === 'tai' ? 'TÀI' : (tx.selectedSide === 'xiu' ? 'XỈU' : 'Chưa chọn cửa');
    txPendingAmountEl.textContent = fmtNum(tx.pendingAmount);

    if (tx.phase === 'betting') {
      txTimerEl.classList.remove('hidden');
      txDiceGroupEl.classList.add('hidden');
      txLidEl.classList.add('hidden');
      txTimerEl.textContent = String(tx.secondsLeft).padStart(2, '0');
      fmStatusPill.textContent = String(tx.secondsLeft);
      fmStatusPill.classList.remove('is-tai', 'is-xiu');
    }

    if (!txHistoryModalEl.classList.contains('hidden')) {
      const latest = tx.history[0];
      if (latest) {
        const phaseLabel = tx.phase === 'betting' ? `Phiên #${tx.roundId}: ${tx.secondsLeft}s` : `Phiên #${tx.roundId}: Đang mở bát`;
        txChartSummaryEl.textContent = `Gần nhất #${latest.round}: ${latest.res === 'tai' ? 'TÀI' : 'XỈU'} (${latest.dice.join('-')})  •  ${phaseLabel}`;
      }
    }
  }

  // Hand (Mở Bát) toggle
  txBtnHand.addEventListener('click', () => {
    tx.moBat = !tx.moBat;
    svgHandOn.classList.toggle('hidden', !tx.moBat);
    svgHandOff.classList.toggle('hidden', tx.moBat);
    txBtnHand.classList.toggle('off', !tx.moBat);
    showToast(tx.moBat ? 'Đã BẬT chế độ Tự Mở Bát' : 'Đã TẮT Mở Bát (mở thẳng kết quả)', '');
  });

  // 1:1 Apple-style Draggable Bowl Lid (Mở Bát)
  let lidState = { dragging: false, x: 0, y: 0, startX: 0, startY: 0, vx: 0, vy: 0, lastT: 0 };

  txLidEl.addEventListener('pointerdown', e => {
    if (tx.phase !== 'result' || tx.revealed) return;
    lidState.dragging = true;
    lidState.startX = e.clientX - lidState.x;
    lidState.startY = e.clientY - lidState.y;
    lidState.vx = 0;
    lidState.vy = 0;
    lidState.lastT = performance.now();
    txLidEl.style.transition = 'none';
    txLidEl.setPointerCapture(e.pointerId);
  });

  txLidEl.addEventListener('pointermove', e => {
    if (!lidState.dragging) return;
    const now = performance.now();
    const dt = Math.max(8, now - lidState.lastT);
    const nx = e.clientX - lidState.startX;
    const ny = e.clientY - lidState.startY;
    lidState.vx = ((nx - lidState.x) / dt) * 1000;
    lidState.vy = ((ny - lidState.y) / dt) * 1000;
    lidState.x = nx;
    lidState.y = ny;
    lidState.lastT = now;
    txLidEl.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
  });

  txLidEl.addEventListener('pointerup', e => {
    if (!lidState.dragging) return;
    lidState.dragging = false;
    try { txLidEl.releasePointerCapture(e.pointerId); } catch (_) {}

    // Apple momentum projection
    const projX = lidState.x + (lidState.vx / 1000) * (0.99 / (1 - 0.99));
    const projY = lidState.y + (lidState.vy / 1000) * (0.99 / (1 - 0.99));
    const dist = Math.hypot(projX, projY);

    if (dist > 68) {
      txLidEl.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease';
      txLidEl.style.transform = `translate3d(${projX * 1.4}px, ${projY * 1.4}px, 0)`;
      txLidEl.style.opacity = '0';
      setTimeout(() => {
        txLidEl.classList.add('hidden');
        txLidEl.style.opacity = '1';
      }, 220);
      revealTaiXiuResult();
    } else {
      lidState.x = 0;
      lidState.y = 0;
      txLidEl.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
      txLidEl.style.transform = 'translate3d(0, 0, 0)';
    }
  });

  document.querySelectorAll('.tx-die-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.die);
      tx.visibleDiceLines[idx] = !tx.visibleDiceLines[idx];
      btn.classList.toggle('active', tx.visibleDiceLines[idx]);
      drawTxCharts();
    });
  });

  txPickTaiBtn.addEventListener('click', () => {
    tx.selectedSide = tx.selectedSide === 'tai' ? null : 'tai';
    renderTxUI();
  });
  txPickXiuBtn.addEventListener('click', () => {
    tx.selectedSide = tx.selectedSide === 'xiu' ? null : 'xiu';
    renderTxUI();
  });

  document.querySelectorAll('.tx-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!tx.selectedSide) tx.selectedSide = 'tai';
      tx.pendingAmount += Number(btn.dataset.val);
      playTone(540, 0.04, 'sine', 0.05);
      renderTxUI();
    });
  });

  document.getElementById('tx-btn-allin').addEventListener('click', () => {
    if (!tx.selectedSide) tx.selectedSide = 'tai';
    tx.pendingAmount = userState.balance;
    renderTxUI();
  });

  document.getElementById('tx-btn-cancel').addEventListener('click', () => {
    tx.pendingAmount = 0;
    renderTxUI();
  });

  document.getElementById('tx-btn-confirm').addEventListener('click', () => {
    if (tx.phase !== 'betting') {
      showToast('Hết thời gian đặt cược Tài Xỉu!', 'error');
      return;
    }
    if (!tx.selectedSide) {
      showToast('Hãy chọn cửa TÀI hoặc XỈU!', 'error');
      return;
    }
    if (tx.pendingAmount < 1000) {
      showToast('Tiền cược tối thiểu 1,000!', 'error');
      return;
    }
    if (userState.balance < tx.pendingAmount) {
      showToast('Không đủ số dư!', 'error');
      return;
    }

    userState.balance -= tx.pendingAmount;
    userState.totalBets += 1;
    // start = vị trí của tiền mình trong hàng đợi của cửa (tiền vào trước nằm trước)
    const isTai = tx.selectedSide === 'tai';
    tx.myBets.push({ side: tx.selectedSide, start: isTai ? tx.poolTai : tx.poolXiu, amt: tx.pendingAmount });
    if (isTai) {
      tx.betTai += tx.pendingAmount;
      tx.poolTai += tx.pendingAmount;
    } else {
      tx.betXiu += tx.pendingAmount;
      tx.poolXiu += tx.pendingAmount;
    }
    tx.pendingAmount = 0;
    syncBalanceAndStats();
    playTone(620, 0.06, 'triangle', 0.08);
    renderTxUI();
  });

  document.getElementById('tx-btn-history').addEventListener('click', () => {
    txHistoryModalEl.classList.toggle('hidden');
    if (!txHistoryModalEl.classList.contains('hidden')) drawTxCharts();
  });
  document.getElementById('tx-close-history').addEventListener('click', () => {
    txHistoryModalEl.classList.add('hidden');
  });

  // ==================== POPUP THÔNG BÁO TÀI XỈU ====================
  const txNotifyStack = document.createElement('div');
  txNotifyStack.className = 'tx-notify-stack';
  document.body.appendChild(txNotifyStack);

  function showTxNotify({ type, title, amount, lines = [] }) {
    const card = document.createElement('div');
    card.className = `tx-notify ${type}`;
    card.innerHTML = `
      <div class="tx-notify-title">${title}</div>
      ${amount ? `<div class="tx-notify-amount">${amount}</div>` : ''}
      ${lines.map(l => `<div class="tx-notify-line">${l}</div>`).join('')}
    `;
    const close = () => {
      if (!card.isConnected) return;
      card.classList.add('leaving');
      setTimeout(() => card.remove(), 260);
    };
    card.addEventListener('click', close);
    txNotifyStack.appendChild(card);
    setTimeout(close, 5000);
  }

  // Cân cửa: chốt cược khi hết giờ. Cửa nào nhiều tiền hơn thì phần dư được hoàn lại.
  // Giả định người chơi là người đặt cuối cùng nên phần hoàn lấy từ tiền của mình trước.
  function balanceTxPools() {
    const matched = Math.min(tx.poolTai, tx.poolXiu);
    const excessTai = tx.poolTai - matched;
    const excessXiu = tx.poolXiu - matched;

    // Phần dư luôn lấy từ những cược đặt SAU CÙNG của cửa đó. Tiền mình nằm ở đoạn
    // [start, start+amt] của hàng đợi, nên đặt càng sớm càng ít bị hoàn.
    const refundFor = (side, poolEnd, excess, total) => {
      if (excess <= 0) return 0;
      let r = 0;
      tx.myBets.forEach(bt => {
        if (bt.side !== side) return;
        r += Math.max(0, bt.start + bt.amt - Math.max(bt.start, poolEnd - excess));
      });
      return Math.min(r, total);
    };
    const refundTai = refundFor('tai', tx.poolTai, excessTai, tx.betTai);
    const refundXiu = refundFor('xiu', tx.poolXiu, excessXiu, tx.betXiu);
    tx.poolTai = matched;
    tx.poolXiu = matched;

    const refund = refundTai + refundXiu;
    const excess = excessTai + excessXiu;
    if (refund <= 0) {
      // Không phải tiền của mình: chỉ báo gọn là cửa vừa được hoàn tiền cân cửa
      if (excess > 0) {
        if (txIsActive()) showTxNotify({ type: 'notice', title: 'Hoàn tiền cân cửa' });
        txChatReact('refund');
      }
      return;
    }

    tx.betTai -= refundTai;
    tx.betXiu -= refundXiu;
    userState.balance += refund;
    syncBalanceAndStats();
    if (txIsActive()) playRefundSound();
    // Của mình bị hoàn: hiện số tiền
    showTxNotify({ type: 'refund', title: 'Hoàn tiền cân cửa', amount: `+${fmtNum(refund)}` });
    txChatReact('myrefund');
  }

  function revealTaiXiuResult() {
    if (tx.revealed) return;
    tx.revealed = true;
    const [d1, d2, d3] = tx.dice;
    const sum = d1 + d2 + d3;
    const res = sum >= 11 ? 'tai' : 'xiu';

    txSideTaiEl.classList.toggle('winner', res === 'tai');
    txSideXiuEl.classList.toggle('winner', res === 'xiu');
    txResultTextEl.textContent = `${res === 'tai' ? 'TÀI' : 'XỈU'} • ${sum} điểm (${d1}-${d2}-${d3})`;

    fmStatusPill.textContent = res === 'tai' ? 'TÀI' : 'XỈU';
    fmStatusPill.classList.remove('is-tai', 'is-xiu');
    fmStatusPill.classList.add(res === 'tai' ? 'is-tai' : 'is-xiu');

    const stake = res === 'tai' ? tx.betTai : tx.betXiu;
    if (stake > 0) {
      const winTotal = Math.round(stake * TX_PAYOUT);
      userState.balance += winTotal;
      syncBalanceAndStats();
      playCashoutSound(winTotal);
      showTxNotify({
        type: 'win',
        title: `THẮNG • ${res === 'tai' ? 'TÀI' : 'XỈU'} ${sum}`,
        amount: `+${fmtNum(winTotal)}`,
        lines: [`Tiền cược ${fmtNum(stake)} • Lãi ${fmtNum(winTotal - stake)}`, `Tỉ lệ ${TX_PAYOUT}x (đã trừ phí 2%)`]
      });
    }

    txChatReact('result', { res, sum });
    tx.history.unshift({ round: tx.roundId, dice: [d1, d2, d3], sum, res });
    if (tx.history.length > 30) tx.history.pop();
    renderTxHistory();
  }

  function rollTaiXiu() {
    balanceTxPools();
    renderTxUI();
    if (txIsActive()) playDiceRollSound(1.0);
    tx.phase = 'result';
    tx.revealed = false;
    tx.secondsLeft = TX_RESULT_SECONDS;
    txTimerEl.classList.add('hidden');
    txDiceGroupEl.classList.remove('hidden');
    txDiceGroupEl.classList.add('rolling');
    txResultTextEl.textContent = 'Đang lắc...';

    const animIv = setInterval(() => {
      const r1 = 1 + Math.floor(Math.random() * 6);
      const r2 = 1 + Math.floor(Math.random() * 6);
      const r3 = 1 + Math.floor(Math.random() * 6);
      txDiceGroupEl.innerHTML = createDiceSvg(r1) + createDiceSvg(r2) + createDiceSvg(r3);
    }, 100);

    setTimeout(() => {
      clearInterval(animIv);
      txDiceGroupEl.classList.remove('rolling');
      if (txIsActive()) playDiceLandSound();
      const d1 = 1 + Math.floor(Math.random() * 6);
      const d2 = 1 + Math.floor(Math.random() * 6);
      const d3 = 1 + Math.floor(Math.random() * 6);
      tx.dice = [d1, d2, d3];
      txDiceGroupEl.innerHTML = createDiceSvg(d1) + createDiceSvg(d2) + createDiceSvg(d3);

      if (tx.moBat) {
        lidState.x = 0;
        lidState.y = 0;
        txLidEl.style.transition = 'none';
        txLidEl.style.transform = 'translate3d(0, 0, 0)';
        txLidEl.style.opacity = '1';
        txLidEl.classList.remove('hidden');
        txResultTextEl.textContent = 'Kéo bát để mở!';
      } else {
        revealTaiXiuResult();
      }
    }, 1000);
  }

  function startNewTxRound() {
    tx.roundId += 1;
    tx.phase = 'betting';
    tx.revealed = false;
    tx.secondsLeft = TX_BET_SECONDS;
    tx.betTai = 0;
    tx.betXiu = 0;
    tx.myBets = [];
    tx.poolTai = 15000000 + Math.floor(Math.random() * 45000000);
    tx.poolXiu = 15000000 + Math.floor(Math.random() * 45000000);
    tx.playersTai = 180 + Math.floor(Math.random() * 220);
    tx.playersXiu = 180 + Math.floor(Math.random() * 220);
    txSideTaiEl.classList.remove('winner');
    txSideXiuEl.classList.remove('winner');
    txChatReact('newround');
    txLidEl.classList.add('hidden');
    txResultTextEl.textContent = '';
    renderTxUI();
  }

  setInterval(() => {
    if (tx.phase === 'betting') {
      tx.secondsLeft -= 1;
      if (tx.secondsLeft === 6) txChatReact('lastcall');
      tx.poolTai += Math.floor(Math.random() * 28000000);
      tx.poolXiu += Math.floor(Math.random() * 28000000);
      tx.playersTai += Math.floor(Math.random() * 65);
      tx.playersXiu += Math.floor(Math.random() * 65);
      // Thỉnh thoảng đại gia vào đặt rất lớn (100M tới vài tỷ) vào 1 cửa -> thường gây lệch cửa
      if (Math.random() < 0.07) {
        const whale = Math.round((100000000 + Math.pow(Math.random(), 2.2) * 3000000000) / 1000000) * 1000000;
        const whaleSide = Math.random() < 0.5 ? 'tai' : 'xiu';
        if (whaleSide === 'tai') { tx.poolTai += whale; tx.playersTai += 1; }
        else { tx.poolXiu += whale; tx.playersXiu += 1; }
        if (whale >= 400000000) txChatReact('whale', { side: whaleSide, amount: whale });
      }
      if (tx.secondsLeft <= 0) {
        rollTaiXiu();
      } else {
        renderTxUI();
      }
    } else {
      tx.secondsLeft -= 1;
      if (tx.secondsLeft <= 1 && !tx.revealed) {
        txLidEl.classList.add('hidden');
        revealTaiXiuResult();
      }
      if (tx.secondsLeft <= 0) {
        startNewTxRound();
      }
    }
  }, 1000);

  // ==================== CHAT TÀI XỈU (giả lập người thật) ====================
  const txChatMessagesEl = document.getElementById('tx-chat-messages');
  const txChatFormEl = document.getElementById('tx-chat-form');
  const txChatInputEl = document.getElementById('tx-chat-input');
  const txOnlineEl = document.getElementById('tx-online-count');

  const TX_CHAT_NAMES = BOT_NAMES.map(n => n.replace('...', '')).concat([
    'Hieu88', 'tuanvu', 'Lanh9x', 'Khoa123', 'Dat_hn', 'sonbk', 'Mai2k3', 'Trung69',
    'phatdz', 'Cuongg', 'Hoang77', 'lilbro', 'Nam_sg', 'ThanhTe', 'Quyen01'
  ]);

  const TX_CHAT_IDLE = [
    'cầu này bệt tài đc mấy tay r nhỉ', 'theo xỉu ae ơi', 'tài đi đm sao cứ xỉu mãi',
    'ai soi giúp cầu với', 'đang đẹp cầu 1-1 đó ae', 'bệt xỉu 4 tay r đó',
    'vừa húp tay tài ngon', 'đm cứ vào là nó đảo', 'all in xỉu luôn',
    'tay này tài chắc luôn', 'xỉu nha ae tin tao', 'đánh nhỏ thôi ae đừng tham',
    'hôm nay đen vcl', 'tài xỉu mà cầu nào chả gãy', 'cân cửa cái là mất tiền oan',
    'cược muộn bị hoàn hoài bực', 'nay ra toàn 3 nút ngu vl', 'mới nạp 500k bay hết r',
    'sắp ra bão r ae', 'hết tay này nghỉ', 'cay thật sự', 'ngon rồi ae ơi',
    'đặt sớm ít bị hoàn lắm', 'ae đánh tài hay xỉu thế', 'bịp quá trời', 'gỡ vốn thôi là nghỉ'
  ];
  const TX_CHAT_REPLY = ['ok bro', 'theo ông luôn', 'đm tin làm gì', 'haha', 'ừ', 'ok để tao xem', 'uh cũng đc', 'cẩn thận đó nha', 'vcl', 'đúng r'];
  const TX_CHAT_REACT = {
    taiWin: ['tài húp nhẹ', 'tài r ae ơi', 'ăn tài ngon vl', 'đúng tài luôn', 'thơm đm', 'húp'],
    xiuWin: ['xỉu húp nhẹ', 'xỉu r ae', 'ăn xỉu ngon', 'đúng xỉu luôn', 'ngon', 'thơm vcl'],
    taiLose: ['đm ra tài', 'gãy r đm', 'cay vcl theo xỉu mà', 'đúng lúc đổi cầu luôn', 'mất tay xỉu'],
    xiuLose: ['đm ra xỉu', 'gãy r đm', 'cay vcl theo tài mà', 'toang theo tài', 'mất tay tài'],
    refund: ['lại bị hoàn r', 'hoàn tiền cân cửa kìa', 'vừa bị trả lại 1 ít', 'đặt muộn nên bị hoàn', 'ơ hoàn tiền à'],
    myrefund: ['mày vào muộn bị hoàn r', 'hoàn của Bạn kìa', 'bị trả tiền à bro'],
    newround: ['phiên mới ae', 'ván mới theo ai', 'bắt đầu r', 'đặt sớm đi ae'],
    lastcall: ['sắp hết giờ r', 'nhanh tay ae ơi', 'còn mấy giây thôi', 'chốt cửa đi ae', 'vào lẹ đi']
  };

  function txChatAppend(user, text, isMe = false) {
    const last = txChatMessagesEl.lastElementChild;
    if (last && last.dataset.t === text && !isMe) return; // tránh 2 dòng giống hệt nhau
    const div = document.createElement('div');
    div.className = 'tx-chat-msg';
    div.dataset.t = text;
    div.innerHTML = `<span class="tx-chat-user ${isMe ? 'me' : ''}">${escapeHtml(user)}:</span><span>${escapeHtml(text)}</span>`;
    txChatMessagesEl.appendChild(div);
    while (txChatMessagesEl.children.length > 40) txChatMessagesEl.removeChild(txChatMessagesEl.firstChild);
    txChatMessagesEl.scrollTop = txChatMessagesEl.scrollHeight;
  }

  const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];
  const randomTxName = () => pickOne(TX_CHAT_NAMES);

  // vài bot "gõ" tin phản ứng với sự kiện, mỗi bot gõ lệch nhau như người thật
  function txChatSay(lines, count = 1, minDelay = 600, maxDelay = 4500) {
    for (let i = 0; i < count; i++) {
      setTimeout(() => txChatAppend(randomTxName(), pickOne(lines)), minDelay + Math.random() * (maxDelay - minDelay));
    }
  }

  function fmtBig(n) {
    return n >= 1e9 ? `${(n / 1e9).toFixed(1).replace('.0', '')} tỷ` : `${Math.round(n / 1e6)}tr`;
  }

  function txChatReact(kind, info = {}) {
    if (kind === 'result') {
      const won = info.res === 'tai' ? TX_CHAT_REACT.taiWin : TX_CHAT_REACT.xiuWin;
      const lost = info.res === 'tai' ? TX_CHAT_REACT.taiLose : TX_CHAT_REACT.xiuLose;
      txChatSay(won, 1 + Math.floor(Math.random() * 2));
      txChatSay(lost, 1 + Math.floor(Math.random() * 2), 1200, 6000);
    } else if (kind === 'whale') {
      const side = info.side === 'tai' ? 'tài' : 'xỉu';
      const amt = fmtBig(info.amount);
      if (Math.random() < 0.8) {
        txChatSay([
          `đại gia vừa đập ${amt} vào ${side} kìa`, `đm ai đập ${amt} ${side} vậy`,
          `${amt} ${side} vcl`, `cá mập vào ${side} r ae`, `thằng nào đánh to thế ${amt}`
        ], 1 + Math.floor(Math.random() * 2), 500, 3000);
      }
    } else if (kind === 'refund') {
      if (Math.random() < 0.75) txChatSay(TX_CHAT_REACT.refund, 1, 700, 3500);
    } else if (kind === 'myrefund') {
      txChatSay(TX_CHAT_REACT.myrefund, 1, 900, 2500);
    } else if (kind === 'newround') {
      if (Math.random() < 0.6) txChatSay(TX_CHAT_REACT.newround, 1, 800, 5000);
    } else if (kind === 'lastcall') {
      if (Math.random() < 0.7) txChatSay(TX_CHAT_REACT.lastcall, 1, 100, 2000);
    }
  }

  // Nhắn tin ngẫu nhiên, nhịp không đều (đôi khi 2 tin liền nhau, đôi khi im vài giây)
  (function scheduleIdleChat() {
    setTimeout(() => {
      if (!txPopup.classList.contains('hidden')) {
        txChatAppend(randomTxName(), pickOne(TX_CHAT_IDLE));
        if (Math.random() < 0.25) {
          setTimeout(() => txChatAppend(randomTxName(), pickOne(TX_CHAT_IDLE)), 500 + Math.random() * 1200);
        }
      }
      scheduleIdleChat();
    }, 2200 + Math.random() * 4300);
  })();

  // Số người online dao động nhẹ quanh một mức
  let txOnline = 1180 + Math.floor(Math.random() * 160);
  setInterval(() => {
    txOnline = Math.max(1050, Math.min(1500, txOnline + Math.floor(Math.random() * 25) - 12));
    txOnlineEl.textContent = fmtNum(txOnline);
  }, 3500);
  txOnlineEl.textContent = fmtNum(txOnline);

  [
    ['Nvt329', 'phiên này theo tài hay xỉu ae'],
    ['Messi7', 'xỉu đi ae cầu đang bệt'],
    ['Pearl9', 'đm hôm qua mất cả triệu'],
    ['Hieu88', 'đặt sớm đi đừng chờ hết giờ bị hoàn']
  ].forEach(([u, t]) => txChatAppend(u, t));

  txChatFormEl.addEventListener('submit', e => {
    e.preventDefault();
    const txt = txChatInputEl.value.trim();
    if (!txt) return;
    txChatAppend('Bạn', txt, true);
    txChatInputEl.value = '';
    // thỉnh thoảng có người trả lời, có đọc từ khoá tài/xỉu
    if (Math.random() < 0.55) {
      const low = txt.toLowerCase();
      let reply;
      if (low.includes('xỉu') || low.includes('xiu')) reply = pickOne(['xỉu à ok', 'tao cũng xỉu', 'xỉu nha theo ông', 'xỉu bệt r đó']);
      else if (low.includes('tài') || low.includes('tai')) reply = pickOne(['tài à ok', 'tao cũng tài', 'tài đi theo ông', 'tài đang bệt đó']);
      else reply = pickOne(TX_CHAT_REPLY);
      setTimeout(() => txChatAppend(randomTxName(), reply), 1500 + Math.random() * 3000);
    }
  });

  renderTxHistory();
  renderTxUI();
})();
