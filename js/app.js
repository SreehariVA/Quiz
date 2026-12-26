let REMOTE_QUESTIONS = [];
let sharedQuestionsError = '';

// Dynamic runtime data (defaults + globally shared + questions saved in this browser)
let TOPICS = [];
let QUESTION_BANKS = {};
let ALL_QUESTIONS = [];
let QUESTION_MAP = {};

function rebuildDataStore() {
  TOPICS = JSON.parse(JSON.stringify(DEFAULT_TOPICS));
  QUESTION_BANKS = JSON.parse(JSON.stringify(DEFAULT_QUESTION_BANKS));

  applyQuestionItems(REMOTE_QUESTIONS, true);
  try {
    const custom = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_DATA)) || [];
    if (!Array.isArray(custom)) throw new Error('Saved question data is not a valid list.');
    applyQuestionItems(custom);
  } catch (err) {
    console.warn('Could not load custom imported questions:', err);
    const status = document.getElementById('localQuestionsStatus');
    if (status) status.textContent = `Could not load saved questions from this browser: ${err.message}`;
  }

  ALL_QUESTIONS = Object.values(QUESTION_BANKS).flat();
  QUESTION_MAP = Object.fromEntries(ALL_QUESTIONS.map(q => [q.id, q]));
  builderConfig.topics = TOPICS.map(t => t.id);
}

function applyQuestionItems(items, shared = false) {
  if (!Array.isArray(items)) return;
  items.forEach(item => {
    if (!item || !item.id || !item.question || !Array.isArray(item.options) || item.options.length < 2) return;
    if (shared && DEFAULT_QUESTION_IDS.has(item.id)) return;
    const topicId = item.topic || 'imported';
    if (!QUESTION_BANKS[topicId]) {
      QUESTION_BANKS[topicId] = [];
      TOPICS.push({
        id: topicId,
        title: topicId.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
        subtitle: 'Imported custom question set',
        type: item.type || 'static',
        lastUpdated: item.lastUpdated || '2026-12',
        color: 'emerald',
        icon: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`
      });
    }
    Object.keys(QUESTION_BANKS).forEach(existingTopicId => {
      if (existingTopicId !== topicId) {
        QUESTION_BANKS[existingTopicId] = QUESTION_BANKS[existingTopicId].filter(q => q.id !== item.id);
      }
    });
    const existingIdx = QUESTION_BANKS[topicId].findIndex(q => q.id === item.id);
    if (existingIdx >= 0) QUESTION_BANKS[topicId][existingIdx] = item;
    else QUESTION_BANKS[topicId].push(item);
  });
}

const SCORING_PRESETS = {
  ssc:  { label: 'SSC CGL (+2 / -0.50)', correct: 2, wrong: -0.5 },
  rrb:  { label: 'RRB NTPC (+1 / -0.33)', correct: 1, wrong: -1/3 },
  none: { label: 'No Negative (+1 / 0)', correct: 1, wrong: 0 }
};

// =========================================================================
// APP STATE
// =========================================================================
let builderConfig = {
  topics: [],
  limit: 25,
  type: 'all',
  mode: 'practice',
  scoring: 'ssc'
};

let activeSession = null;
let timerInterval = null;
let autoAdvanceTimeout = null;
let autoAdvanceEnabled = localStorage.getItem(STORAGE_KEYS.AUTO_ADVANCE) !== 'false';
let currentReviewFilter = 'all';
let confirmCallback = null;

// Color theme helper for topic cards
const COLOR_MAP = {
  indigo:  { bg: 'bg-indigo-50 dark:bg-indigo-950/50', text: 'text-indigo-600 dark:text-indigo-400', bar: 'bg-indigo-600' },
  amber:   { bg: 'bg-amber-50 dark:bg-amber-950/50', text: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-500' },
  sky:     { bg: 'bg-sky-50 dark:bg-sky-950/50', text: 'text-sky-600 dark:text-sky-400', bar: 'bg-sky-500' },
  emerald: { bg: 'bg-emerald-50 dark:bg-emerald-950/50', text: 'text-emerald-600 dark:text-emerald-400', bar: 'bg-emerald-500' }
};

// =========================================================================
// INITIALIZATION
// =========================================================================
async function init() {
  rebuildDataStore();
  initTheme();
  initSettings();
  initCyberCursor();
  initSwipeHandlers();
  initKeyboardHandlers();
  window.addEventListener('popstate', handleViewPopState);
  window.addEventListener('pagehide', persistActiveQuizSession);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistActiveQuizSession();
  });
  const initialView = viewFromHash() || 'dashboardView';
  const initialRoute = routeForView(initialView);
  const initialSavedSession = initialView === 'quizView' ? getSavedSession() : null;
  history.replaceState({ quizHubView: initialView }, '', `${location.pathname}${location.search}#${initialRoute}`);
  renderDashboard();
  if (initialView === 'revisionQuestionsView') {
    openSavedRevisionView('none');
  } else if (initialView !== 'dashboardView' && initialView !== 'quizView') {
    showView('dashboardView', 'replace');
  }
  updateAutoAdvanceUI();
  updateLocalQuestionsStatus();
  await loadSharedQuestions();
  if (initialSavedSession) {
    try {
      activeSession = getResumableSession(initialSavedSession);
      openQuizView('none');
    } catch (err) {
      console.error('Could not restore the saved quiz:', err);
      document.getElementById('resumeSummary').textContent = err.message;
      showView('dashboardView', 'replace');
    }
  } else if (initialView === 'quizView') {
    showView('dashboardView', 'replace');
  }
}

function isSupabaseConfigured() {
  return /^https:\/\/[^/]+\.supabase\.co\/?$/.test(SUPABASE_CONFIG.url)
    && SUPABASE_CONFIG.anonKey !== 'YOUR_SUPABASE_ANON_KEY';
}

function setSharedQuestionsStatus(message, isError = false) {
  const el = document.getElementById('sharedQuestionsStatus');
  el.textContent = message;
  el.className = isError
    ? 'text-xs font-semibold px-3 py-2 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
    : 'text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';
  el.classList.remove('hidden');
}

function mapSharedQuestion(row) {
  return {
    id: row.id,
    topic: row.topic,
    type: row.type,
    lastUpdated: row.last_updated,
    question: row.question,
    options: row.options,
    answer: row.answer,
    description: row.description,
    trick: row.trick
  };
}

async function loadSharedQuestions() {
  if (!isSupabaseConfigured()) {
    sharedQuestionsError = 'Global questions are not configured. Locally saved questions are still available.';
    setSharedQuestionsStatus(sharedQuestionsError, true);
    return;
  }

  try {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const url = `${SUPABASE_CONFIG.url.replace(/\/$/, '')}/rest/v1/questions?select=id,topic,type,last_updated,question,options,answer,description,trick&order=created_at.asc&limit=1000&offset=${offset}`;
      const response = await fetch(url, {
        headers: {
          apikey: SUPABASE_CONFIG.anonKey,
          Authorization: `Bearer ${SUPABASE_CONFIG.anonKey}`
        }
      });
      if (!response.ok) throw new Error(`Supabase request failed (${response.status}): ${await response.text()}`);
      const page = await response.json();
      if (!Array.isArray(page)) throw new Error('Supabase returned an invalid question list.');
      rows.push(...page);
      if (page.length < 1000) break;
    }

    REMOTE_QUESTIONS = rows
      .map(mapSharedQuestion)
      .filter(q => isValidQuestion(q) && !DEFAULT_QUESTION_IDS.has(q.id));
    sharedQuestionsError = '';
    rebuildDataStore();
    if (!activeSession) renderDashboard();
    setSharedQuestionsStatus(`${REMOTE_QUESTIONS.length} globally shared question(s) loaded.`);
  } catch (err) {
    sharedQuestionsError = `Could not load global questions: ${err.message}`;
    console.error(sharedQuestionsError, err);
    setSharedQuestionsStatus(`${sharedQuestionsError} Locally saved questions are still available.`, true);
  }
}

function isValidQuestion(q) {
  return q
    && typeof q.id === 'string'
    && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(q.id)
    && typeof q.topic === 'string'
    && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(q.topic)
    && (q.type === 'static' || q.type === 'dynamic')
    && typeof q.question === 'string'
    && q.question.trim().length > 0
    && q.question.length <= 2000
    && Array.isArray(q.options)
    && q.options.length >= 2
    && q.options.length <= 4
    && q.options.every(option => typeof option === 'string' && option.trim().length > 0 && option.length <= 500)
    && Number.isInteger(q.answer)
    && q.answer >= 0
    && q.answer < q.options.length
    && typeof q.lastUpdated === 'string'
    && /^\d{4}-(0[1-9]|1[0-2])$/.test(q.lastUpdated)
    && (q.description === undefined || (typeof q.description === 'string' && q.description.length <= 5000))
    && (q.trick === undefined || (typeof q.trick === 'string' && q.trick.length <= 1000));
}

function updateLocalQuestionsStatus() {
  const status = document.getElementById('localQuestionsStatus');
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_DATA) || '[]');
    if (!Array.isArray(saved)) throw new Error('Saved question data is not a valid list.');
    status.textContent = saved.length
      ? `${saved.length} custom question(s) are saved in this browser and load automatically on your next visit.`
      : 'Local saves apply only to this browser. Use "Publish Globally" to share questions with everyone.';
  } catch (err) {
    console.error('Could not read saved questions from browser storage:', err);
    status.textContent = `Could not read saved questions from this browser: ${err.message}`;
  }
}

function getRevisionQuestions() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.REVISION_QUESTIONS) || '[]');
  if (!Array.isArray(saved)) throw new Error('Saved revision questions are not a valid list.');
  if (saved.some(question => !isValidQuestion(question))) {
    throw new Error('Some saved revision questions are invalid. Remove or replace the damaged saved data before continuing.');
  }
  return saved;
}

function showRevisionStatus(message, isError = false) {
  const status = document.getElementById('revisionStatusMsg');
  if (!status) return;
  status.textContent = message;
  status.className = isError
    ? 'text-xs font-semibold px-3 py-2 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
    : 'text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';
  status.classList.remove('hidden');
}

function showRevisionFeedback(message, isError = false) {
  const feedback = document.getElementById('revisionActionFeedback');
  feedback.textContent = message;
  feedback.className = isError
    ? 'text-xs font-semibold px-3 py-2 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
    : 'text-xs font-semibold px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800';
}

function updateRevisionSaveButton(question) {
  const button = document.getElementById('revisionSaveBtn');
  const label = document.getElementById('revisionSaveLabel');
  let isSaved = false;
  try {
    isSaved = getRevisionQuestions().some(saved => saved.id === question.id);
  } catch (err) {
    console.error('Could not check the saved revision list:', err);
    showRevisionFeedback(`Could not check saved questions: ${err.message}`, true);
  }
  label.textContent = isSaved ? 'Saved for revision' : 'Save for revision';
  button.title = isSaved ? 'Remove question from your revision list' : 'Save question for revision';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-pressed', String(isSaved));
  button.className = isSaved
    ? 'flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 dark:border-indigo-600 text-indigo-700 dark:text-indigo-200 text-xs font-semibold transition-colors'
    : 'flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors';
  button.querySelector('svg').setAttribute('fill', isSaved ? 'currentColor' : 'none');
}

function toggleRevisionSaveCurrent() {
  const question = getCurrentQuestion();
  if (!question) return;

  try {
    const saved = getRevisionQuestions();
    const existingIndex = saved.findIndex(item => item.id === question.id);
    if (existingIndex >= 0) {
      saved.splice(existingIndex, 1);
    } else {
      saved.push(JSON.parse(JSON.stringify(question)));
    }
    localStorage.setItem(STORAGE_KEYS.REVISION_QUESTIONS, JSON.stringify(saved));
    renderCurrentQuestion();
    renderSavedRevisionQuestions();
    showRevisionFeedback(existingIndex >= 0
      ? 'Removed from your personal revision list.'
      : 'Saved to your personal revision list.');
  } catch (err) {
    console.error('Could not update your revision list:', err);
    showRevisionFeedback(`Could not save this question: ${err.message}`, true);
  }
}

function renderSavedRevisionQuestions() {
  const list = document.getElementById('revisionQuestionsList');
  const summary = document.getElementById('revisionQuestionsSummary');
  const startButton = document.getElementById('startSavedRevisionBtn');
  const count = document.getElementById('revisionQuestionsCount');
  if (!list || !summary || !startButton || !count) return;

  let questions;
  try {
    questions = getRevisionQuestions();
  } catch (err) {
    console.error('Could not render saved revision questions:', err);
    summary.textContent = 'Your saved revision list could not be loaded.';
    count.textContent = 'Your saved revision list could not be loaded.';
    list.innerHTML = '';
    startButton.classList.add('hidden');
    showRevisionStatus(`Could not load saved questions: ${err.message}`, true);
    return;
  }

  document.getElementById('revisionStatusMsg').classList.add('hidden');
  summary.textContent = questions.length
    ? `${questions.length} question(s) saved in your personal revision list.`
    : 'Save questions while practicing to build your personal revision list.';
  count.textContent = questions.length
    ? `${questions.length} question(s) saved. Select to review or practice them.`
    : 'No questions saved yet. Save a question during practice, then find it here.';
  startButton.classList.toggle('hidden', questions.length === 0);

  if (!questions.length) {
    list.innerHTML = '<p class="text-sm text-slate-500 dark:text-slate-400 md:col-span-2">Your saved questions will appear here.</p>';
    return;
  }

  list.innerHTML = questions.map(question => `
    <article class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">${escapeHtml(question.topic.replace(/_/g, ' '))} · ${escapeHtml(question.id)}</p>
          <p class="mt-1 text-sm font-semibold text-slate-900 dark:text-white">${escapeHtml(question.question)}</p>
        </div>
        <button onclick="removeRevisionQuestion('${escapeHtml(question.id)}')" aria-label="Remove question from revision list" title="Remove from revision list" class="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <p class="text-xs text-slate-600 dark:text-slate-300"><span class="font-bold text-emerald-700 dark:text-emerald-400">Answer:</span> ${escapeHtml(question.options[question.answer])}</p>
      <p class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(question.description || 'No explanation provided.')}</p>
    </article>
  `).join('');
}

function removeRevisionQuestion(questionId) {
  try {
    const saved = getRevisionQuestions();
    const remaining = saved.filter(question => question.id !== questionId);
    if (remaining.length === saved.length) return;
    localStorage.setItem(STORAGE_KEYS.REVISION_QUESTIONS, JSON.stringify(remaining));
    rebuildDataStore();
    renderDashboard();
    showView('revisionQuestionsView');
    updateLocalQuestionsStatus();
    showRevisionStatus('Question removed from your revision list.');
  } catch (err) {
    console.error('Could not remove question from your revision list:', err);
    showRevisionStatus(`Could not remove the saved question: ${err.message}`, true);
  }
}

function startSavedRevision() {
  let questions;
  try {
    questions = getRevisionQuestions();
  } catch (err) {
    console.error('Could not start saved-question revision:', err);
    showRevisionStatus(`Could not load your saved questions: ${err.message}`, true);
    return;
  }
  if (!questions.length) return;

  questions.forEach(question => {
    if (!QUESTION_MAP[question.id]) QUESTION_MAP[question.id] = question;
  });
  createSession({
    title: `Saved Questions (${questions.length})`,
    mode: 'practice',
    scoring: 'ssc',
    questionIds: questions.map(question => question.id)
  });
}

// =========================================================================
// LOCAL STORAGE HELPERS
// =========================================================================
function getTopicStats() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.STATS)) || {};
  } catch {
    return {};
  }
}

function saveTopicAnswerRecord(questionId, isCorrect) {
  const stats = getTopicStats();
  stats[questionId] = { correct: isCorrect, ts: Date.now() };
  localStorage.setItem(STORAGE_KEYS.STATS, JSON.stringify(stats));
}

function getSavedSession() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSION));
  } catch {
    return null;
  }
}

function persistSession() {
  if (activeSession) {
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(activeSession));
    if (activeSession.topicId) {
      const records = getTopicSessionRecords();
      records[activeSession.topicId] = {
        ...records[activeSession.topicId],
        activeSession: JSON.parse(JSON.stringify(activeSession))
      };
      localStorage.setItem(STORAGE_KEYS.TOPIC_SESSIONS, JSON.stringify(records));
    }
  }
}

function getTopicSessionRecords() {
  try {
    const records = JSON.parse(localStorage.getItem(STORAGE_KEYS.TOPIC_SESSIONS) || '{}');
    if (!records || typeof records !== 'object' || Array.isArray(records)) return {};
    return Object.fromEntries(Object.entries(records)
      .filter(([, record]) => record && typeof record === 'object' && !Array.isArray(record))
      .map(([topicId, record]) => [topicId, {
        activeSession: record.activeSession && typeof record.activeSession === 'object' ? record.activeSession : null,
        lastResult: record.lastResult && Array.isArray(record.lastResult.questionIds) ? record.lastResult : null
      }]));
  } catch (error) {
    console.warn('Could not read saved topic sessions:', error);
    return {};
  }
}

function persistActiveQuizSession() {
  if (!document.getElementById('quizView').classList.contains('hidden')) persistSession();
}

function clearSavedSession() {
  localStorage.removeItem(STORAGE_KEYS.SESSION);
}

// =========================================================================
// VIEW SWITCHING
// =========================================================================
const VIEW_ROUTES = {
  dashboardView: 'dashboard',
  revisionQuestionsView: 'revision',
  quizView: 'quiz',
  resultsView: 'results'
};

function routeForView(viewId) {
  return VIEW_ROUTES[viewId];
}

function viewFromHash() {
  const route = location.hash.slice(1);
  return Object.keys(VIEW_ROUTES).find(viewId => VIEW_ROUTES[viewId] === route) || null;
}

function showView(viewId, historyMode = 'push') {
  const viewIds = Object.keys(VIEW_ROUTES);
  if (!VIEW_ROUTES[viewId]) throw new Error(`Unknown application view: ${viewId}`);
  const currentView = viewIds.find(id => !document.getElementById(id).classList.contains('hidden'));
  if (historyMode !== 'none' && (currentView !== viewId || viewFromHash() !== VIEW_ROUTES[viewId])) {
    const url = `${location.pathname}${location.search}#${VIEW_ROUTES[viewId]}`;
    if (historyMode === 'replace') history.replaceState({ quizHubView: viewId }, '', url);
    else history.pushState({ quizHubView: viewId }, '', url);
  }
  viewIds.forEach(id => {
    document.getElementById(id).classList.toggle('hidden', id !== viewId);
  });
  const homeBtn = document.getElementById('headerHomeBtn');
  homeBtn.classList.toggle('hidden', viewId === 'dashboardView');
  homeBtn.classList.toggle('flex', viewId !== 'dashboardView');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function handleViewPopState(event) {
  let viewId = event.state && event.state.quizHubView;
  if (!VIEW_ROUTES[viewId]) viewId = viewFromHash() || 'dashboardView';

  const currentView = Object.keys(VIEW_ROUTES).find(id => !document.getElementById(id).classList.contains('hidden'));
  if (currentView === 'quizView' && viewId !== 'quizView') {
    clearTimeout(autoAdvanceTimeout);
    persistSession();
    stopTimer();
  }
  if (viewId === 'quizView') {
    try {
      activeSession = activeSession || getResumableSession();
    } catch (err) {
      console.error('Could not restore the saved quiz:', err);
      activeSession = null;
      viewId = 'dashboardView';
      document.getElementById('resumeSummary').textContent = err.message;
    }
    if (!activeSession) viewId = 'dashboardView';
    else {
      openQuizView('none');
      return;
    }
  }
  if (viewId === 'resultsView') {
    if (!lastCompletedSession) viewId = 'dashboardView';
    else renderResults();
  }
  if (viewId === 'revisionQuestionsView') renderSavedRevisionQuestions();
  if (viewId === 'dashboardView') renderDashboard();
  showView(viewId, viewFromHash() === VIEW_ROUTES[viewId] ? 'none' : 'replace');
}

function handleHeaderHomeClick() {
  if (!document.getElementById('quizView').classList.contains('hidden')) {
    saveAndExitQuiz();
  } else {
    goDashboard();
  }
}

function goDashboard() {
  stopTimer();
  clearTimeout(autoAdvanceTimeout);
  renderDashboard();
  showView('dashboardView');
}

function openSavedRevisionView(historyMode = 'push') {
  renderSavedRevisionQuestions();
  showView('revisionQuestionsView', historyMode);
}

// =========================================================================
// DASHBOARD RENDERING
// =========================================================================
function renderDashboard() {
  const stats = getTopicStats();
  const totalAnsweredAll = Object.keys(stats).filter(id => QUESTION_MAP[id]).length;

  document.getElementById('statTotalQ').textContent = ALL_QUESTIONS.length;
  document.getElementById('statTopics').textContent = TOPICS.length;
  document.getElementById('statMastered').textContent = totalAnsweredAll;

  // Resume Banner
  const saved = getSavedSession();
  const banner = document.getElementById('resumeBanner');
  if (saved && saved.questionIds && saved.questionIds.length > 0) {
    const answeredCount = Object.keys(saved.answers || {}).length;
    const markedCount = Object.keys(saved.bookmarks || {}).filter(id => saved.bookmarks[id]).length;
    const currentQuestion = Math.min(Math.max(Number.isInteger(saved.currentIndex) ? saved.currentIndex : 0, 0), saved.questionIds.length - 1) + 1;
    document.getElementById('resumeModeBadge').textContent = saved.mode === 'exam' ? 'Exam Mode' : 'Practice Mode';
    document.getElementById('resumeSummary').textContent =
      `${saved.title} • Resume at Q${currentQuestion}/${saved.questionIds.length} • ${answeredCount} answered • ${markedCount} bookmarked`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  // Topic Cards
  const grid = document.getElementById('topicsGrid');
  grid.innerHTML = TOPICS.map(topic => {
    const questions = QUESTION_BANKS[topic.id] || [];
    const answeredInTopic = questions.filter(q => stats[q.id]).length;
    const pct = questions.length ? Math.round((answeredInTopic / questions.length) * 100) : 0;
    const savedTopic = getTopicSessionRecords()[topic.id] || {};
    const savedPractice = savedTopic.activeSession
      && Array.isArray(savedTopic.activeSession.questionIds)
      && savedTopic.activeSession.questionIds.every(id => QUESTION_MAP[id])
      ? savedTopic.activeSession
      : null;
    const lastResult = savedTopic.lastResult
      && savedTopic.lastResult.questionIds.every(id => QUESTION_MAP[id])
      ? savedTopic.lastResult
      : null;
    const lastSummary = lastResult ? lastResult.summary || getSessionSummary(lastResult) : null;
    const c = COLOR_MAP[topic.color] || COLOR_MAP.indigo;
    const isDynamic = topic.type === 'dynamic';

    return `
      <div class="group rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm hover:shadow-md hover:border-indigo-300 dark:hover:border-indigo-700 transition-all flex flex-col justify-between gap-4">
        <div class="space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div class="w-11 h-11 rounded-2xl ${c.bg} ${c.text} flex items-center justify-center shrink-0">
              ${topic.icon}
            </div>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${isDynamic ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'}">
              ${topic.type}
            </span>
          </div>
          <div>
            <h3 class="font-bold text-base text-slate-900 dark:text-white">${topic.title}</h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">${topic.subtitle}</p>
          </div>
        </div>

        <div class="space-y-3">
          <div class="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>${questions.length} Questions</span>
            <span>Updated ${topic.lastUpdated}</span>
          </div>
          <div class="space-y-1">
            <div class="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div class="h-full ${c.bar} rounded-full transition-all" style="width:${pct}%"></div>
            </div>
            <div class="flex justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Progress</span>
              <span>${answeredInTopic}/${questions.length} (${pct}%)</span>
            </div>
          </div>
          ${lastSummary ? `<p class="text-[11px] font-medium text-slate-500 dark:text-slate-400">Last result: ${lastSummary.correct}/${lastResult.questionIds.length} correct · Score ${lastSummary.netScore} · ${formatTime(lastResult.elapsedSeconds || 0)}</p>` : ''}
          <div class="grid ${lastResult ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
            <button onclick="startTopicQuiz('${topic.id}')" class="py-2.5 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5">
            <span>${savedPractice ? 'Resume Practice' : 'Start Practice'}</span>
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m9 18 6-6-6-6"/></svg>
          </button>
            ${lastResult ? `<button onclick="reviewTopicResult('${topic.id}')" class="py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-50 dark:hover:bg-indigo-950/40">Review Result</button>` : ''}
            <button onclick="confirmResetTopic('${topic.id}')" class="col-span-full py-2 rounded-xl border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30">Reset Section</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  renderSavedRevisionQuestions();
  renderBuilderControls();
}

// =========================================================================
// RANDOM MIXED QUIZ BUILDER
// =========================================================================
function renderBuilderControls() {
  const list = document.getElementById('builderTopicsList');
  list.innerHTML = TOPICS.map(t => {
    const checked = builderConfig.topics.includes(t.id);
    return `
      <label class="flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${checked ? 'border-indigo-300 bg-indigo-50/70 dark:border-indigo-700 dark:bg-indigo-950/40' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'}">
        <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleBuilderTopic('${t.id}')" class="rounded text-indigo-600 focus:ring-indigo-500" />
        <span class="text-xs font-semibold text-slate-800 dark:text-slate-200 flex-1">${t.title}</span>
        <span class="text-[11px] text-slate-400">${(QUESTION_BANKS[t.id] || []).length}</span>
      </label>
    `;
  }).join('');

  // Limit Buttons
  document.querySelectorAll('.builder-limit-btn').forEach(btn => {
    const val = parseInt(btn.dataset.limit, 10);
    const active = builderConfig.limit === val;
    btn.className = `builder-limit-btn px-2 py-2 rounded-xl text-xs font-semibold border transition-colors ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'}`;
  });

  // Type Buttons
  document.querySelectorAll('.builder-type-btn').forEach(btn => {
    const active = builderConfig.type === btn.dataset.type;
    btn.className = `builder-type-btn px-2 py-2 rounded-xl text-xs font-semibold border transition-colors ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'}`;
  });

  // Mode Buttons
  document.querySelectorAll('.builder-mode-btn').forEach(btn => {
    const active = builderConfig.mode === btn.dataset.mode;
    btn.className = `builder-mode-btn w-full text-left p-3 rounded-xl border transition-colors flex items-start gap-2.5 ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'}`;
  });

  document.getElementById('scoringPresetSelect').value = builderConfig.scoring;

  const pool = getFilteredPool();
  document.getElementById('builderPoolCount').textContent = `${pool.length} questions available`;
}

function toggleBuilderTopic(topicId) {
  if (builderConfig.topics.includes(topicId)) {
    if (builderConfig.topics.length > 1) {
      builderConfig.topics = builderConfig.topics.filter(id => id !== topicId);
    }
  } else {
    builderConfig.topics.push(topicId);
  }
  renderBuilderControls();
}

function setBuilderOption(key, value) {
  builderConfig[key] = value;
  renderBuilderControls();
}

function getFilteredPool() {
  return ALL_QUESTIONS.filter(q => {
    if (!builderConfig.topics.includes(q.topic)) return false;
    if (builderConfig.type !== 'all' && q.type !== builderConfig.type) return false;
    return true;
  });
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// =========================================================================
// START / RESUME QUIZ
// =========================================================================
function startTopicQuiz(topicId) {
  const topic = TOPICS.find(t => t.id === topicId);
  const qs = QUESTION_BANKS[topicId] || [];
  if (!qs.length) return;
  const saved = getTopicSessionRecords()[topicId];
  if (saved && saved.activeSession) {
    try {
      activeSession = getResumableSession(saved.activeSession);
      persistSession();
      openQuizView();
      return;
    } catch (error) {
      console.error('Could not resume the saved topic practice:', error);
    }
  }
  createSession({
    title: topic.title,
    mode: 'practice',
    scoring: 'ssc',
    topicId,
    questionIds: qs.map(q => q.id)
  });
}

function startMixedQuiz() {
  const pool = getFilteredPool();
  if (!pool.length) return;
  const shuffled = shuffleArray(pool);
  const selected = builderConfig.limit > 0 ? shuffled.slice(0, builderConfig.limit) : shuffled;
  createSession({
    title: `Mixed Quiz (${selected.length} Qs)`,
    mode: builderConfig.mode,
    scoring: builderConfig.scoring,
    questionIds: selected.map(q => q.id)
  });
}

function createSession({ title, mode, scoring, questionIds, topicId = null }) {
  activeSession = {
    title,
    mode,
    scoring,
    topicId,
    questionIds,
    answers: {},
    bookmarks: {},
    optionOrder: Object.fromEntries(questionIds.map(id => [
      id,
      shuffleArray(QUESTION_MAP[id].options.map((_, index) => index))
    ])),
    currentIndex: 0,
    elapsedSeconds: 0,
    startedAt: Date.now()
  };
  persistSession();
  openQuizView();
}

function getResumableSession(saved = getSavedSession()) {
  if (!saved || !Array.isArray(saved.questionIds) || !saved.questionIds.length) {
    throw new Error('No valid saved quiz session was found.');
  }

  const session = {
    ...saved,
    answers: saved.answers && typeof saved.answers === 'object' && !Array.isArray(saved.answers) ? { ...saved.answers } : {},
    bookmarks: saved.bookmarks && typeof saved.bookmarks === 'object' && !Array.isArray(saved.bookmarks) ? { ...saved.bookmarks } : {},
    currentIndex: Number.isInteger(saved.currentIndex)
      ? Math.min(Math.max(saved.currentIndex, 0), saved.questionIds.length - 1)
      : 0,
    elapsedSeconds: Number.isFinite(saved.elapsedSeconds) && saved.elapsedSeconds >= 0 ? saved.elapsedSeconds : 0
  };

  try {
    getRevisionQuestions().forEach(question => {
      if (!QUESTION_MAP[question.id]) QUESTION_MAP[question.id] = question;
    });
  } catch (err) {
    console.error('Could not restore saved revision questions for this session:', err);
  }

  const missing = session.questionIds.filter(id => !QUESTION_MAP[id]);
  if (missing.length) {
    throw new Error(`This saved quiz references ${missing.length} question(s) that are not loaded. Reconnect and try again.`);
  }
  session.optionOrder = session.optionOrder && typeof session.optionOrder === 'object' ? session.optionOrder : {};
  session.questionIds.forEach(id => {
    const options = QUESTION_MAP[id].options;
    const order = session.optionOrder[id];
    if (!Array.isArray(order) || order.length !== options.length
      || new Set(order).size !== options.length
      || order.some(index => !Number.isInteger(index) || index < 0 || index >= options.length)) {
      session.optionOrder[id] = options.map((_, index) => index);
    }
  });
  return session;
}

function resumeSavedSession() {
  const saved = getSavedSession();
  if (!saved) return;
  try {
    activeSession = getResumableSession(saved);
    persistSession();
    openQuizView();
  } catch (err) {
    console.error('Could not resume the saved quiz:', err);
    document.getElementById('resumeSummary').textContent = err.message;
  }
}

function discardSavedSession() {
  const saved = getSavedSession();
  if (activeSession && saved && activeSession.startedAt === saved.startedAt) {
    stopTimer();
    activeSession = null;
  }
  if (saved && saved.topicId) {
    const records = getTopicSessionRecords();
    if (records[saved.topicId]) {
      records[saved.topicId].activeSession = null;
      if (!records[saved.topicId].lastResult) delete records[saved.topicId];
      localStorage.setItem(STORAGE_KEYS.TOPIC_SESSIONS, JSON.stringify(records));
    }
  }
  clearSavedSession();
  renderDashboard();
}

function openQuizView(historyMode = 'push') {
  showView('quizView', historyMode);
  document.getElementById('quizTitleLabel').textContent = activeSession.title;
  document.getElementById('quizModeBadge').textContent = activeSession.mode === 'exam' ? 'Exam Mode' : 'Practice';
  startTimer();
  renderCurrentQuestion();
  renderPalette();
}

// =========================================================================
// TIMER
// =========================================================================
function startTimer() {
  stopTimer();
  updateTimerText();
  timerInterval = setInterval(() => {
    if (!activeSession) return;
    activeSession.elapsedSeconds += 1;
    updateTimerText();
    if (activeSession.elapsedSeconds % 5 === 0) persistSession();
  }, 1000);
}

function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}

function formatTime(totalSec) {
  const m = Math.floor(totalSec / 60).toString().padStart(2, '0');
  const s = (totalSec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function updateTimerText() {
  document.getElementById('quizTimerDisplay').textContent = formatTime(activeSession ? activeSession.elapsedSeconds : 0);
}

// =========================================================================
// AUTO-ADVANCE TOGGLE
// =========================================================================
function toggleAutoAdvance() {
  autoAdvanceEnabled = !autoAdvanceEnabled;
  localStorage.setItem(STORAGE_KEYS.AUTO_ADVANCE, String(autoAdvanceEnabled));
  updateAutoAdvanceUI();
}

function updateAutoAdvanceUI() {
  const btn = document.getElementById('autoAdvanceToggleBtn');
  const state = document.getElementById('autoAdvanceState');
  state.textContent = autoAdvanceEnabled ? 'ON' : 'OFF';
  btn.className = autoAdvanceEnabled
    ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 transition-colors'
    : 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors';
}

// =========================================================================
// QUESTION RENDERING & INTERACTION
// =========================================================================
function getCurrentQuestion() {
  const qId = activeSession.questionIds[activeSession.currentIndex];
  return QUESTION_MAP[qId];
}

function renderCurrentQuestion() {
  const q = getCurrentQuestion();
  if (!q) return;
  document.getElementById('revisionActionFeedback').classList.add('hidden');

  const idx = activeSession.currentIndex;
  const total = activeSession.questionIds.length;
  const selected = activeSession.answers[q.id];
  const isPractice = activeSession.mode === 'practice';
  const optionOrder = getSessionOptionOrder(activeSession, q);
  const correctOptionIndex = optionOrder.indexOf(q.answer);
  const isBookmarked = !!activeSession.bookmarks[q.id];
  const topicObj = TOPICS.find(t => t.id === q.topic);

  document.getElementById('quizProgressLabel').textContent = `${idx + 1} / ${total}`;
  document.getElementById('quizProgressBar').style.width = `${((idx + 1) / total) * 100}%`;
  document.getElementById('qNumberPill').textContent = `Q${idx + 1}`;
  document.getElementById('qTopicPill').textContent = topicObj ? topicObj.title : q.topic;
  document.getElementById('qUpdatedPill').textContent = `Updated ${q.lastUpdated}`;

  const typePill = document.getElementById('qTypePill');
  typePill.textContent = q.type === 'dynamic' ? 'Dynamic' : 'Static';
  typePill.className = q.type === 'dynamic'
    ? 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
    : 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';

  // Bookmark button state
  const bmBtn = document.getElementById('bookmarkBtn');
  bmBtn.className = isBookmarked
    ? 'p-2 rounded-xl border border-amber-400 bg-amber-50 dark:bg-amber-950/50 text-amber-500 transition-colors'
    : 'p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-400 transition-colors';
  bmBtn.querySelector('svg').setAttribute('fill', isBookmarked ? 'currentColor' : 'none');
  updateRevisionSaveButton(q);

  // Text & Optional Image
  document.getElementById('questionText').textContent = q.question;
  const imgWrap = document.getElementById('questionImageWrap');
  if (q.image) {
    document.getElementById('questionImage').src = q.image;
    imgWrap.classList.remove('hidden');
  } else {
    imgWrap.classList.add('hidden');
  }

  // Options
  const letters = ['A', 'B', 'C', 'D'];
  const optContainer = document.getElementById('optionsContainer');
  optContainer.innerHTML = optionOrder.map((originalIndex, i) => {
    const optText = q.options[originalIndex];
    const isSelected = selected === i;
    const isCorrectOpt = i === correctOptionIndex;
    let classes = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 hover:border-indigo-400 dark:hover:border-indigo-500 text-slate-800 dark:text-slate-100';
    let badgeClasses = 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200';

    if (isPractice && selected !== undefined) {
      if (isCorrectOpt) {
        classes = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200';
        badgeClasses = 'bg-emerald-500 text-white';
      } else if (isSelected && !isCorrectOpt) {
        classes = 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200';
        badgeClasses = 'bg-rose-500 text-white';
      }
    } else if (!isPractice && isSelected) {
      classes = 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-100 ring-1 ring-indigo-600';
      badgeClasses = 'bg-indigo-600 text-white';
    }

    return `
      <button onclick="selectOption(${i})" class="w-full text-left p-3.5 sm:p-4 rounded-2xl border-2 transition-all flex items-start gap-3.5 ${classes}">
        <span class="w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${badgeClasses}">
          ${letters[i]}
        </span>
        <span class="text-sm sm:text-base font-medium leading-snug flex-1">${escapeHtml(optText)}</span>
      </button>
    `;
  }).join('');

  // Learning Panel (Practice Mode after answering)
  const panel = document.getElementById('learningPanel');
  if (isPractice && selected !== undefined) {
    document.getElementById('learningDescription').textContent = q.description;
    document.getElementById('learningTrick').textContent = q.trick || '';
    document.getElementById('learningTrickBox').classList.toggle('hidden', !q.trick);
    panel.classList.remove('hidden');
  } else {
    panel.classList.add('hidden');
  }

  // Prev / Next buttons
  document.getElementById('prevBtn').disabled = idx === 0;
  document.getElementById('nextBtnLabel').textContent = idx === total - 1 ? 'Submit' : 'Next';
}

function selectOption(optionIndex) {
  clearTimeout(autoAdvanceTimeout);
  const q = getCurrentQuestion();
  if (!q) return;

  activeSession.answers[q.id] = optionIndex;
  saveTopicAnswerRecord(q.id, optionIndex === getSessionOptionOrder(activeSession, q).indexOf(q.answer));
  persistSession();
  renderCurrentQuestion();
  renderPalette();

  // Auto-Advance if enabled and not on the last question
  if (autoAdvanceEnabled && activeSession.currentIndex < activeSession.questionIds.length - 1) {
    const delay = activeSession.mode === 'exam' ? 250 : 1100;
    autoAdvanceTimeout = setTimeout(() => {
      navigateQuestion(1);
    }, delay);
  }
}

function clearCurrentAnswer() {
  const q = getCurrentQuestion();
  if (!q) return;
  delete activeSession.answers[q.id];
  persistSession();
  renderCurrentQuestion();
  renderPalette();
}

function toggleBookmarkCurrent() {
  const q = getCurrentQuestion();
  if (!q) return;
  if (activeSession.bookmarks[q.id]) {
    delete activeSession.bookmarks[q.id];
  } else {
    activeSession.bookmarks[q.id] = true;
  }
  persistSession();
  renderCurrentQuestion();
  renderPalette();
}

function navigateQuestion(delta, animate = false) {
  clearTimeout(autoAdvanceTimeout);
  if (!activeSession) return;
  const nextIdx = activeSession.currentIndex + delta;
  if (nextIdx >= activeSession.questionIds.length) {
    submitQuiz();
    return;
  }
  if (nextIdx < 0) return;
  activeSession.currentIndex = nextIdx;
  persistSession();
  renderCurrentQuestion();
  renderPalette();
  if (animate) animateQuestionCard(delta);
}

function jumpToQuestion(index) {
  clearTimeout(autoAdvanceTimeout);
  activeSession.currentIndex = index;
  persistSession();
  renderCurrentQuestion();
  renderPalette();
  toggleMobilePalette(false);
}

function saveAndExitQuiz() {
  clearTimeout(autoAdvanceTimeout);
  persistSession();
  goDashboard();
}

// =========================================================================
// QUESTION PALETTE
// =========================================================================
function renderPalette() {
  if (!activeSession) return;
  const answeredCount = Object.keys(activeSession.answers).length;
  const total = activeSession.questionIds.length;
  document.getElementById('paletteAnsweredStats').textContent = `${answeredCount}/${total} Answered`;

  const html = activeSession.questionIds.map((id, i) => {
    const isCurrent = i === activeSession.currentIndex;
    const isAnswered = activeSession.answers[id] !== undefined;
    const isBookmarked = !!activeSession.bookmarks[id];

    let cls = 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
    if (isAnswered) cls = 'bg-emerald-500 text-white';
    if (isBookmarked) cls = 'bg-amber-400 text-slate-900';
    if (isCurrent) cls += ' ring-2 ring-offset-2 ring-indigo-600 dark:ring-offset-slate-900';

    return `<button onclick="jumpToQuestion(${i})" class="h-10 rounded-xl text-xs font-bold transition-all ${cls}">${i + 1}</button>`;
  }).join('');

  document.getElementById('desktopPaletteGrid').innerHTML = html;
  document.getElementById('mobilePaletteGrid').innerHTML = html;
}

function toggleMobilePalette(show) {
  document.getElementById('mobilePaletteModal').classList.toggle('hidden', !show);
}

// =========================================================================
// SWIPE LEFT / RIGHT & KEYBOARD SHORTCUTS
// =========================================================================
function initSwipeHandlers() {
  const card = document.getElementById('questionCard');
  let startX = 0, startY = 0, tracking = false;

  card.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    tracking = true;
  }, { passive: true });

  card.addEventListener('touchend', (e) => {
    if (!tracking || !activeSession) return;
    tracking = false;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    // Only trigger if horizontal swipe clearly exceeds vertical scroll
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) navigateQuestion(1, true);   // Swipe Left -> Next
      else navigateQuestion(-1, true);         // Swipe Right -> Prev
    }
  }, { passive: true });
}

function animateQuestionCard(direction) {
  const card = document.getElementById('questionCard');
  const enterClass = direction > 0 ? 'question-enter-from-right' : 'question-enter-from-left';
  card.classList.remove('question-enter-from-right', 'question-enter-from-left');
  void card.offsetWidth;
  card.classList.add(enterClass);
  const handleAnimationEnd = event => {
    if (event.target !== card) return;
    card.classList.remove(enterClass);
    card.removeEventListener('animationend', handleAnimationEnd);
  };
  card.addEventListener('animationend', handleAnimationEnd);
}

function initKeyboardHandlers() {
  document.addEventListener('keydown', (e) => {
    if (document.getElementById('quizView').classList.contains('hidden')) return;
    if (!document.getElementById('confirmModal').classList.contains('hidden')) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === 'ArrowRight') navigateQuestion(1);
    else if (e.key === 'ArrowLeft') navigateQuestion(-1);
    else if (e.key.toLowerCase() === 'b' || e.key.toLowerCase() === 'f') toggleBookmarkCurrent();
    else if (['1', '2', '3', '4'].includes(e.key)) {
      selectOption(parseInt(e.key, 10) - 1);
    } else if (['a', 'b', 'c', 'd'].includes(e.key.toLowerCase())) {
      selectOption(['a', 'b', 'c', 'd'].indexOf(e.key.toLowerCase()));
    }
  });
}

// =========================================================================
// RESULTS & REVIEW
// =========================================================================
let lastCompletedSession = null;

function submitQuiz() {
  if (!activeSession) return;
  const answeredCount = Object.keys(activeSession.answers).length;
  const skippedCount = activeSession.questionIds.length - answeredCount;
  openConfirmModal(
    'Submit this quiz?',
    `${answeredCount} answered · ${skippedCount} unanswered. Confirm to finish and view your results, or cancel to continue.`,
    completeQuizSubmission
  );
}

function completeQuizSubmission() {
  stopTimer();
  clearTimeout(autoAdvanceTimeout);
  lastCompletedSession = JSON.parse(JSON.stringify(activeSession));
  lastCompletedSession.summary = getSessionSummary(lastCompletedSession);
  if (activeSession.topicId) {
    const records = getTopicSessionRecords();
    records[activeSession.topicId] = {
      ...records[activeSession.topicId],
      activeSession: null,
      lastResult: JSON.parse(JSON.stringify(lastCompletedSession))
    };
    localStorage.setItem(STORAGE_KEYS.TOPIC_SESSIONS, JSON.stringify(records));
  }
  clearSavedSession();
  renderResults();
  showView('resultsView');
}

function getSessionOptionOrder(session, question) {
  const order = session.optionOrder && session.optionOrder[question.id];
  return Array.isArray(order) && order.length === question.options.length
    ? order
    : question.options.map((_, index) => index);
}

function getSessionCorrectAnswer(session, question) {
  return getSessionOptionOrder(session, question).indexOf(question.answer);
}

function getSessionSummary(session) {
  let correct = 0, wrong = 0, skipped = 0;
  session.questionIds.forEach(id => {
    const q = QUESTION_MAP[id];
    const answer = session.answers[id];
    if (answer === undefined) skipped++;
    else if (answer === getSessionCorrectAnswer(session, q)) correct++;
    else wrong++;
  });
  const preset = SCORING_PRESETS[session.scoring] || SCORING_PRESETS.ssc;
  return {
    correct,
    wrong,
    skipped,
    netScore: (correct * preset.correct) + (wrong * preset.wrong)
  };
}

function renderResults() {
  const sess = lastCompletedSession;
  const preset = SCORING_PRESETS[sess.scoring] || SCORING_PRESETS.ssc;
  const { correct, wrong, skipped, netScore } = sess.summary || getSessionSummary(sess);

  const attempted = correct + wrong;
  const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0;

  document.getElementById('resultsTitle').textContent = `${sess.title} — Completed`;
  document.getElementById('resultsSubtitle').textContent = `Marking Scheme: ${preset.label}`;
  document.getElementById('resNetScore').textContent = netScore.toFixed(2).replace(/\.00$/, '');
  document.getElementById('resCorrect').textContent = correct;
  document.getElementById('resWrong').textContent = wrong;
  document.getElementById('resSkipped').textContent = skipped;
  document.getElementById('resAccuracy').textContent = `${accuracy}%`;
  document.getElementById('resTime').textContent = formatTime(sess.elapsedSeconds);

  document.getElementById('retakeIncorrectBtn').classList.toggle('hidden', wrong === 0);
  currentReviewFilter = 'all';
  renderReviewList();
}

function setReviewFilter(filter) {
  currentReviewFilter = filter;
  renderReviewList();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function renderReviewList() {
  document.querySelectorAll('.review-filter-btn').forEach(btn => {
    const active = btn.dataset.filter === currentReviewFilter;
    btn.className = `review-filter-btn px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'}`;
  });

  const sess = lastCompletedSession;
  const letters = ['A', 'B', 'C', 'D'];
  const items = sess.questionIds
    .map((id, index) => ({ q: QUESTION_MAP[id], index, userAns: sess.answers[id], isBm: !!sess.bookmarks[id] }))
    .filter(({ q, userAns, isBm }) => {
      if (currentReviewFilter === 'correct') return userAns === getSessionCorrectAnswer(sess, q);
      if (currentReviewFilter === 'wrong') return userAns !== undefined && userAns !== getSessionCorrectAnswer(sess, q);
      if (currentReviewFilter === 'bookmarked') return isBm;
      return true;
    });

  const container = document.getElementById('reviewListContainer');
  if (!items.length) {
    container.innerHTML = `<div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">No questions match this filter.</div>`;
    return;
  }

  container.innerHTML = items.map(({ q, index, userAns, isBm }) => {
    const status = userAns === undefined
      ? { label: 'Skipped', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' }
      : userAns === getSessionCorrectAnswer(sess, q)
        ? { label: 'Correct', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' }
        : { label: 'Incorrect', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' };

    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold text-slate-500">Q${index + 1}</span>
            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${status.cls}">${status.label}</span>
            ${isBm ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">Bookmarked</span>` : ''}
          </div>
          <span class="text-[11px] text-slate-400">ID: ${escapeHtml(q.id)}</span>
        </div>

        <p class="font-bold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHtml(q.question)}</p>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
          ${getSessionOptionOrder(sess, q).map((originalIndex, i) => {
            const opt = q.options[originalIndex];
            let c = 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300';
            if (i === getSessionCorrectAnswer(sess, q)) c = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-semibold';
            else if (i === userAns) c = 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200';
            return `<div class="px-3 py-2 rounded-xl border ${c}"><span class="font-bold mr-1.5">${letters[i]}.</span>${escapeHtml(opt)}</div>`;
          }).join('')}
        </div>

        <div class="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
          <p><span class="font-bold text-slate-900 dark:text-white">Explanation:</span> ${escapeHtml(q.description || '')}</p>
          ${q.trick ? `<p class="text-amber-800 dark:text-amber-300"><span class="font-bold">💡 Shortcut Trick:</span> ${escapeHtml(q.trick)}</p>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function retakeIncorrect() {
  if (!lastCompletedSession) return;
  const wrongIds = lastCompletedSession.questionIds.filter(id => {
    const q = QUESTION_MAP[id];
    const ans = lastCompletedSession.answers[id];
    return ans !== undefined && ans !== getSessionCorrectAnswer(lastCompletedSession, q);
  });
  if (!wrongIds.length) return;
  createSession({
    title: `Retry Incorrect (${wrongIds.length} Qs)`,
    mode: 'practice',
    scoring: lastCompletedSession.scoring,
    questionIds: wrongIds
  });
}

function reviewTopicResult(topicId) {
  const record = getTopicSessionRecords()[topicId];
  if (!record || !record.lastResult) return;
  try {
    lastCompletedSession = getResumableSession(record.lastResult);
    renderResults();
    showView('resultsView');
  } catch (error) {
    console.error('Could not open the saved topic result:', error);
    openConfirmModal('Saved result unavailable', error.message, () => {});
  }
}

// =========================================================================
// CUSTOM CONFIRM MODAL
// =========================================================================
function openConfirmModal(title, message, onConfirm) {
  document.getElementById('confirmModalTitle').textContent = title;
  document.getElementById('confirmModalMessage').textContent = message;
  confirmCallback = onConfirm;
  document.getElementById('confirmModal').classList.remove('hidden');
}

function closeConfirmModal() {
  document.getElementById('confirmModal').classList.add('hidden');
  confirmCallback = null;
}

document.getElementById('confirmModalActionBtn').addEventListener('click', () => {
  if (confirmCallback) confirmCallback();
  closeConfirmModal();
});

function confirmResetAllProgress() {
  openConfirmModal(
    'Reset All Progress?',
    'This will clear saved quiz sessions, section history, and topic progress stored in this browser.',
    () => {
      localStorage.removeItem(STORAGE_KEYS.STATS);
      localStorage.removeItem(STORAGE_KEYS.SESSION);
      localStorage.removeItem(STORAGE_KEYS.TOPIC_SESSIONS);
      activeSession = null;
      stopTimer();
      renderDashboard();
    }
  );
}

function confirmResetTopic(topicId) {
  const topic = TOPICS.find(item => item.id === topicId);
  if (!topic) return;
  openConfirmModal(
    `Reset ${topic.title}?`,
    "This clears this section's saved answers, bookmarks, time, result history, and progress. You can start the section again from scratch.",
    () => {
      const questionIds = new Set((QUESTION_BANKS[topicId] || []).map(question => question.id));
      const stats = getTopicStats();
      questionIds.forEach(id => delete stats[id]);
      localStorage.setItem(STORAGE_KEYS.STATS, JSON.stringify(stats));

      const records = getTopicSessionRecords();
      delete records[topicId];
      localStorage.setItem(STORAGE_KEYS.TOPIC_SESSIONS, JSON.stringify(records));

      if (activeSession && activeSession.topicId === topicId) {
        stopTimer();
        activeSession = null;
      }
      const savedSession = getSavedSession();
      if (savedSession && savedSession.topicId === topicId) clearSavedSession();
      renderDashboard();
    }
  );
}

// =========================================================================
// IMPORT / ADD JSON MODAL
// =========================================================================
function openImportModal() {
  document.getElementById('importStatusMsg').classList.add('hidden');
  document.getElementById('importModal').classList.remove('hidden');
  updateLocalQuestionsStatus();
}

function closeImportModal() {
  document.getElementById('importModal').classList.add('hidden');
}

function showImportStatus(msg, isError = false) {
  const el = document.getElementById('importStatusMsg');
  el.textContent = msg;
  el.className = isError
    ? 'text-xs font-semibold px-3 py-2 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
    : 'text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';
  el.classList.remove('hidden');
}

function handleImportFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 1024 * 1024) {
    showImportStatus('JSON files must be smaller than 1 MB.', true);
    event.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => {
    document.getElementById('importJsonTextarea').value = e.target.result;
    showImportStatus(`Loaded "${file.name}". Choose "Save Locally" or "Publish Globally".`);
  };
  reader.onerror = () => showImportStatus(`Could not read "${file.name}".`, true);
  reader.readAsText(file);
}

function applyJsonImport() {
  const raw = document.getElementById('importJsonTextarea').value.trim();
  if (!raw) {
    showImportStatus('Please paste JSON text or upload a .json file first.', true);
    return;
  }
  if (raw.length > 1024 * 1024) {
    showImportStatus('JSON must be smaller than 1 MB.', true);
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    showImportStatus(`Invalid JSON: ${err.message}`, true);
    return;
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 500) {
    showImportStatus('JSON must be a non-empty array with no more than 500 questions.', true);
    return;
  }

  const ids = new Set();
  const questions = parsed.map(q => ({
    ...q,
    topic: q && q.topic ? q.topic : 'imported',
    type: q && q.type ? q.type : 'static',
    lastUpdated: q && q.lastUpdated ? q.lastUpdated : new Date().toISOString().slice(0, 7),
    description: q && q.description !== undefined ? q.description : '',
    trick: q && q.trick !== undefined ? q.trick : ''
  }));
  for (const q of questions) {
    if (!isValidQuestion(q)) {
      showImportStatus('Invalid question. Each question needs a safe ID and topic, text, 2–4 options, and a valid answer index.', true);
      return;
    }
    if (ids.has(q.id)) {
      showImportStatus(`Question ID "${q.id}" appears more than once in this JSON file.`, true);
      return;
    }
    ids.add(q.id);
  }

  try {
    const existing = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_DATA) || '[]');
    if (!Array.isArray(existing)) throw new Error('Saved question data is not a valid list.');
    const merged = new Map(existing.filter(q => q && q.id).map(q => [q.id, q]));
    questions.forEach(q => merged.set(q.id, q));
    localStorage.setItem(STORAGE_KEYS.CUSTOM_DATA, JSON.stringify(Array.from(merged.values())));
    rebuildDataStore();
    renderDashboard();
    updateLocalQuestionsStatus();
    showImportStatus(`Saved ${questions.length} question(s) in this browser. Total bank: ${ALL_QUESTIONS.length} questions.`);
  } catch (err) {
    console.error('Could not save questions in browser storage:', err);
    showImportStatus(`Could not save questions in this browser: ${err.message}`, true);
  }
}

async function publishJsonImport() {
  if (!isSupabaseConfigured()) {
    showImportStatus('Global publishing is not configured. Locally saved questions are unaffected.', true);
    return;
  }

  const raw = document.getElementById('importJsonTextarea').value.trim();
  if (!raw) {
    showImportStatus('Please paste JSON text or upload a .json file first.', true);
    return;
  }
  if (raw.length > 1024 * 1024) {
    showImportStatus('JSON must be smaller than 1 MB.', true);
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    showImportStatus(`Invalid JSON: ${err.message}`, true);
    return;
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 500) {
    showImportStatus('JSON must be a non-empty array with no more than 500 questions.', true);
    return;
  }

  const ids = new Set();
  const questions = parsed.map(q => ({
    ...q,
    topic: q && q.topic ? q.topic : 'imported',
    type: q && q.type ? q.type : 'static',
    lastUpdated: q && q.lastUpdated ? q.lastUpdated : new Date().toISOString().slice(0, 7),
    description: q && q.description !== undefined ? q.description : '',
    trick: q && q.trick !== undefined ? q.trick : ''
  }));
  for (const q of questions) {
    if (!isValidQuestion(q)) {
      showImportStatus('Invalid question. Each question needs a safe ID and topic, text, 2–4 options, and a valid answer index.', true);
      return;
    }
    if (DEFAULT_QUESTION_IDS.has(q.id)) {
      showImportStatus(`Question ID "${q.id}" is already used by a built-in question.`, true);
      return;
    }
    if (ids.has(q.id)) {
      showImportStatus(`Question ID "${q.id}" appears more than once in this JSON file.`, true);
      return;
    }
    ids.add(q.id);
  }

  const records = questions.map(q => ({
    id: q.id,
    topic: q.topic,
    type: q.type,
    last_updated: q.lastUpdated,
    question: q.question,
    options: q.options,
    answer: q.answer,
    description: q.description,
    trick: q.trick
  }));
  try {
    const response = await fetch(`${SUPABASE_CONFIG.url.replace(/\/$/, '')}/rest/v1/questions`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_CONFIG.anonKey,
        Authorization: `Bearer ${SUPABASE_CONFIG.anonKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=ignore-duplicates,return=representation'
      },
      body: JSON.stringify(records)
    });
    if (!response.ok) throw new Error(`Supabase request failed (${response.status}): ${await response.text()}`);

    const inserted = await response.json();
    if (!Array.isArray(inserted)) throw new Error('Supabase returned an invalid publish result.');
    await loadSharedQuestions();
    showImportStatus(
      inserted.length
        ? `Published ${inserted.length} question(s) globally. They are shared with all visitors. Existing IDs were left unchanged.`
        : 'No new questions published; those IDs already exist in the global question bank.'
    );
  } catch (err) {
    console.error('Could not publish questions globally:', err);
    showImportStatus(`Global publish failed: ${err.message}`, true);
  }
}

function resetImportedData() {
  openConfirmModal(
    'Clear Locally Saved Questions?',
    'This removes custom imported questions saved in this browser. Questions shared through Supabase remain available.',
    () => {
      localStorage.removeItem(STORAGE_KEYS.CUSTOM_DATA);
      rebuildDataStore();
      renderDashboard();
      updateLocalQuestionsStatus();
      closeImportModal();
    }
  );
}

// Boot App
window.addEventListener('DOMContentLoaded', init);
