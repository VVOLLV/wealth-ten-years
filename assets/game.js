/* ============================================================
 * 财富十年 · 游戏引擎与界面
 * ============================================================ */
(function () {
  'use strict';

  const D = window.WD;
  const TOTAL = D.TOTAL_MONTHS;
  const FUND_BUY_FEE = 0.0015;
  const FUND_SELL_FEE = 0.005;
  const DEMAND_RATE = 0.003;
  const SAVE_KEY = 'wd10_save_v1';
  const RUNS_KEY = 'wd10_runs_v1';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function ym(m) {
    const y = D.START_YEAR + Math.floor(m / 12);
    const mo = (m % 12) + 1;
    return { y, mo };
  }
  function label(m) {
    const { y, mo } = ym(clamp(m, 0, TOTAL - 1));
    return y + '年' + mo + '月';
  }
  function shortDate(m) {
    const { y, mo } = ym(clamp(m, 0, TOTAL - 1));
    return y + '.' + String(mo).padStart(2, '0');
  }
  function money(n, dec = 0) {
    const neg = n < 0;
    const s = Math.abs(n).toLocaleString('zh-CN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return (neg ? '-¥' : '¥') + s;
  }
  function signedMoney(n, dec = 0) {
    return (n > 0 ? '+' : '') + money(n, dec);
  }
  function compact(n) {
    const a = Math.abs(n);
    if (a >= 1e8) return (n / 1e8).toFixed(2) + '亿';
    if (a >= 1e4) return (n / 1e4).toFixed(a >= 1e6 ? 0 : 1) + '万';
    return Math.round(n).toLocaleString('zh-CN');
  }
  function pct(n, dec = 1) {
    return (n > 0 ? '+' : '') + n.toFixed(dec) + '%';
  }
  function pctPlain(n, dec = 1) {
    return n.toFixed(dec) + '%';
  }
  function annualRateForYear(y) {
    return D.CASH_RATE[y] != null ? D.CASH_RATE[y] : 1.2;
  }

  const INVEST_ASSETS = (function () {
    const out = {
      hs300: { name: '沪深300', base: D.INDEX_START, data: D.INDEX_MONTHLY, ohlc: D.ASSET_OHLC.hs300, preHistory: (D.ASSET_META.hs300 && D.ASSET_META.hs300.preHistory) || [], color: '#0071e3', decimals: 0, note: '宽基指数', availableFrom: 0 }
    };
    Object.keys(D.ALT_PRODUCTS).forEach((key) => {
      const meta = D.ALT_PRODUCTS[key];
      if (key === 'project') return;
      if (key === 'futures') {
        out.futures = { name: '黄金期货', base: (D.ASSET_META.gold && D.ASSET_META.gold.base) || 270, data: D.ASSET_RETURNS.gold || D.GOLD_MONTHLY, ohlc: D.ASSET_OHLC.gold, preHistory: (D.ASSET_META.gold && D.ASSET_META.gold.preHistory) || [], color: '#ff9500', decimals: 1, note: '标的金价 · 5 倍杠杆', availableFrom: 0 };
        return;
      }
      const m = D.ASSET_META[key] || {};
      let decimals = 3;
      if (key === 'hs300' || key === 'hstech') decimals = 0;
      else if (key === 'zz500') decimals = 2;
      else if (key === 'gold') decimals = 1;
      else if (key === 'silver') decimals = 2;
      else if (key === 'bond') decimals = 3;
      out[key] = {
        name: meta.short || meta.name,
        base: m.base || 100,
        data: D.ASSET_RETURNS[key] || [],
        ohlc: D.ASSET_OHLC[key] || null,
        preHistory: m.preHistory || [],
        color: meta.color,
        decimals,
        note: meta.group || '',
        availableFrom: m.availableFrom || 0
      };
    });
    return out;
  })();

  /* ---------------- 状态 ---------------- */
  let state = null;
  let busy = false;
  let fastMode = false;
  let seq = 0;
  let investAsset = 'hs300';
  let sidebarCollapsed = false;

  function createState(name) {
    seq = 0;
    return {
      version: 10,
      runId: 'run-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      archived: false,
      name: name || '',
      month: 0,
      cash: 100000,
      wealth: 0,
      wealthInterest: 0,
      deposits: [],
      depositPending: 0,
      p2p: 0,
      alt: Object.keys(D.ALT_PRODUCTS).reduce((o, k) => { o[k] = 0; return o; }, { projectStart: null, projectUnlock: null }),
      altCost: Object.keys(D.ALT_PRODUCTS).reduce((o, k) => { o[k] = 0; return o; }, {}),
      altRealized: 0,
      lastTakeProfit: null,
      fundUnits: 0,
      fundCost: 0,
      fundRealized: 0,
      indexNav: D.NAV_START,
      house: null,
      life: { married: false, car: false, child: false, house: false, travel: 0 },
      lifePoints: 0,
      plan: { dca: 2500, investments: [{ key: 'hs300', amount: 2500 }], cash: 50, stable: 50, stableTarget: 'wealth', takeProfit: 0 },
      returnMode: 'reinvest',
      flows: [{ m: 0, amount: 100000 }],
      contributed: 100000,
      history: [],
      annual: [],
      yearStart: null,
      yearStartStats: null,
      yearIncome: 0,
      yearLiving: 0,
      yearMajor: 0,
      logs: [],
      choices: [],
      stats: {
        monthsPlayed: 0, fundBuyCount: 0, fundSellCount: 0, dcaMonths: 0, planMonths: 0,
        panicSells: 0, chaseBuys: 0, dipBuys: 0, earlyWithdrawals: 0, forcedLiquidations: 0,
        fundShareSum: 0, maxFundShare: 0, cashMonthsSum: 0, expenseSum: 0,
        interestEarned: 0, dividendsReceived: 0, fundFees: 0, lifeSpent: 0, p2pLoss: 0, p2pInvested: 0,
        fundHoldingMonths: 0, stockMonths: 0,
        altShareSum: 0, maxAltShare: 0, altBuyCount: 0, altSellCount: 0, futuresBlowups: 0, takeProfitCount: 0
      },
      flags: { p2pWait: false, p2pDone: false, onlineBanLogged: false },
      pendingEvent: null,
      resolved: [],
      curFlow: null,
      monthExternalFlow: 0,
      finished: false,
      startedAt: Date.now()
    };
  }

  function calcs() {
    const depVal = state.deposits.reduce((s, d) => s + depositValue(d), 0);
    const fundVal = state.fundUnits * state.indexNav;
    const alt = state.alt || {};
    const altVal = Object.keys(D.ALT_PRODUCTS).reduce((sum, k) => sum + (alt[k] || 0), 0);
    const financial = state.cash + state.wealth + state.depositPending + depVal + state.p2p + fundVal + altVal;
    const houseEquity = state.house ? Math.max(0, state.house.value - state.house.loan) : 0;
    return {
      depVal, fundVal, altVal, alt, financial,
      houseEquity,
      netWorth: financial + houseEquity,
      stableVal: state.wealth + state.depositPending + depVal + state.p2p
    };
  }
  function netWorth() { return calcs().netWorth; }
  function fundValue() { return state.fundUnits * state.indexNav; }
  function depositValue(d) {
    const elapsed = clamp(state.month - d.start, 0, 36);
    return d.principal * (1 + (d.rate / 100) * (elapsed / 12));
  }
  function depositName(d) {
    return d.channel === 'online' ? '互联网存款' : '三年定存';
  }
  function onlineDepositOpen() {
    return state.month <= 35;
  }
  function depositMatureValue(d) { return d.principal * (1 + (d.rate / 100) * 3); }
  function monthlyExpense() {
    const { y } = ym(clamp(state.month, 0, TOTAL - 1));
    let v = D.LIVING[y] - (state.house ? D.RENT : 0) + (state.life.car ? 1200 : 0) + (state.life.child ? 3000 : 0);
    if (state.house) v += state.house.payment;
    return v;
  }
  function snapshot(m) {
    const c = calcs();
    return {
      m,
      cash: state.cash,
      wealth: state.wealth,
      depositPending: state.depositPending,
      depositVal: c.depVal,
      p2p: state.p2p,
      fundVal: c.fundVal,
      altVal: c.altVal,
      gold: c.alt.gold || 0,
      silver: c.alt.silver || 0,
      zz500: c.alt.zz500 || 0,
      nasdaq: c.alt.nasdaq || 0,
      futures: c.alt.futures || 0,
      project: c.alt.project || 0,
      financial: c.financial,
      houseEquity: c.houseEquity,
      netWorth: c.netWorth,
      contributed: state.contributed,
      externalFlow: state.monthExternalFlow,
      fundShare: c.financial > 1 ? c.fundVal / c.financial : 0,
      altShare: c.financial > 1 ? c.altVal / c.financial : 0,
      indexNav: state.indexNav
    };
  }

  /* ---------------- 日志 / 提示 ---------------- */
  function log(text, type = 'info', opts = {}) {
    state.logs.push({ m: state.month, type, text, major: !!opts.major, annual: !!opts.annual });
    if (state.logs.length > 600) state.logs.splice(0, state.logs.length - 600);
  }
  function toast(text, tone = '') {
    const root = $('#toast-root');
    if (!root) return;
    root.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'toast ' + tone;
    el.textContent = text;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  /* ---------------- 资金操作 ---------------- */
  function addFund(amount, opts = {}) {
    amount = Math.max(0, amount);
    if (amount < 0.01) return 0;
    const fee = amount * FUND_BUY_FEE;
    const invested = amount - fee;
    const units = invested / state.indexNav;
    state.fundUnits += units;
    state.fundCost += amount;
    state.stats.fundFees += fee;
    if (!opts.auto) {
      state.stats.fundBuyCount++;
      const last = state.month > 0 ? D.INDEX_MONTHLY[state.month - 1] : null;
      const t3 = trailingReturn(3);
      if (last != null && last <= -4) {
        state.stats.dipBuys++;
        log('市场下跌后，你加仓了 ' + money(amount) + '。', 'trade');
      } else if (t3 != null && t3 >= 12) {
        state.stats.chaseBuys++;
        log('市场情绪火热，你追加了 ' + money(amount) + '。', 'trade');
      } else {
        log('你买入沪深300指数基金 ' + money(amount) + '（含申购费 ' + money(fee, 0) + '）。', 'trade');
      }
    }
    return units;
  }

  function sellFundGross(gross, opts = {}) {
    const value = fundValue();
    gross = Math.min(gross, value);
    if (gross <= 0.01) return 0;
    const units = gross / state.indexNav;
    const costPortion = value > 0 ? state.fundCost * (gross / value) : 0;
    const fee = gross * FUND_SELL_FEE;
    const proceeds = gross - fee;
    state.fundUnits = Math.max(0, state.fundUnits - units);
    state.fundCost = Math.max(0, state.fundCost - costPortion);
    state.fundRealized += proceeds - costPortion;
    state.stats.fundFees += fee;
    if (!opts.auto) {
      state.stats.fundSellCount++;
      const last = state.month > 0 ? D.INDEX_MONTHLY[state.month - 1] : null;
      if (last != null && last <= -4) {
        state.stats.panicSells++;
        log('你在下跌后卖出了 ' + money(gross) + ' 的长钱。', 'warn');
      } else {
        log('你卖出沪深300指数基金 ' + money(gross) + '，到账 ' + money(proceeds) + '。', 'trade');
      }
    }
    return proceeds;
  }

  /**
   * 把 amount 从各账户「变」到活钱。不动 p2p。
   * 活钱部分只做额度占用，不重复加减。
   */
  function raiseCash(amount, opts = {}) {
    let remaining = amount;
    const parts = { cash: 0, wealth: 0, fund: 0, alt: 0, deposit: 0, project: 0, pending: 0 };
    const fromCash = Math.min(Math.max(0, state.cash), remaining);
    parts.cash = fromCash;
    remaining -= fromCash;

    if (remaining > 0.5 && state.wealth > 0) {
      const take = Math.min(state.wealth, remaining);
      state.wealth -= take;
      state.cash += take;
      parts.wealth += take;
      remaining -= take;
    }
    if (remaining > 0.5 && state.depositPending > 0.5) {
      const take = Math.min(state.depositPending, remaining);
      state.depositPending -= take;
      state.cash += take;
      parts.pending += take;
      remaining -= take;
    }
    if (remaining > 0.5 && fundValue() > 0.5) {
      const grossNeeded = remaining / (1 - FUND_SELL_FEE);
      const gross = Math.min(fundValue(), grossNeeded);
      const proceeds = sellFundGross(gross, { auto: true });
      state.cash += proceeds;
      parts.fund += proceeds;
      remaining -= proceeds;
    }
    if (remaining > 0.5) {
      for (const key of Object.keys(D.ALT_PRODUCTS)) {
        if (key === 'futures' || key === 'project') continue;
        if (remaining <= 0.5) break;
        const v = state.alt[key] || 0;
        if (v <= 0.5) continue;
        const take = Math.min(v, remaining / 0.995);
        const net = take * 0.995;
        reduceAltCost(key, v, take, net);
        state.alt[key] = Math.max(0, v - take);
        state.cash += net;
        parts.alt += net;
        remaining -= net;
      }
    }
    if (remaining > 0.5 && state.alt.futures > 0.5) {
      const v = state.alt.futures;
      const take = Math.min(v, remaining / 0.998);
      const net = take * 0.998;
      reduceAltCost('futures', v, take, net);
      state.alt.futures = Math.max(0, v - take);
      state.cash += net;
      parts.alt += net;
      remaining -= net;
    }
    if (remaining > 0.5 && state.deposits.length) {
      const sorted = state.deposits.slice().sort((a, b) => a.principal - b.principal);
      for (const d of sorted) {
        if (remaining <= 0.5) break;
        const v = depositValue(d);
        state.deposits = state.deposits.filter((x) => x.id !== d.id);
        state.cash += v;
        parts.deposit += v;
        remaining -= v;
        state.stats.earlyWithdrawals++;
        log('为应急提前支取了 ' + fmtShort(d.principal) + ' 的' + depositName(d) + '，利息按活期计算。', 'warn');
      }
    }
    if (remaining > 0.5 && state.alt.project > 0.5) {
      const v = state.alt.project;
      const locked = state.alt.projectUnlock != null && state.month < state.alt.projectUnlock;
      const factor = locked ? 0.95 : 1;
      const take = Math.min(v, remaining / factor);
      const net = take * factor;
      reduceAltCost('project', v, take, net);
      state.alt.project = Math.max(0, v - take);
      state.cash += net;
      parts.project += net;
      remaining -= net;
      if (locked) log('大项目未到期，提前退出扣了 5% 违约金。', 'warn');
    }
    if (remaining > 0.5 && opts.forced) {
      state.stats.forcedLiquidations++;
    }
    return { raised: amount - remaining, parts, shortfall: Math.max(0, remaining) };
  }

  function canPay(amount) {
    const c = calcs();
    const a = c.alt;
    const projectFactor = (a.project > 0 && state.alt.projectUnlock != null && state.month < state.alt.projectUnlock) ? 0.95 : 1;
    const altLiquid = Object.keys(D.ALT_PRODUCTS).reduce((sum, k) => {
      if (k === 'futures') return sum + (a[k] || 0) * 0.998;
      if (k === 'project') return sum + (a[k] || 0) * projectFactor;
      return sum + (a[k] || 0) * 0.995;
    }, 0);
    return state.cash + state.wealth + state.depositPending + c.depVal + c.fundVal * (1 - FUND_SELL_FEE) + altLiquid >= amount - 0.5;
  }

  function payCost(amount, reason, opts = {}) {
    if (amount <= 0) return true;
    if (!canPay(amount)) {
      toast('资金不足，无法支付' + (reason ? '「' + reason + '」' : ''), 'danger');
      return false;
    }
    const r = raiseCash(amount);
    if (r.shortfall > 1) {
      toast('资金不足，无法支付' + (reason ? '「' + reason + '」' : ''), 'danger');
      return false;
    }
    state.cash -= amount;
    state.contributed -= amount;
    state.yearMajor += amount;
    state.flows.push({ m: state.month, amount: -amount });
    state.monthExternalFlow -= amount;
    state.stats.lifeSpent += amount;
    const src = sourceText(r.parts);
    log((reason ? reason + '：' : '') + '支出 ' + money(amount) + (src ? '（' + src + '）' : '') + '。', 'life', { major: !!opts.major });
    return true;
  }

  function sourceText(parts) {
    const arr = [];
    if (parts.cash > 1) arr.push('活钱 ' + fmtShort(parts.cash));
    if (parts.wealth > 1) arr.push('理财 ' + fmtShort(parts.wealth));
    if (parts.fund > 1) arr.push('基金 ' + fmtShort(parts.fund));
    if (parts.alt > 1) arr.push('可选 ' + fmtShort(parts.alt));
    if (parts.pending > 1) arr.push('定存待存 ' + fmtShort(parts.pending));
    if (parts.deposit > 1) arr.push('存款 ' + fmtShort(parts.deposit));
    if (parts.project > 1) arr.push('大项目 ' + fmtShort(parts.project));
    return arr.join(' + ');
  }
  function fmtShort(n) {
    if (Math.abs(n) >= 10000) return (n / 10000).toFixed(n % 10000 === 0 ? 0 : 1) + '万';
    return Math.round(n).toLocaleString('zh-CN');
  }

  function createDeposit(principal, opts = {}) {
    if (principal < 0.01) return null;
    const { y } = ym(state.month);
    const channel = opts.channel || 'bank';
    const rate = channel === 'online'
      ? (D.ONLINE_DEPOSIT_RATE[y] || 4.2)
      : (D.DEPOSIT_RATE[y] || 1.8);
    const d = {
      id: ++seq,
      principal,
      rate,
      start: state.month,
      end: state.month + 36,
      channel,
      auto: !!opts.auto
    };
    state.deposits.push(d);
    if (!opts.silent) log('存入' + depositName(d) + ' ' + money(principal) + '，年利率 ' + rate.toFixed(2) + '%。', 'trade');
    return d;
  }

  function breakDeposit(id, opts = {}) {
    const d = state.deposits.find((x) => x.id === id);
    if (!d) return;
    const months = clamp(state.month - d.start, 0, 36);
    const value = d.principal * (1 + DEMAND_RATE * months / 12);
    state.deposits = state.deposits.filter((x) => x.id !== id);
    state.cash += value;
    state.stats.interestEarned += value - d.principal;
    state.stats.earlyWithdrawals++;
    const lost = d.principal * (d.rate / 100) * (months / 12) - d.principal * DEMAND_RATE * (months / 12);
    log('提前支取' + depositName(d) + ' ' + money(d.principal) + '，损失利息约 ' + money(Math.max(0, lost)) + '。', 'warn');
    if (!opts.silent) toast('存款已提前支取，利息按活期计', '');
  }

  /* ---------------- 月度循环 ---------------- */
  function startMonth() {
    const m = state.month;
    const { y, mo } = ym(m);
    const salary = D.SALARY[y] || 12000;
    const bonus = mo === 12 ? Math.round(salary * 1.5) : 0;
    const living = D.LIVING[y] - (state.house ? D.RENT : 0) + (state.life.car ? 1200 : 0) + (state.life.child ? 3000 : 0);
    const mortgage = state.house ? state.house.payment : 0;
    state.yearIncome += salary + bonus;
    state.yearLiving += living + mortgage;

    state.cash += salary + bonus;
    state.cash -= living + mortgage;

    if (state.cash < -0.5) {
      const need = -state.cash;
      state.cash = 0;
      const r = raiseCash(need, { forced: true });
      state.cash -= need;
      if (r.shortfall > 1) {
        log('这个月入不敷出，且可动用资产不足，账户出现缺口。', 'warn', { major: true });
      } else {
        log('这个月入不敷出，被动动用了 ' + fmtShort(need) + ' 的其他资产。', 'warn');
      }
    }

    const surplus = salary + bonus - living - mortgage;
    state.monthExternalFlow = surplus;
    state.contributed += surplus;
    state.flows.push({ m, amount: surplus });

    if (surplus > 0) {
      const list = dcaInvestments().filter((item) => item.key === 'hs300' || state.month >= ((D.ALT_PRODUCTS[item.key] || {}).availableFrom || 0));
      const desired = list.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const actual = Math.min(surplus, desired);
      const scale = desired > 0 ? actual / desired : 0;
      const remaining = Math.max(0, surplus - actual);
      const toStable = remaining * (state.plan.stable || 0) / 100;
      state.cash -= (actual + toStable);
      if (desired > 0 && scale < 0.999) {
        log('本月结余不足以覆盖定投，已按比例缩减到 ' + money(actual) + '。', 'warn');
      }
      if (actual > 0.5) {
        list.forEach((item) => {
          const amt = item.amount * scale;
          if (amt < 0.5) return;
          if (item.key === 'hs300') addFund(amt, { auto: true });
          else buyAltMonthly(item.key, amt);
        });
        state.stats.dcaMonths++;
        if (list.length > 1) {
          log('本月自动买入：' + list.map((item) => dcaAssetName(item.key) + ' ' + money(item.amount * scale)).join(' / ') + '。', 'trade');
        }
      }
      if (toStable > 0.5) {
        if (state.plan.stableTarget === 'deposit') {
          state.depositPending += toStable;
          if (state.depositPending >= 10000) {
            const p = Math.floor(state.depositPending);
            createDeposit(p, { auto: true, silent: true });
            state.depositPending -= p;
          }
        } else {
          state.wealth += toStable;
        }
      }
    }
    state.stats.planMonths++;

    if (state.house && state.house.loan > 0) {
      const interest = state.house.loan * state.house.rate / 12;
      const principal = Math.min(state.house.payment - interest, state.house.loan);
      state.house.loan = Math.max(0, state.house.loan - principal);
      state.house.interestPaid = (state.house.interestPaid || 0) + interest;
    }

    state.curFlow = {
      salary, bonus, living, mortgage, surplus,
      rent: !state.house,
      car: state.life.car,
      child: state.life.child
    };

    if (bonus > 0) log('年终奖到账 ' + money(bonus) + '。', 'income');
    if (m === 36 && !state.flags.onlineBanLogged) {
      state.flags.onlineBanLogged = true;
      log('互联网存款新规落地：平台不得再销售，存量到期自然结清。你手机里的高息入口变成了灰色。', 'warn', { major: true });
    }

    checkEvent();
  }

  function checkEvent() {
    const ev = D.EVENTS[state.month];
    if (!ev) return;
    if (state.resolved.indexOf(ev.id) >= 0) return;
    if (ev.condition && !ev.condition(state)) return;
    state.pendingEvent = state.month;
  }

  function applyMarket(m) {
    const { y, mo } = ym(m);
    const cashRate = (D.CASH_RATE[y] || 1.2) / 100 / 12;
    const interest = state.cash * cashRate;
    state.cash += interest;
    state.stats.interestEarned += interest;

    const wRate = ((D.WEALTH_RATE[y] || 2) / 100 / 12) + (D.WEALTH_EXTRA[m] || 0) / 100 + Math.sin(m * 2.37) * 0.0006;
    const wInt = state.wealth * wRate;
    if (state.returnMode === 'cash' && wInt > 0) {
      state.cash += wInt;
      state.wealthInterest = (state.wealthInterest || 0) + wInt;
      state.stats.interestEarned += wInt;
      state.stats.dividendsReceived += wInt;
    } else {
      state.wealth += wInt;
      state.wealthInterest = (state.wealthInterest || 0) + wInt;
      state.stats.interestEarned += wInt;
    }

    state.p2p *= 1 + 0.09 / 12;

    const r = D.INDEX_MONTHLY[m] / 100;
    if (state.returnMode === 'cash' && r > 0) {
      const fundGain = fundValue() * r;
      state.cash += fundGain;
      state.fundRealized = (state.fundRealized || 0) + fundGain;
      state.stats.dividendsReceived += fundGain;
    } else {
      state.indexNav *= 1 + r;
    }

    const goldR = (D.GOLD_MONTHLY[m] || 0) / 100;
    const silverR = (D.SILVER_MONTHLY[m] || 0) / 100;
    Object.keys(D.ASSET_RETURNS).forEach((key) => {
      if (state.alt[key] > 0.5) {
        const rate = ((D.ASSET_RETURNS[key] || [])[m] || 0) / 100;
        const gain = state.alt[key] * rate;
        if (state.returnMode === 'cash' && gain > 0) {
          state.cash += gain;
          state.altRealized = (state.altRealized || 0) + gain;
          state.stats.dividendsReceived += gain;
        } else {
          state.alt[key] *= 1 + rate;
        }
      }
    });
    if (state.alt.futures > 0.5) {
      const beforeFutures = state.alt.futures;
      const pnl = state.alt.futures * goldR * D.FUTURES_LEVERAGE;
      state.alt.futures += pnl;
      if (state.alt.futures <= 0) {
        reduceAltCost('futures', beforeFutures, beforeFutures, 0);
        state.alt.futures = 0;
        state.stats.futuresBlowups++;
        log('黄金期货爆仓：5 倍杠杆放大了亏损，保证金归零。', 'warn', { major: true });
      }
    }
    if (state.alt.project > 0.5) {
      const projectInt = state.alt.project * (D.PROJECT_RATE / 100 / 12);
      if (state.returnMode === 'cash') {
        state.cash += projectInt;
        state.stats.dividendsReceived += projectInt;
      } else {
        state.alt.project += projectInt;
      }
      state.stats.interestEarned += projectInt;
    }

    if (state.plan.takeProfit > 0 && state.fundCost > 0.5 && fundValue() > 0.5) {
      const profitPct = (fundValue() - state.fundCost) / state.fundCost * 100;
      const last = state.lastTakeProfit == null ? -999 : state.lastTakeProfit;
      if (profitPct >= state.plan.takeProfit && (state.month - last) >= 12) {
        const gross = fundValue() * 0.5;
        if (gross > 0.5) {
          const proceeds = sellFundGross(gross, { auto: true });
          state.cash += proceeds;
          state.lastTakeProfit = state.month;
          state.stats.takeProfitCount = (state.stats.takeProfitCount || 0) + 1;
          log('止盈触发：长钱收益 +' + Math.round(profitPct) + '%，达到 +' + state.plan.takeProfit + '% 止盈线，自动卖出一半，' + money(proceeds) + ' 落袋为安。', 'trade', { major: true });
        }
      }
    }

    if (state.house && mo === 12) {
      const drift = { 2023: -0.02, 2024: -0.04, 2025: -0.03, 2026: -0.02 }[y];
      if (drift) state.house.value *= 1 + drift;
    }

    if (Math.abs(D.INDEX_MONTHLY[m]) >= 5) {
      log('沪深300 本月 ' + pct(D.INDEX_MONTHLY[m]) + '，长钱账户 ' + money(fundValue()) + '。', 'market');
    }
  }

  function matureDeposits(m) {
    const done = state.deposits.filter((d) => d.end <= m);
    if (!done.length) return;
    for (const d of done) {
      const v = depositMatureValue(d);
      state.cash += v;
      state.stats.interestEarned += v - d.principal;
      state.deposits = state.deposits.filter((x) => x.id !== d.id);
      log(depositName(d) + '到期，' + money(d.principal) + ' 本金 + ' + money(v - d.principal) + ' 利息回到活钱。', 'income', { major: v - d.principal > 5000 });
    }
  }

  function recordMonthStats() {
    const s = snapshot(state.month);
    const exp = Math.max(1, monthlyExpense());
    state.stats.fundShareSum += s.fundShare;
    state.stats.maxFundShare = Math.max(state.stats.maxFundShare, s.fundShare);
    state.stats.altShareSum += s.altShare || 0;
    state.stats.maxAltShare = Math.max(state.stats.maxAltShare, s.altShare || 0);
    state.stats.cashMonthsSum += Math.max(0, s.cash) / exp;
    state.stats.expenseSum += exp;
    if (s.fundVal > 1) state.stats.fundHoldingMonths++;
    state.stats.monthsPlayed++;
  }

  function annualStatsDelta(a, b) {
    const d = {};
    Object.keys(b || {}).forEach((k) => {
      if (typeof b[k] === 'number') {
        d[k] = (b[k] || 0) - (a && typeof a[k] === 'number' ? a[k] : 0);
      }
    });
    return d;
  }

  function annualLogLine(logs, re) {
    const l = logs.find((x) => re.test(x.text));
    return l ? label(l.m) + '：' + l.text : '';
  }

  function recordAnnual(m) {
    const end = snapshot(m);
    let start = state.yearStart;
    if (!start) {
      const first = state.history.find((h) => ym(h.m).y === ym(m).y);
      start = first || { ...end };
    }
    const startStats = state.yearStartStats || state.stats;
    const d = annualStatsDelta(startStats, state.stats);
    const netSavings = end.contributed - start.contributed;
    const netChange = end.netWorth - start.netWorth;
    const investmentGain = netChange - netSavings;
    const interestGain = d.interestEarned || 0;
    const marketGain = investmentGain - interestGain;
    const income = state.yearIncome;
    const living = state.yearLiving;
    const major = state.yearMajor;
    const cashRatio = end.financial > 1 ? end.cash / end.financial : 0;
    const altShare = end.financial > 1 ? end.altVal / end.financial : 0;
    const coverage = end.cash / Math.max(1, monthlyExpense());
    const fromM = start.m + (state.annual.length ? 1 : 0);
    const yearLogs = state.logs.filter((l) => l.m >= fromM && l.m <= m);

    const mistakes = [];
    const wins = [];
    const pushMistake = (text) => { if (text) mistakes.push(text); };

    if (d.panicSells > 0) {
      const l = annualLogLine(yearLogs, /赎回|卖出/);
      pushMistake('在市场下跌时赎回了长钱' + (l ? '——' + l : '') + '。');
    }
    if (d.chaseBuys > 0) {
      pushMistake('追涨买入 ' + d.chaseBuys + ' 次，买在了上涨之后' + (annualLogLine(yearLogs, /买入指数基金|申购/) ? '——' + annualLogLine(yearLogs, /买入指数基金|申购/) : '') + '。');
    }
    if (d.p2pInvested > 0) {
      pushMistake('把 ' + money(d.p2pInvested) + ' 投进了年化 9% 的高收益理财' + (annualLogLine(yearLogs, /高收益理财/) ? '——' + annualLogLine(yearLogs, /高收益理财/) : '') + '。');
    }
    if (d.p2pLoss > 0.5) {
      pushMistake('高收益理财实际亏损 ' + money(d.p2pLoss) + '，所谓“稳钱”并不稳。');
    }
    if (d.futuresBlowups > 0) {
      pushMistake('黄金期货爆仓 ' + d.futuresBlowups + ' 次，杠杆把亏损放大了。');
    }
    if (d.fundFees > 500 || (d.fundBuyCount + d.fundSellCount) >= 6) {
      pushMistake('交易太频繁：全年基金买卖 ' + (d.fundBuyCount + d.fundSellCount) + ' 次，申赎费用 ' + money(d.fundFees) + '。');
    }
    if (state.plan.dca > 0 && end.fundVal > 0.5 && d.dcaMonths < 12) {
      pushMistake('有 ' + Math.max(0, 12 - d.dcaMonths) + ' 个月没有执行定投，计划被情绪打断了。');
    }
    if (cashRatio > 0.4 || coverage > 12) {
      pushMistake('年末现金覆盖 ' + coverage.toFixed(1) + ' 个月开支' + (cashRatio > 0.4 ? '（占理财资产 ' + Math.round(cashRatio * 100) + '%）' : '') + '，超过 6 个月的部分没有参与长期配置。');
    }
    if (altShare > 0.3) {
      pushMistake('可选投资占到 ' + Math.round(altShare * 100) + '%，波动和流动性风险偏高。');
    }
    if (d.forcedLiquidations > 0) {
      pushMistake('被迫变现 ' + d.forcedLiquidations + ' 次，现金储备没有覆盖突发支出。');
    }
    if (coverage < 3 && end.financial > 0.5) {
      pushMistake('年末现金只覆盖 ' + coverage.toFixed(1) + ' 个月开支，应急金偏薄。');
    }
    if (d.earlyWithdrawals > 0) {
      pushMistake('提前支取存款 ' + d.earlyWithdrawals + ' 次，损失了原本的定期利息。');
    }

    if (d.dcaMonths >= 12) wins.push('全年 12 个月坚持定投。');
    if (d.panicSells === 0 && end.fundVal > 0.5) wins.push('没有在下跌中清仓长钱。');
    if (d.takeProfitCount > 0) wins.push('止盈 ' + d.takeProfitCount + ' 次，把一部分收益落袋为安。');
    if (coverage >= 6 && coverage <= 12) wins.push('年末现金覆盖 ' + coverage.toFixed(1) + ' 个月开支。');
    if (d.dipBuys > 0) wins.push('下跌时加仓 ' + d.dipBuys + ' 次。');
    if (!wins.length) wins.push('今年没有特别突出的操作。先把固定定投坚持住，就是进步。');

    let advice = '保持定投，年底检查一次现金、长钱和可选投资。';
    if (d.panicSells > 0) advice = '下跌时先看计划，不要用赎回代替判断；把买入和止盈交给事先写好的规则。';
    else if (d.chaseBuys > 0) advice = '别在上涨后追加；把买入交给固定定投，减少择时。';
    else if (d.p2pInvested > 0 || d.p2pLoss > 0.5) advice = '高收益理财不是稳钱；先看底层资产和退出机制。';
    else if (d.futuresBlowups > 0) advice = '杠杆仓位不超过总资产的 5%，并且先设好止损。';
    else if (d.fundFees > 500 || (d.fundBuyCount + d.fundSellCount) >= 6) advice = '宽基不需要频繁进出；一年交易几次就够了。';
    else if (state.plan.dca > 0 && end.fundVal > 0.5 && d.dcaMonths < 12) advice = '先把定投改成固定金额，保证每月自动执行，不靠情绪。';
    else if (cashRatio > 0.4 || coverage > 12) advice = '把超过 6 个月开支的活钱分批配置到长钱，别让现金拖累长期收益。';
    else if (altShare > 0.3) advice = '可选投资控制在 10%—20%，它只是一个小仓位，不是发动机。';
    else if (coverage < 6 || d.forcedLiquidations > 0) advice = '先补 3—6 个月应急金，再谈投资。';
    else if (d.earlyWithdrawals > 0) advice = '存款提前支取会损失利息；锁定期内别放急用的钱。';

    const entry = {
      year: ym(m).y,
      netWorth: end.netWorth,
      contributed: end.contributed,
      financial: end.financial,
      fundShare: end.fundShare,
      start,
      end,
      income,
      living,
      major,
      netSavings,
      netChange,
      investmentGain,
      interestGain,
      marketGain,
      cashRatio,
      altShare,
      coverage,
      stats: d,
      mistakes,
      wins,
      advice
    };
    state.annual.push(entry);
    state.yearStart = end;
    state.yearStartStats = { ...state.stats };
    state.yearIncome = 0;
    state.yearLiving = 0;
    state.yearMajor = 0;
    return entry;
  }

  function advanceMonth(opts = {}) {
    if (state.pendingEvent != null || state.month >= TOTAL) return;
    const m = state.month;
    applyMarket(m);
    matureDeposits(m);
    recordMonthStats();

    let annualEntry = null;
    if (ym(m).mo === 12) {
      annualEntry = recordAnnual(m);
      log(ym(m).y + ' 年结束，净资产 ' + money(netWorth()) + '，当年投资收益 ' + signedMoney(annualEntry.investmentGain) + '。', 'income', { annual: true, major: true });
    }

    state.history.push(snapshot(m));
    state.month++;

    if (state.month >= TOTAL) {
      save();
      finishGame();
      return;
    }

    startMonth();
    if (!opts.silent) renderAll();
    save();
    if (annualEntry && !opts.silent) {
      setTimeout(() => openAnnualReport(annualEntry), 300);
      return;
    }
    if (state.pendingEvent != null && !opts.silent) {
      setTimeout(openPendingEvent, 260);
    }
    return annualEntry || null;
  }

  function trailingReturn(months) {
    if (state.month < months) return null;
    let r = 1;
    for (let i = state.month - months; i < state.month; i++) r *= 1 + D.INDEX_MONTHLY[i] / 100;
    return (r - 1) * 100;
  }

  /* ---------------- 事件 ---------------- */
  function openPendingEvent() {
    if (state.pendingEvent == null || state.finished) return;
    const m = state.pendingEvent;
    const ev = D.EVENTS[m];
    if (!ev) { state.pendingEvent = null; return; }

    const liquid = state.cash + state.wealth + state.depositPending + calcs().depVal + fundValue() * (1 - FUND_SELL_FEE);
    const HOUSE_NEED = 450000 + 23250;
    const HOUSE_BUFFER = 20000;
    let houseShortfall = 0;
    let body = ev.body;

    if (ev.id === 'house_2023') {
      houseShortfall = Math.max(0, HOUSE_NEED + HOUSE_BUFFER - liquid);
      body += '<div class="event-requirement' + (houseShortfall > 0 ? ' short' : '') + '">' +
        '首付 + 税费共需 <b>' + money(HOUSE_NEED) + '</b>，另建议保留 <b>' + money(HOUSE_BUFFER) + '</b> 应急金。<br>' +
        '你当前可动用 <b>' + money(liquid) + '</b>' +
        (houseShortfall > 0
          ? '，还差 <b>' + money(houseShortfall) + '</b>。'
          : '，足够支付，支付后约剩 <b>' + money(Math.max(0, liquid - HOUSE_NEED)) + '</b>。') +
        '</div>';
    }

    const options = ev.options.map((opt) => {
      let disabled = false;
      if (opt.cost != null && !canPay(opt.cost)) disabled = true;
      if (ev.id === 'house_2023' && opt.effect === 'house_buy' && !canBuyHouse()) disabled = true;
      let note = opt.note;
      if (ev.id === 'house_2023' && opt.effect === 'house_buy') {
        note = houseShortfall > 0
          ? '还差 ' + money(houseShortfall) + '（含建议的 2 万应急金）'
          : '首付 45 万 + 税费 2.3 万 · 支付后约剩 ' + money(Math.max(0, liquid - HOUSE_NEED));
      }
      return { opt, disabled, note };
    });

    const summary = ev.id === 'house_2023' ? '' : '<div class="modal-summary">' +
      '<div><span>当前活钱</span><strong>' + money(state.cash) + '</strong></div>' +
      '<div><span>可动用资金</span><strong>' + money(liquid) + '</strong></div>' +
      '</div>';

    const modal = openModal({
      kicker: ev.kicker,
      glyph: ev.glyph,
      glyphTone: ev.tone,
      title: ev.title,
      body: body + summary,
      dismissible: false,
      options: options.map(({ opt, disabled, note }) => ({
        label: opt.label,
        note,
        disabled,
        onClick: () => resolveEvent(ev, opt)
      }))
    });
    return modal;
  }

  function canBuyHouse() {
    return !state.house && canPay(450000 + 23250 + 20000);
  }

  function resolveEvent(ev, opt) {
    const m = state.month;
    state.resolved.push(ev.id);
    state.pendingEvent = null;
    state.choices.push({ m, title: ev.title, label: opt.label });

    switch (opt.effect) {
      case 'p2p_exit80': {
        const before = state.p2p;
        const got = before * 0.8;
        state.cash += got;
        state.p2p = 0;
        state.stats.p2pLoss += before - got;
        state.flags.p2pDone = true;
        log('P2P 打折退出，拿回 ' + money(got) + '，实际亏损 ' + money(before - got) + '。', 'warn', { major: true });
        toast('认亏离场，保住大部分本金', '');
        break;
      }
      case 'p2p_wait': {
        state.flags.p2pWait = true;
        log('你选择再等等。平台每天发一条“兑付方案正在制定中”。', 'warn', { major: true });
        break;
      }
      case 'p2p_default': {
        const before = state.p2p;
        const got = before * 0.25;
        state.cash += got;
        state.p2p = 0;
        state.stats.p2pLoss += before - got;
        state.flags.p2pDone = true;
        state.flags.p2pWait = false;
        log('平台最终按 25% 兑付，拿回 ' + money(got) + '，亏损 ' + money(before - got) + '。', 'warn', { major: true });
        toast('这堂课，很贵', 'danger');
        break;
      }
      case 'travel_full':
      case 'travel_near':
      case 'travel_skip': {
        if (opt.cost) payCost(opt.cost, opt.label);
        state.lifePoints += opt.life;
        state.life.travel += opt.life > 0 ? 1 : 0;
        log('旅行：' + opt.label + '。', 'life', { major: true });
        break;
      }
      case 'wedding_big':
      case 'wedding_small':
      case 'wedding_later': {
        if (opt.cost) payCost(opt.cost, opt.label);
        state.life.married = true;
        state.lifePoints += opt.life;
        log('你们结婚了：' + opt.label + '。', 'life', { major: true });
        break;
      }
      case 'car_buy': {
        if (payCost(opt.cost, '买车')) {
          state.life.car = true;
          state.lifePoints += opt.life;
          log('你买了一辆车。每月多出约 ¥1,200 的用车成本。', 'life', { major: true });
        }
        break;
      }
      case 'car_skip': {
        state.lifePoints += opt.life;
        log('你决定再等等，继续挤地铁。', 'life', { major: true });
        break;
      }
      case 'house_buy': {
        if (!canBuyHouse()) { toast('首付或税费不足', 'danger'); return; }
        const r = raiseCash(450000);
        state.cash -= 450000;
        state.monthExternalFlow -= 450000;
        payCost(23250, '买房税费');
        state.house = {
          value: 1550000,
          loan: 1100000,
          rate: 0.042,
          payment: 5380,
          start: state.month,
          interestPaid: 0
        };
        state.life.house = true;
        state.lifePoints += opt.life;
        log('你买下了那套小两居：首付 ' + money(450000) + '，贷款 ' + money(1100000) + '，月供 ' + money(5380) + '。' + (r.parts.fund > 1 ? '（动用了一部分长钱）' : ''), 'life', { major: true });
        toast('有自己的家了', 'gold');
        break;
      }
      case 'house_skip': {
        log('你决定继续租房，把钱留在手里。', 'life', { major: true });
        break;
      }
      case 'child_yes': {
        if (payCost(opt.cost, '迎接新成员')) {
          state.life.child = true;
          state.lifePoints += opt.life;
          log('家里多了一个小生命。每月多出约 ¥3,000 的支出。', 'life', { major: true });
          toast('欢迎来到这个家', 'gold');
        }
        break;
      }
      case 'child_later': {
        log('你们决定再等两年，先把生活稳一稳。', 'life', { major: true });
        break;
      }
      default: break;
    }

    closeModal();
    renderAll();
    save();
    if (state.month >= TOTAL) finishGame();
  }

  /* ---------------- 计划与调配 ---------------- */
  function setPlan(key, value) {
    if (key === 'dca') {
      state.plan.dca = clamp(Math.round(value / 100) * 100, 0, 6000);
      updatePlanUI();
      return;
    }
    value = clamp(Math.round(value / 5) * 5, 0, 100);
    state.plan[key] = value;
    state.plan[key === 'cash' ? 'stable' : 'cash'] = 100 - value;
    updatePlanUI();
  }

  function openTransferModal(opts = {}) {
    const toOpts = [
      ['wealth', '稳钱 · 银行理财'],
      ['fund', '长钱 · 沪深300'],
      ['cash', '活钱 · 货币基金'],
      ['deposit', '稳钱 · 三年定存']
    ];
    if (onlineDepositOpen()) toOpts.push(['onlineDeposit', '稳钱 · 互联网存款']);
    if (state.month <= 5) toOpts.push(['p2p', '稳钱 · 高收益理财']);
    const body =
      '<div class="qt-row">' +
        '<label><span>从</span><select id="qt-from"><option value="cash">活钱 · 货币基金</option><option value="wealth">稳钱 · 银行理财</option><option value="fund">长钱 · 沪深300</option></select></label>' +
        '<label><span>到</span><select id="qt-to">' + toOpts.map((o) => '<option value="' + o[0] + '">' + o[1] + '</option>').join('') + '</select></label>' +
      '</div>' +
      '<p class="trade-available" id="qt-available"></p>' +
      '<label class="field amount-field"><span>金额</span><div class="amount-input"><span>¥</span><input id="qt-amount" type="number" inputmode="numeric" min="0" step="100" placeholder="0"><button type="button" id="qt-max" class="max-btn">全部</button></div></label>' +
      '<div class="transfer-preview" id="qt-preview">填写金额后，这里会显示到账金额与费用。</div>';
    const wrap = openModal({
      className: 'quick-transfer-modal',
      kicker: 'TRANSFER',
      title: opts.title || '资金调配',
      body,
      dismissible: true,
      actions: [
        { label: '取消', onClick: closeModal },
        { label: '确认调配', primary: true, onClick: () => {
          const from = $('#qt-from').value;
          const to = $('#qt-to').value;
          if (doTransfer(from, to, $('#qt-amount').value)) closeModal();
        } }
      ]
    });
    if (!wrap) return;
    const fromEl = $('#qt-from'), toEl = $('#qt-to'), amtEl = $('#qt-amount');
    if (opts.from && fromEl.querySelector('option[value="' + opts.from + '"]')) fromEl.value = opts.from;
    if (opts.to && toEl.querySelector('option[value="' + opts.to + '"]')) toEl.value = opts.to;
    const update = () => {
      const from = fromEl.value;
      const to = toEl.value;
      const avail = from === 'cash' ? state.cash : from === 'wealth' ? state.wealth : fundValue();
      if ($('#qt-available')) $('#qt-available').innerHTML = '可用余额：<b>' + money(avail) + '</b> <em>' + accountName(from) + '</em>';
      const amt = Math.round(Number(amtEl.value) || 0);
      if (!amt) {
        $('#qt-preview').textContent = '填写金额后，这里会显示到账金额与费用。';
        return;
      }
      let text = accountName(from) + ' → ' + accountName(to) + '：' + money(amt);
      if (from === 'fund') text += '，赎回费 ' + money(amt * FUND_SELL_FEE) + '，到账约 ' + money(amt * (1 - FUND_SELL_FEE));
      if (to === 'fund' && from !== 'fund') text += '，申购费 ' + money(amt * FUND_BUY_FEE) + '，到账约 ' + money(amt * (1 - FUND_BUY_FEE));
      if ((to === 'deposit' || to === 'onlineDeposit') && amt < 10000) text += '；存款起存 1 万元';
      $('#qt-preview').textContent = text;
    };
    fromEl.addEventListener('change', update);
    toEl.addEventListener('change', update);
    amtEl.addEventListener('input', update);
    $('#qt-max').addEventListener('click', () => {
      const from = fromEl.value;
      amtEl.value = Math.floor(from === 'cash' ? state.cash : from === 'wealth' ? state.wealth : fundValue());
      update();
    });
    update();
  }

  function openQuickAlloc() {
    const total = Math.max(0, state.cash + state.wealth + fundValue());
    const body =
      '<p class="quick-alloc-lead">只调整活钱、稳钱、长钱三个核心账户；资产超市持仓不变。</p>' +
      '<div class="quick-alloc-grid">' +
        '<button type="button" data-quick-key="conservative"><b>保守</b><span>活钱 50% · 稳钱 35% · 长钱 15%</span></button>' +
        '<button type="button" data-quick-key="balanced"><b>均衡</b><span>活钱 30% · 稳钱 30% · 长钱 40%</span></button>' +
        '<button type="button" data-quick-key="aggressive"><b>进取</b><span>活钱 15% · 稳钱 25% · 长钱 60%</span></button>' +
      '</div>' +
      '<p class="quick-alloc-foot">按当前核心资产 ' + money(total) + ' 重新分配，并套用对应每月计划。</p>';
    const wrap = openModal({
      className: 'quick-alloc-modal',
      kicker: 'QUICK ALLOCATION',
      title: '快速配置',
      body,
      dismissible: true,
      actions: [{ label: '取消', onClick: closeModal }]
    });
    if (!wrap) return;
    wrap.querySelectorAll('[data-quick-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyInitialAllocation(btn.dataset.quickKey);
        closeModal();
        renderAll();
        save();
        toast('已按「' + btn.querySelector('b').textContent + '」重新配置核心资产', '');
      });
    });
  }

  function openPlanConfig() {
    const { surplus } = planAmounts();
    const { y } = ym(state.month);
    const est = Math.max(0, (D.SALARY[y] || 12000) - (D.LIVING[y] || 5200));
    const total = surplus > 0 ? surplus : est;
    const body =
      '<div class="plan-config-intro"><span>本月可分配结余</span><b id="pc-surplus">' + money(total) + '</b><em>工资 − 生活支出；计划从下个月开始执行</em></div>' +
      '<p class="plan-config-hint">每月自动买最多 4 个资产；超出结余会自动按比例缩减。</p>' +
      '<div class="plan-config-presets">' +
        '<button type="button" data-plan-preset="1000,55,45"><b>保守</b><span>定投1000 · 活钱55%</span></button>' +
        '<button type="button" data-plan-preset="2500,50,50"><b>均衡</b><span>定投2500 · 活钱50%</span></button>' +
        '<button type="button" data-plan-preset="4000,40,60"><b>进取</b><span>定投4000 · 活钱40%</span></button>' +
      '</div>' +
      '<div class="plan-dca-editor">' +
        '<div class="plan-dca-head"><span>每月定投清单</span><em>最多 4 个资产</em></div>' +
        '<div id="pc-dca-list" class="dca-list"></div>' +
        '<button type="button" id="pc-add-dca" class="dca-add">＋ 添加定投资产</button>' +
        '<div class="dca-total"><span>定投合计</span><b id="pc-dca-total">¥0</b><em id="pc-dca-warning"></em></div>' +
      '</div>' +
      '<div class="plan-config-fields plan-config-split">' +
        '<label><span>剩余活钱比例</span><div class="pct-input"><input id="pc-cash" type="number" inputmode="numeric" min="0" max="100" step="5" value="' + state.plan.cash + '"><span>%</span></div></label>' +
        '<label><span>剩余稳钱比例</span><div class="pct-input"><input id="pc-stable" type="number" inputmode="numeric" min="0" max="100" step="5" value="' + state.plan.stable + '"><span>%</span></div></label>' +
      '</div>' +
      '<div class="plan-config-bar"><span id="pc-bar-cash"></span><span id="pc-bar-stable"></span></div>' +
      '<div class="plan-config-preview" id="pc-preview"></div>' +
      '<div class="plan-return-mode"><div><span>赚到的钱</span><em>再投资滚得更快；现金分红会进活钱</em></div><div class="segmented" id="pc-return-mode"><button type="button" data-return-mode="reinvest" class="' + (state.returnMode !== 'cash' ? 'active' : '') + '">再投资</button><button type="button" data-return-mode="cash" class="' + (state.returnMode === 'cash' ? 'active' : '') + '">现金分红</button></div></div>' +
      '<div class="plan-config-bottom"><label class="plan-config-tp"><span>涨到目标自动卖一半</span><select id="pc-takeprofit"><option value="0">不设置</option><option value="15">+15%</option><option value="25">+25%</option><option value="40">+40%</option></select></label></div>' +
      '<p class="fineprint">保存后从下个月开始生效；本月已到账的工资按旧计划执行。</p>';
    const wrap = openModal({
      className: 'plan-config-modal',
      kicker: 'MONTHLY PLAN',
      title: '调整每月计划',
      body,
      dismissible: true,
      actions: [
        { label: '取消', onClick: closeModal },
        { label: '保存计划', primary: true, onClick: () => {
          const rows = getRows();
          const investments = rows.filter((r) => r.amount > 0).filter((r, i, arr) => arr.findIndex((x) => x.key === r.key) === i).slice(0, 4);
          const dca = investments.reduce((sum, r) => sum + r.amount, 0);
          const cash = Math.max(0, Math.min(100, Math.round(Number($('#pc-cash').value) || 0)));
          state.plan.investments = investments;
          state.plan.dca = dca;
          state.plan.cash = cash;
          state.plan.stable = 100 - cash;
          state.plan.stableTarget = 'wealth';
          state.plan.takeProfit = Number($('#pc-takeprofit').value) || 0;
          const returnBtn = wrap.querySelector('#pc-return-mode .active');
          if (returnBtn) state.returnMode = returnBtn.dataset.returnMode;
          closeModal();
          savePlan();
        } }
      ]
    });
    if (!wrap) return;
    $('#pc-takeprofit').value = String(state.plan.takeProfit || 0);
    const listEl = $('#pc-dca-list');
    const cashEl = $('#pc-cash'), stableEl = $('#pc-stable');
    const options = dcaAssetOptions();
    const rowHTML = (item) => '<div class="plan-dca-row" data-dca-row><select class="dca-key">' +
      options.map((o) => '<option value="' + o.key + '"' + (o.key === item.key ? ' selected' : '') + '>' + o.name + '</option>').join('') +
      '</select><label class="dca-amount"><span>¥</span><input type="number" inputmode="numeric" min="0" step="100" value="' + (Number(item.amount) || 0) + '"></label><button type="button" class="dca-del" aria-label="删除">×</button></div>';
    function getRows() {
      return Array.from(listEl.querySelectorAll('[data-dca-row]')).map((row) => ({
        key: row.querySelector('.dca-key').value,
        amount: Math.max(0, Math.round(Number(row.querySelector('.dca-amount input').value) || 0))
      }));
    }
    function bindRow(row) {
      row.querySelectorAll('select,input').forEach((el) => {
        el.addEventListener('input', update);
        el.addEventListener('change', update);
      });
      const del = row.querySelector('.dca-del');
      if (del) del.addEventListener('click', () => { row.remove(); update(); });
    }
    function addRow(item) {
      if (listEl.querySelectorAll('[data-dca-row]').length >= 4) { toast('最多设置 4 个定投资产', 'danger'); return; }
      listEl.insertAdjacentHTML('beforeend', rowHTML(item || { key: 'hs300', amount: 0 }));
      bindRow(listEl.lastElementChild);
      update();
    }
    function setRows(items) {
      listEl.innerHTML = items.slice(0, 4).map(rowHTML).join('');
      listEl.querySelectorAll('[data-dca-row]').forEach(bindRow);
      update();
    }
    function update() {
      const rows = getRows();
      if (rows.length > 4) {
        Array.from(listEl.querySelectorAll('[data-dca-row]')).slice(4).forEach((row) => row.remove());
        return update();
      }
      const addBtn = $('#pc-add-dca');
      if (addBtn) addBtn.disabled = rows.length >= 4;
      const desired = rows.reduce((sum, r) => sum + r.amount, 0);
      const actual = Math.min(total, desired);
      const remaining = Math.max(0, total - actual);
      let cash = Math.max(0, Math.min(100, Math.round(Number(cashEl.value) || 0)));
      cashEl.value = cash;
      stableEl.value = 100 - cash;
      if ($('#pc-dca-total')) $('#pc-dca-total').textContent = money(desired);
      if ($('#pc-dca-warning')) {
        $('#pc-dca-warning').textContent = desired > total + 0.5 ? '超过本月结余，将按比例缩减到 ' + money(actual) : '';
        $('#pc-dca-warning').classList.toggle('bad', desired > total + 0.5);
      }
      if ($('#pc-bar-cash')) $('#pc-bar-cash').style.width = cash + '%';
      if ($('#pc-bar-stable')) $('#pc-bar-stable').style.width = (100 - cash) + '%';
      if ($('#pc-preview')) $('#pc-preview').innerHTML = '定投 <b>' + money(desired) + '</b>（' + rows.filter((r) => r.amount > 0).length + ' 项） · 本月实际 <b>' + money(actual) + '</b> · 活钱 <b>' + money(remaining * cash / 100) + '</b> · 稳钱 <b>' + money(remaining * (100 - cash) / 100) + '</b>';
    }
    const initial = dcaInvestments();
    setRows(initial.length ? initial : [{ key: 'hs300', amount: 0 }]);
    $('#pc-add-dca').addEventListener('click', () => {
      const used = new Set(getRows().map((r) => r.key));
      const next = options.find((o) => !used.has(o.key));
      if (!next) { toast('可选资产已用完', 'danger'); return; }
      addRow({ key: next.key, amount: 0 });
    });
    cashEl.addEventListener('input', update);
    stableEl.addEventListener('input', () => {
      const stable = Math.max(0, Math.min(100, Math.round(Number(stableEl.value) || 0)));
      cashEl.value = 100 - stable;
      update();
    });
    wrap.querySelectorAll('[data-plan-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [dca, cash] = btn.dataset.planPreset.split(',').map(Number);
        wrap.querySelectorAll('[data-plan-preset]').forEach((b) => b.classList.toggle('active', b === btn));
        cashEl.value = cash;
        setRows([{ key: 'hs300', amount: dca }]);
      });
    });
    wrap.querySelectorAll('#pc-return-mode button').forEach((btn) => {
      btn.addEventListener('click', () => {
        wrap.querySelectorAll('#pc-return-mode button').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
    update();
  }

  function savePlan() {
    const tp = state.plan.takeProfit > 0 ? '+' + state.plan.takeProfit + '% 自动卖出一半' : '不设置';
    log('每月计划：定投 ' + money(state.plan.dca) + '，剩余结余活钱 ' + state.plan.cash + '% / 稳钱 ' + state.plan.stable + '%，止盈线 ' + tp + '。', 'trade');
    toast('计划已保存，下个月开始执行', 'gold');
    renderAll();
    save();
  }

  function doTransfer(from, to, amount) {
    amount = Math.round(Number(amount));
    if (!amount || amount <= 0) { toast('请输入有效金额', 'danger'); return false; }
    if (from === to) { toast('转出和转入账户相同', 'danger'); return false; }

    let available = 0;
    if (from === 'cash') available = state.cash;
    else if (from === 'wealth') available = state.wealth;
    else if (from === 'fund') available = fundValue();
    if (amount > available + 0.5) { toast('转出金额超过可用余额', 'danger'); return false; }

    if ((to === 'deposit' || to === 'onlineDeposit') && amount < 10000) { toast('存款起存金额为 1 万元', 'danger'); return false; }
    if (to === 'onlineDeposit' && !onlineDepositOpen()) { toast('互联网存款已于 2021 年初下架', 'danger'); return false; }
    if (to === 'p2p' && state.month > 5) { toast('这个高收益产品已经下架', 'danger'); return false; }

    let proceeds = amount;
    if (from === 'cash') state.cash -= amount;
    if (from === 'wealth') state.wealth -= amount;
    if (from === 'fund') {
      proceeds = sellFundGross(amount, { auto: false });
    }

    if (to === 'cash') {
      state.cash += proceeds;
    } else if (to === 'wealth') {
      state.wealth += proceeds;
    } else if (to === 'deposit') {
      createDeposit(proceeds, { silent: false });
    } else if (to === 'onlineDeposit') {
      createDeposit(proceeds, { silent: false, channel: 'online' });
    } else if (to === 'fund') {
      if (proceeds < 1) { toast('金额过小', 'danger'); return false; }
      addFund(proceeds, { auto: false });
    } else if (to === 'p2p') {
      state.p2p += proceeds;
      state.stats.p2pInvested += proceeds;
      log('你把 ' + money(proceeds) + ' 投进了年化 9% 的高收益理财。', 'trade');
    }

    if (from !== 'fund') {
      // 非基金转出也记一笔简短的交易日志
      if (to === 'fund') {
        // addFund 已记录
      } else if (to === 'p2p') {
        // 上面已记录
      } else {
        log('资金调配：' + accountName(from) + ' → ' + accountName(to) + ' ' + money(amount) + '。', 'trade');
      }
    }

    const amtInput = $('#transfer-amount');
    if (amtInput) amtInput.value = '';
    toast('已调配 ' + money(amount) + (from === 'fund' ? '，到账 ' + money(proceeds) : ''), '');
    renderAll();
    save();
    return true;
  }

  function accountName(k) {
    return { cash: '活钱', wealth: '银行理财', fund: '沪深300', deposit: '三年定存', onlineDeposit: '互联网存款', p2p: '高收益理财' }[k] || k;
  }

  /* ---------------- 可选投资 ---------------- */
  function altSourceAvailable(from) {
    if (from === 'cash') return Math.max(0, state.cash);
    if (from === 'wealth') return Math.max(0, state.wealth);
    if (from === 'fund') return fundValue();
    return 0;
  }

  function altFeeRate(product, selling) {
    const meta = D.ALT_PRODUCTS[product];
    if (!meta) return 0;
    if (product === 'project') {
      if (!selling) return meta.fee;
      const locked = state.alt.projectUnlock != null && state.month < state.alt.projectUnlock;
      return locked ? 0.05 : 0;
    }
    return meta.fee;
  }

  function reduceAltCost(key, valueBefore, sold, proceeds) {
    if (!state.altCost) state.altCost = Object.keys(D.ALT_PRODUCTS).reduce((o, k) => { o[k] = 0; return o; }, {});
    const cost = state.altCost[key] || 0;
    const ratio = valueBefore > 0 ? Math.min(1, sold / valueBefore) : 0;
    const costPart = cost * ratio;
    state.altCost[key] = Math.max(0, cost - costPart);
    state.altRealized = (state.altRealized || 0) + (proceeds - costPart);
  }

  function buyAlt(product, amount, from) {
    const meta = D.ALT_PRODUCTS[product];
    if (!meta) return false;
    amount = Math.round(Number(amount));
    if (!amount || amount <= 0) { toast('请输入有效金额', 'danger'); return false; }
    if (amount < meta.min) { toast(meta.name + ' 起投 ' + money(meta.min), 'danger'); return false; }
    if (state.month < (meta.availableFrom || 0)) { toast(meta.name + ' 还没上市', 'danger'); return false; }
    const available = altSourceAvailable(from);
    if (amount > available + 0.5) { toast('资金来源余额不足', 'danger'); return false; }

    let proceeds = amount;
    if (from === 'cash') {
      state.cash -= amount;
    } else if (from === 'wealth') {
      state.wealth -= amount;
    } else if (from === 'fund') {
      proceeds = sellFundGross(amount, { auto: false });
    } else {
      return false;
    }

    const fee = proceeds * altFeeRate(product, false);
    const net = proceeds - fee;
    state.alt[product] += net;
    if (!state.altCost) state.altCost = Object.keys(D.ALT_PRODUCTS).reduce((o, k) => { o[k] = 0; return o; }, {});
    state.altCost[product] = (state.altCost[product] || 0) + net;
    if (product === 'project' && state.alt.projectStart == null) {
      state.alt.projectStart = state.month;
      state.alt.projectUnlock = state.month + 36;
    }
    state.stats.altBuyCount++;
    const extra = product === 'futures' ? '（5 倍杠杆，注意爆仓）' : (product === 'project' ? '（锁定 36 个月）' : '');
    log('买入 ' + meta.name + ' ' + money(net) + '，费用 ' + money(fee) + extra + '。', 'trade', { major: product === 'project' || product === 'futures' });
    toast('已买入 ' + meta.name + ' ' + money(net), product === 'futures' ? 'gold' : '');
    renderAll();
    save();
    return true;
  }

  function sellAlt(product, amount) {
    const meta = D.ALT_PRODUCTS[product];
    if (!meta) return false;
    amount = Math.round(Number(amount));
    const current = state.alt[product] || 0;
    if (!amount || amount <= 0) { toast('请输入有效金额', 'danger'); return false; }
    if (amount > current + 0.5) { toast('卖出金额超过持有市值', 'danger'); return false; }

    const feeRate = altFeeRate(product, true);
    const fee = amount * feeRate;
    const proceeds = amount - fee;
    reduceAltCost(product, current, amount, proceeds);
    state.alt[product] = Math.max(0, current - amount);
    state.cash += proceeds;
    if (product === 'project' && state.alt.project <= 0.5) {
      state.alt.projectStart = null;
      state.alt.projectUnlock = null;
    }
    state.stats.altSellCount++;
    const extra = feeRate > 0.01 && product === 'project' ? '，含提前退出违约金' : '';
    log('卖出 ' + meta.name + ' ' + money(amount) + '，到账 ' + money(proceeds) + extra + '。', 'trade');
    toast('已卖出 ' + meta.name + '，到账 ' + money(proceeds), '');
    renderAll();
    save();
    return true;
  }

  /* ---------------- 存档 ---------------- */
  function save() {
    if (!state) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }
  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || typeof s.month !== 'number') return null;
      if (!s.runId) s.runId = 'legacy-' + (s.startedAt || Date.now());
      if (s.version === 3) {
        s.version = 4;
        s.alt = { gold: 0, silver: 0, zz500: 0, nasdaq: 0, futures: 0, project: 0, projectStart: null, projectUnlock: null };
        s.stats = s.stats || {};
        s.stats.altShareSum = 0;
        s.stats.maxAltShare = 0;
        s.stats.altBuyCount = 0;
        s.stats.altSellCount = 0;
        s.stats.futuresBlowups = 0;
      }
      if (s.version === 4) {
        s.version = 5;
        s.alt = s.alt || { gold: 0, silver: 0, zz500: 0, nasdaq: 0, futures: 0, project: 0, projectStart: null, projectUnlock: null };
        s.altCost = s.altCost || {
          gold: s.alt.gold || 0,
          silver: s.alt.silver || 0,
          zz500: s.alt.zz500 || 0,
          nasdaq: s.alt.nasdaq || 0,
          futures: s.alt.futures || 0,
          project: s.alt.project || 0
        };
        s.altRealized = s.altRealized || 0;
      }
      if (s.version === 5) {
        s.version = 6;
        const p = s.plan || {};
        const { y } = ym(s.month);
        const expectedSurplus = Math.max(0, (D.SALARY[y] || 12000) - (D.LIVING[y] || 5200));
        const oldFundPct = p.fund != null ? p.fund : 40;
        const dca = p.dca != null ? p.dca : Math.max(0, Math.round(expectedSurplus * oldFundPct / 100 / 100) * 100);
        const cash = p.cash != null ? p.cash : 30;
        const stable = p.stable != null ? p.stable : 30;
        const sum = (cash + stable) || 1;
        const cashPct = Math.round(cash / sum * 100);
        s.plan = {
          dca,
          cash: cashPct,
          stable: 100 - cashPct,
          stableTarget: p.stableTarget || 'wealth',
          takeProfit: p.takeProfit != null ? p.takeProfit : 0
        };
        s.lastTakeProfit = s.lastTakeProfit != null ? s.lastTakeProfit : null;
        s.stats = s.stats || {};
        s.stats.takeProfitCount = s.stats.takeProfitCount || 0;
        s.flags = s.flags || {};
        s.flags.onlineBanLogged = s.flags.onlineBanLogged || false;
      }
      if (s.version === 6) {
        s.version = 7;
        s.yearStart = s.yearStart || null;
        s.yearStartStats = s.yearStartStats || null;
        s.yearIncome = s.yearIncome || 0;
        s.yearLiving = s.yearLiving || 0;
        s.yearMajor = s.yearMajor || 0;
      }
      if (s.version === 7) {
        s.version = 8;
        s.alt = s.alt || { gold: 0, silver: 0, zz500: 0, nasdaq: 0, futures: 0, project: 0, projectStart: null, projectUnlock: null };
        s.alt.zz500 = s.alt.zz500 || 0;
        s.alt.nasdaq = s.alt.nasdaq || 0;
        s.altCost = s.altCost || { gold: 0, silver: 0, zz500: 0, nasdaq: 0, futures: 0, project: 0 };
        s.altCost.zz500 = s.altCost.zz500 || 0;
        s.altCost.nasdaq = s.altCost.nasdaq || 0;
      }
      if (s.version === 8) {
        s.version = 9;
        s.alt = s.alt || {};
        s.altCost = s.altCost || {};
        Object.keys(D.ALT_PRODUCTS).forEach((key) => {
          s.alt[key] = s.alt[key] || 0;
          s.altCost[key] = s.altCost[key] || 0;
        });
      }
      if (s.version === 9) {
        s.version = 10;
        s.returnMode = s.returnMode || 'reinvest';
        s.stats = s.stats || {};
        s.stats.dividendsReceived = s.stats.dividendsReceived || 0;
      }
      if (s.version !== 10) return null;
      s.plan = s.plan || {};
      if (!Array.isArray(s.plan.investments)) {
        s.plan.investments = (s.plan.dca || 0) > 0 ? [{ key: 'hs300', amount: s.plan.dca }] : [];
      }
      return s;
    } catch (e) { return null; }
  }
  function clearSave() {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  }

  function loadRuns() {
    try {
      const raw = localStorage.getItem(RUNS_KEY);
      const arr = JSON.parse(raw || '[]');
      return Array.isArray(arr) ? arr.filter((r) => r && r.id) : [];
    } catch (e) { return []; }
  }

  function saveRuns(runs) {
    try { localStorage.setItem(RUNS_KEY, JSON.stringify(runs.slice(0, 8))); } catch (e) { /* ignore */ }
  }

  function savedNetWorth(s) {
    if (s.history && s.history.length) {
      const last = s.history[s.history.length - 1];
      if (last && isFinite(last.netWorth)) return last.netWorth;
    }
    let v = (s.cash || 0) + (s.wealth || 0) + (s.depositPending || 0) + (s.p2p || 0) + (s.fundUnits || 0) * (s.indexNav || 1);
    Object.keys(s.alt || {}).forEach((k) => {
      if (typeof s.alt[k] === 'number') v += s.alt[k];
    });
    (s.deposits || []).forEach((d) => { v += d.principal || 0; });
    if (s.house) v += Math.max(0, (s.house.value || 0) - (s.house.loan || 0));
    return v;
  }

  function archiveCurrentRun() {
    const s = state || loadSave();
    if (!s) return;
    if (!s.runId) s.runId = 'legacy-' + (s.startedAt || Date.now());
    if ((s.month || 0) < 1 && !s.finished) return;
    const nw = (s === state) ? calcs().netWorth : savedNetWorth(s);
    const contributed = s.contributed || 100000;
    const spark = (s.history || []).map((h) => Math.round(h.netWorth || 0)).filter((v) => isFinite(v));
    if (spark.length < 2) spark.push(Math.round(nw));
    const summary = {
      id: s.runId,
      savedAt: Date.now(),
      finished: !!s.finished,
      month: s.month || 0,
      label: label(Math.min(s.month || 0, TOTAL - 1)),
      netWorth: Math.round(nw),
      contributed: Math.round(contributed),
      ret: contributed > 0 ? (nw / contributed - 1) * 100 : 0,
      spark: spark.slice(-30),
      choice: s.initialChoice || '',
      returnMode: s.returnMode || 'reinvest'
    };
    if (s === state) s.archived = true;
    let runs = loadRuns();
    const idx = runs.findIndex((r) => r.id === summary.id);
    if (idx >= 0) runs[idx] = summary;
    else runs.unshift(summary);
    saveRuns(runs);
    if (s === state) save();
  }

  function sparklineSVG(values, width = 120, height = 32, color = '#0071e3') {
    if (!values || !values.length) return '';
    const vals = values.length === 1 ? [values[0], values[0]] : values;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const pts = vals.map((v, i) => [i / (vals.length - 1) * width, height - 2 - ((v - min) / span) * (height - 4)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>';
  }

  function renderStartMemory() {
    const mem = $('#start-memory');
    const content = $('#start-memory-content');
    if (!mem || !content) return;
    const saved = loadSave();
    const runs = loadRuns();
    if (!saved && !runs.length) {
      mem.hidden = true;
      content.innerHTML = '';
      return;
    }
    mem.hidden = false;
    const sub = $('#memory-sub');
    const currentId = saved ? saved.runId : '';
    const past = runs.filter((r) => r.id !== currentId).slice(0, 3);
    let html = '';
    if (saved) {
      const nw = savedNetWorth(saved);
      const contributed = saved.contributed || 100000;
      const ret = contributed > 0 ? (nw / contributed - 1) * 100 : 0;
      const sparkVals = (saved.history || []).map((h) => h.netWorth || 0);
      if (sparkVals.length < 2) sparkVals.push(nw);
      if (sub) sub.textContent = saved.finished ? '上一局已完成' : '上次玩到 ' + label(Math.min(saved.month || 0, TOTAL - 1));
      html += '<div class="memory-current">' +
        '<div class="memory-current-main">' +
          '<div class="memory-status"><i></i>' + (saved.finished ? '已完成' : '进行中') + '<em>' + (saved.finished ? '106 / 106 个月' : '第 ' + Math.min((saved.month || 0) + 1, TOTAL) + ' / 106 个月') + '</em></div>' +
          '<h3>' + (saved.finished ? '上次的十年已走完' : '继续你的十年') + '</h3>' +
          '<div class="memory-stats">' +
            '<div><span>净资产</span><b>' + money(nw) + '</b></div>' +
            '<div><span>累计投入</span><b>' + money(contributed) + '</b></div>' +
            '<div><span>当前收益</span><b class="' + (ret >= 0 ? 'pos' : 'neg') + '">' + (ret >= 0 ? '+' : '') + ret.toFixed(1) + '%</b></div>' +
          '</div>' +
        '</div>' +
        '<div class="memory-current-side"><div class="memory-spark">' + sparklineSVG(sparkVals) + '</div><button type="button" class="btn btn-primary btn-sm" data-memory-continue>' + (saved.finished ? '查看复盘 →' : '继续 →') + '</button></div>' +
      '</div>';
    } else if (sub) {
      sub.textContent = '还没有进行中的局';
    }
    if (past.length) {
      html += '<div class="memory-past"><p class="memory-past-title">过往记录</p><div class="memory-runs">' +
        past.map((r) => '<div class="memory-run"><span>' + (r.finished ? '完成' : '未完成') + ' · ' + (r.label || '') + '</span><b>' + money(r.netWorth || 0) + '</b><em class="' + ((r.ret || 0) >= 0 ? 'pos' : 'neg') + '">' + ((r.ret || 0) >= 0 ? '+' : '') + Number(r.ret || 0).toFixed(1) + '%</em></div>').join('') +
        '</div></div>';
    } else if (saved) {
      html += '<p class="memory-hint">完成这一局后，这里会留下你的十年记录。</p>';
    }
    content.innerHTML = html;
    content.querySelectorAll('[data-memory-continue]').forEach((btn) => {
      btn.addEventListener('click', continueGame);
    });
  }

  /* ============================================================
   * 渲染
   * ============================================================ */
  function renderAssetRail() {
    if (!state) return;
    const c = calcs();
    const m = state.month - 1;
    const { y } = ym(Math.max(0, state.month));
    const setChange = (id, val) => {
      const el = $(id);
      if (!el) return;
      if (val == null || !isFinite(val)) { el.textContent = '—'; el.className = 'op-change'; return; }
      el.textContent = (val >= 0 ? '+' : '') + Number(val).toFixed(1) + '%';
      el.className = 'op-change ' + (val >= 0 ? 'pos' : 'neg');
    };
    if ($('#op-fund-val')) $('#op-fund-val').textContent = money(c.fundVal);
    if ($('#op-stable-val')) $('#op-stable-val').textContent = money(c.stableVal);
    if ($('#op-alt-val')) $('#op-alt-val').textContent = money(c.altVal);
    if ($('#op-house-val')) $('#op-house-val').textContent = c.houseEquity > 0.5 ? money(c.houseEquity) : '—';
    setChange('#op-fund-chg', m >= 0 ? D.INDEX_MONTHLY[m] : null);
    setChange('#op-stable-chg', m >= 0 ? (D.WEALTH_RATE[y] || 0) / 12 : null);
    if (c.altVal > 0.5 && m >= 0) {
      let weighted = 0;
      Object.keys(D.ALT_PRODUCTS).forEach((key) => {
        const v = state.alt[key] || 0;
        if (v <= 0.5) return;
        const rate = key === 'futures' ? (D.GOLD_MONTHLY[m] || 0) * 5 : key === 'project' ? D.PROJECT_RATE / 12 : ((D.ASSET_RETURNS[key] || [])[m] || 0);
        weighted += v * rate;
      });
      setChange('#op-alt-chg', weighted / c.altVal);
    } else {
      setChange('#op-alt-chg', null);
    }
  }

  function renderAll() {
    if (!state) return;
    renderHeader();
    renderStats();
    renderAllocationStrip();
    renderAssetRail();
    renderMonth();
    renderChart();
    renderLog();
    renderPlan();
    renderTransferOptions();
    renderAlt();
    renderHoldings();
    renderAdvance();
  }

  function renderHeader() {
    const c = calcs();
    const m = Math.min(state.month, TOTAL - 1);
    const prev = state.history.length ? state.history[state.history.length - 1].netWorth : 100000;
    const diff = c.netWorth - prev;
    $('#g-date').textContent = label(m);
    $('#g-progress-label').textContent = '第 ' + (Math.min(state.month, TOTAL - 1) + 1) + ' / ' + TOTAL + ' 个月';
    $('#g-progress').style.width = Math.max(1, (state.month / TOTAL) * 100) + '%';
    $('#g-networth').textContent = money(c.netWorth);
    const delta = $('#g-delta');
    delta.textContent = (diff >= 0 ? '较上月 +' : '较上月 ') + money(diff);
    delta.style.color = diff >= 0 ? 'var(--pos)' : 'var(--neg)';
    const mn = $('#m-networth');
    if (mn) mn.textContent = money(c.netWorth);
  }

  function navAtYearStart() {
    const y = ym(state.month).y;
    let nav = 1;
    for (let i = 0; i < (y - D.START_YEAR) * 12; i++) nav *= 1 + D.INDEX_MONTHLY[i] / 100;
    return nav;
  }

  function renderStats() {
    const c = calcs();
    const { y } = ym(state.month);
    $('#stat-cash').textContent = money(state.cash);
    const cashCoverage = Math.max(0, state.cash) / Math.max(1, monthlyExpense());
    $('#stat-cash-sub').textContent = (D.CASH_RATE[y] || 1.2).toFixed(1) + '% 七日年化 · 覆盖 ' + cashCoverage.toFixed(1) + ' 个月';

    $('#stat-stable').textContent = money(c.stableVal);
    const stableBits = [];
    if (state.wealth > 0.5) stableBits.push('理财 ' + fmtShort(state.wealth));
    if (c.depVal > 0.5) stableBits.push('存款 ' + fmtShort(c.depVal));
    if (state.depositPending > 0.5) stableBits.push('待存 ' + fmtShort(state.depositPending));
    if (state.p2p > 0.5) stableBits.push('高收益 ' + fmtShort(state.p2p));
    $('#stat-stable-sub').textContent = stableBits.length ? stableBits.join(' · ') : '尚未配置';

    const fundVal = c.fundVal;
    $('#stat-fund').textContent = money(fundVal);
    if (fundVal > 1) {
      const profit = fundVal - state.fundCost;
      const rate = state.fundCost > 0 ? profit / state.fundCost * 100 : 0;
      $('#stat-fund-sub').textContent = '沪深300 · 持有收益 ' + signedMoney(profit) + '（' + pct(rate) + '）';
      $('#stat-fund-sub').style.color = profit >= 0 ? 'var(--pos)' : 'var(--neg)';
    } else {
      $('#stat-fund-sub').textContent = '尚未开始定投';
      $('#stat-fund-sub').style.color = '';
    }

    const a = c.alt;
    const altBits = Object.keys(D.ALT_PRODUCTS).filter((key) => (a[key] || 0) > 0.5).map((key) => ({ key, v: a[key] || 0 })).sort((x, y) => y.v - x.v).slice(0, 2).map((x) => D.ALT_PRODUCTS[x.key].short + ' ' + fmtShort(x.v));
    $('#stat-alt').textContent = money(c.altVal);
    $('#stat-alt-sub').textContent = altBits.length ? altBits.join(' · ') : '黄金 / 白银 / 主题 / 海外 / 商品';

    const level = D.INDEX_START * state.indexNav;
    const ytd = (state.indexNav / navAtYearStart() - 1) * 100;
    $('#stat-index').textContent = Math.round(level).toLocaleString('zh-CN');
    $('#stat-index-sub').textContent = '年初至今 ' + pct(ytd);
    $('#stat-index-sub').style.color = ytd >= 0 ? 'var(--pos)' : 'var(--neg)';
  }

  function renderAllocationStrip() {
    const c = calcs();
    const bar = $('#alloc-strip-bar');
    const legend = $('#alloc-strip-legend');
    const strip = $('#alloc-strip');
    if (!bar || !legend || !strip) return;
    const total = c.financial;
    if (total <= 1) {
      strip.style.display = 'none';
      return;
    }
    const cashPct = Math.max(0, state.cash) / total * 100;
    const stablePct = c.stableVal / total * 100;
    const fundPct = c.fundVal / total * 100;
    const altPct = c.altVal / total * 100;
    bar.innerHTML = '<i class="cash" style="width:' + cashPct.toFixed(1) + '%"></i>' +
      '<i class="stable" style="width:' + stablePct.toFixed(1) + '%"></i>' +
      '<i class="fund" style="width:' + fundPct.toFixed(1) + '%"></i>' +
      '<i class="alt" style="width:' + altPct.toFixed(1) + '%"></i>';
    const cashAmt = Math.max(0, state.cash);
    const stableAmt = c.stableVal;
    const fundAmt = c.fundVal;
    const altAmt = c.altVal;
    legend.innerHTML = '<span><i class="dot cash"></i>活钱 <b>' + money(cashAmt) + '</b><em>' + Math.round(cashPct) + '%</em></span>' +
      '<span><i class="dot stable"></i>稳钱 <b>' + money(stableAmt) + '</b><em>' + Math.round(stablePct) + '%</em></span>' +
      '<span><i class="dot fund"></i>长钱 <b>' + money(fundAmt) + '</b><em>' + Math.round(fundPct) + '%</em></span>' +
      '<span><i class="dot alt"></i>可选 <b>' + money(altAmt) + '</b><em>' + Math.round(altPct) + '%</em></span>';
  }

  function renderMonth() {
    const m = state.month;
    $('#month-title').textContent = label(m);
    $('#month-kicker').textContent = 'MONTH ' + String(m + 1).padStart(2, '0');
    $('#month-badge').textContent = '第 ' + (m + 1) + ' 个月 · 第 ' + (Math.floor(m / 12) + 1) + ' 年';

    const news = (D.NEWS[m] || []).concat(D.ALT_NEWS[m] || []);
    const list = $('#news-list');
    if (news && news.length) {
      list.innerHTML = news.map((n, i) => {
        const tag = { up: '利好', down: '利空', warn: '提醒', danger: '风险', info: '资讯', life: '生活' }[n.tone] || '资讯';
        return '<div class="news-item tone-' + n.tone + '" style="animation-delay:' + (i * 60) + 'ms">' +
          '<span class="bar"></span>' +
          '<div><div class="news-title">' + esc(n.t) + '</div><div class="news-desc">' + esc(n.d) + '</div></div>' +
          '<span class="news-tag">' + tag + '</span></div>';
      }).join('');
    } else {
      const line = D.QUIET_LINES[m % D.QUIET_LINES.length];
      list.innerHTML = '<div class="news-item quiet"><p>' + esc(line) + '</p></div>';
    }
    const tipEl = $('#month-tip');
    if (tipEl) {
      let tipHtml = '';
      if (state.month <= 1 && (state.initialChoice === 'none' || state.cash > 70000)) {
        tipHtml = '<div class="newbie-tip">新手提示：除了每月结余，你的初始资金也还在活钱里。试试「资金调配」，把它分成活钱、稳钱、长钱三份。</div>';
      } else if (state.month > 2 && state.month % 6 === 0 && state.cash > monthlyExpense() * 6) {
        const months = Math.floor(state.cash / Math.max(1, monthlyExpense()));
        tipHtml = '<div class="idle-tip"><span>活钱已覆盖 <b>' + months + ' 个月</b>开支，超出 6 个月的部分可以考虑配置。</span><button type="button" data-goto-transfer>去配置 →</button></div>';
      }
      tipEl.innerHTML = tipHtml;
    }

    const f = state.curFlow || { salary: 0, bonus: 0, living: 0, mortgage: 0, surplus: 0, rent: true };
    const chips = [];
    chips.push('<span class="flow-chip">工资 <b class="pos">+' + fmtShort(f.salary) + '</b></span>');
    if (f.bonus > 0) chips.push('<span class="flow-chip">年终奖 <b class="pos">+' + fmtShort(f.bonus) + '</b></span>');
    chips.push('<span class="flow-chip">生活' + (f.rent ? '（含房租）' : '') + ' <b class="neg">-' + fmtShort(f.living) + '</b></span>');
    if (f.mortgage > 0) chips.push('<span class="flow-chip">房贷 <b class="neg">-' + fmtShort(f.mortgage) + '</b></span>');
    chips.push('<span class="flow-chip">结余 <b class="' + (f.surplus >= 0 ? 'pos' : 'neg') + '">' + (f.surplus >= 0 ? '+' : '') + fmtShort(f.surplus) + '</b></span>');
    if (state.depositPending > 0.5) chips.push('<span class="flow-chip muted">定存待存 ' + fmtShort(state.depositPending) + '</span>');
    $('#month-flow').innerHTML = chips.join('');
  }

  function chartSeries() {
    const arr = state.history.map((h) => ({
      m: h.m,
      netWorth: h.netWorth,
      contributed: h.contributed,
      invested: Math.max(0, (h.financial || 0) - (h.cash || 0))
    }));
    if (state.month < TOTAL) {
      const s = snapshot(state.month);
      if (!arr.length || arr[arr.length - 1].m !== state.month) {
        arr.push({ m: state.month, netWorth: s.netWorth, contributed: s.contributed, invested: Math.max(0, s.financial - s.cash) });
      }
    }
    return arr;
  }

  function renderChart() {
    const svg = $('#nw-chart');
    if (!svg) return;
    const data = chartSeries();
    if (data.length < 2) {
      svg.innerHTML = '<text x="380" y="126" text-anchor="middle" font-size="10" fill="#86868b">推进一个月后，这里显示资产曲线</text>';
      const s = snapshot(state.month);
      $('#chart-meta-left').textContent = '自 2018.01 · 当前 ' + money(s.netWorth);
      $('#chart-meta-right').textContent = '投资资产 ' + money(Math.max(0, s.financial - s.cash));
      return;
    }
    const W = 760, H = 250, L = 48, R = 12, T = 16, B = 26;
    const iw = W - L - R, ih = H - T - B;
    let vals = [];
    data.forEach((d) => { vals.push(d.netWorth, d.contributed, d.invested || 0); });
    let min = Math.min.apply(null, vals);
    let max = Math.max.apply(null, vals);
    if (min > 0) min = Math.max(0, min * 0.94); else min *= 1.06;
    max *= 1.06;
    if (max - min < 1000) max = min + 1000;
    const x = (m) => L + (m / (TOTAL - 1)) * iw;
    const y = (v) => T + ih - ((v - min) / (max - min)) * ih;

    let path = '';
    let area = '';
    data.forEach((d, i) => {
      const px = x(d.m), py = y(d.netWorth);
      if (i === 0) { path += 'M' + px.toFixed(1) + ',' + py.toFixed(1); area += 'M' + px.toFixed(1) + ',' + py.toFixed(1); }
      else { path += 'L' + px.toFixed(1) + ',' + py.toFixed(1); area += 'L' + px.toFixed(1) + ',' + py.toFixed(1); }
    });
    area += 'L' + x(data[data.length - 1].m).toFixed(1) + ',' + (T + ih) + 'L' + x(data[0].m).toFixed(1) + ',' + (T + ih) + 'Z';

    let cpath = '';
    data.forEach((d, i) => {
      const px = x(d.m), py = y(d.contributed);
      cpath += (i === 0 ? 'M' : 'L') + px.toFixed(1) + ',' + py.toFixed(1);
    });

    let ipath = '';
    data.forEach((d, i) => {
      const px = x(d.m), py = y(d.invested || 0);
      ipath += (i === 0 ? 'M' : 'L') + px.toFixed(1) + ',' + py.toFixed(1);
    });

    const grid = [0, 1, 2, 3].map((i) => {
      const v = min + (max - min) * i / 3;
      const py = y(v);
      return '<line x1="' + L + '" y1="' + py.toFixed(1) + '" x2="' + (W - R) + '" y2="' + py.toFixed(1) + '" stroke="rgba(0,0,0,.08)" stroke-dasharray="3 5"/>' +
        '<text x="' + (L - 7) + '" y="' + (py + 3).toFixed(1) + '" text-anchor="end" font-size="8.5" fill="#86868b" font-family="SF Mono, monospace">' + compact(v) + '</text>';
    }).join('');

    const years = [0, 2, 4, 6, 8].map((i) => {
      const m = i * 12;
      if (m > TOTAL - 1) return '';
      return '<text x="' + x(m) + '" y="' + (H - 6) + '" font-size="8.5" fill="#86868b" font-family="SF Mono, monospace">' + (D.START_YEAR + i) + '</text>';
    }).join('');

    const evs = [6, 16, 32, 41, 63, 88].filter((m) => m <= data[data.length - 1].m).map((m) => {
      const point = data.find((d) => d.m === m) || data[data.length - 1];
      return '<circle cx="' + x(point.m).toFixed(1) + '" cy="' + y(point.netWorth).toFixed(1) + '" r="3" fill="#ff9500" stroke="#ffffff" stroke-width="1.5"/>';
    }).join('');

    const last = data[data.length - 1];
    const lx = x(last.m), ly = y(last.netWorth);

    svg.innerHTML =
      '<defs><linearGradient id="nwFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#0071e3" stop-opacity=".18"/><stop offset="100%" stop-color="#0071e3" stop-opacity="0"/></linearGradient></defs>' +
      grid + years +
      '<path d="' + area + '" fill="url(#nwFill)"/>' +
      '<path d="' + cpath + '" fill="none" stroke="#c7c7cc" stroke-width="1.2" stroke-dasharray="4 4" opacity=".8"/>' +
      '<path d="' + ipath + '" fill="none" stroke="#ff9500" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<path d="' + path + '" fill="none" stroke="#0071e3" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"/>' +
      evs +
      '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="8" fill="#0071e3" opacity=".1"/>' +
      '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="3.6" fill="#0071e3" stroke="#ffffff" stroke-width="1.5"/>' +
      '<rect class="chart-hit" x="' + L + '" y="0" width="' + iw + '" height="' + H + '" fill="transparent"/>' +
      '<circle class="chart-hover" cx="0" cy="0" r="4" fill="#ff9500" stroke="#ffffff" stroke-width="1.5" opacity="0"/>';

    const tooltip = $('#chart-tooltip');
    const box = svg.parentElement;
    svg.onmousemove = function (e) {
      const rect = svg.getBoundingClientRect();
      const vx = (e.clientX - rect.left) / rect.width * W;
      let m = Math.round((vx - L) / iw * (TOTAL - 1));
      m = clamp(m, data[0].m, data[data.length - 1].m);
      let point = data[0];
      for (const d of data) { if (Math.abs(d.m - m) < Math.abs(point.m - m)) point = d; }
      const px = x(point.m), py = y(point.netWorth);
      const hover = svg.querySelector('.chart-hover');
      hover.setAttribute('cx', px);
      hover.setAttribute('cy', py);
      hover.setAttribute('opacity', '1');
      const bx = box.clientWidth, by = box.clientHeight;
      tooltip.innerHTML = '<div class="t-date">' + label(point.m) + '</div><b>' + money(point.netWorth) + '</b><br>投资资产 ' + money(point.invested || 0) + '<br>累计投入 ' + money(point.contributed);
      tooltip.style.left = (px / W * bx) + 'px';
      tooltip.style.top = (py / H * by) + 'px';
      tooltip.classList.add('show');
    };
    svg.onmouseleave = function () {
      tooltip.classList.remove('show');
      const hover = svg.querySelector('.chart-hover');
      if (hover) hover.setAttribute('opacity', '0');
    };

    const first = data[0];
    const investRatio = last.netWorth > 0 ? (last.invested || 0) / last.netWorth * 100 : 0;
    $('#chart-meta-left').textContent = '自 2018.01 · 当前 ' + money(last.netWorth);
    $('#chart-meta-right').textContent = '投资资产 ' + money(last.invested || 0) + ' · 占净资产 ' + Math.round(investRatio) + '%';
  }

  function renderLog() {
    const list = $('#log-list');
    const logs = state.logs.slice(-80).reverse();
    $('#log-count').textContent = state.logs.length + ' 条记录';
    if (!logs.length) {
      list.innerHTML = '<div class="holding-empty">还没有记录。推进一个月，故事就开始了。</div>';
      return;
    }
    list.innerHTML = logs.map((l) => {
      return '<div class="log-item type-' + l.type + '">' +
        '<span class="log-date">' + shortDate(l.m) + '</span>' +
        '<span class="log-dot"></span>' +
        '<span class="log-text">' + l.text + '</span></div>';
    }).join('');
  }

  function dcaAssetOptions() {
    const out = [{ key: 'hs300', name: '沪深300' }];
    Object.keys(D.ALT_PRODUCTS).forEach((key) => {
      if (key === 'project' || key === 'futures') return;
      out.push({ key, name: D.ALT_PRODUCTS[key].short || D.ALT_PRODUCTS[key].name });
    });
    return out;
  }

  function dcaAssetName(key) {
    if (key === 'hs300') return '沪深300';
    const meta = D.ALT_PRODUCTS[key];
    return meta ? (meta.short || meta.name) : key;
  }

  function dcaInvestments() {
    const raw = state && state.plan && Array.isArray(state.plan.investments)
      ? state.plan.investments
      : (state && state.plan && state.plan.dca > 0 ? [{ key: 'hs300', amount: state.plan.dca }] : []);
    const seen = {};
    return raw.filter((item) => {
      if (!item || !item.key || seen[item.key]) return false;
      if (!(Number(item.amount) > 0)) return false;
      seen[item.key] = true;
      return true;
    }).slice(0, 4);
  }

  function dcaTotal() {
    return dcaInvestments().reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }

  function buyAltMonthly(key, amount) {
    const meta = D.ALT_PRODUCTS[key];
    if (!meta || !(amount > 0.5)) return 0;
    if (state.month < (meta.availableFrom || 0)) return 0;
    const fee = amount * meta.fee;
    const net = amount - fee;
    state.alt[key] = (state.alt[key] || 0) + net;
    state.altCost[key] = (state.altCost[key] || 0) + net;
    state.stats.altBuyCount++;
    if (key === 'project' && state.alt.projectStart == null) {
      state.alt.projectStart = state.month;
      state.alt.projectUnlock = state.month + 36;
    }
    return net;
  }

  function planAmounts() {
    const surplus = state.curFlow ? state.curFlow.surplus : 0;
    const desired = dcaTotal();
    const dca = Math.min(desired, Math.max(0, surplus));
    const remaining = Math.max(0, surplus - dca);
    return {
      surplus,
      desired,
      dca,
      scaled: desired > surplus + 0.5,
      remaining,
      cashAmt: remaining * (state.plan.cash || 0) / 100,
      stableAmt: remaining * (state.plan.stable || 0) / 100
    };
  }

  function renderPlan() {
    const { surplus, desired, dca, remaining, cashAmt, stableAmt, scaled } = planAmounts();
    const dcaInput = $('#plan-dca');
    if (dcaInput) {
      dcaInput.value = state.plan.dca;
      dcaInput.style.setProperty('--fill', Math.min(100, (state.plan.dca / 6000) * 100) + '%');
    }
    if ($('#plan-dca-val')) $('#plan-dca-val').textContent = money(state.plan.dca);
    if ($('#plan-cash')) {
      $('#plan-cash').value = state.plan.cash;
      $('#plan-cash').style.setProperty('--fill', state.plan.cash + '%');
    }
    if ($('#plan-stable')) {
      $('#plan-stable').value = state.plan.stable;
      $('#plan-stable').style.setProperty('--fill', state.plan.stable + '%');
    }
    if ($('#plan-cash-pct')) $('#plan-cash-pct').textContent = state.plan.cash;
    if ($('#plan-stable-pct')) $('#plan-stable-pct').textContent = state.plan.stable;
    if ($('#plan-cash-amt')) $('#plan-cash-amt').textContent = money(cashAmt);
    if ($('#plan-stable-amt')) $('#plan-stable-amt').textContent = money(stableAmt);
    if ($('#plan-surplus')) $('#plan-surplus').textContent = money(surplus);
    if ($('#plan-takeprofit')) $('#plan-takeprofit').value = String(state.plan.takeProfit || 0);
    if ($('#plan-summary-dca')) $('#plan-summary-dca').textContent = money(state.plan.dca) + ' / 月';
    if ($('#plan-summary-split')) $('#plan-summary-split').textContent = state.plan.cash + '% 活钱 / ' + state.plan.stable + '% 稳钱';
    if ($('#plan-summary-return')) $('#plan-summary-return').textContent = state.returnMode === 'cash' ? '现金分红' : '再投资';
    if ($('#op-dca')) $('#op-dca').textContent = money(desired) + ' / 月';
    if ($('#op-dca')) $('#op-dca').title = scaled ? '本月结余不足，将按比例缩减到 ' + money(dca) : '';
    if ($('#plan-summary-dca')) $('#plan-summary-dca').textContent = money(desired) + ' / 月';
    if ($('#op-split')) $('#op-split').textContent = state.plan.cash + '% 活钱 / ' + state.plan.stable + '% 稳钱';
    if ($('#op-return')) $('#op-return').textContent = state.returnMode === 'cash' ? '现金分红' : '再投资';
    if ($('#op-month-note')) $('#op-month-note').textContent = '本月结余 ' + (surplus > 0 ? '+' : '') + money(surplus);
    $$('.preset').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === state.plan.dca + ',' + state.plan.cash + ',' + state.plan.stable);
    });
    $$('#stable-target button').forEach((b) => b.classList.toggle('active', b.dataset.target === state.plan.stableTarget));
  }

  function updatePlanUI() {
    renderPlan();
  }

  function renderTransferOptions() {
    const toSel = $('#to-account');
    if (!toSel) return;
    const hasP2P = !!toSel.querySelector('option[value="p2p"]');
    if (state.month <= 5 && !hasP2P) {
      const o = document.createElement('option');
      o.value = 'p2p';
      o.textContent = '稳钱 · 高收益理财（年化9%，非保本）';
      toSel.appendChild(o);
    } else if (state.month > 5 && hasP2P) {
      const cur = toSel.value;
      toSel.querySelector('option[value="p2p"]').remove();
      if (cur === 'p2p') toSel.value = 'fund';
    }
    const hasOnline = !!toSel.querySelector('option[value="onlineDeposit"]');
    if (onlineDepositOpen() && !hasOnline) {
      const o = document.createElement('option');
      o.value = 'onlineDeposit';
      o.textContent = '稳钱 · 互联网存款（3年期，限时）';
      toSel.appendChild(o);
    } else if (!onlineDepositOpen() && hasOnline) {
      const cur = toSel.value;
      toSel.querySelector('option[value="onlineDeposit"]').remove();
      if (cur === 'onlineDeposit') toSel.value = 'deposit';
    }
    updatePreview();
  }

  function updatePreview() {
    const from = $('#from-account').value;
    const to = $('#to-account').value;
    const amt = Number($('#transfer-amount').value) || 0;
    const el = $('#transfer-preview');
    if (!amt) {
      el.innerHTML = '填写金额后，这里会显示到账金额与费用。';
      return;
    }
    if (from === 'fund') {
      const fee = amt * FUND_SELL_FEE;
      el.innerHTML = '卖出基金 <b>' + money(amt) + '</b>，赎回费 <b>' + money(fee, 2) + '</b>，预计到账 <b>' + money(amt - fee, 2) + '</b>。' +
        (state.month > 0 && D.INDEX_MONTHLY[state.month - 1] < -4 ? '<br><span style="color:var(--neg)">注：上月市场刚下跌，现在卖出是典型的“杀跌”。</span>' : '');
    } else if (to === 'fund') {
      const fee = amt * FUND_BUY_FEE;
      const units = (amt - fee) / state.indexNav;
      el.innerHTML = '买入沪深300指数基金 <b>' + money(amt) + '</b>，申购费 <b>' + money(fee, 2) + '</b>，按净值 ' + state.indexNav.toFixed(4) + ' 获得约 <b>' + units.toFixed(2) + '</b> 份。';
    } else if (to === 'deposit' || to === 'onlineDeposit') {
      const { y } = ym(state.month);
      const isOnline = to === 'onlineDeposit';
      const rate = isOnline ? (D.ONLINE_DEPOSIT_RATE[y] || 4.2) : (D.DEPOSIT_RATE[y] || 1.8);
      const name = isOnline ? '互联网存款' : '三年定存';
      el.innerHTML = '存入' + name + ' <b>' + money(amt) + '</b>，年利率 <b>' + rate.toFixed(2) + '%</b>，' + label(state.month + 36) + '到期。提前支取按活期计息。' +
        (isOnline ? '<br><span style="color:var(--red)">限时高息，2021 年初监管下架，存量到期结清。</span>' : '');
    } else if (to === 'p2p') {
      el.innerHTML = '<span style="color:var(--danger)">高收益伴随高风险：年化 9%，非保本，存在本金损失可能。</span>';
    } else {
      el.innerHTML = '从 <b>' + accountName(from) + '</b> 转出 <b>' + money(amt) + '</b>，无手续费。';
    }
  }

  function renderAlt() {
    const box = $('#alt-products');
    if (!box) return;
    const keys = Object.keys(D.ALT_PRODUCTS).filter((key) => (state.alt[key] || 0) > 0.5);
    if (!keys.length) {
      box.innerHTML = '<div class="market-preview-empty">还没有可选投资。打开资产超市，挑一个你感兴趣的主题。</div>';
      return;
    }
    const c = calcs();
    box.innerHTML = keys.map((key) => {
      const meta = D.ALT_PRODUCTS[key];
      const v = state.alt[key] || 0;
      const share = c.financial > 0 ? v / c.financial * 100 : 0;
      return '<button type="button" class="alt-product-row" data-alt-trade="' + key + '">' +
        '<span class="alt-dot" style="background:' + meta.color + '"></span>' +
        '<span class="alt-product-main"><b>' + meta.name + '</b><em>' + (meta.hot ? '热点：' + meta.hot : meta.group) + '</em></span>' +
        '<span class="alt-product-val"><strong>' + money(v) + '</strong><em>' + Math.round(share) + '%</em></span>' +
        '<span class="alt-product-go">交易</span></button>';
    }).join('');
    box.querySelectorAll('[data-alt-trade]').forEach((btn) => {
      btn.addEventListener('click', () => openAltTrade(btn.dataset.altTrade));
    });
  }

  const MARKET_CATEGORIES = ['全部', '贵金属', '商品', '宽基/风格', '固收', '海外', '行业主题', '可选'];
  function marketCategory(key) {
    const g = D.ALT_PRODUCTS[key].group;
    if (g === '宽基') return '宽基/风格';
    if (g === '海外/港股') return '海外';
    if (g === '另类' || g === '杠杆工具') return '可选';
    return g;
  }

  function assetMarketHTML(filter) {
    const keys = Object.keys(D.ALT_PRODUCTS).filter((key) => filter === '全部' || marketCategory(key) === filter);
    const chips = MARKET_CATEGORIES.map((cat) =>
      '<button type="button" class="am-chip' + (cat === filter ? ' active' : '') + '" data-market-filter="' + cat + '">' + cat + '</button>'
    ).join('');
    const cards = keys.map((key) => {
      const meta = D.ALT_PRODUCTS[key];
      const av = meta.availableFrom || 0;
      const available = state.month >= av;
      const v = state.alt[key] || 0;
      const hot = meta.hot ? '热点：' + meta.hot : meta.group;
      return '<article class="market-card' + (available ? '' : ' unavailable') + '">' +
        '<div class="market-card-top"><span class="market-dot" style="background:' + meta.color + '"></span>' +
          '<div class="market-card-name"><b>' + meta.name + '</b><em>' + hot + '</em></div>' +
          '<strong>' + money(v) + '</strong></div>' +
        '<p>' + meta.desc + '</p>' +
        '<div class="market-card-foot"><span>' + (available ? marketCategory(key) : '还没上市 · ' + label(av)) + '</span>' +
          '<div><button type="button" class="market-kline" data-market-kline="' + key + '" ' + (available ? '' : 'disabled') + '>K线</button>' +
          '<button type="button" class="market-trade" data-market-trade="' + key + '" ' + (available ? '' : 'disabled') + '>' + (available ? '交易' : '还没上市') + '</button></div></div>' +
        '</article>';
    }).join('');
    return '<div class="market-filter">' + chips + '</div><div class="market-grid">' + cards + '</div>';
  }

  function bindAssetMarket(wrap, filter) {
    wrap.querySelectorAll('[data-market-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        wrap.querySelectorAll('[data-market-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        const body = wrap.querySelector('#asset-market-body');
        if (body) {
          body.innerHTML = assetMarketHTML(btn.dataset.marketFilter);
          bindAssetMarket(wrap, btn.dataset.marketFilter);
        }
      });
    });
    wrap.querySelectorAll('[data-market-trade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeModal();
        openAltTrade(btn.dataset.marketTrade);
      });
    });
    wrap.querySelectorAll('[data-market-kline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeModal();
        investAsset = btn.dataset.marketKline;
        openInvestDetail();
      });
    });
  }

  function tradeChange(key) {
    if (state.month <= 0) return null;
    const m = state.month - 1;
    if (key === 'hs300') return D.INDEX_MONTHLY[m];
    if (key === 'futures') return (D.GOLD_MONTHLY[m] || 0) * D.FUTURES_LEVERAGE;
    if (key === 'project') return D.PROJECT_RATE / 12;
    return (D.ASSET_RETURNS[key] || [])[m] || 0;
  }

  function openTradeCenter(side) {
    const isSell = side === 'sell';
    let keys;
    if (isSell) {
      keys = [];
      if (fundValue() > 0.5) keys.push('hs300');
      Object.keys(D.ALT_PRODUCTS).forEach((key) => { if ((state.alt[key] || 0) > 0.5) keys.push(key); });
    } else {
      keys = ['hs300', ...Object.keys(D.ALT_PRODUCTS).filter((key) => key !== 'project')];
    }
    const rows = keys.map((key) => {
      const meta = key === 'hs300'
        ? { name: '沪深300', group: '长钱核心', availableFrom: 0, color: '#ff9500' }
        : D.ALT_PRODUCTS[key];
      const available = state.month >= (meta.availableFrom || 0);
      const value = key === 'hs300' ? fundValue() : (state.alt[key] || 0);
      const chg = tradeChange(key);
      const chgText = chg == null ? '—' : ((chg >= 0 ? '+' : '') + chg.toFixed(1) + '%');
      return '<div class="tc-row' + (available ? '' : ' unavailable') + '">' +
        '<span class="tc-dot" style="background:' + (meta.color || '#8e8e93') + '"></span>' +
        '<div class="tc-name"><b>' + meta.name + '</b><em>' + meta.group + (available ? '' : ' · 还没上市') + '</em></div>' +
        '<div class="tc-value"><b>' + money(value) + '</b><em class="' + (chg >= 0 ? 'pos' : 'neg') + '">' + chgText + '</em></div>' +
        '<div class="tc-actions"><button type="button" class="tc-kline" data-tc-kline="' + key + '" ' + (available ? '' : 'disabled') + '>K线</button><button type="button" class="tc-trade" data-tc-trade="' + key + '" ' + (available ? '' : 'disabled') + '>' + (isSell ? '卖出' : '买入') + '</button></div>' +
      '</div>';
    }).join('');
    const empty = isSell && !keys.length ? '<p class="tc-empty">还没有可卖出的持仓。</p>' : '';
    const wrap = openModal({
      className: 'trade-center-modal',
      kicker: isSell ? 'SELL' : 'BUY',
      title: isSell ? '卖出投资' : '买入投资',
      body: '<div class="tc-list">' + rows + empty + '</div>',
      dismissible: true,
      actions: [{ label: '关闭', onClick: closeModal }]
    });
    if (!wrap) return;
    wrap.querySelectorAll('[data-tc-kline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeModal();
        investAsset = btn.dataset.tcKline;
        openInvestDetail();
      });
    });
    wrap.querySelectorAll('[data-tc-trade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.tcTrade;
        closeModal();
        if (key === 'hs300') {
          openTransferModal(isSell
            ? { from: 'fund', to: 'cash', title: '卖出沪深300' }
            : { from: 'cash', to: 'fund', title: '买入沪深300' });
        } else {
          openAltTrade(key, isSell ? 'sell' : 'buy');
        }
      });
    });
  }

  function openAltSellModal() {
    const keys = Object.keys(D.ALT_PRODUCTS).filter((k) => (state.alt[k] || 0) > 0.5);
    if (!keys.length) {
      toast('还没有可卖出的可选资产', '');
      return;
    }
    const body = '<div class="alt-sell-list">' + keys.map((key) => {
      const meta = D.ALT_PRODUCTS[key];
      return '<button type="button" class="alt-sell-row" data-alt-sell="' + key + '"><span><b>' + meta.name + '</b><em>' + meta.group + '</em></span><strong>' + money(state.alt[key] || 0) + '</strong><i>卖出</i></button>';
    }).join('') + '</div>';
    const wrap = openModal({
      className: 'alt-sell-modal',
      kicker: 'SELL',
      title: '卖出可选资产',
      body,
      dismissible: true,
      actions: [{ label: '关闭', onClick: closeModal }]
    });
    if (!wrap) return;
    wrap.querySelectorAll('[data-alt-sell]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.altSell;
        closeModal();
        openAltTrade(key, 'sell');
      });
    });
  }

  function openAssetMarket() {
    const wrap = openModal({
      className: 'asset-market-modal',
      kicker: 'ASSET MARKET',
      title: '资产超市',
      body: '<div id="asset-market-body">' + assetMarketHTML('全部') + '</div>',
      dismissible: true,
      actions: [{ label: '关闭', onClick: closeModal }]
    });
    if (!wrap) return;
    bindAssetMarket(wrap, '全部');
  }

  function openAltTrade(product, initialSide = 'buy') {
    const meta = D.ALT_PRODUCTS[product];
    if (!meta) return;
    if (state.month < (meta.availableFrom || 0)) { toast(meta.name + ' 还没上市', 'danger'); return; }
    const current = state.alt[product] || 0;
    let side = initialSide === 'sell' ? 'sell' : 'buy';
    const locked = product === 'project' && state.alt.projectUnlock != null && state.month < state.alt.projectUnlock;
    const lockText = product === 'project'
      ? (current > 0.5
        ? (locked ? '当前仓位锁定至 ' + label(state.alt.projectUnlock) + '，提前退出扣 5%。' : '当前仓位已过锁定期，可随时退出。')
        : '买入后锁定 36 个月，提前退出扣 5%。')
      : '';
    const body =
      '<p class="alt-trade-desc">' + meta.desc + '</p>' +
      '<div class="alt-trade-meta"><span>当前持有 <b>' + money(current) + '</b></span><span>起投 <b>' + money(meta.min) + '</b></span><span>费率 <b>' + (meta.fee * 100).toFixed(1) + '%</b></span></div>' +
      (lockText ? '<p class="alt-trade-lock">' + lockText + '</p>' : '') +
      (product !== 'project' ? '<button type="button" class="alt-trade-chart" data-alt-kline>查看月 K 线 →</button>' : '') +
      '<div class="alt-side-row"><span>方向</span><div class="segmented" id="alt-trade-side"><button type="button" data-side="buy" class="active">买入</button><button type="button" data-side="sell">卖出</button></div></div>' +
      '<label class="field" id="alt-trade-from-field"><span>资金来源</span><select id="alt-trade-from"><option value="cash">活钱 · 货币基金</option><option value="wealth">稳钱 · 银行理财</option><option value="fund">长钱 · 沪深300</option></select></label>' +
      '<p class="trade-available" id="alt-trade-available"></p>' +
      '<label class="field amount-field"><span>金额</span><div class="amount-input"><span>¥</span><input id="alt-trade-amount" type="number" inputmode="numeric" min="0" step="100" placeholder="0"><button type="button" id="alt-trade-max" class="max-btn">最大</button></div></label>' +
      '<div class="quick-amounts" id="alt-trade-quick"><button type="button" data-amt="10000">1万</button><button type="button" data-amt="50000">5万</button><button type="button" data-amt="100000">10万</button></div>' +
      '<div class="transfer-preview" id="alt-trade-preview"></div>' +
      (product === 'futures' ? '<p class="fineprint" style="color:var(--red)">5 倍杠杆：金价单月下跌 20%，保证金可能归零。</p>' : '');

    const wrap = openModal({
      kicker: 'ALT INVESTMENT',
      title: '交易 · ' + meta.name,
      body,
      dismissible: true,
      actions: [
        { label: '取消', onClick: closeModal },
        { label: '确认买入', primary: true, onClick: () => doAltConfirm() }
      ]
    });
    if (!wrap) return;
    const klineBtn = wrap.querySelector('[data-alt-kline]');
    if (klineBtn) {
      klineBtn.addEventListener('click', () => {
        closeModal();
        investAsset = product;
        openInvestDetail();
      });
    }

    const amountEl = wrap.querySelector('#alt-trade-amount');
    const fromEl = wrap.querySelector('#alt-trade-from');
    const availableEl = wrap.querySelector('#alt-trade-available');
    const previewEl = wrap.querySelector('#alt-trade-preview');
    const confirmBtn = wrap.querySelectorAll('[data-action]')[1];
    const maxBtn = wrap.querySelector('#alt-trade-max');

    function updateAvailable() {
      if (!availableEl) return;
      if (side === 'sell') {
        availableEl.innerHTML = '可卖出：<b>' + money(current) + '</b>';
      } else {
        const from = fromEl.value;
        availableEl.innerHTML = '可用余额：<b>' + money(altSourceAvailable(from)) + '</b> <em>' + accountName(from) + '</em>';
      }
    }
    function preview() {
      const amount = Number(amountEl.value) || 0;
      if (!amount) { previewEl.textContent = '填写金额后，这里会显示费用与到账。'; return; }
      if (side === 'sell') {
        if (amount > current + 0.5) { previewEl.innerHTML = '<span style="color:var(--red)">超过当前持有市值 ' + money(current) + '。</span>'; return; }
        const rate = altFeeRate(product, true);
        const fee = amount * rate;
        previewEl.innerHTML = '卖出 <b>' + money(amount) + '</b>，费用 <b>' + money(fee) + '</b>' +
          (rate >= 0.05 ? '（提前退出违约金 5%）' : '') + '，预计到账 <b>' + money(amount - fee) + '</b>。';
      } else {
        const from = fromEl.value;
        const base = from === 'fund' ? amount * (1 - FUND_SELL_FEE) : amount;
        const fee = base * altFeeRate(product, false);
        previewEl.innerHTML = '用 <b>' + money(amount) + '</b> 买入，费用 <b>' + money(fee) + '</b>' +
          (from === 'fund' ? '（另含基金赎回费 0.5%）' : '') + '，预计入账 <b>' + money(base - fee) + '</b>。';
      }
    }
    function setSide(s) {
      side = s;
      wrap.querySelectorAll('#alt-trade-side button').forEach((b) => b.classList.toggle('active', b.dataset.side === s));
      const fromField = wrap.querySelector('#alt-trade-from-field');
      if (fromField) fromField.style.display = s === 'sell' ? 'none' : '';
      if (confirmBtn) confirmBtn.textContent = s === 'sell' ? '确认卖出' : '确认买入';
      if (maxBtn) maxBtn.textContent = s === 'sell' ? '全部' : '最大';
      updateAvailable();
      preview();
    }
    function doAltConfirm() {
      const amount = amountEl.value;
      if (side === 'sell') {
        if (sellAlt(product, amount)) closeModal();
      } else {
        if (buyAlt(product, amount, fromEl.value)) closeModal();
      }
    }

    wrap.querySelectorAll('#alt-trade-side button').forEach((b) => b.addEventListener('click', () => setSide(b.dataset.side)));
    amountEl.addEventListener('input', preview);
    fromEl.addEventListener('change', () => { updateAvailable(); preview(); });
    maxBtn.addEventListener('click', () => {
      const v = side === 'sell' ? current : altSourceAvailable(fromEl.value);
      amountEl.value = Math.floor(v);
      preview();
    });
    wrap.querySelectorAll('#alt-trade-quick button').forEach((b) => b.addEventListener('click', () => {
      amountEl.value = b.dataset.amt;
      preview();
    }));
    setSide(side);
    setTimeout(() => amountEl.focus({ preventScroll: true }), 80);
  }

  function renderHoldings() {
    const c = calcs();
    const fundEl = $('#holding-fund');
    const profit = c.fundVal - state.fundCost;
    if (c.fundVal > 0.5) {
      fundEl.innerHTML = '<div class="holding-title"><span>长钱 · 沪深300</span><span>' + money(c.fundVal) + '</span></div>' +
        '<div class="holding-row"><span>持有份额</span><b>' + state.fundUnits.toFixed(2) + '</b></div>' +
        '<div class="holding-row"><span>单位净值</span><b>' + state.indexNav.toFixed(4) + '</b></div>' +
        '<div class="holding-row"><span>持仓成本</span><b>' + money(state.fundCost) + '</b></div>' +
        '<div class="holding-row"><span>持有收益</span><b class="' + (profit >= 0 ? 'pos' : 'neg') + '">' + signedMoney(profit) + '（' + pct(state.fundCost > 0 ? profit / state.fundCost * 100 : 0) + '）</b></div>' +
        '<div class="holding-row"><span>已实现收益</span><b class="' + (state.fundRealized >= 0 ? 'pos' : 'neg') + '">' + signedMoney(state.fundRealized) + '</b></div>' +
        '<div class="holding-row"><span>累计费用</span><b>' + money(state.stats.fundFees, 2) + '</b></div>';
    } else {
      fundEl.innerHTML = '<div class="holding-title"><span>长钱 · 沪深300</span><span>¥0</span></div><div class="holding-empty">还没有开始定投。在「资金调配」里买入第一笔，或设置10年定投金额。</div>';
    }

    const wealthEl = $('#holding-wealth');
    if (state.wealth > 0.5) {
      const { y } = ym(state.month);
      wealthEl.style.display = '';
      wealthEl.innerHTML = '<div class="holding-title"><span>稳钱 · 银行理财</span><span>' + money(state.wealth) + '</span></div>' +
        '<div class="holding-row"><span>参考年化</span><b>' + (D.WEALTH_RATE[y] || 2).toFixed(1) + '%</b></div>' +
        '<div class="holding-row"><span>累计收益</span><b class="' + ((state.wealthInterest || 0) >= 0 ? 'pos' : 'neg') + '">' + signedMoney(state.wealthInterest || 0, 2) + '</b></div>' +
        '<div class="holding-row"><span>产品类型</span><b>R2 · 净值型</b></div>' +
        '<div class="holding-row"><span>赎回</span><b>随时可取 · 无手续费</b></div>' +
        '<div class="holding-row"><span>风险提示</span><b>不保本，净值会波动</b></div>';
    } else {
      wealthEl.innerHTML = '';
      wealthEl.style.display = 'none';
    }

    const depEl = $('#holding-deposits');
    let depHtml = '<div class="holding-title"><span>稳钱 · 存款</span><span>' + money(c.depVal + state.depositPending) + '</span></div>';
    if (state.deposits.length) {
      const sorted = state.deposits.slice().sort((a, b) => a.end - b.end);
      depHtml += sorted.map((d) => {
        const v = depositValue(d);
        const mature = state.month >= d.end;
        const offline = d.channel === 'online' && state.month >= 36;
        return '<div class="deposit-item ' + (mature ? 'matured' : '') + '">' +
          '<div class="dep-top"><span>' + depositName(d) + ' · ' + money(d.principal) + '</span><span>' + d.rate.toFixed(2) + '%</span></div>' +
          '<div class="dep-meta"><span>' + (mature ? '已到期' : (offline ? '已下架 · 存量到期 · ' : '') + label(d.end) + ' 到期') + ' · 现值 ' + money(v) + ' · 利息 ' + money(v - d.principal) + '</span>' +
          (mature ? '' : '<button data-break="' + d.id + '">提前支取</button>') + '</div></div>';
      }).join('');
    } else {
      depHtml += '<div class="holding-empty">还没有存款。三年定存可以锁利率，互联网存款只在 2021 年前限时开放。</div>';
    }
    if (state.depositPending > 0.5) {
      depHtml += '<div class="holding-row"><span>定存待存（满 1 万自动存入）</span><b>' + money(state.depositPending) + '</b></div>';
    }
    depEl.innerHTML = depHtml;

    const altEl = $('#holding-alt');
    if (altEl) {
      const altKeys = Object.keys(D.ALT_PRODUCTS);
      const altTotal = c.altVal;
      const altCost = state.altCost || Object.keys(D.ALT_PRODUCTS).reduce((o, k) => { o[k] = 0; return o; }, {});
      const altCostTotal = altKeys.reduce((sum, key) => sum + (altCost[key] || 0), 0);
      const altProfit = altTotal - altCostTotal;
      let altHtml = '<div class="holding-title"><span>可选 · 黄金 / 白银 / 主题 / 海外 / 商品</span><span>' + money(altTotal) + '</span></div>';
      if (altTotal > 0.5) {
        altHtml += altKeys.map((key) => {
          const v = state.alt[key] || 0;
          if (v <= 0.5) return '';
          const meta = D.ALT_PRODUCTS[key];
          const cost = altCost[key] || 0;
          const profit = v - cost;
          let lock = '';
          if (key === 'project' && state.alt.projectUnlock != null) {
            lock = state.month < state.alt.projectUnlock ? ' · 锁定至 ' + label(state.alt.projectUnlock) : ' · 已可退出';
          }
          return '<div class="holding-row"><span>' + meta.name + lock + '</span><b>' + money(v) + '</b></div>' +
            '<div class="holding-row"><span>　投入 / 持有收益</span><b>' + money(cost) + ' / <span class="' + (profit >= 0 ? 'pos' : 'neg') + '">' + signedMoney(profit) + '</span></b></div>';
        }).join('');
        altHtml += '<div class="holding-row"><span>可选累计投入</span><b>' + money(altCostTotal) + '</b></div>' +
          '<div class="holding-row"><span>可选持有收益</span><b class="' + (altProfit >= 0 ? 'pos' : 'neg') + '">' + signedMoney(altProfit) + '</b></div>';
        if ((state.altRealized || 0) > 0.5 || (state.altRealized || 0) < -0.5) {
          altHtml += '<div class="holding-row"><span>可选已实现收益</span><b class="' + ((state.altRealized || 0) >= 0 ? 'pos' : 'neg') + '">' + signedMoney(state.altRealized) + '</b></div>';
        }
      } else {
        altHtml += '<div class="holding-empty">还没有可选投资。去「资产超市」挑一个你感兴趣的资产。</div>';
      }
      altHtml += '<button type="button" class="alt-holdings-link" data-alt-open>去资产超市 →</button>';
      altEl.innerHTML = altHtml;
    }

    const p2pEl = $('#holding-p2p');
    if (state.p2p > 0.5) {
      p2pEl.innerHTML = '<div class="holding-title"><span>稳钱 · 高收益理财</span><span>' + money(state.p2p) + '</span></div>' +
        '<div class="holding-row"><span>约定年化</span><b>9.00%</b></div>' +
        '<div class="holding-row"><span>风险</span><b style="color:var(--danger)">非保本 · 已出现行业风险</b></div>';
    } else if (state.stats.p2pLoss > 0.5) {
      p2pEl.innerHTML = '<div class="holding-title"><span>高收益理财 · 已清仓</span><span style="color:var(--danger)">-' + money(state.stats.p2pLoss) + '</span></div>' +
        '<div class="holding-empty">这是你为“高收益”付出的学费。它已经变成你投资体系里的一道防线。</div>';
    } else {
      p2pEl.innerHTML = '';
      p2pEl.style.display = 'none';
    }
    if (state.p2p > 0.5 || state.stats.p2pLoss > 0.5) p2pEl.style.display = '';

    const houseEl = $('#holding-house');
    if (state.house) {
      const eq = Math.max(0, state.house.value - state.house.loan);
      houseEl.innerHTML = '<div class="holding-title"><span>房产 · 自住</span><span>' + money(state.house.value) + '</span></div>' +
        '<div class="holding-row"><span>贷款余额</span><b>' + money(state.house.loan) + '</b></div>' +
        '<div class="holding-row"><span>房产净值</span><b>' + money(eq) + '</b></div>' +
        '<div class="holding-row"><span>月供 / 已付利息</span><b>' + money(state.house.payment) + ' / ' + money(state.house.interestPaid || 0) + '</b></div>';
    } else {
      houseEl.innerHTML = '<div class="holding-title"><span>房产</span><span>—</span></div><div class="holding-empty">还没有买房。房租已经包含在每月生活支出里。</div>';
    }

    const lifeEl = $('#holding-life');
    const tags = [];
    if (state.life.married) tags.push('已婚');
    if (state.life.car) tags.push('有车');
    if (state.life.child) tags.push('有孩子');
    if (state.life.travel > 0) tags.push('去过远方');
    lifeEl.innerHTML = '<div class="holding-title"><span>生活档案</span><span>' + tags.length + ' 项</span></div>' +
      (tags.length ? '<div class="holding-row"><span>' + tags.join(' · ') + '</span><b>生活感 ' + state.lifePoints + '</b></div>' : '<div class="holding-empty">十年还长，故事刚开始。</div>');
  }

  function renderAdvance() {
    const next = state.month + 1;
    const txt = state.month >= TOTAL - 1 ? '查看十年复盘' : '推进到 ' + label(next);
    $('#advance-label').textContent = txt;
    const mb = $('#btn-advance-mobile');
    if (mb) mb.textContent = state.month >= TOTAL - 1 ? '查看复盘' : '推进一个月';
    $('#btn-fast').disabled = state.pendingEvent != null || state.finished;
    const fm = $('#btn-fast-mobile');
    if (fm) fm.disabled = state.pendingEvent != null || state.finished;
  }

  /* ============================================================
   * 弹窗
   * ============================================================ */
  let modalEl = null;
  let modalKeyHandler = null;

  function allocationItems() {
    const c = calcs();
    const items = [];
    const push = (name, value, color) => {
      if (value > 0.5) items.push({ name, value, color });
    };
    push('活钱 · 货币基金', state.cash, '#0071e3');
    push('银行理财', state.wealth, '#5e5ce6');
    push('存款', c.depVal + state.depositPending, '#8e8e93');
    push('高收益理财', state.p2p, '#ff3b30');
    push('沪深300', c.fundVal, '#ff9500');
    Object.keys(D.ALT_PRODUCTS).forEach((key) => {
      const meta = D.ALT_PRODUCTS[key];
      push(meta.name, c.alt[key] || 0, meta.color);
    });
    push('房产净值', c.houseEquity, '#c7c7cc');
    return items;
  }

  function investDonut(items, total) {
    const r = 54, cx = 80, cy = 80, C = 2 * Math.PI * r;
    let offset = 0;
    const segs = items.map((item) => {
      const len = total > 0 ? Math.max(0, Math.min(C, item.value / total * C)) : 0;
      const seg = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + item.color + '" stroke-width="18" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"/>';
      offset += len;
      return seg;
    }).join('');
    return '<svg viewBox="0 0 160 160" role="img" aria-label="资产配置">' +
      '<circle cx="80" cy="80" r="54" fill="none" stroke="#ececf0" stroke-width="18"/>' +
      segs +
      '<text x="80" y="76" text-anchor="middle" font-size="9" fill="#86868b">总资产</text>' +
      '<text x="80" y="95" text-anchor="middle" font-size="16" font-weight="600" fill="#1d1d1f">' + compact(total) + '</text>' +
      '</svg>';
  }

  function investHTML() {
    const c = calcs();
    const items = allocationItems();
    const total = items.reduce((sum, item) => sum + item.value, 0);
    const invested = Math.max(0, c.financial - state.cash);
    const investRatio = c.netWorth > 0 ? invested / c.netWorth * 100 : 0;
    const risk = c.fundVal + c.altVal;
    const riskRatio = c.financial > 0 ? risk / c.financial * 100 : 0;
    const altCost = state.altCost || {};
    const altCostTotal = Object.keys(D.ALT_PRODUCTS).reduce((sum, key) => sum + (altCost[key] || 0), 0);
    const holdingCost = state.fundCost + altCostTotal;
    const holdingGain = (c.fundVal - state.fundCost) + (c.altVal - altCostTotal);
    const holdingPct = holdingCost > 0 ? holdingGain / holdingCost * 100 : 0;
    const coverage = state.cash / Math.max(1, monthlyExpense());
    const legend = items.map((item) => '<div class="invest-legend-row">' +
      '<i style="background:' + item.color + '"></i>' +
      '<span>' + esc(item.name) + '</span>' +
      '<b>' + money(item.value) + '</b>' +
      '<em>' + Math.round(total > 0 ? item.value / total * 100 : 0) + '%</em>' +
      '</div>').join('');
    const options = Object.keys(INVEST_ASSETS).map((key) =>
      '<option value="' + key + '"' + (key === investAsset ? ' selected' : '') + '>' + INVEST_ASSETS[key].name + '</option>'
    ).join('');

    return '' +
      '<div class="invest-top">' +
        '<div class="invest-kpi"><span>投资资产</span><b>' + money(invested) + '</b><em>占净资产 ' + Math.round(investRatio) + '%</em></div>' +
        '<div class="invest-kpi"><span>风险资产</span><b>' + money(risk) + '</b><em>占理财资产 ' + Math.round(riskRatio) + '%</em></div>' +
        '<div class="invest-kpi"><span>长钱 + 可选持有收益</span><b class="' + (holdingGain >= 0 ? 'pos' : 'neg') + '">' + signedMoney(holdingGain) + '</b><em>' + (holdingCost > 0 ? pct(holdingPct) : '尚无持仓') + '</em></div>' +
        '<div class="invest-kpi"><span>现金覆盖</span><b>' + coverage.toFixed(1) + ' 个月</b><em>应急金</em></div>' +
      '</div>' +
      '<div class="invest-section">' +
        '<div class="invest-section-head"><h3>具体配置</h3><span>ALLOCATION</span></div>' +
        '<div class="invest-alloc">' +
          '<div class="invest-donut">' + investDonut(items, total) + '</div>' +
          '<div class="invest-legend">' + (legend || '<div class="invest-empty">还没有资产</div>') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="invest-section">' +
        '<div class="invest-chart-head">' +
          '<div class="invest-section-head" style="margin:0"><h3>行情 K 线</h3><span>月K · 最近 24 个月</span></div>' +
          '<select id="invest-asset">' + options + '</select>' +
        '</div>' +
        '<div class="invest-chart-wrap"><svg id="invest-kline" viewBox="0 0 760 245" preserveAspectRatio="none" role="img" aria-label="行情K线"></svg></div>' +
        '<div class="invest-kline-meta" id="invest-kline-meta"></div>' +
      '</div>';
  }

  function fmtAssetPrice(v, cfg) {
    return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: cfg.decimals, maximumFractionDigits: cfg.decimals });
  }

  function renderInvestKline() {
    const svg = $('#invest-kline');
    if (!svg) return;
    const cfg = INVEST_ASSETS[investAsset] || INVEST_ASSETS.hs300;
    const meta = $('#invest-kline-meta');
    const sel = $('#invest-asset');
    if (sel) sel.value = investAsset;
    if (state.month < (cfg.availableFrom || 0)) {
      svg.innerHTML = '';
      if (meta) meta.innerHTML = '<span>' + cfg.name + ' 还没上市，当前没有行情。</span>';
      return;
    }
    const lastIdx = state.month - 1; // last completed game month; -1 at start
    const pre = Array.isArray(cfg.preHistory) ? cfg.preHistory : [];
    const preScale = (investAsset === 'hs300' && pre.length && cfg.ohlc && cfg.ohlc[0])
      ? cfg.ohlc[0][0] / pre[pre.length - 1][4]
      : 1;
    const preBars = pre.map((row, i) => ({
      m: i - pre.length,
      label: row[0],
      open: row[1] * preScale, high: row[2] * preScale, low: row[3] * preScale, close: row[4] * preScale,
      ret: null
    }));
    const gameBars = [];
    for (let m = 0; m <= lastIdx; m++) {
      const b = cfg.ohlc && cfg.ohlc[m];
      if (!b) continue;
      gameBars.push({
        m,
        label: ym(m).y + '-' + String(ym(m).mo).padStart(2, '0'),
        open: b[0], high: b[1], low: b[2], close: b[3],
        ret: cfg.data[m] || 0
      });
    }
    const full = preBars.concat(gameBars).sort((a, b) => a.m - b.m);
    if (!full.length) {
      svg.innerHTML = '';
      if (meta) meta.innerHTML = '<span>' + cfg.name + ' 暂无历史行情；推进一个月后显示本月行情。</span>';
      return;
    }
    const from = lastIdx - 23; // at least 24 months including pre-game history
    const view = full.filter((p) => p.m >= from && p.m <= lastIdx);
    if (!view.length) {
      svg.innerHTML = '';
      if (meta) meta.innerHTML = '<span>' + cfg.name + ' 暂无历史行情。</span>';
      return;
    }
    const W = 760, H = 245, L = 44, R = 58, T = 14, B = 24;
    const iw = W - L - R, ih = H - T - B;
    let min = Math.min.apply(null, view.map((p) => p.low));
    let max = Math.max.apply(null, view.map((p) => p.high));
    const pad = (max - min) * 0.07 || 1;
    min -= pad;
    max += pad;
    const x = (i) => L + (i + 0.5) / view.length * iw;
    const y = (v) => T + ih - ((v - min) / (max - min)) * ih;
    const cw = Math.max(3, Math.min(13, iw / view.length * 0.55));

    const grid = [0, 1, 2, 3].map((i) => {
      const v = min + (max - min) * i / 3;
      const py = y(v);
      return '<line x1="' + L + '" y1="' + py.toFixed(1) + '" x2="' + (W - R) + '" y2="' + py.toFixed(1) + '" stroke="rgba(0,0,0,.08)" stroke-dasharray="3 5"/>' +
        '<text x="' + (L - 7) + '" y="' + (py + 3).toFixed(1) + '" text-anchor="end" font-size="8" fill="#86868b" font-family="SF Mono, monospace">' + fmtAssetPrice(v, cfg) + '</text>';
    }).join('');

    const candles = view.map((p, i) => {
      const up = p.close >= p.open;
      const color = up ? '#ff3b30' : '#34c759';
      const cx = x(i);
      const bodyTop = y(Math.max(p.open, p.close));
      const bodyH = Math.max(1.5, Math.abs(y(p.open) - y(p.close)));
      return '<line x1="' + cx.toFixed(1) + '" y1="' + y(p.high).toFixed(1) + '" x2="' + cx.toFixed(1) + '" y2="' + y(p.low).toFixed(1) + '" stroke="' + color + '" stroke-width="1"/>' +
        '<rect x="' + (cx - cw / 2).toFixed(1) + '" y="' + bodyTop.toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + bodyH.toFixed(1) + '" rx="1" fill="' + color + '"/>';
    }).join('');

    const maPath = (n) => {
      let d = '';
      for (let i = 0; i < view.length; i++) {
        if (i < n - 1) continue;
        let sum = 0;
        for (let j = i - n + 1; j <= i; j++) sum += view[j].close;
        d += (d ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(sum / n).toFixed(1);
      }
      return d;
    };

    const labels = view.map((p, i) => {
      const year = p.label ? Number(p.label.slice(0, 4)) : null;
      const show = i === 0 || (p.label && p.label.slice(5, 7) === '01' && year % 2 === 0);
      return show ? '<text x="' + x(i) + '" y="' + (H - 6) + '" font-size="8" fill="#86868b" font-family="SF Mono, monospace" text-anchor="middle">' + year + '</text>' : '';
    }).join('');

    const last = view[view.length - 1];
    const ly = y(last.close);
    const priceLine = '<line x1="' + L + '" y1="' + ly.toFixed(1) + '" x2="' + (W - R) + '" y2="' + ly.toFixed(1) + '" stroke="#0071e3" stroke-width="1" stroke-dasharray="3 4" opacity=".45"/>' +
      '<text x="' + (W - R + 5) + '" y="' + (ly + 3).toFixed(1) + '" font-size="8.5" fill="#0071e3" font-family="SF Mono, monospace">' + fmtAssetPrice(last.close, cfg) + '</text>';

    svg.innerHTML = grid + labels +
      '<path d="' + maPath(10) + '" fill="none" stroke="#ff9500" stroke-width="1" opacity=".7"/>' +
      '<path d="' + maPath(5) + '" fill="none" stroke="#0071e3" stroke-width="1" opacity=".75"/>' +
      candles + priceLine +
      '<circle cx="' + x(view.length - 1).toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="3" fill="#0071e3" stroke="#fff" stroke-width="1.4"/>';

    let holding = 0, cost = 0;
    if (investAsset === 'hs300') {
      holding = fundValue();
      cost = state.fundCost;
    } else if (investAsset === 'futures') {
      holding = state.alt.futures || 0;
      cost = (state.altCost || {}).futures || 0;
    } else {
      holding = state.alt[investAsset] || 0;
      cost = (state.altCost || {})[investAsset] || 0;
    }
    const gain = holding - cost;
    const holdText = holding > 0.5 ? '持有 ' + money(holding) + ' · 收益 ' + signedMoney(gain) : '尚未持有';
    if (meta) {
      const lYear = last.label ? last.label.slice(0, 4) : '';
      const lMon = last.label ? Number(last.label.slice(5, 7)) : '';
      const lastText = last.label ? lYear + '年' + lMon + '月' : label(last.m);
      const retText = last.ret == null ? ' · 开局前历史' : ' · 近1月 ' + pct(last.ret);
      meta.innerHTML = '<span>' + cfg.name + (cfg.note ? ' · ' + cfg.note : '') + ' · ' + lastText + ' 收盘 ' + fmtAssetPrice(last.close, cfg) + retText + '</span><span>' + holdText + '</span>';
    }
  }

  function openInvestDetail() {
    openModal({
      className: 'invest-modal',
      kicker: 'PORTFOLIO',
      title: '投资详情',
      dismissible: true,
      body: investHTML(),
      actions: [{ label: '关闭', primary: true, onClick: closeModal }]
    });
    renderInvestKline();
    const sel = $('#invest-asset');
    if (sel) {
      sel.addEventListener('change', () => {
        investAsset = sel.value;
        renderInvestKline();
      });
    }
  }

  function annualReportHTML(a) {
    const startNW = a.start ? a.start.netWorth : a.netWorth - a.netChange;
    const yearStartM = (a.year - 2018) * 12;
    const partial = !!(a.start && a.start.m > yearStartM);
    const period = partial ? label(a.start.m) + ' — ' + label(a.end.m) : a.year + '.01 — ' + a.year + '.12';
    const pct = startNW > 0 ? a.netChange / startNW * 100 : 0;
    const pctText = (pct >= 0 ? '+' : '') + pct.toFixed(1) + '%';
    const totalAbs = Math.max(1, Math.abs(a.netSavings), Math.abs(a.investmentGain));
    const wageW = Math.min(100, Math.abs(a.netSavings) / totalAbs * 100);
    const invW = Math.min(100, Math.abs(a.investmentGain) / totalAbs * 100);
    const signCls = (n) => n >= 0 ? 'pos' : 'neg';
    const listHTML = (arr) => arr.map((x) => '<li>' + esc(x) + '</li>').join('');
    const watch = a.altShare > 0.15
      ? '可选投资 ' + Math.round(a.altShare * 100) + '%，波动需要留意。'
      : (a.coverage < 6
        ? '现金只覆盖 ' + a.coverage.toFixed(1) + ' 个月开支，离 6 个月安全垫还有距离。'
        : '别把一年的行情当成能力。');
    return '' +
      '<div class="annual-hero">' +
        '<div class="annual-period">' + period + (partial ? ' · 部分年度' : '') + '</div>' +
        '<div class="annual-change ' + (a.netChange >= 0 ? '' : 'neg') + '">' + signedMoney(a.netChange) + '</div>' +
        '<p>净资产从 <b>' + money(startNW) + '</b> 到 <b>' + money(a.netWorth) + '</b>，' +
          (a.netChange >= 0 ? '增加' : '减少') + ' <b>' + money(Math.abs(a.netChange)) + '</b>（' + pctText + '）。</p>' +
      '</div>' +
      '<div class="annual-kpis">' +
        '<div class="annual-kpi"><span>工资收入</span><b>+' + money(a.income) + '</b><small>工资 + 年终奖（税后）</small></div>' +
        '<div class="annual-kpi"><span>生活 / 房贷 / 人生支出</span><b>-' + money(a.living + a.major) + '</b><small>含婚礼、旅行、买车等</small></div>' +
        '<div class="annual-kpi"><span>投资贡献</span><b class="' + signCls(a.investmentGain) + '">' + signedMoney(a.investmentGain) + '</b><small>剔除工资结余</small></div>' +
      '</div>' +
      '<div class="annual-block">' +
        '<div class="annual-block-head"><h3>钱从哪里来</h3><span>SOURCE</span></div>' +
        '<div class="annual-source-row"><span>工资净结余</span><b class="' + signCls(a.netSavings) + '">' + signedMoney(a.netSavings) + '</b></div>' +
        '<div class="annual-track"><i style="width:' + wageW.toFixed(1) + '%;background:' + (a.netSavings >= 0 ? 'var(--blue)' : 'var(--red)') + '"></i></div>' +
        '<div class="annual-source-row"><span>投资贡献</span><b class="' + signCls(a.investmentGain) + '">' + signedMoney(a.investmentGain) + '</b></div>' +
        '<div class="annual-track"><i style="width:' + invW.toFixed(1) + '%;background:' + (a.investmentGain >= 0 ? 'var(--orange)' : 'var(--red)') + '"></i></div>' +
        '<p class="annual-source-note">其中：利息/理财 ' + signedMoney(a.interestGain) + ' · 基金/可选/房产等 ' + signedMoney(a.marketGain) + '。工资净结余 = 工资收入 − 生活/房贷/人生支出。</p>' +
      '</div>' +
      '<div class="annual-block">' +
        '<div class="annual-block-head"><h3>哪一步做错了</h3><span>REVIEW</span></div>' +
        (a.mistakes.length
          ? '<ul class="annual-list annual-list-warn">' + listHTML(a.mistakes) + '</ul>'
          : '<p class="annual-good">' + ((a.altShare > 0.15 || a.coverage < 6) ? '今年没有明显的大错。最值得警惕的是：' + esc(watch) : '今年没有明显的大错，' + esc(watch)) + '</p>') +
      '</div>' +
      '<div class="annual-block">' +
        '<div class="annual-block-head"><h3>做对了什么</h3><span>KEEP</span></div>' +
        '<ul class="annual-list">' + listHTML(a.wins) + '</ul>' +
      '</div>' +
      '<div class="annual-advice"><span>明年的一个建议</span><p>' + esc(a.advice) + '</p></div>';
  }

  function openAnnualReport(a) {
    if (!a || !a.start || !a.end || !a.mistakes || !a.wins) {
      toast('这一年的详细报告还没有生成', '');
      return;
    }
    const fromReport = !!document.querySelector('#screen-report.active');
    openModal({
      className: 'annual-modal',
      kicker: 'ANNUAL REVIEW · ' + a.year,
      title: a.year + ' 年度报告',
      dismissible: false,
      body: annualReportHTML(a),
      actions: [{
        label: fromReport ? '关闭' : '继续 ' + (a.year + 1) + ' →',
        primary: true,
        onClick: () => {
          closeModal();
          if (state.pendingEvent != null) setTimeout(openPendingEvent, 200);
        }
      }]
    });
  }

  function openModal(opts) {
    closeModal();
    const root = $('#modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    const glyph = opts.glyph ? '<div class="modal-glyph ' + (opts.glyphTone || '') + '">' + opts.glyph + '</div>' : '';
    const actions = opts.actions && opts.actions.length
      ? '<div class="modal-actions">' + opts.actions.map((a, i) => '<button class="btn ' + (a.primary ? 'btn-primary' : 'btn-ghost') + ' btn-sm" data-action="' + i + '">' + esc(a.label) + '</button>').join('') + '</div>'
      : '';
    const options = opts.options && opts.options.length
      ? '<div class="modal-options">' + opts.options.map((o, i) =>
        '<button class="option-btn" data-option="' + i + '" ' + (o.disabled ? 'disabled' : '') + '>' +
        '<span class="option-main"><span class="option-label">' + esc(o.label) + '</span>' +
        (o.note ? '<span class="option-note">' + esc(o.note) + '</span>' : '') + '</span>' +
        '<span class="option-arrow">' + (o.disabled ? '×' : '→') + '</span></button>').join('') + '</div>'
      : '';

    wrap.innerHTML = '<div class="modal' + (opts.className ? ' ' + opts.className : '') + '" role="dialog" aria-modal="true">' +
      (opts.dismissible ? '<button class="modal-x" aria-label="关闭">×</button>' : '') +
      (opts.kicker ? '<div class="modal-kicker">' + esc(opts.kicker) + '</div>' : '') +
      glyph +
      '<h2 class="modal-title">' + opts.title + '</h2>' +
      '<div class="modal-body">' + opts.body + '</div>' +
      options + actions + '</div>';

    root.appendChild(wrap);
    document.body.classList.add('locked');
    modalEl = wrap;

    if (opts.dismissible) {
      wrap.addEventListener('click', (e) => {
        if (e.target === wrap) closeModal();
      });
      const x = wrap.querySelector('.modal-x');
      if (x) x.addEventListener('click', closeModal);
    }
    if (opts.options) {
      wrap.querySelectorAll('.option-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.option);
          const o = opts.options[idx];
          if (o.disabled) return;
          o.onClick && o.onClick();
        });
      });
    }
    if (opts.actions) {
      wrap.querySelectorAll('[data-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const a = opts.actions[Number(btn.dataset.action)];
          if (a.onClick) a.onClick();
        });
      });
    }
    modalKeyHandler = (e) => {
      if (e.key === 'Escape' && opts.dismissible) closeModal();
    };
    document.addEventListener('keydown', modalKeyHandler);
    const first = wrap.querySelector('.option-btn:not(:disabled), [data-action], .modal-x');
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 50);
    return wrap;
  }

  function closeModal() {
    if (!modalEl) return;
    modalEl.remove();
    modalEl = null;
    document.body.classList.remove('locked');
    if (modalKeyHandler) document.removeEventListener('keydown', modalKeyHandler);
    modalKeyHandler = null;
  }

  function showRules() {
    const icon = {
      split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 12V4M12 12l6.5 4.5"/></svg>',
      repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
      arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>'
    };
    openModal({
      className: 'quick-guide-modal',
      kicker: 'HOW TO PLAY',
      title: '三步就够了',
      dismissible: true,
      body:
        '<div class="quick-steps">' +
          '<div class="quick-step"><span class="quick-icon">' + icon.split + '</span><b>分钱</b><p>10 万分成活钱、稳钱、长钱</p></div>' +
          '<i class="quick-arrow">→</i>' +
          '<div class="quick-step"><span class="quick-icon">' + icon.repeat + '</span><b>每月</b><p>工资扣掉生活，剩下定投 + 存钱</p></div>' +
          '<i class="quick-arrow">→</i>' +
          '<div class="quick-step"><span class="quick-icon">' + icon.arrow + '</span><b>点下个月</b><p>看行情；遇到大事再调整</p></div>' +
        '</div>' +
        '<p class="quick-note">不会调就用默认。先点几次，就懂了。</p>',
      actions: [{ label: '开始', primary: true, onClick: closeModal }]
    });
  }

  const INITIAL_ALLOCS = {
    conservative: { label: '保守', cash: 50, stable: 35, fund: 15, plan: { dca: 1000, cash: 55, stable: 45 } },
    balanced: { label: '均衡', cash: 30, stable: 30, fund: 40, plan: { dca: 2500, cash: 50, stable: 50 } },
    aggressive: { label: '进取', cash: 15, stable: 25, fund: 60, plan: { dca: 4000, cash: 40, stable: 60 } }
  };

  function applyInitialAllocation(key) {
    const a = INITIAL_ALLOCS[key];
    if (!a) return;
    const total = state.cash + state.wealth + fundValue();
    const targetFund = total * a.fund / 100;
    const targetWealth = total * a.stable / 100;
    const fv = fundValue();

    if (fv > targetFund + 1) {
      const proceeds = sellFundGross(fv - targetFund, { auto: true });
      state.cash += proceeds;
    } else if (fv < targetFund - 1) {
      const add = Math.min(targetFund - fv, state.cash);
      if (add > 0.5) {
        state.cash -= add;
        addFund(add, { auto: true });
      }
    }

    const wDiff = targetWealth - state.wealth;
    if (wDiff > 0.5) {
      const take = Math.min(wDiff, state.cash);
      state.wealth += take;
      state.cash -= take;
    } else if (wDiff < -0.5) {
      const take = Math.min(-wDiff, state.wealth);
      state.wealth -= take;
      state.cash += take;
    }

    state.plan = { dca: a.plan.dca, investments: a.plan.dca > 0 ? [{ key: 'hs300', amount: a.plan.dca }] : [], cash: a.plan.cash, stable: a.plan.stable, stableTarget: 'wealth', takeProfit: state.plan.takeProfit || 0 };
    state.initialChoice = key;
    log((state.month === 0 ? '开局配置：' : '快速配置：') + a.label + '型，核心资产约 ' + a.cash + '% 活钱 / ' + a.stable + '% 稳钱 / ' + a.fund + '% 长钱；每月定投 ' + money(a.plan.dca) + '，剩余结余活钱 ' + a.plan.cash + '% / 稳钱 ' + a.plan.stable + '%。', 'trade', { major: true });
  }

  function showOnboarding() {
    const { y } = ym(state.month);
    const salary = D.SALARY[y];
    const living = D.LIVING[y];
    let selected = 'balanced';

    const wrap = openModal({
      kicker: '2018 · 起点',
      title: '这是你的十年，从一张工资单开始',
      dismissible: false,
      body:
        '<p>你 26 岁，在城里有一份普通的工作。账户里有 <b>¥100,000</b> 存款，每月税后工资 <b>' + money(salary) + '</b>，房租和生活开支约 <b>' + money(living) + '</b>。</p>' +
        '<div class="onboard-summary">' +
        '<div class="onboard-stat"><span>初始资产</span><strong>¥100,000</strong></div>' +
        '<div class="onboard-stat"><span>每月结余</span><strong>约 ' + money(salary - living) + '</strong></div>' +
        '<div class="onboard-stat"><span>时间跨度</span><strong class="sm">2018.01 — 2026.10</strong></div>' +
        '<div class="onboard-stat"><span>风险偏好</span><strong class="sm">由你决定</strong></div>' +
        '</div>' +
        '<div class="initial-alloc">' +
        '<div class="initial-alloc-head"><span>这 10 万，你打算怎么放？</span><em>会立即执行</em></div>' +
        '<div class="alloc-choices">' +
        '<button type="button" class="alloc-choice" data-alloc="conservative"><b>保守</b><span>约 5万活钱 · 3.5万稳钱 · 1.5万长钱<br>月定投 ¥1,000</span></button>' +
        '<button type="button" class="alloc-choice active" data-alloc="balanced"><b>均衡</b><span>约 3万活钱 · 3万稳钱 · 4万长钱<br>月定投 ¥2,500</span></button>' +
        '<button type="button" class="alloc-choice" data-alloc="aggressive"><b>进取</b><span>约 2万活钱 · 2.5万稳钱 · 5.5万长钱<br>月定投 ¥4,000</span></button>' +
        '<button type="button" class="alloc-choice" data-alloc="none"><b>先不配置</b><span>10万继续放活钱，之后再决定</span></button>' +
        '</div></div>' +
        '<label class="field"><span>怎么称呼你（用于十年报告）</span><input id="onboard-name" maxlength="12" placeholder="留空也可以" value="' + esc(state.name || '') + '"></label>' +
        '<p class="onboard-note">配置会立即执行，并同步为你的每月结余计划（选「先不配置」则保持默认的每月计划）。之后随时可以在「每月计划」「资金调配」「资产超市」里改；黄金、白银、主题、海外、商品和进阶项目都在「资产超市」里。第一笔投资没有标准答案，选一个你现在能接受的就好。</p>',
      actions: [{
        label: '开始 2018 年', primary: true, onClick: () => {
          const input = $('#onboard-name');
          if (input) state.name = input.value.trim().slice(0, 12);
          if (selected === 'none') {
            state.initialChoice = 'none';
            log('开局：先把 10 万留在活钱里，观察一段时间。', 'trade');
          } else {
            applyInitialAllocation(selected);
          }
          startMonth();
          closeModal();
          renderAll();
          save();
        }
      }]
    });

    if (wrap) {
      wrap.querySelectorAll('[data-alloc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selected = btn.dataset.alloc;
          wrap.querySelectorAll('[data-alloc]').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });
    }
  }

  function confirmNewGame() {
    openModal({
      kicker: 'NEW DECADE',
      title: '要开始一个新的十年吗？',
      dismissible: true,
      body: '<p>你已经有一段进行中的十年。开始新的模拟会覆盖上次的进度，但不会影响你已经看过的复盘。</p>',
      actions: [
        { label: '继续上次', onClick: () => { closeModal(); continueGame(); } },
        { label: '重新开始', primary: true, onClick: () => { archiveCurrentRun(); clearSave(); closeModal(); startNewGame(false); } }
      ]
    });
  }

  function confirmRestart() {
    openModal({
      kicker: 'RESTART',
      title: '要重新开始这十年吗？',
      dismissible: true,
      body: '<p>当前进度会被清空，已经发生的选择和收益都不会保留。</p>',
      actions: [
        { label: '取消', onClick: closeModal },
        { label: '重新开始', primary: true, onClick: () => { archiveCurrentRun(); clearSave(); location.reload(); } }
      ]
    });
  }

  /* ============================================================
   * 十年复盘
   * ============================================================ */
  function calcCagr(finalNW) {
    const months = state.month;
    if (months <= 0) return 0;
    if (!isFinite(finalNW) || finalNW <= 0) return -1;
    const flows = state.flows;
    const npv = (rate) => {
      let v = 0;
      for (const f of flows) {
        v -= f.amount / Math.pow(1 + rate, f.m / 12);
      }
      v += finalNW / Math.pow(1 + rate, months / 12);
      return v;
    };
    let lo = -0.95, hi = 2.0;
    let flo = npv(lo), fhi = npv(hi);
    if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) {
      const invested = Math.max(1, state.contributed);
      const simple = Math.pow(finalNW / invested, 12 / months) - 1;
      return isFinite(simple) ? clamp(simple, -0.99, 1.5) : 0;
    }
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      const fm = npv(mid);
      if (Math.abs(fm) < 0.01) { lo = hi = mid; break; }
      if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }

  function maxDrawdown() {
    const arr = state.history.length ? state.history : [snapshot(0)];
    let prevV = 100000;
    let idx = 1;
    let peak = 1;
    let dd = 0;
    for (const h of arr) {
      const base = prevV + (Number(h.externalFlow) || 0);
      const r = base > 0 ? h.financial / base - 1 : 0;
      idx *= 1 + clamp(r, -0.9, 2);
      if (idx > peak) peak = idx;
      if (peak > 0) dd = Math.min(dd, idx / peak - 1);
      prevV = h.financial;
    }
    return dd;
  }

  function calcScores() {
    const months = Math.max(1, state.stats.monthsPlayed);
    const avgFund = state.stats.fundShareSum / months;
    const dcaRatio = state.stats.dcaMonths / months;
    const avgCash = state.stats.cashMonthsSum / months;
    const hasFund = state.stats.fundBuyCount > 0;
    const avgAlt = (state.stats.altShareSum || 0) / months;
    const c = calcs();
    const futuresShare = c.financial > 0 ? (state.alt.futures || 0) / c.financial : 0;
    const projectShare = c.financial > 0 ? (state.alt.project || 0) / c.financial : 0;
    const risk = clamp(Math.round(14 + avgFund * 115 + state.stats.maxFundShare * 12 + avgAlt * 55 + futuresShare * 80 + (state.stats.p2pLoss > 0 ? 9 : 0) + Math.min(8, state.stats.chaseBuys * 2)), 6, 98);
    const discipline = clamp(Math.round(24 + dcaRatio * 52 + (hasFund ? 8 : 0) + Math.min(8, state.stats.dipBuys * 2) - state.stats.panicSells * 8 - state.stats.earlyWithdrawals * 4), 6, 98);
    const liquidity = clamp(Math.round(12 + avgCash * 15 - state.stats.forcedLiquidations * 7 - state.stats.earlyWithdrawals * 2 - projectShare * 30), 6, 98);
    const patience = clamp(Math.round(22 + Math.min(1, state.stats.fundHoldingMonths / 72) * 50 + (hasFund && state.stats.fundSellCount === 0 ? 18 : 0) - Math.max(0, state.stats.fundSellCount - 3) * 2), 6, 98);
    const life = clamp(Math.round(40 + state.lifePoints * 1.7 + (state.life.married ? 4 : 0) + (state.life.house ? 4 : 0) + (state.life.child ? 4 : 0)), 6, 98);
    return { risk, discipline, liquidity, patience, life };
  }

  function pickPersona(s) {
    const altShare = (state.stats.altShareSum || 0) / Math.max(1, state.stats.monthsPlayed);
    if (state.stats.p2pLoss > 5000 && s.risk >= 28) return 'survivor';
    if (altShare > 0.08 && s.risk >= 50) return 'alternative';
    if (s.risk >= 62 && s.discipline >= 58) return 'longterm';
    if (s.risk >= 58 && s.discipline < 55) return 'chaser';
    if (s.risk < 36) return 'conservative';
    if (s.life >= 66) return 'life';
    return 'balanced';
  }

  function matchCompanions(s) {
    const vec = [s.risk, s.discipline, s.liquidity, s.patience, s.life];
    return D.COMPANIONS.map((c) => {
      const d = Math.sqrt(c.vec.reduce((sum, v, i) => sum + Math.pow(v - vec[i], 2), 0) / 5);
      const score = clamp(Math.round(97 - d * 0.62), 58, 96);
      return { ...c, score };
    }).sort((a, b) => b.score - a.score).slice(0, 3);
  }

  function buildAnnualRows(finalNW) {
    const c = calcs();
    const rows = state.annual.map((a) => ({ ...a }));
    if (!rows.some((r) => r.year === 2026)) {
      rows.push({
        year: 2026,
        netWorth: finalNW,
        contributed: state.contributed,
        financial: c.financial,
        fundShare: c.financial > 0 ? c.fundVal / c.financial : 0
      });
    }
    let prevNW = 100000, prevContr = 100000;
    rows.forEach((r) => {
      r.gain = r.netWorth - prevNW - (r.contributed - prevContr);
      prevNW = r.netWorth;
      prevContr = r.contributed;
    });
    return rows;
  }

  function nwAt(m) {
    if (!state.history.length) return null;
    let best = null;
    for (const h of state.history) {
      if (h.m <= m) best = h;
      else break;
    }
    return best ? best.netWorth : state.history[0].netWorth;
  }

  function buildMoments() {
    const life = state.logs.filter((l) => l.major && (l.type === 'life' || l.type === 'warn'));
    const annual = state.logs.filter((l) => l.annual);
    const seen = {};
    const merged = [];
    life.concat(annual).forEach((l) => {
      const key = l.text;
      if (seen[key]) return;
      seen[key] = true;
      merged.push(l);
    });
    merged.sort((a, b) => a.m - b.m || (a.type === 'life' ? -1 : 1));
    return merged.slice(-16);
  }

  function buildReport() {
    const c = calcs();
    const nw = c.netWorth;
    const gain = nw - state.contributed;
    const cagr = calcCagr(nw);
    const dd = maxDrawdown();
    const scores = calcScores();
    const personaKey = pickPersona(scores);
    const persona = D.PERSONAS[personaKey];
    const months = Math.max(1, state.stats.monthsPlayed);
    const avgCash = state.stats.cashMonthsSum / months;
    const dcaRatio = state.stats.dcaMonths / months;
    const companions = matchCompanions(scores);
    const annualRows = buildAnnualRows(nw);
    const moments = buildMoments();
    const depositInterest = state.deposits.reduce((s, d) => s + depositValue(d) - d.principal, 0);
    return {
      c, nw, gain, cagr, dd, scores, persona, personaKey, companions, annualRows, moments,
      avgCash, dcaRatio, months, depositInterest,
      fundGain: c.fundVal - state.fundCost + state.fundRealized,
      liquid: state.cash + state.wealth + state.depositPending + c.depVal + c.fundVal * (1 - FUND_SELL_FEE)
    };
  }

  function reportLineSVG() {
    const data = state.history.map((h) => ({ m: h.m, netWorth: h.netWorth, contributed: h.contributed }));
    if (!data.length) return '';
    const W = 900, H = 270, L = 64, R = 14, T = 18, B = 30;
    const iw = W - L - R, ih = H - T - B;
    let vals = [];
    data.forEach((d) => vals.push(d.netWorth, d.contributed));
    let min = Math.min.apply(null, vals);
    let max = Math.max.apply(null, vals);
    if (min > 0) min = Math.max(0, min * 0.94); else min *= 1.06;
    max *= 1.06;
    if (max - min < 1000) max = min + 1000;
    const x = (m) => L + (m / (TOTAL - 1)) * iw;
    const y = (v) => T + ih - ((v - min) / (max - min)) * ih;
    let path = '', area = '';
    data.forEach((d, i) => {
      const px = x(d.m), py = y(d.netWorth);
      path += (i ? 'L' : 'M') + px.toFixed(1) + ',' + py.toFixed(1);
      area += (i ? 'L' : 'M') + px.toFixed(1) + ',' + py.toFixed(1);
    });
    area += 'L' + x(data[data.length - 1].m).toFixed(1) + ',' + (T + ih) + 'L' + x(0) + ',' + (T + ih) + 'Z';
    let cpath = '';
    data.forEach((d, i) => {
      cpath += (i ? 'L' : 'M') + x(d.m).toFixed(1) + ',' + y(d.contributed).toFixed(1);
    });
    const grid = [0, 1, 2, 3].map((i) => {
      const v = min + (max - min) * i / 3;
      const py = y(v);
      return '<line x1="' + L + '" y1="' + py.toFixed(1) + '" x2="' + (W - R) + '" y2="' + py.toFixed(1) + '" stroke="rgba(0,0,0,.08)" stroke-dasharray="3 5"/>' +
        '<text x="' + (L - 7) + '" y="' + (py + 3).toFixed(1) + '" text-anchor="end" font-size="14" fill="#86868b" font-family="SF Mono, monospace">' + compact(v) + '</text>';
    }).join('');
    const years = [];
    for (let yy = 0; yy <= 8; yy += 2) {
      const m = yy * 12;
      if (m > TOTAL - 1) continue;
      years.push('<text x="' + x(m) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="13" fill="#86868b" font-family="SF Mono, monospace">' + (D.START_YEAR + yy) + '</text>');
    }
    const evs = [6, 16, 32, 41, 63, 88].filter((m) => m <= data[data.length - 1].m).map((m) => {
      const p = data.find((d) => d.m === m);
      if (!p) return '';
      return '<circle cx="' + x(p.m).toFixed(1) + '" cy="' + y(p.netWorth).toFixed(1) + '" r="3.2" fill="#ff9500" stroke="#ffffff" stroke-width="1.5"/>';
    }).join('');
    const last = data[data.length - 1];
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="十年净资产走势">' +
      '<defs><linearGradient id="repFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0071e3" stop-opacity=".16"/><stop offset="100%" stop-color="#0071e3" stop-opacity="0"/></linearGradient></defs>' +
      grid + years.join('') +
      '<path d="' + area + '" fill="url(#repFill)"/>' +
      '<path d="' + cpath + '" fill="none" stroke="#c7c7cc" stroke-width="1.3" stroke-dasharray="4 4" opacity=".9"/>' +
      '<path d="' + path + '" fill="none" stroke="#0071e3" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>' +
      evs +
      '<circle cx="' + x(last.m).toFixed(1) + '" cy="' + y(last.netWorth).toFixed(1) + '" r="4" fill="#0071e3" stroke="#ffffff" stroke-width="1.6"/>' +
      '</svg>';
  }

  function donutSVG(c) {
    const parts = [
      { label: '活钱', value: state.cash, color: '#0071e3' },
      { label: '稳钱', value: c.stableVal, color: '#5e5ce6' },
      { label: '长钱', value: c.fundVal, color: '#ff9500' },
      { label: '可选', value: c.altVal, color: '#ff2d55' },
      { label: '房产净值', value: c.houseEquity, color: '#8e8e93' }
    ].filter((p) => p.value > 0.5);
    const total = parts.reduce((s, p) => s + p.value, 0);
    if (!total) return { svg: '', legend: '', total: 0 };
    const r = 62, cx = 90, cy = 90, C = 2 * Math.PI * r;
    let off = 0;
    const segs = parts.map((p) => {
      const frac = p.value / total;
      const len = Math.max(0, frac * C - 2.2);
      const s = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + p.color + '" stroke-width="21" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')" stroke-linecap="butt"/>';
      off += frac * C;
      return s;
    }).join('');
    const svg = '<svg viewBox="0 0 180 180" role="img" aria-label="资产结构">' + segs +
      '<text x="90" y="84" text-anchor="middle" font-size="9" fill="#848d85" letter-spacing="1">总资产</text>' +
      '<text x="90" y="102" text-anchor="middle" font-size="16" font-weight="600" fill="#192820" font-family="SF Mono, monospace">' + compact(total) + '</text></svg>';
    const legend = parts.map((p) =>
      '<div><i class="dot" style="background:' + p.color + '"></i>' + p.label +
      '<b>' + Math.round(p.value / total * 100) + '%</b></div>').join('');
    return { svg, legend, total };
  }

  function radarSVG(scores) {
    const axes = [
      { label: '进攻性', key: 'risk' },
      { label: '纪律性', key: 'discipline' },
      { label: '耐心', key: 'patience' },
      { label: '流动性', key: 'liquidity' },
      { label: '生活平衡', key: 'life' }
    ];
    const W = 260, H = 240, cx = 130, cy = 116, R = 76;
    const n = axes.length;
    const angle = (i) => -Math.PI / 2 + i * 2 * Math.PI / n;
    const pt = (i, v) => [cx + Math.cos(angle(i)) * R * v, cy + Math.sin(angle(i)) * R * v];
    let rings = '';
    [0.25, 0.5, 0.75, 1].forEach((lv) => {
      const pts = axes.map((_, i) => pt(i, lv).map((x) => x.toFixed(1)).join(',')).join(' ');
      rings += '<polygon points="' + pts + '" fill="none" stroke="rgba(0,0,0,.08)" stroke-width="1"/>';
    });
    let spokes = '';
    axes.forEach((_, i) => {
      const p = pt(i, 1);
      spokes += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="rgba(0,0,0,.08)" stroke-width="1"/>';
    });
    const dataPts = axes.map((a, i) => pt(i, scores[a.key] / 100));
    const poly = dataPts.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' ');
    let dots = '';
    dataPts.forEach((p) => { dots += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.8" fill="#0071e3"/>'; });
    let labels = '';
    axes.forEach((a, i) => {
      const p = pt(i, 1.36);
      const lx = clamp(p[0], 26, W - 26);
      const ly = clamp(p[1], 12, H - 8);
      labels += '<text x="' + lx.toFixed(1) + '" y="' + (ly + 3).toFixed(1) + '" text-anchor="middle" font-size="10" fill="#6e6e73">' + a.label + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="投资能力雷达图">' +
      rings + spokes +
      '<polygon points="' + poly + '" fill="rgba(0,113,227,.14)" stroke="#0071e3" stroke-width="1.8" stroke-linejoin="round"/>' +
      dots + labels + '</svg>';
  }

  function buildInsights(r) {
    const strengths = r.persona.strengths.slice(0, 2);
    const blindspots = r.persona.blindspots.slice(0, 2);
    if (r.dcaRatio >= 0.5) strengths.push('有 ' + state.stats.dcaMonths + ' 个月坚持了定投，让储蓄变成了习惯');
    else if (state.stats.panicSells === 0 && state.stats.fundBuyCount > 0) strengths.push('十年里，你没有在暴跌后清仓长钱');
    if (r.avgCash >= 3) strengths.push('现金平均覆盖 ' + r.avgCash.toFixed(1) + ' 个月开支，遇事不慌');
    if (state.life.house) strengths.push('在能力范围内买下了自住房，把“住”这件事安顿下来');

    if (r.dd < -0.15) blindspots.push('最大回撤达到 ' + pctPlain(r.dd * 100) + '，波动中的持有体验并不轻松');
    if (r.avgCash < 1.5) blindspots.push('现金储备平均只有 ' + r.avgCash.toFixed(1) + ' 个月，遇到大事容易被迫卖出');
    if (state.stats.p2pLoss > 0) blindspots.push('高收益理财带来了 ' + money(state.stats.p2pLoss) + ' 的实际亏损');
    if (r.c.financial > 0 && r.c.fundVal / r.c.financial > 0.85) blindspots.push('长钱占理财资产超过 85%，结构偏集中');
    if (r.c.financial > 0 && r.c.altVal / r.c.financial > 0.2) blindspots.push('可选投资占理财资产 ' + Math.round(r.c.altVal / r.c.financial * 100) + '%，波动和流动性都要单独看');
    if (state.stats.futuresBlowups > 0) blindspots.push('黄金期货的 5 倍杠杆让你经历了一次爆仓，保证金归零');
    if ((state.alt.project || 0) > 0.5) blindspots.push('大项目锁定了 3 年，遇到急用钱时流动性会受限');
    if (state.stats.fundFees > 2000) blindspots.push('十年间交易费用累计 ' + money(state.stats.fundFees) + '，频繁操作有代价');

    return {
      strengths: strengths.slice(0, 3),
      blindspots: blindspots.slice(0, 3)
    };
  }

  function renderReport() {
    const r = buildReport();
    const ins = buildInsights(r);
    const donut = donutSVG(r.c);
    const name = state.name ? esc(state.name) : '十年后的你';
    const reportTitle = state.name ? '致 <em>' + name + '</em> 的十年' : '致<em>十年后的你</em>';
    const gainPct = state.contributed > 0 ? r.gain / state.contributed * 100 : 0;

    const wagePart = Math.max(0, state.contributed - 100000);
    const investPart = r.gain;
    const sourceBase = Math.max(1, wagePart + Math.abs(investPart));
    const wageShare = wagePart / sourceBase * 100;
    const investShare = Math.abs(investPart) / sourceBase * 100;
    const growth = r.nw - 100000;
    const wageLabel = state.house ? '工资结余（含房贷本金）' : '工资结余';
    let sourceDiag;
    if (investPart <= 0) {
      sourceDiag = '这十年，投资没有为你赚钱。你的净资产增长几乎全部来自工资结余——你完成的是「攒钱」，还没有真正开始「投资」。';
    } else if (investShare < 10) {
      sourceDiag = '这十年，你的财富增长主要来自工资结余，投资贡献不到 10%。你完成的是「攒钱」，还没有真正开始「投资」；下一轮可以试着把一部分活钱放到长钱里，让时间替你工作。';
    } else if (investShare < 25) {
      sourceDiag = '工资结余仍是主力，投资开始产生复利，但还没有成为引擎。你已经走在正确的路上，接下来要做的是提高长期投入的比例，并给它足够的时间。';
    } else if (investShare < 50) {
      sourceDiag = '工资与投资开始双轮驱动，资产正在自己长大。你既没有把生活押给市场，也没有让钱一直躺在活期里。';
    } else {
      sourceDiag = '投资贡献已经超过工资结余，你的钱开始在你睡觉时工作了。收益越大，越要留意回撤、流动性和止盈纪律。';
    }
    const sourceHtml = '<div class="money-source">' +
      '<div class="source-head"><div><div class="mini-label">WHERE THE MONEY CAME FROM</div><h3>这十年，钱从哪里来</h3></div><strong class="' + (growth >= 0 ? 'pos' : 'neg') + '">净资产 ' + (growth >= 0 ? '+' : '') + money(growth) + '</strong></div>' +
      '<div class="source-bar"><i class="wage" style="width:' + wageShare.toFixed(1) + '%"></i><i class="' + (investPart >= 0 ? 'invest' : 'loss') + '" style="width:' + investShare.toFixed(1) + '%"></i></div>' +
      '<div class="source-legend">' +
        '<div><span class="dot" style="background:var(--index)"></span>' + wageLabel + ' <b>' + money(wagePart) + ' · ' + Math.round(wageShare) + '%</b></div>' +
        '<div><span class="dot" style="background:' + (investPart >= 0 ? 'var(--blue)' : 'var(--red)') + '"></span>' + (investPart >= 0 ? '投资贡献' : '投资亏损') + ' <b>' + signedMoney(investPart) + ' · ' + Math.round(investShare) + '%</b></div>' +
      '</div>' +
      '<p style="font-size:10px;color:var(--muted);margin-top:6px">从 2018 年的 10 万起点算起，不含初始本金。</p>' +
      '<p class="source-diagnosis">' + sourceDiag + '<br><span style="color:var(--muted)">资金加权年化 ' + pct(r.cagr * 100) + ' 会受投入时点影响：越晚投入的钱，对年化的拉低越明显。它衡量的是你这笔钱的真实体验，不等于「总收益 ÷ 总投入」。</span></p>' +
      '</div>';

    const scoreList = [
      ['进攻性', r.scores.risk],
      ['纪律性', r.scores.discipline],
      ['流动性', r.scores.liquidity],
      ['耐心', r.scores.patience],
      ['生活平衡', r.scores.life]
    ].map(([k, v]) => '<div class="score-row"><span>' + k + '</span><div class="score-track"><div class="score-fill" style="width:' + v + '%"></div></div><b>' + v + '</b></div>').join('');

    const annualTable = r.annualRows.map((row) =>
      '<tr class="annual-row"' + (row.year === 2026 ? '' : ' data-annual="' + row.year + '"') + '><td>' + row.year + (row.year === 2026 ? '*' : '') + '</td><td>' + money(row.netWorth) + '</td>' +
      '<td class="' + (row.gain >= 0 ? 'pos' : 'neg') + '">' + signedMoney(row.gain) + '</td>' +
      '<td>' + money(row.contributed) + '</td>' +
      '<td>' + Math.round((row.fundShare || 0) * 100) + '%</td></tr>').join('');

    const momentsHtml = r.moments.map((l) => {
      const v = nwAt(l.m);
      return '<div class="moment"><span class="moment-date">' + shortDate(l.m) + '</span><span class="moment-dot"></span>' +
        '<span class="moment-text">' + l.text + '</span>' +
        '<span class="moment-val">' + (v != null ? money(v) : '') + '</span></div>';
    }).join('');

    const companionHtml = r.companions.map((c) =>
      '<div class="companion"><div class="c-match">' + c.score + '<span>% 同频</span></div>' +
      '<div class="c-avatar">' + c.name.charAt(0) + '</div>' +
      '<h4>' + c.name + '</h4><div class="c-tag">' + c.tag + '</div>' +
      '<p>' + c.quote + '</p></div>').join('');

    const adviceHtml = r.persona.advice.map((a, i) =>
      '<div class="advice"><div class="a-num">0' + (i + 1) + '</div><p>' + a + '</p></div>').join('');

    const html =
      '<div class="report-hero">' +
        '<div class="report-wrap">' +
          '<div class="report-nav"><div class="brand"><span class="brand-mark">财</span><span class="brand-name">财富十年</span></div><span class="report-nav-date">2018.01 — 2026.10</span></div>' +
          '<div class="report-hero-inner">' +
            '<div class="report-kicker">YOUR TEN-YEAR REPORT</div>' +
            '<h1 class="report-title">' + reportTitle + '</h1>' +
            '<p class="report-sub">106 个月，从第一份工资到第一次复盘。数字是结果，选择才是故事。</p>' +
            '<div class="report-hero-stats">' +
              '<div class="report-hero-stat"><span>期末净资产</span><strong>' + money(r.nw) + '</strong></div>' +
              '<div class="report-hero-stat"><span>累计收益</span><strong class="' + (r.gain >= 0 ? 'pos' : 'neg') + '">' + signedMoney(r.gain) + '</strong></div>' +
              '<div class="report-hero-stat"><span>资金加权年化</span><strong class="' + (r.cagr >= 0 ? 'pos' : 'neg') + '">' + pct(r.cagr * 100) + '</strong></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="report-wrap"><div class="report-body">' +

        '<section class="report-section">' +
          '<div class="report-section-head"><div><div class="num">01 / SCORECARD</div><h2>财务成绩单</h2></div><p>把结果拆开看，才看得懂</p></div>' +
          '<div class="metric-grid">' +
            '<div class="metric"><span>累计投入</span><strong>' + money(state.contributed) + '</strong><small>工资结余 + 初始资金 − 人生支出</small></div>' +
            '<div class="metric"><span>期末净资产</span><strong>' + money(r.nw) + '</strong><small>含房产净值</small></div>' +
            '<div class="metric"><span>累计收益</span><strong class="' + (r.gain >= 0 ? 'pos' : 'neg') + '">' + signedMoney(r.gain) + '</strong><small>' + pct(gainPct) + ' / 投入</small></div>' +
            '<div class="metric"><span>年化收益率</span><strong class="' + (r.cagr >= 0 ? 'pos' : 'neg') + '">' + pct(r.cagr * 100) + '</strong><small>按每月现金流加权</small></div>' +
            '<div class="metric"><span>最大回撤</span><strong class="neg">' + pctPlain(r.dd * 100) + '</strong><small>时间加权，剔除收支影响</small></div>' +
            '<div class="metric"><span>现金储备</span><strong>' + r.avgCash.toFixed(1) + ' <small style="font-size:11px">个月</small></strong><small>平均可覆盖的月开支</small></div>' +
          '</div>' +
          sourceHtml +
          '<div class="report-chart-grid">' +
            '<div class="report-chart-wrap"><div class="report-chart-title">净资产 vs 累计投入</div>' + reportLineSVG() + '<p style="font-size:10px;color:var(--muted);line-height:1.6;margin-top:8px">曲线上的台阶，很多不是市场造成的，而是婚礼、买车、买房这些人生支出。它们让净资产变少，却未必让“收益”变差。</p></div>' +
            '<div><div class="report-chart-title">期末资产结构</div><div class="donut-wrap"><div class="donut">' + donut.svg + '</div><div class="donut-legend">' + donut.legend + '</div></div></div>' +
          '</div>' +
        '</section>' +

        '<section class="report-section">' +
          '<div class="report-section-head"><div><div class="num">02 / PROFILE</div><h2>你的投资画像</h2></div><p>由 106 次选择共同写成</p></div>' +
          '<div class="persona-banner">' +
            '<div><div class="p-kicker">' + r.persona.en.toUpperCase() + '</div><h3>' + r.persona.name + '</h3><p>' + r.persona.desc + '</p>' +
            '<div class="persona-keywords">' + r.persona.keywords.map((k) => '<span>' + k + '</span>').join('') + '</div></div>' +
            '<div class="persona-seal">' + r.persona.keywords[0] + '<br>' + r.persona.keywords[1] + '</div>' +
          '</div>' +
          '<div class="profile-grid">' +
            '<div class="radar-box">' + radarSVG(r.scores) + '<div class="score-list">' + scoreList + '</div></div>' +
            '<div>' +
              '<div class="insight-cols">' +
                '<div class="insight-box"><h4><i></i>你做得好的</h4><ul>' + ins.strengths.map((s) => '<li>' + s + '</li>').join('') + '</ul></div>' +
                '<div class="insight-box bad"><h4><i></i>可以更好的</h4><ul>' + ins.blindspots.map((s) => '<li>' + s + '</li>').join('') + '</ul></div>' +
              '</div>' +
              '<div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--line-soft);font-size:11.5px;color:var(--muted);line-height:1.8">' +
                '十年里，你持有长钱 ' + state.stats.fundHoldingMonths + ' 个月，坚持定投 ' + state.stats.dcaMonths + ' 个月，长钱主动买入 ' + state.stats.fundBuyCount + ' 次、卖出 ' + state.stats.fundSellCount + ' 次，可选交易 ' + ((state.stats.altBuyCount || 0) + (state.stats.altSellCount || 0)) + ' 次' +
                ((state.stats.takeProfitCount || 0) > 0 ? '，止盈 ' + state.stats.takeProfitCount + ' 次' : '') + '；' +
                '累计利息收入 ' + money(state.stats.interestEarned + r.depositInterest) + '，基金已实现收益 ' + signedMoney(state.fundRealized) + '。' +
                (r.c.altVal > 0.5 ? '可选投资期末 ' + money(r.c.altVal) + '，最高占理财资产 ' + Math.round((state.stats.maxAltShare || 0) * 100) + '%。' : '') +
                (state.choices.length ? '你在 ' + state.choices.length + ' 个人生节点上做出了选择。' : '') +
              '</div>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="report-section">' +
          '<div class="report-section-head"><div><div class="num">03 / MOMENTS</div><h2>十年关键时刻</h2></div><p>那些改变了轨迹的瞬间</p></div>' +
          '<div class="moment-list">' + (momentsHtml || '<div class="holding-empty">这十年过得很平静，没有留下太多记录。</div>') + '</div>' +
        '</section>' +

        '<section class="report-section">' +
          '<div class="report-section-head"><div><div class="num">04 / COMPANIONS</div><h2>你的同路人</h2></div><p>投资理念相近的人，往往能走得更远</p></div>' +
          '<div class="companion-grid">' + companionHtml + '</div>' +
        '</section>' +

        '<section class="report-section">' +
          '<div class="report-section-head"><div><div class="num">05 / NEXT</div><h2>写给下一个十年</h2></div><p>三条可以立刻开始的小事</p></div>' +
          '<div class="advice-list">' + adviceHtml + '</div>' +
          '<div style="margin-top:24px"><div class="report-chart-title" style="margin-bottom:10px">年度资产账本 <span style="font-weight:400;color:var(--muted-2)">· 点击年份重看年度报告</span></div>' +
          '<table class="year-table"><thead><tr><th>年份</th><th>年末净资产</th><th>当年投资收益</th><th>累计投入</th><th>长钱占比</th></tr></thead><tbody>' + annualTable + '</tbody></table>' +
          '<p style="font-size:10px;color:var(--muted);margin-top:8px">* 2026 年为截至 10 月的部分年度。</p></div>' +
        '</section>' +

        '<div class="report-actions">' +
          '<button class="btn btn-primary" data-restart>再走一次这十年</button>' +
          '<button class="btn btn-ghost" data-copy>复制我的十年</button>' +
          '<button class="btn btn-ghost" data-home>回到开始</button>' +
        '</div>' +
        '<p class="report-foot">收益率按资金加权内部收益率（XIRR）计算；最大回撤基于时间加权净值（剔除收支影响）；投资画像由持仓结构、交易行为、定投持续性、现金储备与人生支出综合评分生成。<br>' +
        '本作品为金融教育互动模拟。2018—2025 年行情来自公开市场数据，2026 年为模拟推演，不构成任何投资建议。</p>' +
      '</div></div>';

    $('#report-content').innerHTML = html;
    showScreen('report');
    window.scrollTo({ top: 0, behavior: 'auto' });

    $('[data-restart]').addEventListener('click', confirmRestart);
    $('[data-copy]').addEventListener('click', copyReport);
    $('[data-home]').addEventListener('click', () => {
      showScreen('start');
      refreshContinueButton();
      window.scrollTo(0, 0);
    });
  }

  function copyReport() {
    const r = buildReport();
    const name = state.name || '我';
    const text = '我在《财富十年》里走完了 2018—2026：\n' +
      '期末净资产 ' + money(r.nw) + '，累计收益 ' + signedMoney(r.gain) + '，资金加权年化 ' + pct(r.cagr * 100) + '。\n' +
      '我的投资画像：' + r.persona.name + '（' + r.persona.keywords.join(' / ') + '）。\n' +
      '“' + r.persona.quote + '”\n' +
      '如果是' + name + '，你会怎么选？';
    const done = () => toast('已复制，去分享你的十年', 'gold');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动选择文本', 'danger'); }
    ta.remove();
  }

  /* ============================================================
   * 流程
   * ============================================================ */
  function showScreen(name) {
    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
    document.body.classList.toggle('in-game', name === 'game');
  }

  function applySidebar() {
    const grid = $('.game-grid');
    const btn = $('#btn-sidebar');
    if (!grid) return;
    grid.classList.toggle('sidebar-collapsed', sidebarCollapsed);
    if (btn) {
      btn.classList.toggle('active', sidebarCollapsed);
      btn.setAttribute('aria-pressed', String(!sidebarCollapsed));
      btn.title = sidebarCollapsed ? '展开面板' : '收起面板';
    }
  }

  function toggleSidebar() {
    sidebarCollapsed = !sidebarCollapsed;
    try { localStorage.setItem('wd10_sidebar', sidebarCollapsed ? '1' : '0'); } catch (e) { /* ignore */ }
    applySidebar();
  }

  function startNewGame(silent) {
    closeModal();
    state = createState('');
    state.yearStart = snapshot(state.month);
    state.yearStartStats = { ...state.stats };
    log('你带着 ¥100,000 和第一份工资，站在 2018 年的起点。', 'life', { major: true });
    showScreen('game');
    renderAll();
    if (!silent) {
      showStartConfig();
    } else {
      startMonth();
      renderAll();
      save();
    }
  }

  function startConfigHTML() {
    const { y } = ym(0);
    const living = D.LIVING[y];
    const salary = D.SALARY[y];
    const ic = {
      wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 9h18M16 13h2"/></svg>',
      bank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18M12 3l9 5H3l9-5z"/></svg>',
      trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 7-8"/><path d="M14 7h6v6"/></svg>',
      repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
      info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
    };
    return '<p class="start-config-intro">2018 年，<b>10 万本金</b>；工资 <b>' + money(salary) + '/月</b>，生活约 <b>' + money(living) + '/月</b>。这笔钱只决定开局。</p>' +
      '<div class="start-config-layout">' +
        '<section class="start-config-inputs">' +
          '<div class="start-config-block-head"><span>10 万怎么分</span><div class="config-presets"><button type="button" class="config-preset" data-config-preset="50000,30000,20000">保守</button><button type="button" class="config-preset active" data-config-preset="30000,30000,40000">均衡</button><button type="button" class="config-preset" data-config-preset="10000,20000,70000">进取</button></div></div>' +
          '<div class="alloc-edit-list">' +
            '<div class="alloc-edit-row"><span class="alloc-edit-icon">' + ic.wallet + '</span><span class="alloc-edit-copy"><b>活钱</b><em>随时可用 · 约 ' + (D.CASH_RATE[y] || 0).toFixed(1) + '%/年</em></span><label class="alloc-edit-amount"><span>¥</span><input id="cfg-cash" type="number" inputmode="numeric" min="0" max="100000" step="1000" value="30000" aria-label="活钱金额"></label></div>' +
            '<div class="alloc-edit-row alloc-edit-stable"><span class="alloc-edit-icon">' + ic.bank + '</span><span class="alloc-edit-copy"><b>稳钱 · 银行理财</b><em>1–3 年内用 · 约 ' + (D.WEALTH_RATE[y] || 0).toFixed(1) + '%/年</em></span><label class="alloc-edit-amount"><span>¥</span><input id="cfg-stable" type="number" inputmode="numeric" min="0" max="100000" step="1000" value="30000" aria-label="稳钱金额"></label></div>' +
            '<div class="alloc-edit-row"><span class="alloc-edit-icon">' + ic.trend + '</span><span class="alloc-edit-copy"><b>长钱</b><em>10 年不用 · 按月波动</em></span><label class="alloc-edit-amount"><span>¥</span><input id="cfg-fund" type="number" inputmode="numeric" min="0" max="100000" step="1000" value="40000" aria-label="长钱金额"></label></div>' +
          '</div>' +
          '<p class="start-config-remain" id="cfg-remain">三项合计 ¥100,000</p>' +
          '<div class="start-config-warning" id="cfg-warning"></div>' +
        '</section>' +
        '<aside class="start-config-preview">' +
          '<div class="ring-stage">' +
            '<div class="config-donut" id="cfg-donut"><div class="donut-center"><span>拖动圆点</span></div><button type="button" class="ring-handle" data-ring-handle="0" aria-label="调整活钱和稳钱比例"></button><button type="button" class="ring-handle" data-ring-handle="1" aria-label="调整稳钱和长钱比例"></button></div>' +
            '<div class="ring-side">' +
              '<div class="ring-total"><span>总计</span><b id="cfg-total">¥100,000</b></div>' +
              '<div class="config-legend">' +
                '<div><i class="dot cash"></i><span>活钱</span><b id="cfg-cash-now">¥30,000</b></div>' +
                '<div><i class="dot stable"></i><span>稳钱</span><b id="cfg-stable-now">¥30,000</b></div>' +
                '<div><i class="dot fund"></i><span>长钱</span><b id="cfg-fund-now">¥40,000</b></div>' +
              '</div>' +
              '<p class="ring-hint">拖动圆点调比例</p>' +
            '</div>' +
          '</div>' +
        '</aside>' +
      '</div>' +
      '<div class="monthly-invest-card"><span class="monthly-invest-icon">' + ic.repeat + '</span><div class="monthly-invest-copy"><b>10年定投</b><em>每月自动买入沪深300 · 从工资结余扣</em></div><label class="monthly-invest-amount"><span>¥</span><input id="cfg-dca" type="number" inputmode="numeric" min="0" max="10000" step="100" value="2500" aria-label="10年定投金额"></label><span class="info-icon" tabindex="0" role="button" aria-label="为什么是沪深300">' + ic.info + '</span><div class="why-tooltip" role="tooltip">沪深300 是一篮子 300 家大型公司，不用选股；短期会波动，只适合 10 年不用的长钱。</div></div>' +
      '';
  }

  function showWhyHS300() {
    openModal({
      className: 'why-hs300-modal',
      kicker: 'WHY HS300',
      title: '为什么先买沪深300？',
      dismissible: true,
      body:
        '<p class="why-lead">不是因为它每年都涨，而是它适合作为第一笔长期投资。</p>' +
        '<div class="why-points">' +
          '<div><b>一篮子，不押一家公司</b><p>沪深300包含 300 家大型公司，买它等于买一篮子，不用研究单只股票。</p></div>' +
          '<div><b>宽基、透明、费用低</b><p>规则公开，跟踪指数，作为长期配置的底仓更容易坚持。</p></div>' +
          '<div><b>10年定投，减少择时</b><p>工资月月到账，固定金额买入，不用猜这个月是不是低点。</p></div>' +
          '<div><b>短期会波动，长钱才适合</b><p>它可能几个月跌很多；因此只能用 5—10 年不用的钱，不能拿房租和应急钱买。</p></div>' +
        '</div>' +
        '<p class="why-warn">不保本，也不保证收益；如果接受不了回撤，就多放活钱和稳钱，少放长钱。</p>',
      actions: [{ label: '知道了', primary: true, onClick: closeModal }]
    });
  }

  function showStartConfig() {
    const living = D.LIVING[2018];
    const wrap = openModal({
      className: 'start-config-modal',
      kicker: '2018 · 起点',
      title: '先定这 10 万怎么放',
      dismissible: false,
      body: startConfigHTML(),
      actions: [
        { label: '用默认配置直接开始', onClick: () => applyStartConfig(30000, 30000, 40000, 2500) },
        { label: '确认配置，开始 2018 年', primary: true, onClick: () => {
          const cash = Number(($('#cfg-cash') || {}).value);
          const stable = Number(($('#cfg-stable') || {}).value);
          const fund = Number(($('#cfg-fund') || {}).value);
          const dca = Number(($('#cfg-dca') || {}).value);
          applyStartConfig(cash, stable, fund, dca);
        } }
      ]
    });
    if (!wrap) return;
    const ids = ['cfg-cash', 'cfg-stable', 'cfg-fund'];
    const update = () => {
      const cash = Math.max(0, Number(($('#cfg-cash') || {}).value) || 0);
      const stable = Math.max(0, Number(($('#cfg-stable') || {}).value) || 0);
      const fund = Math.max(0, Number(($('#cfg-fund') || {}).value) || 0);
      const sum = cash + stable + fund;
      if ($('#cfg-total')) $('#cfg-total').textContent = money(sum);
      if ($('#cfg-cash-now')) $('#cfg-cash-now').textContent = money(cash);
      if ($('#cfg-stable-now')) $('#cfg-stable-now').textContent = money(stable);
      if ($('#cfg-fund-now')) $('#cfg-fund-now').textContent = money(fund);
      const totalForBar = Math.max(1, sum);
      const pCash = cash / totalForBar * 100;
      const pStable = stable / totalForBar * 100;
      if ($('#cfg-donut')) {
        $('#cfg-donut').style.background = 'conic-gradient(#0071e3 0 ' + pCash.toFixed(1) + '%, #5e5ce6 ' + pCash.toFixed(1) + '% ' + (pCash + pStable).toFixed(1) + '%, #ff9500 ' + (pCash + pStable).toFixed(1) + '% 100%)';
        const h0 = $('#cfg-donut [data-ring-handle="0"]');
        const h1 = $('#cfg-donut [data-ring-handle="1"]');
        const place = (el, pct) => {
          if (!el) return;
          const a = pct / 100 * Math.PI * 2;
          el.style.left = (50 + 50 * Math.sin(a)).toFixed(1) + '%';
          el.style.top = (50 - 50 * Math.cos(a)).toFixed(1) + '%';
        };
        place(h0, pCash);
        place(h1, pCash + pStable);
      }
      if ($('#cfg-remain')) {
        $('#cfg-remain').textContent = sum === 100000 ? '三项合计 ¥100,000' : (sum < 100000 ? '还差 ' + money(100000 - sum) + ' 未分配' : '超出 ' + money(sum - 100000));
        $('#cfg-remain').classList.toggle('bad', sum !== 100000);
      }
      setTimeout(updateWarning, 0);
    };
    const updateWarning = () => {
      const cash = Math.max(0, Number(($('#cfg-cash') || {}).value) || 0);
      const stable = Math.max(0, Number(($('#cfg-stable') || {}).value) || 0);
      const fund = Math.max(0, Number(($('#cfg-fund') || {}).value) || 0);
      const sum = cash + stable + fund;
      const warn = $('#cfg-warning');
      if (!warn) return;
      if (sum !== 100000) {
        warn.className = 'start-config-warning show';
        warn.textContent = '三项金额需要正好等于 10 万；可以先改数字，或点“用默认配置直接开始”。';
      } else if (cash < living * 3) {
        warn.className = 'start-config-warning show';
        warn.textContent = '风险提示：活钱 ' + money(cash) + ' 低于 3 个月生活费（约 ' + money(living * 3) + '）。可以继续，但遇到婚礼、看病、失业等突发支出时会更紧张。';
      } else {
        warn.className = 'start-config-warning';
        warn.textContent = '';
      }
    };
    ids.forEach((id) => {
      const el = $('#' + id);
      if (el) {
        el.addEventListener('input', update);
        el.addEventListener('change', update);
      }
    });
    const donut = $('#cfg-donut');
    let dragHandle = -1;
    const onRingMove = (e) => {
      if (dragHandle < 0 || !donut) return;
      const rect = donut.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const angle = (Math.atan2(e.clientX - cx, cy - e.clientY) * 180 / Math.PI + 360) % 360;
      const cash = Math.max(0, Number(($('#cfg-cash') || {}).value) || 0);
      const stable = Math.max(0, Number(($('#cfg-stable') || {}).value) || 0);
      const total = Math.max(1, cash + stable + Math.max(0, Number(($('#cfg-fund') || {}).value) || 0));
      const pCash = cash / total * 100;
      const b2 = (cash + stable) / total * 100;
      let newCash = pCash;
      let newStable = b2 - pCash;
      if (dragHandle === 0) {
        newCash = Math.max(0, Math.min(angle / 360 * 100, b2));
        newStable = b2 - newCash;
      } else {
        const nb2 = Math.max(pCash, Math.min(100, angle / 360 * 100));
        newStable = nb2 - pCash;
      }
      const cashAmt = Math.round(newCash) * 1000;
      const stableAmt = Math.round(newStable) * 1000;
      const fundAmt = Math.max(0, 100000 - cashAmt - stableAmt);
      $('#cfg-cash').value = cashAmt;
      $('#cfg-stable').value = stableAmt;
      $('#cfg-fund').value = fundAmt;
      update();
    };
    const endRingDrag = () => {
      dragHandle = -1;
      window.removeEventListener('pointermove', onRingMove);
      window.removeEventListener('pointerup', endRingDrag);
    };
    wrap.querySelectorAll('[data-ring-handle]').forEach((handle) => {
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        dragHandle = Number(handle.dataset.ringHandle);
        window.addEventListener('pointermove', onRingMove);
        window.addEventListener('pointerup', endRingDrag);
      });
    });
    wrap.querySelectorAll('[data-config-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [cash, stable, fund] = btn.dataset.configPreset.split(',').map(Number);
        wrap.querySelectorAll('.config-preset').forEach((b) => b.classList.toggle('active', b === btn));
        $('#cfg-cash').value = cash;
        $('#cfg-stable').value = stable;
        $('#cfg-fund').value = fund;
        update();
        updateWarning();
      });
    });
    update();
  }

  function applyStartConfig(cash, stable, fund, dca) {
    cash = Math.max(0, Math.round(Number(cash) || 0));
    stable = Math.max(0, Math.round(Number(stable) || 0));
    fund = Math.max(0, Math.round(Number(fund) || 0));
    const sum = cash + stable + fund;
    if (sum !== 100000) {
      toast('三项金额需要正好等于 10 万，当前是 ' + money(sum), 'danger');
      return;
    }
    state.cash = cash;
    state.wealth = stable;
    if (fund > 0) addFund(fund, { auto: true });
    state.plan.dca = Math.max(0, Math.round(Number(dca) || 0));
    state.plan.investments = state.plan.dca > 0 ? [{ key: 'hs300', amount: state.plan.dca }] : [];
    state.plan.cash = 50;
    state.plan.stable = 50;
    state.plan.stableTarget = 'wealth';
    state.plan.takeProfit = 0;
    state.initialChoice = 'custom';
    log('起步配置：活钱 ' + money(cash) + ' / 银行理财 ' + money(stable) + ' / 沪深300 ' + money(fund) + '；每月定投 ' + money(state.plan.dca) + '。', 'trade', { major: true });
    closeModal();
    startMonth();
    renderAll();
    save();
  }

  function continueGame() {
    const s = loadSave();
    if (!s) { toast('没有找到上次的进度', 'danger'); return; }
    state = s;
    if (!state.yearStart) state.yearStart = snapshot(state.month);
    if (!state.yearStartStats) state.yearStartStats = { ...state.stats };
    if (state.finished) {
      renderReport();
      return;
    }
    showScreen('game');
    renderAll();
    toast('已回到 ' + label(state.month), '');
    if (state.pendingEvent != null) setTimeout(openPendingEvent, 300);
  }

  function finishGame() {
    if (state.finished) return;
    state.finished = true;
    state.finishedAt = Date.now();
    log('十年之约：你走完了 106 个月，净资产 ' + money(netWorth()) + '。', 'life', { major: true });
    archiveCurrentRun();
    save();
    renderReport();
  }

  function refreshContinueButton() {
    const wrap = $('#start-resume');
    if (wrap) wrap.innerHTML = '';
    renderStartMemory();
  }

  function autoResolveEvent() {
    if (state.pendingEvent == null) return;
    const ev = D.EVENTS[state.pendingEvent];
    if (!ev) { state.pendingEvent = null; return; }
    let opt = ev.options.find((o) => {
      if (o.cost != null && !canPay(o.cost)) return false;
      if (ev.id === 'house_2023' && o.effect === 'house_buy' && !canBuyHouse()) return false;
      return true;
    });
    if (!opt) opt = ev.options[ev.options.length - 1];
    resolveEvent(ev, opt);
    // resolveEvent 在月末结束时会触发报告；demo 里不继续
  }

  function autoplayTo(limitMonth) {
    let guard = 0;
    while (state.month < TOTAL && state.month < limitMonth && guard++ < 400) {
      if (state.pendingEvent != null) { autoResolveEvent(); continue; }
      advanceMonth({ silent: true });
    }
    if (state.month >= TOTAL) finishGame();
    else { showScreen('game'); renderAll(); if (state.pendingEvent != null) openPendingEvent(); }
  }

  /* ============================================================
   * 绑定
   * ============================================================ */
  function bind() {
    document.addEventListener('click', (e) => {
      const tr = e.target.closest('[data-annual]');
      if (!tr) return;
      const a = state.annual.find((x) => String(x.year) === tr.dataset.annual);
      if (a) openAnnualReport(a);
    });

    function beginFromStart() {
      if (loadSave()) confirmNewGame();
      else startNewGame(false);
    }
    $('#btn-start').addEventListener('click', beginFromStart);
    const btnSidebar = $('#btn-sidebar');
    if (btnSidebar) btnSidebar.addEventListener('click', toggleSidebar);
    const btnMarket = $('#btn-asset-market');
    if (btnMarket) btnMarket.addEventListener('click', openAssetMarket);
    const btnQuickAlloc = $('#btn-quick-alloc');
    if (btnQuickAlloc) btnQuickAlloc.addEventListener('click', openQuickAlloc);
    $$('[data-op]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const op = btn.dataset.op;
        if (op === 'plan') openPlanConfig();
        else if (op === 'quick') openQuickAlloc();
        else if (op === 'buy') openTradeCenter('buy');
        else if (op === 'sell') openTradeCenter('sell');
        else if (op === 'market') openAssetMarket();
        else if (op === 'holdings') openInvestDetail();
        else if (op === 'transfer') openTransferModal();
      });
    });
    $$('[data-trade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const trade = btn.dataset.trade;
        if (trade === 'fund-buy') openTransferModal({ from: 'cash', to: 'fund', title: '买入沪深300' });
        else if (trade === 'fund-sell') openTransferModal({ from: 'fund', to: 'cash', title: '卖出沪深300' });
        else if (trade === 'stable') openTransferModal({ to: 'wealth', title: '稳钱调仓' });
        else if (trade === 'alt-buy') openAssetMarket();
        else if (trade === 'alt-sell') openAltSellModal();
        else if (trade === 'holdings') openInvestDetail();
      });
    });
    const btnMarketTop = $('#btn-market-top');
    if (btnMarketTop) btnMarketTop.addEventListener('click', openAssetMarket);
    const btnHowto = $('#btn-howto');
    if (btnHowto) btnHowto.addEventListener('click', showRules);
    const btnPlanExpand = $('#btn-plan-expand');
    if (btnPlanExpand) btnPlanExpand.addEventListener('click', openPlanConfig);
    $('#btn-rules').addEventListener('click', showRules);
    const btnInvest = $('#btn-invest');
    if (btnInvest) btnInvest.addEventListener('click', openInvestDetail);
    const btnAlloc = $('#btn-alloc-detail');
    if (btnAlloc) btnAlloc.addEventListener('click', openInvestDetail);
    $('#btn-restart').addEventListener('click', confirmRestart);

    $('#month-tip').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-goto-transfer]');
      if (!btn) return;
      const sec = $('#tab-transfer');
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    ['cash', 'stable'].forEach((k) => {
      const input = $('#plan-' + k);
      input.addEventListener('input', () => setPlan(k, Number(input.value)));
      input.addEventListener('change', () => setPlan(k, Number(input.value)));
    });
    const dcaInput = $('#plan-dca');
    if (dcaInput) {
      dcaInput.addEventListener('input', () => setPlan('dca', Number(dcaInput.value)));
      dcaInput.addEventListener('change', () => setPlan('dca', Number(dcaInput.value)));
    }
    const tpInput = $('#plan-takeprofit');
    if (tpInput) {
      tpInput.addEventListener('change', () => {
        state.plan.takeProfit = Number(tpInput.value) || 0;
        updatePlanUI();
        save();
        toast(state.plan.takeProfit ? '止盈线设为 +' + state.plan.takeProfit + '%' : '已关闭止盈线', '');
      });
    }

    $$('.preset').forEach((b) => {
      b.addEventListener('click', () => {
        const [dca, cash, stable] = b.dataset.preset.split(',').map(Number);
        state.plan.dca = dca; state.plan.cash = cash; state.plan.stable = stable;
        updatePlanUI();
        toast('已套用「' + b.textContent + '」方案，记得保存', '');
      });
    });

    $$('#stable-target button').forEach((b) => {
      b.addEventListener('click', () => {
        state.plan.stableTarget = b.dataset.target;
        if (b.dataset.target === 'wealth' && state.depositPending > 0.5) {
          state.wealth += state.depositPending;
          state.depositPending = 0;
          toast('待存定存已转入银行理财', '');
        }
        updatePlanUI();
      });
    });

    $('#btn-save-plan').addEventListener('click', savePlan);

    $('#from-account').addEventListener('change', updatePreview);
    $('#to-account').addEventListener('change', updatePreview);
    $('#transfer-amount').addEventListener('input', updatePreview);

    $('#btn-max').addEventListener('click', () => {
      const from = $('#from-account').value;
      let v = 0;
      if (from === 'cash') v = state.cash;
      else if (from === 'wealth') v = state.wealth;
      else if (from === 'fund') v = fundValue();
      $('#transfer-amount').value = Math.floor(v);
      updatePreview();
    });
    $$('.quick-amounts button').forEach((b) => {
      b.addEventListener('click', () => {
        $('#transfer-amount').value = b.dataset.amt;
        updatePreview();
      });
    });
    $('#btn-transfer').addEventListener('click', () => {
      doTransfer($('#from-account').value, $('#to-account').value, $('#transfer-amount').value);
    });

    $('#holding-alt').addEventListener('click', (e) => {
      if (!e.target.closest('[data-alt-open]')) return;
      const sec = $('#tab-alt');
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('#holding-deposits').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-break]');
      if (!btn) return;
      const id = Number(btn.dataset.break);
      const d = state.deposits.find((x) => x.id === id);
      if (!d) return;
      openModal({
        kicker: 'EARLY WITHDRAWAL',
        title: '要提前支取这笔存款吗？',
        dismissible: true,
        body: '<p>提前支取后，这笔钱会按活期利率计息，原本约定的定期利息会损失。</p><div class="modal-summary">' +
          '<div><span>本金</span><strong>' + money(d.principal) + '</strong></div>' +
          '<div><span>约定年利率</span><strong>' + d.rate.toFixed(2) + '%</strong></div></div>',
        actions: [
          { label: '再想想', onClick: closeModal },
          { label: '确认支取', primary: true, onClick: () => { breakDeposit(id); closeModal(); renderAll(); save(); } }
        ]
      });
    });

    $('#btn-advance').addEventListener('click', () => advanceMonth({}));
    $('#btn-advance-mobile').addEventListener('click', () => advanceMonth({}));
    $('#btn-fast').addEventListener('click', fastForward);
    $('#btn-fast-mobile').addEventListener('click', fastForward);
  }

  async function fastForward() {
    if (busy || state.pendingEvent != null || state.finished) return;
    busy = true;
    fastMode = true;
    const overlay = document.createElement('div');
    overlay.className = 'fast-overlay';
    overlay.innerHTML = '<div class="fast-date">' + label(state.month) + '</div><div class="fast-sub">时间正在向前</div><div class="fast-dots"><i></i><i></i><i></i></div>';
    document.body.appendChild(overlay);
    $('#btn-advance').disabled = true;
    $('#btn-fast').disabled = true;
    const fm = $('#btn-fast-mobile');
    if (fm) fm.disabled = true;
    let steps = 0;
    let annualToShow = null;
    while (steps < 30 && state.month < TOTAL && state.pendingEvent == null) {
      const before = state.month;
      const annual = advanceMonth({ silent: true });
      steps++;
      overlay.querySelector('.fast-date').textContent = label(state.month);
      if (annual) { annualToShow = annual; break; }
      if (state.month === before) break;
      await sleep(70);
      if (state.pendingEvent != null) break;
    }
    overlay.remove();
    busy = false;
    fastMode = false;
    $('#btn-advance').disabled = false;
    const fm2 = $('#btn-fast-mobile');
    if (fm2) fm2.disabled = false;
    renderAll();
    save();
    if (annualToShow) {
      setTimeout(() => openAnnualReport(annualToShow), 240);
      return;
    }
    if (state.finished) return;
    if (state.pendingEvent != null) {
      setTimeout(openPendingEvent, 220);
    } else {
      toast('已快进 ' + steps + ' 个月', '');
    }
  }

  function renderStartHistory() {
    const svg = $('#start-history-chart');
    if (!svg || !D.ASSET_OHLC) return;
    const defs = [
      { key: 'hs300', name: '沪深300', color: '#0071e3', el: '#history-hs300' },
      { key: 'gold', name: '黄金', color: '#ff9f0a', el: '#history-gold' },
      { key: 'nasdaq', name: '纳指100', color: '#30b0c7', el: '#history-nasdaq' }
    ];
    const series = defs.map((def) => {
      const ohlc = D.ASSET_OHLC[def.key] || [];
      const vals = [];
      for (let m = 0; m < 96; m++) {
        const bar = ohlc[m];
        if (bar && bar[3] > 0) vals.push({ m, c: bar[3] });
      }
      if (!vals.length) return null;
      const first = vals[0].c;
      const last = vals[vals.length - 1].c;
      return {
        ...def,
        vals: vals.map((v) => ({ m: v.m, v: v.c / first * 100 })),
        ret: (last / first - 1) * 100
      };
    }).filter(Boolean);
    if (!series.length) return;

    const W = 760, H = 225, L = 38, R = 68, T = 12, B = 24;
    const iw = W - L - R, ih = H - T - B;
    let min = Infinity, max = -Infinity;
    series.forEach((s) => s.vals.forEach((p) => { min = Math.min(min, p.v); max = Math.max(max, p.v); }));
    min = Math.min(80, Math.floor(min / 20) * 20);
    max = Math.max(120, Math.ceil(max / 20) * 20);
    const x = (m) => L + (m / 95) * iw;
    const y = (v) => T + ih - ((v - min) / (max - min)) * ih;

    const gridVals = [min, min + (max - min) / 3, min + 2 * (max - min) / 3, max];
    const grid = gridVals.map((v) => {
      const py = y(v);
      return '<line x1="' + L + '" y1="' + py.toFixed(1) + '" x2="' + (W - R) + '" y2="' + py.toFixed(1) + '" stroke="rgba(0,0,0,.075)" stroke-dasharray="3 5" vector-effect="non-scaling-stroke"/>' +
        '<text x="' + (L - 7) + '" y="' + (py + 3).toFixed(1) + '" text-anchor="end" font-size="8" fill="#86868b" font-family="SF Mono, monospace">' + Math.round(v) + '</text>';
    }).join('');

    const baseline = (min < 100 && max > 100)
      ? '<line x1="' + L + '" y1="' + y(100).toFixed(1) + '" x2="' + (W - R) + '" y2="' + y(100).toFixed(1) + '" stroke="rgba(0,0,0,.16)" stroke-dasharray="2 4" vector-effect="non-scaling-stroke"/>'
      : '';

    const lines = series.map((s) => {
      const d = s.vals.map((p, i) => (i ? 'L' : 'M') + x(p.m).toFixed(1) + ',' + y(p.v).toFixed(1)).join('');
      const last = s.vals[s.vals.length - 1];
      return '<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
        '<circle cx="' + x(last.m).toFixed(1) + '" cy="' + y(last.v).toFixed(1) + '" r="2.6" fill="' + s.color + '"/>';
    }).join('');

    const xLabels = [0, 24, 48, 72, 95].map((m) => {
      const yr = 2018 + Math.floor(m / 12);
      return '<text x="' + x(m).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="8" fill="#86868b" font-family="SF Mono, monospace">' + yr + '</text>';
    }).join('');

    svg.innerHTML = grid + baseline + xLabels + lines;
    series.forEach((s) => {
      const el = $(s.el);
      if (el) {
        el.textContent = (s.ret >= 0 ? '+' : '') + s.ret.toFixed(1) + '%';
        el.style.color = s.ret >= 0 ? 'var(--pos)' : 'var(--neg)';
      }
    });
  }

  function init() {
    try { sidebarCollapsed = localStorage.getItem('wd10_sidebar') === '1'; } catch (e) { sidebarCollapsed = false; }
    applySidebar();
    bind();
    renderStartHistory();
    refreshContinueButton();
    const params = new URLSearchParams(location.search);
    if (params.get('autoplay') === '1') {
      startNewGame(true);
      applyInitialAllocation('balanced');
      autoplayTo(TOTAL);
      return;
    }
    const demoMonth = Number(params.get('month'));
    if (demoMonth > 0) {
      startNewGame(true);
      applyInitialAllocation('balanced');
      autoplayTo(Math.min(TOTAL, demoMonth));
      return;
    }
    if (params.get('demo') === '1') {
      startNewGame(false);
    }

  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.WDGame = {
    state: () => state,
    advance: () => advanceMonth({}),
    fast: () => fastForward(),
    report: () => buildReport(),
    autoplay: () => { startNewGame(true); autoplayTo(TOTAL); }
  };
})();
