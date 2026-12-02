(() => {
  'use strict';

  // ===========================================================================
  // Constants
  // ===========================================================================

  const STORE_KEY = 'finbalans-v2';
  const THEME_KEY = 'finapp-color-scheme';

  const CURRENCIES = { KZT: '₸', RUB: '₽', USD: '$', EUR: '€' };

  // Envelopes = where a day-to-day expense goes
  const ENV = {
    lunch: { label: 'Обед', icon: '🍽️', color: 'var(--c-lunch)' },
    transport: { label: 'Дорога', icon: '🚌', color: 'var(--c-transport)' },
    groceries: { label: 'Продукты', icon: '🛒', color: 'var(--c-groceries)' },
    planned: { label: 'Предвиденные', icon: '📋', color: 'var(--c-planned)' },
    unplanned: { label: 'Непредвиденные', icon: '⚡', color: 'var(--c-unplanned)' },
  };
  const ENV_ORDER = ['lunch', 'transport', 'groceries', 'planned', 'unplanned'];

  // ===========================================================================
  // Utils
  // ===========================================================================

  const $ = (sel, root = document) => root.querySelector(sel);
  const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = (v) => {
    const x = Number(String(v ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
    return Number.isFinite(x) && x >= 0 ? x : 0;
  };
  const sum = (arr, fn = (x) => x) => arr.reduce((a, x) => a + fn(x), 0);
  const pad2 = (x) => String(x).padStart(2, '0');
  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  const curMonth = () => todayISO().slice(0, 7);
  const shiftMonth = (mk, delta) => {
    const [y, m] = mk.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  };
  const daysInMonth = (mk) => {
    const [y, m] = mk.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  };
  const daysLeft = (mk) => {
    const cm = curMonth();
    if (mk < cm) return 0;
    if (mk > cm) return daysInMonth(mk);
    return daysInMonth(mk) - new Date().getDate() + 1;
  };
  const daysUntilPayday = (payday) => {
    const d = Math.round(Number(payday));
    if (!Number.isFinite(d) || d < 1 || d > 31) return null;
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const today = new Date(y, m, now.getDate());
    const dimCur = new Date(y, m + 1, 0).getDate();
    let target = new Date(y, m, Math.min(d, dimCur));
    if (target < today) {
      const dimNext = new Date(y, m + 2, 0).getDate();
      target = new Date(y, m + 1, Math.min(d, dimNext));
    }
    return Math.round((target - today) / 86400000);
  };
  const isoFromTs = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const monthLabel = (mk) => {
    const [y, m] = mk.split('-').map(Number);
    return cap(new Intl.DateTimeFormat('ru-RU', { month: 'long' }).format(new Date(y, m - 1, 1))) + ` ${y}`;
  };
  const monthNameShort = (mk) => {
    const [y, m] = mk.split('-').map(Number);
    return new Intl.DateTimeFormat('ru-RU', { month: 'long' }).format(new Date(y, m - 1, 1));
  };
  const parseISO = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const fmtDay = (iso) => {
    const t = todayISO();
    if (iso === t) return 'Сегодня';
    const y = new Date();
    y.setDate(y.getDate() - 1);
    if (iso === `${y.getFullYear()}-${pad2(y.getMonth() + 1)}-${pad2(y.getDate())}`) return 'Вчера';
    return cap(new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', weekday: 'short' }).format(parseISO(iso)));
  };
  const plural = (n, one, few, many) => {
    const a = Math.abs(Math.round(n)) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b === 1) return one;
    if (b >= 2 && b <= 4) return few;
    return many;
  };
  const money = (v) => {
    const r = Math.round(Number(v) || 0);
    return `${r < 0 ? '−' : ''}${new Intl.NumberFormat('ru-RU').format(Math.abs(r))} ${CURRENCIES[state.currency] || '₸'}`;
  };
  const moneyInput = (v) => (v ? String(Math.round(v * 100) / 100) : '');

  // ===========================================================================
  // State
  // ===========================================================================

  const blankState = () => ({
    version: 2,
    currency: 'KZT',
    onboarded: false,
    payday: null,
    account: { balance: null, updatedAt: null },
    templates: { housing: [], subs: [] },
    debts: [],
    months: {},
    tx: [],
  });

  const defaultLimits = () => ({
    lunchPerDay: 0,
    lunchDays: 22,
    transportPerDay: 0,
    transportDays: 22,
    groceries: 0,
    planned: 0,
    reservePct: 10,
  });

  let state = load();
  let viewMonth = curMonth();
  let screen = 'home';
  let txFilter = 'all';
  let txSearch = '';

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return blankState();
      const s = JSON.parse(raw);
      if (!s || s.version !== 2) return blankState();
      return {
        ...blankState(),
        ...s,
        account: { balance: null, updatedAt: null, ...(s.account || {}) },
        templates: { housing: [], subs: [], ...(s.templates || {}) },
      };
    } catch {
      return blankState();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      toast('Не удалось сохранить: память браузера переполнена');
    }
  }

  function adjustAccount(delta, monthKey = curMonth()) {
    if (state.account?.balance === null || state.account?.balance === undefined) return;
    if (!Number.isFinite(delta) || delta === 0 || monthKey !== curMonth()) return;
    state.account.balance = Math.round((Number(state.account.balance) + delta) * 100) / 100;
    state.account.updatedAt = Date.now();
  }

  function instancesFromTemplates() {
    return {
      housing: state.templates.housing.map((t) => ({
        id: uid(), tplId: t.id, name: t.name, amount: t.amount, dueDay: t.dueDay, paid: false,
      })),
      subs: state.templates.subs.map((t) => ({
        id: uid(), tplId: t.id, name: t.name, amount: t.amount, period: t.period, billingDay: t.billingDay, active: t.active,
      })),
    };
  }

  /** Returns the month record, auto-creating it from the previous month + templates.
   *  Returns null for months before tracking started. */
  function getMonth(mk, create = true) {
    if (state.months[mk]) return state.months[mk];
    if (!create) return null;
    const keys = Object.keys(state.months).sort();
    const earlier = keys.filter((k) => k < mk);
    if (keys.length && !earlier.length) return null;
    const prev = earlier.length ? state.months[earlier[earlier.length - 1]] : null;
    state.months[mk] = {
      salary: prev?.salary ?? 0,
      extra: 0,
      limits: { ...defaultLimits(), ...(prev?.limits || {}) },
      ...instancesFromTemplates(),
    };
    save();
    return state.months[mk];
  }

  function startTrackingAt(mk) {
    const keys = Object.keys(state.months).sort();
    const first = keys.length ? state.months[keys[0]] : null;
    state.months[mk] = {
      salary: first?.salary ?? 0,
      extra: 0,
      limits: { ...defaultLimits(), ...(first?.limits || {}) },
      ...instancesFromTemplates(),
    };
    save();
  }

  /** Changes made in the current or a future month also update the template and later months. */
  const affectsFuture = (mk) => mk >= curMonth();

  function upsertRecurring(kind, mk, instanceId, data) {
    const m = getMonth(mk);
    const list = m[kind];
    let inst = instanceId ? list.find((x) => x.id === instanceId) : null;

    if (inst) {
      Object.assign(inst, data);
    } else {
      inst = { id: uid(), tplId: null, ...data };
      list.push(inst);
    }

    if (affectsFuture(mk)) {
      const { paid, ...tplData } = data;
      let tpl = inst.tplId ? state.templates[kind].find((t) => t.id === inst.tplId) : null;
      if (tpl) {
        Object.assign(tpl, tplData);
      } else {
        tpl = { id: uid(), ...tplData };
        state.templates[kind].push(tpl);
        inst.tplId = tpl.id;
      }
      for (const [k, month] of Object.entries(state.months)) {
        if (k <= mk) continue;
        const other = month[kind].find((x) => x.tplId === tpl.id);
        if (other) Object.assign(other, tplData);
        else month[kind].push({ id: uid(), tplId: tpl.id, ...tplData, ...(kind === 'housing' ? { paid: false } : {}) });
      }
    }
  }

  function removeRecurring(kind, mk, instanceId) {
    const m = getMonth(mk);
    const inst = m[kind].find((x) => x.id === instanceId);
    if (!inst) return;
    m[kind] = m[kind].filter((x) => x.id !== instanceId);
    if (affectsFuture(mk) && inst.tplId) {
      state.templates[kind] = state.templates[kind].filter((t) => t.id !== inst.tplId);
      for (const [k, month] of Object.entries(state.months)) {
        if (k > mk) month[kind] = month[kind].filter((x) => x.tplId !== inst.tplId);
      }
    }
  }

  // ===========================================================================
  // Calculations
  // ===========================================================================

  const subMonthly = (s) => (s.period === 'yearly' ? num(s.amount) / 12 : num(s.amount));

  function debtInfo(d, mk) {
    const pays = state.tx.filter((t) => t.kind === 'debt' && t.debtId === d.id);
    const before = sum(pays.filter((t) => t.date.slice(0, 7) < mk), (t) => num(t.amount));
    const inMonth = sum(pays.filter((t) => t.date.slice(0, 7) === mk), (t) => num(t.amount));
    const total = num(d.total);
    const remBefore = Math.max(0, total - num(d.initialPaid) - before);
    const remAfter = Math.max(0, remBefore - inMonth);
    const active = mk >= d.startMonth || inMonth > 0;
    const scheduled = active ? Math.min(num(d.monthly), remBefore) : 0;
    return {
      total,
      paidTotal: total - remAfter,
      remBefore,
      remAfter,
      inMonth,
      active,
      planned: Math.max(scheduled, inMonth),
      due: Math.max(0, scheduled - inMonth),
      pct: total > 0 ? Math.round(((total - remAfter) / total) * 100) : 100,
      payments: pays.slice().sort((a, b) => b.date.localeCompare(a.date)),
    };
  }

  function calc(mk) {
    const m = getMonth(mk, false);
    if (!m) return null;
    const L = { ...defaultLimits(), ...m.limits };
    const income = num(m.salary) + num(m.extra);

    const housing = sum(m.housing, (h) => num(h.amount));
    const housingPaid = sum(m.housing.filter((h) => h.paid), (h) => num(h.amount));
    const activeSubs = m.subs.filter((s) => s.active);
    const subs = sum(activeSubs, subMonthly);

    const debts = state.debts.map((d) => ({ d, ...debtInfo(d, mk) }));
    const debtsPlanned = sum(debts, (x) => x.planned);
    const debtsPaid = sum(debts, (x) => x.inMonth);
    const debtsDue = sum(debts, (x) => x.due);
    const debtsRemaining = sum(debts, (x) => x.remAfter);

    const obligations = housing + subs + debtsPlanned;

    const monthTx = state.tx.filter((t) => t.kind === 'exp' && t.date.slice(0, 7) === mk);
    const plans = {
      lunch: num(L.lunchPerDay) * num(L.lunchDays),
      transport: num(L.transportPerDay) * num(L.transportDays),
      groceries: num(L.groceries),
      planned: num(L.planned),
      unplanned: Math.round((income * num(L.reservePct)) / 100),
    };
    const env = {};
    for (const k of ENV_ORDER) {
      const fact = sum(monthTx.filter((t) => t.env === k), (t) => num(t.amount));
      env[k] = { plan: plans[k], fact, eff: Math.max(plans[k], fact), left: plans[k] - fact };
    }

    const allocated = obligations + sum(ENV_ORDER, (k) => env[k].eff);
    const free = income - allocated;
    const dl = daysLeft(mk);

    return {
      m, L, income, housing, housingPaid, subs, activeSubs, debts, debtsPlanned, debtsPaid, debtsDue,
      debtsRemaining, obligations, env, allocated, free, daysLeft: dl,
      spentFact: sum(monthTx, (t) => num(t.amount)),
    };
  }

  // ===========================================================================
  // Rendering
  // ===========================================================================

  function render() {
    $('#month-title').textContent = monthLabel(viewMonth);
    const c = calc(viewMonth) ?? (getMonth(viewMonth) && calc(viewMonth));
    renderHome(c);
    renderTx(c);
    renderBills(c);
    renderDebts(c);
    updateThemeColor();
  }

  const notTracked = () => `
    <div class="empty">
      <div class="empty-icon" aria-hidden="true">📅</div>
      <p>За ${esc(monthNameShort(viewMonth))} данных нет — учёт начат позже.</p>
      <button type="button" class="btn btn-secondary" data-action="start-month">Начать учёт с этого месяца</button>
    </div>`;

  // ----- Home ---------------------------------------------------------------

  function renderHome(c) {
    const el = $('#screen-home');
    if (!c) {
      el.innerHTML = notTracked();
      return;
    }

    const cm = curMonth();
    let sub;
    if (c.income === 0) sub = 'Укажите зарплату, чтобы увидеть остаток';
    else if (c.free < 0) sub = `Расходы превышают доход на ${money(-c.free)}`;
    else if (viewMonth < cm) sub = 'Месяц завершён';
    else sub = `≈ ${money(c.free / Math.max(1, c.daysLeft))} в день · ${viewMonth === cm ? 'осталось ' : ''}${c.daysLeft} ${plural(c.daysLeft, 'день', 'дня', 'дней')}`;

    const segments = [
      { label: 'Квартира', v: c.housing, color: 'var(--c-housing)' },
      { label: 'Долги', v: c.debtsPlanned, color: 'var(--c-debt)' },
      { label: 'Подписки', v: c.subs, color: 'var(--c-subs)' },
      ...ENV_ORDER.map((k) => ({ label: k === 'unplanned' ? 'Резерв' : ENV[k].label, v: c.env[k].eff, color: ENV[k].color })),
      { label: 'Свободно', v: Math.max(0, c.free), color: 'var(--c-free)' },
    ].filter((s) => s.v > 0);
    const base = Math.max(c.income, c.allocated, 1);

    const upcoming = viewMonth === cm ? upcomingPayments(c) : [];
    const recent = state.tx
      .filter((t) => t.date.slice(0, 7) === viewMonth)
      .sort(txSort)
      .slice(0, 5);

    const dPay = daysUntilPayday(state.payday);
    let paydayBadge = '+ День ЗП';
    if (state.payday) {
      if (viewMonth === cm && dPay !== null) {
        if (dPay === 0) paydayBadge = '🎉 ЗП сегодня';
        else if (dPay === 1) paydayBadge = `ЗП завтра (${state.payday}-го)`;
        else paydayBadge = `ЗП ${state.payday}-го · через ${dPay} дн.`;
      } else {
        paydayBadge = `ЗП ${state.payday}-го`;
      }
    }

    const hasBalance = state.account?.balance !== null && state.account?.balance !== undefined;
    const bal = hasBalance ? Number(state.account.balance) : 0;
    const unpaidObl = Math.max(0, c.housing - c.housingPaid) + c.debtsDue;
    let accountSub = 'Карта и наличные · обновляется при тратах';
    let accountSubCls = '';
    if (hasBalance) {
      if (viewMonth === cm && unpaidObl > 0) {
        if (bal < unpaidObl) {
          accountSub = `Не хватает ${money(unpaidObl - bal)} на обязательные`;
          accountSubCls = 'neg';
        } else {
          accountSub = `После обязательных: ${money(bal - unpaidObl)}`;
        }
      } else if (viewMonth === cm && dPay && dPay > 0 && bal > 0) {
        accountSub = `≈ ${money(bal / dPay)} в день до зарплаты`;
      } else if (state.account.updatedAt) {
        accountSub = `Сверено: ${fmtDay(isoFromTs(state.account.updatedAt)).toLowerCase()}`;
      }
    }

    el.innerHTML = `
      <section class="hero ${c.free < 0 ? 'is-negative' : ''}">
        <div class="hero-top">
          <p class="hero-label">Свободно до конца месяца</p>
          <button type="button" class="payday-pill" data-action="edit-income">${esc(paydayBadge)}</button>
        </div>
        <p class="hero-value num">${money(c.free)}</p>
        <p class="hero-sub">${esc(sub)}</p>
        <div class="hero-chips">
          <button type="button" class="hero-chip" data-action="edit-income">
            <span>Доход ✎</span><strong class="num">${money(c.income)}</strong>
          </button>
          <div class="hero-chip">
            <span>Распределено</span><strong class="num">${money(c.allocated)}</strong>
          </div>
        </div>
      </section>

      <button type="button" class="card account-card" data-action="edit-account">
        <span class="env-icon" style="--c:var(--accent)" aria-hidden="true">🏦</span>
        <span class="account-main">
          <span class="account-label">На счёте сейчас</span>
          <strong class="account-val num ${hasBalance && bal < 0 ? 'neg' : ''}">${hasBalance ? money(bal) : 'Указать сумму'}</strong>
          <small class="account-sub ${accountSubCls}">${esc(accountSub)}</small>
        </span>
        <span class="account-edit" aria-hidden="true">✎</span>
      </button>

      ${c.income === 0 ? `<button type="button" class="btn btn-primary btn-block" data-action="edit-income">Указать зарплату</button>` : ''}

      <section class="card">
        <h2 class="card-title">Куда уходит зарплата</h2>
        <div class="dist-bar" role="img" aria-label="${esc(segments.map((s) => `${s.label} ${money(s.v)}`).join(', '))}">
          ${segments.map((s) => `<span style="width:${((s.v / base) * 100).toFixed(2)}%;background:${s.color}"></span>`).join('')}
        </div>
        <ul class="dist-legend">
          ${segments.map((s) => `<li><span class="dot" style="--c:${s.color}"></span>${esc(s.label)}<strong class="num">${money(s.v)}</strong></li>`).join('')}
        </ul>
      </section>

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">Конверты на месяц</h2>
          <button type="button" class="link-btn" data-action="edit-limits">Лимиты</button>
        </div>
        <ul class="env-list">${ENV_ORDER.map((k) => envRow(k, c)).join('')}</ul>
      </section>

      <section class="card">
        <h2 class="card-title">Обязательные платежи</h2>
        <ul class="ob-list">
          <li><button type="button" class="ob-row" data-go="bills">
            <span class="ob-icon" style="--c:var(--c-housing)" aria-hidden="true">🏠</span>
            <span class="ob-main"><span>Квартира</span><small>${c.m.housing.filter((h) => h.paid).length} из ${c.m.housing.length} оплачено</small></span>
            <strong class="num">${money(c.housing)}</strong>
          </button></li>
          <li><button type="button" class="ob-row" data-go="debts">
            <span class="ob-icon" style="--c:var(--c-debt)" aria-hidden="true">💳</span>
            <span class="ob-main"><span>Долги</span><small>${c.debtsDue > 0 ? `осталось внести ${money(c.debtsDue)}` : c.debtsPlanned > 0 ? 'всё внесено' : 'нет платежей'}</small></span>
            <strong class="num">${money(c.debtsPlanned)}</strong>
          </button></li>
          <li><button type="button" class="ob-row" data-go="bills">
            <span class="ob-icon" style="--c:var(--c-subs)" aria-hidden="true">🔁</span>
            <span class="ob-main"><span>Подписки</span><small>${c.activeSubs.length} ${plural(c.activeSubs.length, 'активная', 'активные', 'активных')}</small></span>
            <strong class="num">${money(c.subs)}</strong>
          </button></li>
        </ul>
      </section>

      ${upcoming.length ? `
      <section class="card">
        <h2 class="card-title">Ближайшие платежи</h2>
        <ul class="up-list">${upcoming.slice(0, 6).map(upRow).join('')}</ul>
      </section>` : ''}

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">Последние траты</h2>
          <button type="button" class="link-btn" data-go="tx">Все</button>
        </div>
        ${recent.length ? `<ul class="tx-list">${recent.map(txRow).join('')}</ul>` : `<p class="muted">Пока нет трат. Нажмите «+», чтобы добавить.</p>`}
      </section>`;
  }

  function envRow(k, c) {
    const e = c.env[k];
    const meta = ENV[k];
    const over = e.plan > 0 && e.fact > e.plan;
    const pct = e.plan > 0 ? Math.min(100, (e.fact / e.plan) * 100) : e.fact > 0 ? 100 : 0;
    let detail = '';
    if (k === 'lunch' && c.L.lunchPerDay) detail = ` · ${money(c.L.lunchPerDay)} × ${c.L.lunchDays} дн.`;
    if (k === 'transport' && c.L.transportPerDay) detail = ` · ${money(c.L.transportPerDay)} × ${c.L.transportDays} дн.`;
    if (k === 'unplanned') detail = ` · резерв ${c.L.reservePct}% дохода`;

    let right;
    if (e.plan === 0 && e.fact === 0) right = '<span class="muted">лимит не задан</span>';
    else if (over) right = `<span class="neg">перерасход ${money(e.fact - e.plan)}</span>`;
    else if (e.plan === 0) right = `<span class="num">${money(e.fact)}</span>`;
    else right = `<span class="num">осталось ${money(e.left)}</span>`;

    return `
      <li><button type="button" class="env" data-action="add-tx" data-env="${k}" aria-label="Добавить трату: ${esc(meta.label)}">
        <span class="env-icon" style="--c:${meta.color}" aria-hidden="true">${meta.icon}</span>
        <span class="env-main">
          <span class="env-top"><span class="env-name">${esc(meta.label)}</span>${right}</span>
          <span class="bar"><span class="${over ? 'is-over' : ''}" style="width:${pct.toFixed(1)}%;--c:${meta.color}"></span></span>
          <span class="env-sub">${money(e.fact)} из ${money(e.plan)}${esc(detail)}</span>
        </span>
      </button></li>`;
  }

  function upcomingPayments(c) {
    const today = new Date().getDate();
    const dim = daysInMonth(viewMonth);
    const items = [];
    for (const h of c.m.housing) {
      if (!h.paid) items.push({ kind: 'housing', id: h.id, name: h.name, amount: h.amount, day: h.dueDay, icon: '🏠' });
    }
    for (const x of c.debts) {
      if (x.due > 0) items.push({ kind: 'debt', id: x.d.id, name: x.d.name, amount: x.due, day: x.d.dueDay, icon: '💳' });
    }
    for (const s of c.activeSubs) {
      if (s.period !== 'yearly' && s.billingDay && s.billingDay >= today) {
        items.push({ kind: 'sub', id: s.id, name: s.name, amount: s.amount, day: s.billingDay, icon: '🔁' });
      }
    }
    return items
      .map((i) => ({ ...i, day: i.day ? Math.min(i.day, dim) : null, diff: i.day ? Math.min(i.day, dim) - today : 99 }))
      .sort((a, b) => a.diff - b.diff);
  }

  function upRow(i) {
    let when = 'без даты';
    let cls = '';
    if (i.day) {
      if (i.diff < 0) { when = `просрочено · было ${i.day}-го`; cls = 'neg'; }
      else if (i.diff === 0) { when = 'сегодня'; cls = 'warn'; }
      else if (i.diff === 1) { when = 'завтра'; cls = 'warn'; }
      else when = `${i.day}-го · через ${i.diff} ${plural(i.diff, 'день', 'дня', 'дней')}`;
    }
    const action =
      i.kind === 'housing'
        ? `<button type="button" class="btn btn-sm btn-secondary" data-action="mark-paid" data-id="${esc(i.id)}">Оплачено</button>`
        : i.kind === 'debt'
          ? `<button type="button" class="btn btn-sm btn-secondary" data-action="pay-debt" data-id="${esc(i.id)}">Внести</button>`
          : '';
    return `
      <li class="up-row">
        <span class="up-icon" aria-hidden="true">${i.icon}</span>
        <span class="up-main"><span>${esc(i.name)}</span><small class="${cls}">${esc(when)}</small></span>
        <span class="up-right"><strong class="num">${money(i.amount)}</strong>${action}</span>
      </li>`;
  }

  // ----- Transactions -------------------------------------------------------

  const txSort = (a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0);

  function txRow(t) {
    const isDebt = t.kind === 'debt';
    const meta = isDebt ? { label: 'Платёж по долгу', icon: '💳', color: 'var(--c-debt)' } : ENV[t.env] || ENV.planned;
    const title = t.title || meta.label;
    return `
      <li><button type="button" class="tx" data-action="edit-tx" data-id="${esc(t.id)}">
        <span class="env-icon" style="--c:${meta.color}" aria-hidden="true">${meta.icon}</span>
        <span class="tx-main"><span class="tx-title">${esc(title)}</span><small>${esc(meta.label)}${t.title ? '' : ''}</small></span>
        <strong class="num">−${money(t.amount)}</strong>
      </button></li>`;
  }

  function renderTx(c) {
    const el = $('#screen-tx');
    if (!c) {
      el.innerHTML = notTracked();
      return;
    }
    const chips = [['all', 'Все'], ...ENV_ORDER.map((k) => [k, ENV[k].label]), ['debt', 'Долги']];
    el.innerHTML = `
      <div class="screen-head">
        <h2 class="screen-title">Траты</h2>
        <span class="muted num" id="tx-total"></span>
      </div>
      <div class="chips" role="group" aria-label="Фильтр трат">
        ${chips.map(([k, l]) => `<button type="button" class="chip ${txFilter === k ? 'is-active' : ''}" data-filter="${k}" aria-pressed="${txFilter === k}">${esc(l)}</button>`).join('')}
      </div>
      <label class="visually-hidden" for="tx-search">Поиск по тратам</label>
      <input type="search" id="tx-search" class="search" placeholder="Поиск по названию" value="${esc(txSearch)}" enterkeyhint="search">
      <div id="tx-groups"></div>`;
    renderTxList();
  }

  function renderTxList() {
    const box = $('#tx-groups');
    if (!box) return;
    const q = txSearch.trim().toLowerCase();
    const list = state.tx
      .filter((t) => t.date.slice(0, 7) === viewMonth)
      .filter((t) => {
        if (txFilter === 'all') return true;
        if (txFilter === 'debt') return t.kind === 'debt';
        return t.kind === 'exp' && t.env === txFilter;
      })
      .filter((t) => {
        if (!q) return true;
        const label = t.kind === 'debt' ? 'платёж по долгу' : ENV[t.env]?.label || '';
        return `${t.title || ''} ${label}`.toLowerCase().includes(q);
      })
      .sort(txSort);

    $('#tx-total').textContent = `${list.length} ${plural(list.length, 'запись', 'записи', 'записей')} · ${money(sum(list, (t) => num(t.amount)))}`;

    if (!list.length) {
      box.innerHTML = `<div class="empty"><p>Ничего не найдено.</p><button type="button" class="btn btn-secondary" data-action="add-tx">Добавить трату</button></div>`;
      return;
    }
    const groups = new Map();
    for (const t of list) {
      if (!groups.has(t.date)) groups.set(t.date, []);
      groups.get(t.date).push(t);
    }
    box.innerHTML = [...groups.entries()]
      .map(
        ([date, items]) => `
        <section class="day-group">
          <h3 class="day-head"><span>${esc(fmtDay(date))}</span><span class="num">−${money(sum(items, (t) => num(t.amount)))}</span></h3>
          <ul class="tx-list card">${items.map(txRow).join('')}</ul>
        </section>`
      )
      .join('');
  }

  // ----- Bills (housing + subscriptions) -----------------------------------

  function renderBills(c) {
    const el = $('#screen-bills');
    if (!c) {
      el.innerHTML = notTracked();
      return;
    }
    const m = c.m;
    const yearlySubs = sum(c.activeSubs, subMonthly) * 12;
    el.innerHTML = `
      <div class="screen-head">
        <h2 class="screen-title">Платежи</h2>
        <span class="muted num">${money(c.housing + c.subs)} / мес</span>
      </div>

      <section class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">🏠 Квартира</h3>
            <p class="muted small num">Оплачено ${money(c.housingPaid)} из ${money(c.housing)}</p>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" data-action="add-housing">+ Добавить</button>
        </div>
        ${m.housing.length ? `<ul class="bill-list">${m.housing
          .slice()
          .sort((a, b) => (a.dueDay || 99) - (b.dueDay || 99))
          .map(
            (h) => `
          <li class="bill ${h.paid ? 'is-done' : ''}">
            <label class="bill-check">
              <input type="checkbox" data-action="toggle-housing" data-id="${esc(h.id)}" ${h.paid ? 'checked' : ''}>
              <span class="visually-hidden">Оплачено: ${esc(h.name)}</span>
            </label>
            <button type="button" class="bill-main" data-action="edit-housing" data-id="${esc(h.id)}">
              <span class="bill-name">${esc(h.name)}</span>
              <small>${h.dueDay ? `до ${h.dueDay}-го` : 'ежемесячно'}${h.paid ? ' · оплачено' : ''}</small>
            </button>
            <strong class="num">${money(h.amount)}</strong>
          </li>`
          )
          .join('')}</ul>` : `<p class="muted">Добавьте аренду или ипотеку, коммуналку, интернет.</p>`}
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">🔁 Подписки</h3>
            <p class="muted small num">${money(c.subs)} в месяц · ${money(yearlySubs)} в год</p>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" data-action="add-sub">+ Добавить</button>
        </div>
        ${m.subs.length ? `<ul class="bill-list">${m.subs
          .map(
            (s) => `
          <li class="bill ${s.active ? '' : 'is-off'}">
            <button type="button" class="bill-main" data-action="edit-sub" data-id="${esc(s.id)}">
              <span class="bill-name">${esc(s.name)}</span>
              <small>${s.period === 'yearly' ? `${money(s.amount)} в год` : 'ежемесячно'}${s.billingDay ? ` · ${s.billingDay}-го` : ''}</small>
            </button>
            <strong class="num">${money(subMonthly(s))}</strong>
            <label class="switch">
              <input type="checkbox" role="switch" data-action="toggle-sub" data-id="${esc(s.id)}" ${s.active ? 'checked' : ''}>
              <span class="visually-hidden">Подписка активна: ${esc(s.name)}</span>
            </label>
          </li>`
          )
          .join('')}</ul>` : `<p class="muted">Связь, музыка, кино, облако, спортзал — всё, что списывается регулярно.</p>`}
      </section>

      <p class="note">${affectsFuture(viewMonth)
        ? 'Изменения сумм и статей переносятся на следующие месяцы. Отметки «оплачено» — только для этого месяца.'
        : 'Это прошедший месяц: изменения касаются только его и не влияют на будущие месяцы.'}</p>`;
  }

  // ----- Debts --------------------------------------------------------------

  function renderDebts(c) {
    const el = $('#screen-debts');
    if (!c) {
      el.innerHTML = notTracked();
      return;
    }
    const visible = c.debts.filter((x) => x.active || x.remAfter > 0);
    const open = visible.filter((x) => x.remAfter > 0);
    const closed = visible.filter((x) => x.remAfter === 0);
    const total = sum(visible, (x) => x.total);
    const paid = sum(visible, (x) => x.paidTotal);
    const pct = total > 0 ? Math.round((paid / total) * 100) : 0;
    const share = c.income > 0 ? Math.round((c.debtsPlanned / c.income) * 100) : 0;

    el.innerHTML = `
      <div class="screen-head">
        <h2 class="screen-title">Долги</h2>
        <button type="button" class="btn btn-sm btn-secondary" data-action="add-debt">+ Добавить</button>
      </div>

      ${visible.length ? `
      <section class="card debt-summary">
        <p class="muted small">Осталось выплатить</p>
        <p class="big neg num">${money(c.debtsRemaining)}</p>
        <div class="bar bar-lg"><span style="width:${pct}%;--c:var(--c-free)"></span></div>
        <div class="kv-row">
          <div><small>Погашено</small><strong class="num">${pct}%</strong></div>
          <div><small>В этом месяце</small><strong class="num">${money(c.debtsPlanned)}</strong></div>
          <div><small>Доля дохода</small><strong class="num ${share > 40 ? 'neg' : ''}">${share}%</strong></div>
        </div>
      </section>` : ''}

      ${open.map((x) => debtCard(x)).join('')}

      ${!visible.length ? `<div class="empty"><div class="empty-icon" aria-hidden="true">🎉</div><p>Долгов нет. Если появятся кредит, рассрочка или долг знакомому — добавьте их сюда.</p></div>` : ''}

      ${closed.length ? `
      <details class="closed-debts">
        <summary>Погашенные (${closed.length})</summary>
        ${closed.map((x) => debtCard(x)).join('')}
      </details>` : ''}`;
  }

  function debtCard(x) {
    const d = x.d;
    const done = x.remAfter === 0;
    const months = !done && num(d.monthly) > 0 ? Math.ceil(x.remAfter / num(d.monthly)) : 0;
    let status;
    if (done) status = '<span class="pos">Погашен полностью</span>';
    else if (x.due > 0) status = `В этом месяце осталось внести <strong class="num">${money(x.due)}</strong>${d.dueDay ? ` до ${d.dueDay}-го` : ''}`;
    else if (x.inMonth > 0) status = `<span class="pos">Платёж за месяц внесён: ${money(x.inMonth)}</span>`;
    else status = 'Платёж в этом месяце не запланирован';

    return `
      <article class="card debt ${done ? 'is-done' : ''}">
        <button type="button" class="debt-head" data-action="edit-debt" data-id="${esc(d.id)}">
          <span>
            <span class="debt-name">${esc(d.name)}</span>
            <small>${esc(d.creditor || 'Кредитор не указан')}</small>
          </span>
          <span class="debt-pct num">${x.pct}%</span>
        </button>
        <div class="debt-amounts">
          <strong class="num ${done ? 'pos' : 'neg'}">${money(x.remAfter)}</strong>
          <span class="muted small num">из ${money(x.total)}</span>
        </div>
        <div class="bar"><span style="width:${x.pct}%;--c:${done ? 'var(--c-free)' : 'var(--c-debt)'}"></span></div>
        <p class="small">${status}</p>
        ${!done ? `<p class="muted small">Платёж ${money(d.monthly)}/мес${months ? ` · ещё ≈ ${months} ${plural(months, 'месяц', 'месяца', 'месяцев')}` : ''}</p>` : ''}
        <div class="debt-actions">
          ${!done ? `<button type="button" class="btn btn-primary btn-sm" data-action="pay-debt" data-id="${esc(d.id)}">Внести платёж</button>` : ''}
          ${x.payments.length ? `
          <details class="pay-history">
            <summary>История (${x.payments.length})</summary>
            <ul>${x.payments.map((p) => `<li><button type="button" class="link-row" data-action="edit-tx" data-id="${esc(p.id)}"><span>${esc(fmtDay(p.date))}</span><strong class="num">${money(p.amount)}</strong></button></li>`).join('')}</ul>
          </details>` : ''}
        </div>
      </article>`;
  }

  // ===========================================================================
  // Bottom sheet + generic form engine
  // ===========================================================================

  const sheet = $('#sheet');
  const sheetBody = $('#sheet-body');
  let onSheetClose = null;

  function openSheet(title, html, { onClose } = {}) {
    $('#sheet-title').textContent = title;
    sheetBody.innerHTML = html;
    onSheetClose = onClose || null;
    if (!sheet.open) sheet.showModal();
    sheetBody.scrollTop = 0;
  }

  function closeSheet() {
    if (sheet.open) sheet.close();
  }

  sheet.addEventListener('close', () => {
    const cb = onSheetClose;
    onSheetClose = null;
    if (cb) cb();
  });
  sheet.querySelector('[data-close-sheet]').addEventListener('click', closeSheet);

  // Light-dismiss fallback for browsers without <dialog closedby="any"> (Safari)
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    sheet.addEventListener('click', (e) => {
      if (e.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      const inside = r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right;
      if (!inside) sheet.close();
    });
  }

  const MONEY_PATTERN = '\\d[\\d\\s]*([.,]\\d{1,2})?';

  function fieldHTML(f, fid) {
    const id = `${fid}-${f.name}`;
    const err = `${id}-err`;
    const hint = f.hint ? `<span class="hint" id="${id}-hint">${esc(f.hint)}</span>` : '';
    const describedBy = f.hint ? `aria-describedby="${id}-hint"` : '';
    const common = `id="${id}" name="${f.name}" ${f.required ? 'required' : ''} ${f.autofocus ? 'autofocus' : ''} ${describedBy} data-error="${err}"`;
    const errorEl = `<span class="field-error" id="${err}"><span role="img" aria-label="Ошибка">⚠</span> <span class="err-text">${esc(f.error || 'Проверьте значение.')}</span></span>`;

    switch (f.type) {
      case 'money':
        return `
          <div class="field ${f.half ? 'half' : ''}">
            <label for="${id}">${esc(f.label)}</label>${hint}
            <div class="money-wrap ${f.big ? 'is-big' : ''}">
              <input type="text" inputmode="decimal" autocomplete="off" pattern="${MONEY_PATTERN}" placeholder="0" value="${esc(moneyInput(f.value))}" ${common}>
              <span class="money-suffix" aria-hidden="true">${CURRENCIES[state.currency]}</span>
            </div>
            ${errorEl}
          </div>`;
      case 'int':
        return `
          <div class="field ${f.half ? 'half' : ''}">
            <label for="${id}">${esc(f.label)}</label>${hint}
            <input type="number" inputmode="numeric" step="1" min="${f.min ?? 0}" max="${f.max ?? 31}" placeholder="${esc(f.placeholder || '')}" value="${f.value ?? ''}" ${common}>
            ${errorEl}
          </div>`;
      case 'date':
        return `
          <div class="field ${f.half ? 'half' : ''}">
            <label for="${id}">${esc(f.label)}</label>${hint}
            <input type="date" value="${esc(f.value || '')}" ${common}>
            ${errorEl}
          </div>`;
      case 'select':
        return `
          <div class="field ${f.half ? 'half' : ''}">
            <label for="${id}">${esc(f.label)}</label>${hint}
            <select ${common}>${f.options.map(([v, l]) => `<option value="${esc(v)}" ${v === f.value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
          </div>`;
      case 'checkbox':
        return `
          <label class="check-row">
            <input type="checkbox" name="${f.name}" ${f.value ? 'checked' : ''}>
            <span>${esc(f.label)}</span>
          </label>`;
      case 'choice':
        return `
          <fieldset class="field choice">
            <legend>${esc(f.label)}</legend>
            <div class="choice-grid">
              ${f.options.map(([v, l, icon]) => `
                <label class="choice-item">
                  <input type="radio" name="${f.name}" value="${esc(v)}" ${v === f.value ? 'checked' : ''}>
                  <span>${icon ? `<span aria-hidden="true">${icon}</span>` : ''}${esc(l)}</span>
                </label>`).join('')}
            </div>
          </fieldset>`;
      default:
        return `
          <div class="field ${f.half ? 'half' : ''}">
            <label for="${id}">${esc(f.label)}</label>${hint}
            <input type="text" maxlength="${f.maxlength || 60}" placeholder="${esc(f.placeholder || '')}" value="${esc(f.value || '')}" autocomplete="off" ${common}>
            ${errorEl}
          </div>`;
    }
  }

  function readValues(form, fields) {
    const v = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      if (!el) continue;
      if (f.type === 'money') v[f.name] = num(el.value);
      else if (f.type === 'int') v[f.name] = el.value === '' ? null : Math.round(Number(el.value));
      else if (f.type === 'checkbox') v[f.name] = el.checked;
      else if (f.type === 'choice') v[f.name] = form.querySelector(`input[name="${f.name}"]:checked`)?.value ?? f.value;
      else v[f.name] = String(el.value).trim();
    }
    return v;
  }

  function linkError(el, shown) {
    const errId = el.dataset.error;
    if (!errId) return;
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== errId);
    if (shown) ids.push(errId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  }

  let userInvalidSupported = false;
  try {
    userInvalidSupported = CSS.supports('selector(:user-invalid)');
  } catch {}

  function syncFieldState(form, el) {
    if (!el.dataset?.error) return;
    const shown =
      !el.validity.valid &&
      (form.classList.contains('show-errors') || (userInvalidSupported && el.matches(':user-invalid')) || el.dataset.touched === '1');
    el.closest('.field')?.classList.toggle('has-error', shown);
    el.setAttribute('aria-invalid', shown ? 'true' : 'false');
    linkError(el, shown);
  }

  /**
   * fields: [{ name, type, label, value, required, positive, hint, error, validate(value, values) }]
   */
  function openForm({ title, intro = '', fields, submit = 'Сохранить', onSubmit, actions = [], onClose }) {
    const fid = `f${uid()}`;
    openSheet(
      title,
      `<form class="form" id="${fid}" novalidate>
        ${intro ? `<div class="form-intro">${intro}</div>` : ''}
        <div class="form-grid">${fields.map((f) => fieldHTML(f, fid)).join('')}</div>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary btn-block">${esc(submit)}</button>
          ${actions.map((a, i) => `<button type="button" class="btn ${a.danger ? 'btn-danger' : 'btn-ghost'} btn-block" data-form-act="${i}">${esc(a.label)}</button>`).join('')}
        </div>
      </form>`,
      { onClose }
    );

    const form = document.getElementById(fid);

    const runCustom = () => {
      const values = readValues(form, fields);
      for (const f of fields) {
        const el = form.elements[f.name];
        if (!el || !el.setCustomValidity) continue;
        el.setCustomValidity('');
        const errText = el.closest('.field')?.querySelector('.err-text');
        if (errText) errText.textContent = f.error || 'Проверьте значение.';
        if (!el.validity.valid) continue;
        let msg = '';
        if (f.positive && values[f.name] <= 0) msg = 'Введите сумму больше нуля.';
        if (!msg && f.validate) msg = f.validate(values[f.name], values) || '';
        if (msg) {
          el.setCustomValidity(msg);
          if (errText) errText.textContent = msg;
        }
      }
      return values;
    };

    form.addEventListener('input', (e) => {
      runCustom();
      syncFieldState(form, e.target);
    });
    form.addEventListener('focusout', (e) => {
      if (e.target.value !== '') e.target.dataset.touched = '1';
      syncFieldState(form, e.target);
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = runCustom();
      if (!form.checkValidity()) {
        form.classList.add('show-errors');
        [...form.elements].forEach((el) => syncFieldState(form, el));
        form.querySelector(':invalid')?.focus();
        return;
      }
      const keepOpen = onSubmit(values) === false;
      if (!keepOpen) closeSheet();
    });

    form.querySelectorAll('[data-form-act]').forEach((btn) => {
      btn.addEventListener('click', () => actions[Number(btn.dataset.formAct)].onClick(btn));
    });
  }

  // ===========================================================================
  // Mutations with undo
  // ===========================================================================

  function commit(message, { undoable = false } = {}) {
    const snap = undoable ? lastSnapshot : null;
    save();
    render();
    if (message) {
      toast(message, snap ? () => {
        state = JSON.parse(snap);
        save();
        render();
        toast('Восстановлено');
      } : null);
    }
  }

  let lastSnapshot = null;
  const snapshot = () => {
    lastSnapshot = JSON.stringify(state);
  };

  // ===========================================================================
  // Forms
  // ===========================================================================

  function formIncome() {
    const m = getMonth(viewMonth);
    openForm({
      title: `Доход · ${monthNameShort(viewMonth)}`,
      fields: [
        { name: 'salary', type: 'money', label: 'Зарплата на руки', value: m.salary, required: true, big: true, autofocus: true, error: 'Введите сумму цифрами, например 350000.' },
        { name: 'payday', type: 'int', label: 'День зарплаты (1–31)', value: state.payday, min: 1, max: 31, placeholder: '10', hint: 'Покажем обратный отсчёт до следующей зарплаты', error: 'Укажите число от 1 до 31.' },
        { name: 'extra', type: 'money', label: 'Дополнительно: премия, подработка', value: m.extra, error: 'Введите сумму цифрами или оставьте пустым.', hint: 'Только для этого месяца' },
      ],
      onSubmit: (v) => {
        m.salary = v.salary;
        m.extra = v.extra;
        state.payday = v.payday;
        commit('Доход сохранён');
      },
    });
  }

  function formAccount() {
    const m = getMonth(curMonth());
    const hasBalance = state.account?.balance !== null && state.account?.balance !== undefined;
    const salary = num(m?.salary);
    const actions = [];
    if (salary > 0) {
      actions.push({
        label: `+ Зачислить зарплату (${money(salary)})`,
        onClick: () => {
          snapshot();
          const cur = hasBalance ? Number(state.account.balance) : 0;
          state.account = { balance: Math.round((cur + salary) * 100) / 100, updatedAt: Date.now() };
          closeSheet();
          commit(`Зачислено +${money(salary)} на счёт`, { undoable: true });
        },
      });
    }
    if (hasBalance) {
      actions.push({
        label: 'Сбросить остаток',
        danger: true,
        onClick: () => {
          snapshot();
          state.account = { balance: null, updatedAt: null };
          closeSheet();
          commit('Остаток на счёте сброшен', { undoable: true });
        },
      });
    }
    openForm({
      title: 'Сколько на счёте сейчас',
      intro: 'Укажите актуальную сумму на карте и наличными. Новые траты и оплаченные платежи за текущий месяц будут вычитаться автоматически.',
      fields: [
        { name: 'balance', type: 'money', label: 'На счёте сейчас', value: hasBalance ? Math.max(0, Number(state.account.balance)) : '', required: true, big: true, autofocus: true, error: 'Введите сумму цифрами, например 185000.' },
      ],
      actions,
      onSubmit: (v) => {
        state.account = { balance: v.balance, updatedAt: Date.now() };
        commit(`На счёте: ${money(v.balance)}`);
      },
    });
  }

  function formLimits() {
    const m = getMonth(viewMonth);
    const L = { ...defaultLimits(), ...m.limits };
    const income = num(m.salary) + num(m.extra);
    openForm({
      title: 'Лимиты на месяц',
      intro: 'Сколько вы готовы тратить на каждый конверт. Эти лимиты переносятся на следующие месяцы.',
      fields: [
        { name: 'lunchPerDay', type: 'money', label: '🍽️ Обед в день', value: L.lunchPerDay, half: true, error: 'Введите сумму цифрами.' },
        { name: 'lunchDays', type: 'int', label: 'Рабочих дней', value: L.lunchDays, half: true, min: 0, max: 31, error: 'От 0 до 31.' },
        { name: 'transportPerDay', type: 'money', label: '🚌 Дорога в день', value: L.transportPerDay, half: true, error: 'Введите сумму цифрами.' },
        { name: 'transportDays', type: 'int', label: 'Дней поездок', value: L.transportDays, half: true, min: 0, max: 31, error: 'От 0 до 31.' },
        { name: 'groceries', type: 'money', label: '🛒 Продукты на месяц', value: L.groceries, error: 'Введите сумму цифрами.' },
        { name: 'planned', type: 'money', label: '📋 Предвиденные покупки', value: L.planned, hint: 'Одежда, подарки, техника, лечение по плану', error: 'Введите сумму цифрами.' },
        { name: 'reservePct', type: 'int', label: '⚡ Резерв на непредвиденное, % дохода', value: L.reservePct, min: 0, max: 50, hint: income ? `10% от дохода = ${money(income * 0.1)}` : 'Обычно 5–10% зарплаты', error: 'От 0 до 50%.' },
      ],
      onSubmit: (v) => {
        const next = {
          lunchPerDay: v.lunchPerDay,
          lunchDays: v.lunchDays ?? 0,
          transportPerDay: v.transportPerDay,
          transportDays: v.transportDays ?? 0,
          groceries: v.groceries,
          planned: v.planned,
          reservePct: v.reservePct ?? 0,
        };
        m.limits = next;
        if (affectsFuture(viewMonth)) {
          for (const [k, month] of Object.entries(state.months)) if (k > viewMonth) month.limits = { ...next };
        }
        commit('Лимиты сохранены');
      },
    });
  }

  function defaultDate() {
    return viewMonth === curMonth() ? todayISO() : `${viewMonth}-01`;
  }

  let lastEnv = 'groceries';

  function formExpense(existing = null, presetEnv = null) {
    if (!getMonth(viewMonth)) return;
    if (existing?.kind === 'debt') return formDebtPaymentEdit(existing);
    const env = existing?.env || presetEnv || lastEnv;
    openForm({
      title: existing ? 'Изменить трату' : 'Новая трата',
      fields: [
        { name: 'amount', type: 'money', label: 'Сумма', value: existing?.amount, required: true, positive: true, big: true, autofocus: !existing, error: 'Введите сумму цифрами, например 2500.' },
        { name: 'env', type: 'choice', label: 'Куда', value: env, options: ENV_ORDER.map((k) => [k, ENV[k].label, ENV[k].icon]) },
        { name: 'title', type: 'text', label: 'Название (необязательно)', value: existing?.title, placeholder: 'Например: столовая, такси, аптека', maxlength: 60 },
        { name: 'date', type: 'date', label: 'Дата', value: existing?.date || defaultDate(), required: true, error: 'Выберите дату.' },
      ],
      submit: existing ? 'Сохранить' : 'Добавить',
      actions: existing
        ? [{
            label: 'Удалить трату',
            danger: true,
            onClick: () => {
              snapshot();
              adjustAccount(num(existing.amount), existing.date.slice(0, 7));
              state.tx = state.tx.filter((t) => t.id !== existing.id);
              closeSheet();
              commit('Трата удалена', { undoable: true });
            },
          }]
        : [],
      onSubmit: (v) => {
        lastEnv = v.env;
        if (existing) {
          adjustAccount(num(existing.amount), existing.date.slice(0, 7));
          adjustAccount(-v.amount, v.date.slice(0, 7));
          Object.assign(existing, { amount: v.amount, env: v.env, title: v.title, date: v.date });
        } else {
          adjustAccount(-v.amount, v.date.slice(0, 7));
          state.tx.push({ id: uid(), kind: 'exp', amount: v.amount, env: v.env, title: v.title, date: v.date, createdAt: Date.now() });
        }
        const other = v.date.slice(0, 7) !== viewMonth;
        if (other) getMonth(v.date.slice(0, 7));
        commit(other ? `Сохранено в ${monthLabel(v.date.slice(0, 7))}` : existing ? 'Трата изменена' : `${ENV[v.env].label}: −${money(v.amount)}`);
      },
    });
  }

  function formHousing(item = null) {
    openForm({
      title: item ? 'Статья по квартире' : 'Новая статья по квартире',
      fields: [
        { name: 'name', type: 'text', label: 'Название', value: item?.name, required: true, placeholder: 'Аренда, ипотека, коммуналка, интернет', error: 'Введите название.' },
        { name: 'amount', type: 'money', label: 'Сумма в месяц', value: item?.amount, required: true, half: true, error: 'Введите сумму цифрами.' },
        { name: 'dueDay', type: 'int', label: 'Платить до (число)', value: item?.dueDay, half: true, min: 1, max: 31, placeholder: '5', error: 'От 1 до 31.' },
        { name: 'paid', type: 'checkbox', label: 'Уже оплачено в этом месяце', value: item?.paid },
      ],
      actions: item
        ? [{
            label: 'Удалить статью',
            danger: true,
            onClick: () => {
              snapshot();
              if (item.paid) adjustAccount(num(item.amount), viewMonth);
              removeRecurring('housing', viewMonth, item.id);
              closeSheet();
              commit('Статья удалена', { undoable: true });
            },
          }]
        : [],
      onSubmit: (v) => {
        const oldPaid = item?.paid ? num(item.amount) : 0;
        const newPaid = v.paid ? v.amount : 0;
        adjustAccount(oldPaid - newPaid, viewMonth);
        upsertRecurring('housing', viewMonth, item?.id, { name: v.name, amount: v.amount, dueDay: v.dueDay, paid: v.paid });
        commit(item ? 'Статья изменена' : 'Статья добавлена');
      },
    });
  }

  function formSub(item = null) {
    openForm({
      title: item ? 'Подписка' : 'Новая подписка',
      fields: [
        { name: 'name', type: 'text', label: 'Сервис', value: item?.name, required: true, placeholder: 'Связь, музыка, кино, спортзал', error: 'Введите название.' },
        { name: 'amount', type: 'money', label: 'Стоимость', value: item?.amount, required: true, positive: true, half: true, error: 'Введите сумму цифрами.' },
        { name: 'period', type: 'select', label: 'Период', value: item?.period || 'monthly', half: true, options: [['monthly', 'В месяц'], ['yearly', 'В год']] },
        { name: 'billingDay', type: 'int', label: 'День списания', value: item?.billingDay, min: 1, max: 31, placeholder: '10', error: 'От 1 до 31.' },
        { name: 'active', type: 'checkbox', label: 'Активна (учитывать в расходах)', value: item ? item.active : true },
      ],
      actions: item
        ? [{
            label: 'Удалить подписку',
            danger: true,
            onClick: () => {
              snapshot();
              removeRecurring('subs', viewMonth, item.id);
              closeSheet();
              commit('Подписка удалена', { undoable: true });
            },
          }]
        : [],
      onSubmit: (v) => {
        upsertRecurring('subs', viewMonth, item?.id, { name: v.name, amount: v.amount, period: v.period, billingDay: v.billingDay, active: v.active });
        commit(item ? 'Подписка изменена' : 'Подписка добавлена');
      },
    });
  }

  function formDebt(d = null) {
    openForm({
      title: d ? 'Долг' : 'Новый долг',
      intro: d ? '' : 'Кредит, рассрочка, кредитная карта или долг знакомому.',
      fields: [
        { name: 'name', type: 'text', label: 'Название', value: d?.name, required: true, placeholder: 'Рассрочка на телефон', error: 'Введите название.' },
        { name: 'creditor', type: 'text', label: 'Кому (банк или человек)', value: d?.creditor, placeholder: 'Банк, имя' },
        { name: 'total', type: 'money', label: 'Сумма долга', value: d?.total, required: true, positive: true, half: true, error: 'Введите сумму цифрами.' },
        {
          name: 'initialPaid', type: 'money', label: 'Уже выплачено', value: d?.initialPaid, half: true, error: 'Введите сумму цифрами.',
          hint: 'До начала учёта',
          validate: (val, all) => (val > all.total ? 'Не может быть больше суммы долга.' : ''),
        },
        { name: 'monthly', type: 'money', label: 'Платёж в месяц', value: d?.monthly, required: true, positive: true, half: true, error: 'Введите сумму цифрами.' },
        { name: 'dueDay', type: 'int', label: 'День платежа', value: d?.dueDay, half: true, min: 1, max: 31, placeholder: '15', error: 'От 1 до 31.' },
      ],
      actions: d
        ? [{
            label: 'Удалить долг и его платежи',
            danger: true,
            onClick: () => {
              snapshot();
              state.debts = state.debts.filter((x) => x.id !== d.id);
              state.tx = state.tx.filter((t) => t.debtId !== d.id);
              closeSheet();
              commit('Долг удалён', { undoable: true });
            },
          }]
        : [],
      onSubmit: (v) => {
        const data = { name: v.name, creditor: v.creditor, total: v.total, initialPaid: v.initialPaid, monthly: v.monthly, dueDay: v.dueDay };
        if (d) Object.assign(d, data);
        else state.debts.push({ id: uid(), startMonth: viewMonth, ...data });
        commit(d ? 'Долг изменён' : 'Долг добавлен');
      },
    });
  }

  function formDebtPay(debtId) {
    const d = state.debts.find((x) => x.id === debtId);
    if (!d) return;
    const info = debtInfo(d, viewMonth);
    const remaining = info.remAfter;
    openForm({
      title: 'Платёж по долгу',
      intro: `<strong>${esc(d.name)}</strong><br>Осталось выплатить: <span class="num">${money(remaining)}</span>`,
      fields: [
        {
          name: 'amount', type: 'money', label: 'Сумма платежа', value: Math.min(info.due || num(d.monthly), remaining), required: true, positive: true, big: true,
          error: 'Введите сумму цифрами.',
          validate: (val) => (val > remaining + 0.001 ? `Больше остатка долга (${money(remaining)}).` : ''),
        },
        { name: 'date', type: 'date', label: 'Дата', value: defaultDate(), required: true, error: 'Выберите дату.' },
      ],
      submit: 'Засчитать платёж',
      onSubmit: (v) => {
        adjustAccount(-v.amount, v.date.slice(0, 7));
        state.tx.push({ id: uid(), kind: 'debt', debtId: d.id, title: d.name, amount: v.amount, date: v.date, createdAt: Date.now() });
        const left = debtInfo(d, v.date.slice(0, 7)).remAfter;
        commit(left === 0 ? `🎉 «${d.name}» погашен!` : `Платёж ${money(v.amount)} засчитан`);
      },
    });
  }

  function formDebtPaymentEdit(t) {
    openForm({
      title: 'Платёж по долгу',
      intro: esc(t.title || 'Платёж'),
      fields: [
        { name: 'amount', type: 'money', label: 'Сумма', value: t.amount, required: true, positive: true, big: true, error: 'Введите сумму цифрами.' },
        { name: 'date', type: 'date', label: 'Дата', value: t.date, required: true, error: 'Выберите дату.' },
      ],
      actions: [{
        label: 'Отменить платёж',
        danger: true,
        onClick: () => {
          snapshot();
          adjustAccount(num(t.amount), t.date.slice(0, 7));
          state.tx = state.tx.filter((x) => x.id !== t.id);
          closeSheet();
          commit('Платёж отменён', { undoable: true });
        },
      }],
      onSubmit: (v) => {
        adjustAccount(num(t.amount), t.date.slice(0, 7));
        adjustAccount(-v.amount, v.date.slice(0, 7));
        Object.assign(t, { amount: v.amount, date: v.date });
        commit('Платёж изменён');
      },
    });
  }

  // ----- Onboarding ---------------------------------------------------------

  function formOnboarding() {
    let completed = false;
    openForm({
      title: 'Настроим бюджет',
      intro: 'Пять цифр — и приложение покажет, сколько у вас остаётся свободных денег. Всё можно изменить позже. Данные хранятся только на этом телефоне.',
      fields: [
        { name: 'salary', type: 'money', label: 'Зарплата на руки в месяц', required: true, big: true, error: 'Введите сумму цифрами, например 350000.' },
        { name: 'payday', type: 'int', label: 'День зарплаты', half: true, min: 1, max: 31, placeholder: '10', error: 'От 1 до 31.' },
        { name: 'balance', type: 'money', label: '🏦 На счёте сейчас', half: true, error: 'Введите сумму цифрами.' },
        { name: 'rent', type: 'money', label: '🏠 Аренда или ипотека', half: true, error: 'Введите сумму цифрами.' },
        { name: 'utilities', type: 'money', label: 'Коммуналка', half: true, error: 'Введите сумму цифрами.' },
        { name: 'lunch', type: 'money', label: '🍽️ Обед в день', half: true, error: 'Введите сумму цифрами.' },
        { name: 'transport', type: 'money', label: '🚌 Дорога в день', half: true, error: 'Введите сумму цифрами.' },
        { name: 'groceries', type: 'money', label: '🛒 Продукты в месяц', error: 'Введите сумму цифрами.' },
        { name: 'currency', type: 'select', label: 'Валюта', value: state.currency, options: Object.entries(CURRENCIES).map(([k, s]) => [k, `${s} ${k}`]) },
      ],
      submit: 'Начать',
      actions: [{
        label: 'Сначала посмотреть на примере',
        onClick: () => {
          completed = true;
          state = demoState();
          closeSheet();
          commit('Загружен пример — замените цифры на свои');
          requestPersistence();
        },
      }],
      onSubmit: (v) => {
        completed = true;
        state.currency = v.currency;
        state.payday = v.payday;
        if (v.balance > 0) state.account = { balance: v.balance, updatedAt: Date.now() };
        if (v.rent) state.templates.housing.push({ id: uid(), name: 'Аренда / ипотека', amount: v.rent, dueDay: 5 });
        if (v.utilities) state.templates.housing.push({ id: uid(), name: 'Коммунальные услуги', amount: v.utilities, dueDay: 15 });
        delete state.months[curMonth()]; // re-create from the new templates
        const m = getMonth(curMonth());
        m.salary = v.salary;
        m.limits = { ...defaultLimits(), lunchPerDay: v.lunch, transportPerDay: v.transport, groceries: v.groceries };
        state.onboarded = true;
        commit('Готово! Добавьте долги и подписки, если они есть');
        requestPersistence();
      },
      onClose: () => {
        if (!completed && !state.onboarded) {
          state.onboarded = true;
          getMonth(curMonth());
          save();
          render();
        }
      },
    });
  }

  function demoState() {
    const mk = curMonth();
    const today = todayISO();
    const s = blankState();
    s.onboarded = true;
    s.payday = 10;
    s.account = { balance: 215000, updatedAt: Date.now() };
    s.templates.housing = [
      { id: uid(), name: 'Аренда квартиры', amount: 155000, dueDay: 5 },
      { id: uid(), name: 'Коммунальные услуги', amount: 22000, dueDay: 15 },
      { id: uid(), name: 'Домашний интернет', amount: 7500, dueDay: 10 },
    ];
    s.templates.subs = [
      { id: uid(), name: 'Мобильная связь', amount: 4990, period: 'monthly', billingDay: 5, active: true },
      { id: uid(), name: 'YouTube Premium', amount: 2700, period: 'monthly', billingDay: 12, active: true },
      { id: uid(), name: 'Музыка', amount: 2400, period: 'monthly', billingDay: 18, active: true },
      { id: uid(), name: 'Спортзал', amount: 144000, period: 'yearly', billingDay: 1, active: true },
    ];
    const laptop = { id: uid(), name: 'Рассрочка на ноутбук', creditor: 'Банк · 0-0-12', total: 360000, initialPaid: 150000, monthly: 30000, dueDay: 15, startMonth: mk };
    const friend = { id: uid(), name: 'Долг другу', creditor: 'Тимур', total: 100000, initialPaid: 40000, monthly: 20000, dueDay: 25, startMonth: mk };
    s.debts = [laptop, friend];
    s.months[mk] = {
      salary: 450000,
      extra: 30000,
      limits: { lunchPerDay: 2200, lunchDays: 22, transportPerDay: 600, transportDays: 22, groceries: 65000, planned: 30000, reservePct: 10 },
      housing: s.templates.housing.map((t, i) => ({ id: uid(), tplId: t.id, name: t.name, amount: t.amount, dueDay: t.dueDay, paid: i !== 1 })),
      subs: s.templates.subs.map((t) => ({ ...t, id: uid(), tplId: t.id })),
    };
    let ts = Date.now();
    const add = (o) => s.tx.push({ id: uid(), date: today, createdAt: ts++, ...o });
    add({ kind: 'debt', debtId: laptop.id, title: laptop.name, amount: 30000 });
    add({ kind: 'exp', env: 'groceries', title: 'Продукты на неделю', amount: 24500 });
    add({ kind: 'exp', env: 'lunch', title: 'Обед с коллегами', amount: 2800 });
    add({ kind: 'exp', env: 'transport', title: 'Такси', amount: 1500 });
    add({ kind: 'exp', env: 'planned', title: 'Зимняя обувь', amount: 32000 });
    add({ kind: 'exp', env: 'unplanned', title: 'Аптека', amount: 14500 });
    add({ kind: 'exp', env: 'unplanned', title: 'Ремонт экрана телефона', amount: 18000 });
    return s;
  }

  // ----- Settings -----------------------------------------------------------

  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    toast('Приложение установлено');
  });

  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function openSettings() {
    let stored = null;
    try {
      stored = localStorage.getItem(THEME_KEY);
    } catch {}
    const theme = stored === 'light' || stored === 'dark' ? stored : 'system';
    const sysDark = matchMedia('(prefers-color-scheme: dark)').matches;

    let installBlock;
    if (isStandalone()) installBlock = '<p class="muted small">✅ Приложение установлено на этом устройстве.</p>';
    else if (deferredInstall) installBlock = '<button type="button" class="btn btn-primary btn-block" id="set-install">📲 Установить на телефон</button>';
    else if (isIOS()) installBlock = '<p class="small">В Safari нажмите <strong>«Поделиться»</strong> <span aria-hidden="true">⬆️</span>, затем <strong>«На экран «Домой»»</strong>.</p>';
    else installBlock = '<p class="small">В меню браузера (⋮) выберите <strong>«Установить приложение»</strong> или <strong>«Добавить на главный экран»</strong>.</p>';

    openSheet(
      'Настройки',
      `<div class="settings">
        <section class="set-group">
          <h3>Установка</h3>
          ${installBlock}
        </section>

        <section class="set-group">
          <h3>Оформление</h3>
          <div class="seg" role="radiogroup" aria-label="Тема">
            ${[['system', `Как в системе (${sysDark ? 'тёмная' : 'светлая'})`], ['light', 'Светлая'], ['dark', 'Тёмная']]
              .map(([v, l]) => `<label class="seg-item"><input type="radio" name="theme" value="${v}" ${theme === v ? 'checked' : ''}><span>${esc(l)}</span></label>`)
              .join('')}
          </div>
          <div class="field">
            <label for="set-currency">Валюта</label>
            <select id="set-currency">${Object.entries(CURRENCIES).map(([k, s]) => `<option value="${k}" ${state.currency === k ? 'selected' : ''}>${s} ${k}</option>`).join('')}</select>
          </div>
        </section>

        <section class="set-group">
          <h3>Резервная копия</h3>
          <p class="muted small">Данные хранятся только на этом устройстве. Время от времени сохраняйте копию — например, в облако или себе в мессенджер.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary" id="set-export">Сохранить копию</button>
            <label class="btn btn-secondary">Восстановить<input type="file" id="set-import" accept="application/json,.json" hidden></label>
          </div>
        </section>

        <section class="set-group">
          <h3>Данные</h3>
          <div class="btn-row">
            <button type="button" class="btn btn-ghost" id="set-demo">Загрузить пример</button>
            <button type="button" class="btn btn-danger" id="set-reset">Удалить всё</button>
          </div>
        </section>
        <p class="muted small center">ФинБаланс · работает без интернета</p>
      </div>`
    );

    sheetBody.querySelectorAll('input[name="theme"]').forEach((r) =>
      r.addEventListener('change', () => {
        try {
          if (r.value === 'system') localStorage.removeItem(THEME_KEY);
          else localStorage.setItem(THEME_KEY, r.value);
        } catch {}
        $('meta[name="color-scheme"]').content = r.value === 'system' ? 'light dark' : r.value;
        updateThemeColor();
      })
    );
    $('#set-currency').addEventListener('change', (e) => {
      state.currency = e.target.value;
      commit('Валюта изменена');
    });
    $('#set-install')?.addEventListener('click', async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      closeSheet();
    });
    $('#set-export').addEventListener('click', exportData);
    $('#set-import').addEventListener('change', importData);
    $('#set-demo').addEventListener('click', () => {
      snapshot();
      state = demoState();
      closeSheet();
      commit('Загружен пример', { undoable: true });
    });
    const resetBtn = $('#set-reset');
    resetBtn.addEventListener('click', () => {
      if (resetBtn.dataset.confirm !== '1') {
        resetBtn.dataset.confirm = '1';
        resetBtn.textContent = 'Точно удалить? Нажмите ещё раз';
        return;
      }
      snapshot();
      state = blankState();
      closeSheet();
      viewMonth = curMonth();
      commit('Все данные удалены', { undoable: true });
      setTimeout(() => {
        if (!state.onboarded) formOnboarding();
      }, 400);
    });
  }

  async function exportData() {
    const json = JSON.stringify(state, null, 2);
    const name = `finbalans-${todayISO()}.json`;
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'ФинБаланс — резервная копия' });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Копия сохранена');
  }

  function importData(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const s = JSON.parse(String(reader.result));
        if (!s || s.version !== 2 || typeof s.months !== 'object') throw new Error('format');
        snapshot();
        state = { ...blankState(), ...s };
        closeSheet();
        commit('Данные восстановлены', { undoable: true });
      } catch {
        toast('Не удалось прочитать файл копии');
      }
    };
    reader.readAsText(file);
  }

  // ===========================================================================
  // Toast
  // ===========================================================================

  let toastTimer;
  function toast(text, undo = null) {
    const el = $('#toast');
    const btn = $('#toast-action');
    $('#toast-text').textContent = text;
    btn.hidden = !undo;
    btn.onclick = undo
      ? () => {
          el.hidden = true;
          undo();
        }
      : null;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, undo ? 5000 : 2600);
  }

  // ===========================================================================
  // Theme color (status bar) follows the resolved scheme
  // ===========================================================================

  function updateThemeColor() {
    const content = $('meta[name="color-scheme"]').content;
    const dark = content === 'dark' || (content !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', dark ? '#0b0f17' : '#f4f6f3');
    });
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateThemeColor);
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY) {
      $('meta[name="color-scheme"]').content = e.newValue ?? 'light dark';
      updateThemeColor();
    }
    if (e.key === STORE_KEY) {
      state = load();
      render();
    }
  });

  function requestPersistence() {
    navigator.storage?.persist?.().catch(() => {});
  }

  // ===========================================================================
  // Navigation & events
  // ===========================================================================

  function go(name) {
    screen = name;
    document.querySelectorAll('.screen').forEach((s) => {
      s.hidden = s.id !== `screen-${name}`;
    });
    document.querySelectorAll('.tab').forEach((t) => {
      if (t.dataset.screen === name) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
      t.classList.toggle('is-active', t.dataset.screen === name);
    });
    window.scrollTo({ top: 0 });
  }

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => go(t.dataset.screen)));
  $('#fab-add').addEventListener('click', () => {
    if (!getMonth(viewMonth)) {
      toast('Сначала начните учёт с этого месяца');
      return;
    }
    formExpense();
  });
  $('#prev-month').addEventListener('click', () => {
    viewMonth = shiftMonth(viewMonth, -1);
    render();
  });
  $('#next-month').addEventListener('click', () => {
    viewMonth = shiftMonth(viewMonth, 1);
    getMonth(viewMonth);
    render();
  });
  $('#open-settings').addEventListener('click', openSettings);

  $('#app').addEventListener('click', (e) => {
    const goBtn = e.target.closest('[data-go]');
    if (goBtn) {
      go(goBtn.dataset.go);
      return;
    }
    const filter = e.target.closest('[data-filter]');
    if (filter) {
      txFilter = filter.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((b) => {
        const on = b === filter;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderTxList();
      return;
    }
    const a = e.target.closest('[data-action]');
    if (!a || a.matches('input')) return;
    const id = a.dataset.id;
    const m = getMonth(viewMonth, false);
    switch (a.dataset.action) {
      case 'edit-income': return formIncome();
      case 'edit-account': return formAccount();
      case 'edit-limits': return formLimits();
      case 'add-tx': return formExpense(null, a.dataset.env || null);
      case 'edit-tx': return formExpense(state.tx.find((t) => t.id === id));
      case 'add-housing': return formHousing();
      case 'edit-housing': return formHousing(m?.housing.find((h) => h.id === id));
      case 'add-sub': return formSub();
      case 'edit-sub': return formSub(m?.subs.find((s) => s.id === id));
      case 'add-debt': return formDebt();
      case 'edit-debt': return formDebt(state.debts.find((d) => d.id === id));
      case 'pay-debt': return formDebtPay(id);
      case 'mark-paid': {
        const h = m?.housing.find((x) => x.id === id);
        if (h && !h.paid) {
          snapshot();
          h.paid = true;
          adjustAccount(-num(h.amount), viewMonth);
          commit(`«${h.name}» оплачено`, { undoable: true });
        }
        return;
      }
      case 'start-month':
        startTrackingAt(viewMonth);
        render();
        return;
    }
  });

  $('#app').addEventListener('change', (e) => {
    const el = e.target;
    const m = getMonth(viewMonth, false);
    if (!m) return;
    if (el.dataset.action === 'toggle-housing') {
      const h = m.housing.find((x) => x.id === el.dataset.id);
      if (h) {
        const wasPaid = Boolean(h.paid);
        h.paid = el.checked;
        if (wasPaid !== h.paid) adjustAccount(h.paid ? -num(h.amount) : num(h.amount), viewMonth);
        commit();
      }
    } else if (el.dataset.action === 'toggle-sub') {
      const s = m.subs.find((x) => x.id === el.dataset.id);
      if (s) {
        upsertRecurring('subs', viewMonth, s.id, { name: s.name, amount: s.amount, period: s.period, billingDay: s.billingDay, active: el.checked });
        commit(el.checked ? `«${s.name}» включена` : `«${s.name}» на паузе: −${money(subMonthly(s))}/мес`);
      }
    }
  });

  $('#app').addEventListener('input', (e) => {
    if (e.target.id === 'tx-search') {
      txSearch = e.target.value;
      renderTxList();
    }
  });

  // Refresh "days left" when the app comes back to the foreground on a new day
  let lastDay = todayISO();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && todayISO() !== lastDay) {
      lastDay = todayISO();
      viewMonth = curMonth();
      getMonth(viewMonth);
      render();
    }
  });

  // ===========================================================================
  // Service worker (offline + installable)
  // ===========================================================================

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // ===========================================================================
  // Boot
  // ===========================================================================

  if (state.onboarded) getMonth(viewMonth);
  render();
  if (!state.onboarded) {
    setTimeout(formOnboarding, 250);
  } else if (new URLSearchParams(location.search).get('add') === '1') {
    history.replaceState(null, '', location.pathname);
    setTimeout(() => formExpense(), 150);
  }
})();
