/**
 * app.js — Luxury Persian Super-App & Admin Control Center for Second Brain v2
 * Connects via Telegram.WebApp.Serverless.call('api_dashboard', payload, cb)
 */

const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
}

const state = {
  activeTab: 'overview',
  finFilter: 'all', // all, income, expense, transfer, receivable, debt
  actFilter: 'active', // active, completed, all
  knSubTab: 'people', // people, notes, profile
  loading: true,
  data: null,
  searchQuery: '',
  unauthenticatedKeyboardLaunch: false,
};

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function toPersianDigits(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

function formatToman(num) {
  const n = Math.round(Number(num) || 0);
  const sign = n < 0 ? '-' : '';
  const str = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return sign + toPersianDigits(str);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 2800);
}

function getBankThemeClass(bankName = '') {
  const n = String(bankName);
  if (n.includes('بلو')) return 'bank-theme-blu';
  if (n.includes('سامان')) return 'bank-theme-saman';
  if (n.includes('ملت')) return 'bank-theme-mellat';
  if (n.includes('خاورمیانه')) return 'bank-theme-khavarmianeh';
  if (n.includes('پاسارگاد') || n.includes('کشاورزی')) return 'bank-theme-pasargad';
  return 'bank-theme-default';
}

// ==========================================
// Glass Bottom-Sheet Modal Controller
// ==========================================

function openModal(title, htmlContent, onSubmit) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  if (!backdrop || !titleEl || !bodyEl) return;

  titleEl.textContent = title;
  bodyEl.innerHTML = htmlContent;
  backdrop.classList.remove('hidden');

  const form = bodyEl.querySelector('form');
  if (form && onSubmit) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      closeModal();
      await onSubmit(fd);
    });
  }
}

function closeModal() {
  document.getElementById('modal-backdrop')?.classList.add('hidden');
}

document.getElementById('modal-close')?.addEventListener('click', closeModal);
document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
});

// ==========================================
// Backend Communication
// ==========================================

function callBackend(payload) {
  return new Promise((resolve, reject) => {
    if (tg && tg.Serverless && typeof tg.Serverless.call === 'function') {
      if (!tg.initData) {
        state.unauthenticatedKeyboardLaunch = true;
        resolve(getLocalDemoData(payload));
        return;
      }
      tg.Serverless.call('api_dashboard', payload, (err, result) => {
        if (err) {
          if (String(err.message || err).includes('InitDataUnavailable')) {
            state.unauthenticatedKeyboardLaunch = true;
            resolve(getLocalDemoData(payload));
            return;
          }
          reject(new Error(err.message || 'خطا در ارتباط با سرور ابری تلگرام'));
        } else {
          state.unauthenticatedKeyboardLaunch = false;
          resolve(result);
        }
      });
    } else {
      resolve(getLocalDemoData(payload));
    }
  });
}

function getLocalDemoData(payload) {
  if (payload?.action && payload.action !== 'overview') {
    return { ok: true, counts: { financials: 1, notes: 1, entities: 1 } };
  }
  return {
    ok: true,
    userId: 10001,
    isOwner: true,
    userFirstName: 'آرمین',
    dateContext: { persianFull: 'دوشنبه ۲ آذر ۱۴۰۵', tehranTime: '۱۲:۴۵' },
    summary: {
      totalBankBalance: 48500000,
      totalIncome: 62000000,
      totalExpenses: 13500000,
      totalTransfers: 5000000,
      netFlow: 48500000,
      totalDebts: 0,
      totalReceivables: 2500000,
      activeActionsCount: 2,
      completedActionsCount: 4,
      entitiesCount: 3,
      relationsCount: 2,
      activeNotesCount: 2,
      supersededNotesCount: 1,
      profileFactsCount: 2,
      conversationsCount: 14,
      totalPromptTokens: 9200,
      totalCompletionTokens: 3100,
      totalTokens: 12300,
      totalRequests: 28,
    },
    accounts: [
      { id: 1, name: 'سامان', balance: 32000000 },
      { id: 2, name: 'بلو', balance: 16500000 },
    ],
    financials: [
      { id: 1, type: 'income', title: 'واریز پروژه نرم‌افزاری', amount: 35000000, accountName: 'سامان', status: 'completed' },
      { id: 2, type: 'expense', title: 'خرید تجهیزات دفتر', amount: 4500000, accountName: 'بلو', status: 'completed' },
      { id: 3, type: 'receivable', title: 'قرض دستی به رضا', amount: 2500000, personName: 'رضا', status: 'pending' },
    ],
    actions: [
      { id: 1, title: 'جلسه بررسی معماری سیستم', dueAt: '۳ آذر ساعت ۱۰:۰۰', isCompleted: 0, recurrence: null },
      { id: 2, title: 'پرداخت قسط ماهانه', dueAt: '۵ آذر ساعت ۰۹:۰۰', isCompleted: 0, recurrence: 'monthly' },
    ],
    entities: [
      { id: 1, name: 'سارا', role: 'دخترخاله', traits: 'طراح محصول و رابط کاربری' },
      { id: 2, name: 'محمد', role: 'برادر علی', traits: 'مدیر فنی شرکت' },
    ],
    relations: [
      { id: 1, sourceName: 'محمد', relation: 'برادر', targetName: 'علی' },
      { id: 2, sourceName: 'سارا', relation: 'دخترخاله', targetName: 'کاربر' },
    ],
    notes: [
      { id: 1, title: 'مکان پاسپورت', topicKey: 'وضعیت_پاسپورت', content: 'داخل چمدان طوسی اتاق خواب' },
    ],
    profile: [
      { id: 1, topicKey: 'شغل', fact: 'توسعه‌دهنده و معمار نرم‌افزار', category: 'work' },
    ],
    weather: {
      ok: true,
      city: 'تهران',
      temp: 18,
      feelsLike: 17,
      humidity: 42,
      windSpeed: 11,
      todayMax: 21,
      todayMin: 12,
      rainProb: 10,
      uvIndex: 4,
      condition: 'آسمان صاف و آفتابی',
      icon: '☀️',
      forecast: [
        { dayLabel: 'امروز', icon: '☀️', maxTemp: 21, minTemp: 12, rainProb: 10 },
        { dayLabel: 'فردا', icon: '⛅', maxTemp: 19, minTemp: 11, rainProb: 20 },
        { dayLabel: 'چهارشنبه', icon: '🌧', maxTemp: 16, minTemp: 9, rainProb: 65 },
        { dayLabel: 'پنجشنبه', icon: '🌤', maxTemp: 18, minTemp: 10, rainProb: 15 },
      ],
    },
    iranCities: [
      'تهران', 'مشهد', 'اصفهان', 'شیراز', 'تبریز', 'کرج', 'اهواز', 'قم', 'رشت',
      'کرمانشاه', 'یزد', 'ارومیه', 'زاهدان', 'همدان', 'قزوین', 'ساری', 'بندرعباس',
      'کرمان', 'اردبیل', 'گرگان', 'سنندج', 'خرم‌آباد', 'بوشهر', 'زنجان', 'اراک',
      'ایلام', 'شهرکرد', 'بیرجند', 'بجنورد', 'سمنان', 'یاسوج', 'کیش', 'قشم', 'کاشان',
    ],
    config: {
      aiProvider: 'gemini',
      geminiModel: 'gemini-3-flash-preview',
      openRouterModel: 'deepseek/deepseek-chat',
      hasGeminiKey: true,
      hasOpenRouterKey: false,
      maskedGeminiKey: 'AIzaSy...9f2A',
      maskedOpenRouterKey: '',
      ownerId: '10001',
      allowedUsers: '',
      allowedUsersList: [],
      defaultCity: 'تهران',
      briefingHour: '8',
    },
  };
}

async function loadOverview() {
  try {
    state.loading = true;
    const res = await callBackend({ action: 'overview' });
    state.data = res;
    state.loading = false;

    const greetEl = document.getElementById('header-greeting');
    if (greetEl) {
      greetEl.textContent = res.userFirstName ? `مغز دوم ${res.userFirstName}` : 'مغز دوم هوشمند';
    }
    const roleEl = document.getElementById('role-badge');
    if (roleEl) {
      roleEl.textContent = res.isOwner ? '👑 مالک (Admin)' : '👤 کاربر مجاز';
    }
    const sub = document.getElementById('date-subtitle');
    if (sub && res.dateContext) {
      sub.textContent = `${res.dateContext.persianFull} • ساعت ${res.dateContext.tehranTime}`;
    }
    render();
  } catch (err) {
    state.loading = false;
    const view = document.getElementById('main-view');
    if (view) {
      view.innerHTML = `<div class="card"><p class="empty-text">⚠️ ${escapeHtml(err.message)}</p></div>`;
    }
  }
}

function render() {
  const view = document.getElementById('main-view');
  if (!view || !state.data) return;

  if (state.activeTab === 'overview') {
    view.innerHTML = renderOverviewTab(state.data);
  } else if (state.activeTab === 'finance') {
    view.innerHTML = renderFinanceTab(state.data);
  } else if (state.activeTab === 'actions') {
    view.innerHTML = renderActionsTab(state.data);
  } else if (state.activeTab === 'knowledge') {
    view.innerHTML = renderKnowledgeTab(state.data);
  } else if (state.activeTab === 'settings') {
    view.innerHTML = renderAdminTab(state.data);
  }

  bindViewEvents();
}

// ==========================================
// Tab 1: Overview (پیشخوان)
// ==========================================

function renderOverviewTab(d) {
  const s = d.summary;
  const c = d.config || {};
  const needsKey = !c.hasGeminiKey && !c.hasOpenRouterKey;
  const activeActs = (d.actions || []).filter((a) => a.isCompleted === 0).slice(0, 5);
  const activeModelName =
    c.aiProvider === 'openrouter' ? c.openRouterModel : c.geminiModel;

  const totalFlow = (s.totalIncome || 0) + (s.totalExpenses || 0);
  const incPct = totalFlow > 0 ? Math.round((s.totalIncome / totalFlow) * 100) : 50;
  const expPct = 100 - incPct;

  return `
    ${
      state.unauthenticatedKeyboardLaunch
        ? `<div class="alert-banner">
            🔒 <b>ورود بدون توکن امنیتی تلگرام:</b><br/>
            لطفاً این پنجره را ببندید، در چت ربات <code>/app</code> بفرستید و از <b>دکمه شیشه‌ای داخل پیام</b> یا دکمه آبی <b>«📱 مغز دوم»</b> پایین چت وارد شوید.
          </div>`
        : ''
    }

    ${
      needsKey && !state.unauthenticatedKeyboardLaunch
        ? `<div class="alert-banner">
            🔑 <b>کلید هوش مصنوعی تنظیم نشده است!</b><br/>
            از تب <b>پنل ادمین</b> کلید رایگان Google Gemini یا OpenRouter خود را ثبت کنید.
          </div>`
        : ''
    }

    <!-- Luxury Hero Wealth Card -->
    <div class="hero-card">
      <div class="hero-top">
        <span class="hero-label">مجموع نقدینگی تمام بانک‌ها</span>
        <span class="ai-status-pill">🤖 ${escapeHtml(activeModelName)}</span>
      </div>
      <div class="hero-balance">${formatToman(s.totalBankBalance)} <small>تومان</small></div>

      <div class="cashflow-bar-wrap">
        <div class="cashflow-bar">
          <div class="cashflow-fill-inc" style="width: ${incPct}%"></div>
          <div class="cashflow-fill-exp" style="width: ${expPct}%"></div>
        </div>
      </div>

      <div class="hero-subgrid">
        <div>
          <div class="hero-mini-label">📥 کل ورودی‌ها (${toPersianDigits(incPct)}٪)</div>
          <div class="hero-mini-val">+${formatToman(s.totalIncome)}</div>
        </div>
        <div>
          <div class="hero-mini-label">📤 کل هزینه‌ها (${toPersianDigits(expPct)}٪)</div>
          <div class="hero-mini-val">-${formatToman(s.totalExpenses)}</div>
        </div>
      </div>
    </div>

    <!-- Quick Action Tiles -->
    <div class="action-bar">
      <button class="action-tile primary" id="qa-add-fin">➕ ثبت تراکنش مالی</button>
      <button class="action-tile" id="qa-add-act">⏰ ثبت یادآور جدید</button>
    </div>

    <!-- Live Weather & Iranian City Selector Widget -->
    ${renderWeatherWidget(d)}

    <div class="stats-grid">
      <div class="stat-box">
        <div class="stat-label">🟢 طلب‌های وصول‌نشده</div>
        <div class="stat-value pos">${formatToman(s.totalReceivables)} <small>تومان</small></div>
      </div>
      <div class="stat-box">
        <div class="stat-label">🔴 بدهی‌های پرداخت‌نشده</div>
        <div class="stat-value neg">${formatToman(s.totalDebts)} <small>تومان</small></div>
      </div>
    </div>

    <!-- Bank Wallet Cards -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">🏦 کارت‌ها و حساب‌های بانکی</div>
        <button class="btn btn-sm btn-outline" id="qa-add-bank">+ افزودن بانک</button>
      </div>
      ${
        (d.accounts || []).length === 0
          ? `<p class="empty-text">هنوز حسابی ثبت نشده است.</p>`
          : `<div class="bank-cards-grid">
              ${d.accounts
                .map((b) => {
                  const share =
                    s.totalBankBalance > 0
                      ? Math.max(0, Math.round((Number(b.balance) / s.totalBankBalance) * 100))
                      : 0;
                  return `
                  <div class="bank-wallet-card ${getBankThemeClass(b.name)}">
                    <div class="bank-card-top">
                      <span class="bank-card-title">بانک ${escapeHtml(b.name)}</span>
                      <div class="bank-card-actions">
                        <button class="bank-mini-btn" data-action="edit-bank" data-name="${escapeHtml(b.name)}" data-balance="${b.balance}" title="ویرایش موجودی">✏️</button>
                        <button class="bank-mini-btn" data-action="del-bank" data-id="${b.id}" title="حذف">✕</button>
                      </div>
                    </div>
                    <div>
                      <div class="bank-card-balance">${formatToman(b.balance)} <small>تومان</small></div>
                      <div class="bank-card-share">سهم از نقدینگی: ${toPersianDigits(share)}٪</div>
                    </div>
                  </div>`;
                })
                .join('')}
            </div>`
      }
    </div>

    <!-- Urgent Reminders -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">⏰ موعدها و کارهای پیش رو</div>
        <span class="badge">${toPersianDigits(s.activeActionsCount)} فعال</span>
      </div>
      <div class="item-list">
        ${
          activeActs.length === 0
            ? `<p class="empty-text">هیچ کار یا یادآور فعالی در صف نیست ✨</p>`
            : activeActs
                .map(
                  (a) => `
                  <div class="item-row">
                    <div class="item-main">
                      <div class="item-title">${escapeHtml(a.title)}</div>
                      <div class="item-meta">📅 ${escapeHtml(toPersianDigits(a.dueAt || 'به زودی'))}${a.recurrence ? ` • تکرار: ${escapeHtml(a.recurrence)}` : ''}</div>
                    </div>
                    <div class="item-actions">
                      <button class="btn btn-sm btn-success" data-action="toggle-act" data-id="${a.id}">✓ انجام</button>
                    </div>
                  </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;
}

function renderWeatherWidget(d) {
  const w = d.weather || {};
  const cities = d.iranCities || [
    'تهران', 'مشهد', 'اصفهان', 'شیراز', 'تبریز', 'کرج', 'اهواز', 'قم', 'رشت',
    'کرمانشاه', 'یزد', 'ارومیه', 'زاهدان', 'همدان', 'قزوین', 'ساری', 'بندرعباس',
    'کرمان', 'اردبیل', 'گرگان', 'سنندج', 'خرم‌آباد', 'بوشهر', 'زنجان', 'اراک',
    'ایلام', 'شهرکرد', 'بیرجند', 'بجنورد', 'سمنان', 'یاسوج', 'کیش', 'قشم', 'کاشان',
  ];
  const currentCity = w.city || d.config?.defaultCity || 'تهران';

  return `
    <div class="weather-card">
      <div class="weather-header">
        <div class="card-title">🌤 وضعیت زنده هواشناسی ایران</div>
        <select id="select-weather-city" class="weather-city-select">
          ${cities
            .map(
              (cName) =>
                `<option value="${escapeHtml(cName)}" ${cName === currentCity ? 'selected' : ''}>📍 ${escapeHtml(cName)}</option>`
            )
            .join('')}
        </select>
      </div>

      ${
        w.ok
          ? `
          <div class="weather-main-row">
            <div>
              <div class="weather-cond-text">${escapeHtml(w.icon || '🌤')} ${escapeHtml(w.condition || 'صاف')}</div>
              <div class="weather-feels">دمای محسوس: ${toPersianDigits(w.feelsLike)}°C • کمینه/بیشینه: ${toPersianDigits(w.todayMin)}° / ${toPersianDigits(w.todayMax)}°</div>
            </div>
            <div class="weather-temp-big">${toPersianDigits(w.temp)}°C</div>
          </div>

          <div class="weather-metrics-grid">
            <div>
              <div class="weather-metric-lbl">💧 رطوبت</div>
              <div class="weather-metric-val">${toPersianDigits(w.humidity)}٪</div>
            </div>
            <div>
              <div class="weather-metric-lbl">🌧 احتمال بارش</div>
              <div class="weather-metric-val">${toPersianDigits(w.rainProb)}٪</div>
            </div>
            <div>
              <div class="weather-metric-lbl">💨 سرعت باد</div>
              <div class="weather-metric-val">${toPersianDigits(w.windSpeed)} km/h</div>
            </div>
            <div>
              <div class="weather-metric-lbl">☀️ شاخص UV</div>
              <div class="weather-metric-val">${toPersianDigits(w.uvIndex || 0)}</div>
            </div>
          </div>

          ${
            Array.isArray(w.forecast) && w.forecast.length > 0
              ? `<div class="weather-forecast-row">
                  ${w.forecast
                    .map(
                      (f) => `
                      <div class="weather-day-pill">
                        <div class="weather-day-name">${escapeHtml(f.dayLabel)}</div>
                        <div class="weather-day-icon">${escapeHtml(f.icon)}</div>
                        <div class="weather-day-temps">${toPersianDigits(f.minTemp)}° / ${toPersianDigits(f.maxTemp)}°</div>
                      </div>`
                    )
                    .join('')}
                </div>`
              : ''
          }
          `
          : `<p class="empty-text">در حال دریافت اطلاعات هواشناسی ${escapeHtml(currentCity)}...</p>`
      }
    </div>
  `;
}

// ==========================================
// Tab 2: Finance & Banks (مالی و بانک)
// ==========================================

function renderFinanceTab(d) {
  const s = d.summary;
  const filteredFins = (d.financials || []).filter((f) => {
    if (state.finFilter === 'all') return true;
    return f.type === state.finFilter;
  });

  return `
    <div class="action-bar">
      <button class="action-tile primary" id="btn-modal-fin">➕ ثبت تراکنش / انتقال</button>
      <button class="action-tile" id="btn-modal-bank">🏦 تنظیم موجودی بانک</button>
    </div>

    <!-- Bank Cards -->
    <div class="bank-cards-grid">
      ${(d.accounts || [])
        .map((b) => {
          const share =
            s.totalBankBalance > 0
              ? Math.max(0, Math.round((Number(b.balance) / s.totalBankBalance) * 100))
              : 0;
          return `
          <div class="bank-wallet-card ${getBankThemeClass(b.name)}">
            <div class="bank-card-top">
              <span class="bank-card-title">بانک ${escapeHtml(b.name)}</span>
              <div class="bank-card-actions">
                <button class="bank-mini-btn" data-action="edit-bank" data-name="${escapeHtml(b.name)}" data-balance="${b.balance}">✏️</button>
                <button class="bank-mini-btn" data-action="del-bank" data-id="${b.id}">✕</button>
              </div>
            </div>
            <div>
              <div class="bank-card-balance">${formatToman(b.balance)} <small>تومان</small></div>
              <div class="bank-card-share">${toPersianDigits(share)}٪ از کل</div>
            </div>
          </div>`;
        })
        .join('')}
    </div>

    <!-- Filter Pills -->
    <div class="filter-pills">
      <button class="filter-pill ${state.finFilter === 'all' ? 'active' : ''}" data-fin-filter="all">همه (${toPersianDigits((d.financials || []).length)})</button>
      <button class="filter-pill ${state.finFilter === 'expense' ? 'active' : ''}" data-fin-filter="expense">📤 هزینه‌ها</button>
      <button class="filter-pill ${state.finFilter === 'income' ? 'active' : ''}" data-fin-filter="income">📥 ورودی‌ها</button>
      <button class="filter-pill ${state.finFilter === 'transfer' ? 'active' : ''}" data-fin-filter="transfer">🔄 انتقال‌ها</button>
      <button class="filter-pill ${state.finFilter === 'receivable' ? 'active' : ''}" data-fin-filter="receivable">🟢 طلب‌ها</button>
      <button class="filter-pill ${state.finFilter === 'debt' ? 'active' : ''}" data-fin-filter="debt">🔴 بدهی‌ها</button>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">🧾 دفتر کل تراکنش‌ها</div>
        <span class="badge">${toPersianDigits(filteredFins.length)} مورد</span>
      </div>
      <div class="item-list">
        ${
          filteredFins.length === 0
            ? `<p class="empty-text">هیچ تراکنشی در این فیلتر وجود ندارد.</p>`
            : filteredFins
                .map((f) => {
                  const icon =
                    f.type === 'transfer'
                      ? '🔄'
                      : f.type === 'income'
                      ? '📥'
                      : f.type === 'receivable'
                      ? '🟢'
                      : f.type === 'debt'
                      ? '🔴'
                      : '📤';
                  const isDebtOrRec = f.type === 'debt' || f.type === 'receivable';
                  const badgeCls =
                    f.type === 'income' || f.type === 'receivable'
                      ? 'pos'
                      : f.type === 'expense' || f.type === 'debt'
                      ? 'neg'
                      : '';
                  return `
                    <div class="item-row">
                      <div class="item-main">
                        <div class="item-title">
                          <span>${icon} ${escapeHtml(f.title)}</span>
                          <span class="badge ${badgeCls}">${formatToman(f.amount)} تومان</span>
                        </div>
                        <div class="item-meta">
                          ${f.accountName ? `🏦 ${escapeHtml(f.accountName)} ` : ''}
                          ${f.toAccountName ? `⬅️ ${escapeHtml(f.toAccountName)} ` : ''}
                          ${f.personName ? `• 👤 ${escapeHtml(f.personName)} ` : ''}
                          • ${f.status === 'pending' ? '⏳ در انتظار تسویه' : '✅ نهایی'}
                        </div>
                      </div>
                      <div class="item-actions">
                        ${
                          isDebtOrRec
                            ? `<button class="btn btn-sm btn-success" data-action="settle-fin" data-id="${f.id}">${f.status === 'pending' ? 'تسویه' : 'بازگشت'}</button>`
                            : ''
                        }
                        <button class="btn btn-sm btn-outline" data-action="edit-fin" data-id="${f.id}">✏️</button>
                        <button class="btn btn-sm btn-danger" data-action="del-fin" data-id="${f.id}">✕</button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

// ==========================================
// Tab 3: Tasks & Reminders (کارها و تقویم)
// ==========================================

function renderActionsTab(d) {
  const allActs = d.actions || [];
  const filteredActs = allActs.filter((a) => {
    if (state.actFilter === 'active') return a.isCompleted === 0;
    if (state.actFilter === 'completed') return a.isCompleted === 1;
    return true;
  });

  return `
    <div class="action-bar">
      <button class="action-tile primary" id="btn-modal-act">➕ ثبت یادآور یا کار جدید</button>
      <button class="action-tile" id="btn-clear-done-acts">🧹 پاکسازی انجام‌شده‌ها</button>
    </div>

    <div class="filter-pills">
      <button class="filter-pill ${state.actFilter === 'active' ? 'active' : ''}" data-act-filter="active">⏳ در صف انجام (${toPersianDigits(d.summary.activeActionsCount)})</button>
      <button class="filter-pill ${state.actFilter === 'completed' ? 'active' : ''}" data-act-filter="completed">✅ انجام‌شده (${toPersianDigits(d.summary.completedActionsCount || 0)})</button>
      <button class="filter-pill ${state.actFilter === 'all' ? 'active' : ''}" data-act-filter="all">📋 همه (${toPersianDigits(allActs.length)})</button>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">⏰ لیست موعدها و یادآورها</div>
        <span class="badge">${toPersianDigits(filteredActs.length)} مورد</span>
      </div>
      <div class="item-list">
        ${
          filteredActs.length === 0
            ? `<p class="empty-text">هیچ موردی در این بخش وجود ندارد ✨</p>`
            : filteredActs
                .map(
                  (a) => `
                  <div class="item-row">
                    <div class="item-main">
                      <div class="item-title">
                        <span>${a.isCompleted ? '✅' : '⏳'} ${escapeHtml(a.title)}</span>
                        ${a.recurrence ? `<span class="badge">تکرار: ${escapeHtml(a.recurrence)}</span>` : ''}
                      </div>
                      <div class="item-meta">📅 ${escapeHtml(toPersianDigits(a.dueAt || 'نامشخص'))}${a.notes ? ` • 📝 ${escapeHtml(a.notes)}` : ''}</div>
                    </div>
                    <div class="item-actions">
                      <button class="btn btn-sm btn-success" data-action="toggle-act" data-id="${a.id}">${a.isCompleted ? '↩️' : '✓'}</button>
                      <button class="btn btn-sm btn-outline" data-action="edit-act" data-id="${a.id}">✏️</button>
                      <button class="btn btn-sm btn-danger" data-action="del-act" data-id="${a.id}">✕</button>
                    </div>
                  </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;
}

// ==========================================
// Tab 4: Knowledge Graph & Memory (گراف و حافظه)
// ==========================================

function renderKnowledgeTab(d) {
  const q = state.searchQuery.trim().toLowerCase();
  const ents = (d.entities || []).filter(
    (e) => !q || `${e.name} ${e.role || ''} ${e.traits || ''} ${e.summary || ''}`.toLowerCase().includes(q)
  );
  const rels = d.relations || [];
  const notes = (d.notes || []).filter(
    (n) => !q || `${n.title} ${n.content} ${n.topicKey || ''}`.toLowerCase().includes(q)
  );
  const prof = (d.profile || []).filter(
    (p) => !q || `${p.fact} ${p.topicKey || ''}`.toLowerCase().includes(q)
  );

  return `
    <div class="card" style="padding: 11px 13px;">
      <input type="text" id="input-search-kn" placeholder="🔍 جستجوی زنده در اشخاص، گراف روابط، یادداشت‌ها و فکت‌ها..." value="${escapeHtml(state.searchQuery)}" />
    </div>

    <!-- Sub-Navigation Pills -->
    <div class="filter-pills">
      <button class="filter-pill ${state.knSubTab === 'people' ? 'active' : ''}" data-kn-tab="people">👥 اشخاص و گراف (${toPersianDigits(ents.length)})</button>
      <button class="filter-pill ${state.knSubTab === 'notes' ? 'active' : ''}" data-kn-tab="notes">🗂 یادداشت‌های هوشمند (${toPersianDigits(notes.length)})</button>
      <button class="filter-pill ${state.knSubTab === 'profile' ? 'active' : ''}" data-kn-tab="profile">🧠 شناخت از من (${toPersianDigits(prof.length)})</button>
    </div>

    ${
      state.knSubTab === 'people'
        ? `
        <button class="action-tile primary" id="btn-modal-entity" style="width:100%;">➕ افزودن شخص یا رابطه جدید به گراف</button>

        ${
          rels.length > 0
            ? `<div class="card">
                <div class="card-header">
                  <div class="card-title">🕸️ یال‌های گراف ارتباطی</div>
                  <span class="badge">${toPersianDigits(rels.length)} رابطه</span>
                </div>
                <div class="item-list">
                  ${rels
                    .map(
                      (r) => `
                      <div class="item-row" style="padding: 9px 12px;">
                        <div class="item-main">
                          <div class="item-title">
                            <span>👤 ${escapeHtml(r.sourceName)}</span>
                            <span class="badge">${escapeHtml(r.relation)}</span>
                            <span>⬅️ ${escapeHtml(r.targetName)}</span>
                          </div>
                        </div>
                        <button class="btn btn-sm btn-danger" data-action="del-rel" data-id="${r.id}">✕</button>
                      </div>`
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }

        <div class="card">
          <div class="card-header">
            <div class="card-title">👥 پرونده اشخاص و شرکت‌ها</div>
          </div>
          <div class="item-list">
            ${
              ents.length === 0
                ? `<p class="empty-text">هنوز شخصی ثبت نشده است.</p>`
                : ents
                    .map(
                      (e) => `
                      <div class="item-row">
                        <div class="item-main">
                          <div class="item-title">
                            <span>👤 ${escapeHtml(e.name)}</span>
                            ${e.role ? `<span class="badge">${escapeHtml(e.role)}</span>` : ''}
                          </div>
                          <div class="item-meta">
                            ${escapeHtml(e.traits || e.summary || 'بدون توضیحات تکمیلی')}
                          </div>
                        </div>
                        <div class="item-actions">
                          <button class="btn btn-sm btn-outline" data-action="edit-ent" data-id="${e.id}">✏️</button>
                          <button class="btn btn-sm btn-danger" data-action="del-ent" data-id="${e.id}">✕</button>
                        </div>
                      </div>`
                    )
                    .join('')
            }
          </div>
        </div>`
        : state.knSubTab === 'notes'
        ? `
        <button class="action-tile primary" id="btn-modal-note" style="width:100%;">➕ ثبت یادداشت هوشمند (با کلید جایگزینی خودکار)</button>
        <div class="card">
          <div class="card-header">
            <div class="card-title">🗂 یادداشت‌ها و مکان اشیاء</div>
            <span class="badge">${toPersianDigits(d.summary.supersededNotesCount || 0)} نسخه قدیمی بایگانی‌شده</span>
          </div>
          <div class="item-list">
            ${
              notes.length === 0
                ? `<p class="empty-text">یادداشتی یافت نشد.</p>`
                : notes
                    .map(
                      (n) => `
                      <div class="item-row">
                        <div class="item-main">
                          <div class="item-title">
                            <span>📝 ${escapeHtml(n.title)}</span>
                            ${n.topicKey ? `<span class="badge pos">${escapeHtml(n.topicKey)}</span>` : ''}
                          </div>
                          <div class="item-meta">${escapeHtml(n.content)}</div>
                        </div>
                        <div class="item-actions">
                          <button class="btn btn-sm btn-outline" data-action="edit-note" data-id="${n.id}">✏️</button>
                          <button class="btn btn-sm btn-danger" data-action="del-note" data-id="${n.id}">✕</button>
                        </div>
                      </div>`
                    )
                    .join('')
            }
          </div>
        </div>`
        : `
        <button class="action-tile primary" id="btn-modal-fact" style="width:100%;">➕ افزودن ویژگی یا ترجیح شخصی جدید</button>
        <div class="card">
          <div class="card-header">
            <div class="card-title">🧠 شناخت بلندمدت مغز دوم از شما</div>
          </div>
          <div class="item-list">
            ${
              prof.length === 0
                ? `<p class="empty-text">هنوز فکت شخصی درباره شما ثبت نشده است.</p>`
                : prof
                    .map(
                      (p) => `
                      <div class="item-row">
                        <div class="item-main">
                          <div class="item-title">
                            <span>✨ ${escapeHtml(p.fact)}</span>
                            ${p.topicKey ? `<span class="badge">${escapeHtml(p.topicKey)}</span>` : ''}
                          </div>
                        </div>
                        <button class="btn btn-sm btn-danger" data-action="del-fact" data-id="${p.id}">✕</button>
                      </div>`
                    )
                    .join('')
            }
          </div>
        </div>`
    }
  `;
}

// ==========================================
// Tab 5: Admin Control Center (پنل مدیریت ادمین)
// ==========================================

function renderAdminTab(d) {
  const c = d.config || {};
  const s = d.summary || {};
  const allowedList = c.allowedUsersList || [];

  const estimatedUsd =
    (s.totalPromptTokens || 0) * 0.0000001 + (s.totalCompletionTokens || 0) * 0.0000004;
  const estimatedTomans = Math.round(estimatedUsd * 160000);

  const presetModels = [
    { id: 'gemini-3-flash-preview', provider: 'gemini', name: '🚀 Gemini 3 Flash', sub: 'هوشمند، ویس و تصویر' },
    { id: 'gemini-3.5-flash-lite', provider: 'gemini', name: '⚡ Gemini 3.5 Lite', sub: 'فوق‌سریع و کم‌مصرف' },
    { id: 'deepseek/deepseek-chat', provider: 'openrouter', name: '🧠 DeepSeek V3 (Jev)', sub: 'استدلال قوی روی OpenRouter' },
    { id: 'anthropic/claude-3.5-sonnet', provider: 'openrouter', name: '🎭 Claude 3.5 Sonnet', sub: 'دقت عالی روی OpenRouter' },
  ];

  const currentActiveModel =
    c.aiProvider === 'openrouter' ? c.openRouterModel : c.geminiModel;

  return `
    <!-- Section 1: Multi-User & Access Control -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">👥 مدیریت کاربران و سطح دسترسی (Access Control)</div>
        <span class="badge pos">Stealth Mode فعال</span>
      </div>

      <div class="item-row" style="margin-bottom: 10px; border-color: rgba(245, 158, 11, 0.35);">
        <div class="item-main">
          <div class="item-title">👑 مالک اصلی ربات (Owner)</div>
          <div class="item-meta">شناسه تلگرام: <code>${escapeHtml(c.ownerId || String(d.userId))}</code> (شما)</div>
        </div>
        <button class="btn btn-sm btn-outline" id="btn-transfer-owner">انتقال مالکیت</button>
      </div>

      <div class="field-label" style="margin-bottom: 8px;">کاربران مجاز اضافه‌شده (هر کاربر دیتابیس کاملاً ایزوله دارد):</div>
      <div class="item-list" style="margin-bottom: 12px;">
        ${
          allowedList.length === 0
            ? `<p class="empty-text" style="padding: 8px 0;">هیچ کاربر دیگری اجازه دسترسی ندارد (ربات ۱۰۰٪ خصوصی برای شماست).</p>`
            : allowedList
                .map(
                  (u) => `
                  <div class="item-row">
                    <div class="item-main">
                      <div class="item-title">👤 کاربر مجاز: <code>${escapeHtml(u.userId)}</code></div>
                      <div class="item-meta">
                        📊 دیتای مستقل: ${toPersianDigits(u.financialsCount)} تراکنش • ${toPersianDigits(u.actionsCount)} یادآور • ${toPersianDigits(u.notesCount)} یادداشت
                      </div>
                    </div>
                    <button class="btn btn-sm btn-danger" data-action="remove-user" data-uid="${escapeHtml(u.userId)}">لغو دسترسی</button>
                  </div>`
                )
                .join('')
        }
      </div>

      <form id="form-add-user" class="form-row">
        <input type="number" name="targetUserId" placeholder="شناسه عددی تلگرام کاربر جدید (مثلاً 123456789)" required />
        <button type="submit" class="btn">➕ افزودن کاربر مجاز</button>
      </form>
    </div>

    <!-- Section 2: AI Engine, Provider & Model Selector -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">🤖 موتور هوش مصنوعی، کلیدها و مدل فعال</div>
        <span class="badge">${c.aiProvider === 'openrouter' ? '🌐 OpenRouter' : '✨ Gemini'}</span>
      </div>

      <div class="field-label" style="margin-bottom: 8px;">انتخاب سریع مدل فعال:</div>
      <div class="model-grid">
        ${presetModels
          .map(
            (m) => `
            <button type="button" class="model-card ${currentActiveModel === m.id && c.aiProvider === m.provider ? 'active' : ''}" data-select-provider="${m.provider}" data-select-model="${m.id}">
              <div class="model-card-name">${m.name}</div>
              <div class="model-card-sub">${m.sub}</div>
            </button>`
          )
          .join('')}
      </div>

      <form id="form-save-settings" class="form-grid">
        <div class="form-row">
          <div>
            <div class="field-label" style="margin-bottom:4px;">سرویس‌دهنده فعال</div>
            <select name="aiProvider">
              <option value="gemini" ${c.aiProvider === 'gemini' ? 'selected' : ''}>✨ Google Gemini</option>
              <option value="openrouter" ${c.aiProvider === 'openrouter' ? 'selected' : ''}>🌐 OpenRouter (Jev)</option>
            </select>
          </div>
          <div>
            <div class="field-label" style="margin-bottom:4px;">مدل سفارشی OpenRouter</div>
            <input type="text" name="openRouterModel" value="${escapeHtml(c.openRouterModel || 'deepseek/deepseek-chat')}" />
          </div>
        </div>

        <input type="password" name="geminiKey" placeholder="کلید Google Gemini (${c.hasGeminiKey ? `🟢 فعال: ${c.maskedGeminiKey}` : '🔴 ثبت نشده - AIzaSy...'})" />
        <input type="password" name="openRouterKey" placeholder="کلید OpenRouter (${c.hasOpenRouterKey ? `🟢 فعال: ${c.maskedOpenRouterKey}` : '🔴 ثبت نشده - sk-or-v1-...'})" />

        <div class="form-row">
          <div>
            <div class="field-label" style="margin-bottom:4px;">شهر پیش‌فرض آب‌وهوا</div>
            <input type="text" name="defaultCity" value="${escapeHtml(c.defaultCity || 'تهران')}" />
          </div>
          <div>
            <div class="field-label" style="margin-bottom:4px;">ساعت بریفینگ صبحگاهی (۰-۲۳)</div>
            <input type="number" name="briefingHour" min="0" max="23" value="${escapeHtml(c.briefingHour || '8')}" />
          </div>
        </div>

        <button type="submit" class="btn">💾 ذخیره تنظیمات هوش مصنوعی و بریفینگ</button>
      </form>
    </div>

    <!-- Section 3: Token Analytics & System Maintenance Tools -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">📊 آمار مصرف توکن و نگهداری دیتابیس</div>
        <span class="badge">${toPersianDigits(s.totalRequests || 0)} درخواست</span>
      </div>

      <div class="stats-grid" style="margin-bottom: 12px;">
        <div class="stat-box">
          <div class="stat-label">مجموع کل توکن‌ها</div>
          <div class="stat-value">${formatToman(s.totalTokens || 0)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">هزینه تخمینی کل</div>
          <div class="stat-value pos">~ ${formatToman(estimatedTomans)} <small>تومان</small></div>
        </div>
      </div>

      <div class="form-row" style="margin-bottom: 8px;">
        <button id="btn-run-jev" class="btn btn-outline">🧬 تثبیت حافظه Jev</button>
        <button id="btn-clear-chat" class="btn btn-outline">🧹 پاکسازی چت موقت (${toPersianDigits(s.conversationsCount || 0)})</button>
      </div>
      <button id="btn-reset-tokens" class="btn btn-sm btn-danger" style="width:100%;">ریست شمارنده مصرف توکن</button>
    </div>

    <!-- Section 4: Backup & Zero-Error Restore -->
    <div class="card">
      <div class="card-header">
        <div class="card-title">📦 پشتیبان‌گیری و بازیابی ضدخطا (Backup & Restore)</div>
      </div>
      <div class="form-grid">
        <div class="form-row">
          <button id="btn-export-json" class="btn btn-outline">📥 دانلود بکاپ JSON</button>
          <button id="btn-export-csv" class="btn btn-outline">📊 خروجی اکسل مالی (CSV)</button>
        </div>
        <label class="btn" style="text-align:center; display:block; cursor:pointer;">
          📤 بازیابی هوشمند از فایل بکاپ (Restore JSON)
          <input type="file" id="input-restore-json" accept=".json,application/json" style="display:none;" />
        </label>
      </div>
    </div>
  `;
}

// ==========================================
// Modal Openers for Add & Edit
// ==========================================

function openAddFinModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(
    isEdit ? `✏️ ویرایش تراکنش #${existing.id}` : '➕ ثبت تراکنش یا انتقال بانکی',
    `<form class="form-grid">
      ${
        !isEdit
          ? `<select name="type" required>
              <option value="expense">📤 خرج و هزینه</option>
              <option value="income">📥 درآمد و واریزی</option>
              <option value="transfer">🔄 انتقال بین‌بانکی</option>
              <option value="receivable">🟢 طلب من (قرض دادم)</option>
              <option value="debt">🔴 بدهی من (قرض گرفتم)</option>
            </select>`
          : ''
      }
      <input type="text" name="title" placeholder="شرح تراکنش" value="${escapeHtml(existing?.title || '')}" required />
      <input type="number" name="amount" placeholder="مبلغ (تومان)" value="${existing?.amount || ''}" required />
      <div class="form-row">
        <input type="text" name="accountName" placeholder="نام بانک (مثلاً سامان)" value="${escapeHtml(existing?.accountName || '')}" />
        <input type="text" name="personName" placeholder="شخص یا بانک مقصد" value="${escapeHtml(existing?.personName || existing?.toAccountName || '')}" />
      </div>
      <button type="submit" class="btn">${isEdit ? 'ذخیره تغییرات و اصلاح بانک' : 'ثبت در دفتر کل مالی'}</button>
    </form>`,
    async (fd) => {
      if (isEdit) {
        await callBackend({
          action: 'edit_financial',
          id: existing.id,
          title: fd.get('title'),
          amount: Number(fd.get('amount')),
          accountName: fd.get('accountName'),
          personName: fd.get('personName'),
        });
        showToast('✅ تراکنش و موجودی بانک اصلاح شد');
      } else {
        const type = fd.get('type');
        await callBackend({
          action: 'add_financial',
          type,
          amount: Number(fd.get('amount')),
          title: fd.get('title'),
          accountName: fd.get('accountName'),
          toAccountName: type === 'transfer' ? fd.get('personName') : null,
          personName: type !== 'transfer' ? fd.get('personName') : null,
        });
        showToast('✅ تراکنش مالی ثبت شد');
      }
      await loadOverview();
    }
  );
}

function openBankModal(bankName = '', balance = '') {
  openModal(
    bankName ? `🏦 ویرایش موجودی بانک ${bankName}` : '🏦 افزودن یا تنظیم موجودی بانک',
    `<form class="form-grid">
      <input type="text" name="name" placeholder="نام بانک (سامان، بلو، ملت...)" value="${escapeHtml(bankName)}" required />
      <input type="number" name="balance" placeholder="موجودی کل فعلی (تومان)" value="${balance}" required />
      <button type="submit" class="btn">ذخیره موجودی بانک</button>
    </form>`,
    async (fd) => {
      await callBackend({
        action: 'upsert_account',
        name: fd.get('name'),
        balance: Number(fd.get('balance')),
      });
      showToast('✅ موجودی بانک بروزرسانی شد');
      await loadOverview();
    }
  );
}

function openActionModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(
    isEdit ? `✏️ ویرایش یادآور #${existing.id}` : '⏰ ثبت یادآور یا کار جدید',
    `<form class="form-grid">
      <input type="text" name="title" placeholder="عنوان کار یا یادآوری" value="${escapeHtml(existing?.title || '')}" required />
      <div class="form-row">
        <input type="text" name="jalaliDate" placeholder="تاریخ شمسی (۱۴۰۵/۰۹/۰۵)" value="${escapeHtml(existing?.dueAt || '')}" />
        <input type="text" name="timeStr" placeholder="ساعت (مثلاً ۱۰:۳۰)" />
      </div>
      <select name="recurrence">
        <option value="">بدون تکرار (یک‌بار)</option>
        <option value="daily">تکرار روزانه</option>
        <option value="weekly">تکرار هفتگی</option>
        <option value="monthly">تکرار ماهانه (اقساط)</option>
      </select>
      <input type="text" name="notes" placeholder="توضیحات تکمیلی" value="${escapeHtml(existing?.notes || '')}" />
      <button type="submit" class="btn">${isEdit ? 'ذخیره تغییرات' : 'ثبت یادآور'}</button>
    </form>`,
    async (fd) => {
      if (isEdit) {
        await callBackend({
          action: 'edit_action',
          id: existing.id,
          title: fd.get('title'),
          dueAt: fd.get('jalaliDate'),
          timeStr: fd.get('timeStr'),
          notes: fd.get('notes'),
        });
        showToast('✅ یادآور ویرایش شد');
      } else {
        await callBackend({
          action: 'add_action',
          title: fd.get('title'),
          jalaliDate: fd.get('jalaliDate'),
          timeStr: fd.get('timeStr'),
          recurrence: fd.get('recurrence') || null,
          notes: fd.get('notes'),
        });
        showToast('✅ یادآور ثبت شد');
      }
      await loadOverview();
    }
  );
}

function openEntityModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(
    isEdit ? `✏️ ویرایش پرونده ${existing.name}` : '👤 افزودن شخص یا رابطه به گراف',
    `<form class="form-grid">
      <div class="form-row">
        <input type="text" name="name" placeholder="نام شخص یا شرکت" value="${escapeHtml(existing?.name || '')}" required />
        <input type="text" name="role" placeholder="نسبت/نقش (مثلاً دخترخاله)" value="${escapeHtml(existing?.role || '')}" required />
      </div>
      ${
        !isEdit
          ? `<input type="text" name="relationTarget" placeholder="مرتبط با چه کسی؟ (پیش‌فرض: من)" />`
          : ''
      }
      <input type="text" name="traits" placeholder="ویژگی‌ها، شماره یا نکات مهم" value="${escapeHtml(existing?.traits || '')}" />
      <button type="submit" class="btn">ذخیره در گراف اشخاص</button>
    </form>`,
    async (fd) => {
      if (isEdit) {
        await callBackend({
          action: 'edit_entity',
          id: existing.id,
          name: fd.get('name'),
          role: fd.get('role'),
          traits: fd.get('traits'),
        });
      } else {
        await callBackend({
          action: 'add_entity',
          name: fd.get('name'),
          role: fd.get('role'),
          relationTarget: fd.get('relationTarget') || 'من',
          traits: fd.get('traits'),
        });
      }
      showToast('✅ پرونده شخص ذخیره شد');
      await loadOverview();
    }
  );
}

function openNoteModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(
    isEdit ? `✏️ ویرایش یادداشت (${existing.title})` : '📝 ثبت یادداشت هوشمند',
    `<form class="form-grid">
      <input type="text" name="title" placeholder="عنوان (مثلاً مکان پاسپورت)" value="${escapeHtml(existing?.title || '')}" required />
      <input type="text" name="topicKey" placeholder="کلید موضوع برای جایگزینی خودکار (مثلاً وضعیت_پاسپورت)" value="${escapeHtml(existing?.topicKey || '')}" />
      <textarea name="content" rows="3" placeholder="متن کامل یادداشت..." required>${escapeHtml(existing?.content || '')}</textarea>
      <button type="submit" class="btn">ذخیره در بایگانی هوشمند</button>
    </form>`,
    async (fd) => {
      if (isEdit) {
        await callBackend({
          action: 'edit_note',
          id: existing.id,
          title: fd.get('title'),
          topicKey: fd.get('topicKey'),
          content: fd.get('content'),
        });
      } else {
        await callBackend({
          action: 'add_note',
          title: fd.get('title'),
          topicKey: fd.get('topicKey'),
          content: fd.get('content'),
        });
      }
      showToast('✅ یادداشت ذخیره شد');
      await loadOverview();
    }
  );
}

// ==========================================
// Event Bindings
// ==========================================

function bindViewEvents() {
  // Live Weather City Selector
  const weatherSelect = document.getElementById('select-weather-city');
  if (weatherSelect) {
    weatherSelect.addEventListener('change', async (e) => {
      const selectedCity = e.target.value;
      showToast(`🌤 در حال دریافت آب‌وهوای ${selectedCity}...`);
      try {
        const res = await callBackend({
          action: 'change_weather_city',
          city: selectedCity,
        });
        if (res?.weather && state.data) {
          state.data.weather = res.weather;
          if (state.data.config) state.data.config.defaultCity = selectedCity;
          render();
          showToast(`✅ آب‌وهوای ${selectedCity} بروزرسانی شد`);
        } else {
          await loadOverview();
        }
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    });
  }

  // Quick Actions & Modal Triggers
  document.getElementById('qa-add-fin')?.addEventListener('click', () => openAddFinModal());
  document.getElementById('btn-modal-fin')?.addEventListener('click', () => openAddFinModal());
  document.getElementById('qa-add-bank')?.addEventListener('click', () => openBankModal());
  document.getElementById('btn-modal-bank')?.addEventListener('click', () => openBankModal());
  document.getElementById('qa-add-act')?.addEventListener('click', () => openActionModal());
  document.getElementById('btn-modal-act')?.addEventListener('click', () => openActionModal());
  document.getElementById('btn-modal-entity')?.addEventListener('click', () => openEntityModal());
  document.getElementById('btn-modal-note')?.addEventListener('click', () => openNoteModal());

  document.getElementById('btn-modal-fact')?.addEventListener('click', () => {
    openModal(
      '🧠 افزودن ویژگی یا ترجیح شخصی',
      `<form class="form-grid">
        <input type="text" name="topicKey" placeholder="موضوع (مثلاً شغل، قهوه، ورزش)" />
        <input type="text" name="fact" placeholder="توضیح (مثلاً علاقه به قهوه اسپرسو تلخ)" required />
        <button type="submit" class="btn">ذخیره در پروفایل من</button>
      </form>`,
      async (fd) => {
        await callBackend({
          action: 'add_profile_fact',
          topicKey: fd.get('topicKey'),
          fact: fd.get('fact'),
        });
        showToast('✅ در شناخت ربات ذخیره شد');
        await loadOverview();
      }
    );
  });

  // Filter Pills
  document.querySelectorAll('[data-fin-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.finFilter = btn.dataset.finFilter;
      render();
    });
  });

  document.querySelectorAll('[data-act-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.actFilter = btn.dataset.actFilter;
      render();
    });
  });

  document.querySelectorAll('[data-kn-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.knSubTab = btn.dataset.knTab;
      render();
    });
  });

  // Bank Card Edit & Delete
  document.querySelectorAll('[data-action="edit-bank"]').forEach((btn) => {
    btn.addEventListener('click', () => openBankModal(btn.dataset.name, btn.dataset.balance));
  });

  document.querySelectorAll('[data-action="del-bank"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'delete_account', id: btn.dataset.id });
      showToast('حساب بانکی حذف شد');
      await loadOverview();
    });
  });

  // Item Actions
  document.querySelectorAll('[data-action="toggle-act"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'toggle_action', id: btn.dataset.id });
      showToast('وضعیت کار بروزرسانی شد');
      await loadOverview();
    });
  });

  document.querySelectorAll('[data-action="del-act"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'delete_action', id: btn.dataset.id });
      showToast('یادآور حذف شد');
      await loadOverview();
    });
  });

  document.getElementById('btn-clear-done-acts')?.addEventListener('click', async () => {
    await callBackend({ action: 'clear_completed_actions' });
    showToast('🧹 کارهای انجام‌شده پاکسازی شدند');
    await loadOverview();
  });

  document.querySelectorAll('[data-action="settle-fin"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'settle_financial', id: btn.dataset.id });
      showToast('وضعیت تسویه تغییر کرد');
      await loadOverview();
    });
  });

  document.querySelectorAll('[data-action="del-fin"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'delete_financial', id: btn.dataset.id });
      showToast('تراکنش حذف و موجودی بانک اصلاح شد');
      await loadOverview();
    });
  });

  document.querySelectorAll('[data-action="del-ent"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'delete_entity', id: btn.dataset.id });
      showToast('پرونده شخص حذف شد');
      await loadOverview();
    });
  });

  document.querySelectorAll('[data-action="del-rel"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'delete_relation', id: btn.dataset.id });
      showToast('رابطه از گراف حذف شد');
      await loadOverview();
    });
  });

  document.querySelectorAll('[data-action="del-note"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'delete_note', id: btn.dataset.id });
      showToast('یادداشت حذف شد');
      await loadOverview();
    });
  });

  document.querySelectorAll('[data-action="del-fact"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({ action: 'delete_profile_fact', id: btn.dataset.id });
      showToast('فکت شخصی حذف شد');
      await loadOverview();
    });
  });

  // Glass Bottom-Sheet Edit Triggers
  document.querySelectorAll('[data-action="edit-fin"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = (state.data?.financials || []).find((f) => f.id === Number(btn.dataset.id));
      if (item) openAddFinModal(item);
    });
  });

  document.querySelectorAll('[data-action="edit-act"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = (state.data?.actions || []).find((a) => a.id === Number(btn.dataset.id));
      if (item) openActionModal(item);
    });
  });

  document.querySelectorAll('[data-action="edit-ent"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = (state.data?.entities || []).find((e) => e.id === Number(btn.dataset.id));
      if (item) openEntityModal(item);
    });
  });

  document.querySelectorAll('[data-action="edit-note"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = (state.data?.notes || []).find((n) => n.id === Number(btn.dataset.id));
      if (item) openNoteModal(item);
    });
  });

  // Search Knowledge
  const searchInput = document.getElementById('input-search-kn');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      render();
      const el = document.getElementById('input-search-kn');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }

  // Admin Panel Controls
  const addUserForm = document.getElementById('form-add-user');
  if (addUserForm) {
    addUserForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(addUserForm);
      await callBackend({
        action: 'add_allowed_user',
        targetUserId: fd.get('targetUserId'),
      });
      showToast('✅ کاربر جدید به لیست مجاز افزوده شد');
      await loadOverview();
    });
  }

  document.querySelectorAll('[data-action="remove-user"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await callBackend({
        action: 'remove_allowed_user',
        targetUserId: btn.dataset.uid,
      });
      showToast('⛔ دسترسی کاربر لغو شد');
      await loadOverview();
    });
  });

  document.getElementById('btn-transfer-owner')?.addEventListener('click', () => {
    openModal(
      '👑 انتقال مالکیت ربات',
      `<form class="form-grid">
        <p class="item-meta">با انتقال مالکیت، کاربر جدید ادمین انحصاری ربات خواهد شد.</p>
        <input type="number" name="newOwnerId" placeholder="شناسه عددی تلگرام مالک جدید" required />
        <button type="submit" class="btn btn-danger">تایید و انتقال مالکیت</button>
      </form>`,
      async (fd) => {
        await callBackend({
          action: 'transfer_ownership',
          newOwnerId: fd.get('newOwnerId'),
        });
        showToast('👑 مالکیت ربات منتقل شد');
        await loadOverview();
      }
    );
  });

  document.querySelectorAll('[data-select-model]').forEach((card) => {
    card.addEventListener('click', async () => {
      const prov = card.dataset.selectProvider;
      const mod = card.dataset.selectModel;
      await callBackend({
        action: 'save_settings',
        aiProvider: prov,
        geminiModel: prov === 'gemini' ? mod : undefined,
        openRouterModel: prov === 'openrouter' ? mod : undefined,
      });
      showToast(`🤖 مدل فعال به ${mod} تغییر یافت`);
      await loadOverview();
    });
  });

  const settingsForm = document.getElementById('form-save-settings');
  if (settingsForm) {
    settingsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(settingsForm);
      await callBackend({
        action: 'save_settings',
        aiProvider: fd.get('aiProvider'),
        openRouterModel: fd.get('openRouterModel'),
        geminiKey: fd.get('geminiKey'),
        openRouterKey: fd.get('openRouterKey'),
        defaultCity: fd.get('defaultCity'),
        briefingHour: fd.get('briefingHour'),
      });
      showToast('✅ تنظیمات هوش مصنوعی و سیستم ذخیره شد');
      await loadOverview();
    });
  }

  document.getElementById('btn-run-jev')?.addEventListener('click', async () => {
    await callBackend({ action: 'run_jev_consolidation' });
    showToast('🧬 حافظه Jev و پرونده اشخاص یکپارچه‌سازی شد');
    await loadOverview();
  });

  document.getElementById('btn-clear-chat')?.addEventListener('click', async () => {
    await callBackend({ action: 'clear_chat_history' });
    showToast('🧹 تاریخچه گفتگوهای موقت پاکسازی شد');
    await loadOverview();
  });

  document.getElementById('btn-reset-tokens')?.addEventListener('click', async () => {
    await callBackend({ action: 'reset_token_stats' });
    showToast('📊 شمارنده مصرف توکن صفر شد');
    await loadOverview();
  });

  const btnJson = document.getElementById('btn-export-json');
  if (btnJson) {
    btnJson.addEventListener('click', async () => {
      const res = await callBackend({ action: 'export_backup' });
      const blob = new Blob([JSON.stringify(res.backup || state.data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `second-brain-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      showToast('📦 فایل بکاپ دانلود شد');
    });
  }

  const btnCsv = document.getElementById('btn-export-csv');
  if (btnCsv) {
    btnCsv.addEventListener('click', () => {
      const fins = state.data?.financials || [];
      const header = 'ID,Type,Title,Amount,Account,ToAccount,Person,Status\n';
      const rows = fins
        .map(
          (f) =>
            `${f.id},${f.type},"${(f.title || '').replace(/"/g, '""')}",${f.amount},"${f.accountName || ''}","${f.toAccountName || ''}","${f.personName || ''}",${f.status}`
        )
        .join('\n');
      const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `financials-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      showToast('📊 فایل اکسل تراکنش‌ها آماده شد');
    });
  }

  const restoreInput = document.getElementById('input-restore-json');
  if (restoreInput) {
    restoreInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = await callBackend({
          action: 'import_backup',
          backupData: text,
        });
        const c = res?.counts || {};
        showToast(
          `✅ بازیابی موفق: ${toPersianDigits(c.financials || 0)} تراکنش، ${toPersianDigits(c.notes || 0)} یادداشت، ${toPersianDigits(c.entities || 0)} شخص`
        );
        await loadOverview();
      } catch (err) {
        showToast(`⚠️ خطا در بازیابی: ${err.message}`);
      }
    });
  }
}

// Header Buttons & Bottom Navigation
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.activeTab = btn.dataset.tab;
    render();
  });
});

document.getElementById('btn-refresh')?.addEventListener('click', () => {
  loadOverview();
});

document.getElementById('btn-briefing')?.addEventListener('click', async () => {
  try {
    await callBackend({ action: 'send_briefing_now' });
    showToast('☀️ بریفینگ روزانه به چت تلگرام شما ارسال شد');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
});

loadOverview();
