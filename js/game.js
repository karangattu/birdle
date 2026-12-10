import { BIRDS, BIRDS_BY_ID } from './birds.js';
import { initializeFieldGuide } from './field-guide.js';
import {
  CAUGHT_DURATION_MS,
  TAKEOFF_DURATION_MS,
  showTakeoff,
} from './bird-motion.js';
import {
  LEADERBOARD_LIMIT,
  MAX_LEADERBOARD_NAME_LENGTH,
  getCombinedLeaderboardEntries,
  getUniqueLeaderboardEntries,
  isOfflineError,
  loadPendingScores,
  queuePendingScore,
  readCachedLeaderboard,
  removePendingScore,
  scoreQualifies,
  sortLeaderboardEntries,
  validateLeaderboardName,
  writeCachedLeaderboard,
} from './leaderboard-utils.js';
import {
  getIntroTimeoutMs,
  shouldShowIntro,
} from './intro-utils.js';
import {
  dismissInstallPrompt,
  hasDismissedInstallPrompt,
  isInstalledDisplayMode,
  shouldShowInstallPrompt,
} from './pwa-install-utils.js';
import { requestAppFullscreen } from './fullscreen-utils.js';
import { requestWakeLock, releaseWakeLock } from './wake-lock-utils.js';
import { shouldUseSunlightMode } from './sunlight-utils.js';
import {
  AUDIO_STATUS,
  audioStatusMessage,
  getMediaAudioStatus,
  getBirdCallVolume,
  isVoiceBoostEnabled,
} from './audio-utils.js';
import { getHitPoints, clampScore } from './scoring-utils.js';
import { getRankProgress } from './rank-utils.js';
import {
  getCountdownTickTone,
  getCountdownUrgency,
  shouldTriggerTimeUpTone,
  shouldTriggerUrgentTick,
} from './countdown-utils.js';
import {
  pickSpawnSpecies,
  getSpawnDelayMs,
  getBirdLifeMs,
  pickSpawnPosition,
  randomBetween,
} from './spawn-utils.js';

// Birdle — backyard bird spotting game
// Vanilla JS (no build step). Designed to be hosted on GitHub Pages.

const BEEP_VOLUME = 0.08;
const AUDIO_TIP_HIDE_MS = 5200;
const AUDIO_REMINDER_HIDE_MS = 4200;
const EXPIRED_GUESS_GRACE_MS = 250;
const POINTER_CLICK_SUPPRESS_MS = 700;
const LEADERBOARD_TABLE = 'birdle_leaderboard';
const INTRO_FALLBACK_MS = 2600;
const SUPABASE_URL = 'https://ovwktjjeoowlktdfbuuu.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_B2pz5WTA3UEVUeKACIgmBw_8_r0S3kU';
const LEADERBOARD_BADGE_ICONS = {
  regular: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 10h4"/><path d="M19 7V4a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v3"/><path d="M9 7V4a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v3"/><path d="M5 7h14"/><path d="M19 7c1.5 2.5 2 5 2 7.5a4.5 4.5 0 1 1-9 0v-1a2 2 0 0 0-4 0v1a4.5 4.5 0 1 1-9 0C-1 12 -.5 9.5 1 7" transform="translate(2 0)"/></svg>',
  expert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
};

function createSupabaseClient() {
  if (!window.supabase?.createClient || !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return null;

  try {
    return window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 2,
        },
      },
    });
  } catch (_) {
    return null;
  }
}

const supabaseClient = createSupabaseClient();

const DIFFICULTY = {
  regular: {
    duration: 60,            // seconds per game
    spawnEveryMin: 900,      // ms between spawn attempts (min)
    spawnEveryMax: 1500,     // ms (max)
    birdLifeMin: 2800,       // ms a bird stays on screen
    birdLifeMax: 3600,
    maxConcurrent: 4,
    pointsHit: 10,
    pointsMiss: -5,
  },
  expert: {
    duration: 60,
    spawnEveryMin: 450,
    spawnEveryMax: 900,
    birdLifeMin: 1500,
    birdLifeMax: 2200,
    maxConcurrent: 7,
    pointsHit: 15,
    pointsMiss: -8,
  },
};

// Tree-canopy zone of the backdrop (percent of game area)
// Empirically chosen to keep birds in the foliage area, above the binoculars + buttons.
const TREE_ZONE = { xMin: 0.04, xMax: 0.96, yMin: 0.06, yMax: 0.62 };

// ---------- DOM ----------
const $ = (sel) => document.querySelector(sel);
const screens = {
  start:      $('#screen-start'),
  difficulty: $('#screen-difficulty'),
  howto:      $('#screen-howto'),
  training:   $('#screen-training'),
  game:       $('#screen-game'),
  end:        $('#screen-end'),
};
const birdLayer  = $('#bird-layer');
const popupLayer = $('#popup-layer');
const buttonsEl  = $('#bird-buttons');
const scoreEl    = $('#score');
const comboEl    = $('#combo');
const timeEl     = $('#time');
const timeHudItem = timeEl?.closest('.hud-item');
const finalCountdownEl = $('#final-countdown');
const finalCountdownNumEl = $('#final-countdown-num');
const introEls = {
  overlay: $('#intro-overlay'),
  video: $('#intro-video'),
  skip: $('#btn-skip-intro'),
};
const leaderboardEls = {
  startHigh: $('#leaderboard-start-high'),
  endList: $('#leaderboard-end-list'),
  endStatus: $('#leaderboard-end-status'),
  submitCard: $('#leaderboard-submit'),
  submitButtons: $('#leaderboard-submit-buttons'),
  submitMessage: $('#leaderboard-submit-message'),
  submitForm: $('#leaderboard-form'),
  submitName: $('#leaderboard-name'),
  submitFeedback: $('#leaderboard-submit-feedback'),
  submitAction: $('#btn-submit-score'),
  skipAction: $('#btn-skip-score'),
  saveAction: $('#btn-save-score'),
  cancelAction: $('#btn-cancel-submit'),
};
const audioTipEls = {
  tooltip: $('#audio-tooltip'),
  message: $('#audio-tooltip-message'),
};
const installEls = {
  prompt: $('#install-prompt'),
  action: $('#btn-install-app'),
  dismiss: $('#btn-dismiss-install'),
};
const pauseEls = {
  overlay: $('#pause-overlay'),
  resume: $('#btn-resume'),
  quit: $('#btn-pause-quit'),
};

// ---------- State ----------
const state = {
  level: 'regular',
  score: 0,
  combo: 1,
  bestCombo: 1,
  hits: 0,
  misses: 0,
  speciesHits: new Map(),
  speciesMisses: new Map(),
  timeLeft: 60,
  active: new Map(),       // birdEl id -> { species, el, expireAt, call }
  recentlyExpired: [],     // birds that vanished during a just-started tap
  spawnTimer: null,
  tickTimer: null,
  endAt: 0,
  running: false,
  paused: false,
};

const leaderboardState = {
  entries: [],
  pendingEntries: [],
  phase: supabaseClient ? 'idle' : 'disabled',
  errorMessage: '',
  fetchPromise: null,
  flushPromise: null,
  submitting: false,
  formVisible: false,
  submittedThisGame: false,
  queuedThisGame: false,
  skippedThisGame: false,
  lastSubmittedName: '',
  lastQueuedName: '',
};

const introState = {
  timeoutId: 0,
  hideTimerId: 0,
  afterFinish: null,
  playing: false,
  wired: false,
};

const audioTipState = {
  hideTimer: 0,
  reminderShown: false,
};
const installPromptState = {
  event: null,
  fallbackReady: false,
};

let nextBirdId = 1;
let isDaylightModeActive = false;
let voiceBoostManual = false;
try { voiceBoostManual = isVoiceBoostEnabled(); } catch (_) {}

// ---------- Screen control ----------
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
  if (name === 'game' || name === 'training') {
    void requestWakeLock();
  } else {
    void releaseWakeLock();
  }
}

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) {
    return false;
  }
}

function clearIntroTimers() {
  clearTimeout(introState.timeoutId);
  clearTimeout(introState.hideTimerId);
}

function scheduleIntroDismiss(durationSeconds) {
  clearTimeout(introState.timeoutId);
  introState.timeoutId = setTimeout(finishIntro, getIntroTimeoutMs(durationSeconds, INTRO_FALLBACK_MS));
}

function hideIntroOverlay() {
  if (!introEls.overlay || introEls.overlay.hidden) return;

  clearIntroTimers();
  introEls.overlay.classList.add('is-hiding');

  try {
    introEls.video?.pause();
  } catch (_) { /* ignore */ }

  introState.hideTimerId = setTimeout(() => {
    if (!introEls.overlay) return;
    introEls.overlay.hidden = true;
    introEls.overlay.classList.remove('is-hiding');
  }, 360);
}

function finishIntro() {
  introState.playing = false;
  const afterFinish = introState.afterFinish;
  introState.afterFinish = null;
  hideIntroOverlay();
  if (afterFinish) afterFinish();
}

function wireIntroEvents() {
  if (introState.wired || !introEls.overlay || !introEls.video) return;
  introState.wired = true;

  introEls.skip?.addEventListener('click', finishIntro);
  introEls.video.addEventListener('ended', finishIntro);
  introEls.video.addEventListener('error', finishIntro);
  introEls.video.addEventListener('loadedmetadata', () => {
    if (!introState.playing) return;
    scheduleIntroDismiss(introEls.video.duration);
  });
}

function playIntro(afterFinish) {
  if (!introEls.overlay || !introEls.video) {
    if (afterFinish) afterFinish();
    return;
  }

  wireIntroEvents();
  clearIntroTimers();
  introState.afterFinish = afterFinish || null;
  introState.playing = true;

  introEls.overlay.hidden = false;
  introEls.overlay.classList.remove('is-hiding');

  try {
    introEls.video.pause();
    introEls.video.currentTime = 0;
  } catch (_) { /* ignore */ }

  scheduleIntroDismiss(introEls.video.duration);

  const playAttempt = introEls.video.play();
  if (playAttempt && typeof playAttempt.catch === 'function') {
    playAttempt.catch(() => finishIntro());
  }
}

function initIntro() {
  if (!introEls.overlay || !introEls.video) return;
  wireIntroEvents();
  introEls.overlay.hidden = true;
}

function syncInstallPrompt() {
  if (!installEls.prompt) return;

  installEls.prompt.hidden = !shouldShowInstallPrompt({
    isInstalledDisplayMode: isInstalledDisplayMode(),
    dismissed: hasDismissedInstallPrompt(),
    canInstall: Boolean(installPromptState.event),
    fallbackReady: installPromptState.fallbackReady,
  });
  if (installEls.action) {
    installEls.action.hidden = !installPromptState.event;
  }
}

function handleBeforeInstallPrompt(event) {
  event.preventDefault();
  installPromptState.event = event;
  syncInstallPrompt();
}

async function promptAppInstall() {
  const promptEvent = installPromptState.event;
  if (!promptEvent || !installEls.action) return;

  installEls.action.disabled = true;

  try {
    await promptEvent.prompt();
    await promptEvent.userChoice;
  } catch (_) {
    /* Browser install prompt failed or was unavailable. */
  } finally {
    installPromptState.event = null;
    installEls.action.disabled = false;
    syncInstallPrompt();
  }
}

function dismissAppInstallPrompt() {
  dismissInstallPrompt();
  installPromptState.event = null;
  syncInstallPrompt();
}

function handleAppInstalled() {
  installPromptState.event = null;
  syncInstallPrompt();
}

function enableInstallPromptFallback() {
  installPromptState.fallbackReady = true;
  syncInstallPrompt();
}

function startFromLanding() {
  if (introState.playing) return;

  void requestAppFullscreen({
    target: $('#app') || document.documentElement,
    doc: document,
    orientation: window.screen?.orientation,
  });

  preloadBirdCalls();
  void resumeAudioContextForGame({ reportBlocked: false });

  const shouldPlayIntro = shouldShowIntro({
    startRequested: true,
    prefersReducedMotion: prefersReducedMotion(),
  });

  if (!shouldPlayIntro) {
    showScreen('difficulty');
    return;
  }

  playIntro(() => showScreen('difficulty'));
}

function getDifficultyLabel(level) {
  return level === 'expert' ? 'Expert' : 'Regular';
}

function formatLeaderboardDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}



function setLeaderboardControlsDisabled(disabled) {
  ['submitAction', 'skipAction', 'saveAction', 'cancelAction', 'submitName'].forEach((key) => {
    const el = leaderboardEls[key];
    if (el) el.disabled = disabled;
  });
}

function setSubmitFeedback(message = '', tone = '') {
  const el = leaderboardEls.submitFeedback;
  if (!el) return;
  el.textContent = message;
  el.classList.remove('info', 'success', 'error');
  if (tone) el.classList.add(tone);
}

function getLeaderboardStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch (_) {}
  return null;
}

function isBrowserOnline() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
  } catch (_) {}
  return true;
}

function refreshPendingEntries() {
  leaderboardState.pendingEntries = loadPendingScores(getLeaderboardStorage());
  return leaderboardState.pendingEntries;
}

function getVisibleLeaderboardEntries() {
  return getCombinedLeaderboardEntries(leaderboardState.entries, leaderboardState.pendingEntries);
}

function resetLeaderboardRoundState() {
  leaderboardState.submitting = false;
  leaderboardState.formVisible = false;
  leaderboardState.submittedThisGame = false;
  leaderboardState.queuedThisGame = false;
  leaderboardState.skippedThisGame = false;
  leaderboardState.lastSubmittedName = '';
  leaderboardState.lastQueuedName = '';
  setLeaderboardControlsDisabled(false);
  setSubmitFeedback('');
  if (leaderboardEls.submitName) leaderboardEls.submitName.value = '';
  if (leaderboardEls.submitCard) leaderboardEls.submitCard.hidden = true;
  if (leaderboardEls.submitButtons) leaderboardEls.submitButtons.hidden = false;
  if (leaderboardEls.submitForm) leaderboardEls.submitForm.hidden = true;
}

function createDifficultyBadge(level) {
  const badge = document.createElement('span');
  const kind = level === 'expert' ? 'expert' : 'regular';
  badge.className = `leaderboard-badge ${kind}`;

  const icon = document.createElement('span');
  icon.className = 'leaderboard-badge-icon';
  icon.innerHTML = LEADERBOARD_BADGE_ICONS[kind];

  const label = document.createElement('span');
  label.textContent = getDifficultyLabel(kind);

  badge.append(icon, label);
  return badge;
}

function createLeaderboardItem(entry, index) {
  const item = document.createElement('li');
  item.className = 'leaderboard-entry';

  const rank = document.createElement('div');
  rank.className = 'leaderboard-rank' + (index < 3 ? ` leaderboard-rank-${index + 1}` : '');
  rank.textContent = String(index + 1);

  const main = document.createElement('div');
  main.className = 'leaderboard-entry-main';

  const name = document.createElement('div');
  name.className = 'leaderboard-entry-name';
  name.textContent = entry.player_name || 'Player';

  const meta = document.createElement('div');
  meta.className = 'leaderboard-entry-meta';
  meta.append(createDifficultyBadge(entry.difficulty));

  if (entry.pending) {
    const pendingBadge = document.createElement('span');
    pendingBadge.className = 'leaderboard-pending-badge';
    pendingBadge.textContent = 'on this device';
    meta.append(pendingBadge);
  } else {
    const date = document.createElement('span');
    date.className = 'leaderboard-entry-date';
    date.textContent = formatLeaderboardDate(entry.created_at);
    meta.append(date);
  }

  main.append(name, meta);

  const score = document.createElement('div');
  score.className = 'leaderboard-entry-score';
  score.textContent = String(entry.score || 0);

  item.append(rank, main, score);
  return item;
}

function leaderboardUnavailableMessage() {
  if (leaderboardState.errorMessage.includes('Could not find the table')) {
    return 'Run the Supabase leaderboard SQL setup to enable global scores.';
  }
  if (!isBrowserOnline()) {
    return 'You are offline. Scores are saved on this device and sync later.';
  }
  return 'Global leaderboard unavailable right now.';
}

function leaderboardStatusText() {
  const visibleCount = getVisibleLeaderboardEntries().length;
  const pendingCount = leaderboardState.pendingEntries.length;
  const pendingSuffix = pendingCount > 0
    ? ` (${pendingCount} saved on this device${leaderboardState.phase === 'ready' ? ', syncing…' : ''})`
    : '';
  if (leaderboardState.phase === 'disabled') {
    return pendingCount > 0
      ? `Offline scores on this device.${pendingSuffix}`
      : 'Global leaderboard is unavailable right now.';
  }
  if (leaderboardState.phase === 'loading') {
    if (visibleCount > 0) return `Refreshing global high scores...${pendingSuffix}`;
    return 'Loading global high scores...';
  }
  if (leaderboardState.phase === 'error') {
    if (visibleCount > 0) return `Showing scores saved on this device.${pendingSuffix}`;
    return leaderboardUnavailableMessage();
  }
  if (visibleCount === 0) return 'No scores submitted yet.';
  return `Top ${LEADERBOARD_LIMIT} high scores${pendingSuffix}`;
}

function renderLeaderboardList(listEl, statusEl) {
  if (!listEl || !statusEl) return;

  statusEl.textContent = leaderboardStatusText();
  listEl.textContent = '';

  const entries = getUniqueLeaderboardEntries(getVisibleLeaderboardEntries()).slice(0, LEADERBOARD_LIMIT);
  for (const [index, entry] of entries.entries()) {
    listEl.appendChild(createLeaderboardItem(entry, index));
  }
}

function startLeaderboardHighText() {
  const topEntry = getUniqueLeaderboardEntries(getVisibleLeaderboardEntries())[0];
  if (topEntry) {
    const playerName = topEntry.player_name || 'Player';
    const suffix = topEntry.pending ? ' (saved on this device)' : '';
    return `Global leaderboard high score: ${topEntry.score} by ${playerName}${suffix}`;
  }

  if (leaderboardState.phase === 'loading') return 'Global leaderboard high score: loading...';
  if (leaderboardState.phase === 'disabled' || leaderboardState.phase === 'error') {
    return 'Global leaderboard high score unavailable right now.';
  }

  return 'Global leaderboard high score: no scores submitted yet.';
}

function renderLeaderboardLists() {
  if (leaderboardEls.startHigh) {
    leaderboardEls.startHigh.textContent = startLeaderboardHighText();
  }
  renderLeaderboardList(leaderboardEls.endList, leaderboardEls.endStatus);
}

function syncLeaderboardSubmitCard() {
  const card = leaderboardEls.submitCard;
  if (!card) return;

  if (leaderboardState.submittedThisGame) {
    card.hidden = false;
    leaderboardEls.submitButtons.hidden = true;
    leaderboardEls.submitForm.hidden = true;
    leaderboardEls.submitMessage.textContent = `Score submitted as ${leaderboardState.lastSubmittedName}.`;
    setSubmitFeedback('Saved to the live leaderboard.', 'success');
    return;
  }

  if (leaderboardState.queuedThisGame) {
    card.hidden = false;
    leaderboardEls.submitButtons.hidden = true;
    leaderboardEls.submitForm.hidden = true;
    leaderboardEls.submitMessage.textContent = `Score saved on this device as ${leaderboardState.lastQueuedName}. It will sync when you're back online.`;
    setSubmitFeedback(
      leaderboardState.pendingEntries.length > 0
        ? `${leaderboardState.pendingEntries.length} score${leaderboardState.pendingEntries.length === 1 ? '' : 's'} waiting to sync.`
        : 'Saved on this device.',
      'success',
    );
    return;
  }

  const visibleEntries = getVisibleLeaderboardEntries();
  const hasVisibleScores = visibleEntries.length > 0;

  if (leaderboardState.phase === 'disabled' && !hasVisibleScores && !isBrowserOnline()) {
    card.hidden = false;
    leaderboardEls.submitButtons.hidden = false;
    leaderboardEls.submitForm.hidden = true;
    leaderboardEls.submitButtons.hidden = leaderboardState.formVisible;
    leaderboardEls.submitForm.hidden = !leaderboardState.formVisible;
    leaderboardEls.submitMessage.textContent = "You're offline. Save this run on this device?";
    if (!leaderboardState.formVisible && !leaderboardState.submitting) setSubmitFeedback('');
    return;
  }

  if (leaderboardState.phase === 'disabled' && !hasVisibleScores) {
    card.hidden = false;
    leaderboardEls.submitButtons.hidden = true;
    leaderboardEls.submitForm.hidden = true;
    leaderboardEls.submitMessage.textContent = 'Global score submission is unavailable right now.';
    return;
  }

  if (leaderboardState.phase === 'loading' && !hasVisibleScores) {
    card.hidden = false;
    leaderboardEls.submitButtons.hidden = true;
    leaderboardEls.submitForm.hidden = true;
    leaderboardEls.submitMessage.textContent = 'Checking whether this run made the global top 5...';
    return;
  }

  if (leaderboardState.phase === 'error' && !hasVisibleScores) {
    // Fully offline with nothing cached: still let the player keep the score locally.
    card.hidden = false;
    leaderboardEls.submitButtons.hidden = leaderboardState.formVisible;
    leaderboardEls.submitForm.hidden = !leaderboardState.formVisible;
    leaderboardEls.submitMessage.textContent = `${leaderboardUnavailableMessage()} Save this run on this device?`;
    if (!leaderboardState.formVisible && !leaderboardState.submitting) setSubmitFeedback('');
    return;
  }

  const qualifies = scoreQualifies(state.score, visibleEntries, LEADERBOARD_LIMIT);
  const sortedVisible = sortLeaderboardEntries(visibleEntries);
  const cutoff = sortedVisible.length >= LEADERBOARD_LIMIT
    ? sortedVisible[LEADERBOARD_LIMIT - 1].score
    : null;

  if (!qualifies) {
    card.hidden = false;
    leaderboardEls.submitButtons.hidden = true;
    leaderboardEls.submitForm.hidden = true;
    leaderboardEls.submitMessage.textContent = cutoff === null
      ? 'Global score submission opens once the leaderboard is available.'
      : `Beat ${cutoff} to reach the global top ${LEADERBOARD_LIMIT}.`;
    if (!leaderboardState.submitting) setSubmitFeedback('');
    return;
  }

  if (leaderboardState.skippedThisGame) {
    card.hidden = true;
    if (!leaderboardState.submitting) setSubmitFeedback('');
    return;
  }

  card.hidden = false;
  const offlineNote = !isBrowserOnline() ? ' You are offline — it will be saved on this device first.' : '';
  leaderboardEls.submitMessage.textContent = (visibleEntries.length < LEADERBOARD_LIMIT
    ? 'You opened a new spot on the global leaderboard. Submit your score?'
    : `You cracked the global top ${LEADERBOARD_LIMIT}. Submit your score?`) + offlineNote;
  leaderboardEls.submitButtons.hidden = leaderboardState.formVisible;
  leaderboardEls.submitForm.hidden = !leaderboardState.formVisible;
  if (!leaderboardState.formVisible && !leaderboardState.submitting) {
    setSubmitFeedback(
      leaderboardState.pendingEntries.length > 0 && isBrowserOnline()
        ? 'Syncing offline scores...'
        : '',
      leaderboardState.pendingEntries.length > 0 ? 'info' : '',
    );
  }
}

function queueScoreLocally(playerName) {
  const pending = queuePendingScore(getLeaderboardStorage(), {
    player_name: playerName,
    score: state.score,
    difficulty: state.level,
    best_combo: state.bestCombo,
    hits: state.hits,
    misses: state.misses,
  });
  leaderboardState.pendingEntries = pending;
  leaderboardState.lastQueuedName = playerName;
  leaderboardState.queuedThisGame = true;
  leaderboardState.submittedThisGame = false;
  leaderboardState.skippedThisGame = false;
  leaderboardState.formVisible = false;
  renderLeaderboardLists();
}

async function flushPendingScores() {
  if (!supabaseClient || leaderboardState.flushPromise) {
    return leaderboardState.flushPromise || [];
  }
  refreshPendingEntries();
  if (leaderboardState.pendingEntries.length === 0 || !isBrowserOnline()) return [];

  leaderboardState.flushPromise = (async () => {
    const storage = getLeaderboardStorage();
    const queue = [...leaderboardState.pendingEntries];
    for (const entry of queue) {
      if (!isBrowserOnline()) break;
      try {
        const { error } = await supabaseClient.from(LEADERBOARD_TABLE).insert({
          player_name: entry.player_name,
          score: entry.score,
          difficulty: entry.difficulty,
          best_combo: entry.best_combo,
          hits: entry.hits,
          misses: entry.misses,
        });
        if (error) {
          if (isOfflineError(error)) break;
          // Validation / server rejections should not block the rest of the queue.
          // Drop unprocessable rows so one bad name cannot wedge the queue.
          removePendingScore(storage, entry.id);
          continue;
        }
        removePendingScore(storage, entry.id);
      } catch (error) {
        if (isOfflineError(error) || !isBrowserOnline()) break;
        // Unknown error: keep the entry and stop this pass to avoid a hot loop.
        break;
      }
    }
    refreshPendingEntries();
    renderLeaderboardLists();
    syncLeaderboardSubmitCard();
    return leaderboardState.pendingEntries;
  })().finally(() => {
    leaderboardState.flushPromise = null;
  });

  return leaderboardState.flushPromise;
}

async function loadGlobalLeaderboard(force = false) {
  refreshPendingEntries();
  if (!supabaseClient) {
    leaderboardState.phase = 'disabled';
    leaderboardState.entries = readCachedLeaderboard(getLeaderboardStorage());
    renderLeaderboardLists();
    syncLeaderboardSubmitCard();
    return [];
  }

  if (leaderboardState.fetchPromise && !force) return leaderboardState.fetchPromise;

  leaderboardState.phase = 'loading';
  leaderboardState.errorMessage = '';
  renderLeaderboardLists();
  syncLeaderboardSubmitCard();

  leaderboardState.fetchPromise = supabaseClient
    .from(LEADERBOARD_TABLE)
    .select('id, player_name, score, difficulty, created_at')
    .order('score', { ascending: false })
    .order('created_at', { ascending: true })
    .then(({ data, error }) => {
      if (error) throw error;
      leaderboardState.entries = sortLeaderboardEntries(data || []);
      writeCachedLeaderboard(getLeaderboardStorage(), leaderboardState.entries);
      leaderboardState.phase = 'ready';
      return leaderboardState.entries;
    })
    .catch((error) => {
      leaderboardState.phase = 'error';
      leaderboardState.errorMessage = error?.message || 'Global leaderboard unavailable right now.';
      const cached = readCachedLeaderboard(getLeaderboardStorage());
      if (cached.length > 0 && leaderboardState.entries.length === 0) {
        leaderboardState.entries = cached;
      }
      return leaderboardState.entries;
    })
    .finally(() => {
      leaderboardState.fetchPromise = null;
      renderLeaderboardLists();
      syncLeaderboardSubmitCard();
      if (leaderboardState.phase === 'ready') void flushPendingScores();
    });

  return leaderboardState.fetchPromise;
}

function subscribeToLeaderboardChanges() {
  if (!supabaseClient) return;

  try {
    supabaseClient
      .channel('leaderboard-realtime')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: LEADERBOARD_TABLE,
      }, () => {
        if (leaderboardState.phase !== 'disabled') {
          void loadGlobalLeaderboard(true);
        }
      })
      .subscribe();
  } catch (_) {
    // Realtime not available; leaderboard will still refresh on game end.
  }
}

function openLeaderboardForm() {
  if (leaderboardState.submitting) return;
  leaderboardState.formVisible = true;
  leaderboardState.skippedThisGame = false;
  syncLeaderboardSubmitCard();
  setSubmitFeedback('');
  const voiceBoostBtn = $('#btn-toggle-voice-boost');
  if (voiceBoostBtn) {
    const setVoiceBoost = (enabled) => {
      voiceBoostManual = Boolean(enabled);
      voiceBoostBtn.textContent = enabled ? '🔊 Voice Boost: On' : '🔊 Voice Boost';
      try {
        localStorage.setItem('birdle_voice_boost', String(enabled));
      } catch (_) {}
      updateBirdCallVolumes();
    };
    voiceBoostBtn.addEventListener('click', () => {
      setVoiceBoost(!voiceBoostManual);
    });
    setVoiceBoost(voiceBoostManual);
  }

  if (leaderboardEls.submitName) {
    leaderboardEls.submitName.focus();
    leaderboardEls.submitName.select();
  }
}

function closeLeaderboardForm() {
  if (leaderboardState.submitting) return;
  leaderboardState.formVisible = false;
  syncLeaderboardSubmitCard();
  setSubmitFeedback('');
}

function skipLeaderboardSubmission() {
  if (leaderboardState.submitting) return;
  leaderboardState.formVisible = false;
  leaderboardState.skippedThisGame = true;
  syncLeaderboardSubmitCard();
  setSubmitFeedback('');
}

async function submitLeaderboardScore(event) {
  event.preventDefault();
  if (leaderboardState.submitting) return;

  const validation = validateLeaderboardName(leaderboardEls.submitName.value);
  if (!validation.ok) {
    setSubmitFeedback(validation.message, 'error');
    return;
  }

  // Offline-first: no client (misconfigured Supabase) or no network means
  // the score is kept on-device instead of dropped. This is the Android
  // offline path — the APK runs from file:// with localStorage persistence.
  if (!supabaseClient || !isBrowserOnline()) {
    queueScoreLocally(validation.value);
    setLeaderboardControlsDisabled(false);
    syncLeaderboardSubmitCard();
    return;
  }

  leaderboardState.submitting = true;
  setLeaderboardControlsDisabled(true);
  setSubmitFeedback('Saving score...', 'info');

  try {
    const { error } = await supabaseClient.from(LEADERBOARD_TABLE).insert({
      player_name: validation.value,
      score: state.score,
      difficulty: state.level,
      best_combo: state.bestCombo,
      hits: state.hits,
      misses: state.misses,
    });

    if (error) throw error;

    leaderboardState.lastSubmittedName = validation.value;
    leaderboardState.submittedThisGame = true;
    leaderboardState.queuedThisGame = false;
    leaderboardState.skippedThisGame = false;
    leaderboardState.formVisible = false;
    await loadGlobalLeaderboard(true);
    await flushPendingScores();
  } catch (error) {
    if (isOfflineError(error) || !isBrowserOnline()) {
      queueScoreLocally(validation.value);
      setLeaderboardControlsDisabled(false);
      syncLeaderboardSubmitCard();
      return;
    }
    setSubmitFeedback(
      error?.message ? `Could not submit score: ${error.message}` : 'Could not submit score right now.',
      'error'
    );
  } finally {
    leaderboardState.submitting = false;
    setLeaderboardControlsDisabled(false);
    syncLeaderboardSubmitCard();
  }
}

// ---------- Bird buttons ----------
function buildBirdButtons() {
  buttonsEl.innerHTML = '';
  for (const b of BIRDS) {
    const btn = document.createElement('button');
    btn.className = 'bird-btn';
    btn.dataset.species = b.id;
    btn.innerHTML = `<img src="${b.img}" alt="${b.name}" /><span>${b.name}</span>`;
    bindInstantPress(btn, () => onGuess(b.id, btn));
    buttonsEl.appendChild(btn);
  }
}

function bindInstantPress(button, handler) {
  let suppressClickUntil = 0;

  button.addEventListener('pointerdown', (event) => {
    if (event.isPrimary === false || event.button > 0) return;
    suppressClickUntil = performance.now() + POINTER_CLICK_SUPPRESS_MS;
    try { button.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
    event.preventDefault();
    handler(event);
  });

  button.addEventListener('click', (event) => {
    if (performance.now() < suppressClickUntil) {
      event.preventDefault();
      return;
    }
    handler(event);
  });
}

// ---------- Spawning ----------
function gameRect() {
  return screens.game.getBoundingClientRect();
}

function activeSpecies() {
  return new Set([...state.active.values()].map(b => b.species));
}

function trySpawn() {
  if (!state.running) return;
  const cfg = DIFFICULTY[state.level];
  if (state.active.size >= cfg.maxConcurrent) return scheduleNextSpawn();

  // Pick a species not currently on screen.
  const species = pickSpawnSpecies(BIRDS, activeSpecies());
  if (!species) return scheduleNextSpawn();

  spawnBird(species);
  scheduleNextSpawn();
}

function scheduleNextSpawn() {
  const cfg = DIFFICULTY[state.level];
  clearTimeout(state.spawnTimer);
  state.spawnTimer = setTimeout(trySpawn, getSpawnDelayMs(cfg));
}

function spawnBird(species) {
  const rect = gameRect();
  const cfg = DIFFICULTY[state.level];

  // Bird element sized relative to viewport
  const baseSize = Math.min(rect.width, rect.height);
  const size = Math.round(baseSize * randomBetween(0.09, 0.14));
  const flip = Math.random() < 0.5;

  // Pick a position inside the tree zone, ensuring no overlap with same area
  const pos = pickPosition(rect, size);

  const el = document.createElement('div');
  el.className = 'bird' + (flip ? ' flip' : '');
  el.style.width  = size + 'px';
  el.style.height = size + 'px';
  el.style.left   = pos.x + 'px';
  el.style.top    = pos.y + 'px';
  // Generic alt: naming the species here would spoil the game for screen-reader users.
  el.innerHTML = `<img src="${species.img}" alt="" draggable="false" />`;

  const id = nextBirdId++;
  el.dataset.id = id;
  el.dataset.species = species.id;

  // Birds are NOT directly clickable — players must use the name buttons.
  birdLayer.appendChild(el);

  const life = getBirdLifeMs(cfg);
  const expireAt = performance.now() + life;
  const entry = { species: species.id, el, expireAt, timeoutId: 0, call: playBirdCall(species) };
  entry.timeoutId = setTimeout(() => removeBird(id, false, true), life);
  state.active.set(id, entry);
}

// Try a few random spots; if all collide, accept the last one.
function pickPosition(rect, size) {
  const occupied = [...state.active.values()].map(({ el }) => ({
    x: parseFloat(el.style.left),
    y: parseFloat(el.style.top),
    size: parseFloat(el.style.width),
  }));
  return pickSpawnPosition({
    zone: TREE_ZONE,
    width: rect.width,
    height: rect.height,
    size,
    occupied,
  });
}

function removeBird(id, caught, allowGrace = false) {
  const entry = state.active.get(id);
  if (!entry) return;
  clearTimeout(entry.timeoutId);
  stopBirdCall(entry.call);
  const shouldRemember = allowGrace && !caught && state.running;
  state.active.delete(id);

  showTakeoff(entry.el, BIRDS_BY_ID.get(entry.species));
  entry.el.classList.add(caught ? 'caught' : 'leaving');
  const removalTimeoutId = setTimeout(
    () => entry.el.remove(),
    caught ? CAUGHT_DURATION_MS : TAKEOFF_DURATION_MS,
  );
  if (shouldRemember) rememberRecentlyExpiredBird(entry, removalTimeoutId);
}

function rememberRecentlyExpiredBird(entry, removalTimeoutId) {
  const now = performance.now();
  pruneRecentlyExpiredBirds(now);
  state.recentlyExpired.push({
    species: entry.species,
    el: entry.el,
    removalTimeoutId,
    expiredAt: now,
    graceUntil: now + EXPIRED_GUESS_GRACE_MS,
  });
}

function pruneRecentlyExpiredBirds(now = performance.now()) {
  state.recentlyExpired = state.recentlyExpired.filter(entry =>
    entry.graceUntil >= now && entry.el.isConnected
  );
}

function claimRecentlyExpiredBird(speciesId) {
  const now = performance.now();
  pruneRecentlyExpiredBirds(now);

  let match = null;
  let matchIndex = -1;
  for (let index = 0; index < state.recentlyExpired.length; index++) {
    const entry = state.recentlyExpired[index];
    if (entry.species !== speciesId) continue;
    if (!match || entry.expiredAt > match.expiredAt) {
      match = entry;
      matchIndex = index;
    }
  }

  if (matchIndex >= 0) state.recentlyExpired.splice(matchIndex, 1);
  return match;
}

// ---------- Guessing ----------
function onGuess(speciesId, btnEl) {
  if (!state.running || state.paused) return;
  const cfg = DIFFICULTY[state.level];

  // Find an active bird matching this species (closest to expiring first)
  let match = null;
  let matchId = null;
  for (const [id, entry] of state.active) {
    if (entry.species === speciesId) {
      if (!match || entry.expireAt < match.expireAt) {
        match = entry; matchId = id;
      }
    }
  }

  if (!match) match = claimRecentlyExpiredBird(speciesId);

  if (match) {
    state.hits++;
    state.speciesHits.set(speciesId, (state.speciesHits.get(speciesId) || 0) + 1);
    state.combo += 1;
    if (state.combo > state.bestCombo) state.bestCombo = state.combo;
    const gained = getHitPoints(state.combo, cfg.pointsHit);
    state.score += gained;
    updateHUD();
    flashBtn(btnEl, 'flash-correct');
    spawnPopup(match.el, `+${gained}`, 'plus');
    beep(880, 0.07);
    vibrate([30, 20, 30]);
    if (matchId !== null) {
      removeBird(matchId, true);
    } else {
      clearTimeout(match.removalTimeoutId);
      match.el.classList.remove('leaving');
      match.el.classList.add('caught');
      setTimeout(() => match.el.remove(), CAUGHT_DURATION_MS);
    }
  } else {
    state.misses++;
    state.speciesMisses.set(speciesId, (state.speciesMisses.get(speciesId) || 0) + 1);
    state.combo = 1;
    state.score = clampScore(state.score + cfg.pointsMiss);
    updateHUD();
    flashBtn(btnEl, 'flash-wrong');
    if (btnEl) {
      const r = btnEl.getBoundingClientRect();
      const gr = gameRect();
      spawnPopupAt(r.left - gr.left + r.width/2, r.top - gr.top, `${cfg.pointsMiss}`, 'minus');
    }
    beep(180, 0.12);
    vibrate(120);
  }
}

function vibrate(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (_) {}
}

function hideAudioTooltip() {
  clearTimeout(audioTipState.hideTimer);
  audioTipState.hideTimer = 0;
  if (audioTipEls.tooltip) audioTipEls.tooltip.hidden = true;
}

function showAudioTooltip(status, { durationMs = AUDIO_TIP_HIDE_MS } = {}) {
  const message = audioStatusMessage(status);
  if (!audioTipEls.tooltip || !audioTipEls.message || !message) return;

  audioTipEls.message.textContent = message;
  audioTipEls.tooltip.title = message;
  audioTipEls.tooltip.hidden = false;
  audioTipEls.tooltip.classList.toggle('is-alert', status !== AUDIO_STATUS.RECOMMENDED);

  clearTimeout(audioTipState.hideTimer);
  audioTipState.hideTimer = 0;
  if (durationMs > 0) {
    audioTipState.hideTimer = setTimeout(hideAudioTooltip, durationMs);
  }
}

function reportAudioStatus(status, options = {}) {
  if (status === AUDIO_STATUS.OK) {
    hideAudioTooltip();
    return;
  }

  const shouldPersist = status === AUDIO_STATUS.BLOCKED || status === AUDIO_STATUS.UNSUPPORTED;
  showAudioTooltip(status, {
    durationMs: options.durationMs ?? (shouldPersist ? 0 : AUDIO_TIP_HIDE_MS),
  });
}

function remindForAudioExperience() {
  if (audioTipState.reminderShown) return;
  audioTipState.reminderShown = true;
  showAudioTooltip(AUDIO_STATUS.RECOMMENDED, { durationMs: AUDIO_REMINDER_HIDE_MS });
}

// ---------- Ranks ----------
// Every player gets a fun, encouraging title — no zeros, no losers.
// Ranks are tiered by score, scaled per difficulty so Expert and Regular
// feel comparably rewarding. Each tier has a Lucide icon (inline SVG).
const RANK_ICONS = {
  egg:        '<circle cx="12" cy="13" r="7"/><path d="M12 6c-1 0-2-2-2-3"/>',
  feather:    '<path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><line x1="16" y1="8" x2="2" y2="22"/><line x1="17.5" y1="15" x2="9" y2="15"/>',
  binoculars: '<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M10 16h4"/><path d="M5 8l1-4h3l1 4"/><path d="M14 8l1-4h3l1 4"/>',
  bird:       '<path d="M16 7h.01"/><path d="M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 20"/><path d="m20 7 2 .5-2 .5"/><path d="M10 18v3"/><path d="M14 17.75V21"/><path d="M7 18a6 6 0 0 0 3.84-10.61"/>',
  award:      '<circle cx="12" cy="8" r="6"/><polyline points="8.21 13.89 7 22 12 19 17 22 15.79 13.88"/>',
  trophy:     '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  crown:      '<path d="M2 4l3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/>',
};

function applyRank(score, level) {
  const { tier, next, pointsToNext } = getRankProgress(score, level);

  const icon = $('#rank-icon');
  icon.innerHTML = RANK_ICONS[tier.icon];
  $('#rank-title').textContent = tier.title;
  let sub = tier.sub;
  if (next) {
    sub += ` (Next: ${next.title} — ${pointsToNext} more pts.)`;
  } else {
    sub += ' Maxed-out tier. Bow before the spotter.';
  }
  $('#rank-sub').textContent = sub;
}

function renderFieldLog() {
  const container = $('#field-log');
  if (!container) return;

  if (state.speciesHits.size === 0 && state.speciesMisses.size === 0) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }

  let mostSpotted = null;
  let maxHits = 0;
  for (const [id, count] of state.speciesHits.entries()) {
    if (count > maxHits) {
      maxHits = count;
      mostSpotted = id;
    }
  }

  let trickySpecies = null;
  let maxMisses = 0;
  for (const [id, count] of state.speciesMisses.entries()) {
    if (count > maxMisses) {
      maxMisses = count;
      trickySpecies = id;
    }
  }

  const items = [];
  if (mostSpotted && maxHits > 0) {
    const bird = BIRDS_BY_ID.get(mostSpotted);
    if (bird) {
      items.push(`
        <div class="field-log-item">
          <span class="field-log-label">Most Spotted:</span>
          <span class="field-log-val">${bird.name} (${maxHits}x)</span>
        </div>
      `);
    }
  }

  if (trickySpecies && maxMisses > 0) {
    const bird = BIRDS_BY_ID.get(trickySpecies);
    if (bird) {
      items.push(`
        <div class="field-log-item">
          <span class="field-log-label">Tricky Species:</span>
          <span class="field-log-val">${bird.name} (${maxMisses} ${maxMisses === 1 ? 'miss' : 'misses'})</span>
        </div>
      `);
    }
  }

  if (items.length > 0) {
    container.innerHTML = items.join('');
    container.hidden = false;
  } else {
    container.hidden = true;
    container.innerHTML = '';
  }
}

function flashBtn(btn, cls) {
  if (!btn) return;
  btn.classList.remove('flash-correct','flash-wrong');
  // force reflow so the animation restarts
  void btn.offsetWidth;
  btn.classList.add(cls);
  setTimeout(() => btn.classList.remove(cls), 400);
}

function spawnPopup(birdEl, text, kind) {
  const r = birdEl.getBoundingClientRect();
  const gr = gameRect();
  spawnPopupAt(r.left - gr.left + r.width/2, r.top - gr.top, text, kind);
}
function spawnPopupAt(x, y, text, kind) {
  const p = document.createElement('div');
  p.className = `popup ${kind}`;
  p.textContent = text;
  p.style.left = x + 'px';
  p.style.top  = y + 'px';
  popupLayer.appendChild(p);
  setTimeout(() => p.remove(), 950);
}

// ---------- HUD ----------
function updateHUD() {
  scoreEl.textContent = state.score;
  comboEl.textContent = 'x' + state.combo;
  comboEl.classList.toggle('hot', state.combo >= 4);
  timeEl.textContent  = state.timeLeft;
}

function resetFinalCountdown() {
  screens.game?.classList.remove('time-urgent', 'time-critical');
  timeHudItem?.classList.remove('time-urgent', 'time-critical');
  if (finalCountdownEl) {
    finalCountdownEl.classList.remove('time-urgent', 'time-critical');
    finalCountdownEl.classList.add('hidden');
  }
  finalCountdownNumEl?.classList.remove('is-ticking');
}

function updateFinalCountdown(prevTimeLeft, nextTimeLeft, { playSound = true } = {}) {
  const urgency = state.running ? getCountdownUrgency(nextTimeLeft) : 'none';
  const isUrgent = urgency === 'urgent';
  const isCritical = urgency === 'critical';

  for (const target of [screens.game, timeHudItem, finalCountdownEl]) {
    target?.classList.toggle('time-urgent', isUrgent);
    target?.classList.toggle('time-critical', isCritical);
  }

  if (urgency === 'none') {
    finalCountdownEl?.classList.add('hidden');
    finalCountdownNumEl?.classList.remove('is-ticking');
    if (playSound && state.running && shouldTriggerTimeUpTone(prevTimeLeft, nextTimeLeft)) {
      const tone = getCountdownTickTone(0);
      if (tone) beep(tone.freq, tone.dur, tone);
      vibrate([60, 40, 100]);
    }
    return;
  }

  finalCountdownEl?.classList.remove('hidden');
  if (finalCountdownNumEl) {
    finalCountdownNumEl.textContent = String(nextTimeLeft);
  }

  if (shouldTriggerUrgentTick(prevTimeLeft, nextTimeLeft)) {
    if (finalCountdownNumEl) {
      finalCountdownNumEl.classList.remove('is-ticking');
      void finalCountdownNumEl.offsetWidth;
      finalCountdownNumEl.classList.add('is-ticking');
    }
    if (playSound) {
      const tone = getCountdownTickTone(nextTimeLeft);
      if (tone) beep(tone.freq, tone.dur, tone);
      vibrate(isCritical ? 35 : 18);
    }
  }
}

function startTicker() {
  clearInterval(state.tickTimer);
  state.tickTimer = setInterval(() => {
    if (!state.running) return;
    const prevTimeLeft = state.timeLeft;
    state.timeLeft = Math.max(0, Math.ceil((state.endAt - performance.now()) / 1000));
    updateHUD();
    updateFinalCountdown(prevTimeLeft, state.timeLeft);
    if (state.timeLeft <= 0) endGame();
  }, 100);
}

// ---------- Lifecycle ----------
function startGame(level) {
  stopAllBirdCalls();
  void resumeAudioContextForGame({ reportBlocked: false });
  state.level = level;
  state.score = 0;
  state.combo = 1;
  state.bestCombo = 1;
  state.hits = 0;
  state.misses = 0;
  state.speciesHits.clear();
  state.speciesMisses.clear();
  state.timeLeft = DIFFICULTY[level].duration;
  state.running = false; // remains false during countdown
  state.paused = false;
  pauseState.countdownWasRunning = false;
  pauseEls.overlay?.classList.add('hidden');

  birdLayer.innerHTML = '';
  popupLayer.innerHTML = '';
  state.active.clear();
  state.recentlyExpired = [];
  resetLeaderboardRoundState();
  resetFinalCountdown();

  updateHUD();
  showScreen('game');
  screens.game.classList.toggle('expert', level === 'expert');
  runCountdown(3, () => {
    state.endAt = performance.now() + DIFFICULTY[level].duration * 1000;
    state.running = true;
    scheduleNextSpawn();
    startTicker();
  });
}

const countdownState = { timerId: 0, running: false, done: null };
const GO_HOLD_MS = 600;

function popCountdownText(numEl, text) {
  numEl.textContent = text;
  // Restart the pop animation
  numEl.style.animation = 'none';
  void numEl.offsetWidth;
  numEl.style.animation = '';
}

function runCountdown(from, done) {
  const overlay = $('#countdown');
  const numEl   = $('#countdown-num');
  countdownState.done = done;
  countdownState.running = true;
  screens.game.classList.add('countdown');
  overlay.classList.remove('hidden');

  let n = from;
  const tick = () => {
    if (n <= 0) {
      popCountdownText(numEl, 'Go!');
      vibrate(40);
      beep(880, 0.12);
      countdownState.running = false;
      // The game starts on "Go!"; the overlay lingers briefly, then fades.
      countdownState.timerId = setTimeout(() => {
        overlay.classList.add('hidden');
        screens.game.classList.remove('countdown');
      }, GO_HOLD_MS);
      done();
      return;
    }
    popCountdownText(numEl, String(n));
    vibrate(40);
    beep(n === 1 ? 660 : 440, 0.08);
    n--;
    countdownState.timerId = setTimeout(tick, 1000);
  };
  tick();
}

function cancelCountdown() {
  clearTimeout(countdownState.timerId);
  countdownState.running = false;
  $('#countdown').classList.add('hidden');
  screens.game.classList.remove('countdown');
}

function endGame() {
  state.running = false;
  clearTimeout(state.spawnTimer);
  clearInterval(state.tickTimer);
  resetFinalCountdown();

  // Clear remaining birds
  state.recentlyExpired = [];
  for (const [id] of state.active) removeBird(id, false);

  $('#final-score').textContent = state.score;
  $('#best-combo').textContent  = 'x' + state.bestCombo;
  $('#hits').textContent        = state.hits;
  $('#misses').textContent      = state.misses;

  applyRank(state.score, state.level);

  // Best score per level (localStorage)
  try {
    const key = `birdle_best_${state.level}`;
    const prev = parseInt(localStorage.getItem(key) || '0', 10);
    const isNew = state.score > prev;
    if (isNew) localStorage.setItem(key, String(state.score));
    const best = Math.max(prev, state.score);
    $('#best-record').textContent =
      `${state.level === 'expert' ? 'Expert' : 'Regular'} best: ${best}` + (isNew ? ' — NEW!' : '');
  } catch (_) { /* ignore */ }

  refreshBestPreview();
  renderFieldLog();
  showScreen('end');
  syncLeaderboardSubmitCard();
  void loadGlobalLeaderboard(true);
}

function quitToHome() {
  state.running = false;
  state.paused = false;
  cancelCountdown();
  clearTimeout(state.spawnTimer);
  clearInterval(state.tickTimer);
  resetFinalCountdown();
  stopAllBirdCalls();
  birdLayer.innerHTML = '';
  popupLayer.innerHTML = '';
  state.active.clear();
  state.recentlyExpired = [];
  pauseEls.overlay?.classList.add('hidden');
  showScreen('start');
}

// ---------- Auto-pause (tab/app switch mid-game) ----------
const pauseState = {
  startedAt: 0,
  countdownWasRunning: false,
};

function pauseGame() {
  if (state.paused) return;
  if (!state.running && !countdownState.running) return;

  state.paused = true;
  pauseState.startedAt = performance.now();
  pauseState.countdownWasRunning = countdownState.running;

  if (countdownState.running) cancelCountdown();
  clearTimeout(state.spawnTimer);
  clearInterval(state.tickTimer);

  // Freeze each bird's remaining lifetime so nothing expires while hidden.
  const now = performance.now();
  for (const entry of state.active.values()) {
    clearTimeout(entry.timeoutId);
    entry.remainingMs = Math.max(0, entry.expireAt - now);
  }
  state.recentlyExpired = [];

  for (const call of activeBirdCalls) {
    try { call.audio.pause(); } catch (_) { /* ignore */ }
  }

  pauseEls.overlay?.classList.remove('hidden');
}

function resumeGame() {
  if (!state.paused) return;
  state.paused = false;
  const pausedMs = performance.now() - pauseState.startedAt;
  pauseEls.overlay?.classList.add('hidden');

  // Paused mid-countdown: restart it so the player can reorient.
  if (pauseState.countdownWasRunning) {
    pauseState.countdownWasRunning = false;
    runCountdown(3, countdownState.done);
    return;
  }

  state.endAt += pausedMs;
  const now = performance.now();
  for (const [id, entry] of state.active) {
    const remainingMs = entry.remainingMs ?? 0;
    entry.expireAt = now + remainingMs;
    entry.timeoutId = setTimeout(() => removeBird(id, false, true), remainingMs);
    delete entry.remainingMs;
  }

  for (const call of activeBirdCalls) {
    if (call.stopped) continue;
    const playAttempt = call.audio.play();
    if (playAttempt && typeof playAttempt.catch === 'function') {
      playAttempt.catch(() => { /* audio stays muted; tooltip already explains */ });
    }
  }

  scheduleNextSpawn();
  startTicker();
  updateHUD();
  updateFinalCountdown(state.timeLeft, state.timeLeft, { playSound: false });
}

// ---------- Tiny sound (Web Audio) ----------
let audioCtx = null;
function getAudioContext() {
  if (audioCtx) return audioCtx;

  const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextCtor) {
    reportAudioStatus(AUDIO_STATUS.UNSUPPORTED);
    return null;
  }

  audioCtx = new AudioContextCtor();
  return audioCtx;
}

async function resumeAudioContextForGame({ reportBlocked = true } = {}) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    if (ctx.state === 'running') {
      if (audioTipEls.tooltip?.classList.contains('is-alert')) hideAudioTooltip();
      return true;
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
      if (ctx.state === 'running') {
        if (audioTipEls.tooltip?.classList.contains('is-alert')) hideAudioTooltip();
        return true;
      }
    }

    if (reportBlocked) reportAudioStatus(AUDIO_STATUS.BLOCKED);
  } catch (_) {
    if (reportBlocked) reportAudioStatus(AUDIO_STATUS.BLOCKED);
  }
  return false;
}

function playTone(ctx, freq, dur, type = 'sine', volume = BEEP_VOLUME) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.value = volume;
  o.connect(g).connect(ctx.destination);
  o.start();
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  o.stop(ctx.currentTime + dur + 0.02);
}

function beep(freq, dur, { type = 'sine', volume = BEEP_VOLUME } = {}) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void resumeAudioContextForGame().then((ready) => {
        if (ready) playTone(ctx, freq, dur, type, volume);
      });
      return;
    }

    if (ctx.state !== 'running') {
      reportAudioStatus(AUDIO_STATUS.BLOCKED);
      return;
    }

    playTone(ctx, freq, dur, type, volume);
  } catch (_) {
    reportAudioStatus(AUDIO_STATUS.UNSUPPORTED);
  }
}

function enableAudioFromTooltip() {
  void resumeAudioContextForGame().then((ready) => {
    if (!ready) return;
    hideAudioTooltip();
    beep(660, 0.05);
  });
}

// ---------- Bird calls ----------
const birdCallPreloads = new Map();
const activeBirdCalls = new Set();

function configureBirdCallAudio(audio) {
  const previousStatus = getMediaAudioStatus(audio);

  try {
    audio.muted = false;
    audio.volume = getBirdCallVolume({ boosted: voiceBoostManual || isDaylightModeActive });
  } catch (_) {
    reportAudioStatus(AUDIO_STATUS.UNSUPPORTED);
    return;
  }

  if (previousStatus === AUDIO_STATUS.MUTED || previousStatus === AUDIO_STATUS.LOW) {
    reportAudioStatus(previousStatus);
  }
}

function updateBirdCallVolumes() {
  const boosted = voiceBoostManual || isDaylightModeActive;
  const volume = getBirdCallVolume({ boosted });
  for (const audio of birdCallPreloads.values()) {
    try { audio.volume = volume; } catch (_) {}
  }
}

function preloadBirdCalls() {
  for (const bird of BIRDS) {
    if (birdCallPreloads.has(bird.id)) continue;
    try {
      const flyingImage = new Image();
      flyingImage.src = bird.takeoff;
      const audio = new Audio(bird.sound);
      audio.preload = 'auto';
      audio.load();
      birdCallPreloads.set(bird.id, audio);
    } catch (_) { /* no audio */ }
  }
}

function playBirdCall(species) {
  if (!species || !species.sound) return null;

  try {
    const preload = birdCallPreloads.get(species.id);
    const audio = preload ? preload.cloneNode(true) : new Audio(species.sound);
    const call = { audio, stopped: false };
    const markDone = () => {
      call.stopped = true;
      activeBirdCalls.delete(call);
    };

    audio.preload = 'auto';
    configureBirdCallAudio(audio);
    audio.addEventListener('ended', markDone, { once: true });
    audio.addEventListener('error', markDone, { once: true });
    activeBirdCalls.add(call);

    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise
        .then(() => {
          const status = getMediaAudioStatus(audio);
          if (status !== AUDIO_STATUS.OK) reportAudioStatus(status);
        })
        .catch(() => {
          reportAudioStatus(AUDIO_STATUS.BLOCKED);
          stopBirdCall(call);
        });
    }

    return call;
  } catch (_) {
    reportAudioStatus(AUDIO_STATUS.UNSUPPORTED);
    return null;
  }
}

function stopBirdCall(call) {
  if (!call || call.stopped) return;
  call.stopped = true;
  activeBirdCalls.delete(call);

  try {
    call.audio.pause();
    call.audio.currentTime = 0;
    call.audio.removeAttribute('src');
    call.audio.load();
  } catch (_) { /* no audio */ }
}

function stopAllBirdCalls() {
  for (const call of [...activeBirdCalls]) stopBirdCall(call);
}

// ---------- High-score / settings persistence ----------
const BEST_KEYS = ['birdle_best_regular', 'birdle_best_expert'];

function refreshBestPreview() {
  const el = $('#start-bests');
  if (!el) return;
  let r = 0, e = 0;
  try {
    r = parseInt(localStorage.getItem('birdle_best_regular') || '0', 10);
    e = parseInt(localStorage.getItem('birdle_best_expert')  || '0', 10);
  } catch (_) { /* ignore */ }
  el.textContent = (r || e) ? `Best — Regular: ${r}  ·  Expert: ${e}` : '';
}

let _feedbackTimer = 0;
function flashStartFeedback(msg) {
  const el = $('#start-feedback');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_feedbackTimer);
  _feedbackTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function resetBestScores() {
  if (!confirm('Clear your best scores for both Regular and Expert? This cannot be undone.')) return;
  try { BEST_KEYS.forEach(k => localStorage.removeItem(k)); } catch (_) { /* ignore */ }
  refreshBestPreview();
  flashStartFeedback('Best scores cleared.');
}


// ---------- Training (interactive walkthrough) ----------
const TRAINING_STEPS = [
  {
    species: 'american_robin',
    msg: 'A bird appeared in the trees! Tap the matching button below to identify it.',
    hint: true,
  },
  {
    species: 'scrub_jay',
    msg: 'Nice! One more — try this one without a hint. (In the real game, wrong taps cost points.)',
    hint: false,
  },
];

const trainingState = { step: 0, birdEl: null, buttonsBuilt: false, call: null };

function buildTrainingButtons() {
  const root = $('#training-buttons');
  root.innerHTML = '';
  for (const b of BIRDS) {
    const btn = document.createElement('button');
    btn.className = 'bird-btn';
    btn.dataset.species = b.id;
    btn.innerHTML = `<img src="${b.img}" alt="${b.name}" /><span>${b.name}</span>`;
    bindInstantPress(btn, () => onTrainingGuess(b.id, btn));
    root.appendChild(btn);
  }
}

function startTraining() {
  stopAllBirdCalls();
  if (!trainingState.buttonsBuilt) {
    buildTrainingButtons();
    trainingState.buttonsBuilt = true;
  }
  trainingState.step = 0;
  $('#training-bird-layer').innerHTML = '';
  showScreen('training');
  // Wait one frame so the screen has its final size before placing the bird.
  requestAnimationFrame(presentTrainingStep);
}

function presentTrainingStep() {
  const step = TRAINING_STEPS[trainingState.step];
  if (!step) return finishTraining();

  $('#training-step-num').textContent = trainingState.step + 1;
  $('#training-msg').textContent = step.msg;

  // Reset hint highlights
  document.querySelectorAll('#training-buttons .bird-btn').forEach(b => b.classList.remove('hint-glow'));
  if (step.hint) {
    const btn = document.querySelector(`#training-buttons .bird-btn[data-species="${step.species}"]`);
    if (btn) btn.classList.add('hint-glow');
  }

  spawnTrainingBird(step.species);
}

function spawnTrainingBird(speciesId) {
  const species = BIRDS_BY_ID.get(speciesId);
  if (!species) return;
  const layer = $('#training-bird-layer');
  stopBirdCall(trainingState.call);
  trainingState.call = null;
  layer.innerHTML = '';

  const rect = screens.training.getBoundingClientRect();
  const baseSize = Math.min(rect.width, rect.height);
  const size = Math.round(baseSize * 0.16);

  const xMin = TREE_ZONE.xMin * rect.width;
  const xMax = TREE_ZONE.xMax * rect.width  - size;
  const yMin = TREE_ZONE.yMin * rect.height + 60; // leave room for banner
  const yMax = TREE_ZONE.yMax * rect.height - size;

  const el = document.createElement('div');
  el.className = 'bird training-bird';
  el.style.width  = size + 'px';
  el.style.height = size + 'px';
  el.style.left   = randomBetween(xMin, xMax) + 'px';
  el.style.top    = randomBetween(yMin, yMax) + 'px';
  el.innerHTML = `<img src="${species.img}" alt="" draggable="false" />`;
  layer.appendChild(el);
  trainingState.birdEl = el;
  trainingState.call = playBirdCall(species);
}

function onTrainingGuess(speciesId, btnEl) {
  const step = TRAINING_STEPS[trainingState.step];
  if (!step) return;

  if (speciesId === step.species) {
    flashBtn(btnEl, 'flash-correct');
    btnEl.classList.remove('hint-glow');
    stopBirdCall(trainingState.call);
    trainingState.call = null;
    if (trainingState.birdEl) {
      const dying = trainingState.birdEl;
      showTakeoff(dying, BIRDS_BY_ID.get(speciesId));
      dying.classList.add('caught');
      setTimeout(() => dying.remove(), CAUGHT_DURATION_MS);
    }
    beep(880, 0.07);
    vibrate([30, 20, 30]);
    trainingState.step++;
    setTimeout(presentTrainingStep, CAUGHT_DURATION_MS + 140);
  } else {
    flashBtn(btnEl, 'flash-wrong');
    beep(180, 0.12);
    vibrate(120);
    $('#training-msg').textContent = "Not quite — that's a different bird. Try again!";
  }
}

function finishTraining() {
  $('#training-step-num').textContent = '✓';
  $('#training-msg').textContent = "You're ready. Good luck out there!";
  setTimeout(() => startGame(state.level), 900);
}

function skipTraining() {
  stopAllBirdCalls();
  startGame(state.level);
}

function beginPlay() {
  void requestAppFullscreen({
    target: $('#app') || document.documentElement,
    doc: document,
    orientation: window.screen?.orientation,
  });
  preloadBirdCalls();
  remindForAudioExperience();
  void resumeAudioContextForGame({ reportBlocked: false });
  startTraining();
}

// ---------- Wire up ----------
function init() {
  initializeFieldGuide(document, { birds: BIRDS });
  buildBirdButtons();
  resetLeaderboardRoundState();
  initIntro();

  const daylightBtn = $('#btn-toggle-daylight');
  if (daylightBtn) {
    const matchMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : null;
    let manualPreference = null;
    try {
      const stored = localStorage.getItem('birdle_daylight_mode');
      if (stored === 'true') manualPreference = 'light';
      else if (stored === 'false') manualPreference = 'dark';
    } catch (_) {}

    const setDaylightMode = (enabled) => {
      isDaylightModeActive = Boolean(enabled);
      if (enabled) {
        document.body.classList.add('daylight-mode', 'sunlight-mode');
        daylightBtn.textContent = '☾ Dark Mode';
      } else {
        document.body.classList.remove('daylight-mode', 'sunlight-mode');
        daylightBtn.textContent = '☀ Broad Daylight Mode';
      }
      updateBirdCallVolumes();
    };

    let isDaylightMode = shouldUseSunlightMode({
      matchMedia,
      manualPreference,
    });
    setDaylightMode(isDaylightMode);

    daylightBtn.addEventListener('click', () => {
      manualPreference = isDaylightMode ? 'dark' : 'light';
      isDaylightMode = !isDaylightMode;
      setDaylightMode(isDaylightMode);
      try {
        localStorage.setItem('birdle_daylight_mode', String(isDaylightMode));
      } catch (_) {}
    });

    if (manualPreference === null && matchMedia) {
      const updateAutomatically = () => {
        if (manualPreference !== null) return;
        const auto = shouldUseSunlightMode({ matchMedia });
        if (auto !== isDaylightMode) {
          isDaylightMode = auto;
          setDaylightMode(isDaylightMode);
        }
      };
      const washed = matchMedia('(light-level: washed)');
      const contrast = matchMedia('(prefers-contrast: more)');
      washed?.addEventListener?.('change', updateAutomatically);
      contrast?.addEventListener?.('change', updateAutomatically);
    }

    // Calibrate once on load using the Ambient Light Sensor when available.
    if (manualPreference === null && typeof window !== 'undefined' && 'AmbientLightSensor' in window) {
      try {
        const sensor = new window.AmbientLightSensor();
        sensor.addEventListener('reading', () => {
          if (manualPreference !== null) return;
          const auto = shouldUseSunlightMode({ matchMedia, ambientLight: sensor.illuminance });
          if (auto !== isDaylightMode) {
            isDaylightMode = auto;
            setDaylightMode(isDaylightMode);
          }
        });
        sensor.start();
      } catch (_) { /* sensor is best-effort */ }
    }
  }

  if (leaderboardEls.submitName) {
    leaderboardEls.submitName.maxLength = MAX_LEADERBOARD_NAME_LENGTH;
    leaderboardEls.submitName.addEventListener('input', () => {
      if (!leaderboardState.submitting) setSubmitFeedback('');
    });
  }

  $('#btn-start').addEventListener('click', startFromLanding);
  $('#btn-back-start').addEventListener('click', () => showScreen('start'));
  $('#btn-quit').addEventListener('click', quitToHome);
  $('#btn-replay').addEventListener('click', () => startGame(state.level));
  $('#btn-home').addEventListener('click', () => showScreen('start'));

  document.querySelectorAll('.diff-btn').forEach(b => {
    b.addEventListener('click', () => {
      state.level = b.dataset.level;
      showScreen('howto');
    });
  });

  $('#btn-howto-play').addEventListener('click', beginPlay);
  $('#btn-howto-back').addEventListener('click', () => showScreen('difficulty'));

  $('#btn-training-skip').addEventListener('click', skipTraining);
  $('#btn-reset-scores').addEventListener('click', resetBestScores);
  pauseEls.resume?.addEventListener('click', resumeGame);
  pauseEls.quit?.addEventListener('click', quitToHome);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pauseGame();
  });
  audioTipEls.tooltip?.addEventListener('click', enableAudioFromTooltip);
  leaderboardEls.submitAction?.addEventListener('click', openLeaderboardForm);
  leaderboardEls.skipAction?.addEventListener('click', skipLeaderboardSubmission);
  leaderboardEls.cancelAction?.addEventListener('click', closeLeaderboardForm);
  leaderboardEls.submitForm?.addEventListener('submit', submitLeaderboardScore);
  installEls.action?.addEventListener('click', promptAppInstall);
  installEls.dismiss?.addEventListener('click', dismissAppInstallPrompt);
  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);
  window.setTimeout(enableInstallPromptFallback, 1200);

  refreshBestPreview();
  syncInstallPrompt();
  refreshPendingEntries();
  if (leaderboardState.pendingEntries.length > 0 && leaderboardState.entries.length === 0) {
    leaderboardState.entries = readCachedLeaderboard(getLeaderboardStorage());
  }
  renderLeaderboardLists();
  syncLeaderboardSubmitCard();
  void loadGlobalLeaderboard();
  subscribeToLeaderboardChanges();
  window.addEventListener('online', () => {
    renderLeaderboardLists();
    syncLeaderboardSubmitCard();
    void loadGlobalLeaderboard(true);
  });
  window.addEventListener('offline', () => {
    refreshPendingEntries();
    renderLeaderboardLists();
    syncLeaderboardSubmitCard();
  });

  // Register service worker for offline play
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ });
    });
  }

  // Keep birds inside bounds on resize
  window.addEventListener('resize', () => {
    const rect = gameRect();
    for (const { el } of state.active.values()) {
      const w = parseFloat(el.style.width);
      const h = parseFloat(el.style.height);
      const x = Math.min(parseFloat(el.style.left), TREE_ZONE.xMax * rect.width  - w);
      const y = Math.min(parseFloat(el.style.top),  TREE_ZONE.yMax * rect.height - h);
      el.style.left = Math.max(TREE_ZONE.xMin * rect.width,  x) + 'px';
      el.style.top  = Math.max(TREE_ZONE.yMin * rect.height, y) + 'px';
    }
  });
}

init();
