(() => {
  'use strict';

  const STORAGE_KEY = 'vn_travel_helper_v1';
  const DEFAULT_RATE = 5.5;
  const MAX_DIGITS = 12;
  const RATE_API_PRIMARY = 'https://open.er-api.com/v6/latest/VND';
  const RATE_API_FALLBACK = 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/vnd.json';
  const RATE_FETCH_TIMEOUT_MS = 6500;

  const BUILTIN_PHRASES = [
    // 식당
    {
      id: 'builtin-1',
      category: '식당',
      ko: '고수 빼주세요',
      vi: 'Không cho rau mùi nhé',
      pron: '콩 쩌 자우 무이 녜'
    },
    {
      id: 'builtin-2',
      category: '식당',
      ko: '얼음 빼주세요',
      vi: 'Không đá',
      pron: '콩 다'
    },
    {
      id: 'builtin-3',
      category: '식당',
      ko: '덜 맵게 해주세요',
      vi: 'Ít cay thôi',
      pron: '잇 까이 토이'
    },
    {
      id: 'builtin-4',
      category: '식당',
      ko: '계산서 주세요',
      vi: 'Tính tiền',
      pron: '띤 띠엔'
    },
    // 마사지
    {
      id: 'builtin-5',
      category: '마사지',
      ko: '살살 해주세요',
      vi: 'Nhẹ tay thôi',
      pron: '녜 따이 토이'
    },
    {
      id: 'builtin-6',
      category: '마사지',
      ko: '조금 더 세게 해주세요',
      vi: 'Mạnh tay hơn chút',
      pron: '마잉 따이 헌 쭛'
    },
    {
      id: 'builtin-7',
      category: '마사지',
      ko: '어깨·목 위주로 해주세요',
      vi: 'Tập trung vào vai và cổ nhé',
      pron: '떱 쭝 바오 바이 바 꼬 녜'
    },
    {
      id: 'builtin-8',
      category: '마사지',
      ko: '발 위주로 해주세요',
      vi: 'Tập trung vào chân nhé',
      pron: '떱 쭝 바오 쩐 녜'
    },
    // 이동·쇼핑
    {
      id: 'builtin-9',
      category: '이동·쇼핑',
      ko: '여기서 내려주세요',
      vi: 'Cho tôi xuống ở đây',
      pron: '쩌 또이 쑤옹 어 더이'
    },
    {
      id: 'builtin-10',
      category: '이동·쇼핑',
      ko: '조금만 깎아주세요',
      vi: 'Giảm giá chút đi',
      pron: '잠 자 쭛 디'
    },
    // 기본
    {
      id: 'builtin-11',
      category: '기본',
      ko: '카드 결제 되나요?',
      vi: 'Có thanh toán bằng thẻ được không?',
      pron: '꺼 타잉 또안 방 테 드억 콩?'
    },
    {
      id: 'builtin-12',
      category: '기본',
      ko: '화장실이 어디예요?',
      vi: 'Nhà vệ sinh ở đâu?',
      pron: '냐 베 신 어 더우?'
    }
  ];

  // ==================== State ====================
  const state = loadState();
  let activeTab = 'exchange';
  let calcDirection = 'vnd-to-krw'; // 'vnd-to-krw' | 'krw-to-vnd'
  let calcDigits = '';
  let activePhraseCategory = '전체';
  let selectedExpensePayment = 'cash';
  let selectedExpenseCategory = '식비';
  let selectedPhraseCategory = '식당';
  let editingPlaceId = null;
  let toastTimer = null;
  let isFetchingRate = false;
  let rateOfflineNotice = false;
  let rateRequestSeq = 0;

  function getDefaultState() {
    return {
      rate: DEFAULT_RATE,
      rateAutoUpdate: true,
      rateUpdatedAt: null,
      rateSource: 'default',
      cashBudget: null,
      expenses: [],
      customPhrases: [],
      places: []
    };
  }

  function loadState() {
    const defaults = getDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        rate: typeof parsed.rate === 'number' && parsed.rate > 0 ? parsed.rate : DEFAULT_RATE,
        rateAutoUpdate: typeof parsed.rateAutoUpdate === 'boolean' ? parsed.rateAutoUpdate : true,
        rateUpdatedAt: typeof parsed.rateUpdatedAt === 'number' ? parsed.rateUpdatedAt : null,
        rateSource:
          parsed.rateSource === 'live' || parsed.rateSource === 'manual' ? parsed.rateSource : 'default',
        cashBudget: typeof parsed.cashBudget === 'number' && parsed.cashBudget >= 0 ? parsed.cashBudget : null,
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        customPhrases: Array.isArray(parsed.customPhrases) ? parsed.customPhrases : [],
        places: Array.isArray(parsed.places) ? parsed.places : []
      };
    } catch {
      return defaults;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors silently in constrained private browsing
    }
  }

  // ==================== Utility Helpers ====================
  function cleanDigits(str) {
    const digits = String(str || '').replace(/\D/g, '').slice(0, MAX_DIGITS);
    if (!digits) return '';
    return String(Number(digits));
  }

  function parseAmount(str) {
    const digits = cleanDigits(str);
    return digits ? Number(digits) : 0;
  }

  function formatNumber(num) {
    return Math.round(num).toLocaleString('ko-KR');
  }

  function formatRate(rate) {
    if (Math.abs(rate * 100 - Math.round(rate * 100)) < 1e-6) {
      return rate.toFixed(2);
    }
    return Number(rate.toFixed(4)).toString();
  }

  function vndToKrw(vnd) {
    return Math.round((vnd / 100) * state.rate);
  }

  function krwToVnd(krw) {
    if (!state.rate || state.rate <= 0) return 0;
    return Math.round((krw / state.rate) * 100);
  }

  function createId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTimestamp(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${month}/${day} ${hours}:${mins}`;
  }

  function formatInputWithCommas(inputEl) {
    const digits = cleanDigits(inputEl.value);
    inputEl.value = digits ? formatNumber(Number(digits)) : '';
    return digits;
  }

  // ==================== DOM Elements ====================
  const els = {
    offlineBadge: document.getElementById('offline-badge'),
    navButtons: document.querySelectorAll('.nav-btn'),
    tabPanels: {
      exchange: document.getElementById('tab-exchange'),
      budget: document.getElementById('tab-budget'),
      phrases: document.getElementById('tab-phrases'),
      places: document.getElementById('tab-places')
    },

    // Tab 1: Exchange
    btnEditRate: document.getElementById('btn-edit-rate'),
    rateDot: document.getElementById('rate-dot'),
    rateDisplay: document.getElementById('rate-display'),
    btnRefreshRate: document.getElementById('btn-refresh-rate'),
    rateStatusText: document.getElementById('rate-status-text'),
    toggleAutoRate: document.getElementById('toggle-auto-rate'),
    dirFromBadge: document.getElementById('dir-from-badge'),
    dirToBadge: document.getElementById('dir-to-badge'),
    btnToggleDirection: document.getElementById('btn-toggle-direction'),
    calcAmountInput: document.getElementById('calc-amount-input'),
    calcInputUnit: document.getElementById('calc-input-unit'),
    calcResultLabel: document.getElementById('calc-result-label'),
    calcResultValue: document.getElementById('calc-result-value'),
    btnAdd000: document.getElementById('btn-add-000'),
    btnBackspace: document.getElementById('btn-backspace'),
    btnClear: document.getElementById('btn-clear'),
    banknoteChips: document.querySelectorAll('.banknote-chip'),
    btnRecordFromCalc: document.getElementById('btn-record-from-calc'),

    // Tab 2: Budget
    btnEditBudget: document.getElementById('btn-edit-budget'),
    btnSetBudgetEmpty: document.getElementById('btn-set-budget-empty'),
    budgetUnsetState: document.getElementById('budget-unset-state'),
    budgetSetState: document.getElementById('budget-set-state'),
    walletBalanceBlock: document.querySelector('.wallet-balance-block'),
    walletRemainingVnd: document.getElementById('wallet-remaining-vnd'),
    walletRemainingKrw: document.getElementById('wallet-remaining-krw'),
    walletTotalVnd: document.getElementById('wallet-total-vnd'),
    walletTotalKrw: document.getElementById('wallet-total-krw'),
    walletCashSpentVnd: document.getElementById('wallet-cash-spent-vnd'),
    walletCashSpentKrw: document.getElementById('wallet-cash-spent-krw'),
    walletCardSpent: document.getElementById('wallet-card-spent'),
    expenseCountBadge: document.getElementById('expense-count-badge'),
    btnOpenExpenseModal: document.getElementById('btn-open-expense-modal'),
    expenseList: document.getElementById('expense-list'),

    // Tab 3: Phrases
    btnOpenPhraseModal: document.getElementById('btn-open-phrase-modal'),
    phraseFilterBar: document.getElementById('phrase-filter-bar'),
    phraseList: document.getElementById('phrase-list'),

    // Tab 4: Places
    btnOpenPlaceModal: document.getElementById('btn-open-place-modal'),
    placeList: document.getElementById('place-list'),

    // Modals
    modalRate: document.getElementById('modal-rate'),
    formRate: document.getElementById('form-rate'),
    rateCurrentInfo: document.getElementById('rate-current-info'),
    inputRate: document.getElementById('input-rate'),

    modalBudget: document.getElementById('modal-budget'),
    formBudget: document.getElementById('form-budget'),
    budgetCurrentInfo: document.getElementById('budget-current-info'),
    inputBudgetVnd: document.getElementById('input-budget-vnd'),
    budgetKrwPreview: document.getElementById('budget-krw-preview'),
    btnResetBudget: document.getElementById('btn-reset-budget'),

    modalExpense: document.getElementById('modal-expense'),
    formExpense: document.getElementById('form-expense'),
    inputExpenseAmount: document.getElementById('input-expense-amount'),
    expenseKrwPreview: document.getElementById('expense-krw-preview'),
    expensePaymentGroup: document.getElementById('expense-payment-group'),
    expenseCategoryGroup: document.getElementById('expense-category-group'),
    inputExpenseMemo: document.getElementById('input-expense-memo'),

    modalPhraseAdd: document.getElementById('modal-phrase-add'),
    formPhraseAdd: document.getElementById('form-phrase-add'),
    phraseCategoryGroup: document.getElementById('phrase-category-group'),
    inputPhraseKo: document.getElementById('input-phrase-ko'),
    inputPhraseVi: document.getElementById('input-phrase-vi'),
    inputPhrasePron: document.getElementById('input-phrase-pron'),

    modalPhraseFullscreen: document.getElementById('modal-phrase-fullscreen'),
    fullscreenPhraseText: document.getElementById('fullscreen-phrase-text'),

    modalPlace: document.getElementById('modal-place'),
    modalPlaceTitle: document.getElementById('modal-place-title'),
    formPlace: document.getElementById('form-place'),
    inputPlaceName: document.getElementById('input-place-name'),
    inputPlaceAddress: document.getElementById('input-place-address'),
    inputPlaceMemo: document.getElementById('input-place-memo'),
    btnSavePlace: document.getElementById('btn-save-place'),

    toast: document.getElementById('toast')
  };

  // ==================== Toast ====================
  function showToast(message) {
    if (toastTimer) clearTimeout(toastTimer);
    els.toast.textContent = message;
    els.toast.hidden = false;
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2200);
  }

  // ==================== Modals ====================
  function openModal(modalEl, focusTarget) {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    els.toast.hidden = true;
    modalEl.hidden = false;
    document.body.style.overflow = 'hidden';
    if (focusTarget) {
      requestAnimationFrame(() => focusTarget.focus());
    }
  }

  function closeModal(modalEl) {
    modalEl.hidden = true;
    const anyOpen = document.querySelector('.modal-overlay:not([hidden]), .fullscreen-phrase-modal:not([hidden])');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-overlay, .fullscreen-phrase-modal').forEach((m) => {
      m.hidden = true;
    });
    document.body.style.overflow = '';
  }

  // Close buttons & backdrop click
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeModal);
      if (target) closeModal(target);
    });
  });

  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        closeModal(overlay);
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllModals();
    }
  });

  // ==================== Navigation ====================
  function switchTab(tabName) {
    activeTab = tabName;
    els.navButtons.forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    Object.entries(els.tabPanels).forEach(([key, panel]) => {
      const isActive = key === tabName;
      panel.hidden = !isActive;
      panel.classList.toggle('is-active', isActive);
    });

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  els.navButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // ==================== TAB 1: 환율 계산기 ====================
  function renderRateDisplay() {
    els.rateDisplay.textContent = `100동 = ${formatRate(state.rate)}원`;
    els.toggleAutoRate.checked = state.rateAutoUpdate;
    els.btnRefreshRate.classList.toggle('is-loading', isFetchingRate);
    els.btnRefreshRate.disabled = isFetchingRate;

    els.rateDot.classList.remove('is-offline', 'is-manual');
    els.rateStatusText.classList.remove('is-offline', 'is-manual');

    if (isFetchingRate) {
      els.rateStatusText.textContent = '최신 환율 불러오는 중...';
    } else if (rateOfflineNotice) {
      els.rateStatusText.textContent = '오프라인(저장된 환율)';
      els.rateDot.classList.add('is-offline');
      els.rateStatusText.classList.add('is-offline');
    } else if (!state.rateAutoUpdate) {
      els.rateStatusText.textContent =
        state.rateSource === 'live' && state.rateUpdatedAt
          ? `수동 고정 · ${formatTimestamp(state.rateUpdatedAt)} 기준`
          : '수동 고정 모드';
      els.rateDot.classList.add('is-manual');
      els.rateStatusText.classList.add('is-manual');
    } else if (state.rateUpdatedAt) {
      els.rateStatusText.textContent = `${formatTimestamp(state.rateUpdatedAt)} 기준`;
    } else {
      els.rateStatusText.textContent = '기본 환율 (자동 갱신)';
    }
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchLiveVndToKrw100() {
    // 1순위: open.er-api.com
    try {
      const primaryData = await fetchJsonWithTimeout(RATE_API_PRIMARY, RATE_FETCH_TIMEOUT_MS);
      const krwPerVnd = primaryData && primaryData.rates && primaryData.rates.KRW;
      if (typeof krwPerVnd === 'number' && Number.isFinite(krwPerVnd) && krwPerVnd > 0) {
        return Number((krwPerVnd * 100).toFixed(2));
      }
    } catch {
      // Fall through to secondary API
    }

    // 2순위: fawazahmed0 currency-api (jsDelivr)
    const fallbackData = await fetchJsonWithTimeout(RATE_API_FALLBACK, RATE_FETCH_TIMEOUT_MS);
    const fallbackKrw = fallbackData && fallbackData.vnd && fallbackData.vnd.krw;
    if (typeof fallbackKrw === 'number' && Number.isFinite(fallbackKrw) && fallbackKrw > 0) {
      return Number((fallbackKrw * 100).toFixed(2));
    }

    throw new Error('Invalid exchange rate response');
  }

  async function refreshLiveRate({ manualTrigger = false } = {}) {
    if (isFetchingRate) return false;

    if (!navigator.onLine) {
      rateOfflineNotice = true;
      renderRateDisplay();
      return false;
    }

    const requestSeq = ++rateRequestSeq;
    isFetchingRate = true;
    rateOfflineNotice = false;
    renderRateDisplay();

    try {
      const nextRate = await fetchLiveVndToKrw100();

      // Guard against overwriting a rate that was manually changed while fetch was in flight
      if (requestSeq !== rateRequestSeq || (!manualTrigger && !state.rateAutoUpdate)) {
        return false;
      }

      state.rate = nextRate;
      state.rateUpdatedAt = Date.now();
      state.rateSource = 'live';
      rateOfflineNotice = false;
      saveState();

      renderCalculator();
      renderBudgetTab();
      if (manualTrigger) {
        showToast(`최신 환율 적용 (100동 = ${formatRate(state.rate)}원)`);
      }
      return true;
    } catch {
      // Silently keep saved rate (or default 5.5) with no error alert
      if (requestSeq === rateRequestSeq) {
        rateOfflineNotice = true;
      }
      return false;
    } finally {
      isFetchingRate = false;
      renderRateDisplay();
    }
  }

  function renderCalculator() {
    const isVndToKrw = calcDirection === 'vnd-to-krw';

    if (isVndToKrw) {
      els.dirFromBadge.textContent = 'VND 베트남 동';
      els.dirFromBadge.className = 'currency-pill is-vnd';
      els.dirToBadge.textContent = 'KRW 한국 원';
      els.dirToBadge.className = 'currency-pill is-krw';
      els.calcInputUnit.textContent = '₫';
      els.calcAmountInput.placeholder = '예: 50,000';
      els.calcResultLabel.textContent = '원화 환산 금액';
    } else {
      els.dirFromBadge.textContent = 'KRW 한국 원';
      els.dirFromBadge.className = 'currency-pill is-krw';
      els.dirToBadge.textContent = 'VND 베트남 동';
      els.dirToBadge.className = 'currency-pill is-vnd';
      els.calcInputUnit.textContent = '원';
      els.calcAmountInput.placeholder = '예: 10,000';
      els.calcResultLabel.textContent = '베트남 동 환산 금액';
    }

    const amount = calcDigits ? Number(calcDigits) : 0;
    els.calcAmountInput.value = calcDigits ? formatNumber(amount) : '';

    if (amount === 0) {
      els.calcResultValue.textContent = isVndToKrw ? '0원' : '0₫';
      els.calcResultValue.classList.add('is-empty');
    } else if (isVndToKrw) {
      els.calcResultValue.textContent = `${formatNumber(vndToKrw(amount))}원`;
      els.calcResultValue.classList.remove('is-empty');
    } else {
      els.calcResultValue.textContent = `${formatNumber(krwToVnd(amount))}₫`;
      els.calcResultValue.classList.remove('is-empty');
    }
  }

  els.calcAmountInput.addEventListener('input', () => {
    calcDigits = cleanDigits(els.calcAmountInput.value);
    renderCalculator();
  });

  els.btnToggleDirection.addEventListener('click', () => {
    calcDirection = calcDirection === 'vnd-to-krw' ? 'krw-to-vnd' : 'vnd-to-krw';
    renderCalculator();
  });

  els.btnAdd000.addEventListener('click', () => {
    if (!calcDigits) return;
    const next = `${calcDigits}000`.slice(0, MAX_DIGITS);
    calcDigits = cleanDigits(next);
    renderCalculator();
  });

  els.btnBackspace.addEventListener('click', () => {
    if (!calcDigits) return;
    calcDigits = calcDigits.slice(0, -1);
    renderCalculator();
  });

  els.btnClear.addEventListener('click', () => {
    calcDigits = '';
    renderCalculator();
  });

  els.banknoteChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const noteValue = Number(chip.dataset.vnd) || 0;
      if (!noteValue) return;

      if (calcDirection !== 'vnd-to-krw') {
        calcDirection = 'vnd-to-krw';
        calcDigits = String(noteValue);
        showToast('VND 입력 모드로 전환되었습니다');
      } else {
        const current = calcDigits ? Number(calcDigits) : 0;
        const next = Math.min(current + noteValue, 999999999999);
        calcDigits = String(next);
      }
      renderCalculator();
    });
  });

  // Rate Refresh & Auto-Update Toggle
  els.btnRefreshRate.addEventListener('click', () => {
    refreshLiveRate({ manualTrigger: true });
  });

  els.toggleAutoRate.addEventListener('change', () => {
    const enabled = els.toggleAutoRate.checked;
    state.rateAutoUpdate = enabled;
    rateOfflineNotice = false;

    if (!enabled) {
      rateRequestSeq += 1;
      saveState();
      renderRateDisplay();
      showToast('자동 갱신 꺼짐 · 수동 고정 모드');
    } else {
      saveState();
      renderRateDisplay();
      refreshLiveRate({ manualTrigger: false });
    }
  });

  // Rate Modal
  els.btnEditRate.addEventListener('click', () => {
    els.rateCurrentInfo.textContent = `현재 설정: 100동 = ${formatRate(state.rate)}원`;
    els.inputRate.value = '';
    openModal(els.modalRate, els.inputRate);
  });

  els.formRate.addEventListener('submit', (e) => {
    e.preventDefault();
    const normalized = els.inputRate.value.trim().replace(',', '.');
    const parsed = Number(normalized);

    if (!normalized || Number.isNaN(parsed) || parsed <= 0 || parsed > 1000) {
      showToast('올바른 환율 숫자를 입력해주세요 (예: 5.5)');
      els.inputRate.focus();
      return;
    }

    // 수동 수정 시 자동 갱신 OFF(수동 고정 모드)로 전환하여 이후 온라인 복귀에도 덮어쓰기 방지
    rateRequestSeq += 1;
    state.rate = parsed;
    state.rateAutoUpdate = false;
    state.rateSource = 'manual';
    rateOfflineNotice = false;
    saveState();
    renderRateDisplay();
    renderCalculator();
    renderBudgetTab();
    closeModal(els.modalRate);
    showToast(`수동 고정 환율 적용 (100동 = ${formatRate(state.rate)}원)`);
  });

  // Open Expense Modal directly from Calculator
  els.btnRecordFromCalc.addEventListener('click', () => {
    const currentAmount = calcDigits ? Number(calcDigits) : 0;
    const vndAmount =
      currentAmount > 0
        ? calcDirection === 'vnd-to-krw'
          ? currentAmount
          : krwToVnd(currentAmount)
        : 0;

    openExpenseModal(vndAmount > 0 ? vndAmount : null);
  });

  // ==================== TAB 2: 가계부 & 현금 잔액 ====================
  function renderBudgetTab() {
    let cashSpent = 0;
    let cardSpent = 0;

    state.expenses.forEach((item) => {
      if (item.paymentMethod === 'card') {
        cardSpent += item.amountVnd;
      } else {
        cashSpent += item.amountVnd;
      }
    });

    if (state.cashBudget === null) {
      els.budgetUnsetState.hidden = false;
      els.budgetSetState.hidden = true;
      els.btnEditBudget.textContent = '총 현금 설정';

      const emptyTextEl = els.budgetUnsetState.querySelector('.wallet-empty-text');
      if (cashSpent > 0) {
        emptyTextEl.textContent = `현재 현금 사용액 ${formatNumber(cashSpent)}₫ (${formatNumber(vndToKrw(cashSpent))}원) · 총 환전 현금을 설정하면 남은 잔액을 추적할 수 있어요.`;
      } else {
        emptyTextEl.textContent = '환전한 총 현금(VND)을 설정하면 남은 현금을 자동으로 계산해드려요.';
      }
    } else {
      const remaining = state.cashBudget - cashSpent;
      els.budgetUnsetState.hidden = true;
      els.budgetSetState.hidden = false;
      els.btnEditBudget.textContent = '총 현금 수정';

      els.walletBalanceBlock.classList.toggle('is-negative', remaining < 0);
      els.walletRemainingVnd.textContent = `${formatNumber(remaining)}₫`;
      els.walletRemainingKrw.textContent = `약 ${formatNumber(vndToKrw(remaining))}원`;

      els.walletTotalVnd.textContent = `${formatNumber(state.cashBudget)}₫`;
      els.walletTotalKrw.textContent = `${formatNumber(vndToKrw(state.cashBudget))}원`;

      els.walletCashSpentVnd.textContent = `${formatNumber(cashSpent)}₫`;
      els.walletCashSpentKrw.textContent = `${formatNumber(vndToKrw(cashSpent))}원`;
    }

    els.walletCardSpent.textContent = `${formatNumber(cardSpent)}₫ (${formatNumber(vndToKrw(cardSpent))}원)`;

    const sortedExpenses = [...state.expenses].sort((a, b) => b.createdAt - a.createdAt);
    els.expenseCountBadge.textContent = `${sortedExpenses.length}건`;

    if (sortedExpenses.length === 0) {
      els.expenseList.innerHTML = `
        <div class="empty-state-box">
          <p class="empty-state-title">아직 기록된 지출이 없습니다</p>
          <p class="empty-state-desc">환율 탭에서 계산 후 바로 기록하거나 위 [+ 지출 추가] 버튼을 눌러보세요.</p>
        </div>
      `;
      return;
    }

    els.expenseList.innerHTML = sortedExpenses
      .map((item) => {
        const isCard = item.paymentMethod === 'card';
        const krw = vndToKrw(item.amountVnd);
        const memoText = item.memo ? escapeHtml(item.memo) : escapeHtml(item.category);
        return `
          <article class="expense-item" data-expense-id="${escapeHtml(item.id)}">
            <div class="expense-left">
              <div class="expense-badges">
                <span class="cat-badge">${escapeHtml(item.category)}</span>
                <span class="pay-badge ${isCard ? 'is-card' : 'is-cash'}">${isCard ? '카드' : '현금'}</span>
                <span class="expense-time">${formatTimestamp(item.createdAt)}</span>
              </div>
              <div class="expense-memo">${memoText}</div>
            </div>
            <div class="expense-right">
              <div class="expense-amounts">
                <span class="expense-vnd">${formatNumber(item.amountVnd)}₫</span>
                <span class="expense-krw">${formatNumber(krw)}원</span>
              </div>
              <button type="button" class="icon-delete-btn" data-delete-expense="${escapeHtml(item.id)}" aria-label="지출 삭제">✕</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // Budget Modal
  function openBudgetModal() {
    els.inputBudgetVnd.value = '';
    els.budgetKrwPreview.textContent = '원화 환산: 0원';

    if (state.cashBudget !== null) {
      els.budgetCurrentInfo.textContent = `현재 설정: ${formatNumber(state.cashBudget)}₫ (${formatNumber(vndToKrw(state.cashBudget))}원)`;
      els.btnResetBudget.hidden = false;
    } else {
      els.budgetCurrentInfo.textContent = '환전해서 들고 있는 총 현금(VND)을 입력하세요.';
      els.btnResetBudget.hidden = true;
    }

    openModal(els.modalBudget, els.inputBudgetVnd);
  }

  els.btnEditBudget.addEventListener('click', openBudgetModal);
  els.btnSetBudgetEmpty.addEventListener('click', openBudgetModal);

  els.inputBudgetVnd.addEventListener('input', () => {
    const digits = formatInputWithCommas(els.inputBudgetVnd);
    const vnd = digits ? Number(digits) : 0;
    els.budgetKrwPreview.textContent = `원화 환산: ${formatNumber(vndToKrw(vnd))}원`;
  });

  els.btnResetBudget.addEventListener('click', () => {
    state.cashBudget = null;
    saveState();
    renderBudgetTab();
    closeModal(els.modalBudget);
    showToast('총 현금 설정을 초기화했습니다');
  });

  els.formBudget.addEventListener('submit', (e) => {
    e.preventDefault();
    const vnd = parseAmount(els.inputBudgetVnd.value);
    if (vnd <= 0) {
      showToast('총 환전 현금(VND)을 입력해주세요');
      els.inputBudgetVnd.focus();
      return;
    }
    state.cashBudget = vnd;
    saveState();
    renderBudgetTab();
    closeModal(els.modalBudget);
    showToast('총 환전 현금이 저장되었습니다');
  });

  // Expense Modal
  function updateExpensePreview() {
    const vnd = parseAmount(els.inputExpenseAmount.value);
    els.expenseKrwPreview.textContent = `원화 환산: ${formatNumber(vndToKrw(vnd))}원`;
  }

  function setExpensePayment(method) {
    selectedExpensePayment = method;
    els.expensePaymentGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      const active = btn.dataset.payment === method;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  function setExpenseCategory(category) {
    selectedExpenseCategory = category;
    els.expenseCategoryGroup.querySelectorAll('.choice-chip').forEach((btn) => {
      const active = btn.dataset.category === category;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  function openExpenseModal(prefillVnd = null) {
    els.inputExpenseAmount.value = prefillVnd ? formatNumber(prefillVnd) : '';
    els.inputExpenseMemo.value = '';
    setExpensePayment('cash');
    setExpenseCategory('식비');
    updateExpensePreview();
    openModal(els.modalExpense, prefillVnd ? els.inputExpenseMemo : els.inputExpenseAmount);
  }

  els.btnOpenExpenseModal.addEventListener('click', () => openExpenseModal(null));

  els.inputExpenseAmount.addEventListener('input', () => {
    formatInputWithCommas(els.inputExpenseAmount);
    updateExpensePreview();
  });

  els.expensePaymentGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (btn) setExpensePayment(btn.dataset.payment);
  });

  els.expenseCategoryGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.choice-chip');
    if (btn) setExpenseCategory(btn.dataset.category);
  });

  els.formExpense.addEventListener('submit', (e) => {
    e.preventDefault();
    const amountVnd = parseAmount(els.inputExpenseAmount.value);
    if (amountVnd <= 0) {
      showToast('지출 금액(VND)을 입력해주세요');
      els.inputExpenseAmount.focus();
      return;
    }

    const newExpense = {
      id: createId('exp'),
      amountVnd,
      paymentMethod: selectedExpensePayment,
      category: selectedExpenseCategory,
      memo: els.inputExpenseMemo.value.trim(),
      createdAt: Date.now()
    };

    state.expenses.unshift(newExpense);
    saveState();
    renderBudgetTab();
    closeModal(els.modalExpense);
    showToast('지출이 기록되었습니다');
  });

  els.expenseList.addEventListener('click', (e) => {
    const deleteBtn = e.target.closest('[data-delete-expense]');
    if (!deleteBtn) return;
    const id = deleteBtn.dataset.deleteExpense;
    state.expenses = state.expenses.filter((item) => item.id !== id);
    saveState();
    renderBudgetTab();
    showToast('지출 내역을 삭제했습니다');
  });

  // ==================== TAB 3: 보여주기 베트남어 카드 ====================
  function renderPhrasesTab() {
    const customTagged = state.customPhrases.map((p) => ({ ...p, isCustom: true }));
    const allPhrases = [...customTagged, ...BUILTIN_PHRASES];

    const filtered =
      activePhraseCategory === '전체'
        ? allPhrases
        : allPhrases.filter((p) => p.category === activePhraseCategory);

    if (filtered.length === 0) {
      els.phraseList.innerHTML = `
        <div class="empty-state-box">
          <p class="empty-state-title">해당 카테고리에 카드가 없습니다</p>
          <p class="empty-state-desc">[+ 내 카드 추가] 버튼으로 자주 쓰는 문장을 등록해보세요.</p>
        </div>
      `;
      return;
    }

    els.phraseList.innerHTML = filtered
      .map((item) => {
        const pronHtml = item.pron
          ? `<div class="phrase-pron">${escapeHtml(item.pron)}</div>`
          : '';
        const deleteHtml = item.isCustom
          ? `<button type="button" class="icon-delete-btn phrase-delete-btn" data-delete-phrase="${escapeHtml(item.id)}" aria-label="내 카드 삭제">✕</button>`
          : `<span class="expand-hint">크게 보기 ↗</span>`;

        return `
          <article class="phrase-card">
            <div class="phrase-card-top">
              <div class="phrase-card-tags">
                <span class="cat-badge">${escapeHtml(item.category)}</span>
                ${item.isCustom ? '<span class="custom-tag">내 카드</span>' : ''}
              </div>
              ${deleteHtml}
            </div>
            <button type="button" class="phrase-card-trigger" data-phrase-vi="${escapeHtml(item.vi)}" aria-label="${escapeHtml(item.ko)} — 베트남어 전체화면 보기">
              <div class="phrase-ko">${escapeHtml(item.ko)}</div>
              <div class="phrase-vi">${escapeHtml(item.vi)}</div>
              ${pronHtml}
            </button>
          </article>
        `;
      })
      .join('');
  }

  els.phraseFilterBar.addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill) return;
    activePhraseCategory = pill.dataset.category;
    els.phraseFilterBar.querySelectorAll('.filter-pill').forEach((btn) => {
      const isActive = btn === pill;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    renderPhrasesTab();
  });

  function openFullscreenPhrase(viText) {
    els.fullscreenPhraseText.textContent = viText;
    openModal(els.modalPhraseFullscreen);
  }

  els.phraseList.addEventListener('click', (e) => {
    const deleteBtn = e.target.closest('[data-delete-phrase]');
    if (deleteBtn) {
      e.stopPropagation();
      const id = deleteBtn.dataset.deletePhrase;
      state.customPhrases = state.customPhrases.filter((p) => p.id !== id);
      saveState();
      renderPhrasesTab();
      showToast('내 카드를 삭제했습니다');
      return;
    }

    const trigger = e.target.closest('.phrase-card-trigger') || e.target.closest('.phrase-card')?.querySelector('.phrase-card-trigger');
    if (trigger && trigger.dataset.phraseVi) {
      openFullscreenPhrase(trigger.dataset.phraseVi);
    }
  });

  els.modalPhraseFullscreen.addEventListener('click', () => {
    closeModal(els.modalPhraseFullscreen);
  });

  // Add Custom Phrase Modal
  function setPhraseModalCategory(cat) {
    selectedPhraseCategory = cat;
    els.phraseCategoryGroup.querySelectorAll('.choice-chip').forEach((btn) => {
      const active = btn.dataset.category === cat;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  els.phraseCategoryGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.choice-chip');
    if (btn) setPhraseModalCategory(btn.dataset.category);
  });

  els.btnOpenPhraseModal.addEventListener('click', () => {
    els.inputPhraseKo.value = '';
    els.inputPhraseVi.value = '';
    els.inputPhrasePron.value = '';
    const defaultCat = activePhraseCategory === '전체' ? '식당' : activePhraseCategory;
    setPhraseModalCategory(defaultCat);
    openModal(els.modalPhraseAdd, els.inputPhraseKo);
  });

  els.formPhraseAdd.addEventListener('submit', (e) => {
    e.preventDefault();
    const ko = els.inputPhraseKo.value.trim();
    const vi = els.inputPhraseVi.value.trim();
    const pron = els.inputPhrasePron.value.trim();

    if (!ko) {
      showToast('한국어 뜻을 입력해주세요');
      els.inputPhraseKo.focus();
      return;
    }
    if (!vi) {
      showToast('베트남어 문장을 입력해주세요');
      els.inputPhraseVi.focus();
      return;
    }

    state.customPhrases.unshift({
      id: createId('phr'),
      category: selectedPhraseCategory,
      ko,
      vi,
      pron
    });

    saveState();
    renderPhrasesTab();
    closeModal(els.modalPhraseAdd);
    showToast('내 회화 카드가 추가되었습니다');
  });

  // ==================== TAB 4: 그랩용 장소 메모장 ====================
  function renderPlacesTab() {
    if (state.places.length === 0) {
      els.placeList.innerHTML = `
        <div class="empty-state-box">
          <p class="empty-state-title">저장된 장소가 아직 없습니다</p>
          <p class="empty-state-desc">호텔, 스파, 맛집 주소를 미리 저장해두면 그랩 호출할 때 바로 복사할 수 있어요.</p>
        </div>
      `;
      return;
    }

    els.placeList.innerHTML = state.places
      .map((place) => {
        const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.address)}`;
        const memoHtml = place.memo
          ? `<p class="place-memo">${escapeHtml(place.memo)}</p>`
          : '';

        return `
          <article class="place-card" data-place-id="${escapeHtml(place.id)}">
            <div class="place-header">
              <div class="place-title-wrap">
                <h3 class="place-name">${escapeHtml(place.name)}</h3>
                ${memoHtml}
              </div>
              <div class="place-edit-actions">
                <button type="button" class="text-action-btn" data-edit-place="${escapeHtml(place.id)}">수정</button>
                <button type="button" class="text-action-btn is-danger" data-delete-place="${escapeHtml(place.id)}">삭제</button>
              </div>
            </div>
            <div class="place-address-box">${escapeHtml(place.address)}</div>
            <div class="place-cta-row">
              <button type="button" class="place-copy-btn" data-copy-place="${escapeHtml(place.id)}">주소 복사</button>
              <a href="${mapUrl}" target="_blank" rel="noopener noreferrer" class="place-map-btn">구글맵</a>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function openPlaceModal(place = null) {
    if (place) {
      editingPlaceId = place.id;
      els.modalPlaceTitle.textContent = '장소 수정';
      els.btnSavePlace.textContent = '수정 저장';
      els.inputPlaceName.value = place.name;
      els.inputPlaceAddress.value = place.address;
      els.inputPlaceMemo.value = place.memo || '';
    } else {
      editingPlaceId = null;
      els.modalPlaceTitle.textContent = '장소 추가';
      els.btnSavePlace.textContent = '저장';
      els.inputPlaceName.value = '';
      els.inputPlaceAddress.value = '';
      els.inputPlaceMemo.value = '';
    }
    openModal(els.modalPlace, els.inputPlaceName);
  }

  els.btnOpenPlaceModal.addEventListener('click', () => openPlaceModal(null));

  els.formPlace.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = els.inputPlaceName.value.trim();
    const address = els.inputPlaceAddress.value.trim();
    const memo = els.inputPlaceMemo.value.trim();

    if (!name) {
      showToast('장소 이름을 입력해주세요');
      els.inputPlaceName.focus();
      return;
    }
    if (!address) {
      showToast('그랩용 주소를 입력해주세요');
      els.inputPlaceAddress.focus();
      return;
    }

    if (editingPlaceId) {
      state.places = state.places.map((p) =>
        p.id === editingPlaceId ? { ...p, name, address, memo } : p
      );
      showToast('장소 정보가 수정되었습니다');
    } else {
      state.places.unshift({
        id: createId('plc'),
        name,
        address,
        memo,
        createdAt: Date.now()
      });
      showToast('장소가 추가되었습니다');
    }

    saveState();
    renderPlacesTab();
    closeModal(els.modalPlace);
  });

  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fallback below
      }
    }

    const temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', '');
    temp.style.position = 'fixed';
    temp.style.top = '-9999px';
    document.body.appendChild(temp);
    temp.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(temp);
    return ok;
  }

  els.placeList.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-copy-place]');
    if (copyBtn) {
      const place = state.places.find((p) => p.id === copyBtn.dataset.copyPlace);
      if (place) {
        const copied = await copyToClipboard(place.address);
        showToast(copied ? '주소가 복사되었습니다' : '복사에 실패했습니다. 주소를 길게 눌러 복사해주세요.');
      }
      return;
    }

    const editBtn = e.target.closest('[data-edit-place]');
    if (editBtn) {
      const place = state.places.find((p) => p.id === editBtn.dataset.editPlace);
      if (place) openPlaceModal(place);
      return;
    }

    const deleteBtn = e.target.closest('[data-delete-place]');
    if (deleteBtn) {
      const id = deleteBtn.dataset.deletePlace;
      state.places = state.places.filter((p) => p.id !== id);
      saveState();
      renderPlacesTab();
      showToast('장소를 삭제했습니다');
    }
  });

  // ==================== Offline Status & Service Worker ====================
  function updateOnlineStatus() {
    els.offlineBadge.hidden = navigator.onLine;
  }

  window.addEventListener('online', () => {
    updateOnlineStatus();
    if (state.rateAutoUpdate) {
      refreshLiveRate({ manualTrigger: false });
    } else {
      rateOfflineNotice = false;
      renderRateDisplay();
    }
  });

  window.addEventListener('offline', () => {
    updateOnlineStatus();
    if (state.rateAutoUpdate) {
      rateOfflineNotice = true;
      renderRateDisplay();
    }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
        // Service worker registration may fail on file:// or unsupported contexts
      });
    });
  }

  // ==================== Initial Render ====================
  updateOnlineStatus();
  renderRateDisplay();
  renderCalculator();
  renderBudgetTab();
  renderPhrasesTab();
  renderPlacesTab();

  if (state.rateAutoUpdate) {
    refreshLiveRate({ manualTrigger: false });
  }
})();
