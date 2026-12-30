/* ============================================================
   智营云 · 设计院项目经营管理系统 V2.1（纯静态，零依赖）
   ============================================================ */
(function () {
  'use strict';

  const LS_DB = 'zyy_pm_db_v4';
  const LS_REM = 'zyy_pm_remember';
  const SS_USER = 'zyy_pm_user';

  let db = null;
  let user = null;   // { account, role, personId }
  let me = null;     // person 对象
  const ui = { narrow: false, filters: {}, ckPieMode: 'received', staffPage: 1, schView: 'Month', schProj: '', schLocked: false, schFold: false };

  /* 角色显示名：内部 role 键保持「院长」，对外统一称呼「院长 / 总裁办」 */
  const ROLE_LABEL = { '院长': '院长 / 总裁办' };
  function roleLabel(r) { return ROLE_LABEL[r] || r; }

  /* ============================ 工具 ============================ */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function today() { return ymd(new Date()); }
  function parseDate(s) { const p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function diffDays(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
  function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return ymd(d); }
  function money(n) { n = Number(n) || 0; return (n < 0 ? '-' : '') + '¥' + Math.abs(n).toLocaleString('zh-CN', { maximumFractionDigits: 0 }); }
  function money2(n) { n = Number(n) || 0; return (n < 0 ? '-' : '') + '¥' + Math.abs(n).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function nowStamp() { const d = new Date(); return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function nowFull() { const d = new Date(); return ymd(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fv(k) { return ui.filters[k] || ''; }
  function num(v) { const n = Number(v); return isFinite(n) ? n : 0; }

  /* ============================ DB ============================ */
  /* 清理已取消的「商务专员」角色（旧本地数据）：账号 / 人员删除，经手项目与合同转归商务部主管 */
  function stripLegacyRole(d) {
    let ch = false;
    if (Array.isArray(d.users)) {
      const before = d.users.length;
      d.users = d.users.filter(u => u.role !== '商务专员');
      if (d.users.length !== before) ch = true;
    }
    const sw = (d.people || []).filter(p => p.role === '商务专员').map(p => p.id);
    if (sw.length) {
      d.people = d.people.filter(p => sw.indexOf(p.id) < 0);
      (d.projects || []).forEach(p => { if (sw.indexOf(p.bd) >= 0) p.bd = 'p_sw1'; });
      (d.contracts || []).forEach(c => { if (sw.indexOf(c.by) >= 0) c.by = 'p_sw1'; });
      (d.amendments || []).forEach(a => { if (sw.indexOf(a.by) >= 0) a.by = 'p_sw1'; });
      (d.activities || []).forEach(a => { if (a.role === '商务专员') a.role = '商务部主管'; });
      ch = true;
    }
    return ch;
  }
  function loadDB() {
    try {
      const raw = localStorage.getItem(LS_DB);
      if (raw) {
        const d = JSON.parse(raw);
        if (stripLegacyRole(d)) localStorage.setItem(LS_DB, JSON.stringify(d));
        return d;
      }
    } catch (e) {}
    return window.seedDB();
  }
  function saveDB() { try { localStorage.setItem(LS_DB, JSON.stringify(db)); } catch (e) {} }

  function person(id) { for (let i = 0; i < db.people.length; i++) if (db.people[i].id === id) return db.people[i]; return { id: id || '', name: '—', role: '', dept: '', title: '' }; }
  function dept(id) { for (let i = 0; i < db.depts.length; i++) if (db.depts[i].id === id) return db.depts[i]; return { id: id || '', name: '—' }; }
  function project(id) { for (let i = 0; i < db.projects.length; i++) if (db.projects[i].id === id) return db.projects[i]; return null; }

  /* ============================ 员工花名册（行政总监） ============================ */
  function staffActive(s) { return !!s && (s.status === '在职' || s.status === '试用'); }
  function staffInQuota(s) { return staffActive(s) && s.inQuota !== false; }
  function rosterDeptCount(deptId) { return (db.staff || []).filter(s => staffInQuota(s) && s.dept === deptId).length; }
  function rosterGroupCount(groupId) { return (db.staff || []).filter(s => staffInQuota(s) && s.group === groupId).length; }
  function syncRosterCounts() {
    if (!Array.isArray(db.staff)) return;
    db.depts.forEach(d => { d.count = rosterDeptCount(d.id); });
    (db.drawingGroups || []).forEach(g => { g.headcount = rosterGroupCount(g.id); });
  }
  function ensureStaff() {
    let changed = false;
    if (!Array.isArray(db.staff) || !db.staff.length) { db.staff = window.buildStaff ? window.buildStaff() : []; changed = true; }
    if (!Array.isArray(db.staffLogs)) { db.staffLogs = window.buildStaffLogs ? window.buildStaffLogs() : []; changed = true; }
    if (!db.people.some(p => p.id === 'p_xz')) { db.people.push({ id: 'p_xz', name: '许岚', role: '行政总监', dept: 'd8', title: '行政总监' }); changed = true; }
    if (!db.users.some(u => u.account === 'xingzheng')) { db.users.push({ account: 'xingzheng', password: '123456', personId: 'p_xz', role: '行政总监' }); changed = true; }
    const xz = db.people.filter(p => p.id === 'p_xz')[0];
    if (xz && (xz.role !== '行政总监' || xz.dept !== 'd8' || xz.title !== '行政总监')) { xz.role = '行政总监'; xz.dept = 'd8'; xz.title = '行政总监'; changed = true; }
    const d8 = db.depts.filter(d => d.id === 'd8')[0];
    if (d8 && !d8.head) { d8.head = '许岚'; d8.headTitle = '行政总监'; }
    syncRosterCounts();
    if (changed) saveDB();
  }
  function staffById(id) { return (db.staff || []).filter(s => s.id === id)[0] || null; }
  function staffAccount(s) {
    if (!s || !s.personId) return null;
    return (db.users || []).filter(u => u.personId === s.personId)[0] || null;
  }
  function staffGroupName(gid) {
    const g = (db.drawingGroups || []).filter(x => x.id === gid)[0];
    return g ? g.name : '';
  }
  function addStaffLog(type, name, detail) {
    if (!Array.isArray(db.staffLogs)) db.staffLogs = [];
    db.staffLogs.unshift({ id: nextNo('SL', db.staffLogs.map(l => l.id)), date: today(), type: type, name: name, detail: detail, by: me ? me.name : '' });
    if (db.staffLogs.length > 120) db.staffLogs.pop();
  }
  function staffLogsSorted() {
    return (db.staffLogs || []).slice().sort((a, b) => (a.date < b.date ? 1 : (a.date > b.date ? -1 : 0)));
  }

  /* ============================ 派生计算 ============================ */
  function contractOf(pid) { return db.contracts.filter(c => c.pid === pid)[0] || null; }
  function amendmentsOf(contractId) { return db.amendments.filter(a => a.cid === contractId); }
  function contractTotal(pid) {
    let t = 0;
    db.contracts.forEach(c => { if (c.pid === pid) t += num(c.amount); });
    db.amendments.forEach(a => { if (a.pid === pid) t += num(a.amount); });
    return t;
  }
  function payNodesOf(pid) { return db.paymentNodes.filter(n => n.pid === pid); }
  function plannedPay(pid) { return payNodesOf(pid).reduce((s, n) => s + num(n.amount), 0); }
  function schNodesOf(pid) { return db.scheduleNodes.filter(n => n.pid === pid); }
  function receiptsOf(pid) { return db.receipts.filter(r => r.pid === pid).sort((a, b) => (a.date < b.date ? 1 : -1)); }
  function receivedSum(pid) { return receiptsOf(pid).reduce((s, r) => s + num(r.amount), 0); }

  /* ---------- 回款 / 产值核算（V2：回款与产值分开计算） ---------- */
  const OUTPUT_DEFAULT = {
    perCapitaTarget: 500000,
    split: { plan: 60, drawing: 40 },
    vatRate: 6, surchargeRate: 12,
    fees: { qualify: 18, admin: 10, dept: 4, union: 2, bad: 2 },
    bonus: { t1: 100, c1: 1.0, t2: 120, c2: 1.2, t3: 150, c3: 1.5, optimizeBelow: 80 },
    salary: { d1: 12000, d2: 12000, d3: 12000, d4: 10000 }
  };
  function ensureOutput() {
    if (!db.outputConfig || typeof db.outputConfig !== 'object') {
      db.outputConfig = JSON.parse(JSON.stringify(OUTPUT_DEFAULT));
    } else {
      const d = JSON.parse(JSON.stringify(OUTPUT_DEFAULT)), c = db.outputConfig;
      if (c.perCapitaTarget == null) c.perCapitaTarget = d.perCapitaTarget;
      if (c.vatRate == null) c.vatRate = d.vatRate;
      if (c.surchargeRate == null) c.surchargeRate = d.surchargeRate;
      c.split = Object.assign({}, d.split, c.split || {});
      c.fees = Object.assign({}, d.fees, c.fees || {});
      c.bonus = Object.assign({}, d.bonus, c.bonus || {});
      c.salary = Object.assign({}, d.salary, c.salary || {});
    }
    if (!Array.isArray(db.drawingGroups) || !db.drawingGroups.length) {
      db.drawingGroups = [
        { id: 'g1', name: '施工图一组', dept: 'd1', headcount: 6 },
        { id: 'g2', name: '施工图二组', dept: 'd2', headcount: 6 },
        { id: 'g3', name: '施工图三组', dept: 'd3', headcount: 6 }
      ];
    }
    if (!Array.isArray(db.allocations)) db.allocations = [];
    db.allocations = db.allocations.filter(a => !a.rid); /* 旧版绑定单笔回款的分配记录不再沿用 */
  }
  function outCfg() { ensureOutput(); return db.outputConfig; }
  function yearNow() { return String(new Date().getFullYear()); }
  function receiptsInYear(year) { year = year || yearNow(); return db.receipts.filter(r => String(r.date || '').slice(0, 4) === year); }
  function approvedRequests() { return (db.payRequests || []).filter(r => r.status === '已通过'); }
  function receivedOfReq(qid) { return db.receipts.filter(r => r.qkid === qid).reduce((s, r) => s + num(r.amount), 0); }
  function receivableStatus(req) {
    const got = receivedOfReq(req.id), amt = num(req.payAmount);
    if (got <= 0.5) return '待回款';
    if (got >= amt - 0.5) return '已回款';
    return '部分回款';
  }
  function receivableOfProject(pid) {
    return approvedRequests().filter(r => r.pid === pid).reduce((s, r) => s + Math.max(0, num(r.payAmount) - receivedOfReq(r.id)), 0);
  }
  function drawingGroupOf(deptId) { return (db.drawingGroups || []).filter(g => g.dept === deptId)[0] || null; }
  function projectReceiptsOfDept(deptId, year) {
    const pids = db.projects.filter(p => p.dept === deptId).map(p => p.id);
    return receiptsInYear(year).filter(r => pids.indexOf(r.pid) >= 0);
  }
  /* 净产值 = 含税回款 − 增值税及附加 − 资质费 − 院管理费 − 部门经费 − 残保金/工会 − 坏账准备（不扣企业所得税） */
  function calcNet(pool) {
    const cfg = outCfg(), gross = num(pool);
    const exVat = gross / (1 + num(cfg.vatRate) / 100);
    const vat = gross - exVat;
    const surcharge = vat * num(cfg.surchargeRate) / 100;
    const qualify = exVat * num(cfg.fees.qualify) / 100;
    const admin = exVat * num(cfg.fees.admin) / 100;
    const deptFee = exVat * num(cfg.fees.dept) / 100;
    const union = exVat * num(cfg.fees.union) / 100;
    const bad = exVat * num(cfg.fees.bad) / 100;
    const net = exVat - surcharge - qualify - admin - deptFee - union - bad;
    return { gross: gross, exVat: exVat, vat: vat, surcharge: surcharge, qualify: qualify, admin: admin, deptFee: deptFee, union: union, bad: bad, net: Math.max(0, net) };
  }
  function bonusOf(rate) {
    const b = outCfg().bonus;
    if (rate >= num(b.t3) / 100) return { tier: '卓越', coeff: num(b.c3), cls: 'violet', alert: false };
    if (rate >= num(b.t2) / 100) return { tier: '超额', coeff: num(b.c2), cls: 'blue', alert: false };
    if (rate >= num(b.t1) / 100) return { tier: '达标', coeff: num(b.c1), cls: 'green', alert: false };
    return { tier: '未达标', coeff: 0, cls: 'red', alert: rate * 100 < num(b.optimizeBelow) };
  }
  function allocatedOfDept(did) { return (db.allocations || []).filter(a => a.dept === did).reduce((s, a) => s + num(a.amount), 0); }
  function outputUnits(year) {
    ensureOutput();
    year = year || yearNow();
    const cfg = db.outputConfig, list = [];
    ['d1', 'd2', 'd3'].forEach(did => {
      const d = dept(did);
      const headcount = (db.staff && db.staff.length) ? rosterDeptCount(did) : num(d.count);
      const target = headcount * num(cfg.perCapitaTarget);
      const pool = projectReceiptsOfDept(did, year).reduce((s, r) => s + num(r.amount), 0) * num(cfg.split.plan) / 100;
      const calc = calcNet(pool), allocated = allocatedOfDept(did), rate = target ? pool / target : 0;
      list.push({ key: 'dept_' + did, type: 'plan', deptId: did, name: d.name, sub: '方案组（概念 / 定向 / 深化设计）', headcount: headcount, target: target, pool: pool, rate: rate, calc: calc, allocated: allocated, unalloc: Math.max(0, calc.net - allocated), bonus: bonusOf(rate), salary: num(cfg.salary[did]) });
      const g = drawingGroupOf(did);
      if (g) {
        const gHead = (db.staff && db.staff.length) ? rosterGroupCount(g.id) : num(g.headcount);
        const gtarget = gHead * num(cfg.perCapitaTarget);
        const gpool = projectReceiptsOfDept(did, year).reduce((s, r) => s + num(r.amount), 0) * num(cfg.split.drawing) / 100;
        const gcalc = calcNet(gpool), grate = gtarget ? gpool / gtarget : 0;
        list.push({ key: 'group_' + g.id, type: 'drawing', deptId: did, name: g.name, sub: '附属' + d.name + ' · 施工图设计', headcount: gHead, target: gtarget, pool: gpool, rate: grate, calc: gcalc, allocated: 0, unalloc: gcalc.net, bonus: bonusOf(grate), salary: num(cfg.salary.d4) });
      }
    });
    list.forEach(u => { u.bonusTotal = u.headcount * u.salary * u.bonus.coeff; });
    return list;
  }
  function visibleOutputDepts() {
    if (['院长', '项目经理', '财务'].indexOf(user.role) >= 0) return ['d1', 'd2', 'd3'];
    if (user.role === '设计总监') return [me.dept];
    return [];
  }
  function paidSum(pid) { return payNodesOf(pid).reduce((s, n) => s + (n.actualPayAmount === '' ? 0 : num(n.actualPayAmount)), 0); }
  function invoicedSum(pid) { return payNodesOf(pid).reduce((s, n) => s + (n.invoiceAmount === '' ? 0 : num(n.invoiceAmount)), 0); }
  function isPayOverdue(n) { return n.status === '未请' && n.planDate && n.planDate < today(); }
  function schStatus(n) {
    if (n.actualDate) return '已完成';
    if (!n.planDate) return '未排期';
    if (n.planDate < today()) return '已延期';
    return '进行中';
  }
  function summarize(ps) {
    const t = { contract: 0, received: 0, net: 0 };
    ps.forEach(p => { t.contract += contractTotal(p.id); t.received += receivedSum(p.id); });
    t.net = calcNet(t.received).net;
    return t;
  }
  function nextNo(prefix, exist) {
    const y = new Date().getFullYear(); let max = 0;
    exist.forEach(no => {
      const m = String(no).match(new RegExp('^' + prefix + '-' + y + '-(\\d+)$'));
      if (m) max = Math.max(max, Number(m[1]));
    });
    return prefix + '-' + y + '-' + ('000' + (max + 1)).slice(-3);
  }

  /* ============================ 评审（节点打分 · 院内评分 · 外院对标） ============================ */
  const RV_PART_NAME = { all: '评审', plan: '方案组（成本估价表 / 设计条件 / 设计策略）', drawing: '施工图（园建）', pro: '专业组（绿化 / 电气 / 排水）' };
  const RV_PART_SHORT = { all: '评审', plan: '方案组', drawing: '施工图', pro: '专业组' };

  function rvDefs() { return window.REVIEW_STAGE_DEFS || []; }
  function rvDef(stage) { return rvDefs().filter(d => d.key === stage)[0] || null; }
  function rvStages() { return rvDefs().map(d => d.key); }
  function rvItems(stage) {
    const d = rvDef(stage), arr = [];
    if (!d) return arr;
    d.groups.forEach(g => g.items.forEach(it => {
      arr.push({ k: it.k, name: it.name, max: it.max, desc: it.desc || '', g: g.g, part: it.part || d.part || 'all' });
    }));
    return arr;
  }
  function rvItem(stage, k) { return rvItems(stage).filter(it => it.k === k)[0] || null; }
  function rvItemPart(stage, k) { const it = rvItem(stage, k); return it ? it.part : 'all'; }
  function rvPartsOf(stage) { return stage === '深化交接评审' ? ['plan', 'drawing', 'pro'] : ['all']; }
  function rvPartName(part) { return RV_PART_NAME[part] || '评审'; }
  function rvPartShort(part) { return RV_PART_SHORT[part] || '评审'; }
  function rvFmt(v) { const n = Math.round(num(v) * 10) / 10; return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : n.toFixed(1); }
  function rvRound(v) { return Math.round((Number(v) || 0) * 10) / 10; }
  function ensureReviews() {
    let changed = false;
    if (!Array.isArray(db.reviews)) { db.reviews = []; changed = true; }
    if (!Array.isArray(db.reviewBenchmarks) || !db.reviewBenchmarks.length) {
      db.reviewBenchmarks = [
        { id: 'b_nj', name: '南京院', score: 88.4, note: '2026 年度院内评分均值' },
        { id: 'b_cq', name: '重庆院', score: 84.6, note: '2026 年度院内评分均值' },
        { id: 'b_sh', name: '上海院', score: 91.2, note: '2026 年度院内评分均值' },
        { id: 'b_gz', name: '广州院', score: 83.5, note: '2026 年度院内评分均值' }
      ];
    }
    if (changed) saveDB();
  }
  function reviewOf(pid, stage) { return (db.reviews || []).filter(r => r.pid === pid && r.stage === stage)[0] || null; }
  function rvVal(rec, k) {
    if (!rec || !rec.scores) return null;
    const v = rec.scores[k];
    if (v == null || v === '') return null;
    return isFinite(Number(v)) ? Number(v) : null;
  }
  function rvProgress(rec, stage) {
    const items = rvItems(stage);
    let sum = 0, filled = 0;
    items.forEach(it => { const v = rvVal(rec, it.k); if (v != null) { sum += v; filled++; } });
    return { filled: filled, count: items.length, sum: rvRound(sum), complete: items.length > 0 && filled === items.length, started: filled > 0 };
  }
  function rvProgressPart(rec, stage, part) {
    const items = rvItems(stage).filter(it => it.part === part);
    let sum = 0, filled = 0;
    items.forEach(it => { const v = rvVal(rec, it.k); if (v != null) { sum += v; filled++; } });
    return { filled: filled, count: items.length, sum: rvRound(sum), complete: items.length > 0 && filled === items.length, started: filled > 0 };
  }
  /* 环节状态：未评审 → 评分中 → 待整改（结论需修改/未通过，待填整改回复）→ 待复审（整改已提交）→ 已完成（细项评完且结论通过） */
  function rvStageInfo(rec, stage) {
    const pr = rvProgress(rec, stage);
    let status;
    if (!pr.started) status = '未评审';
    else if (!pr.complete) status = '评分中';
    else if (!rec || !rec.result || rec.result === '通过') status = '已完成';
    else if (rec.rectify) status = '待复审';
    else status = '待整改';
    return { rec: rec, pr: pr, status: status, complete: status === '已完成' };
  }
  function rvStatusCls(status) {
    if (status === '已完成') return 'green';
    if (status === '待整改') return 'red';
    if (status === '评分中' || status === '待复审') return 'amber';
    return 'grey';
  }
  /* 每个人的打分归口：定向=方案组主管/副主管；深交=方案组(8)+施工图部(68+专业24)；施审=施工图部；甲评=项目经理/主管 */
  function canScoreReview(p, stage, part) {
    if (!p || !user) return false;
    part = part || 'all';
    const own = (user.role === '主管' || user.role === '副主管') && isOwn(p);
    if (stage === '定向评审') return own;
    if (stage === '深化交接评审') {
      if (part === 'plan') return own;
      if (part === 'drawing' || part === 'pro') return user.role === '施工图部';
      return false;
    }
    if (stage === '施工图审查') return user.role === '施工图部';
    if (stage === '甲方评审') return user.role === '项目经理' || own;
    return false;
  }
  /* 整改回复：由项目主管 / 副主管填写（环节处于 待整改 / 待复审 时可填、可改） */
  function canRectifyReview(p, rec) {
    if (!p || !rec || !user) return false;
    if (!((user.role === '主管' || user.role === '副主管') && isOwn(p))) return false;
    const info = rvStageInfo(rec, rec.stage);
    return info.status === '待整改' || info.status === '待复审';
  }
  /* 项目四环节汇总：院内评分 = 定向 20% + 深交 30% + 施审 20% + 甲评 30%；四环节均「已完成」（细项评完且结论通过，需修改的须整改复审通过）才生成 */
  function projectReview(pid) {
    const stages = {};
    let done = 0, weighted = 0;
    rvDefs().forEach(d => {
      const info = rvStageInfo(reviewOf(pid, d.key), d.key);
      stages[d.key] = { rec: info.rec, pr: info.pr, status: info.status, complete: info.complete, weight: d.weight };
      if (info.complete) done++;
      weighted += info.pr.sum * d.weight / 100;
    });
    const complete = done === rvDefs().length && rvDefs().length > 0;
    return { stages: stages, done: done, complete: complete, total: rvRound(weighted) };
  }
  function rvLevel(v) {
    if (v == null) return { t: '—', c: 'grey' };
    if (v >= 90) return { t: '卓越', c: 'violet' };
    if (v >= 85) return { t: '优秀', c: 'green' };
    if (v >= 80) return { t: '良好', c: 'blue' };
    if (v >= 70) return { t: '合格', c: 'amber' };
    return { t: '待改进', c: 'red' };
  }
  /* 三个部门院内评分（部门内已完成评审项目的院内评分均值）+ 本院院内评分（三部门均值） */
  function deptReviewStats() {
    const stages = rvStages();
    const depts = ['d1', 'd2', 'd3'].map(did => {
      const ps = db.projects.filter(p => p.dept === did);
      const done = ps.map(p => projectReview(p.id)).filter(rv => rv.complete);
      const avg = done.length ? rvRound(done.reduce((s, rv) => s + rv.total, 0) / done.length) : null;
      const stageAvg = {};
      stages.forEach(st => {
        const vals = done.map(rv => rv.stages[st].pr.sum);
        stageAvg[st] = vals.length ? rvRound(vals.reduce((s, v) => s + v, 0) / vals.length) : null;
      });
      let weak = null;
      stages.forEach(st => { if (stageAvg[st] != null && (weak == null || stageAvg[st] < weak.v)) weak = { st: st, v: stageAvg[st] }; });
      return { deptId: did, name: dept(did).name, avg: avg, n: done.length, total: ps.length, stageAvg: stageAvg, weak: weak, rank: null };
    });
    /* 名次不并列：评分均值降序 → 同分依次比 已完成评审项目数（多者优先）→ 最弱环节得分（高者优先）→ 部门序号（一部 → 二部 → 三部） */
    const deptOrder = { d1: 1, d2: 2, d3: 3 };
    const weakVal = x => (x.weak && x.weak.v != null) ? x.weak.v : -1;
    const ranked = depts.filter(x => x.avg != null).slice().sort((a, b) =>
      (b.avg - a.avg) ||
      (b.n - a.n) ||
      (weakVal(b) - weakVal(a)) ||
      ((deptOrder[a.deptId] || 9) - (deptOrder[b.deptId] || 9))
    );
    ranked.forEach((x, i) => { x.rank = i + 1; });
    /* 展示分：三部门分数互不相同（硬口径，不允许出现相同分数）——
       ① 原始均分向下取到 0.5 的倍数（如 82.9 → 82.5）；
       ② 与后一名同分时，名次靠前者「进一位取整」（如 87.0、87.0 → 88、87）；进位后若顶到上一名则不再进位；
       ③ 仍与上一名同分 / 高于上一名时，按 0.5 步长依次让位，保证严格递减、互不相同。
       本院院内评分仍按原始均分计算。 */
    const baseDisp = ranked.map(x => Math.floor(x.avg * 2 + 1e-9) / 2);
    ranked.forEach((x, i) => {
      let s = baseDisp[i];
      if (i < ranked.length - 1 && baseDisp[i] === baseDisp[i + 1]) {
        const up = Math.floor(s + 1e-9) + 1;
        if (i === 0 || up < ranked[i - 1].disp) s = up;
      }
      if (i > 0 && s >= ranked[i - 1].disp - 1e-9) s = ranked[i - 1].disp - 0.5;
      x.disp = s;
    });
    /* 同分部门（原始均分相同）——仅用于悬浮提示，说明分数如何分出先后 */
    ranked.forEach((x, i) => {
      const mates = ranked.filter((y, j) => j !== i && baseDisp[j] === baseDisp[i]).map(y => y.name);
      x.tieMates = mates.length ? mates : null;
    });
    depts.forEach(x => { if (x.disp === undefined) x.disp = null; if (x.tieMates === undefined) x.tieMates = null; });
    const institute = ranked.length ? rvRound(ranked.reduce((s, x) => s + x.avg, 0) / ranked.length) : null;
    return { depts: depts, ranked: ranked, institute: institute };
  }
  /* 横向对比：外院对标分数 + 本院（三部门均值），按分数降序给排名 */
  function reviewBenchList(instScore) {
    const rows = (db.reviewBenchmarks || []).map(b => ({ id: b.id, name: b.name, score: rvRound(b.score), note: b.note || '', self: false }));
    if (instScore != null) rows.push({ id: 'self', name: '本院', score: instScore, note: '设计一部 / 二部 / 三部院内评分均值', self: true });
    rows.sort((a, b) => b.score - a.score);
    rows.forEach((r, i) => { r.rank = (i > 0 && r.score === rows[i - 1].score) ? rows[i - 1].rank : i + 1; });
    return rows;
  }
  /* 待我处理：每个项目只看当前环节（第一个未「已完成」的环节）——待整改=填整改回复；待复审=复审；未评审/评分中=评分 */
  function myReviewTasks() {
    const res = [];
    if (!user) return res;
    db.projects.forEach(p => {
      let cur = null, info = null;
      for (const st of rvStages()) {
        const inf = rvStageInfo(reviewOf(p.id, st), st);
        if (!inf.complete) { cur = st; info = inf; break; }
      }
      if (!cur) return;
      const rec = info.rec;
      if (info.status === '待整改') {
        if (canRectifyReview(p, rec)) res.push({ p: p, stage: cur, kind: 'rectify', parts: ['all'], done: 0, total: 0, status: info.status, result: rec.result || '需修改' });
        return;
      }
      if (info.status === '待复审') {
        const owned = rvPartsOf(cur).filter(part => canScoreReview(p, cur, part));
        if (owned.length) res.push({ p: p, stage: cur, kind: 'recheck', parts: owned, done: 0, total: 0, status: info.status, result: rec.result || '需修改' });
        return;
      }
      const owned = rvPartsOf(cur).filter(part => canScoreReview(p, cur, part));
      if (!owned.length) return;
      const pend = owned.map(part => ({ part: part, pp: rvProgressPart(rec, cur, part) })).filter(x => !x.pp.complete);
      if (!pend.length) return;
      res.push({
        p: p, stage: cur, kind: 'score', parts: pend.map(x => x.part),
        done: pend.reduce((s, x) => s + x.pp.filled, 0), total: pend.reduce((s, x) => s + x.pp.count, 0), status: info.status
      });
    });
    return res;
  }

  /* ============================ 权限 ============================ */
  const MODULES = {
    '院长': ['dashboard', 'projects', 'staff', 'contracts', 'payments', 'receipts', 'output', 'schedule', 'reviews', 'archive', 'todos', 'settings'],
    '项目经理': ['dashboard', 'projects', 'staff', 'new-project', 'contracts', 'payments', 'receipts', 'output', 'schedule', 'reviews', 'archive', 'todos', 'settings'],
    '商务部主管': ['dashboard', 'projects', 'new-project', 'contracts', 'payments', 'receipts', 'schedule', 'reviews', 'archive', 'todos'],
    '设计总监': ['dashboard', 'projects', 'contracts', 'payments', 'receipts', 'output', 'schedule', 'reviews', 'archive', 'todos'],
    '主管': ['dashboard', 'projects', 'contracts', 'payments', 'receipts', 'schedule', 'todos'],
    '副主管': ['dashboard', 'projects', 'contracts', 'payments', 'receipts', 'schedule', 'todos'],
    '财务': ['dashboard', 'projects', 'contracts', 'payments', 'receipts', 'output', 'todos'],
    '施工图部': ['dashboard', 'projects', 'schedule', 'reviews', 'todos'],
    '行政总监': ['dashboard', 'staff', 'todos']
  };
  function canEditStaff() { return !!user && user.role === '行政总监'; }
  function canSee(key, u) { u = u || user; return (MODULES[u.role] || []).indexOf(key) >= 0; }
  /* 项目详情「评审记录」页签：有评审记录菜单权限的角色可看；主管 / 副主管无「评审记录」菜单与全院排名页，但可在本组项目详情页签内评分 / 整改 / 复审 */
  function canOpenProjectReviews(p) {
    if (!p) return false;
    if (canSee('reviews')) return true;
    return (user.role === '主管' || user.role === '副主管') && isOwn(p);
  }

  function visibleProjects(u) {
    u = u || user; const pid = u.personId, m = person(pid);
    return db.projects.filter(p => {
      if (u.role === '设计总监') return p.dept === m.dept;
      if (u.role === '主管' || u.role === '副主管') return p.zg === pid || p.fzg === pid;
      return true;
    });
  }
  function isOwn(p, u) { u = u || user; return !!p && (p.zg === u.personId || p.fzg === u.personId); }
  function canEditContract(p) { return !!p && user.role === '商务部主管'; }
  function canEditProject(p) { return !!user && (user.role === '项目经理' || user.role === '商务部主管'); }
  function canEditPayment(p) { return (user.role === '主管' || user.role === '副主管') && isOwn(p); }
  function canRegisterReceipt() { return user.role === '财务' || user.role === '院长'; }
  function canAllocateOutput(deptId) { return user.role === '设计总监' && me.dept === deptId; }
  function canEditOutputCfg() { return user.role === '院长' || user.role === '项目经理'; }
  function canEditSch(p, n) {
    // 排期修改权仅项目经理 / 商务部主管，其余角色只读
    return user.role === '项目经理' || user.role === '商务部主管';
  }

  /* ============================ 待办 ============================ */
  function todosFor(u) {
    u = u || user; const res = [], td = today(), m = person(u.personId), role = u.role;
    function add(level, tag, title, sub, link) { res.push({ level, tag, title, sub, link }); }
    const ps = visibleProjects(u);
    ps.forEach(p => {
      db.paymentNodes.forEach(n => {
        if (n.pid !== p.id || n.status !== '未请' || !n.planDate) return;
        const d = diffDays(td, n.planDate);
        const mine = (role === '主管' || role === '副主管') && isOwn(p, u);
        const sup = role === '项目经理' || role === '院长';
        if (d < 0 && (mine || sup)) {
          add('red', '请款逾期', p.name + ' · ' + n.name + ' 已逾期 ' + (-d) + ' 天', '计划请款 ' + n.planDate + ' · ' + money(n.amount), 'project/' + p.id + '/payments');
        } else if (d >= 0 && d <= db.settings.payRemindDays && (mine || role === '项目经理')) {
          add('amber', '请款将到期', p.name + ' · ' + n.name + ' 还有 ' + d + ' 天到期', '计划请款 ' + n.planDate + ' · ' + money(n.amount), 'project/' + p.id + '/payments');
        }
      });
      db.scheduleNodes.forEach(s => {
        if (s.pid !== p.id || schStatus(s) !== '已延期') return;
        const mine = s.type === '施工图' ? role === '施工图部' : ((role === '主管' || role === '副主管') && isOwn(p, u));
        if (!(mine || role === '项目经理' || role === '院长')) return;
        const days = diffDays(s.planDate, td);
        add('red', '排期延期', p.name + ' · ' + s.name + ' 已延期 ' + days + ' 天', '计划完成 ' + s.planDate + ' · 负责 ' + s.owner, 'project/' + p.id + '/schedule');
      });
      if ((role === '主管' || role === '副主管') && isOwn(p, u)) {
        const tot = contractTotal(p.id), pl = plannedPay(p.id);
        if (tot > 0 && pl > tot + 0.5) add('amber', '请款超合同', p.name + ' 已计划请款超出合同总额 ' + money(pl - tot), '合同总额 ' + money(tot) + ' · 已计划 ' + money(pl), 'project/' + p.id + '/payments');
      }
    });
    /* 新项目提醒：项目经理 / 商务部主管新建并分配后，向设计总监、主管 / 副主管推送（7 天内有效） */
    if (role === '设计总监' || role === '主管' || role === '副主管') {
      ps.forEach(p => {
        const age = p.createdAt ? diffDays(p.createdAt, td) : -1;
        if (!(age >= 0 && age <= 7)) return;
        if (role === '设计总监') {
          if (p.dept !== me.dept) return;
          add('blue', '新项目提醒', p.name + ' · 本部门新分配项目',
            '新建于 ' + p.createdAt + ' · 主管 ' + person(p.zg).name + ' / 副主管 ' + person(p.fzg).name + ' · 请关注请款与排期启动',
            'project/' + p.id + '/contract');
        } else {
          if (!isOwn(p, u)) return;
          if (payNodesOf(p.id).length) return; /* 主管 / 副主管编制首期请款计划后提醒自动消除 */
          add('blue', '新项目提醒', p.name + ' · 新项目已分配',
            '新建于 ' + p.createdAt + ' · 甲方 ' + p.client + ' · 请编制请款计划与排期',
            'project/' + p.id + '/payments');
        }
      });
      /* 项目移交提醒：方案部门变更（编辑项目 → 移交清单）后向新接手人推送（7 天内有效） */
      ps.forEach(p => {
        const hds = (db.handovers || []).filter(h => h.pid === p.id);
        const hd = hds.length ? hds[hds.length - 1] : null;
        if (!hd) return;
        const age = diffDays(String(hd.time || '').slice(0, 10), td);
        if (!(age >= 0 && age <= 7)) return;
        if (role === '设计总监') {
          if (hd.toDept !== me.dept) return;
          add('blue', '项目移交提醒', p.name + ' · 项目已移交至本部门', '移交于 ' + String(hd.time || '').slice(0, 16) + ' · 原' + (hd.fromDeptName || '') + ' · 主管 ' + person(p.zg).name + ' / 副主管 ' + person(p.fzg).name + ' · 请接手评审与排期', 'project/' + p.id + '/payments');
        } else {
          if (hd.toZg !== u.personId && hd.toFzg !== u.personId) return;
          add('blue', '项目移交提醒', p.name + ' · 项目已移交至本组', '移交于 ' + String(hd.time || '').slice(0, 16) + ' · 原' + (hd.fromDeptName || '') + ' · 移交说明：' + (hd.note || '—'), 'project/' + p.id + '/payments');
        }
      });
    }
    if (role === '财务' || role === '院长') {
      approvedRequests().forEach(req => {
        const p = project(req.pid); if (!p) return;
        const un = Math.max(0, num(req.payAmount) - receivedOfReq(req.id));
        if (un <= 0.5) return;
        const base = (req.invoiceDate || String(req.updatedAt || '').slice(0, 10) || td);
        const age = Math.max(0, diffDays(base, td));
        add(age > 30 ? 'red' : 'amber', '待登记回款', p.name + ' · 请款单 ' + req.no + ' 待回款', '开票 ' + (req.invoiceDate || '—') + ' · 未到账 ' + money(un) + (age > 30 ? ' · 已挂账 ' + age + ' 天' : ''), 'receipts');
      });
    }
    /* 请款审批待办：按 currentNode 推送给对应审批角色；链接携带 pid / req 参数，跳转后自动选中项目与单据 */
    const reqActiveIdx = r => { const i = (r.steps || []).findIndex(s => s.status === 'active'); return i >= 0 ? i : (r.currentNode != null ? r.currentNode : -1); };
    const payLink = (p, req) => 'payments?pid=' + encodeURIComponent(p ? p.id : req.pid) + '&req=' + encodeURIComponent(req.id);
    if (role === '设计总监' || role === '项目经理' || role === '院长') {
      (db.payRequests || []).forEach(req => {
        if (req.status !== '进行中') return;
        const p = project(req.pid); if (!p) return;
        const idx = reqActiveIdx(req), nodeNm = req.nodeName ? ' · 节点「' + req.nodeName + '」' : '';
        if (role === '设计总监' && idx === 1 && p.ds === u.personId) {
          add('amber', '请款待审批', p.name + ' · 请款单 ' + req.no + ' 待设计总监审批', '请款金额 ' + money(req.payAmount) + nodeNm + ' · 发起人 ' + (req.byName || '主管 / 副主管'), payLink(p, req));
        } else if (role === '项目经理' && idx === 2) {
          add('amber', '请款待审批', p.name + ' · 请款单 ' + req.no + ' 待项目经理审批', '请款金额 ' + money(req.payAmount) + nodeNm + ' · 设计总监已通过', payLink(p, req));
        } else if (role === '院长' && idx === 3) {
          add('amber', '请款待审批', p.name + ' · 请款单 ' + req.no + ' 待总裁办审批', '请款金额 ' + money(req.payAmount) + nodeNm + ' · 项目经理已通过', payLink(p, req));
        } else if (role === '院长' && idx === 4) {
          add('amber', '请款待开票', p.name + ' · 请款单 ' + req.no + ' 待开票登记', '请款金额 ' + money(req.payAmount) + nodeNm + ' · 商务部主管开票，院长可代操作', payLink(p, req));
        }
      });
    }
    /* 商务部主管：请款发起即推送「待开票预告」待办（仅知会、提前准备开票资料；不参与审批、不影响流程进度） */
    if (role === '商务部主管') {
      (db.payRequests || []).forEach(req => {
        if (req.status !== '进行中') return;
        const p = project(req.pid); const pn = p ? p.name + ' · ' : '';
        const curIdx = reqActiveIdx(req);
        const curStep = (req.steps || [])[curIdx];
        const curName = curStep ? String(curStep.name).replace('（商务部主管 / 院长代）', '') : '审批中';
        add(curIdx === 4 ? 'amber' : 'blue', '待开票预告', pn + '请款单 ' + req.no + ' 待开票预告',
          '请款金额 ' + money(req.payAmount) + ' · 当前：' + curName + '（仅知会，不参与审批）', payLink(p, req));
      });
    }
    /* 发起人（本组主管 / 副主管）：请款单被退回或撤回后提醒修改 / 重新提交 */
    if (role === '主管' || role === '副主管') {
      (db.payRequests || []).forEach(req => {
        const p = project(req.pid); if (!p || !isOwn(p, u)) return;
        if (req.status === '已退回') {
          const ri = req.returnInfo || {};
          add('red', '请款退回待修改', p.name + ' · 请款单 ' + req.no + ' 被退回修改', '退回原因：' + (ri.reason || '—') + ' · 退回人 ' + (ri.by || '—') + (ri.stepName ? '（' + ri.stepName + '）' : ''), payLink(p, req));
        } else if (req.status === '已撤回') {
          add('blue', '请款已撤回', p.name + ' · 请款单 ' + req.no + ' 已撤回', '可修改后重新提交，或作废后重新发起请款', payLink(p, req));
        }
      });
    }
    if (role === '设计总监') {
      outputUnits().filter(x => x.type === 'plan' && x.deptId === me.dept).forEach(x => {
        if (x.unalloc > 0.5) {
          add('blue', '产值待二次分配', x.name + ' · 净产值 ' + money(x.calc.net), '已分配 ' + money(x.allocated) + ' · 未分配 ' + money(x.unalloc) + ' · 请设计总监分给主管 / 副主管', 'output');
        }
      });
    }
    if (u === user) {
      myReviewTasks().forEach(t => {
        const partTxt = t.parts.map(pt => pt === 'all' ? '本环节全部' : rvPartName(pt)).join(' + ');
        if (t.kind === 'rectify') add('red', '评审待整改', t.p.name + ' · ' + t.stage + ' 待整改', '结论：' + (t.result || '需修改') + ' · 请填写整改回复并提交复审', 'project/' + t.p.id + '/reviews');
        else if (t.kind === 'recheck') add('amber', '评审待复审', t.p.name + ' · ' + t.stage + ' 待复审', '整改回复已提交 · 请复审（可改分或将结论改为通过）', 'project/' + t.p.id + '/reviews');
        else add('blue', '评审待评分', t.p.name + ' · ' + t.stage + ' 待评分', '我的评分部分：' + partTxt + '（已评 ' + t.done + ' / ' + t.total + ' 项）', 'project/' + t.p.id + '/reviews');
      });
    }
    const ord = { red: 0, amber: 1, blue: 2 };
    res.sort((a, b) => ord[a.level] - ord[b.level]);
    return res;
  }
  function todoHtml(t) {
    return `<div class="todo-row"><span class="tag t-${t.level}">${esc(t.tag)}</span><div class="todo-main"><b>${esc(t.title)}</b><small>${esc(t.sub)}</small></div><a class="btn btn-line btn-sm" href="#/${t.link}">去处理</a></div>`;
  }

  function logAct(text, pid) {
    if (!me) return;
    db.activities.unshift({ t: nowStamp(), who: me.name, role: user.role, text: text, pid: pid || '' });
    if (db.activities.length > 80) db.activities.pop();
  }

  /* ============================ 图标 ============================ */
  const ICON = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
    yuan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l6 8 6-8"/><path d="M12 12v8"/><path d="M7 13h10M7 17h10"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3 8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>'
  };

  /* ============================ Toast / Modal ============================ */
  function toast(msg, type) {
    const t = document.createElement('div');
    t.className = 'toast' + (type ? ' ' + type : '');
    t.textContent = msg;
    $('#toast-root').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .25s'; setTimeout(() => t.remove(), 260); }, 2400);
  }
  function closeModal() { $('#modal-root').innerHTML = ''; }
  function openModal(cfg) {
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-mask"><div class="modal ${cfg.wide ? 'wide' : ''}${cfg.xwide ? ' xwide' : ''}">
      <div class="modal-head"><h3>${esc(cfg.title)}</h3><button class="modal-x" data-act="close-modal">×</button></div>
      <div class="modal-body">${cfg.body}</div>
      <div class="modal-foot">${cfg.extraFoot || ''}<button class="btn btn-line" data-act="close-modal">取消</button><button class="btn btn-primary" id="modalOk">${esc(cfg.okText || '保存')}</button></div>
    </div></div>`;
    const mask = root.querySelector('.modal-mask');
    mask.addEventListener('click', e => { if (e.target === mask) closeModal(); });
    if (cfg.onMount) cfg.onMount(root);
    root.querySelector('#modalOk').addEventListener('click', () => {
      if (!cfg.onSubmit) { closeModal(); return; }
      if (cfg.onSubmit(root) === false) return;
      closeModal();
    });
  }

  /* ============================ 表单/展示小工具 ============================ */
  function fld(label, control, hint) {
    return `<label class="fld"><span class="fld-label">${label}</span>${control}${hint ? `<em class="fld-hint">${hint}</em>` : ''}</label>`;
  }
  function opts(list, selected) {
    return list.map(o => `<option value="${esc(o.v)}"${String(o.v) === String(selected == null ? '' : selected) ? ' selected' : ''}>${esc(o.l)}</option>`).join('');
  }
  function selectHtml(id, list, selected) {
    return `<select id="${id}">${opts(list.map(o => typeof o === 'string' ? { v: o, l: o } : o), selected)}</select>`;
  }
  function stCls(t) {
    switch (t) {
      case '已回款': case '已完成': case '通过': case '已完结': case '执行中': case '已通过': case '达标': case '在职': case '启用中': return 'green';
      case '已请': case '已开票': case '进行中': case '方案设计': case '施工图设计': case '超额': case '试用': return 'blue';
      case '需修改': case '未请': case '前期': case '后期服务': case '未排期': case '待回款': case '部分回款': case '评分中': return 'amber';
      case '未通过': case '已延期': case '暂停': case '未达标': case '离职': case '已停用': return 'red';
      case '已退回': case '部门移交': return 'amber';
      case '状态变更': return 'blue';
      case '卓越': return 'violet';
      case '方案': case '施工图': case '评审': case '交付': return 'grey';
      default: return 'grey';
    }
  }
  function badge(t) { return `<span class="badge b-${stCls(t)}">${esc(t)}</span>`; }
  function statCard(label, val, sub, color, icon) {
    return `<div class="card stat"><div class="stat-ico si-${color}">${ICON[icon]}</div><div><div class="stat-label">${esc(label)}</div><div class="stat-val">${esc(val)}</div><div class="stat-sub">${esc(sub)}</div></div></div>`;
  }
  function kv(k, v) { return `<div class="kv-item"><span>${esc(k)}</span><div>${v}</div></div>`; }

  /* ============================ 图表 ============================ */
  function donutSVG(items) {
    const total = items.reduce((s, i) => s + i.value, 0) || 1;
    const R = 52, C = 2 * Math.PI * R; let off = 0;
    const segs = items.map(i => {
      const len = C * i.value / total;
      const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${i.color}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 70 70)"/>`;
      off += len; return s;
    }).join('');
    const tot = items.reduce((s, i) => s + i.value, 0);
    return `<svg viewBox="0 0 140 140" class="donut"><circle r="${R}" cx="70" cy="70" fill="none" stroke="#eceeef" stroke-width="22"/>${segs}<text x="70" y="67" text-anchor="middle" class="donut-num">${tot}</text><text x="70" y="84" text-anchor="middle" class="donut-cap">项目总数</text></svg>`;
  }
  function niceMax(v) {
    if (v <= 0) return 10;
    const p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
    const n = v / p;
    const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return m * p;
  }
  function fmtAxis(v) { return String(Math.round(v * 10) / 10); }
  function barChart(groups, opt) {
    opt = opt || {};
    const W = 460, H = 210, L = 44, R = 12, T = 16, B = 30;
    let maxV = 0;
    groups.forEach(g => { maxV = Math.max(maxV, g.a || 0, g.b || 0); });
    maxV = niceMax(maxV);
    const ph = H - T - B, pw = W - L - R, n = Math.max(1, groups.length), step = pw / n;
    let gs = '';
    for (let k = 0; k <= 4; k++) {
      const y = T + ph - ph * k / 4;
      gs += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" stroke="#eceeef" stroke-width="1"/>`;
      gs += `<text x="${L - 8}" y="${y + 3.5}" text-anchor="end" class="ax">${fmtAxis(maxV * k / 4)}</text>`;
    }
    let bars = '';
    groups.forEach((g, i) => {
      const cx = L + step * i + step / 2;
      if (opt.two) {
        const bw = Math.min(18, step * 0.26);
        const ha = ph * (g.a || 0) / maxV, hb = ph * (g.b || 0) / maxV;
        bars += `<rect x="${cx - bw - 3}" y="${T + ph - ha}" width="${bw}" height="${Math.max(0, ha)}" rx="2" fill="#a9544e"/>`;
        bars += `<rect x="${cx + 3}" y="${T + ph - hb}" width="${bw}" height="${Math.max(0, hb)}" rx="2" fill="#c7b3ad"/>`;
      } else {
        const bw = Math.min(26, step * 0.36);
        const h1 = ph * (g.a || 0) / maxV;
        bars += `<rect x="${cx - bw / 2}" y="${T + ph - h1}" width="${bw}" height="${Math.max(0, h1)}" rx="2" fill="#a9544e"/>`;
        bars += `<text x="${cx}" y="${T + ph - h1 - 5}" text-anchor="middle" class="ax">${g.a || 0}</text>`;
      }
      bars += `<text x="${cx}" y="${H - 10}" text-anchor="middle" class="ax">${esc(g.label)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" class="barchart">${gs}${bars}</svg>`;
  }

  /* ============================ 登录 ============================ */
  const DEMO_ACCOUNTS = [
    { acc: 'yuanzhang', name: '张国华', role: '院长' },
    { acc: 'pm01', name: '周敏', role: '项目经理' },
    { acc: 'sw01', name: '陈涛', role: '商务部主管' },
    { acc: 'ds01', name: '郑国栋', role: '设计总监' },
    { acc: 'zg01', name: '李成', role: '主管' },
    { acc: 'fg01', name: '王磊', role: '副主管' },
    { acc: 'caiwu', name: '郭静', role: '财务' },
    { acc: 'sgt01', name: '孙强', role: '施工图部' },
    { acc: 'xingzheng', name: '许岚', role: '行政总监' }
  ];
  const LOGIN_ILLUS = `<svg viewBox="0 0 520 420" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <g stroke="rgba(255,255,255,.11)" stroke-width="1">
      <path d="M-20 300 C 90 250, 170 330, 260 286 S 420 220, 540 270"/>
      <path d="M-20 326 C 96 276, 176 356, 266 312 S 426 246, 540 296"/>
      <path d="M-20 352 C 102 302, 182 382, 272 338 S 432 272, 540 322"/>
      <path d="M-20 378 C 108 328, 188 408, 278 364 S 438 298, 540 348"/>
    </g>
    <g stroke="rgba(255,255,255,.07)" stroke-width="1">
      <path d="M-20 250 C 80 210, 160 280, 250 240 S 410 180, 540 230"/>
      <path d="M-20 200 C 70 170, 150 230, 240 196 S 400 144, 540 190"/>
    </g>
    <g stroke="rgba(255,255,255,.13)" stroke-width="1">
      <line x1="64" y1="84" x2="64" y2="392"/>
      <line x1="96" y1="112" x2="96" y2="392"/>
    </g>
    <circle cx="352" cy="132" r="46" stroke="rgba(255,255,255,.14)" stroke-width="1"/>
    <circle cx="352" cy="132" r="30" stroke="rgba(196,139,133,.55)" stroke-width="1"/>
    <path d="M-20 304 C 90 254, 170 334, 260 290 S 420 224, 540 274" stroke="rgba(196,139,133,.62)" stroke-width="1.6"/>
    <g stroke="rgba(255,255,255,.16)" stroke-width="1">
      <rect x="232" y="212" width="76" height="46"/>
      <rect x="248" y="190" width="44" height="22"/>
      <line x1="232" y1="236" x2="308" y2="236"/>
      <line x1="270" y1="190" x2="270" y2="258"/>
    </g>
    <g fill="rgba(255,255,255,.22)">
      <circle cx="64" cy="300" r="2.4"/><circle cx="96" cy="326" r="2.4"/><circle cx="44" cy="352" r="2.4"/>
    </g>
  </svg>`;

  function renderLogin() {
    let rem = {};
    try { rem = JSON.parse(localStorage.getItem(LS_REM) || '{}'); } catch (e) {}
    const chips = DEMO_ACCOUNTS.map(a => `<span class="chip" data-act="fill-demo" data-acc="${esc(a.acc)}" title="账号 ${esc(a.acc)}">${esc(roleLabel(a.role))} · ${esc(a.name)}</span>`).join('');
    $('#app').innerHTML = `<div class="login-page">
      <aside class="login-brand">
        <div class="lb-top">
          <span class="lb-mark">营</span>
          <div><div class="lb-name">智营云</div><div class="lb-en">ZHIYING CLOUD</div></div>
        </div>
        <div class="lb-mid">
          <div class="lb-kicker">设计院项目经营管理系统</div>
          <h1 class="lb-title">让经营看得清<br>让产值算得准</h1>
          <div class="lb-rule"></div>
          <p class="lb-desc">合同 · 请款 · 回款 · 产值 · 排期 · 评审<br>一套系统，贯通设计院经营全流程。</p>
        </div>
        <div class="lb-art">${LOGIN_ILLUS}</div>
        <div class="lb-foot"><span>ZHIYING CLOUD</span><span>V2.1 · 2026</span></div>
      </aside>
      <main class="login-main">
        <div class="login-mb"><span class="lb-mark">营</span><b>智营云</b><em>ZHIYING CLOUD</em></div>
        <div class="login-form">
          <div class="lf-head"><h2>欢迎登录</h2><span class="lf-en">SIGN IN</span></div>
          <p class="lf-desc">请使用您的账号登录，开启经营管理工作台。</p>
          <div class="lg-group">
            <label class="lg-label" for="loginAcc">账号</label>
            <div class="lg-field"><span class="lg-ico">${ICON.user}</span><input id="loginAcc" placeholder="请输入账号" value="${esc(rem.account || '')}" autocomplete="username"></div>
          </div>
          <div class="lg-group">
            <label class="lg-label" for="loginPwd">密码</label>
            <div class="lg-field"><span class="lg-ico">${ICON.lock}</span><input id="loginPwd" type="password" placeholder="请输入密码" value="${esc(rem.password || '')}" autocomplete="current-password"></div>
          </div>
          <div class="lg-row"><label class="chk"><input type="checkbox" id="loginRem" ${rem.account ? 'checked' : ''}> 记住密码</label><a class="lg-forgot" data-act="forgot">忘记密码？</a></div>
          <div class="lg-err" id="loginErr"></div>
          <button class="btn btn-primary btn-block lg-btn" data-act="do-login">登 录</button>
          <div class="demo-box">
            <div class="demo-cap">演示账号（点击自动填充，密码均为 123456）</div>
            <div class="demo-chips">${chips}</div>
          </div>
        </div>
        <div class="login-copy">Copyright © 2026 智营云 · 设计院项目经营管理系统</div>
      </main>
    </div>`;
    const pwd = $('#loginPwd');
    if (pwd) pwd.addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
    const acc = $('#loginAcc');
    if (acc) acc.addEventListener('keydown', e => { if (e.key === 'Enter' && pwd) pwd.focus(); });
  }

  function doLogin() {
    const acc = ($('#loginAcc').value || '').trim(), pwd = ($('#loginPwd').value || '').trim();
    const err = $('#loginErr');
    if (!acc || !pwd) { err.textContent = '请输入账号和密码'; return; }
    const u = db.users.filter(x => x.account === acc)[0];
    if (!u || u.password !== pwd) { err.textContent = '账号或密码不正确'; return; }
    if (u.disabled) { err.textContent = '账号已停用，请联系行政总监'; return; }
    user = { account: u.account, role: u.role, personId: u.personId };
    me = person(u.personId);
    /* 换账号登录：清空上一位用户遗留的页面选择 / 筛选状态，避免串项目 */
    ui.payPid = ''; ui.payReqId = ''; ui.filters = {}; ui.schPage = 1; ui.staffPage = 1; ui.ckPieMode = 'received';
    try { sessionStorage.setItem(SS_USER, JSON.stringify(user)); } catch (e) {}
    try {
      if ($('#loginRem').checked) localStorage.setItem(LS_REM, JSON.stringify({ account: acc, password: pwd }));
      else localStorage.removeItem(LS_REM);
    } catch (e) {}
    nav('dashboard');
  }
  function doLogout() {
    user = null; me = null;
    ui.payPid = ''; ui.payReqId = ''; ui.filters = {}; ui.schPage = 1; ui.staffPage = 1; ui.ckPieMode = 'received';
    try { sessionStorage.removeItem(SS_USER); } catch (e) {}
    const mr = $('#modal-root'); if (mr) mr.innerHTML = '';
    const tr = $('#toast-root'); if (tr) tr.innerHTML = '';
    location.hash = '#/login';
    render();
  }

  /* ============================ 路由与外壳 ============================ */
  function parseHash() { return (location.hash || '').replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean); }
  function hashQuery() {
    const raw = (location.hash || '').replace(/^#\/?/, ''); const i = raw.indexOf('?'); const o = {};
    if (i < 0) return o;
    raw.slice(i + 1).split('&').forEach(kv => { const p = kv.split('='); if (p[0]) o[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); });
    return o;
  }
  function nav(p) {
    const h = '#/' + p;
    if (location.hash === h) render(); else location.hash = h;
  }

  const MENU = [
    { key: 'dashboard', label: '首页', icon: 'home' },
    { group: '项目管理', items: [{ key: 'projects', label: '项目列表', icon: 'folder' }, { key: 'new-project', label: '新建 / 分配项目', icon: 'plus' }] },
    { group: '合同与资金', items: [{ key: 'contracts', label: '合同台账', icon: 'file' }, { key: 'payments', label: '请款计划', icon: 'list' }, { key: 'receipts', label: '回款管理', icon: 'yuan' }, { key: 'output', label: '产值核算', icon: 'chart' }] },
    { group: '计划与评审', items: [{ key: 'schedule', label: '排期计划', icon: 'calendar' }, { key: 'reviews', label: '评审记录', icon: 'check' }, { key: 'archive', label: '项目归档', icon: 'file' }] },
    { group: '人员与组织', items: [{ key: 'staff', label: '人员管理', icon: 'user' }] },
    { key: 'todos', label: '待办提醒', icon: 'bell' },
    { group: '系统', items: [{ key: 'settings', label: '基础设置', icon: 'gear' }] }
  ];

  function menuItem(it, active, todoN) {
    return `<a class="menu-item${active === it.key ? ' on' : ''}" href="#/${it.key}" title="${esc(it.label)}">
      <span class="mi-ico">${ICON[it.icon]}</span><span class="mi-txt">${esc(it.label)}</span>
      ${it.key === 'todos' && todoN ? `<span class="mi-badge">${todoN}</span>` : ''}
    </a>`;
  }
  function buildMenu(active, todoN) {
    let h = '';
    MENU.forEach(m => {
      if (m.items) {
        const its = m.items.filter(it => canSee(it.key));
        if (!its.length) return;
        h += `<div class="menu-group">${esc(m.group)}</div>`;
        its.forEach(it => { h += menuItem(it, active, todoN); });
      } else if (canSee(m.key)) {
        h += menuItem(m, active, todoN);
      }
    });
    return h;
  }
  function shell(active, title, content) {
    const todoN = todosFor(user).length;
    const dm = dept(me.dept);
    const dname = dm ? dm.name : '';
    return `<div class="app${ui.narrow ? ' narrow' : ''}">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">营</span><div class="brand-text"><b>智营云</b><small>设计院项目经营管理系统</small></div></div>
        <nav class="menu">${buildMenu(active, todoN)}</nav>
        <div class="side-foot">V2.1 · 演示环境</div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="icon-btn" data-act="toggle-side" title="收起 / 展开菜单">${ICON.menu}</button>
          <div class="crumb">${esc(title)}</div>
          <div class="top-right">
            <a class="btn ${todoN ? 'btn-soft' : 'btn-line'}" href="#/todos" title="待办提醒">${todoN ? todoN + ' 条待办' : '无待办'}</a>
            <button class="btn btn-line" data-act="logout">退出</button>
            <div class="user-chip"><span class="avatar">${esc((me.name || '?').slice(0, 1))}</span><div class="uc-txt"><b>${esc(me.name)}</b><small>${esc(roleLabel(user.role))} · ${esc(dname)}</small></div></div>
          </div>
        </header>
        <main class="content">${content}</main>
      </div>
    </div>`;
  }

  function render() {
    const parts = parseHash();
    if (!user) { renderLogin(); return; }
    if (!parts.length || parts[0] === 'login') { nav('dashboard'); return; }
    const m = parts[0];
    const q = hashQuery();
    /* 待办深链：请款计划页携带 pid / req 参数，跳转后自动选中项目与请款单 */
    if (m === 'payments') {
      if (q.req) { const rq = findPayRequest(q.req); if (rq) { ui.payPid = rq.pid; ui.payReqId = rq.id; } }
      else if (q.pid) { ui.payPid = q.pid; ui.payReqId = ''; }
    }
    if (m === 'project') {
      if (!canSee('projects')) { nav('dashboard'); return; }
      renderProject(parts[1], parts[2] || 'contract');
      return;
    }
    if (!canSee(m)) {
      const fb = user.role === '施工图部' ? 'schedule' : 'dashboard';
      if (m !== 'dashboard') { toast('当前角色无权访问该页面', 'warn'); nav(fb); return; }
    }
    let title = '', html = '';
    switch (m) {
      case 'dashboard': title = user.role === '院长' ? '经营驾驶舱' : (user.role === '行政总监' ? '人员概况' : '首页'); html = pageDashboard(); break;
      case 'projects': title = '项目列表'; html = pageProjects(); break;
      case 'new-project': title = '新建 / 分配项目'; html = pageNewProject(); break;
      case 'contracts': title = '合同台账'; html = pageContracts(); break;
      case 'payments': title = '请款计划'; html = pagePayments(); break;
      case 'receipts': title = '回款管理'; html = pageReceipts(); break;
      case 'output': title = '产值核算'; html = pageOutput(); break;
      case 'schedule': title = '排期计划'; html = pageSchedule(); break;
      case 'reviews': title = '评审记录'; html = pageReviews(); break;
      case 'archive': title = '项目归档'; html = pageArchive(); break;
      case 'staff': title = '人员管理'; html = pageStaff(); break;
      case 'todos': title = '待办提醒'; html = pageTodos(); break;
      case 'settings': title = '基础设置'; html = pageSettings(); break;
      default: nav('dashboard'); return;
    }
    $('#app').innerHTML = shell(m, title, html);
    if (m === 'new-project') bindNewProject();
    if (m === 'payments') bindPayOps();
    if (m === 'schedule') schGanttInit();
  }

  /* ============================ 首页 ============================ */
  function dotColor(st) {
    switch (st) {
      case '方案设计': return '#a9544e'; case '施工图设计': return '#5f666d'; case '后期服务': return '#b08a5e';
      case '已完结': return '#9aa1a8'; case '暂停': return '#d6d1cb'; default: return '#c7a9a4';
    }
  }

  /* ============================ 院长 / 总裁办 · 经营驾驶舱 ============================ */
  function ckWan(n) { return (Math.round(num(n) / 1000) / 10).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function ckFmt(v) {
    const n = Math.round(v * 10) / 10;
    return n.toLocaleString('zh-CN', { minimumFractionDigits: Math.abs(n - Math.round(n)) < 1e-9 ? 0 : 1, maximumFractionDigits: 1 });
  }
  function ckNiceMax(v) {
    if (v <= 0) return 10;
    const p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), n = v / p;
    const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (let i = 0; i < steps.length; i++) if (n <= steps[i] + 1e-9) return steps[i] * p;
    return 10 * p;
  }
  function ckKpi(label, numTxt, unit, sub, pct, ico, tone) {
    return `<div class="ck-kpi${tone ? ' kpi-' + tone : ''}">
      <div class="ck-kpi-head"><span>${esc(label)}</span><i class="ck-kpi-ico">${ICON[ico]}</i></div>
      <div class="ck-kpi-num">${esc(numTxt)}<em>${esc(unit)}</em></div>
      <div class="ck-kpi-sub">${sub}</div>
      ${pct == null ? '' : `<div class="ck-kpi-bar"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`}
    </div>`;
  }
  /* 大号分组柱状图：各部门合同额 / 回款额（单位：万元） */
  function ckBarSvg(rows) {
    const W = 820, H = 400, L = 66, R = 20, T = 52, B = 86;
    const ph = H - T - B, pw = W - L - R, step = pw / Math.max(1, rows.length);
    let maxV = 0;
    rows.forEach(r => { maxV = Math.max(maxV, r.contract / 10000, r.received / 10000); });
    maxV = ckNiceMax(maxV);
    let gs = '';
    for (let k = 0; k <= 4; k++) {
      const y = T + ph - ph * k / 4;
      gs += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" stroke="${k === 0 ? '#cfd4d8' : '#eceef0'}" stroke-width="1"/>`;
      gs += `<text x="${L - 12}" y="${y + 5}" text-anchor="end" class="ck-ax">${ckFmt(maxV * k / 4)}</text>`;
    }
    gs += `<text x="${L - 12}" y="${T - 24}" text-anchor="end" class="ck-ax">万元</text>`;
    let bars = '';
    rows.forEach((r, i) => {
      const cx = L + step * i + step / 2;
      const bw = Math.min(64, step * 0.24), gap = 14;
      const cv = r.contract / 10000, rv = r.received / 10000;
      const ch = ph * cv / maxV, rh = ph * rv / maxV;
      const xC = cx - gap / 2 - bw, xR = cx + gap / 2;
      bars += `<rect x="${xC.toFixed(1)}" y="${(T + ph - ch).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, ch).toFixed(1)}" rx="3" fill="#5c666f"/>`;
      bars += `<rect x="${xR.toFixed(1)}" y="${(T + ph - rh).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, rh).toFixed(1)}" rx="3" fill="#a9544e"/>`;
      bars += `<text x="${(xC + bw / 2).toFixed(1)}" y="${(T + ph - ch - 11).toFixed(1)}" text-anchor="middle" class="ck-bv">${(Math.round(cv * 10) / 10).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</text>`;
      bars += `<text x="${(xR + bw / 2).toFixed(1)}" y="${(T + ph - rh - 11).toFixed(1)}" text-anchor="middle" class="ck-bv ck-bv-red">${(Math.round(rv * 10) / 10).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</text>`;
      bars += `<text x="${cx.toFixed(1)}" y="${H - B + 36}" text-anchor="middle" class="ck-bx">${esc(r.name)}</text>`;
      bars += `<text x="${cx.toFixed(1)}" y="${H - B + 60}" text-anchor="middle" class="ck-bsub">回款率 ${(r.rate * 100).toFixed(1)}%</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" class="ck-barsvg" role="img" aria-label="各部门合同额与回款额柱状图">${gs}${bars}</svg>`;
  }
  /* 大号环形饼图 */
  function ckDonutSvg(items, centerTxt, centerCap) {
    const R = 116, CX = 170, CY = 170, C = 2 * Math.PI * R;
    const total = items.reduce((s, i) => s + num(i.value), 0);
    let off = 0, segs = '';
    if (total > 0) {
      items.forEach(i => {
        const len = C * num(i.value) / total;
        if (len <= 0) return;
        segs += `<circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="${i.color}" stroke-width="56" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 ${CX} ${CY})"/>`;
        off += len;
      });
    }
    return `<svg viewBox="0 0 340 340" class="ck-donut" role="img" aria-label="${esc(centerCap)}">
      <circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="#eef0f1" stroke-width="56"/>
      ${segs}
      <text x="${CX}" y="${CY - 2}" text-anchor="middle" class="ck-donut-num">${esc(centerTxt)}</text>
      <text x="${CX}" y="${CY + 28}" text-anchor="middle" class="ck-donut-cap">${esc(centerCap)}</text>
    </svg>`;
  }

  function deanCockpit() {
    ensurePayExtras();
    const ps = db.projects;
    const s = summarize(ps);
    const todoList = todosFor(user);
    const rate = s.contract ? s.received / s.contract * 100 : 0;
    const netRate = s.received ? s.net / s.received * 100 : 0;
    const amendSum = db.amendments.reduce((a, x) => a + num(x.amount), 0);

    /* 各部门合同 / 回款 */
    const deptRows = ['d1', 'd2', 'd3'].map(did => {
      let ct = 0, rc = 0;
      ps.forEach(p => { if (p.dept === did) { ct += contractTotal(p.id); rc += receivedSum(p.id); } });
      return { id: did, name: dept(did).name, contract: ct, received: rc, rate: ct ? rc / ct : 0, color: did === 'd1' ? '#a9544e' : (did === 'd2' ? '#56645a' : '#b08a5e') };
    });

    /* 评审 / 排名 */
    const rds = deptReviewStats();
    const bench = reviewBenchList(rds.institute);
    const selfRow = bench.filter(x => x.self)[0] || null;
    const instScore = rds.institute;
    const selfIdx = selfRow ? bench.indexOf(selfRow) : -1;
    const aboveRow = selfIdx > 0 ? bench[selfIdx - 1] : null;
    const belowRow = selfIdx >= 0 && selfIdx < bench.length - 1 ? bench[selfIdx + 1] : null;
    const rankSub = selfRow
      ? `全国院第 <b>${selfRow.rank} / ${bench.length} 名</b>` + (aboveRow ? `<br>较${esc(aboveRow.name)}低 ${rvRound(aboveRow.score - instScore).toFixed(1)} 分` : ' · 位列第一')
      : '暂无完整评审项目';
    /* 请款节点 */
    let planSum = 0, paidSum = 0, odCnt = 0, odSum = 0, nodeCnt = 0;
    db.paymentNodes.forEach(n => {
      nodeCnt++; planSum += num(n.amount);
      if (n.status !== '未请') paidSum += num(n.amount);
      if (isPayOverdue(n)) { odCnt++; odSum += num(n.amount); }
    });
    const unpaid = Math.max(0, planSum - paidSum);
    const payPct = planSum ? paidSum / planSum * 100 : 0;
    const myApprove = (db.payRequests || []).filter(r => r.status === '进行中' && (r.currentNode === 3 || r.currentNode === 4));

    /* 评审环节进度 */
    const stageKeys = rvStages(), stageDone = {}, totalSlots = ps.length * stageKeys.length;
    stageKeys.forEach(st => { stageDone[st] = 0; });
    let doneProj = 0, completeSlots = 0, rectN = 0, pendRev = 0;
    ps.forEach(p => {
      const rv = projectReview(p.id);
      if (rv.complete) doneProj++;
      stageKeys.forEach(st => {
        const x = rv.stages[st];
        if (x.complete) { stageDone[st]++; completeSlots++; }
        else if (x.status === '待整改') rectN++;
        else if (x.status === '待复审' || x.status === '评分中') pendRev++;
      });
    });

    /* 饼图：按合同额 / 回款额切换 */
    const pieMode = ui.ckPieMode === 'contract' ? 'contract' : 'received';
    const pieTotal = pieMode === 'contract' ? s.contract : s.received;
    const pieItems = deptRows.map(d => ({ label: d.name, value: pieMode === 'contract' ? d.contract : d.received, color: d.color }));
    const pieLegend = deptRows.map(d => {
      const v = pieMode === 'contract' ? d.contract : d.received;
      const pct = pieTotal ? v / pieTotal * 100 : 0;
      return `<div class="ck-lg-row"><i style="background:${d.color}"></i><div class="ck-lg-txt"><span class="ck-lg-name">${esc(d.name)}</span><div class="ck-lg-val">${ckWan(v)}<small>万元</small><em>${pct.toFixed(1)}%</em></div></div></div>`;
    }).join('');

    /* KPI */
    const kpis = [
      ckKpi('项目总额', ckWan(s.contract), '万元', `${ps.length} 个项目 · 补充协议 +${ckWan(amendSum)} 万元`, null, 'file', 'slate'),
      ckKpi('累计回款', ckWan(s.received), '万元', `回款率 <b>${rate.toFixed(1)}%</b> · 到账 ${db.receipts.length} 笔`, rate, 'yuan', 'red'),
      ckKpi('净资产', ckWan(s.net), '万元', `净产值率 <b>${netRate.toFixed(1)}%</b><br>扣税费及管理费后`, netRate, 'chart', 'sage'),
      ckKpi('本院院内评分', instScore != null ? rvFmt(instScore) : '—', '分', rankSub, instScore, 'check', 'gold')
    ].join('');

    /* 三个设计部门评分（展示分互不相同：0.5 取整 + 同分进位；本院均分仍按原始均分） */
    const deptTiles = rds.depts.slice().sort((a, b) => (a.rank || 9) - (b.rank || 9)).map(d => {
      const lvl = rvLevel(d.disp);
      const weakName = d.weak ? d.weak.st.replace('评审', '') : '';
      const tieTip = d.tieMates ? ` title="原始均分 ${rvFmt(d.avg)}（与${d.tieMates.join('、')}同分）；展示分 ${rvFmt(d.disp)}：均分向下取 0.5 的倍数，同分时名次靠前者进一位取整、其余按 0.5 让位，确保分数互不相同"` : '';
      return `<div class="ck-dept-tile${d.rank === 1 ? ' first' : ''}">
        <div class="ck-dept-top"><span class="ck-rank-badge r${d.rank || 0}"${tieTip}>${d.rank || '—'}</span><b>${esc(d.name)}</b></div>
        <div class="ck-dept-score">${d.disp != null ? rvFmt(d.disp) : '—'}<small>分</small></div>
        <div class="ck-dept-track"><i style="width:${d.disp != null ? Math.max(0, Math.min(100, d.disp)) : 0}%"></i></div>
        <div class="ck-dept-sub">${d.n}/${d.total} 个项目${d.disp != null ? ` · <span class="badge b-${lvl.c}">${lvl.t}</span>` : ''}</div>
        ${d.weak ? `<div class="ck-dept-weak" title="最弱环节：${esc(d.weak.st)} ${rvFmt(d.weak.v)} 分">最弱 ${esc(weakName)} ${rvFmt(d.weak.v)}</div>` : ''}
      </div>`;
    }).join('');

    /* 全国院对标 */
    const brow = bench.map(r => `<div class="ck-brow${r.self ? ' self' : ''}">
        <span class="ck-bno${r.rank <= 3 ? ' n' + r.rank : ''}">${r.rank}</span>
        <span class="ck-bname">${esc(r.name)}</span>
        <div class="ck-btrack"><i style="width:${Math.max(0, Math.min(100, r.score))}%"></i></div>
        <b class="ck-bscore">${rvFmt(r.score)}</b>
      </div>`).join('');
    const benchNote = selfRow
      ? `本院 <b>${rvFmt(instScore)}</b> 分，${bench.length} 院中列第 <b>${selfRow.rank}</b> 名` + (aboveRow ? `，较${esc(aboveRow.name)}低 ${rvRound(aboveRow.score - instScore).toFixed(1)} 分` : '') + (belowRow ? `，较${esc(belowRow.name)}高 ${rvRound(instScore - belowRow.score).toFixed(1)} 分` : '') + '。'
      : '本院暂无完成全流程评审的项目，暂不参与排名。';

    return `<div class="ck-wrap">
      <div class="ck-head">
        <div>
          <div class="ck-kicker">ZHIYING COCKPIT</div>
          <h1 class="ck-h1">经营驾驶舱</h1>
          <div class="ck-sub">院长 / 总裁办 · 全院口径 · 项目总额 / 回款 / 净资产 / 评审 / 请款 · 数据截至 ${today()}</div>
        </div>
        <div class="ck-head-side">
          <span class="ck-pill"><i></i>${esc(me.name)} · ${esc(roleLabel(user.role))}</span>
          <a class="ck-todo-link" href="#/todos">待办提醒 <b>${todoList.length}</b> 条 →</a>
        </div>
      </div>

      <div class="ck-kpis">${kpis}</div>

      <div class="ck-charts">
        <div class="ck-card">
          <div class="ck-card-head">
            <div><div class="ck-card-title">各部门合同额 / 回款额</div><div class="ck-card-sub">设计一部 / 二部 / 三部 · 单位：万元</div></div>
            <div class="ck-legend"><span><i style="background:#5c666f"></i>合同额</span><span><i style="background:#a9544e"></i>回款额</span></div>
          </div>
          ${ckBarSvg(deptRows)}
        </div>
        <div class="ck-card">
          <div class="ck-card-head">
            <div><div class="ck-card-title">${pieMode === 'contract' ? '合同额部门构成' : '回款额部门构成'}</div><div class="ck-card-sub">按方案部门归属 · 单位：万元</div></div>
            <div class="ck-tabs">
              <button type="button" class="ck-tab${pieMode === 'contract' ? ' on' : ''}" data-act="ck-pie" data-mode="contract">合同额</button>
              <button type="button" class="ck-tab${pieMode === 'received' ? ' on' : ''}" data-act="ck-pie" data-mode="received">回款额</button>
            </div>
          </div>
          <div class="ck-pie-body">
            ${ckDonutSvg(pieItems, ckWan(pieTotal), pieMode === 'contract' ? '合同总额（万元）' : '累计回款（万元）')}
            <div class="ck-pie-legend">${pieLegend}</div>
          </div>
        </div>
      </div>

      <div class="ck-row2">
        <div class="ck-card">
          <div class="ck-card-head">
            <div><div class="ck-card-title">三个设计部门院内评分</div><div class="ck-card-sub">部门内已完成评审项目均值 · 本院取三部门均值 ${instScore != null ? rvFmt(instScore) : '—'} 分</div></div>
            <a class="link" href="#/reviews">评审记录 →</a>
          </div>
          <div class="ck-dept-grid">${deptTiles}</div>
          <div class="ck-bench-note">评级：≥90 卓越 · ≥85 优秀 · ≥80 良好 · ≥70 合格 · 低于 70 待改进<br>分数互不相同：部门均分向下取 0.5 的倍数（如 82.9 → 82.5）；同分时名次靠前者进一位取整（如 87.0、87.0 → 88、87），其余按 0.5 让位；同分先后依次比 已完成评审项目数 → 最弱环节得分 → 部门序号。本院均分按原始均分计算。</div>
        </div>
        <div class="ck-card">
          <div class="ck-card-head">
            <div><div class="ck-card-title">全国院对标排名</div><div class="ck-card-sub">年度院内评分 · 本院与南京 / 重庆 / 上海 / 广州院横向对比</div></div>
            <a class="link" href="#/reviews">对标明细 →</a>
          </div>
          <div class="ck-bench-hero">
            <div class="ck-bench-hero-item"><span>本院院内评分</span><b>${instScore != null ? rvFmt(instScore) : '—'}<em>分</em></b></div>
            <div class="ck-bench-hero-item rank"><span>全国排名</span><b>${selfRow ? '第 ' + selfRow.rank : '—'}<em>${selfRow ? '/ ' + bench.length + ' 名' : ''}</em></b></div>
          </div>
          <div class="ck-bench-list">${brow}</div>
          <div class="ck-bench-note" style="margin-top:auto">${benchNote}</div>
        </div>
      </div>

      <div class="ck-card">
        <div class="ck-card-head">
          <div><div class="ck-card-title">评审与请款</div><div class="ck-card-sub">执行进度 · 请款按节点计划金额口径</div></div>
          <div class="ck-head-links"><a class="link" href="#/payments">请款计划 →</a><a class="link" href="#/reviews">评审记录 →</a></div>
        </div>
        <div class="ck-ops-grid">
          <div class="ck-ops-col">
            <div class="ck-ops-title">请款执行<span>共 ${nodeCnt} 期节点</span></div>
            <div class="ck-metrics">
              <div class="ck-m"><span>计划请款总额</span><b>${ckWan(planSum)}<small>万元</small></b></div>
              <div class="ck-m"><span>已请款（含开票 / 回款）</span><b>${ckWan(paidSum)}<small>万元</small></b></div>
              <div class="ck-m"><span>尚未请款</span><b>${ckWan(unpaid)}<small>万元</small></b></div>
              <div class="ck-m${odCnt ? ' warn' : ''}"><span>逾期未请</span><b>${odCnt}<small>期</small></b><em>涉及金额 ${ckWan(odSum)} 万元</em></div>
            </div>
            <div class="ck-sbar"><i style="width:${payPct.toFixed(1)}%"></i></div>
            <div class="ck-sbar-cap"><span>已请款 ${payPct.toFixed(1)}%</span><span>未请款 ${(100 - payPct).toFixed(1)}%</span></div>
            <div class="ck-note">${myApprove.length ? `<a class="link" href="#/payments">待总裁办审批 / 开票 <b>${myApprove.length}</b> 笔 →</a>` : '当前无待总裁办审批 / 开票的请款单'}</div>
          </div>
          <div class="ck-ops-col">
            <div class="ck-ops-title">评审执行<span>${doneProj} / ${ps.length} 个项目完成全流程</span></div>
            <div class="ck-stage-list">
              ${stageKeys.map(st => `<div class="ck-stage"><span>${esc(st)}</span><div class="ck-stage-track"><i style="width:${ps.length ? stageDone[st] / ps.length * 100 : 0}%"></i></div><b>${stageDone[st]} / ${ps.length}</b></div>`).join('')}
            </div>
            <div class="ck-metrics ck-metrics-3">
              <div class="ck-m"><span>环节完成</span><b>${completeSlots}<small>/ ${totalSlots}</small></b></div>
              <div class="ck-m${rectN ? ' warn' : ''}"><span>待整改</span><b>${rectN}<small>项</small></b></div>
              <div class="ck-m"><span>待复审 / 评分中</span><b>${pendRev}<small>项</small></b></div>
            </div>
          </div>
        </div>
      </div>

      <div class="ck-foot">口径说明：项目总额 = 主合同金额 + 补充协议；累计回款 = 已登记到账金额（含税）；净资产（系统原「净产值（扣除后）」口径）= 累计回款 − 增值税及附加 − 资质费 − 院管理费 − 部门经费 − 残保金 / 工会 − 坏账准备（按当前费率测算，不扣企业所得税）；院内评分 = 定向评审 20% + 深化交接评审 30% + 施工图审查 20% + 甲方评审 30%，四环节全部完成（含整改复审通过）方生成；部门评分取部门内已完成项目均值，本院取三部门均值。</div>
    </div>`;
  }

  /* ============================ 行政总监 · 人员概况 / 人员管理 ============================ */
  const STAFF_DEPTS = [['d1', '设计一部'], ['d2', '设计二部'], ['d3', '设计三部'], ['d4', '施工图部'], ['d6', '商务部'], ['d7', '运营部'], ['d8', '行政部']];
  const STAFF_ROLES = ['项目经理', '商务部主管', '设计总监', '主管', '副主管', '施工图部', '财务', '行政总监'];

  function staffDeptName(id) { const d = db.depts.filter(x => x.id === id)[0]; return d ? d.name : id; }
  function staffDeptOpts(selected) { return STAFF_DEPTS.map(x => `<option value="${x[0]}"${x[0] === selected ? ' selected' : ''}>${x[1]}</option>`).join(''); }
  function staffGroupOpts(selected) { return ['g1', 'g2', 'g3'].map(gid => `<option value="${gid}"${gid === selected ? ' selected' : ''}>${esc(staffGroupName(gid))}</option>`).join(''); }
  function suggestStaffRole(title) {
    const t = String(title || '');
    if (/设计总监/.test(t)) return '设计总监';
    if (/副主管/.test(t)) return '副主管';
    if (/主管/.test(t)) return '主管';
    if (/施工图/.test(t)) return '施工图部';
    if (/商务/.test(t)) return '商务部主管';
    if (/财务/.test(t)) return '财务';
    if (/行政/.test(t)) return '行政总监';
    if (/项目经理/.test(t)) return '项目经理';
    return '';
  }
  function staffStatsHtml() {
    const active = db.staff.filter(staffActive);
    const inQuota = db.staff.filter(staffInQuota).length;
    const trial = active.filter(s => s.status === '试用').length;
    const d1 = rosterDeptCount('d1'), d2 = rosterDeptCount('d2'), d3 = rosterDeptCount('d3');
    const g1 = rosterGroupCount('g1'), g2 = rosterGroupCount('g2'), g3 = rosterGroupCount('g3');
    const users = db.users || []; const disabled = users.filter(u => u.disabled).length;
    return `<div class="stats">
      ${statCard('在职员工', `${active.length} 人`, `在编 ${inQuota} 人 · 试用 ${trial} 人 · 院长不占编制`, 'blue', 'user')}
      ${statCard('设计部门', `${d1 + d2 + d3} 人`, `一部 ${d1} · 二部 ${d2} · 三部 ${d3}`, 'violet', 'folder')}
      ${statCard('施工图部', `${g1 + g2 + g3} 人`, `一组 ${g1} · 二组 ${g2} · 三组 ${g3}`, 'green', 'check')}
      ${statCard('系统账号', `${users.length} 个`, `启用 ${users.length - disabled} · 停用 ${disabled}`, 'amber', 'lock')}
    </div>`;
  }
  function linkageCard() {
    ensureOutput();
    const cfg = outCfg(), units = outputUnits(yearNow());
    const rows = units.map(u => `<tr>
      <td><b style="font-weight:500">${esc(u.name)}</b>${u.type === 'drawing' ? ' <span class="badge b-violet">附属</span>' : ''}<div class="td-sub">${u.type === 'drawing' ? '施工图组 · 独立核算' : '方案组'}</div></td>
      <td class="num"><b>${u.headcount}</b> 人</td>
      <td class="num">${money(u.target)}</td>
      <td><span class="badge b-${u.bonus.cls}">${esc(u.bonus.tier)}</span>${u.bonus.coeff ? ` <span class="td-sub" style="margin:0">×${u.bonus.coeff.toFixed(1)}</span>` : ''}</td>
      <td class="num"><b>${u.bonusTotal > 0 ? money(u.bonusTotal) : '—'}</b>${u.bonusTotal > 0 ? `<div class="td-sub">月薪 ${money(u.salary)} × ${u.bonus.coeff.toFixed(1)}</div>` : ''}</td>
    </tr>`).join('');
    return `<div class="card" style="margin-bottom:16px">
      <div class="card-head"><div class="card-title">人数联动 · 产值目标与年终奖测算</div><span class="fb-count">按 ${yearNow()} 年度 · 仅展示人数 / 目标 / 年终奖测算</span></div>
      <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>核算单元</th><th class="num">在职人数</th><th class="num">产值目标</th><th>档位</th><th class="num">年终奖测算</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div></div>
      <div class="card-body"><div class="modal-note" style="padding-top:0">联动口径：人数 = 在职花名册（含试用）；产值目标 = 人数 × 人均回款目标 ${money(cfg.perCapitaTarget)}；年终奖 = 人数 × 人均月薪基数 × 整档系数（按当前达成率档位自动测算）。行政总监仅查看人数 / 目标 / 年终奖测算，<b>不展示回款、净产值与分配金额</b>。</div></div>
    </div>`;
  }
  function staffLogHtml(l) {
    const cls = l.type === '离职' ? 'red' : (l.type === '入职' ? 'green' : (l.type === '转岗' ? 'amber' : 'blue'));
    return `<div class="hr-log"><div class="hr-log-head"><span class="badge b-${cls}">${esc(l.type)}</span><b>${esc(l.name)}</b><span class="td-sub" style="margin:0">${esc(l.date)} · ${esc(l.by || '—')}</span></div><div class="hr-log-sub">${esc(l.detail)}</div></div>`;
  }
  function adminDashboard() {
    ensureStaff();
    const deptRows = ['d1', 'd2', 'd3', 'd4', 'd6', 'd7', 'd8'].map(did => {
      const n = rosterDeptCount(did);
      let extra = '';
      if (did === 'd4') extra = ['g1', 'g2', 'g3'].map(gid => `<div class="hr-dept-row sub"><span>${esc(staffGroupName(gid))}</span><div class="hr-bar"><i style="width:${Math.min(100, rosterGroupCount(gid) / 12 * 100)}%"></i></div><b>${rosterGroupCount(gid)} 人</b></div>`).join('');
      return `<div class="hr-dept-row"><span>${esc(dept(did).name)}</span><div class="hr-bar"><i style="width:${Math.min(100, n / 18 * 100)}%"></i></div><b>${n} 人</b></div>${extra}`;
    }).join('');
    const logs = staffLogsSorted().slice(0, 5).map(staffLogHtml).join('') || '<div class="empty">暂无记录</div>';
    return `<div class="banner info" style="margin-bottom:16px">行政总监 · 负责 <b>员工花名册、入转调离、部门 / 施工图小组归属、账号开通与停用</b>；维护人数联动产值目标与年终奖测算；<b>不接触合同 / 请款 / 回款等经营金额</b>。</div>
      ${staffStatsHtml()}
      <div class="grid-2" style="margin-bottom:16px">
        <div class="card"><div class="card-head"><div class="card-title">部门 / 施工图小组人数</div><a class="link" href="#/staff">人员管理 →</a></div>
          <div class="hr-dept-list">${deptRows}</div></div>
        <div class="card"><div class="card-head"><div class="card-title">最近异动</div><span class="fb-count">共 ${(db.staffLogs || []).length} 条</span></div>
          <div class="card-body" style="padding-top:8px">${logs}</div></div>
      </div>
      ${linkageCard()}`;
  }
  function pageStaff() {
    ensureStaff();
    const canEdit = canEditStaff();
    const dSel = fv('st_dept'), sSel = fv('st_status'), kw = (fv('st_kw') || '').trim();
    const list = db.staff.filter(s => {
      if (dSel && s.dept !== dSel) return false;
      if (sSel && s.status !== sSel) return false;
      if (kw && ((s.name || '') + (s.no || '') + (s.title || '')).indexOf(kw) < 0) return false;
      return true;
    }).sort((a, b) => (a.dept === b.dept ? ((a.group || '').localeCompare(b.group || '') || String(a.no).localeCompare(String(b.no))) : String(a.dept).localeCompare(String(b.dept))));
    const PAGE = 15, total = list.length, pages = Math.max(1, Math.ceil(total / PAGE));
    let page = Math.max(1, Math.min(pages, Number(ui.staffPage) || 1));
    ui.staffPage = page;
    const pageList = list.slice((page - 1) * PAGE, page * PAGE);
    const rows = pageList.map(s => {
      const acct = staffAccount(s);
      const sysRole = acct ? acct.role : (s.personId ? person(s.personId).role : '');
      let ops = '';
      if (canEdit) {
        ops += `<button class="btn-link" data-act="staff-edit" data-id="${s.id}">编辑</button>`;
        if (staffActive(s) && s.inQuota !== false) ops += ` <button class="btn-link" data-act="staff-transfer" data-id="${s.id}">转岗</button> <button class="btn-link" data-act="staff-leave" data-id="${s.id}">离职</button>`;
        if (acct && s.inQuota !== false && (staffActive(s) || !acct.disabled)) ops += acct.disabled ? ` <button class="btn-link" data-act="staff-acct-enable" data-id="${s.id}">启用账号</button>` : ` <button class="btn-link" data-act="staff-acct-disable" data-id="${s.id}">停用账号</button>`;
        else if (!acct && staffActive(s)) ops += ` <button class="btn-link" data-act="staff-acct-open" data-id="${s.id}">开通账号</button>`;
      }
      return `<tr${s.status === '离职' ? ' class="row-left"' : ''}>
        <td class="mono">${esc(s.no)}</td>
        <td><b style="font-weight:500">${esc(s.name)}</b>${s.inQuota === false ? ' <span class="badge b-grey">不占编制</span>' : ''}</td>
        <td class="nw">${esc(staffDeptName(s.dept))}</td>
        <td class="nw">${s.group ? esc(staffGroupName(s.group)) : '<span class="td-sub" style="margin:0">—</span>'}</td>
        <td class="nw">${esc(s.title)}</td>
        <td class="nw">${sysRole ? esc(sysRole) : '<span class="td-sub" style="margin:0">—</span>'}</td>
        <td class="nw">${esc(s.joinDate || '—')}</td>
        <td>${badge(s.status)}${s.status === '离职' && s.leaveDate ? `<div class="td-sub">${esc(s.leaveDate)}</div>` : ''}</td>
        <td class="nw">${acct ? `<span class="mono">${esc(acct.account)}</span><div class="td-sub">${acct.disabled ? '已停用' : '启用中'}</div>` : '<span class="td-sub" style="margin:0">未开通</span>'}</td>
        ${canEdit ? `<td class="ops">${ops}</td>` : ''}
      </tr>`;
    }).join('');
    const cols = canEdit ? 10 : 9;
    const deptOpts = [{ v: '', l: '全部部门' }].concat(STAFF_DEPTS.map(x => ({ v: x[0], l: x[1] }))).concat([{ v: 'd0', l: '院领导' }]);
    const stOpts = [{ v: '', l: '全部状态' }, { v: '在职', l: '在职' }, { v: '试用', l: '试用' }, { v: '离职', l: '离职' }];
    const logList = staffLogsSorted().slice(0, 20);
    const logsHtml = logList.map(staffLogHtml).join('') || '<div class="empty" style="padding:26px 0">暂无异动记录</div>';
    return `${staffStatsHtml()}
      ${linkageCard()}
      <div class="card filter-bar">
        <select data-filter="st_dept">${opts(deptOpts, dSel)}</select>
        <select data-filter="st_status">${opts(stOpts, sSel)}</select>
        <input type="text" data-filter="st_kw" placeholder="姓名 / 工号 / 岗位" value="${esc(kw)}">
        <button class="btn btn-primary" data-act="apply-filter">查询</button>
        <button class="btn btn-line" data-act="reset-filter">重置</button>
        <span class="spacer"></span><span class="fb-count">共 ${list.length} 人</span>
        ${canEdit ? '<button class="btn btn-primary" data-act="staff-new">+ 新增员工（入职）</button>' : ''}
      </div>
      <div class="card" style="margin-bottom:16px"><div class="card-head"><div class="card-title">员工花名册</div><span class="fb-count">${canEdit ? '行政总监维护 · 在职 ' + db.staff.filter(staffActive).length + ' 人（在编 ' + db.staff.filter(staffInQuota).length + ' 人）' : '只读视图 · 由行政总监维护'}</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl min-wide">
          <thead><tr><th>工号</th><th>姓名</th><th>部门</th><th>施工图小组</th><th>岗位</th><th>系统角色</th><th>入职日期</th><th>状态</th><th>系统账号</th>${canEdit ? '<th>操作</th>' : ''}</tr></thead>
          <tbody>${rows || `<tr><td colspan="${cols}"><div class="empty">没有符合条件的员工</div></td></tr>`}</tbody>
        </table></div>${pagerHtml(total, page, PAGE, 'staff-page')}</div></div>
      <div class="card"><div class="card-head"><div class="card-title">异动与账号记录</div><span class="fb-count">共 ${(db.staffLogs || []).length} 条 · 最近在前${(db.staffLogs || []).length > 20 ? '（显示最近 20 条）' : ''}</span></div>
        <div class="card-body" style="padding-top:8px">${logsHtml}</div></div>`;
  }
  function openStaffModal(s) {
    if (!canEditStaff()) { toast('仅行政总监可维护员工花名册', 'warn'); return; }
    const isNew = !s;
    const st = s || { name: '', dept: 'd1', group: '', title: '设计师', joinDate: today(), status: '在职' };
    openModal({
      title: isNew ? '新增员工（入职登记）' : '编辑员工信息',
      okText: isNew ? '保存并入职' : '保存',
      body: `<div class="form-grid two">
        ${fld('姓名 *', `<input id="stName" value="${esc(st.name)}" placeholder="请输入姓名">`)}
        ${fld('岗位 / 职称 *', `<input id="stTitle" value="${esc(st.title)}" placeholder="如 设计师 / 施工图设计师">`)}
        ${isNew ? fld('所属部门 *', `<select id="stDept">${staffDeptOpts(st.dept)}</select>`) : fld('所属部门', `<input value="${esc(staffDeptName(st.dept))}" readonly>`)}
        ${isNew ? fld('施工图小组（仅施工图部）', `<select id="stGroup">${staffGroupOpts(st.group || 'g1')}</select>`, '施工图部须归入一组 / 二组 / 三组，决定 40% 回款池归属') : fld('当前小组', `<input value="${esc(st.group ? staffGroupName(st.group) : '—')}" readonly>`, '部门 / 小组调整请用「转岗」')}
        ${fld('入职日期 *', `<input id="stJoin" type="date" value="${esc(st.joinDate || today())}">`)}
        ${isNew ? fld('用工状态', `<select id="stStatus"><option value="在职">在职</option><option value="试用">试用</option></select>`) : ''}
      </div>
      ${isNew ? '<div class="modal-note" style="padding-top:10px">保存后立即计入在职人数，并联动产值目标与年终奖测算（不按月折算）；设计一 / 二 / 三部与施工图组人数变化会即时重算。</div>' : '<div class="modal-note" style="padding-top:10px">调整部门、施工图小组或岗位请使用「转岗」，以记录异动并同步重算人数与目标。</div>'}`,
      onMount(root) {
        if (!isNew) return;
        const d = $('#stDept', root), g = $('#stGroup', root);
        function syncGroup() { const isD4 = d.value === 'd4'; g.disabled = !isD4; }
        d.addEventListener('change', syncGroup); syncGroup();
      },
      onSubmit(root) {
        if (!canEditStaff()) { toast('仅行政总监可维护员工花名册', 'warn'); return false; }
        const name = ($('#stName', root).value || '').trim(), title = ($('#stTitle', root).value || '').trim(), join = $('#stJoin', root).value;
        if (!name || !title || !join) { toast('请填写姓名、岗位与入职日期', 'warn'); return false; }
        if (isNew) {
          const deptId = $('#stDept', root).value, status = $('#stStatus', root).value;
          const group = deptId === 'd4' ? $('#stGroup', root).value : '';
          const maxNo = db.staff.reduce((m, x) => Math.max(m, Number(String(x.no).replace(/\D/g, '')) || 0), 0);
          db.staff.push({ id: 'st_' + Date.now(), no: 'YG-' + ('00' + (maxNo + 1)).slice(-3), name: name, dept: deptId, group: group, title: title, personId: '', joinDate: join, status: status, inQuota: true });
          syncRosterCounts();
          addStaffLog('入职', name, `入职 ${staffDeptName(deptId)}${group ? ' · ' + staffGroupName(group) : ''} · ${title}（${status}）`);
          saveDB(); render();
          toast(`已入职并计入人数：${staffDeptName(deptId)} 现 ${rosterDeptCount(deptId)} 人，产值目标与年终奖测算已联动更新`, 'ok');
        } else {
          s.name = name; s.title = title; s.joinDate = join;
          if (s.personId) { const pp = db.people.filter(p => p.id === s.personId)[0]; if (pp) { pp.name = name; pp.title = title; } }
          addStaffLog('信息修改', name, `更新员工信息：岗位 ${title}、入职日期 ${join}`);
          saveDB(); render(); toast('员工信息已更新', 'ok');
        }
        return true;
      }
    });
  }
  function openTransferModal(s) {
    if (!canEditStaff()) { toast('仅行政总监可维护员工花名册', 'warn'); return; }
    if (s.inQuota === false) { toast('院长不适用转岗操作', 'warn'); return; }
    if (!staffActive(s)) { toast('离职员工不可转岗', 'warn'); return; }
    const curDept = s.dept, curGroup = s.group || '';
    openModal({
      title: '转岗 / 调动 · ' + s.name, okText: '确认转岗',
      body: `<div class="banner info">当前：${esc(staffDeptName(curDept))}${curGroup ? ' · ' + esc(staffGroupName(curGroup)) : ''} · ${esc(s.title)}</div>
        <div class="form-grid two">
          ${fld('调入部门 *', `<select id="trDept">${staffDeptOpts(curDept)}</select>`)}
          ${fld('调入小组（仅施工图部）', `<select id="trGroup">${staffGroupOpts(curGroup || 'g1')}</select>`, '施工图部须归入一组 / 二组 / 三组')}
          ${fld('新岗位', `<input id="trTitle" value="${esc(s.title)}">`)}
          ${fld('生效日期', `<input id="trDate" type="date" value="${today()}">`)}
          ${fld('备注', `<input id="trNote" placeholder="选填，如 部门调整 / 新项目需要">`)}
        </div>
        <div class="modal-note" style="padding-top:10px">保存后立即按新归属重算人数：原部门 / 小组 −1、新部门 / 小组 +1；产值目标与年终奖测算同步联动（不按月折算）。系统账号与角色不变。</div>`,
      onMount(root) {
        const d = $('#trDept', root), g = $('#trGroup', root);
        function syncGroup() { const isD4 = d.value === 'd4'; g.disabled = !isD4; }
        d.addEventListener('change', syncGroup); syncGroup();
      },
      onSubmit(root) {
        if (!canEditStaff()) { toast('仅行政总监可维护员工花名册', 'warn'); return false; }
        const deptId = $('#trDept', root).value;
        const group = deptId === 'd4' ? $('#trGroup', root).value : '';
        const title = ($('#trTitle', root).value || '').trim() || s.title;
        const date = $('#trDate', root).value || today();
        const note = ($('#trNote', root).value || '').trim();
        if (deptId === curDept && group === curGroup && title === s.title) { toast('归属与岗位未发生变化', 'warn'); return false; }
        const oldTxt = staffDeptName(curDept) + (curGroup ? ' · ' + staffGroupName(curGroup) : '') + ' · ' + s.title;
        const newTxt = staffDeptName(deptId) + (group ? ' · ' + staffGroupName(group) : '') + ' · ' + title;
        s.dept = deptId; s.group = group; s.title = title;
        if (s.personId) { const pp = db.people.filter(p => p.id === s.personId)[0]; if (pp) { pp.dept = deptId; pp.title = title; } }
        syncRosterCounts();
        addStaffLog('转岗', s.name, `转岗：${oldTxt} → ${newTxt}（生效 ${date}${note ? ' · ' + note : ''}）`);
        saveDB(); render();
        toast(`已转岗至${staffDeptName(deptId)}，人数与产值目标已联动重算`, 'ok');
        return true;
      }
    });
  }
  function openLeaveModal(s) {
    if (!canEditStaff()) { toast('仅行政总监可维护员工花名册', 'warn'); return; }
    if (s.inQuota === false) { toast('院长不适用离职操作', 'warn'); return; }
    if (!staffActive(s)) { toast('该员工已是离职状态', 'warn'); return; }
    const acct = staffAccount(s);
    openModal({
      title: '办理离职 · ' + s.name, okText: '确认离职',
      body: `<div class="banner warn">离职后将：① 在职人数 −1，${esc(staffDeptName(s.dept))}${s.group ? ' · ' + esc(staffGroupName(s.group)) : ''} 的产值目标与年终奖测算同步重算；② ${acct ? `系统账号 <b>${esc(acct.account)}</b> 自动停用` : '该员工未开通系统账号'}；③ 在跟项目 / 待评审等移交请按线下清单交接（系统不阻断流程）。</div>
        <div class="form-grid two">
          ${fld('离职日期 *', `<input id="lvDate" type="date" value="${today()}">`)}
          ${fld('备注', `<input id="lvNote" placeholder="选填，如 个人原因">`)}
        </div>`,
      onSubmit(root) {
        if (!canEditStaff()) { toast('仅行政总监可维护员工花名册', 'warn'); return false; }
        const date = $('#lvDate', root).value || today();
        const note = ($('#lvNote', root).value || '').trim();
        const a = staffAccount(s);
        s.status = '离职'; s.leaveDate = date;
        let acctTxt = '未开通账号';
        if (a) { a.disabled = true; acctTxt = '账号 ' + a.account + ' 已停用'; }
        syncRosterCounts();
        addStaffLog('离职', s.name, `离职：${staffDeptName(s.dept)}${s.group ? ' · ' + staffGroupName(s.group) : ''} · ${s.title}（离职日期 ${date}）；在职人数 −1；${acctTxt}${note ? ' · ' + note : ''}`);
        saveDB(); render();
        toast(`已办理离职，人数与产值目标已联动重算；${acctTxt}`, 'ok');
        return true;
      }
    });
  }
  function openAccountModal(s) {
    if (!canEditStaff()) { toast('仅行政总监可维护系统账号', 'warn'); return; }
    if (staffAccount(s)) { toast('该员工已开通系统账号', 'warn'); return; }
    if (!staffActive(s)) { toast('离职员工不可开通账号', 'warn'); return; }
    const defAcc = 'emp' + String(s.no || '').replace(/\D/g, '');
    const defRole = suggestStaffRole(s.title);
    openModal({
      title: '开通系统账号 · ' + s.name, okText: '开通账号',
      body: `<div class="banner info">${esc(s.name)} · ${esc(staffDeptName(s.dept))}${s.group ? ' · ' + esc(staffGroupName(s.group)) : ''} · ${esc(s.title)}</div>
        <div class="form-grid two">
          ${fld('系统角色 *', `<select id="acRole"><option value="">请选择系统角色</option>${STAFF_ROLES.map(r => `<option value="${r}"${r === defRole ? ' selected' : ''}>${r}</option>`).join('')}</select>`, '权限按所选系统角色生效（见角色权限矩阵）')}
          ${fld('登录账号 *', `<input id="acAcc" value="${esc(defAcc)}" placeholder="字母 / 数字 / 下划线，3–20 位">`)}
          ${fld('初始密码 *', `<input id="acPwd" value="123456">`, '演示环境默认 123456，可修改')}
        </div>
        <div class="modal-note" style="padding-top:10px">开通后员工可用该账号登录；一线员工默认不开账号，按需开通。停用账号后该员工将无法登录，但花名册记录保留、可随时重新启用。</div>`,
      onSubmit(root) {
        if (!canEditStaff()) { toast('仅行政总监可维护系统账号', 'warn'); return false; }
        const role = $('#acRole', root).value, acc = ($('#acAcc', root).value || '').trim(), pwd = ($('#acPwd', root).value || '').trim();
        if (!role) { toast('请选择系统角色', 'warn'); return false; }
        if (!/^[A-Za-z0-9_]{3,20}$/.test(acc)) { toast('登录账号须为 3–20 位字母、数字或下划线', 'warn'); return false; }
        if (db.users.some(u => u.account === acc)) { toast('账号已存在，请更换', 'warn'); return false; }
        if (!pwd) { toast('请填写初始密码', 'warn'); return false; }
        let pid = s.personId;
        if (!pid || !db.people.some(p => p.id === pid)) {
          pid = 'p_' + s.id;
          db.people.push({ id: pid, name: s.name, role: role, dept: s.dept, title: s.title });
          s.personId = pid;
        } else {
          const pp = db.people.filter(p => p.id === pid)[0];
          pp.name = s.name; pp.role = role; pp.dept = s.dept; pp.title = s.title;
        }
        db.users.push({ account: acc, password: pwd, personId: pid, role: role });
        addStaffLog('账号开通', s.name, `开通账号 ${acc} · 角色 ${role}`);
        saveDB(); render();
        toast(`已开通账号 ${acc}（${role}），初始密码 ${pwd}`, 'ok');
        return true;
      }
    });
  }
  function openDisableAccountModal(s) {
    if (!canEditStaff()) { toast('仅行政总监可维护系统账号', 'warn'); return; }
    const acct = staffAccount(s); if (!acct) return;
    if (s.inQuota === false) { toast('院长账号不由行政总监停用', 'warn'); return; }
    if (acct.personId === user.personId) { toast('不能停用当前登录账号', 'warn'); return; }
    openModal({
      title: '停用账号 · ' + s.name, okText: '确认停用',
      body: `<div class="banner warn">停用后 <b>${esc(acct.account)}</b>（${esc(acct.role)}）将无法登录系统；花名册与历史数据保留，可随时重新启用。</div>`,
      onSubmit() {
        if (!canEditStaff()) { toast('仅行政总监可维护系统账号', 'warn'); return false; }
        acct.disabled = true;
        addStaffLog('账号停用', s.name, `停用账号 ${acct.account}（${acct.role}）`);
        saveDB(); render(); toast('账号已停用', 'ok'); return true;
      }
    });
  }
  function enableStaffAccount(s) {
    if (!canEditStaff()) { toast('仅行政总监可维护系统账号', 'warn'); return; }
    const acct = staffAccount(s); if (!acct) return;
    acct.disabled = false;
    addStaffLog('账号启用', s.name, `启用账号 ${acct.account}（${acct.role}）`);
    saveDB(); render(); toast('账号已启用', 'ok');
  }

  function pageDashboard() {
    if (user.role === '院长') return deanCockpit();
    if (user.role === '行政总监') return adminDashboard();
    const ps = visibleProjects(user);
    const canFin = canSee('receipts');
    const s = summarize(ps);
    const todoList = todosFor(user);
    const rate = s.contract ? Math.round(s.received / s.contract * 1000) / 10 : 0;
    const active = ps.filter(p => p.status !== '已完结' && p.status !== '暂停');

    /* 评审概况（全院口径；所有角色可见） */
    const rds = deptReviewStats();
    const rbench = reviewBenchList(rds.institute);
    const rself = rbench.filter(x => x.self)[0] || null;
    const rTasks = myReviewTasks();
    const rDone = db.projects.filter(p => projectReview(p.id).complete).length;
    const rDeptTxt = rds.ranked.length ? rds.ranked.map(x => x.name.replace('设计', '') + ' ' + rvFmt(x.disp)).join(' · ') : '暂无完整评审项目';
    const reviewCard = `<div class="card" style="margin-bottom:16px">
      <div class="card-head"><div class="card-title">评审概况</div><a class="link" href="#/reviews">评审记录 →</a></div>
      <div class="card-body"><div class="rv-dash">
        <div class="rv-dash-item"><span>本院院内评分</span><b>${rds.institute != null ? rvFmt(rds.institute) : '—'}</b><em>${rself ? '集团第 ' + rself.rank + ' / ' + rbench.length + ' 名' : '暂无完整评审'}</em></div>
        <div class="rv-dash-item"><span>完成全流程评审</span><b>${rDone} / ${db.projects.length}</b><em>四环节全部通过</em></div>
        <div class="rv-dash-item"><span>三个部门院内评分</span><b class="rv-dash-dept">${esc(rDeptTxt)}</b><em>设计一部 / 二部 / 三部</em></div>
        <div class="rv-dash-item"><span>待我处理评审</span><b>${rTasks.length} 项</b><em>评分 · 整改 · 复审</em></div>
      </div></div></div>`;

    let cards = '';
    if (canFin && !canSee('output')) {
      /* 商务部主管、主管 / 副主管不参与产值核算：首页不展示净产值，改为待回款（本范围已通过请款未到账） */
      const pids = ps.map(p => p.id);
      const unRecv = approvedRequests().filter(req => pids.indexOf(req.pid) >= 0).reduce((sum, req) => sum + Math.max(0, num(req.payAmount) - receivedOfReq(req.id)), 0);
      cards = statCard('合同总额', money(s.contract), `共 ${ps.length} 个项目 · 含补充协议`, 'blue', 'file')
        + statCard('累计回款', money(s.received), `回款率 ${rate}%`, 'green', 'yuan')
        + statCard('待回款', money(unRecv), unRecv > 0.5 ? '已通过请款 · 已开票未到账' : '已通过请款全部到账', unRecv > 0.5 ? 'amber' : 'green', 'bell')
        + statCard('待办事项', `${todoList.length} 条`, '请款 · 排期 · 评审提醒', 'amber', 'bell');
    } else if (canFin) {
      cards = statCard('合同总额', money(s.contract), `共 ${ps.length} 个项目`, 'blue', 'file')
        + statCard('累计回款', money(s.received), `回款率 ${rate}%`, 'green', 'yuan')
        + statCard('净产值（扣除后）', money(s.net), `按回款扣税费测算 · 不含企业所得税`, 'violet', 'chart')
        + statCard('待办事项', `${todoList.length} 条`, '请款 · 排期 · 评审 · 产值提醒', 'amber', 'bell');
    } else if (user.role === '施工图部') {
      let totalN = 0, delayN = 0;
      ps.forEach(p => schNodesOf(p.id).forEach(n => { if (n.type === '施工图') { totalN++; if (schStatus(n) === '已延期') delayN++; } }));
      cards = statCard('项目数', `${ps.length} 个`, '含施工图节点项目', 'blue', 'folder')
        + statCard('施工图节点', `${totalN} 个`, '提资 / 出图节点', 'violet', 'calendar')
        + statCard('延期节点', `${delayN} 个`, delayN ? '需尽快处理' : '暂无延期', delayN ? 'red' : 'green', 'bell')
        + statCard('待办事项', `${todoList.length} 条`, '排期 · 评审提醒', 'amber', 'bell');
    } else {
      cards = statCard('经手项目', `${ps.length} 个`, '我录入合同的项目', 'blue', 'folder')
        + statCard('合同总额', money(s.contract), '含补充协议变更', 'green', 'file')
        + statCard('进行中项目', `${active.length} 个`, '前期 / 方案 / 施工图 / 后期', 'violet', 'chart')
        + statCard('待办事项', `${todoList.length} 条`, '请款 · 排期 · 评审提醒', 'amber', 'bell');
    }

    const stOrder = ['前期', '方案设计', '施工图设计', '后期服务', '已完结', '暂停'];
    const stColor = { '前期': '#c7a9a4', '方案设计': '#a9544e', '施工图设计': '#5f666d', '后期服务': '#b08a5e', '已完结': '#9aa1a8', '暂停': '#d6d1cb' };
    const dItems = stOrder.map(st => ({ label: st, value: ps.filter(p => p.status === st).length, color: stColor[st] })).filter(i => i.value > 0);
    const donutCard = `<div class="card"><div class="card-head"><div class="card-title">项目状态分布</div></div>
      <div class="card-body"><div class="donut-wrap">${donutSVG(dItems)}
      <div class="legend">${dItems.map(i => `<div><i style="background:${i.color}"></i>${esc(i.label)}<b>${i.value}</b></div>`).join('') || '暂无项目'}</div>
      </div></div></div>`;

    let barCard;
    if (canFin) {
      const groups = ['d1', 'd2', 'd3'].map(did => {
        let ct = 0, rc = 0;
        ps.filter(p => p.dept === did).forEach(p => { ct += contractTotal(p.id); rc += receivedSum(p.id); });
        return { label: dept(did).name, a: Math.round(ct / 1000) / 10, b: Math.round(rc / 1000) / 10 };
      });
      barCard = `<div class="card"><div class="card-head"><div class="card-title">各部门合同额 / 回款额</div></div>
        <div class="card-body">${barChart(groups, { two: true })}
        <div class="chart-legend"><span><i style="background:#a9544e"></i>合同额（万元）</span><span><i style="background:#c7b3ad"></i>已回款（万元）</span></div></div></div>`;
    } else {
      const groups = ['d1', 'd2', 'd3'].map(did => ({ label: dept(did).name, a: ps.filter(p => p.dept === did).length, b: 0 }));
      barCard = `<div class="card"><div class="card-head"><div class="card-title">各方案部门项目数</div></div>
        <div class="card-body">${barChart(groups, { two: false })}
        <div class="chart-legend"><span><i style="background:#a9544e"></i>项目数（个）</span></div></div></div>`;
    }

    const projCards = active.slice(0, 6).map(p => {
      const tot = contractTotal(p.id), rc = receivedSum(p.id), rt = tot ? Math.round(rc / tot * 100) : 0;
      return `<a class="proj-card" href="#/project/${p.id}/contract">
        <div class="pc-top"><span class="pc-dot" style="background:${dotColor(p.status)}"></span><b>${esc(p.name)}</b></div>
        <div class="pc-sub">${esc(p.client)} · ${esc(p.type)} · ${esc(dept(p.dept).name)}</div>
        ${canFin ? `<div class="pc-row"><span>合同额</span><b>${money(tot)}</b></div>
          <div class="prog"><i style="width:${Math.min(100, rt)}%"></i></div>
          <div class="pc-foot"><span>回款率 ${rt}%</span><span class="link-blue">查看 →</span></div>`
        : `<div class="pc-foot" style="margin-top:8px"><span>${badge(p.status)}</span><span class="link-blue">查看 →</span></div>`}
      </a>`;
    }).join('') || '<div class="empty" style="grid-column:1/-1">暂无进行中的项目</div>';

    const todoRows = todoList.slice(0, 5).map(todoHtml).join('') || '<div class="empty">暂无待办，一切正常</div>';
    const actRows = db.activities.filter(a => canSee('output') || !/(产值|二次分配)/.test(a.text || '')).slice(0, 6).map(a => `<div class="act-row"><span class="act-av">${esc((a.who || '?').slice(0, 1))}</span><div class="act-txt"><b>${esc(a.who)}</b>（${esc(a.role)}）${esc(a.text)}<span class="act-time">${esc(a.t)}</span></div></div>`).join('') || '<div class="empty">暂无动态</div>';

    return `<div class="stats">${cards}</div>
      <div class="grid-2" style="margin-bottom:16px">${donutCard}${barCard}</div>
      ${canSee('reviews') ? reviewCard : ''}
      <div class="card" style="margin-bottom:16px">
        <div class="card-head"><div class="card-title">进行中的项目</div><a class="link" href="#/projects">全部项目 →</a></div>
        <div class="card-body"><div class="proj-grid">${projCards}</div></div>
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><div class="card-title">待办提醒</div><a class="link" href="#/todos">全部待办 →</a></div><div class="card-body" style="padding-top:8px">${todoRows}</div></div>
        <div class="card"><div class="card-head"><div class="card-title">最新动态</div></div><div class="card-body" style="padding-top:8px">${actRows}</div></div>
      </div>`;
  }

  /* ============================ 项目列表 ============================ */
  function pageProjects() {
    const canFin = canSee('receipts');
    const showAmt = canSee('contracts');
    const canRev = canSee('reviews');
    const dSel = fv('p_dept'), sSel = fv('p_status'), kw = (fv('p_kw') || '').trim();
    const list = visibleProjects(user).filter(p => {
      if (dSel && p.dept !== dSel) return false;
      if (sSel && p.status !== sSel) return false;
      if (kw && (p.name + p.client + p.code).indexOf(kw) < 0) return false;
      return true;
    });
    const rows = list.map(p => {
      const tot = contractTotal(p.id), rc = receivedSum(p.id), rate = tot ? Math.round(rc / tot * 100) : 0;
      const rv = projectReview(p.id);
      const dots = rvDefs().map(d => `<span class="rv-dot dot-${rvStatusCls(rv.stages[d.key].status)}" title="${esc(d.key)}：${esc(rv.stages[d.key].status)}"></span>`).join('');
      const nRect = rvStages().filter(st => rv.stages[st].status === '待整改').length;
      const nRech = rvStages().filter(st => rv.stages[st].status === '待复审').length;
      const revTag = (nRect ? ` <span class="badge b-red">待整改 ${nRect}</span>` : '') + (nRech ? ` <span class="badge b-amber">待复审 ${nRech}</span>` : '');
      const lvl = rvLevel(rv.complete ? rv.total : null);
      const revCell = `<td><span class="rv-dots">${dots}</span><span class="td-sub" style="margin:0">已完成 ${rv.done}/${rvStages().length}</span>${revTag}</td>`;
      const scoreCell = rv.complete
        ? `<td class="num"><b>${rvFmt(rv.total)}</b> <span class="badge b-${lvl.c}">${lvl.t}</span></td>`
        : '<td class="num"><span class="td-sub">—</span></td>';
      return `<tr>
        <td class="mono">${esc(p.code)}</td>
        <td class="pname"><a class="link" href="#/project/${p.id}/${user.role === '施工图部' ? 'schedule' : 'contract'}" style="font-weight:500">${esc(p.name)}</a><div class="td-sub">${esc(p.client)} · ${esc(p.type)}</div></td>
        <td class="nw">${esc(dept(p.dept).name)}</td>
        <td class="nw">${esc(person(p.zg).name)} / ${esc(person(p.fzg).name)}</td>
        ${showAmt ? `<td class="num">${money(tot)}</td>` : ''}
        ${showAmt && canFin ? `<td class="num">${rate}%</td>` : ''}
        <td>${badge(p.status)}</td>
        ${canRev ? revCell + scoreCell : ''}
        <td class="ops">${canEditProject(p) ? `<button class="btn-link" data-act="edit-project" data-id="${p.id}">编辑</button> ` : ''}<a class="link" href="#/project/${p.id}/${user.role === '施工图部' ? 'schedule' : 'contract'}">查看</a></td>
      </tr>`;
    }).join('');
    const cols = 6 + (showAmt ? 1 : 0) + (showAmt && canFin ? 1 : 0) + (canRev ? 2 : 0);
    const deptOpts = [{ v: '', l: '全部方案部门' }, { v: 'd1', l: '设计一部' }, { v: 'd2', l: '设计二部' }, { v: 'd3', l: '设计三部' }];
    const stOpts = ['', '前期', '方案设计', '施工图设计', '后期服务', '已完结', '暂停'].map(s => ({ v: s, l: s || '全部状态' }));
    return `<div class="card filter-bar">
        <select data-filter="p_dept">${opts(deptOpts, dSel)}</select>
        <select data-filter="p_status">${opts(stOpts, sSel)}</select>
        <input type="text" data-filter="p_kw" placeholder="项目名称 / 甲方 / 编号" value="${esc(kw)}">
        <button class="btn btn-primary" data-act="apply-filter">查询</button>
        <button class="btn btn-line" data-act="reset-filter">重置</button>
        <span class="spacer"></span><span class="fb-count">共 ${list.length} 个项目</span>
      </div>
      <div class="card"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>项目编号</th><th>项目名称 / 甲方</th><th>方案部门</th><th>主管 / 副主管</th>${showAmt ? '<th class="num">合同总额</th>' : ''}${showAmt && canFin ? '<th class="num">回款率</th>' : ''}<th>状态</th>${canRev ? '<th>评审进度</th><th class="num">院内评分</th>' : ''}<th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="${cols}"><div class="empty">没有符合条件的项目</div></td></tr>`}</tbody>
      </table></div></div>`;
  }

  /* ============================ 项目详情 ============================ */
  const TABS = [['contract', '合同'], ['payments', '请款计划'], ['receipts', '回款'], ['schedule', '排期计划'], ['reviews', '评审记录']];

  function renderProject(pid, tab) {
    const p = project(pid);
    if (!p) { nav('projects'); return; }
    const inScope = visibleProjects(user).some(x => x.id === p.id);
    if (!inScope) {
      $('#app').innerHTML = shell('projects', '项目详情', '<div class="card"><div class="empty">当前账号无权查看该项目</div></div>');
      return;
    }
    const canFin = canSee('receipts');
    const isSgt = user.role === '施工图部';
    if (isSgt && tab !== 'reviews') tab = 'schedule';
    else if (!isSgt && tab === 'receipts' && !canFin) tab = 'contract';
    else if (!isSgt && tab === 'schedule' && !canSee('schedule')) tab = 'contract';
    else if (!isSgt && tab === 'reviews' && !canOpenProjectReviews(p)) tab = 'contract';
    const tot = contractTotal(p.id), rate = tot ? Math.round(receivedSum(p.id) / tot * 1000) / 10 : 0;
    const arch = archiveInfo(p);
    const sumItems = [];
    if (!isSgt) {
      sumItems.push(['合同总额', money(tot)]);
      sumItems.push(['累计请款', money(paidSum(p.id))]);
      sumItems.push(['累计开票', money(invoicedSum(p.id))]);
      if (canFin) {
        sumItems.push(['累计回款', money(receivedSum(p.id))]);
        sumItems.push(['回款率', rate + '%']);
        sumItems.push(['待回款', money(receivableOfProject(p.id))]);
        if (canSee('output')) sumItems.push(['净产值（测算）', money(calcNet(receivedSum(p.id)).net)]);
      }
    }
    const sumHtml = sumItems.map(it => `<div class="ps-item"><span>${esc(it[0])}</span><b>${esc(it[1])}</b></div>`).join('');
    const tabLinks = TABS.filter(t => isSgt ? (t[0] === 'schedule' || t[0] === 'reviews') : ((t[0] !== 'receipts' || canFin) && (t[0] !== 'schedule' || canSee('schedule')) && (t[0] !== 'reviews' || canOpenProjectReviews(p)))).map(t => `<a class="tab${t[0] === tab ? ' on' : ''}" href="#/project/${p.id}/${t[0]}">${t[1]}</a>`).join('');

    let body = '';
    if (isSgt) body = tab === 'reviews' ? tabReviews(p) : tabSchedule(p);
    else if (tab === 'contract') body = tabContract(p);
    else if (tab === 'payments') body = tabPayments(p);
    else if (tab === 'receipts') body = tabReceipts(p);
    else if (tab === 'schedule') body = tabSchedule(p);
    else body = tabReviews(p);

    const html = `<div class="pd-top"><a class="link" href="#/projects">← 项目列表</a></div>
      <div class="pd-title"><h1>${esc(p.name)} ${badge(p.status)}${arch.ok ? ` <span class="badge b-green" title="归档日期 ${esc(arch.date || '—')}">已归档</span>` : ''}${canEditProject(p) ? `<button class="btn btn-line btn-sm" data-act="edit-project" data-id="${p.id}" style="margin-left:6px">编辑项目</button>` : ''}</h1></div>
      <div class="pd-meta">
        <span>编号 <b>${esc(p.code)}</b></span><span>甲方 <b>${esc(p.client)}</b></span><span>类型 <b>${esc(p.type)}</b></span>
        <span>方案部门 <b>${esc(dept(p.dept).name)}</b></span><span>设计总监 <b>${esc(person(p.ds).name)}</b></span>
        <span>主管 <b>${esc(person(p.zg).name)}</b></span><span>副主管 <b>${esc(person(p.fzg).name)}</b></span>
        <span>商务对接 <b>${esc(person(p.bd).name)}</b></span>
      </div>
      ${sumHtml ? `<div class="pd-sum">${sumHtml}</div>` : ''}
      <div class="tabs">${tabLinks}</div>
      ${body}`;
    $('#app').innerHTML = shell('projects', '项目详情', html);
  }

  function tabContract(p) {
    const c = contractOf(p.id), canEdit = canEditContract(p);
    const total = contractTotal(p.id), planned = plannedPay(p.id);
    let h = '';
    if (planned > total + 0.5) h += `<div class="banner danger">已计划请款 ${money(planned)} 超出合同总额 ${money(total)}，超出 <b>${money(planned - total)}</b>，请主管 / 副主管调整请款计划。</div>`;
    if (!c) {
      return h + `<div class="card"><div class="empty">尚未录入主合同${canEdit ? `<div style="margin-top:12px"><button class="btn btn-primary" data-act="edit-contract" data-pid="${p.id}">新增主合同</button></div>` : '<div style="margin-top:8px;font-size:13.5px">主合同由商务部录入后会自动同步到这里</div>'}</div></div>` + projectLogCard(p);
    }
    const ams = amendmentsOf(c.id);
    const amSum = ams.reduce((s, a) => s + num(a.amount), 0);
    h += `<div class="card"><div class="card-head"><div class="card-title">主合同</div>${canEdit ? `<button class="btn btn-line btn-sm" data-act="edit-contract" data-pid="${p.id}">编辑合同</button>` : ''}</div>
      <div class="card-body"><div class="kv-grid">
        ${kv('合同编号', `<span class="mono">${esc(c.no)}</span>`)}
        ${kv('合同名称', esc(c.name))}
        ${kv('签订日期', esc(c.signDate))}
        ${kv('合同金额（含税）', `<b>${money(c.amount)}</b>`)}
        ${kv('税率', c.taxRate === '' || c.taxRate == null ? '—' : esc(c.taxRate) + '%')}
        ${kv('合同状态', badge(c.status))}
        ${kv('附件', c.attachment ? esc(c.attachment) : '—')}
        ${kv('录入人', esc(person(c.by).name))}
      </div></div></div>`;
    h += `<div class="card section-gap"><div class="card-head"><div class="card-title">补充协议（${ams.length}）</div>${canEdit ? `<button class="btn btn-primary btn-sm" data-act="add-amendment" data-pid="${p.id}">+ 新增补充协议</button>` : ''}</div>
      <div class="card-body flush">${ams.length ? `<div class="table-wrap"><table class="tbl">
        <thead><tr><th>变更编号</th><th>签订日期</th><th class="num">变更金额</th><th>变更原因</th><th>录入人</th></tr></thead>
        <tbody>${ams.map(a => `<tr><td class="mono">${esc(a.no)}</td><td>${esc(a.signDate)}</td><td class="num ${a.amount < 0 ? 'neg' : 'pos'}">${a.amount > 0 ? '+' : ''}${money(a.amount)}</td><td>${esc(a.reason)}</td><td>${esc(person(a.by).name)}</td></tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty">暂无补充协议</div>'}</div></div>`;
    h += `<div class="banner info section-gap">原合同额 ${money(c.amount)} ${amSum >= 0 ? '+' : '−'} 累计变更 ${money(Math.abs(amSum))} = <b>合同总额 ${money(total)}</b>　|　补充协议由商务部录入，主管 / 副主管只读并据此调整请款计划。</div>`;
    h += projectLogCard(p);
    return h;
  }

  function tabPayments(p) {
    const nodes = payNodesOf(p.id), canEdit = canEditPayment(p);
    const total = contractTotal(p.id), planned = plannedPay(p.id), rest = total - planned;
    const reqByNode = {};
    payRequestsOf(p.id).slice().reverse().forEach(r => { if (r.nid) reqByNode[r.nid] = r; });
    let h = `<div class="mini-stats">
      <div class="ms"><span>合同总额</span><b>${money(total)}</b></div>
      <div class="ms"><span>已计划请款</span><b>${money(planned)}</b></div>
      <div class="ms ${rest < 0 ? 'red' : ''}"><span>未计划余额</span><b>${money(rest)}</b></div>
      <div class="ms"><span>节点数</span><b>${nodes.length} 期</b></div>
    </div>`;
    if (planned > total + 0.5) h += `<div class="banner danger">已计划请款超出合同总额 ${money(planned - total)}，请调整节点金额。</div>`;
    const rows = nodes.map(n => {
      const od = isPayOverdue(n);
      const odDays = od ? -diffDays(today(), n.planDate) : 0;
      const rq = reqByNode[n.id] || null;
      let ops = '';
      if (canEdit) {
        ops += `<button class="btn-link" data-act="edit-paynode" data-id="${n.id}">编辑</button>`;
        if (!rq && n.status === '未请') ops += ` <button class="btn-link" data-act="pay-paynode" data-id="${n.id}">登记请款</button>`;
        if (!rq && n.status === '已请') ops += ` <button class="btn-link" data-act="invoice-paynode" data-id="${n.id}">登记开票</button>`;
        if (rq && rq.status === '进行中') ops += ` <span class="td-sub">请款流程审批中</span>`;
      } else {
        ops = '<span class="td-sub">只读</span>';
      }
      return `<tr class="${od ? 'row-danger' : ''}">
        <td><b style="font-weight:500">${esc(n.name)}</b><div class="td-sub">${esc(n.stage || '未标注阶段')}</div>${rq ? `<div class="td-sub">关联请款单 ${esc(rq.no)}${rq.status === '进行中' ? ' · 审批中' : ''}</div>` : ''}</td>
        <td><span class="td-sub" style="margin-top:0">${esc(n.trigger || '—')}</span></td>
        <td class="num">${esc(n.ratio)}%</td>
        <td class="num">${money(n.amount)}</td>
        <td>${esc(n.planDate || '—')}${od ? `<div class="td-sub" style="color:var(--danger)">已逾期 ${odDays} 天</div>` : ''}</td>
        <td>${badge(n.status)}</td>
        <td>${n.actualPayDate ? `${esc(n.actualPayDate)}<div class="td-sub">${money(n.actualPayAmount)}</div>` : '—'}</td>
        <td>${n.invoiceDate ? `${esc(n.invoiceDate)}<div class="td-sub">${money(n.invoiceAmount)} · ${esc(n.invoiceNo || '—')}</div>` : '—'}</td>
        <td class="ops">${ops}</td>
      </tr>`;
    }).join('');
    h += `<div class="card"><div class="card-head"><div class="card-title">请款进度计划（仅向甲方请款）</div>${canEdit ? `<button class="btn btn-primary btn-sm" data-act="add-paynode" data-pid="${p.id}">+ 新增请款节点</button>` : ''}</div>
      <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>期次 / 节点</th><th>触发条件</th><th class="num">比例</th><th class="num">金额</th><th>计划请款</th><th>状态</th><th>实际请款</th><th>开票 / 发票</th><th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9"><div class="empty">尚未编制请款计划${canEdit ? '，点击右上角新增节点' : ''}</div></td></tr>`}</tbody>
      </table></div></div>
      <div class="banner info" style="margin:12px 16px 14px">在「请款计划」页发起请款时须绑定本表节点（自动带入节点金额）：审批通过并开票登记后自动回写实际请款 / 开票信息（未请 → 已请 → 已开票），财务登记回款足额到账后自动回写「已回款」；已绑定请款单的节点不再手工登记，未绑定的节点仍可手工登记。</div>
    </div>`;
    return h;
  }

  function tabReceipts(p) {
    const canReg = canRegisterReceipt();
    const rs = receiptsOf(p.id);
    const reqs = payRequestsOf(p.id).filter(r => r.status === '已通过');
    let recvTotal = 0, gotTotal = 0;
    reqs.forEach(r => { recvTotal += num(r.payAmount); gotTotal += receivedOfReq(r.id); });
    const unTotal = Math.max(0, recvTotal - gotTotal);
    let h = `<div class="mini-stats">
      <div class="ms"><span>请款通过（应收）</span><b>${money(recvTotal)}</b></div>
      <div class="ms"><span>累计回款</span><b>${money(receivedSum(p.id))}</b></div>
      <div class="ms ${unTotal > 0 ? 'red' : ''}"><span>待回款</span><b>${money(unTotal)}</b></div>
      ${canSee('output') ? `<div class="ms"><span>净产值（测算）</span><b>${money(calcNet(receivedSum(p.id)).net)}</b></div>` : ''}
    </div>`;
    const reqRows = reqs.map(req => {
      const got = receivedOfReq(req.id), un = Math.max(0, num(req.payAmount) - got), st = receivableStatus(req);
      const op = canReg && un > 0.5 ? `<button class="btn btn-primary btn-sm" data-act="rc-register" data-id="${esc(req.id)}">登记回款</button>` : '<span class="td-sub">—</span>';
      return `<tr>
        <td class="mono">${esc(req.no)}</td>
        <td>${esc(req.invoiceDate || '—')}<div class="td-sub">${esc(req.invoiceNo || '—')}</div></td>
        <td class="num">${money(req.payAmount)}</td>
        <td class="num">${money(got)}</td>
        <td class="num ${un > 0.5 ? 'neg' : ''}">${money(un)}</td>
        <td>${badge(st)}</td>
        <td class="ops">${op}</td>
      </tr>`;
    }).join('');
    h += `<div class="card"><div class="card-head"><div class="card-title">待回款（请款通过后由财务确认到账，${reqs.length} 张）</div></div>
      <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>请款单号</th><th>开票日期 / 发票号</th><th class="num">请款金额</th><th class="num">已到账</th><th class="num">未到账</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>${reqRows || '<tr><td colspan="7"><div class="empty">暂无已通过的请款单；请款流程走完后自动生成待回款记录</div></td></tr>'}</tbody>
      </table></div></div></div>`;
    const recRows = rs.map(r => {
      const node = db.paymentNodes.filter(n => n.id === r.nid)[0];
      return `<tr>
        <td class="mono">${esc(r.no)}</td>
        <td>${esc(r.date)}</td>
        <td class="num"><b>${money(r.amount)}</b></td>
        <td>${esc(r.payer || '—')}</td>
        <td>${esc(r.method || '—')}</td>
        <td class="mono">${esc(r.serial || '—')}</td>
        <td>${r.qkno ? `<span class="mono">${esc(r.qkno)}</span>` : (node ? esc(node.name) : '<span class="td-sub">—</span>')}</td>
        <td>${esc(person(r.by).name)}</td>
      </tr>`;
    }).join('');
    h += `<div class="card section-gap"><div class="card-head"><div class="card-title">回款记录（${rs.length} 笔，公对公到账）</div></div>
      <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>回款编号</th><th>到账日期</th><th class="num">到账金额</th><th>付款方</th><th>到账方式</th><th>银行流水号</th><th>关联请款单 / 节点</th><th>登记人</th></tr></thead>
        <tbody>${recRows || '<tr><td colspan="8"><div class="empty">暂无回款记录</div></td></tr>'}</tbody>
      </table></div></div></div>`;
    return h;
  }

  function tabSchedule(p) {
    const items = schNodesOf(p.id);
    const canAdd = canEditSch(p, null);
    const rows = items.map(n => {
      const st = schStatus(n);
      const late = st === '已延期' ? diffDays(n.planDate, today()) : 0;
      let ops = '<span class="td-sub">只读</span>';
      if (canEditSch(p, n)) {
        ops = `<button class="btn-link" data-act="edit-schedule" data-id="${n.id}">编辑</button>` + (n.actualDate ? '' : ` <button class="btn-link" data-act="done-schedule" data-id="${n.id}">标记完成</button>`);
      }
      return `<tr class="${st === '已延期' ? 'row-danger' : ''}">
        <td><b style="font-weight:500">${esc(n.name)}</b></td>
        <td>${badge(n.type)}</td>
        <td>${esc(n.owner)}</td>
        <td>${esc(n.planDate || '—')}</td>
        <td>${esc(n.actualDate || '—')}</td>
        <td>${badge(st)}</td>
        <td class="num">${late ? `<span class="neg">${late} 天</span>` : '—'}</td>
        <td class="ops">${ops}</td>
      </tr>`;
    }).join('');
    return `<div class="card"><div class="card-head"><div class="card-title">排期计划</div>${canAdd ? `<button class="btn btn-primary btn-sm" data-act="add-schedule" data-pid="${p.id}">+ 新增节点</button>` : ''}</div>
      <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>节点</th><th>类型</th><th>负责</th><th>计划完成</th><th>实际完成</th><th>状态</th><th class="num">延期</th><th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="8"><div class="empty">暂无排期节点</div></td></tr>`}</tbody>
      </table></div></div>
      <div class="banner info" style="margin:12px 16px 14px">排期节点由项目经理 / 商务部主管统一维护；计划完成日已过且未完成 → 自动标「已延期」。</div>
    </div>`;
  }

  function rvPartChips(rec, stage) {
    return `<div class="rv-part-line">${rvPartsOf(stage).map(pt => {
      const pp = rvProgressPart(rec, stage, pt);
      const cls = pp.complete ? 'ok' : (pp.started ? 'doing' : '');
      const txt = pp.complete ? '✓' : (pp.filled + '/' + pp.count);
      return `<span class="rv-part-chip ${cls}">${esc(rvPartShort(pt))} ${txt}</span>`;
    }).join('')}</div>`;
  }

  function rvStageAction(p, stage, st) {
    const canScore = rvPartsOf(stage).some(pt => canScoreReview(p, stage, pt));
    const canRect = canRectifyReview(p, st.rec);
    if (st.status === '待整改') {
      if (canRect) return { label: '填写整改回复', primary: true };
      return { label: '查看明细', primary: false };
    }
    if (st.status === '待复审') {
      if (canScore) return { label: '复审', primary: true };
      if (canRect) return { label: '修改整改回复', primary: false };
      return { label: '查看明细', primary: false };
    }
    if (st.status === '已完成') return { label: canScore ? '修改评分' : '查看明细', primary: false };
    return { label: canScore ? (st.pr.started ? '修改评分' : '去评分') : '查看明细', primary: canScore };
  }

  function rvStageCard(p, d, idx, st) {
    const rec = st.rec, pr = st.pr;
    const act = rvStageAction(p, d.key, st);
    const statusCls = rvStatusCls(st.status);
    let scoreHtml;
    if (pr.complete) scoreHtml = `${rvFmt(pr.sum)}<span class="rv-of">/ 100</span>`;
    else if (pr.started) scoreHtml = `<span class="rv-partial">${rvFmt(pr.sum)}</span><span class="rv-of">/ 100 · 已评 ${pr.filled}/${pr.count} 项</span>`;
    else scoreHtml = `<span class="rv-none">未评分</span>`;
    let note = '';
    if (st.status === '待整改') note = `<div class="rv-step-note">结论：${esc(rec.result)} · 待主管 / 副主管填写整改回复</div>`;
    else if (st.status === '待复审') note = `<div class="rv-step-note amber">整改已提交（${esc(rec.rectify.date || '')}）· 待原评分方复审</div>`;
    else if (st.status === '已完成' && rec && rec.recheck) note = `<div class="rv-step-note ok">整改复审通过 · ${esc(person(rec.recheck.by).name)} ${esc(rec.recheck.date || '')}</div>`;
    const cls = st.status === '已完成' ? ' done' : (st.status === '待整改' ? ' warn' : (st.status === '待复审' || st.status === '评分中' ? ' doing' : ''));
    return `<div class="rv-step${cls}">
      <div class="rv-step-head"><span class="rv-step-no">${idx + 1}</span><b>${esc(d.key)}</b><span class="badge b-${statusCls}">${esc(st.status)}</span></div>
      <div class="rv-step-sub">权重 ${d.weight}% · ${esc(d.scope)}</div>
      <div class="rv-step-score">${scoreHtml}</div>
      ${d.key === '深化交接评审' ? rvPartChips(rec, d.key) : ''}
      ${note}
      <div class="rv-step-meta">评分方：${esc(d.scorer)}${rec && rec.date ? ' · ' + esc(rec.date) : ''}</div>
      <button class="btn ${act.primary ? (act.label === '填写整改回复' ? 'btn-danger' : 'btn-primary') : 'btn-line'} btn-sm" data-act="score-review" data-pid="${p.id}" data-stage="${esc(d.key)}">${esc(act.label)}</button>
    </div>`;
  }

  function rvDetailCard(p, d, st) {
    const rec = st.rec, pr = st.pr;
    if (!pr.started) return '';
    let rows = '';
    d.groups.forEach(g => {
      const gmax = g.items.reduce((s, it) => s + it.max, 0);
      let gsum = 0, gfilled = 0, itemRows = '';
      g.items.forEach((it, i) => {
        const v = rvVal(rec, it.k);
        if (v != null) { gsum += v; gfilled++; }
        const part = it.part || d.part || 'all';
        const partTag = d.key === '深化交接评审' ? ` <span class="rv-tag">${esc(rvPartShort(part))}</span>` : '';
        itemRows += `<tr>
          <td class="rv-idx">${i + 1}</td>
          <td><b class="rv-iname">${esc(it.name)}</b>${partTag}<div class="rv-desc">${esc(it.desc || '')}</div></td>
          <td class="num rv-max">${rvFmt(it.max)}</td>
          <td class="num">${v == null ? '<span class="rv-pending">待评</span>' : '<b>' + rvFmt(v) + '</b>'}</td>
        </tr>`;
      });
      rows += `<tr class="rv-grow"><td></td><td>${esc(g.name)}<span class="rv-gsum">小计 ${gfilled ? rvFmt(rvRound(gsum)) : '—'} / ${rvFmt(gmax)}</span></td><td class="num">${rvFmt(gmax)}</td><td class="num">${gfilled ? rvFmt(rvRound(gsum)) : '—'}</td></tr>${itemRows}`;
    });
    const partsInfo = rvPartsOf(d.key).map(pt => {
      const pp = rvProgressPart(rec, d.key, pt), info = rec.parts ? rec.parts[pt] : null;
      const who = info ? `${esc(person(info.by).name)} ${esc(info.date || '')}` : '未录入';
      const stTxt = pp.complete ? '已评分' : (pp.started ? `评分中 ${pp.filled}/${pp.count}` : '待评分');
      const so = pt === 'all' ? '' : ' · ' + rvPartShort(pt);
      return `<span class="rv-part-chip ${pp.complete ? 'ok' : (pp.started ? 'doing' : '')}">${stTxt}${so}${info ? ' · ' + who : ''}</span>`;
    }).join('');
    const act = rvStageAction(p, d.key, st);
    const btnTxt = act.label === '查看明细' ? '查看评分' : act.label;
    const statusCls = rvStatusCls(st.status);
    let rectHtml = '';
    if (rec.rectify) {
      rectHtml += `<div class="rv-rect-note"><b>整改回复（${esc(rec.rectify.date || '')}）：</b>${esc(rec.rectify.note || '')} <span class="td-sub">— ${esc(person(rec.rectify.by).name)} 提交</span></div>`;
    }
    if (rec.recheck) {
      rectHtml += `<div class="rv-rect-note ok"><b>复审通过（${esc(rec.recheck.date || '')}）：</b>${esc(rec.recheck.note || '复审通过')} <span class="td-sub">— ${esc(person(rec.recheck.by).name)}</span></div>`;
    }
    return `<div class="card section-gap rv-detail">
      <div class="card-head">
        <div class="card-title">${esc(d.key)} · 评分明细 <span class="badge b-${statusCls}">${esc(st.status)}</span></div>
        <div class="rv-detail-right"><b>${rvFmt(pr.sum)}</b><span class="td-sub">/ 100</span><button class="btn btn-line btn-sm" data-act="score-review" data-pid="${p.id}" data-stage="${esc(d.key)}">${esc(btnTxt)}</button></div>
      </div>
      <div class="rv-detail-parts">${partsInfo}${rec.note ? `<span class="rv-detail-note">评语：${esc(rec.note)}</span>` : ''}</div>
      ${rectHtml ? `<div class="rv-detail-rect">${rectHtml}</div>` : ''}
      <div class="card-body flush"><div class="table-wrap"><table class="tbl rv-rubric">
        <thead><tr><th class="rv-idx">#</th><th>评审标准 / 评分依据</th><th class="num rv-max">分值</th><th class="num" style="width:78px">得分</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div></div>
    </div>`;
  }

  function tabReviews(p) {
    const pr = projectReview(p.id);
    const cards = rvDefs().map((d, idx) => rvStageCard(p, d, idx, pr.stages[d.key])).join('');
    const lvl = rvLevel(pr.complete ? pr.total : null);
    const formula = rvDefs().map(d => `${d.key} ${rvFmt(pr.stages[d.key].pr.sum)} × ${d.weight}%`).join(' + ');
    const issues = rvStages().filter(st => pr.stages[st].status === '待整改' || pr.stages[st].status === '待复审')
      .map(st => `${st}（${pr.stages[st].status}${pr.stages[st].rec && pr.stages[st].status !== '待复审' ? ' · 结论' + pr.stages[st].rec.result : ''}）`).join('、');
    const issueBanner = issues ? `<div class="banner warn">${esc(issues)}：结论为「需修改 / 未通过」的环节须由主管 / 副主管填写整改回复，并经原评分方复审通过后，方计为完成、计入院内评分与排名。</div>` : '';
    const finalHtml = pr.complete
      ? `<div class="rv-final"><div class="rv-final-main"><span>院内评分</span><b>${rvFmt(pr.total)}</b><em>/ 100</em><span class="badge b-${lvl.c}">${lvl.t}</span></div><div class="rv-final-formula">= ${esc(formula)}</div></div>`
      : `<div class="rv-final pending"><div class="rv-final-main"><span>院内评分</span><b>待生成</b><em>已完成 ${pr.done} / ${rvDefs().length} 个环节</em></div><div class="rv-final-formula">四个环节全部「已完成」（细项评完且结论通过，需修改的须整改复审通过）后，按 定向评审 20% + 深化交接评审 30% + 施工图审查 20% + 甲方评审 30% 加权生成（当前加权 ${rvFmt(pr.total)} 分）。</div></div>`;
    const details = rvDefs().map(d => rvDetailCard(p, d, pr.stages[d.key])).join('');
    return `<div class="banner info">评审流程：定向评审（方案组，20%）→ 深化交接评审（方案组 / 施工图 / 电气 / 排水 / 绿化，30%）→ 施工图审查（施工图部，20%）→ 甲方评审（30%，主观分为主）。四环节全部完成即生成该项目「院内评分」；结论为「需修改 / 未通过」的环节需整改并复审通过。</div>
      ${issueBanner}
      <div class="rv-flow">${cards}</div>${finalHtml}${details}`;
  }

  /* ============================ 其它页面 ============================ */
  function pageContracts() {
    const ps = visibleProjects(user);
    const dSel = fv('c_dept'), kw = (fv('c_kw') || '').trim();
    const pids = ps.filter(p => (!dSel || p.dept === dSel) && (!kw || (p.name + p.client + p.code).indexOf(kw) >= 0)).map(p => p.id);
    const list = db.contracts.filter(c => pids.indexOf(c.pid) >= 0);
    const rows = list.map(c => {
      const p = project(c.pid);
      const am = amendmentsOf(c.id).reduce((s, a) => s + num(a.amount), 0);
      return `<tr>
        <td class="mono">${esc(c.no)}</td>
        <td><b style="font-weight:500">${esc(c.name)}</b><div class="td-sub">${esc(p ? p.name : '')}</div></td>
        <td>${esc(p ? p.client : '—')}</td>
        <td>${esc(c.signDate)}</td>
        <td class="num">${money(c.amount)}</td>
        <td class="num ${am < 0 ? 'neg' : ''}">${am ? (am > 0 ? '+' : '') + money(am) : '—'}</td>
        <td class="num"><b>${money(contractTotal(c.pid))}</b></td>
        <td>${badge(c.status)}</td>
        <td class="ops"><a class="link" href="#/project/${c.pid}/contract">查看</a></td>
      </tr>`;
    }).join('');
    return `<div class="card filter-bar">
        <select data-filter="c_dept">${opts([{ v: '', l: '全部方案部门' }, { v: 'd1', l: '设计一部' }, { v: 'd2', l: '设计二部' }, { v: 'd3', l: '设计三部' }], dSel)}</select>
        <input type="text" data-filter="c_kw" placeholder="项目 / 甲方 / 编号" value="${esc(kw)}">
        <button class="btn btn-primary" data-act="apply-filter">查询</button>
        <button class="btn btn-line" data-act="reset-filter">重置</button>
        <span class="spacer"></span><span class="fb-count">共 ${list.length} 份合同</span>
      </div>
      <div class="card"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>合同编号</th><th>合同名称 / 项目</th><th>甲方</th><th>签订日期</th><th class="num">原合同额</th><th class="num">累计变更</th><th class="num">合同总额</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="9"><div class="empty">暂无合同</div></td></tr>'}</tbody>
      </table></div></div>`;
  }

  /* ============================ 请款申请与审批流程 ============================ */
  const PAY_FLOW_STEP_INVOICE = '开票登记（商务部主管 / 院长代）';
  const PAY_FLOW_STEPS = ['任务开始', '部门总监审批', '项目经理审批', '总裁办审批', PAY_FLOW_STEP_INVOICE, '请款通过'];
  const PAY_FLOW_ROLES = ['发起人', '设计总监', '项目经理', '总裁办', '商务部主管', '系统'];
  const PAY_PROFILE_DEFAULT = { companyName: '华景设计咨询有限公司', creditCode: '91420100MA4K7X8Y2Q', bankAccount: '4200 1600 8888 8888 888' };

  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

  function mkDemoPayReq(id, pid, no, amt, tax, passed, invNo, invDate, created, upd) {
    const p = project(pid), c = contractOf(pid);
    if (!p || !c) return null;
    const income = round2(amt / (1 + tax / 100)), fee = round2(amt - income);
    const who = passed
      ? [person(p.zg).name, person(p.ds).name, '周敏', '张国华', '陈涛', '系统']
      : [person(p.zg).name, person(p.ds).name, '', '', '', ''];
    const steps = PAY_FLOW_STEPS.map((name, i) => {
      const done = passed || i < 2, active = !passed && i === 2;
      const status = passed ? 'done' : (i < 2 ? 'done' : (i === 2 ? 'active' : 'pending'));
      return {
        name: name, role: PAY_FLOW_ROLES[i], status: status, by: (status === 'done' ? who[i] : ''),
        byRole: (status === 'done' ? PAY_FLOW_ROLES[i] : ''),
        time: status === 'done' ? (i <= 1 ? (i === 0 ? created : upd) : upd) : '',
        note: status !== 'done' ? '' : (i === 0 ? '发起请款申请' : (i === 4 ? '发票号 ' + invNo : (i === 5 ? '请款通过' : '同意')))
      };
    });
    return {
      id: id, no: no, pid: pid, contractId: c.id, contractName: c.name, contractAmount: contractTotal(pid),
      companyName: PAY_PROFILE_DEFAULT.companyName, creditCode: PAY_PROFILE_DEFAULT.creditCode, bankAccount: PAY_PROFILE_DEFAULT.bankAccount,
      payAmount: amt, taxRate: tax, income: income, fee: fee, status: passed ? '已通过' : '进行中', currentNode: passed ? 5 : 2,
      createdAt: created, updatedAt: upd, steps: steps, invoiceNo: invNo || '', invoiceDate: invDate || ''
    };
  }
  function demoPayRequests() {
    return [
      mkDemoPayReq('qk_demo_1', 'prj1', 'QK-2026-001', 294600, 6, false, '', '', '2026-12-26 10:20', '2026-12-26 14:35'),
      mkDemoPayReq('qk_demo_2', 'prj6', 'QK-2026-002', 980000, 6, true, '02710790', '2026-12-10', '2026-12-08 09:30', '2026-12-10 16:20'),
      mkDemoPayReq('qk_demo_3', 'prj4', 'QK-2026-003', 1320000, 6, true, '02691185', '2026-11-30', '2026-11-28 10:10', '2026-11-30 15:40')
    ].filter(Boolean);
  }

  function ensurePayExtras() {
    let changed = false;
    if (!Array.isArray(db.payRequests)) { db.payRequests = demoPayRequests(); changed = true; }
    if (!db.payProfile || typeof db.payProfile !== 'object') { db.payProfile = Object.assign({}, PAY_PROFILE_DEFAULT); changed = true; }
    /* 旧数据迁移：第 5 步「财务开票」更名为「开票登记（商务部主管 / 院长代）」，责任角色 财务 → 商务部主管 */
    (db.payRequests || []).forEach(req => {
      (req.steps || []).forEach((s, i) => {
        if (s.name === '财务开票' || s.name === '开票登记') { s.name = PAY_FLOW_STEP_INVOICE; changed = true; }
        if (i === 4 && s.role === '财务') { s.role = '商务部主管'; changed = true; }
      });
      if ((req.id === 'qk_demo_2' || req.id === 'qk_demo_3') && req.steps && req.steps[4] && req.steps[4].by === '郭静') {
        req.steps[4].by = '陈涛'; changed = true;
      }
    });
    /* 旧数据迁移：请款单绑定请款节点（按同项目同金额匹配），已通过单据自动回写节点 */
    const usedNid = {};
    (db.payRequests || []).forEach(r => { if (r.nid) usedNid[r.nid] = 1; });
    (db.payRequests || []).forEach(req => {
      if (!req.nid) {
        const cands = db.paymentNodes.filter(n => n.pid === req.pid && !usedNid[n.id] && Math.abs(num(n.amount) - num(req.payAmount)) < 0.5);
        const pref = req.status === '已通过'
          ? cands.filter(n => n.status === '已请' || n.status === '已开票' || n.status === '已回款')[0]
          : null;
        const hit = pref || cands[0] || null;
        if (hit) { req.nid = hit.id; req.nodeName = hit.name; usedNid[hit.id] = 1; changed = true; }
      } else if (!req.nodeName) {
        const nd = db.paymentNodes.filter(x => x.id === req.nid)[0];
        if (nd) { req.nodeName = nd.name; changed = true; }
      }
      if (!Array.isArray(req.history)) {
        req.history = [];
        (req.steps || []).forEach((st, i) => {
          if (st.status !== 'done') return;
          const act = i === 0 ? '发起请款' : (i === 4 ? '开票登记' : (i === 5 ? '请款通过' : '审批通过'));
          req.history.push({ time: st.time || req.updatedAt || req.createdAt || '', by: st.by || '系统', byRole: st.byRole || '', action: act, step: String(st.name || '').replace('（商务部主管 / 院长代）', ''), note: st.note || '' });
        });
        changed = true;
      }
      if (req.nid && syncPayNodeByReq(req)) changed = true;
    });
    ensureOutput();
    ensureReviews();
    if (changed) saveDB();
  }

  /* 请款单 → 请款节点回写（只升不降：未请 → 已请 → 已开票 → 已回款）
     请款通过（开票登记完成）：写入实际请款日期 / 金额、开票日期 / 金额 / 发票号 → 节点「已开票」；
     财务登记回款足额到账：节点 → 「已回款」。 */
  const PAY_NODE_RANK = { '未请': 0, '已请': 1, '已开票': 2, '已回款': 3 };
  function syncPayNodeByReq(req) {
    if (!req || !req.nid || req.status !== '已通过') return false;
    const n = findPayNode(req.nid);
    if (!n) return false;
    let changed = false;
    const set = (k, v) => { if (n[k] !== v) { n[k] = v; changed = true; } };
    const passDate = String(req.updatedAt || '').split(' ')[0] || today();
    const amt = num(req.payAmount);
    set('actualPayDate', n.actualPayDate || passDate);
    set('actualPayAmount', amt);
    if (req.invoiceNo) {
      set('invoiceDate', n.invoiceDate || req.invoiceDate || passDate);
      set('invoiceAmount', amt);
      set('invoiceNo', req.invoiceNo);
    }
    let target = req.invoiceNo ? '已开票' : '已请';
    const got = receivedOfReq(req.id);
    if (got >= amt - 0.5) target = '已回款';
    if ((PAY_NODE_RANK[target] || 0) > (PAY_NODE_RANK[n.status] || 0)) set('status', target);
    return changed;
  }
  function payRequestsOf(pid) {
    return db.payRequests.filter(r => r.pid === pid).sort((a, b) => {
      const ta = a.createdAt || '', tb = b.createdAt || '';
      if (ta === tb) return String(b.id).localeCompare(String(a.id));
      return ta < tb ? 1 : -1;
    });
  }
  function activePayRequestOf(pid) { return payRequestsOf(pid).filter(r => r.status === '进行中')[0] || null; }
  function findPayRequest(id) { return db.payRequests.filter(r => r.id === id)[0] || null; }

  function canApprovePayFlow(req, idx) {
    if (!req || req.status === '已通过') return false;
    const p = project(req.pid); if (!p) return false;
    if (idx === 1) return user.role === '设计总监' && p.ds === user.personId;
    if (idx === 2) return user.role === '项目经理';
    if (idx === 3) return user.role === '院长';
    if (idx === 4) return user.role === '商务部主管' || user.role === '院长';
    return false;
  }

  function renderPayOps(ps, payP) {
    const c = contractOf(payP.id), total = contractTotal(payP.id);
    const profile = db.payProfile || PAY_PROFILE_DEFAULT;
    const active = activePayRequestOf(payP.id);
    const pendingEdit = payRequestsOf(payP.id).filter(r => r.status === '已退回' || r.status === '已撤回')[0] || null;
    const canStart = canEditPayment(payP);
    const editable = canStart && !active && !pendingEdit;
    const unpaidNodes = payNodesOf(payP.id).filter(n => n.status === '未请');
    const firstUnpaid = unpaidNodes[0];
    const defAmt = active ? active.payAmount : (firstUnpaid ? firstUnpaid.amount : '');
    const defRate = active ? active.taxRate : (c && c.taxRate !== '' && c.taxRate != null ? c.taxRate : 6);
    const compName = active ? active.companyName : (profile.companyName || '');
    const creditCode = active ? active.creditCode : (profile.creditCode || '');
    const bankAccount = active ? active.bankAccount : (profile.bankAccount || '');
    const inc0 = round2(num(defAmt) / (1 + num(defRate) / 100));
    const fee0 = round2(num(defAmt) - inc0);
    const dis = editable ? '' : ' disabled';
    const projOpts = ps.map(p => `<option value="${esc(p.id)}"${p.id === payP.id ? ' selected' : ''}>${esc(p.code + ' · ' + p.name)}</option>`).join('');
    let tip = '';
    if (!canStart) tip = `当前账号为${esc(user.role)}，仅本项目主管 / 副主管可发起请款。`;
    else if (active) tip = `本项目已有进行中的请款流程 <b class="mono">${esc(active.no)}</b>，请先在下方完成「${esc(active.steps[active.currentNode] ? active.steps[active.currentNode].name : '审批')}」。`;
    else if (pendingEdit) tip = `本项目存在待处理的请款单 <b class="mono">${esc(pendingEdit.no)}</b>（${esc(pendingEdit.status)}）：请在下方「请款流程」中${pendingEdit.status === '已退回' ? '修改并重新提交' : '重新提交'}，或作废后再发起新的请款。`;
    else if (!unpaidNodes.length) tip = '本项目请款计划中没有「未请」状态的节点：请先到项目详情「请款计划」新增或调整节点，再发起请款。';
    else tip = '发起请款须绑定本项目请款节点，选定节点后自动带入其计划金额；请款通过（开票登记）自动回写节点实际请款与开票信息，回款足额到账自动回写「已回款」。';
    return `<div class="card pay-op-card">
      <div class="card-head">
        <div class="card-title">请款申请操作台</div>
        <div class="pay-op-proj"><span>请款项目</span><select id="pfProject">${projOpts}</select></div>
      </div>
      <div class="card-body">
        ${!c ? '<div class="banner warn">该项目尚未录入主合同，无法发起请款。</div>' : ''}
        ${active ? `<div class="banner info">当前有进行中的请款流程 <b class="mono">${esc(active.no)}</b>，流程正在「${esc(active.steps[active.currentNode] ? active.steps[active.currentNode].name : '处理中')}」，完成后方可发起新的请款。</div>` : ''}
        ${pendingEdit ? `<div class="banner warn">请款单 <b class="mono">${esc(pendingEdit.no)}</b> 当前状态「${esc(pendingEdit.status)}」，请在下方「请款流程」中${pendingEdit.status === '已退回' ? '修改并重新提交' : '重新提交'}或作废后，再发起新的请款。</div>` : ''}
        <div class="pay-op-grid">
          <div class="pay-op-form">
            ${fld('合同名称', `<input id="pfContractName" value="${esc(c ? c.name : '—')}" readonly>`)}
            ${fld('合同金额', `<input id="pfContractAmount" value="${c ? money(total) : '—'}" readonly>`)}
            ${fld('对应请款节点 *', `<select id="pfNode"${dis}>${unpaidNodes.length ? unpaidNodes.map((n, i) => `<option value="${esc(n.id)}"${i === 0 ? ' selected' : ''}>${esc(n.name + ' · ' + money(n.amount))}</option>`).join('') : '<option value="">无「未请」节点，请先编制请款计划</option>'}</select>`, '绑定节点后自动带入节点金额（可分次少请，不得大于节点金额）')}
            ${fld('请款公司名 *', `<input id="pfCompany" value="${esc(compName)}" placeholder="收款单位全称"${dis}>`)}
            ${fld('社会统一编码 *', `<input id="pfCredit" value="${esc(creditCode)}" placeholder="18 位统一社会信用代码"${dis}>`)}
            ${fld('请款金额（元）*', `<input id="pfAmount" type="number" min="0" step="100" value="${esc(defAmt)}" placeholder="请输入本次请款金额"${dis}>`)}
            ${fld('银行账号 *', `<input id="pfBank" value="${esc(bankAccount)}" placeholder="收款银行账号"${dis}>`)}
          </div>
          <aside class="pay-side">
            <div class="pay-side-title">开票信息测算</div>
            <div class="pay-side-row"><span>设计咨询收入</span><b id="pfIncome">${money2(inc0)}</b></div>
            <div class="pay-side-row"><span>费用</span><b id="pfFee">${money2(fee0)}</b></div>
            <div class="pay-side-row"><span>税率</span><span class="pay-rate"><input id="pfTaxRate" type="number" min="0" max="100" step="0.5" value="${esc(defRate)}"${dis}><em>%</em></span></div>
            <div class="pay-side-hint">设计咨询收入为不含税收入，费用为按税率测算的税额：收入 = 请款金额 ÷ (1 + 税率)，费用 = 请款金额 − 收入。</div>
          </aside>
        </div>
        <div class="pay-op-foot">
          <div class="pay-op-tips">${tip}</div>
          <div class="pay-op-actions">
            <button class="btn btn-line" data-act="pay-op-reset"${canStart ? '' : ' disabled'}>重置</button>
            <button class="btn btn-primary" data-act="pay-start"${(!canStart || active || pendingEdit || !c || !unpaidNodes.length) ? ' disabled' : ''}>发起请款</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  function bindPayOps() {
    const projSel = $('#pfProject');
    if (projSel) projSel.addEventListener('change', () => { ui.payPid = projSel.value; ui.payReqId = ''; render(); });
    const reqSel = $('#pfReqSel');
    if (reqSel) reqSel.addEventListener('change', () => { ui.payReqId = reqSel.value; render(); });
    const amt = $('#pfAmount'), rate = $('#pfTaxRate'), incEl = $('#pfIncome'), feeEl = $('#pfFee');
    function recalc() {
      const a = num(amt && amt.value), r = num(rate && rate.value);
      const inc = r > -100 ? round2(a / (1 + r / 100)) : a;
      const fee = round2(a - inc);
      if (incEl) incEl.textContent = money2(inc);
      if (feeEl) feeEl.textContent = money2(fee);
    }
    if (amt) amt.addEventListener('input', recalc);
    if (rate) rate.addEventListener('input', recalc);
    const nodeSel = $('#pfNode');
    if (nodeSel) nodeSel.addEventListener('change', () => {
      const nd = findPayNode(nodeSel.value);
      if (nd) { if (amt) amt.value = nd.amount; recalc(); }
    });
  }

  function renderPayFlow(payP) {
    const reqs = payRequestsOf(payP.id);
    let req = null;
    if (reqs.length) {
      if (ui.payReqId) req = reqs.filter(r => r.id === ui.payReqId)[0] || null;
      if (!req) req = reqs.filter(r => r.status === '进行中')[0] || reqs.filter(r => r.status === '已退回' || r.status === '已撤回')[0] || reqs[0];
      ui.payReqId = req.id;
    }
    const steps = req ? req.steps : PAY_FLOW_STEPS.map((name, i) => ({ name: name, role: PAY_FLOW_ROLES[i], status: 'pending', by: '', time: '', note: '' }));
    const passed = !!(req && req.status === '已通过');
    const stepsHtml = steps.map((s, i) => {
      const cls = s.status === 'done' ? 's-done' : (s.status === 'active' ? 's-active' : '');
      let meta = '';
      if (s.status === 'done') meta = `${esc(s.by || '系统')}${s.time ? '<br>' + esc(String(s.time).slice(5, 16)) : ''}`;
      else if (s.status === 'active') meta = `待 ${esc(s.role || PAY_FLOW_ROLES[i])} 处理`;
      else meta = esc(s.role || PAY_FLOW_ROLES[i]);
      const dot = s.status === 'done' ? `<span class="pf-check">${ICON.check}</span>` : (i + 1);
      const nm = String(s.name || '').match(/^(.+?)（(.+)）$/);
      const nameHtml = nm ? `${esc(nm[1])}<span class="pf-name-sub">${esc(nm[2])}</span>` : esc(s.name);
      return `<div class="pf-step ${cls}"><div class="pf-dot">${dot}</div><div class="pf-name">${nameHtml}</div><div class="pf-meta">${meta}</div></div>`;
    }).join('');

    const reqSelHtml = reqs.length ? `<label class="pay-req-pick"><span>请款单</span><select id="pfReqSel">${reqs.map(r => `<option value="${esc(r.id)}"${req && r.id === req.id ? ' selected' : ''}>${esc(r.no + ' · ' + r.status)}</option>`).join('')}</select></label>` : '';
    let reqSummary = '', foot = '', histHtml = '';
    if (req) {
      const curIdx = req.steps.findIndex(s => s.status === 'active');
      const curStep = curIdx >= 0 ? req.steps[curIdx] : null;
      const rqNode = req.nid ? findPayNode(req.nid) : null;
      const nodeLabel = req.nodeName || (rqNode ? rqNode.name : '');
      reqSummary = `<div class="pay-req-summary">
        <span>单号 <b class="mono">${esc(req.no)}</b></span>
        <span>合同 <b>${esc(req.contractName)}</b></span>
        ${nodeLabel ? `<span>请款节点 <b>${esc(nodeLabel)}</b>${rqNode ? '（' + esc(rqNode.status) + '）' : ''}</span>` : ''}
        <span>请款金额 <b>${money(req.payAmount)}</b></span>
        <span>请款公司 <b>${esc(req.companyName)}</b></span>
        <span>税率 <b>${esc(req.taxRate)}%</b></span>
        <span>状态 ${badge(req.status)}</span>
      </div>`;
      if (passed) {
        foot = `<div class="pay-flow-foot"><div class="pay-flow-now">流程已办结：开票登记已完成${req.invoiceNo ? `（发票号 <b>${esc(req.invoiceNo)}</b>，开票日期 ${esc(req.invoiceDate || '—')}）` : ''}，请款通过${nodeLabel ? `；请款节点「${esc(nodeLabel)}」已回写实际请款 / 开票信息` : ''}。</div><span class="badge b-green">已通过</span></div>`;
      } else if (req.status === '已退回' || req.status === '已撤回') {
        const ri = req.returnInfo || {};
        const canResub = canRevivePay(req), canVoid = canVoidPay(req);
        const why = req.status === '已退回'
          ? `请款单已退回修改：<b>${esc(ri.reason || '—')}</b>（${esc(ri.by || '—')}${ri.stepName ? ' · ' + esc(ri.stepName) : ''}${ri.time ? ' · ' + esc(String(ri.time).slice(0, 16)) : ''}）`
          : `请款单已由发起人撤回（${esc(String(req.updatedAt || '').slice(0, 16))}）`;
        const btns = [];
        if (canResub) btns.push(`<button class="btn btn-primary" data-act="pay-resubmit" data-id="${esc(req.id)}">修改并重新提交</button>`);
        if (canVoid) btns.push(`<button class="btn btn-line btn-return" data-act="pay-void" data-id="${esc(req.id)}">作废</button>`);
        const howto = canResub ? '修改请款信息并重新提交后，从第 1 步「部门总监审批」重新审批；也可作废后重新发起。' : '等待发起人（本组主管 / 副主管）修改后重新提交，或由院长 / 发起人作废。';
        foot = `<div class="pay-flow-foot"><div class="pay-flow-now">${why}。${howto}</div>${btns.length ? `<div class="pay-op-actions">${btns.join('')}</div>` : ''}</div>`;
      } else if (req.status === '已作废') {
        const vi = req.voidInfo || {};
        foot = `<div class="pay-flow-foot"><div class="pay-flow-now">请款单已作废：<b>${esc(vi.reason || '—')}</b>（${esc(vi.by || '—')}${vi.byRole ? ' · ' + esc(vi.byRole) : ''}${vi.time ? ' · ' + esc(String(vi.time).slice(0, 16)) : ''}）　所绑节点仍为「未请」，可重新发起请款。</div><span class="badge b-grey">已作废</span></div>`;
      } else if (curStep) {
        const allowed = canApprovePayFlow(req, curIdx);
        let btn = '';
        if (allowed) {
          const label = curIdx === 4 ? '登记开票并完成' : '审批通过';
          btn = `<button class="btn btn-primary" data-act="pay-flow-next" data-id="${esc(req.id)}">${label}</button>`;
        }
        if (canWithdrawPay(req)) btn += `<button class="btn btn-line btn-return" data-act="pay-withdraw" data-id="${esc(req.id)}">撤回申请</button>`;
        if (!btn && canVoidPay(req)) btn += `<button class="btn btn-line btn-return" data-act="pay-void" data-id="${esc(req.id)}">作废</button>`;
        const wait = allowed ? `当前节点由你处理（${esc(user.role)}）。` : `等待 <b>${esc(curStep.role || PAY_FLOW_ROLES[curIdx])}</b> 处理；当前登录：${esc(user.role)}（${esc(me.name)}）。`;
        foot = `<div class="pay-flow-foot"><div class="pay-flow-now">当前进度 <b>第 ${curIdx + 1} / 6 步 · ${esc(curStep.name)}</b>　${wait}</div>${btn ? `<div class="pay-op-actions">${btn}</div>` : ''}</div>`;
      }
      const hist = req.history || [];
      if (hist.length) {
        histHtml = `<div class="pf-hist"><div class="pf-hist-title">流转记录（${hist.length}）</div>${hist.map(h => `<div class="pf-hist-row"><span class="pf-hist-t">${esc(String(h.time || '').slice(5, 16))}</span><span class="pf-hist-a">${esc(h.action || '')}${h.step ? ' · ' + esc(h.step) : ''}</span><span class="pf-hist-by">${esc(h.by || '')}${h.byRole ? '（' + esc(h.byRole) + '）' : ''}</span><span class="pf-hist-n">${esc(h.note || '')}</span></div>`).join('')}</div>`;
      }
    } else {
      foot = `<div class="pay-flow-foot"><div class="pay-flow-now">本项目尚未发起请款流程，填写上方操作台并点击「发起请款」后开始计算进度。</div></div>`;
    }
    return `<div class="card pay-flow-card">
      <div class="card-head">
        <div class="card-title">请款流程</div>
        <div class="pay-flow-head-right">${reqSelHtml}</div>
      </div>
      <div class="card-body">
        ${reqSummary}
        <div class="pay-flow-scroll"><div class="pay-flow-steps${passed ? ' passed' : ''}">${stepsHtml}</div></div>
        ${foot}
        ${histHtml}
        <div class="pay-flow-hint">流程顺序：任务开始 → 部门总监审批（设计总监）→ 项目经理审批 → 总裁办审批（院长账号）→ 开票登记（商务部主管 / 院长代）→ 请款通过。第 5 步「开票登记」由商务部主管操作，院长可代操作；请款发起后商务部主管即收到「待开票预告」待办（仅知会，不参与审批，不影响流程进度）。回款到账后由财务或院长在「回款管理」登记。发起请款时须绑定本项目「请款计划」节点并自动带入节点金额；请款通过（开票登记）自动回写节点「已请 / 已开票」，回款足额到账自动回写节点「已回款」（未请 → 已请 → 已开票 → 已回款）。审批人可在审批弹窗内填写原因后点「退回修改」；审批中发起人可「撤回申请」；退回 / 撤回后可「修改并重新提交」（从第 1 步重审）或「作废」，操作全过程写入上方流转记录。切换对应角色账号登录即可推进节点。</div>
      </div>
    </div>`;
  }

  function payReqActiveIdx(req) { return (req && req.steps) ? req.steps.findIndex(s => s.status === 'active') : -1; }
  function payHist(req, action, note, step) {
    if (!req) return;
    if (!Array.isArray(req.history)) req.history = [];
    req.history.push({ time: nowFull(), by: me ? me.name : '系统', byRole: user ? user.role : '', action: action, step: step || '', note: note || '' });
  }
  function canWithdrawPay(req) {
    if (!req || req.status !== '进行中') return false;
    const p = project(req.pid); if (!p) return false;
    return (user.role === '主管' || user.role === '副主管') && isOwn(p) && payReqActiveIdx(req) > 0;
  }
  function canRevivePay(req) {
    if (!req || (req.status !== '已退回' && req.status !== '已撤回')) return false;
    const p = project(req.pid); return !!p && canEditPayment(p);
  }
  function canVoidPay(req) {
    if (!req) return false;
    if (req.status === '进行中') return user.role === '院长';
    return canRevivePay(req) || user.role === '院长';
  }
  function returnPayRequest(req, reason) {
    const idx = payReqActiveIdx(req);
    if (idx < 1 || !canApprovePayFlow(req, idx)) { toast('当前账号无权退回该节点', 'warn'); return false; }
    const step = req.steps[idx], t = nowFull();
    step.status = 'pending'; step.note = '退回：' + reason;
    req.status = '已退回'; req.currentNode = idx; req.updatedAt = t;
    req.returnInfo = { time: t, by: me.name, byRole: user.role, idx: idx, stepName: String(step.name).replace('（商务部主管 / 院长代）', ''), reason: reason };
    payHist(req, '退回修改', reason, req.returnInfo.stepName);
    logAct(`请款流程 ${req.no}：${req.returnInfo.stepName}退回修改（${reason}）`, req.pid);
    saveDB(); render();
    toast(`请款单 ${req.no} 已退回发起人修改（原因：${reason}）`, 'ok');
    return true;
  }
  function withdrawPayRequest(req) {
    if (!canWithdrawPay(req)) { toast('仅本项目主管 / 副主管可在审批中撤回请款单', 'warn'); return; }
    const idx = payReqActiveIdx(req), t = nowFull();
    const stepName = idx >= 0 && req.steps[idx] ? req.steps[idx].name : '';
    if (idx >= 0 && req.steps[idx]) req.steps[idx].status = 'pending';
    req.status = '已撤回'; req.updatedAt = t;
    payHist(req, '撤回申请', '发起人在「' + stepName + '」前撤回，可修改后重新提交或作废', stepName);
    logAct(`请款流程 ${req.no}：发起人撤回申请（原停在「${stepName}」）`, req.pid);
    saveDB(); render();
    toast(`请款单 ${req.no} 已撤回，可修改后重新提交或作废`, 'ok');
  }
  function openVoidPayModal(req) {
    if (!canVoidPay(req)) { toast('当前账号无权作废该请款单', 'warn'); return; }
    openModal({
      title: '作废请款单 · ' + req.no,
      okText: '确认作废',
      body: `<div class="banner warn">作废后该请款单不再参与审批与待回款，记录保留并写入流转记录；所绑定的请款节点仍为「未请」，可重新发起请款。</div>
        <div class="form-grid one">${fld('作废原因 *', `<input id="voidReason" placeholder="如：已与甲方重新约定请款节点 / 重复发起">`)}</div>`,
      onSubmit(root) {
        if (!canVoidPay(req)) { toast('当前账号无权作废该请款单', 'warn'); return false; }
        const reason = ($('#voidReason', root).value || '').trim();
        if (!reason) { toast('请填写作废原因', 'warn'); return false; }
        const idx = payReqActiveIdx(req), t = nowFull();
        if (idx >= 0 && req.steps[idx]) req.steps[idx].status = 'pending';
        req.status = '已作废'; req.updatedAt = t;
        req.voidInfo = { time: t, by: me.name, byRole: user.role, reason: reason };
        payHist(req, '作废', reason, '');
        logAct(`请款流程 ${req.no}：作废（${reason}）`, req.pid);
        saveDB(); render();
        toast(`请款单 ${req.no} 已作废，节点仍为「未请」可重新发起`, 'ok');
      }
    });
  }
  function openResubmitPayModal(req) {
    if (!canRevivePay(req)) { toast('仅本项目主管 / 副主管可修改并重新提交', 'warn'); return; }
    const node = req.nid ? findPayNode(req.nid) : null;
    const maxAmt = node ? num(node.amount) : contractTotal(req.pid);
    const ri = req.returnInfo || {};
    openModal({
      title: '修改并重新提交 · ' + req.no,
      okText: '重新提交',
      body: `<div class="banner info">${req.status === '已退回' ? `退回原因：<b>${esc(ri.reason || '—')}</b>（${esc(ri.by || '—')}${ri.stepName ? ' · ' + esc(ri.stepName) : ''}）` : '发起人撤回后修改，可重新提交'}　·　${node ? `绑定节点「${esc(node.name)}」计划金额 ${money(node.amount)}` : '未绑定节点'}</div>
        <div class="form-grid">
          ${fld('请款金额（元）*', `<input id="rsAmt" type="number" min="0" step="100" value="${esc(req.payAmount)}">`, '不得大于节点计划金额 ' + money(maxAmt))}
          ${fld('税率（%）', `<input id="rsTax" type="number" min="0" max="100" step="0.5" value="${esc(req.taxRate)}">`)}
          ${fld('请款公司名 *', `<input id="rsComp" value="${esc(req.companyName)}">`)}
          ${fld('社会统一编码 *', `<input id="rsCredit" value="${esc(req.creditCode)}">`)}
          ${fld('银行账号 *', `<input id="rsBank" value="${esc(req.bankAccount)}">`)}
        </div>
        <div class="modal-note">重新提交后流程从第 1 步「部门总监审批」重新开始，原审批记录保留在流转记录中。</div>`,
      onSubmit(root) {
        if (!canRevivePay(req)) { toast('仅本项目主管 / 副主管可修改并重新提交', 'warn'); return false; }
        const amt = num($('#rsAmt', root).value), tax = num($('#rsTax', root).value);
        const comp = ($('#rsComp', root).value || '').trim(), credit = ($('#rsCredit', root).value || '').trim(), bank = ($('#rsBank', root).value || '').trim();
        if (!comp || !credit || !bank) { toast('请完整填写请款公司名、社会统一编码与银行账号', 'warn'); return false; }
        if (!(amt > 0)) { toast('请填写大于 0 的请款金额', 'warn'); return false; }
        if (amt > maxAmt + 0.5) { toast('请款金额不得大于节点计划金额 ' + money(maxAmt), 'warn'); return false; }
        if (amt > contractTotal(req.pid) + 0.5) { toast('请款金额不得大于合同总额', 'warn'); return false; }
        if (tax < 0 || tax > 100) { toast('税率应在 0–100% 之间', 'warn'); return false; }
        const prev = req.status, t = nowFull();
        const income = round2(amt / (1 + tax / 100)), fee = round2(amt - income);
        req.payAmount = amt; req.taxRate = tax; req.income = income; req.fee = fee;
        req.companyName = comp; req.creditCode = credit; req.bankAccount = bank;
        req.steps = PAY_FLOW_STEPS.map((name, i) => ({
          name: name, role: PAY_FLOW_ROLES[i],
          status: i === 1 ? 'active' : (i === 0 ? 'done' : 'pending'),
          by: i === 0 ? me.name : '', byRole: i === 0 ? user.role : '',
          time: i === 0 ? t : '', note: i === 0 ? '重新提交请款申请' : ''
        }));
        req.status = '进行中'; req.currentNode = 1; req.updatedAt = t; req.returnInfo = null;
        payHist(req, '重新提交', (prev === '已退回' ? '退回修改后重新提交' : '撤回修改后重新提交') + '：请款金额 ' + money(amt) + '，从第 1 步重新审批', '任务开始');
        logAct(`请款流程 ${req.no}：${prev === '已退回' ? '退回修改后' : '撤回后'}重新提交（${money(amt)}），从第 1 步重新审批`, req.pid);
        saveDB(); render();
        toast(`请款单 ${req.no} 已重新提交，等待部门总监审批`, 'ok');
      }
    });
  }

  function openPayApproveModal(req) {
    const idx = req.steps.findIndex(s => s.status === 'active');
    const step = idx >= 0 ? req.steps[idx] : null;
    if (!step || !canApprovePayFlow(req, idx)) { toast('当前账号无权审批该节点', 'warn'); return; }
    openModal({
      title: step.name + ' · ' + req.no,
      okText: '确认通过',
      extraFoot: `<button class="btn btn-line btn-return" id="payReturnBtn">退回修改</button>`,
      body: `<div class="banner info">请款单 ${esc(req.no)} · ${esc(req.contractName)} · 请款金额 <b>${money(req.payAmount)}</b> · 请款公司 ${esc(req.companyName)}</div>
        <div class="form-grid one">
          ${fld('审批意见 / 退回原因', `<textarea id="pfNote">同意</textarea>`, '「确认通过」默认按「同意」记录；若需退回，请把内容改为退回原因（必填）后点击左下角「退回修改」')}
        </div>`,
      onMount(root) {
        const rb = root.querySelector('#payReturnBtn');
        if (rb) rb.addEventListener('click', () => {
          const reason = ($('#pfNote', root) && $('#pfNote', root).value || '').trim();
          if (!reason || reason === '同意') { toast('退回修改须填写退回原因（请先修改输入框内容）', 'warn'); return; }
          if (returnPayRequest(req, reason)) closeModal();
        });
      },
      onSubmit(root) {
        if (!canApprovePayFlow(req, idx)) { toast('当前账号无权审批该节点', 'warn'); return false; }
        const note = ($('#pfNote', root) && $('#pfNote', root).value || '').trim() || '同意';
        const t = nowFull();
        step.status = 'done'; step.by = me.name; step.byRole = user.role; step.time = t; step.note = note;
        req.currentNode = idx + 1;
        const next = req.steps[req.currentNode];
        if (next) next.status = 'active';
        req.updatedAt = t;
        payHist(req, '审批通过', note, String(step.name).replace('（商务部主管 / 院长代）', ''));
        logAct(`请款流程 ${req.no}：${step.name}通过`, req.pid);
        saveDB(); render();
        toast(`${step.name}已通过${next ? '，进入「' + next.name + '」' : ''}`, 'ok');
        return true;
      }
    });
  }

  function openPayInvoiceModal(req) {
    const step = req.steps[4];
    if (!canApprovePayFlow(req, 4)) { toast('当前账号无权进行开票登记', 'warn'); return; }
    openModal({
      title: '开票登记 · ' + req.no,
      okText: '确认开票并通过',
      body: `<div class="banner info">请款单 ${esc(req.no)} · 请款金额 <b>${money(req.payAmount)}</b> · 税率 ${esc(req.taxRate)}% · 设计咨询收入 ${money(req.income)} · 费用 ${money(req.fee)}</div>
        <div class="form-grid one">
          ${fld('发票号码 *', `<input id="pfInvNo" placeholder="请输入发票号码">`)}
          ${fld('开票日期 *', `<input id="pfInvDate" type="date" value="${today()}">`)}
          ${fld('开票备注', `<input id="pfInvRemark" placeholder="选填，如开票金额、备注">`)}
        </div>
        <div class="modal-note" style="padding-top:10px">开票登记由商务部主管操作，院长可代操作；完成登记后请款自动通过，并生成待回款记录。</div>`,
      onSubmit(root) {
        if (!canApprovePayFlow(req, 4)) { toast('当前账号无权进行开票登记', 'warn'); return false; }
        const no = ($('#pfInvNo', root) && $('#pfInvNo', root).value || '').trim();
        const date = ($('#pfInvDate', root) && $('#pfInvDate', root).value || '').trim();
        if (!no || !date) { toast('请填写发票号码与开票日期', 'warn'); return false; }
        const t = nowFull();
        step.status = 'done'; step.by = me.name; step.byRole = user.role; step.time = t; step.note = '发票号 ' + no;
        if (req.steps[4]) req.steps[4].name = PAY_FLOW_STEP_INVOICE;
        req.invoiceNo = no; req.invoiceDate = date;
        const pass = req.steps[5];
        pass.status = 'done'; pass.by = '系统'; pass.byRole = '系统'; pass.time = t; pass.note = '请款通过';
        req.status = '已通过'; req.currentNode = 5; req.updatedAt = t;
        syncPayNodeByReq(req);
        const wbNode = req.nid ? findPayNode(req.nid) : null;
        payHist(req, '开票登记', '发票号 ' + no + '，开票日期 ' + date, '开票登记');
        payHist(req, '请款通过', wbNode ? '节点「' + wbNode.name + '」回写为「' + wbNode.status + '」' : '请款通过，生成待回款', '请款通过');
        logAct(`请款流程 ${req.no}：开票登记（${no}），请款通过${wbNode ? `；节点「${wbNode.name}」回写为${wbNode.status}` : ''}`, req.pid);
        saveDB(); render();
        toast(`开票登记已完成，请款通过；已生成待回款记录${wbNode ? `，请款节点已回写为「${wbNode.status}」` : ''}，待财务登记到账`, 'ok');
        return true;
      }
    });
  }

  function startPayFlow() {
    const p = project(ui.payPid);
    if (!p) return;
    if (!canEditPayment(p)) { toast('仅本项目主管 / 副主管可发起请款', 'warn'); return; }
    const c = contractOf(p.id);
    if (!c) { toast('请先由商务部录入主合同，再发起请款', 'warn'); return; }
    if (activePayRequestOf(p.id)) { toast('该项目已有进行中的请款流程，请先完成审批', 'warn'); return; }
    const pend = payRequestsOf(p.id).filter(r => r.status === '已退回' || r.status === '已撤回')[0];
    if (pend) { toast(`本项目存在待处理的请款单 ${pend.no}（${pend.status}），请先在「请款流程」中修改并重新提交或作废`, 'warn'); return; }
    const nodeSel = $('#pfNode');
    const node = nodeSel && nodeSel.value ? findPayNode(nodeSel.value) : null;
    if (!node || node.pid !== p.id) { toast('请选择本项目的请款节点（请款计划中没有「未请」节点时，请先在项目详情新增节点）', 'warn'); return; }
    if (node.status !== '未请') { toast(`请款节点「${node.name}」当前状态为「${node.status}」，不可重复发起请款`, 'warn'); return; }
    const comp = ($('#pfCompany') && $('#pfCompany').value || '').trim();
    const credit = ($('#pfCredit') && $('#pfCredit').value || '').trim();
    const bank = ($('#pfBank') && $('#pfBank').value || '').trim();
    const amt = num($('#pfAmount') && $('#pfAmount').value);
    const tax = num($('#pfTaxRate') && $('#pfTaxRate').value);
    if (!comp || !credit || !bank) { toast('请完整填写请款公司名、社会统一编码与银行账号', 'warn'); return; }
    if (!(amt > 0)) { toast('请填写大于 0 的请款金额', 'warn'); return; }
    if (amt > num(node.amount) + 0.5) { toast('请款金额不得大于所选节点计划金额 ' + money(node.amount) + '（如需调整请修改请款计划节点）', 'warn'); return; }
    if (amt > contractTotal(p.id) + 0.5) { toast('请款金额不得大于合同总额 ' + money(contractTotal(p.id)), 'warn'); return; }
    if (tax < 0 || tax > 100) { toast('税率应在 0–100% 之间', 'warn'); return; }
    const now = nowFull();
    const income = round2(amt / (1 + tax / 100));
    const fee = round2(amt - income);
    const steps = PAY_FLOW_STEPS.map((name, i) => ({
      name: name, role: PAY_FLOW_ROLES[i],
      status: i === 0 ? 'done' : (i === 1 ? 'active' : 'pending'),
      by: i === 0 ? me.name : '', byRole: i === 0 ? user.role : '',
      time: i === 0 ? now : '', note: i === 0 ? '发起请款申请' : ''
    }));
    const req = {
      id: 'qk_' + Date.now(), no: nextNo('QK', db.payRequests.map(r => r.no)), pid: p.id, contractId: c.id,
      nid: node.id, nodeName: node.name,
      contractName: c.name, contractAmount: contractTotal(p.id),
      companyName: comp, creditCode: credit, bankAccount: bank,
      payAmount: amt, taxRate: tax, income: income, fee: fee,
      status: '进行中', currentNode: 1, createdAt: now, updatedAt: now,
      by: user.personId, byName: me.name, history: [],
      steps: steps, invoiceNo: '', invoiceDate: ''
    };
    payHist(req, '发起请款', '绑定节点「' + node.name + '」，请款金额 ' + money(amt), '任务开始');
    db.payRequests.push(req);
    db.payProfile = { companyName: comp, creditCode: credit, bankAccount: bank };
    saveDB();
    logAct(`发起请款流程 ${req.no}（${money(amt)} · 节点「${node.name}」）`, p.id);
    ui.payReqId = req.id;
    render();
    toast(`请款流程已发起并绑定节点「${node.name}」，等待部门总监审批；已向商务部主管推送「待开票预告」待办`, 'ok');
  }

  function pagePayments() {
    ensurePayExtras();
    const ps = visibleProjects(user);
    const dSel = fv('pay_dept'), sSel = fv('pay_status'), oSel = fv('pay_over');
    const list = [];
    ps.forEach(p => {
      if (dSel && p.dept !== dSel) return;
      payNodesOf(p.id).forEach(n => {
        const od = isPayOverdue(n);
        if (sSel && n.status !== sSel) return;
        if (oSel === 'overdue' && !od) return;
        list.push({ p, n, od });
      });
    });
    list.sort((a, b) => {
      if (a.od !== b.od) return a.od ? -1 : 1;
      return (a.n.planDate || '9999') < (b.n.planDate || '9999') ? -1 : 1;
    });
    let planSum = 0, paid = 0, inv = 0, odSum = 0, odCnt = 0;
    list.forEach(x => {
      planSum += num(x.n.amount);
      paid += x.n.actualPayAmount === '' ? 0 : num(x.n.actualPayAmount);
      inv += x.n.invoiceAmount === '' ? 0 : num(x.n.invoiceAmount);
      if (x.od) { odCnt++; odSum += num(x.n.amount); }
    });
    const rows = list.map(x => {
      const p = x.p, n = x.n, od = x.od, odDays = od ? -diffDays(today(), n.planDate) : 0;
      return `<tr class="${od ? 'row-danger' : ''}">
        <td><a class="link" href="#/project/${p.id}/payments">${esc(p.name)}</a><div class="td-sub">${esc(p.code)} · ${esc(dept(p.dept).name)}</div></td>
        <td>${esc(n.name)}</td>
        <td>${esc(n.planDate || '—')}${od ? `<div class="td-sub" style="color:var(--danger)">已逾期 ${odDays} 天</div>` : ''}</td>
        <td class="num">${money(n.amount)}</td>
        <td>${badge(n.status)}</td>
        <td class="ops"><a class="link" href="#/project/${p.id}/payments">查看</a></td>
      </tr>`;
    }).join('');
    let payP = ui.payPid ? project(ui.payPid) : null;
    if (!payP || ps.indexOf(payP) < 0 || !contractOf(payP.id)) payP = ps.filter(x => contractOf(x.id))[0] || ps[0] || null;
    if (payP) ui.payPid = payP.id; else ui.payPid = '';
    const payOpsHtml = payP ? renderPayOps(ps, payP) : '';
    const payFlowHtml = payP ? renderPayFlow(payP) : '';
    return `<div class="stats">
        ${statCard('计划请款总额', money(planSum), `共 ${list.length} 期节点`, 'blue', 'list')}
        ${statCard('已请金额', money(paid), '含已开票 / 已回款', 'green', 'yuan')}
        ${statCard('已开票金额', money(inv), '按开票金额合计', 'violet', 'file')}
        ${statCard('逾期节点', `${odCnt} 期`, `涉及金额 ${money(odSum)}`, odCnt ? 'red' : 'green', 'bell')}
      </div>
      ${payOpsHtml}
      ${payFlowHtml}
      <div class="card filter-bar" style="margin-top:16px">
        <select data-filter="pay_dept">${opts([{ v: '', l: '全部方案部门' }, { v: 'd1', l: '设计一部' }, { v: 'd2', l: '设计二部' }, { v: 'd3', l: '设计三部' }], dSel)}</select>
        <select data-filter="pay_status">${opts([{ v: '', l: '全部状态' }, { v: '未请', l: '未请' }, { v: '已请', l: '已请' }, { v: '已开票', l: '已开票' }, { v: '已回款', l: '已回款' }], sSel)}</select>
        <select data-filter="pay_over">${opts([{ v: '', l: '全部节点' }, { v: 'overdue', l: '仅看逾期' }], oSel)}</select>
        <button class="btn btn-primary" data-act="apply-filter">查询</button>
        <button class="btn btn-line" data-act="reset-filter">重置</button>
        <span class="spacer"></span><span class="fb-count">共 ${list.length} 期</span>
      </div>
      <div class="card"><div class="card-head"><div class="card-title">请款节点总览</div><span class="fb-count">共 ${list.length} 期</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>项目</th><th>请款节点</th><th>计划请款</th><th class="num">金额</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6"><div class="empty">没有符合条件的请款节点</div></td></tr>'}</tbody>
      </table></div></div></div>`;
  }

  function pageReceipts() {
    ensurePayExtras();
    const ps = visibleProjects(user);
    const pids = ps.map(p => p.id);
    const dSel = fv('rc_dept'), sSel = fv('rc_state'), kSel = (fv('rc_kw') || '').trim();
    const reqs = approvedRequests().filter(r => pids.indexOf(r.pid) >= 0).map(req => {
      const p = project(req.pid) || { id: '', name: '—', dept: '', client: '' };
      const got = receivedOfReq(req.id), un = Math.max(0, num(req.payAmount) - got);
      return { req: req, p: p, got: got, un: un, st: receivableStatus(req) };
    }).filter(x => {
      if (dSel && x.p.dept !== dSel) return false;
      if (sSel && x.st !== sSel) return false;
      if (kSel && ((x.p.name || '') + x.req.no + (x.req.invoiceNo || '')).indexOf(kSel) < 0) return false;
      return true;
    }).sort((a, b) => {
      const da = a.req.invoiceDate || '', db2 = b.req.invoiceDate || '';
      return da < db2 ? 1 : (da > db2 ? -1 : 0);
    });
    const recs = db.receipts.filter(r => pids.indexOf(r.pid) >= 0).filter(r => {
      const p = project(r.pid) || {};
      if (dSel && p.dept !== dSel) return false;
      if (kSel && ((p.name || '') + r.no + (r.payer || '') + (r.qkno || '')).indexOf(kSel) < 0) return false;
      return true;
    }).sort((a, b) => (a.date < b.date ? 1 : -1));
    const totalRecv = reqs.reduce((s, x) => s + num(x.req.payAmount), 0);
    const totalGot = reqs.reduce((s, x) => s + x.got, 0);
    const totalUn = reqs.reduce((s, x) => s + x.un, 0);
    const totalRm = recs.reduce((s, r) => s + num(r.amount), 0);
    const rcRate = totalRecv ? Math.round(totalGot / totalRecv * 1000) / 10 : 0;
    const canReg = canRegisterReceipt();
    const reqRows = reqs.map(x => {
      const req = x.req;
      const age = req.invoiceDate ? Math.max(0, diffDays(req.invoiceDate, today())) : 0;
      let op = '<span class="td-sub">—</span>';
      if (canReg && x.un > 0.5) op = `<button class="btn btn-primary btn-sm" data-act="rc-register" data-id="${esc(req.id)}">登记回款</button>`;
      else if (x.un <= 0.5) op = '<span class="td-sub">已回款</span>';
      return `<tr class="${x.un > 0.5 && age > 30 ? 'row-danger' : ''}">
        <td class="mono">${esc(req.no)}<div class="td-sub" style="font-family:inherit">${esc(x.p.name)}</div></td>
        <td>${esc(req.invoiceDate || '—')}<div class="td-sub">${esc(req.invoiceNo || '—')}</div></td>
        <td class="num">${money(req.payAmount)}</td>
        <td class="num">${money(x.got)}</td>
        <td class="num"><b>${x.un > 0.5 ? money(x.un) : '—'}</b>${x.un > 0.5 && age ? `<div class="td-sub">挂账 ${age} 天</div>` : ''}</td>
        <td>${badge(x.st)}</td>
        <td class="ops">${op}</td>
      </tr>`;
    }).join('');
    const recRows = recs.map(r => {
      const p = project(r.pid) || { name: '—', dept: '' };
      return `<tr>
        <td class="mono">${esc(r.no)}</td>
        <td><a class="link" href="#/project/${esc(r.pid)}/receipts">${esc(p.name)}</a><div class="td-sub">${esc(dept(p.dept).name)}</div></td>
        <td>${esc(r.date)}</td>
        <td class="num"><b>${money(r.amount)}</b></td>
        <td>${esc(r.payer || '—')}</td>
        <td>${esc(r.method || '—')}</td>
        <td class="mono">${esc(r.serial || '—')}</td>
        <td class="mono">${esc(r.qkno || '—')}</td>
        <td>${esc(person(r.by).name)}</td>
      </tr>`;
    }).join('');
    return `<div class="stats">
        ${statCard('累计回款', money(totalRm), `回款台账共 ${recs.length} 笔到账`, 'green', 'yuan')}
        ${statCard('请款通过（应收）', money(totalRecv), `${reqs.length} 张已通过请款单`, 'blue', 'list')}
        ${statCard('待回款', money(totalUn), totalUn > 0.5 ? '已开票未到账，待财务确认' : '全部到账', totalUn > 0.5 ? 'amber' : 'green', 'bell')}
        ${statCard('回款率', rcRate + '%', '已到账 ÷ 请款通过金额', rcRate >= 100 ? 'green' : 'violet', 'chart')}
      </div>
      <div class="card filter-bar">
        <select data-filter="rc_dept">${opts([{ v: '', l: '全部方案部门' }, { v: 'd1', l: '设计一部' }, { v: 'd2', l: '设计二部' }, { v: 'd3', l: '设计三部' }], dSel)}</select>
        <select data-filter="rc_state">${opts([{ v: '', l: '全部回款状态' }, { v: '待回款', l: '待回款' }, { v: '部分回款', l: '部分回款' }, { v: '已回款', l: '已回款' }], sSel)}</select>
        <input type="text" data-filter="rc_kw" placeholder="项目 / 请款单 / 发票号 / 付款方" value="${esc(kSel)}">
        <button class="btn btn-primary" data-act="apply-filter">查询</button>
        <button class="btn btn-line" data-act="reset-filter">重置</button>
        <span class="spacer"></span><span class="fb-count">待回款 ${reqs.length} 张 · 回款 ${recs.length} 笔</span>
      </div>
      <div class="card" style="margin-bottom:16px"><div class="card-head"><div class="card-title">待回款（接在请款计划之后：请款通过 → 开票登记 → 公对公到账）</div></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
          <thead><tr><th>请款单 / 项目</th><th>开票日期 / 发票号</th><th class="num">请款金额</th><th class="num">已到账</th><th class="num">未到账</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>${reqRows || '<tr><td colspan="7"><div class="empty">暂无待回款记录；请款流程走到「请款通过」后自动生成</div></td></tr>'}</tbody>
        </table></div></div></div>
      <div class="card"><div class="card-head"><div class="card-title">回款台账（公对公到账，财务登记）</div><span class="fb-count">共 ${recs.length} 笔 · 合计 ${money(totalRm)}</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
          <thead><tr><th>回款编号</th><th>项目</th><th>到账日期</th><th class="num">到账金额</th><th>付款方（打款方）</th><th>到账方式</th><th>银行流水号</th><th>关联请款单</th><th>登记人</th></tr></thead>
          <tbody>${recRows || '<tr><td colspan="9"><div class="empty">暂无回款记录</div></td></tr>'}</tbody>
        </table></div></div></div>`;
  }

  function pageOutput() {
    ensurePayExtras();
    const cfg = outCfg();
    const year = yearNow();
    const deptsVis = visibleOutputDepts();
    const units = outputUnits(year).filter(u => deptsVis.indexOf(u.deptId) >= 0);
    if (!units.length) return `<div class="card"><div class="empty">当前角色无权查看产值核算</div></div>`;
    const sumBy = (arr, k) => arr.reduce((s, x) => s + k(x), 0);
    const totalTarget = sumBy(units, u => u.target);
    const totalPool = sumBy(units, u => u.pool);
    const totalNet = sumBy(units, u => u.calc.net);
    const totalAlloc = sumBy(units.filter(u => u.type === 'plan'), u => u.allocated);
    const totalUnalloc = sumBy(units.filter(u => u.type === 'plan'), u => u.unalloc);
    const totalRate = totalTarget ? totalPool / totalTarget : 0;
    const rateCls = totalRate >= 1 ? 'green' : (totalRate >= 0.8 ? 'amber' : 'red');
    const canCfg = canEditOutputCfg();
    const unitRows = units.map(u => {
      const pct = Math.max(0, Math.min(100, Math.round(u.rate * 100)));
      const warn = u.bonus.alert ? ' <span class="badge b-red">优化预警</span>' : '';
      const allocCells = u.type === 'plan'
        ? `<td class="num">${money(u.allocated)}</td><td class="num">${u.unalloc > 0.5 ? money(u.unalloc) : '—'}</td>`
        : '<td class="num"><span class="td-sub">负责人分配</span></td><td class="num">—</td>';
      const bonusCell = u.bonus.coeff > 0
        ? `${money(u.salary)} × ${u.bonus.coeff.toFixed(1)}<div class="td-sub">合计 ${money(u.bonusTotal)}</div>`
        : '<span class="td-sub">不发</span>';
      return `<tr class="${u.bonus.alert ? 'row-danger' : ''}">
        <td style="min-width:158px"><b class="nw" style="font-weight:500">${esc(u.name)}</b>${u.type === 'drawing' ? ' <span class="badge b-violet">附属</span>' : ''}<div class="td-sub">${esc(u.sub)}</div></td>
        <td class="num">${u.headcount} 人</td>
        <td class="num">${money(u.target)}</td>
        <td class="num"><b>${money(u.pool)}</b></td>
        <td style="min-width:130px"><div class="prog" style="margin:0 0 3px"><i style="width:${pct}%;${u.rate >= 1 ? '' : 'background:#b58c56'}"></i></div><span class="td-sub" style="margin:0">${(u.rate * 100).toFixed(1)}%</span></td>
        <td><span class="badge b-${u.bonus.cls}">${esc(u.bonus.tier)}</span>${warn}</td>
        <td class="num">${money(u.calc.net)}</td>
        ${allocCells}
        <td class="num">${bonusCell}</td>
      </tr>`;
    }).join('');
    const detRows = units.map(u => {
      const c = u.calc;
      return `<tr>
        <td class="nw"><b style="font-weight:500">${esc(u.name)}</b></td>
        <td class="num">${money(c.gross)}</td>
        <td class="num">${money(c.exVat)}</td>
        <td class="num">${money(c.vat + c.surcharge)}</td>
        <td class="num">−${money(c.qualify)}</td>
        <td class="num">−${money(c.admin)}</td>
        <td class="num">−${money(c.deptFee)}</td>
        <td class="num">−${money(c.union)}</td>
        <td class="num">−${money(c.bad)}</td>
        <td class="num"><b>${money(c.net)}</b></td>
        <td class="num">${c.gross ? (c.net / c.gross * 100).toFixed(1) + '%' : '—'}</td>
      </tr>`;
    }).join('');
    const myUnit = units.filter(u => u.type === 'plan' && canAllocateOutput(u.deptId))[0];
    const allocBtn = myUnit ? `<button class="btn btn-primary btn-sm" data-act="alloc-output" data-dept="${esc(myUnit.deptId)}">+ 二次分配（未分配 ${money(myUnit.unalloc)}）</button>` : '';
    const alList = (db.allocations || []).filter(a => deptsVis.indexOf(a.dept) >= 0).sort((a, b) => (a.date < b.date ? 1 : -1));
    const alRows = alList.map(a => `<tr>
        <td class="mono">${esc(a.id)}</td>
        <td>${esc(dept(a.dept).name)}</td>
        <td>${esc(person(a.to).name)} <span class="badge b-${person(a.to).role === '主管' ? 'blue' : 'violet'}">${esc(person(a.to).role)}</span></td>
        <td class="num"><b>${money(a.amount)}</b></td>
        <td>${esc(a.note || '—')}</td>
        <td>${esc(person(a.by).name)}</td>
        <td>${esc(a.date)}</td>
      </tr>`).join('');
    return `<div class="stats">
        ${statCard('回款目标', money(totalTarget), `${units.reduce((s, u) => s + u.headcount, 0)} 人 × ${money(cfg.perCapitaTarget)}/人`, 'blue', 'list')}
        ${statCard('实际回款（计入产值池）', money(totalPool), `回款按 方案组 ${cfg.split.plan}% / 施工图组 ${cfg.split.drawing}% 拆分`, 'green', 'yuan')}
        ${statCard('回款达成率', (totalRate * 100).toFixed(1) + '%', `目标 ${money(totalTarget)} · 当前 ${money(totalPool)}`, rateCls, 'chart')}
        ${statCard('净产值（扣除后）', money(totalNet), `已二次分配 ${money(totalAlloc)} · 未分配 ${money(totalUnalloc)}`, 'violet', 'file')}
      </div>
      <div class="banner info">核算口径（${year} 年度）：目标 = 人数 × 人均回款 ${money(cfg.perCapitaTarget)}；回款按 方案组 ${cfg.split.plan}% / 附属施工图组 ${cfg.split.drawing}% 拆分；净产值 = 回款 − 增值税及附加 − 资质费 ${cfg.fees.qualify}% − 院管理费 ${cfg.fees.admin}% − 部门经费 ${cfg.fees.dept}% − 残保金/工会 ${cfg.fees.union}% − 坏账准备 ${cfg.fees.bad}%（均按不含税收入计，不扣企业所得税）。年终奖按达成率<strong>整档</strong>计算（不累进）：≥${cfg.bonus.t1}% 发 1 个月工资 ×${cfg.bonus.c1}；≥${cfg.bonus.t2}% ×${cfg.bonus.c2}；≥${cfg.bonus.t3}% ×${cfg.bonus.c3}；低于 ${cfg.bonus.t1}% 不发；低于 ${cfg.bonus.optimizeBelow}% 列入人员优化观察名单。</div>
      <div class="card"><div class="card-head"><div class="card-title">部门 / 组 回款达成与年终奖测算</div>${canCfg ? '<button class="btn btn-line btn-sm" data-act="open-output-cfg">参数设置</button>' : ''}</div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl min-wide">
          <thead><tr><th>核算单元</th><th class="num">人数</th><th class="num">回款目标</th><th class="num">回款池</th><th>达成率</th><th>档位</th><th class="num">净产值</th><th class="num">已二次分配</th><th class="num">未分配净产值</th><th class="num">年终奖测算<div class="th-w">整档系数 / 人均 · 合计</div></th></tr></thead>
          <tbody>${unitRows}</tbody>
        </table></div></div></div>
      <div class="card section-gap"><div class="card-head"><div class="card-title">扣除测算明细（按当前费率，不含企业所得税）</div></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl min-wide">
          <thead><tr><th>核算单元</th><th class="num">回款池</th><th class="num">不含税收入</th><th class="num">增值税及附加</th><th class="num">资质费</th><th class="num">院管理费</th><th class="num">部门经费</th><th class="num">残保金/工会</th><th class="num">坏账准备</th><th class="num">净产值</th><th class="num">净产值率</th></tr></thead>
          <tbody>${detRows}</tbody>
        </table></div></div></div>
      <div class="card section-gap"><div class="card-head"><div class="card-title">部门内二次分配（设计总监 → 主管 / 副主管）</div>${allocBtn}</div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
          <thead><tr><th>分配编号</th><th>部门</th><th>归属对象</th><th class="num">分配金额</th><th>说明</th><th>设计总监</th><th>分配日期</th></tr></thead>
          <tbody>${alRows || '<tr><td colspan="7"><div class="empty">暂无二次分配记录</div></td></tr>'}</tbody>
        </table></div></div>
        <div class="card-body"><div class="modal-note" style="padding-top:0">二次分配从本部门净产值中支出，累计不得超过净产值；施工图组由施工图部负责人按组二次分配（本期核算到组，不在此表分到个人）。</div></div></div>`;
  }

  /* 分页工具：每页条数 + 页码窗口（首页 / 末页 / 当前页 ±1，其余折叠为 …） */
  const PAGE_SIZE = 20;
  function pageWindow(pages, page) {
    const out = [];
    const push = n => { if (out[out.length - 1] !== n) out.push(n); };
    if (pages <= 7) { for (let i = 1; i <= pages; i++) push(i); return out; }
    push(1);
    if (page > 4) out.push('...');
    for (let i = Math.max(2, page - 1); i <= Math.min(pages - 1, page + 1); i++) push(i);
    if (page < pages - 3) out.push('...');
    push(pages);
    return out;
  }
  function pagerHtml(total, page, size, act) {
    if (!total) return '';
    const pages = Math.max(1, Math.ceil(total / size));
    const nums = pageWindow(pages, page).map(n => n === '...'
      ? '<span class="pg-gap">…</span>'
      : `<button class="pg-btn${n === page ? ' on' : ''}" data-act="${act}" data-page="${n}"${n === page ? ' aria-current="page"' : ''}>${n}</button>`).join('');
    return `<div class="pager">
        <span class="pager-info">共 ${total} 条 · 每页 ${size} 条 · 第 ${page} / ${pages} 页</span>
        <span class="pager-btns">
          <button class="pg-btn pg-prev" data-act="${act}" data-page="${page - 1}"${page <= 1 ? ' disabled' : ''}>上一页</button>
          ${nums}
          <button class="pg-btn pg-next" data-act="${act}" data-page="${page + 1}"${page >= pages ? ' disabled' : ''}>下一页</button>
        </span>
      </div>`;
  }

  function pageSchedule() {
    const ps = visibleProjects(user);
    const sSel = fv('sc_status'), dSel = fv('sc_dept');
    const list = [];
    ps.forEach(p => {
      if (dSel && p.dept !== dSel) return;
      schNodesOf(p.id).forEach(n => {
        const st = schStatus(n);
        if (sSel && st !== sSel) return;
        list.push({ p, n, st });
      });
    });
    list.sort((a, b) => {
      const rank = { '已延期': 0, '进行中': 1, '未排期': 2, '已完成': 3 };
      if (rank[a.st] !== rank[b.st]) return rank[a.st] - rank[b.st];
      return (a.n.planDate || '9999') < (b.n.planDate || '9999') ? -1 : 1;
    });
    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    let page = Math.max(1, Math.min(pages, Number(ui.schPage) || 1));
    ui.schPage = page;
    const pageList = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const rows = pageList.map(x => {
      const late = x.st === '已延期' ? diffDays(x.n.planDate, today()) : 0;
      return `<tr class="${x.st === '已延期' ? 'row-danger' : ''}">
        <td><a class="link" href="#/project/${x.p.id}/schedule">${esc(x.p.name)}</a></td>
        <td>${esc(x.n.name)}</td>
        <td>${esc(x.n.type)}</td>
        <td>${esc(x.n.owner)}</td>
        <td>${esc(x.n.planDate || '—')}</td>
        <td>${esc(x.n.actualDate || '—')}</td>
        <td>${badge(x.st)}</td>
        <td class="num">${late ? `<span class="neg">${late} 天</span>` : '—'}</td>
        <td class="ops"><a class="link" href="#/project/${x.p.id}/schedule">查看</a></td>
      </tr>`;
    }).join('');
    return `<div class="card filter-bar">
        <select data-filter="sc_dept">${opts([{ v: '', l: '全部方案部门' }, { v: 'd1', l: '设计一部' }, { v: 'd2', l: '设计二部' }, { v: 'd3', l: '设计三部' }], dSel)}</select>
        <select data-filter="sc_status">${opts([{ v: '', l: '全部状态' }, { v: '已延期', l: '已延期' }, { v: '进行中', l: '进行中' }, { v: '未排期', l: '未排期' }, { v: '已完成', l: '已完成' }], sSel)}</select>
        <button class="btn btn-primary" data-act="apply-filter">查询</button>
        <button class="btn btn-line" data-act="reset-filter">重置</button>
        <span class="spacer"></span><span class="fb-count">共 ${list.length} 个节点</span>
      </div>
      ${schGanttCard()}
      <div class="sch-fold">
        <div class="sch-fold-toggle${ui.schFold ? ' open' : ''}" data-act="toggle-sch-fold"><span class="caret">▶</span>排期节点明细表（${total} 条）</div>
        ${ui.schFold ? `<div class="sch-fold-body card"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>项目</th><th>节点</th><th>类型</th><th>负责</th><th>计划完成</th><th>实际完成</th><th>状态</th><th class="num">延期</th><th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9"><div class="empty">${total ? '本页没有数据' : '没有符合条件的排期节点'}</div></td></tr>`}</tbody>
      </table></div>${pagerHtml(total, page, PAGE_SIZE, 'sch-page')}</div>` : ''}
      </div>`;
  }

  /* ==================== 甘特图模块 ==================== */
  let schGantt = null;          // frappe-gantt 实例
  let schGanttDraft = {};       // 拖动草稿：nodeId -> { start?, end? }
  let schGanttPending = null;   // 待确认的节点 id
  let _schLabelCtx = null;

  function schGanttProjects() {
    const ps = visibleProjects(user);
    const dSel = fv('sc_dept');
    return ps.filter(p => !dSel || p.dept === dSel);
  }
  /* 受「项目」下拉与部门筛选约束的项目集合（单项目视图，无总览） */
  function schGanttActiveProjects() {
    const ps = schGanttProjects();
    if (ui.schProj) return ps.filter(p => p.id === ui.schProj);
    return ps.length ? [ps[0]] : [];
  }
  /* 节点状态 → 甘特图三色 class */
  function schGanttCls(n) {
    const st = schStatus(n);
    if (st === '已完成') return 'st-done';
    if (st === '已延期') return 'st-late';
    return 'st-doing'; // 进行中
  }
  /* 构建甘特图任务：start = 上一节点 planDate（首节点 planDate - 14 天），end = planDate */
  function schGanttTasks() {
    const list = [];
    schGanttActiveProjects().forEach(p => {
      const ns = schNodesOf(p.id).filter(n => n.planDate).sort((a, b) => (a.planDate < b.planDate ? -1 : 1));
      if (!ns.length) return;
      let prev = null, minS = null, maxE = null;
      ns.forEach(n => {
        let start = prev ? prev.planDate : addDaysStr(n.planDate, -14);
        let end = n.planDate;
        if (minS === null || start < minS) minS = start;
        if (maxE === null || end > maxE) maxE = end;
        list.push({ id: n.id, name: n.name, start: start, end: end, progress: 0, custom_class: schGanttCls(n), node: n, isSum: false });
        prev = n;
      });
      list.unshift({ id: 'sum_' + p.id, name: p.code + ' ' + p.name, start: minS, end: maxE, progress: 0, custom_class: 'proj-sum', node: null, isSum: true, p: p });
    });
    return list;
  }
  function addDaysStr(dateStr, days) {
    const d = parseDate(dateStr); d.setDate(d.getDate() + days); return ymd(d);
  }
  function schGanttTextPx(txt, fs) {
    if (!_schLabelCtx) { const c = document.createElement('canvas'); _schLabelCtx = c.getContext('2d'); }
    _schLabelCtx.font = '500 ' + fs + 'px "MiSans","HarmonyOS Sans SC","PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';
    return _schLabelCtx.measureText(txt).width;
  }
  function schGanttFitLabels() {
    if (!schGantt) return;
    const bars = schGantt.$svg && schGantt.$svg.querySelectorAll('.bar-wrapper');
    if (!bars || !bars.length) return;
    const pad = 8, gap = 6, fs = 13.5;
    bars.forEach(w => {
      const label = w.querySelector('.bar-label'), bar = w.querySelector('.bar');
      if (!label || !bar) return;
      let full = label.getAttribute('data-full');
      if (!full) { full = label.textContent; label.setAttribute('data-full', full); }
      if (!full) return;
      const bw = bar.getBBox ? bar.getBBox().width : 0;
      if (bw <= 0) return;
      const bx = bar.getBBox ? bar.getBBox().x : 0;
      label.setAttribute('x', bx + pad);
      const maxW = bw - pad * 2 - gap;
      let txt = full;
      if (schGanttTextPx(full, fs) > maxW) {
        const chars = Array.from(full);
        for (let i = chars.length; i > 0; i--) {
          const t = chars.slice(0, i).join('') + '…';
          if (schGanttTextPx(t, fs) <= maxW) { txt = t; break; }
        }
        if (txt === full) txt = Array.from(full)[0] + '…';
      }
      if (label.textContent !== txt) label.textContent = txt;
      label.setAttribute('title', full);
    });
  }
  function schGanttPopup(ctx) {
    const t = ctx.task;
    if (t.isSum) {
      const p = t.p;
      if (!p) return false;
      const ns = schNodesOf(p.id).filter(n => n.planDate);
      const done = ns.filter(n => n.actualDate).length, late = ns.filter(n => schStatus(n) === '已延期').length;
      ctx.set_title(esc(p.name));
      ctx.set_subtitle(esc(p.code) + ' · ' + esc(dept(p.dept).name) + ' · 主管 ' + esc(person(p.zg).name) + ' / 副主管 ' + esc(person(p.fzg).name));
      ctx.set_details(
        '<div class="sch-pp-row"><span>项目阶段</span><b>' + esc(p.status) + '</b></div>' +
        '<div class="sch-pp-row"><span>排期节点</span><b>' + done + ' / ' + ns.length + ' 已完成' + (late ? ' · 延期 ' + late : '') + '</b></div>' +
        '<div class="sch-pp-row"><span>计划跨度</span><b>' + esc(t.start) + ' → ' + esc(t.end) + '</b></div>'
      );
      return;
    }
    const n = t.node;
    if (!n) return false;
    const st = schStatus(n);
    const tagCls = st === '已完成' ? 't-done' : (st === '已延期' ? 't-late' : 't-doing');
    ctx.set_title(esc(n.name) + '<span class="sch-pp-tag ' + tagCls + '">' + esc(st) + '</span>');
    ctx.set_subtitle(esc(n.owner) + ' · ' + esc(n.type));
    ctx.set_details(
      '<div class="sch-pp-row"><span>计划完成</span><b>' + esc(n.planDate || '—') + '</b></div>' +
      '<div class="sch-pp-row"><span>实际完成</span><b>' + esc(n.actualDate || '—') + '</b></div>' +
      (st === '已延期' ? '<div class="sch-pp-row"><span>延期</span><b class="em">' + diffDays(n.planDate, today()) + ' 天</b></div>' : '') +
      (canEditSch(n.pid ? project(n.pid) : null, n) ? '<div class="sch-pp-row"><span>提示</span><b>拖动任务条可调整计划完成日期</b></div>' : '<div class="sch-pp-row"><span>权限</span><b>只读</b></div>')
    );
  }
  const SCH_VIEW_MODES = [
    { name: 'Month', padding: '2m', step: '1m', column_width: 120, date_format: 'YYYY-MM',
      lower_text: d => (d.getMonth() + 1) + '月',
      upper_text: (d, ld) => (!ld || d.getFullYear() !== ld.getFullYear()) ? d.getFullYear() + '年' : '',
      thick_line: d => d.getMonth() % 3 === 0, snap_at: '7d' },
    { name: 'Week', padding: '1m', step: '7d', date_format: 'YYYY-MM-DD', column_width: 132,
      lower_text: d => { const e = new Date(d.getTime()); e.setDate(e.getDate() + 6); return (d.getMonth() + 1) + '/' + d.getDate() + ' – ' + (e.getMonth() + 1) + '/' + e.getDate(); },
      upper_text: (d, ld) => (!ld || d.getMonth() !== ld.getMonth()) ? d.getFullYear() + '年' + (d.getMonth() + 1) + '月' : '',
      thick_line: d => d.getDate() >= 1 && d.getDate() <= 7, upper_text_frequency: 4 },
    { name: 'Day', padding: '7d', step: '1d', date_format: 'YYYY-MM-DD',
      lower_text: (d, ld) => (!ld || d.getDate() !== ld.getDate()) ? String(d.getDate()) : '',
      upper_text: (d, ld) => (!ld || d.getMonth() !== ld.getMonth()) ? (d.getMonth() + 1) + '月' : '',
      thick_line: d => d.getDay() === 1 }
  ];
  function schGanttOptions() {
    return {
      view_mode: ui.schView,
      view_modes: SCH_VIEW_MODES,
      language: 'zh-CN',
      bar_height: 30,
      bar_corner_radius: 5,
      upper_header_height: 48,
      lower_header_height: 38,
      container_height: '58vh',
      today_button: false,
      view_mode_select: false,
      readonly: !canEditSch(null, null),
      scroll_to: 'start',
      infinite_padding: false,
      popup_on: 'click',
      popup: schGanttPopup,
      on_date_change: (task, start, end) => {
        if (task.isSum) { toast('「' + task.name + '」为项目汇总条，不可拖动', 'warn'); schGanttRender(); return; }
        if (ui.schLocked) { toast('排期已锁定：先点右上角「解锁」再拖动', 'warn'); schGanttRender(); return; }
        const n = task.node;
        if (n && !canEditSch(project(n.pid), n)) { toast('当前账号无权调整该节点排期', 'warn'); schGanttRender(); return; }
        schGanttDraft[task.id] = { start: fmtDateStr(start), end: fmtDateStr(end) };
        schGanttPending = task.id;
        schGanttRefreshCtrl();
        requestAnimationFrame(schGanttFitLabels);
        toast('已调整「' + task.name + '」为 ' + fmtDateStr(end) + '，点右上角「修改」保存');
      }
    };
  }
  function fmtDateStr(d) {
    if (d instanceof Date) return ymd(d);
    return String(d == null ? '' : d).slice(0, 10);
  }
  function schGanttCard() {
    const projs = schGanttProjects();
    const projSel = projs.map(p => `<option value="${esc(p.id)}"${p.id === ui.schProj ? ' selected' : ''}>${esc(p.code)} ${esc(p.name)}</option>`).join('');
    const canEdit = canEditSch(null, null);
    const ctrlHtml = canEdit ? `<div class="sch-gantt-ctrl" id="schGanttCtrl" role="toolbar" aria-label="排期调整">
        <div class="sch-gc-btns">
          <button type="button" class="sch-gc-btn" id="schGcRevert" title="还原到拖动前">还原</button>
          <button type="button" class="sch-gc-btn" id="schGcLock" title="锁定排期，禁止拖动">锁定</button>
          <button type="button" class="sch-gc-btn sch-gc-primary" id="schGcApply" title="应用本次调整">修改</button>
        </div>
      </div>` : '';
    const hint = canEdit ? '拖动任务条可调整「计划完成日期」；首行黑条为项目汇总' : '只读视图：排期由项目经理 / 商务部主管维护';
    return `<div class="card sch-gantt-card sch-gantt-wrap">
      <div class="sch-gantt-toolbar">
        <label class="fld"><span>项目</span><select id="schGanttProj">${projSel}</select></label>
        <div class="fld"><span>视图</span><div class="sch-seg" id="schGanttSeg">
          <button type="button" data-view="Day"${ui.schView === 'Day' ? ' class="on"' : ''}>日</button>
          <button type="button" data-view="Week"${ui.schView === 'Week' ? ' class="on"' : ''}>周</button>
          <button type="button" data-view="Month"${ui.schView === 'Month' ? ' class="on"' : ''}>月</button>
        </div></div>
        <button type="button" class="btn btn-line btn-sm" data-act="sch-gantt-today">回到今天</button>
        <span class="spacer"></span><span class="fb-count" style="font-size:13px">${hint}</span>
      </div>
      <div class="sch-legend">
        <span><i class="dot done"></i>已完成</span>
        <span><i class="dot doing"></i>进行中</span>
        <span><i class="dot late"></i>已延期</span>
        <span><i class="dot sum"></i>项目汇总</span>
        <span><i class="dot noplan"></i>未排期（未画入）</span>
      </div>
      <div id="schGantt"></div>
      ${ctrlHtml}
    </div>`;
  }
  function schGanttRefreshCtrl() {
    const ctrlEl = $('#schGanttCtrl');
    const btnRevert = $('#schGcRevert'), btnLock = $('#schGcLock'), btnApply = $('#schGcApply');
    if (!ctrlEl || !btnRevert || !btnLock || !btnApply) return;
    const d = schGanttPending ? schGanttDraft[schGanttPending] : null;
    const hasPending = !!(d && d.end != null);
    ctrlEl.classList.toggle('locked', ui.schLocked);
    btnLock.textContent = ui.schLocked ? '解锁' : '锁定';
    btnLock.classList.toggle('on', ui.schLocked);
    btnLock.title = ui.schLocked ? '解锁后可继续拖动' : '锁定排期：禁止拖动任务条';
    btnRevert.disabled = !hasPending;
    btnApply.disabled = !hasPending;
    let tip;
    if (hasPending) {
      const n = findSchNode(schGanttPending);
      tip = '已调整「' + (n ? n.name : schGanttPending) + '」计划完成至 ' + d.end + '（原 ' + (n ? n.planDate : '') + '）';
    } else if (ui.schLocked) {
      tip = '排期已锁定：不可拖动任务条';
    } else {
      tip = '拖动任务条后可 还原 / 修改';
    }
    btnRevert.title = tip;
    btnApply.title = tip;
  }
  function schGanttRender() {
    const tasks = schGanttTasks();
    if (!schGantt) schGantt = new Gantt('#schGantt', tasks, schGanttOptions());
    else schGantt.refresh(tasks);
    requestAnimationFrame(() => requestAnimationFrame(schGanttFitLabels));
  }
  function schGanttDestroy() { schGantt = null; schGanttDraft = {}; schGanttPending = null; }
  function schGanttInit() {
    schGanttDestroy();
    const projSel = $('#schGanttProj');
    if (projSel) {
      const projs = schGanttProjects();
      if (!projs.some(p => p.id === ui.schProj)) ui.schProj = projs.length ? projs[0].id : '';
      projSel.value = ui.schProj || '';
      projSel.addEventListener('change', () => { ui.schProj = projSel.value; schGanttDraft = {}; schGanttPending = null; schGanttRender(); schGanttRefreshCtrl(); });
    }
    $$('#schGanttSeg button').forEach(b => {
      b.addEventListener('click', () => {
        const v = b.getAttribute('data-view');
        if (ui.schView === v) return;
        ui.schView = v;
        $$('#schGanttSeg button').forEach(x => x.classList.toggle('on', x === b));
        if (schGantt) schGantt.change_view_mode(v, true);
        requestAnimationFrame(() => requestAnimationFrame(schGanttFitLabels));
      });
    });
    const btnRevert = $('#schGcRevert'), btnLock = $('#schGcLock'), btnApply = $('#schGcApply');
    if (btnRevert) btnRevert.addEventListener('click', () => {
      if (!schGanttPending || !schGanttDraft[schGanttPending]) return;
      const nm = findSchNode(schGanttPending);
      delete schGanttDraft[schGanttPending];
      schGanttPending = Object.keys(schGanttDraft).length ? Object.keys(schGanttDraft)[Object.keys(schGanttDraft).length - 1] : null;
      schGanttRender(); schGanttRefreshCtrl();
      toast('已还原「' + (nm ? nm.name : '') + '」至调整前');
    });
    if (btnApply) btnApply.addEventListener('click', () => {
      if (!schGanttPending || !schGanttDraft[schGanttPending]) return;
      const n = findSchNode(schGanttPending), d = schGanttDraft[schGanttPending];
      if (!n) return;
      const old = n.planDate;
      n.planDate = d.end;
      logAct('排期甘特图调整「' + n.name + '」计划完成 ' + (old || '—') + ' → ' + d.end, n.pid);
      delete schGanttDraft[schGanttPending];
      schGanttPending = null;
      saveDB();
      schGanttRender(); schGanttRefreshCtrl(); render();
      toast('修改已保存：「' + n.name + '」计划完成 → ' + d.end);
    });
    if (btnLock) btnLock.addEventListener('click', () => {
      ui.schLocked = !ui.schLocked;
      const g = $('#schGantt');
      if (g) g.classList.toggle('locked', ui.schLocked);
      schGanttRefreshCtrl();
      toast(ui.schLocked ? '排期已锁定：拖动将被拦截' : '排期已解锁，可继续拖动');
    });
    // 拖动探测：按下任务条移动超过阈值则刷新控制条
    const g = $('#schGantt');
    if (g) {
      let down = null;
      g.addEventListener('pointerdown', e => {
        const wrap = e.target && e.target.closest ? e.target.closest('.bar-wrapper') : null;
        if (!wrap) return;
        if (wrap.classList && wrap.classList.contains('proj-sum')) return;
        if (ui.schLocked) return;
        down = { x: e.clientX, y: e.clientY };
      });
      document.addEventListener('pointermove', e => {
        if (!down) return;
        if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 6) { down = null; schGanttRefreshCtrl(); }
      });
    }
    schGanttRender();
    schGanttRefreshCtrl();
  }

  function pageReviews() {
    const all = db.projects;
    const sums = all.map(p => ({ p: p, rv: projectReview(p.id) }));
    const done = sums.filter(x => x.rv.complete).slice().sort((a, b) => b.rv.total - a.rv.total);
    const pending = sums.filter(x => !x.rv.complete).slice().sort((a, b) => b.rv.done - a.rv.done);
    const ds = deptReviewStats();
    const bench = reviewBenchList(ds.institute);
    const selfRow = bench.filter(x => x.self)[0] || null;
    const topOther = bench.filter(x => !x.self)[0] || null;
    const tasks = myReviewTasks();
    const visPids = visibleProjects(user).map(p => p.id);
    const canBench = user.role === '院长' || user.role === '项目经理';

    const selfSub = ds.ranked.length ? ds.ranked.map(x => x.name.replace('设计', '') + ' ' + rvFmt(x.disp)).join(' · ') : '暂无完整评审项目';
    const rankSub = selfRow && topOther ? `外院最高 ${topOther.name} ${rvFmt(topOther.score)} · 共 ${bench.length} 院对标` : '待外院对标数据';
    const stats = `<div class="stats">
        ${statCard('本院院内评分', ds.institute != null ? rvFmt(ds.institute) : '—', selfSub, 'blue', 'chart')}
        ${statCard('完成全流程项目', `${done.length} / ${all.length}`, '四环节全部完成方生成院内评分', 'green', 'check')}
        ${statCard('集团对标排名', selfRow ? `第 ${selfRow.rank} 名 / ${bench.length}` : '—', rankSub, 'violet', 'list')}
        ${statCard('待我处理', `${tasks.length} 项`, tasks.length ? '评分 / 整改 / 复审 · 仅当前环节' : '当前无待处理评审事项', tasks.length ? 'amber' : 'green', 'check')}
      </div>`;
    const banner = `<div class="banner info">评审口径：全院项目经 <b>定向评审（20%）</b> → <b>深化交接评审（30%）</b> → <b>施工图审查（20%）</b> → <b>甲方评审（30%）</b> 四环节打分，加权形成项目<b>院内评分</b>；结论为<b>需修改 / 未通过</b>的环节须由主管 / 副主管填写整改回复并经原评分方<b>复审通过</b>，方计为完成并进入排名（未通过的环节不参与排名）；设计一部 / 二部 / 三部按部门内已完成项目均值形成部门院内评分，本院院内评分取三个部门均值，并与南京院、重庆院、上海院、广州院横向对标排名。</div>`;

    const taskKind = { score: ['待评分', 'blue'], rectify: ['待整改', 'red'], recheck: ['待复审', 'amber'] };
    const taskRows = tasks.map(t => {
      const k = taskKind[t.kind] || taskKind.score;
      const partTxt = t.parts.map(pt => pt === 'all' ? '本环节全部' : rvPartName(pt)).join(' + ');
      let infoTxt;
      if (t.kind === 'rectify') infoTxt = `结论：${t.result || '需修改'} · 填写整改回复并提交复审`;
      else if (t.kind === 'recheck') infoTxt = '整改回复已提交 · 复审（可改分 / 将结论改为通过）';
      else infoTxt = `我的评分部分：${partTxt}（已评 ${t.done} / ${t.total} 项）`;
      const btnTxt = t.kind === 'rectify' ? '填写整改回复' : (t.kind === 'recheck' ? '复审' : '去评分');
      const btnCls = t.kind === 'rectify' ? 'btn-danger' : 'btn-primary';
      return `<tr>
        <td><b style="font-weight:500">${esc(t.p.name)}</b><div class="td-sub">${esc(t.p.code)}</div></td>
        <td>${esc(dept(t.p.dept).name)}</td>
        <td>${esc(t.stage)}</td>
        <td><span class="badge b-${k[1]}">${k[0]}</span></td>
        <td>${esc(infoTxt)}</td>
        <td class="ops"><button class="btn ${btnCls} btn-sm" data-act="score-review" data-pid="${t.p.id}" data-stage="${esc(t.stage)}">${btnTxt}</button></td>
      </tr>`;
    }).join('');
    const taskCard = tasks.length ? `<div class="card section-gap"><div class="card-head"><div class="card-title">待我处理（${tasks.length}）</div><span class="fb-count">${esc(user.role)} · ${esc(me.name)} · 仅显示各项目当前环节</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
          <thead><tr><th>项目</th><th>方案部门</th><th>当前环节</th><th>事项</th><th>说明</th><th>操作</th></tr></thead>
          <tbody>${taskRows}</tbody>
        </table></div></div></div>` : '';

    const rankRows = done.map((x, i) => {
      const lvl = rvLevel(x.rv.total);
      const stageCells = rvStages().map(st => `<td class="num"><b>${rvFmt(x.rv.stages[st].pr.sum)}</b></td>`).join('');
      const ops = visPids.indexOf(x.p.id) >= 0 ? `<a class="link" href="#/project/${x.p.id}/reviews">查看明细</a>` : '<span class="td-sub">—</span>';
      return `<tr>
        <td><span class="rv-rank${i < 3 ? ' rv-rank-' + (i + 1) : ''}">${i + 1}</span></td>
        <td><b style="font-weight:500">${esc(x.p.name)}</b><div class="td-sub">${esc(dept(x.p.dept).name)} · ${esc(x.p.client)}</div></td>
        ${stageCells}
        <td class="num"><b style="font-size:16px">${rvFmt(x.rv.total)}</b></td>
        <td><span class="badge b-${lvl.c}">${lvl.t}</span></td>
        <td class="ops">${ops}</td>
      </tr>`;
    }).join('');
    const rankCard = `<div class="card section-gap"><div class="card-head"><div class="card-title">全院项目评审排名</div><span class="fb-count">四环节全部通过（含整改复审）的项目 ${done.length} 个 · 按院内评分降序</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
          <thead><tr><th style="width:52px">排名</th><th>项目 / 方案部门</th><th class="num">定向评审<div class="th-w">20%</div></th><th class="num">深化交接评审<div class="th-w">30%</div></th><th class="num">施工图审查<div class="th-w">20%</div></th><th class="num">甲方评审<div class="th-w">30%</div></th><th class="num">院内评分</th><th>评级</th><th>操作</th></tr></thead>
          <tbody>${rankRows || '<tr><td colspan="9"><div class="empty">暂无完成全流程评审的项目</div></td></tr>'}</tbody>
        </table></div></div></div>`;

    const pendRows = pending.map(x => {
      let cur = null, curInfo = null;
      for (const st of rvStages()) { if (x.rv.stages[st].status !== '已完成') { cur = st; curInfo = x.rv.stages[st]; break; } }
      const cells = rvStages().map(st => {
        const s = x.rv.stages[st];
        if (s.status === '已完成') return `<td class="num"><b>${rvFmt(s.pr.sum)}</b><div class="td-sub">已完成</div></td>`;
        if (s.status === '待整改') return `<td class="num"><b>${rvFmt(s.pr.sum)}</b><div class="td-sub" style="color:var(--danger);font-weight:600">待整改</div></td>`;
        if (s.status === '待复审') return `<td class="num"><b>${rvFmt(s.pr.sum)}</b><div class="td-sub" style="color:var(--warn);font-weight:600">待复审</div></td>`;
        if (s.status === '评分中') return `<td class="num"><span style="color:var(--warn);font-weight:600">${rvFmt(s.pr.sum)}</span><div class="td-sub">评分中 ${s.pr.filled}/${s.pr.count}</div></td>`;
        return '<td class="num"><span class="td-sub">—</span><div class="td-sub">未评审</div></td>';
      }).join('');
      const nRect = rvStages().filter(st => x.rv.stages[st].status === '待整改').length;
      const nRech = rvStages().filter(st => x.rv.stages[st].status === '待复审').length;
      const progTxt = `已完成 ${x.rv.done} / ${rvStages().length} 环节` + (nRect ? ` <span class="badge b-red">待整改 ${nRect}</span>` : '') + (nRech ? ` <span class="badge b-amber">待复审 ${nRech}</span>` : '');
      const act = cur ? rvStageAction(x.p, cur, curInfo) : null;
      let ops = '';
      if (act && act.primary) ops = `<button class="btn ${act.label === '填写整改回复' ? 'btn-danger' : 'btn-primary'} btn-sm" data-act="score-review" data-pid="${x.p.id}" data-stage="${esc(cur)}">${esc(act.label)}</button>`;
      else if (act && act.label === '修改整改回复') ops = `<button class="btn btn-line btn-sm" data-act="score-review" data-pid="${x.p.id}" data-stage="${esc(cur)}">修改整改回复</button>`;
      else if (visPids.indexOf(x.p.id) >= 0) ops = `<a class="link" href="#/project/${x.p.id}/reviews">查看明细</a>`;
      else if (cur) ops = `<button class="btn-link" data-act="score-review" data-pid="${x.p.id}" data-stage="${esc(cur)}">查看</button>`;
      return `<tr>
        <td><b style="font-weight:500">${esc(x.p.name)}</b><div class="td-sub">${esc(dept(x.p.dept).name)} · ${esc(x.p.code)}</div></td>
        ${cells}
        <td>${progTxt}</td>
        <td class="ops">${ops}</td>
      </tr>`;
    }).join('');
    const pendCard = pending.length ? `<div class="card section-gap"><div class="card-head"><div class="card-title">未完成评审项目（不参与排名）</div><span class="fb-count">${pending.length} 个 · 四环节全部完成后生成院内评分</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
          <thead><tr><th>项目 / 方案部门</th><th class="num">定向评审</th><th class="num">深化交接评审</th><th class="num">施工图审查</th><th class="num">甲方评审</th><th>评审进度</th><th>操作</th></tr></thead>
          <tbody>${pendRows}</tbody>
        </table></div></div></div>` : '';

    const deptCards = ds.depts.slice().sort((a, b) => (a.rank || 9) - (b.rank || 9)).map(d => {
      const lvl = rvLevel(d.disp);
      return `<div class="rv-dept-card">
        <div class="rv-dept-top"><span class="rv-rank${d.rank ? ' rv-rank-' + d.rank : ''}">${d.rank || '—'}</span><b>${esc(d.name)}</b>${d.disp != null ? `<span class="badge b-${lvl.c}">${lvl.t}</span>` : ''}</div>
        <div class="rv-dept-score">${d.disp != null ? rvFmt(d.disp) : '—'}<span>${d.disp != null ? '/ 100' : '暂无完整评审'}</span></div>
        <div class="prog"><i style="width:${d.disp != null ? Math.max(0, Math.min(100, d.disp)) : 0}%"></i></div>
        <div class="rv-dept-sub">参评项目 ${d.n} / ${d.total} 个${d.weak ? ' · 最弱环节：' + esc(d.weak.st) + ' ' + rvFmt(d.weak.v) : ''}</div>
      </div>`;
    }).join('');
    const deptCard = `<div class="card section-gap"><div class="card-head"><div class="card-title">三个部门院内评分</div><span class="fb-count">部门内已完成评审项目院内评分均值 · 本院 = 三部门均值 ${ds.institute != null ? rvFmt(ds.institute) : '—'}</span></div>
      <div class="rv-dept-grid">${deptCards}</div>
      <div class="modal-note" style="padding:10px 0 0">分数互不相同：部门均分向下取 0.5 的倍数（如 82.9 → 82.5）；同分时名次靠前者进一位取整（如 87.0、87.0 → 88、87），其余按 0.5 让位；同分先后依次比 已完成评审项目数 → 最弱环节得分 → 部门序号。本院均分按原始均分计算。</div></div>`;

    const selfScore = selfRow ? selfRow.score : null;
    const benchRows = bench.map(r => {
      const diff = (selfScore == null || r.self) ? null : rvRound(r.score - selfScore);
      const diffTxt = r.self ? '—' : (diff >= 0 ? `高于本院 +${diff.toFixed(1)}` : `低于本院 ${diff.toFixed(1)}`);
      return `<div class="rv-bench-row${r.self ? ' self' : ''}">
        <span class="rv-rank${r.rank <= 3 ? ' rv-rank-' + r.rank : ''}">${r.rank}</span>
        <span class="rv-bench-name">${esc(r.name)}${r.self ? ' <span class="rv-tag">三部门均值</span>' : ''}</span>
        <div class="rv-bench-bar"><i style="width:${Math.max(0, Math.min(100, r.score))}%"></i></div>
        <b class="rv-bench-score">${rvFmt(r.score)}</b>
        <span class="rv-bench-diff">${esc(diffTxt)}</span>
      </div>`;
    }).join('');
    const benchCard = `<div class="card section-gap"><div class="card-head"><div class="card-title">横向对比：集团各院院内评分</div>${canBench ? '<button class="btn btn-line btn-sm" data-act="edit-bench">维护对标数据</button>' : ''}</div>
      <div class="card-body">
        <div class="rv-bench">${benchRows}</div>
        <div class="modal-note" style="padding:12px 0 0">口径：外院为各院年度院内评分（可在「维护对标数据」调整，仅院长 / 项目经理可改）；本院为设计一部 / 二部 / 三部院内评分的均值。${selfRow ? `当前本院 <b>${rvFmt(selfRow.score)}</b> 分，位列集团 <b>第 ${selfRow.rank} / ${bench.length}</b> 名。` : '本院暂无完整评审项目，暂不参与排名。'}</div>
      </div></div>`;

    return stats + banner + taskCard + rankCard + pendCard + deptCard + benchCard;
  }

  function pageTodos() {
    const list = todosFor(user);
    const cnt = { red: 0, amber: 0, blue: 0 };
    list.forEach(t => { cnt[t.level]++; });
    return `<div class="stats" style="grid-template-columns:repeat(3,1fr)">
        ${statCard('紧急待办', `${cnt.red} 条`, '逾期请款 / 排期延期 / 评审待整改', cnt.red ? 'red' : 'green', 'bell')}
        ${statCard('待跟进', `${cnt.amber} 条`, '请款将到期 / 请款超合同 / 评审待复审', cnt.amber ? 'amber' : 'green', 'calendar')}
        ${statCard('待处理', `${cnt.blue} 条`, '净产值待二次分配 / 评审待评分', cnt.blue ? 'blue' : 'green', 'chart')}
      </div>
      <div class="card"><div class="card-head"><div class="card-title">全部待办（${list.length}）</div></div>
        <div class="card-body" style="padding-top:8px">${list.map(todoHtml).join('') || '<div class="empty">暂无待办，一切正常</div>'}</div></div>`;
  }

  function pageSettings() {
    const totalCount = db.depts.reduce((s, d) => s + (d.count || 0), 0);
    const deptRows = db.depts.map(d => `<tr>
        <td><b style="font-weight:500">${esc(d.name)}</b></td>
        <td class="num">${d.count}</td>
        <td>${esc(d.head || '—')}${d.headTitle ? ` <span class="td-sub">${esc(d.headTitle)}</span>` : ''}</td>
        <td>${esc(d.note || '')}</td>
      </tr>`).join('');
    const accRows = db.users.map(u => `<tr>
        <td class="mono">${esc(u.account)}</td>
        <td>${esc(person(u.personId).name)}</td>
        <td>${esc(u.role)}</td>
        <td>${esc(dept(person(u.personId).dept).name)}</td>
        <td>${u.account === (user.account || '') ? '<span class="badge b-blue">当前登录</span>' : '—'}</td>
      </tr>`).join('');
    return `<div class="card" style="margin-bottom:16px"><div class="card-head"><div class="card-title">组织与编制（全院 ${totalCount} 人）</div></div>
      <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>部门</th><th class="num">人数</th><th>负责人</th><th>岗位构成 / 说明</th></tr></thead>
        <tbody>${deptRows}</tbody>
      </table></div></div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-head"><div class="card-title">系统账号一览（演示）</div><span class="fb-count">初始密码均为 123456</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
          <thead><tr><th>账号</th><th>姓名</th><th>角色</th><th>所属部门</th><th>状态</th></tr></thead>
          <tbody>${accRows}</tbody>
        </table></div></div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-head"><div class="card-title">提醒参数</div></div>
        <div class="card-body"><div class="form-grid" style="max-width:640px">
          ${fld('请款节点提前提醒（天）', `<input id="setPayRemind" type="number" min="1" max="60" value="${esc(db.settings.payRemindDays)}">`)}
          ${fld('产值未二次分配提醒（天）', `<input id="setAllocRemind" type="number" min="1" max="180" value="${esc(db.settings.allocRemindDays)}">`, '预留阈值，当前在待办中实时提醒')}
        </div>
        <div class="form-actions" style="justify-content:flex-start; max-width:640px"><button class="btn btn-primary" data-act="save-settings">保存参数</button></div>
        <div class="modal-note" style="padding-top:12px">编号规则：XM 项目 / HT 合同 / BC 补充协议 / QK 请款单 / HK 回款 / FP 产值二次分配 / PS 评审，格式「前缀-年份-三位序号」，每年 1 月 1 日重置。产值核算参数（人均目标、拆分比例、扣除费率、月薪基数）在「产值核算 → 参数设置」中由院长 / 项目经理调整。</div>
        </div></div>
      <div class="card"><div class="card-head"><div class="card-title">演示数据</div></div>
        <div class="card-body"><div style="font-size:14px; color:var(--text-2); line-height:1.8; margin-bottom:12px">当前数据保存在浏览器本地（localStorage），刷新不丢；重置会恢复初始 8 个项目 / 8 份合同 / 3 份补充协议 / 26 期请款节点 / 3 张请款单 / 17 笔回款 / 6 条二次分配 / 23 条评审评分 / 4 家外院对标数据，并退出登录。</div>
        <button class="btn btn-danger" data-act="reset-db">重置演示数据</button></div></div>`;
  }

  /* ============================ 新建项目 ============================ */
  function defaultSchedule(pid) {
    const tpl = [['方案概念', '方案'], ['方案汇报 / 甲方确认', '方案'], ['方案评审', '评审'], ['施工图提资', '施工图'], ['施工图出图', '施工图'], ['交付', '交付']];
    return tpl.map((t, i) => ({ id: pid + '_s' + (i + 1), pid: pid, name: t[0], type: t[1], owner: t[1] === '施工图' ? '施工图部' : '方案组', planDate: '', actualDate: '' }));
  }
  function pageNewProject() {
    const myDept = me.dept;
    const deptsAvail = [{ v: 'd1', l: '设计一部' }, { v: 'd2', l: '设计二部' }, { v: 'd3', l: '设计三部' }];
    const defDept = ['d1', 'd2', 'd3'].indexOf(myDept) >= 0 ? myDept : 'd1';
    const types = ['住宅景观', '示范区', '商业景观', '文旅景观', '城市更新', '其他'];
    const statuses = ['前期', '方案设计', '施工图设计', '后期服务'];
    return `<div class="card form-card">
      <div class="card-title">新建并分配项目</div>
      <div class="banner info" style="margin-bottom:14px">项目由 <b>项目经理 / 商务部主管</b> 新建并主动分配：选择所属方案部门、主管与副主管；设计总监自动带出。保存后系统自动生成项目编号与 6 个默认排期节点，并向<b>设计总监、主管 / 副主管</b>推送「新项目提醒」待办。设计总监、主管 / 副主管不再新建项目。</div>
      <div class="np-grid">
        ${fld('项目名称 *', `<input id="npName" placeholder="请输入项目名称">`)}
        ${fld('甲方名称 *', `<input id="npClient" placeholder="请输入甲方 / 建设单位名称">`)}
        ${fld('项目类型', selectHtml('npType', types, '住宅景观'))}
        ${fld('所属方案部门 *', selectHtml('npDept', deptsAvail, defDept))}
        ${fld('项目主管 *', `<select id="npZg"></select>`, '仅列出所选方案部门的主管')}
        ${fld('项目副主管 *', `<select id="npFg"></select>`, '仅列出所选方案部门的副主管')}
        ${fld('设计总监（自动带出）', `<input id="npDs" readonly>`)}
        ${fld('项目状态', selectHtml('npStatus', statuses, '前期'))}
        ${fld('项目备注', `<input id="npNote" placeholder="选填，一句话说明项目范围">`)}
      </div>
      <div class="np-actions"><a class="btn btn-line" href="#/projects">取消</a><button class="btn btn-primary" id="npSave">保存并分配</button></div>
      <div class="np-note">保存后自动生成 6 个默认排期节点；主合同由商务部主管在项目详情「合同」页签录入。主管 / 副主管收到「新项目提醒」后编制首期请款计划，提醒自动消除。</div>
    </div>`;
  }
  function bindNewProject() {
    const dSel = $('#npDept'); if (!dSel) return;
    function fillPeople() {
      const did = dSel.value;
      const zgs = db.people.filter(p => p.dept === did && p.role === '主管');
      const fgs = db.people.filter(p => p.dept === did && p.role === '副主管');
      const dsP = db.people.filter(p => p.dept === did && p.role === '设计总监')[0];
      $('#npZg').innerHTML = zgs.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') || '<option value="">（未配置主管）</option>';
      $('#npFg').innerHTML = fgs.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') || '<option value="">（未配置副主管）</option>';
      const dsEl = $('#npDs'); if (dsEl) dsEl.value = dsP ? dsP.name : '—';
    }
    dSel.addEventListener('change', fillPeople);
    fillPeople();
    $('#npSave').addEventListener('click', saveNewProject);
  }
  function saveNewProject() {
    if (user.role !== '项目经理' && user.role !== '商务部主管') { toast('仅项目经理 / 商务部主管可新建并分配项目', 'warn'); return; }
    if (!canSee('new-project')) { toast('当前角色无权新建项目', 'warn'); return; }
    const name = ($('#npName').value || '').trim(), client = ($('#npClient').value || '').trim();
    if (!name || !client) { toast('请填写项目名称与甲方名称', 'warn'); return; }
    const deptId = $('#npDept').value, zgId = $('#npZg').value, fgId = $('#npFg').value;
    const zgP = person(zgId), fgP = person(fgId);
    if (['d1', 'd2', 'd3'].indexOf(deptId) < 0) { toast('请选择方案部门（设计一部 / 二部 / 三部）', 'warn'); return; }
    if (!zgP.id || zgP.role !== '主管' || zgP.dept !== deptId) { toast('请选择该方案部门的项目主管', 'warn'); return; }
    if (!fgP.id || fgP.role !== '副主管' || fgP.dept !== deptId) { toast('请选择该方案部门的项目副主管', 'warn'); return; }
    const dsP = db.people.filter(x => x.dept === deptId && x.role === '设计总监')[0];
    if (!dsP) { toast('该方案部门尚未配置设计总监，请先在基础设置维护', 'warn'); return; }
    const code = nextNo('XM', db.projects.map(p => p.code));
    const id = 'prj' + Date.now();
    const p = {
      id: id, code: code, name: name, client: client, type: $('#npType').value, dept: deptId,
      ds: dsP.id, zg: zgP.id, fzg: fgP.id,
      bd: user.role === '商务部主管' ? user.personId : 'p_sw1',
      status: $('#npStatus').value, createdAt: today()
    };
    db.projects.push(p);
    defaultSchedule(id).forEach(n => db.scheduleNodes.push(n));
    logAct(`新建并分配项目 ${code}：${dept(deptId).name} · 主管 ${zgP.name} / 副主管 ${fgP.name}`, id);
    saveDB();
    toast(`项目已创建并分配至${dept(deptId).name}（主管 ${zgP.name} / 副主管 ${fgP.name}），已推送「新项目提醒」`, 'ok');
    nav('project/' + id + '/contract');
  }

  /* ============================ 项目主档编辑 / 移交 / 归档 ============================ */
  const PROJECT_TYPES = ['示范区', '住宅景观', '商业景观', '文旅景观', '城市更新', '其他'];
  const PROJECT_STATUS = ['前期', '方案设计', '施工图设计', '后期服务', '已完结', '暂停'];
  const DEPT_IDS = ['d1', 'd2', 'd3'];
  function deptRolePerson(deptId, role) { return db.people.filter(x => x.dept === deptId && x.role === role)[0] || null; }

  function openProjectEditModal(p) {
    if (!canEditProject(p)) { toast('仅项目经理 / 商务部主管可编辑项目主档', 'warn'); return; }
    const dsNow = deptRolePerson(p.dept, '设计总监');
    const zgList = id => db.people.filter(x => x.dept === id && x.role === '主管').map(x => ({ v: x.id, l: x.name + '（主管）' }));
    const fgList = id => db.people.filter(x => x.dept === id && x.role === '副主管').map(x => ({ v: x.id, l: x.name + '（副主管）' }));
    openModal({
      title: '编辑项目主档 · ' + p.code,
      okText: '保存修改',
      wide: true,
      body: `<div class="form-grid">
          ${fld('项目名称 *', `<input id="epName" value="${esc(p.name)}">`)}
          ${fld('甲方名称 *', `<input id="epClient" value="${esc(p.client)}">`)}
          ${fld('项目类型', selectHtml('epType', PROJECT_TYPES, p.type))}
          ${fld('项目状态', selectHtml('epStatus', PROJECT_STATUS, p.status), '状态变更自动留痕（原状态 → 新状态）')}
          ${fld('方案部门', selectHtml('epDept', DEPT_IDS.map(id => ({ v: id, l: dept(id).name })), p.dept), '变更方案部门将生成移交清单，并通知新接手人')}
          ${fld('设计总监（自动）', `<input id="epDs" value="${esc(dsNow ? dsNow.name : '—')}" readonly>`)}
          ${fld('项目主管', selectHtml('epZg', zgList(p.dept), p.zg))}
          ${fld('项目副主管', selectHtml('epFg', fgList(p.dept), p.fzg))}
        </div>
        <div id="epHoBox" style="display:none;margin-top:12px">
          <div class="banner warn">方案部门已变更：保存后项目将移交至新部门，设计总监 / 主管 / 副主管按下列选择更新，并生成移交清单（记录原部门、原负责人、新负责人与移交说明）。</div>
          <div class="form-grid one" style="margin-top:10px">
            ${fld('移交说明 *', `<input id="epNote" placeholder="如：原主管调岗，项目移交至二部，请款与排期由新主管接手">`)}
          </div>
        </div>
        <div class="form-grid one" style="margin-top:12px">
          ${fld('变更说明（选填）', `<input id="epMemo" placeholder="如：甲方主体更名 / 项目阶段推进至施工图设计">`)}
        </div>
        <div class="modal-note">所有修改写入项目主档并生成变更记录（项目详情「合同」页签底部可查看）；方案部门变更走移交清单，原部门主管 / 副主管将不再看到该项目，新接手人收到「项目移交提醒」待办。</div>`,
      onMount(root) {
        const dsEl = $('#epDs', root), deptEl = $('#epDept', root), zgEl = $('#epZg', root), fgEl = $('#epFg', root), box = $('#epHoBox', root);
        function fill(sel, list, keep) {
          sel.innerHTML = list.map(o => `<option value="${esc(o.v)}"${String(o.v) === String(keep) ? ' selected' : ''}>${esc(o.l)}</option>`).join('');
        }
        function refresh(keep) {
          const did = deptEl.value; const ds = deptRolePerson(did, '设计总监');
          dsEl.value = ds ? ds.name : '—';
          fill(zgEl, zgList(did), keep ? p.zg : zgEl.value);
          fill(fgEl, fgList(did), keep ? p.fzg : fgEl.value);
          box.style.display = did === p.dept ? 'none' : '';
        }
        deptEl.addEventListener('change', () => refresh(false));
        refresh(true);
      },
      onSubmit(root) {
        if (!canEditProject(p)) { toast('仅项目经理 / 商务部主管可编辑项目主档', 'warn'); return false; }
        const name = ($('#epName', root).value || '').trim(), client = ($('#epClient', root).value || '').trim();
        if (!name || !client) { toast('请填写项目名称与甲方名称', 'warn'); return false; }
        const type = $('#epType', root).value, status = $('#epStatus', root).value, deptId = $('#epDept', root).value;
        const zgId = $('#epZg', root).value, fgId = $('#epFg', root).value;
        const memo = ($('#epMemo', root).value || '').trim();
        const t = nowFull();
        if (!Array.isArray(p.logs)) p.logs = [];
        if (!Array.isArray(db.handovers)) db.handovers = [];
        let any = false, ho = null, statusChanged = false;
        /* 先校验部门 / 负责人 */
        const deptChanged = deptId !== p.dept;
        let zgP = person(zgId), fgP = person(fgId);
        if (deptChanged) {
          if (DEPT_IDS.indexOf(deptId) < 0) { toast('方案部门无效', 'warn'); return false; }
          const note = ($('#epNote', root) ? $('#epNote', root).value || '' : '').trim();
          if (!note) { toast('方案部门变更须填写移交说明', 'warn'); return false; }
          if (!zgP.id || zgP.role !== '主管' || zgP.dept !== deptId) { toast('请选择新部门的项目主管', 'warn'); return false; }
          if (!fgP.id || fgP.role !== '副主管' || fgP.dept !== deptId) { toast('请选择新部门的项目副主管', 'warn'); return false; }
          const ds = deptRolePerson(deptId, '设计总监');
          if (!ds) { toast('新部门尚未配置设计总监', 'warn'); return false; }
          ho = {
            id: nextNo('YJ', db.handovers.map(x => x.id)), pid: p.id, time: t, by: me.name, byRole: user.role,
            fromDept: p.dept, fromDeptName: dept(p.dept).name, fromDs: p.ds, fromZg: p.zg, fromFzg: p.fzg, fromDeptId: p.dept,
            toDept: deptId, toDeptName: dept(deptId).name, toDs: ds.id, toZg: zgId, toFzg: fgId, note: note
          };
          db.handovers.push(ho);
          p.dept = deptId; p.ds = ds.id; p.zg = zgId; p.fzg = fgId;
          p.logs.push({ time: t, by: me.name, byRole: user.role, type: '部门移交', text: `移交单 ${ho.id}：${ho.fromDeptName} → ${ho.toDeptName}；设计总监 ${person(ho.fromDs).name} → ${ds.name}；主管 ${person(ho.fromZg).name} → ${zgP.name}；副主管 ${person(ho.fromFzg).name} → ${fgP.name}；移交说明：${note}` });
          logAct(`项目移交 ${p.code}（${ho.id}）：${ho.fromDeptName} → ${ho.toDeptName}（主管 ${person(ho.fromZg).name} → ${zgP.name}）`, p.id);
          any = true;
        } else if (zgId !== p.zg || fgId !== p.fzg) {
          if (!zgP.id || zgP.role !== '主管' || zgP.dept !== p.dept) { toast('请选择本项目所属部门的项目主管', 'warn'); return false; }
          if (!fgP.id || fgP.role !== '副主管' || fgP.dept !== p.dept) { toast('请选择本项目所属部门的项目副主管', 'warn'); return false; }
          const txt = `主管 / 副主管：${person(p.zg).name} / ${person(p.fzg).name} → ${zgP.name} / ${fgP.name}`;
          p.zg = zgId; p.fzg = fgId;
          p.logs.push({ time: t, by: me.name, byRole: user.role, type: '部门移交', text: '本部门内负责人调整：' + txt + (memo ? '（' + memo + '）' : '') });
          logAct(`调整项目负责人 ${p.code}：${txt}`, p.id);
          any = true;
        }
        if (status !== p.status) {
          const old = p.status; p.status = status; statusChanged = true;
          p.logs.push({ time: t, by: me.name, byRole: user.role, type: '状态变更', text: `项目状态：${old} → ${status}${memo ? '（' + memo + '）' : ''}` });
          logAct(`项目状态变更 ${p.code}：${old} → ${status}`, p.id);
          any = true;
        }
        const meta = [];
        if (name !== p.name) { meta.push('项目名称：' + p.name + ' → ' + name); p.name = name; }
        if (client !== p.client) { meta.push('甲方：' + p.client + ' → ' + client); p.client = client; }
        if (type !== p.type) { meta.push('项目类型：' + p.type + ' → ' + type); p.type = type; }
        if (meta.length) {
          p.logs.push({ time: t, by: me.name, byRole: user.role, type: '主档编辑', text: meta.join('；') + (memo ? '（' + memo + '）' : '') });
          logAct(`编辑项目主档 ${p.code}：${meta.join('；')}`, p.id);
          any = true;
        }
        if (!any) { toast('未检测到修改内容', 'warn'); return false; }
        saveDB(); render();
        const tip = [];
        if (ho) tip.push(`已生成移交清单 ${ho.id}，新接手人将收到「项目移交提醒」`);
        if (statusChanged) tip.push(`状态已更新为「${status}」并留痕`);
        toast('项目主档已保存' + (tip.length ? '；' + tip.join('；') : ''), 'ok');
      }
    });
  }

  function projectLogCard(p) {
    const logs = (p.logs || []);
    const rows = logs.slice().reverse().map(l => `<tr>
        <td class="nw">${esc(String(l.time || '').slice(0, 16))}</td>
        <td class="nw">${badge(l.type || '变更')}</td>
        <td>${esc(l.text || '')}</td>
        <td class="nw">${esc(l.by || '—')}${l.byRole ? `<div class="td-sub">${esc(l.byRole)}</div>` : ''}</td>
      </tr>`).join('');
    return `<div class="card section-gap"><div class="card-head"><div class="card-title">项目主档变更 / 移交记录（${logs.length}）</div></div>
      <div class="card-body flush">${logs.length ? `<div class="table-wrap"><table class="tbl">
        <thead><tr><th>时间</th><th>类型</th><th>变更内容</th><th>操作人</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty">暂无项目主档变更或移交记录（项目经理 / 商务部主管编辑项目、变更状态或方案部门时自动留痕）</div>'}</div></div>`;
  }

  /* 项目归档：合同已录 + 请款节点全部「已回款」 + 评审四环节全部完成（自动判定） */
  function archiveInfo(p) {
    const nodes = payNodesOf(p.id), hasC = !!contractOf(p.id);
    const payDone = nodes.length > 0 && nodes.every(n => n.status === '已回款');
    const rv = projectReview(p.id);
    const revDone = rv.complete;
    const ok = hasC && payDone && revDone;
    const missing = [];
    if (!hasC) missing.push('未录入主合同');
    if (!nodes.length) missing.push('未编制请款计划');
    else if (!payDone) missing.push('请款未全部回款（' + nodes.filter(n => n.status !== '已回款').length + ' / ' + nodes.length + ' 期未「已回款」）');
    if (!revDone) missing.push('评审四环节未完成（已完成 ' + rv.done + ' / ' + rvDefs().length + '）');
    let date = '';
    if (ok) {
      const ds = [];
      nodes.forEach(n => { if (n.invoiceDate) ds.push(n.invoiceDate); });
      (db.receipts || []).forEach(r => { if (r.pid === p.id && r.date) ds.push(r.date); });
      (db.reviews || []).forEach(r2 => {
        if (r2.pid !== p.id) return;
        if (r2.date) ds.push(r2.date);
        if (r2.recheck && r2.recheck.date) ds.push(r2.recheck.date);
      });
      ds.sort();
      date = ds.length ? ds[ds.length - 1] : '';
    }
    return { ok: ok, missing: missing, date: date, rv: rv, nodes: nodes, payDone: payDone, revDone: revDone };
  }

  function pageArchive() {
    const scope = visibleProjects(user);
    const list = scope.map(p => ({ p: p, a: archiveInfo(p) }));
    const arch = list.filter(x => x.a.ok).sort((x, y) => (x.a.date < y.a.date ? 1 : (x.a.date > y.a.date ? -1 : 0)));
    const pend = list.filter(x => !x.a.ok);
    const ct = arch.reduce((s, x) => s + contractTotal(x.p.id), 0);
    const rc = arch.reduce((s, x) => s + receivedSum(x.p.id), 0);
    const rate = list.length ? Math.round(arch.length / list.length * 1000) / 10 : 0;
    const archRows = arch.map(x => {
      const p = x.p, a = x.a, tot = contractTotal(p.id), rcv = receivedSum(p.id);
      const rvRate = tot ? Math.round(rcv / tot * 1000) / 10 : 0;
      const lvl = rvLevel(a.rv.total);
      return `<tr>
        <td class="mono">${esc(p.code)}</td>
        <td><a class="link" href="#/project/${p.id}/contract" style="font-weight:500">${esc(p.name)}</a><div class="td-sub">${esc(p.client)} · ${esc(p.type)}</div></td>
        <td class="nw">${esc(dept(p.dept).name)}</td>
        <td class="nw">${esc(person(p.zg).name)} / ${esc(person(p.fzg).name)}</td>
        <td class="num">${money(tot)}</td>
        <td class="num">${money(rcv)}<div class="td-sub">回款率 ${rvRate}%</div></td>
        <td class="nw">已完成 ${a.rv.done} / ${rvDefs().length}</td>
        <td class="num"><b>${rvFmt(a.rv.total)}</b> <span class="badge b-${lvl.c}">${lvl.t}</span></td>
        <td class="nw">${esc(a.date || '—')}</td>
        <td class="ops"><a class="link" href="#/project/${p.id}/contract">查看</a></td>
      </tr>`;
    }).join('');
    const pendRows = pend.map(x => {
      const p = x.p, a = x.a, doneN = a.nodes.filter(n => n.status === '已回款').length;
      return `<tr>
        <td class="mono">${esc(p.code)}</td>
        <td><a class="link" href="#/project/${p.id}/contract">${esc(p.name)}</a><div class="td-sub">${esc(p.client)}</div></td>
        <td class="nw">${esc(dept(p.dept).name)}</td>
        <td class="nw">${a.nodes.length ? doneN + ' / ' + a.nodes.length + ' 期已回款' : '—'}</td>
        <td class="nw">${a.rv.done} / ${rvDefs().length} 环节完成</td>
        <td><span class="badge b-amber">待归档</span> <span class="td-sub" style="margin-left:4px">${esc(a.missing.join('；'))}</span></td>
      </tr>`;
    }).join('');
    return `<div class="stats" style="grid-template-columns:repeat(4,1fr)">
        ${statCard('已归档项目', `${arch.length} 个`, `合同额合计 ${money(ct)}`, 'green', 'file')}
        ${statCard('已归档回款', money(rc), '归档项目累计回款（100% 回款）', 'blue', 'yuan')}
        ${statCard('待归档项目', `${pend.length} 个`, '请款未全部回款或评审未完成', pend.length ? 'amber' : 'green', 'calendar')}
        ${statCard('归档率', `${rate}%`, '已归档 / 可见项目', rate >= 100 ? 'green' : 'violet', 'check')}
      </div>
      <div class="banner info">归档口径（系统自动判定，无需手工操作）：① 已录入主合同；② 请款计划至少 1 个节点且全部为「已回款」；③ 评审四环节（定向评审 / 深化交接 / 施工图审查 / 甲方评审）全部完成并生成院内评分。归档后仅院长 / 总裁办、项目经理、商务部主管、设计总监可见（设计总监仅见本部门）。</div>
      <div class="card"><div class="card-head"><div class="card-title">已归档项目（${arch.length}）</div><span class="fb-count">归档日期取最后一笔回款 / 评审完成日期的较晚者</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>项目编号</th><th>项目名称 / 甲方</th><th>方案部门</th><th>主管 / 副主管</th><th class="num">合同总额</th><th class="num">累计回款</th><th>评审四环节</th><th class="num">院内评分</th><th>归档日期</th><th>操作</th></tr></thead>
        <tbody>${archRows || '<tr><td colspan="10"><div class="empty">暂无已归档项目：需同时满足「已录主合同 + 请款节点全部已回款 + 评审四环节全部完成」</div></td></tr>'}</tbody>
      </table></div></div></div>
      <div class="card section-gap"><div class="card-head"><div class="card-title">待归档项目与缺项（${pend.length}）</div><span class="fb-count">走完全部流程后自动进入归档</span></div>
        <div class="card-body flush"><div class="table-wrap"><table class="tbl">
        <thead><tr><th>项目编号</th><th>项目名称 / 甲方</th><th>方案部门</th><th>请款回款节点</th><th>评审进度</th><th>缺项</th></tr></thead>
        <tbody>${pendRows || '<tr><td colspan="6"><div class="empty">全部项目均已归档</div></td></tr>'}</tbody>
      </table></div></div></div>`;
  }

  /* ============================ 弹窗：合同 ============================ */
  function openContractModal(p) {
    const exist = contractOf(p.id), isNew = !exist;
    const c = exist || { no: nextNo('HT', db.contracts.map(x => x.no)), name: p.name + '设计合同', signDate: today(), amount: '', taxRate: 6, status: '执行中', attachment: '' };
    openModal({
      title: isNew ? '新增主合同' : '编辑主合同',
      body: `<div class="form-grid one">
        ${fld('合同编号', `<input id="mcNo" value="${esc(c.no)}" ${isNew ? '' : 'disabled'}>`)}
        ${fld('合同名称', `<input id="mcName" value="${esc(c.name)}">`)}
        ${fld('签订日期', `<input id="mcDate" type="date" value="${esc(c.signDate)}">`)}
        ${fld('合同金额（含税，元）*', `<input id="mcAmount" type="number" min="0" step="100" value="${esc(c.amount)}" placeholder="含税全额">`)}
        ${fld('税率（%）选填', `<input id="mcTax" type="number" min="0" step="0.5" value="${c.taxRate === '' || c.taxRate == null ? '' : esc(c.taxRate)}">`)}
        ${fld('合同状态', selectHtml('mcStatus', ['执行中', '已完成', '已终止'], c.status))}
      </div><div class="modal-note">合同金额按含税全额记录；补充协议变更后合同总额自动重算。</div>`,
      onSubmit(root) {
        const name = $('#mcName', root).value.trim(), date = $('#mcDate', root).value, amt = Number($('#mcAmount', root).value);
        if (!name || !date || !(amt > 0)) { toast('请完整填写合同名称、签订日期与金额（须大于 0）', 'warn'); return false; }
        const taxV = $('#mcTax', root).value;
        if (isNew) {
          db.contracts.push({ id: 'c_' + Date.now(), pid: p.id, no: $('#mcNo', root).value.trim(), name: name, signDate: date, amount: amt, taxRate: taxV === '' ? '' : Number(taxV), status: $('#mcStatus', root).value, attachment: '', by: user.personId });
          logAct(`录入主合同 ${$('#mcNo', root).value.trim()}（${money(amt)}）`, p.id);
          toast('主合同已保存');
        } else {
          exist.name = name; exist.signDate = date; exist.amount = amt; exist.taxRate = taxV === '' ? '' : Number(taxV); exist.status = $('#mcStatus', root).value;
          logAct(`修改主合同 ${exist.no}（金额 ${money(amt)}）`, p.id);
          toast('主合同已更新');
        }
        saveDB(); render();
      }
    });
  }

  function openAmendmentModal(p) {
    const c = contractOf(p.id);
    if (!c) { toast('请先录入主合同', 'warn'); return; }
    const no = nextNo('BC', db.amendments.map(a => a.no));
    openModal({
      title: '新增补充协议',
      body: `<div class="form-grid one">
        ${fld('关联合同', `<input value="${esc(c.no + ' · ' + c.name)}" disabled>`)}
        ${fld('变更编号', `<input value="${esc(no)}" disabled>`)}
        ${fld('签订日期 *', `<input id="amDate" type="date" value="${today()}">`)}
        ${fld('变更金额（± 元）*', `<input id="amAmount" type="number" step="100" placeholder="增加填正数，减少填负数">`, '如 100000 表示增项，-50000 表示减项（含税全额）')}
        ${fld('变更原因 *', `<input id="amReason" maxlength="60" placeholder="一句话说明，如：增加入口水景专项设计">`)}
      </div><div class="modal-note">保存后合同总额自动重算；若请款计划合计超出新合同总额，系统会标红提示主管 / 副主管调整。</div>`,
      onSubmit(root) {
        const amt = Number($('#amAmount', root).value), reason = $('#amReason', root).value.trim(), date = $('#amDate', root).value;
        if (!date || !amt || !reason) { toast('请填写签订日期、变更金额（不能为 0）与变更原因', 'warn'); return false; }
        if (contractTotal(p.id) + amt <= 0) { toast('变更后合同总额必须大于 0，请检查变更金额', 'warn'); return false; }
        db.amendments.push({ id: 'a_' + Date.now(), pid: p.id, cid: c.id, no: no, signDate: date, amount: amt, reason: reason, by: user.personId });
        logAct(`录入补充协议 ${no}（${amt > 0 ? '+' : ''}${money(amt)}）`, p.id);
        saveDB(); render(); toast('补充协议已录入，合同总额已重算');
      }
    });
  }

  /* ============================ 弹窗：请款 ============================ */
  function openPayNodeModal(p, node) {
    const isNew = !node;
    if (!contractOf(p.id)) { toast('请先由商务部录入主合同，再编制请款计划', 'warn'); return; }
    node = node || { name: '', trigger: '', ratio: '', amount: '', planDate: '', status: '未请', actualPayDate: '', actualPayAmount: '', invoiceDate: '', invoiceAmount: '', invoiceNo: '', stage: '深化设计' };
    const total = contractTotal(p.id);
    openModal({
      title: isNew ? '新增请款节点' : '编辑请款节点',
      body: `<div class="form-grid">
        ${fld('节点名称 *', `<input id="pnName" value="${esc(node.name)}" placeholder="如：第1期 方案确认">`)}
        ${fld('触发条件', `<input id="pnTrigger" value="${esc(node.trigger)}" placeholder="如：方案汇报通过 / 合同第 3.2 条">`)}
        ${fld('请款比例（%）', `<input id="pnRatio" type="number" step="0.01" min="0" value="${esc(node.ratio)}">`, '只填一个，另一个自动算')}
        ${fld('请款金额（元）', `<input id="pnAmount" type="number" step="100" min="0" value="${esc(node.amount)}">`, '只填一个，另一个自动算')}
        ${fld('计划请款日期 *', `<input id="pnPlan" type="date" value="${esc(node.planDate)}">`)}
        ${fld('设计阶段', selectHtml('pnStage', ['概念设计', '定向设计', '深化设计', '施工图设计'], node.stage || '深化设计'), '来源：概念 / 定向 / 深化 属方案组，施工图设计属施工图组')}
      </div><div class="modal-note">合同总额 ${money(total)} · 各节点请款金额合计不得超出合同总额；拆分比例统一按产值核算参数执行（默认 方案 60% / 施工图 40%）。</div>`,
      onMount(root) {
        const r = $('#pnRatio', root), a = $('#pnAmount', root);
        r.addEventListener('input', () => { if (r.value !== '' && total > 0) a.value = Math.round(total * Number(r.value) / 100); });
        a.addEventListener('input', () => { if (a.value !== '' && total > 0) r.value = (Number(a.value) / total * 100).toFixed(2); });
      },
      onSubmit(root) {
        const name = $('#pnName', root).value.trim(), plan = $('#pnPlan', root).value;
        const amt = Number($('#pnAmount', root).value), ratio = Number($('#pnRatio', root).value);
        if (!name || !plan || !(amt > 0)) { toast('请填写节点名称、请款金额与计划请款日期', 'warn'); return false; }
        let sum = 0;
        payNodesOf(p.id).forEach(n => { if (!node.id || n.id !== node.id) sum += num(n.amount); });
        if (total > 0 && sum + amt > total + 0.5) { toast(`节点合计将超出合同总额 ${money(sum + amt - total)}，无法保存`, 'warn'); return false; }
        const finalRatio = ratio > 0 ? ratio : (total > 0 ? Math.round(amt / total * 10000) / 100 : 0);
        if (isNew) {
          db.paymentNodes.push({ id: p.id + '_n' + Date.now(), pid: p.id, name: name, trigger: $('#pnTrigger', root).value.trim(), ratio: finalRatio, amount: amt, planDate: plan, status: '未请', actualPayDate: '', actualPayAmount: '', invoiceDate: '', invoiceAmount: '', invoiceNo: '', stage: $('#pnStage', root).value });
          logAct(`新增请款节点「${name}」${money(amt)}`, p.id);
          toast('请款节点已新增');
        } else {
          node.name = name; node.trigger = $('#pnTrigger', root).value.trim(); node.ratio = finalRatio; node.amount = amt; node.planDate = plan; node.stage = $('#pnStage', root).value;
          logAct(`调整请款节点「${name}」${money(amt)}`, p.id);
          toast('请款节点已更新');
        }
        saveDB(); render();
      }
    });
  }

  function findPayNode(id) { return db.paymentNodes.filter(n => n.id === id)[0] || null; }

  function openPayRecordModal(n) {
    const p = project(n.pid) || { name: '' };
    openModal({
      title: '登记请款 · ' + n.name,
      okText: '确认请款',
      body: `<div class="modal-note">${esc(p.name)} · 合同比例 ${esc(n.ratio)}% · 应请 ${money(n.amount)}</div>
        <div class="form-grid">
          ${fld('实际请款日期 *', `<input id="prDate" type="date" value="${today()}">`)}
          ${fld('实际请款金额（元）*', `<input id="prAmt" type="number" step="100" value="${n.amount}">`)}
        </div>`,
      onSubmit(root) {
        const d = $('#prDate', root).value, amt = Number($('#prAmt', root).value);
        if (!d || !(amt > 0)) { toast('请填写实际请款日期与金额', 'warn'); return false; }
        n.actualPayDate = d; n.actualPayAmount = amt; n.status = '已请';
        logAct(`登记请款：${n.name} ${money(amt)}`, n.pid);
        saveDB(); render(); toast('已登记请款');
      }
    });
  }

  function openInvoiceModal(n) {
    openModal({
      title: '登记开票 · ' + n.name,
      okText: '确认开票',
      body: `<div class="form-grid">
          ${fld('开票日期 *', `<input id="ivDate" type="date" value="${today()}">`)}
          ${fld('开票金额（元）*', `<input id="ivAmt" type="number" step="100" value="${n.actualPayAmount === '' ? n.amount : n.actualPayAmount}">`)}
          ${fld('发票号 *', `<input id="ivNo" value="${esc(n.invoiceNo)}" placeholder="如 02710088">`)}
        </div>`,
      onSubmit(root) {
        const d = $('#ivDate', root).value, amt = Number($('#ivAmt', root).value), no = $('#ivNo', root).value.trim();
        if (!d || !(amt > 0) || !no) { toast('请填写开票日期、开票金额与发票号', 'warn'); return false; }
        if (n.status === '未请') { n.actualPayDate = d; n.actualPayAmount = amt; }
        n.invoiceDate = d; n.invoiceAmount = amt; n.invoiceNo = no; n.status = '已开票';
        logAct(`登记开票：${n.name} ${money(amt)}（发票 ${no}）`, n.pid);
        saveDB(); render(); toast('已登记开票');
      }
    });
  }

  /* ============================ 弹窗：回款 / 产值 ============================ */
  function openRegisterReceiptModal(req) {
    if (!canRegisterReceipt()) { toast('仅财务 / 院长可登记回款到账', 'warn'); return; }
    const p = project(req.pid); if (!p) return;
    const got = receivedOfReq(req.id), un = Math.max(0, num(req.payAmount) - got);
    if (un <= 0.5) { toast('该笔请款已全额到账', 'warn'); return; }
    const profile = db.payProfile || PAY_PROFILE_DEFAULT;
    openModal({
      title: '登记回款 · ' + req.no,
      okText: '确认到账',
      wide: true,
      body: `<div class="banner info">${esc(p.name)} · 请款单 <span class="mono">${esc(req.no)}</span> · 请款金额 <b>${money(req.payAmount)}</b> · 已到账 ${money(got)} · 待回款 <b>${money(un)}</b> · 发票 ${esc(req.invoiceNo || '—')}</div>
        <div class="pay-op-grid">
          <div class="form-grid one">
            ${fld('到账日期 *', `<input id="rcDate" type="date" value="${today()}">`)}
            ${fld('到账金额（元）*', `<input id="rcAmt" type="number" min="0" step="100" value="${Math.round(un)}">`, '可小于待回款额（分次到账）')}
            ${fld('付款方户名（打款公司）*', `<input id="rcPayer" value="${esc(p.client)}">`)}
            ${fld('付款方银行账号', `<input id="rcPayerAcct" placeholder="选填">`)}
          </div>
          <aside class="pay-side">
            <div class="pay-side-title">收款信息（本院对公账户）</div>
            ${fld('收款单位', `<input value="${esc(profile.companyName || '')}" readonly>`)}
            ${fld('收款账号', `<input value="${esc(profile.bankAccount || '')}" readonly>`)}
            ${fld('到账方式', selectHtml('rcMethod', ['银行转账', '承兑', '其他'], '银行转账'))}
            ${fld('银行流水号 / 回单号 *', `<input id="rcSerial" placeholder="如 BOC20261227001">`)}
          </aside>
        </div>
        <div class="form-grid one">${fld('备注', `<input id="rcMemo" placeholder="选填，如：第 3 期施工图交付尾款">`)}</div>
        <div class="modal-note">回款以公对公到账为准，由财务登记；保存后自动累计到账、回款率，并计入产值核算的回款池。</div>`,
      onSubmit(root) {
        const d = $('#rcDate', root).value, amt = Number($('#rcAmt', root).value);
        const serial = ($('#rcSerial', root).value || '').trim(), payer = ($('#rcPayer', root).value || '').trim();
        if (!d || !(amt > 0)) { toast('请填写到账日期与到账金额', 'warn'); return false; }
        if (amt > un + 0.5) { toast('到账金额不能超过待回款金额 ' + money(un) + '，超出部分请核对请款单', 'warn'); return false; }
        if (!payer) { toast('请填写付款方户名', 'warn'); return false; }
        if (!serial) { toast('请填写银行流水号 / 回单号', 'warn'); return false; }
        const no = nextNo('HK', db.receipts.map(r => r.no));
        db.receipts.push({
          id: 'r_' + Date.now(), no: no, pid: p.id, nid: req.nid || '', qkid: req.id, qkno: req.no, date: d, amount: amt,
          method: $('#rcMethod', root).value, invoiceNo: req.invoiceNo || '', remark: ($('#rcMemo', root).value || '').trim(),
          by: user.personId, payer: payer, payerAcct: ($('#rcPayerAcct', root).value || '').trim(),
          payee: profile.companyName || '', serial: serial
        });
        syncPayNodeByReq(req);
        const rcNode = req.nid ? findPayNode(req.nid) : null;
        logAct(`登记回款 ${no}（${money(amt)}，${payer}）${rcNode ? `；请款节点「${rcNode.name}」状态 ${rcNode.status}` : ''}`, p.id);
        saveDB(); render();
        const full = amt >= un - 0.5;
        toast(full ? `回款已到账，该请款单已全额回款${rcNode ? `；请款节点「${rcNode.name}」已回写为「${rcNode.status}」` : ''}` : '部分回款已登记，仍有待回款余额', 'ok');
      }
    });
  }

  function openOutputAllocModal(deptId) {
    if (!canAllocateOutput(deptId)) { toast('仅本部门设计总监可进行产值二次分配', 'warn'); return; }
    const u = outputUnits().filter(x => x.type === 'plan' && x.deptId === deptId)[0];
    if (!u) return;
    const un = u.unalloc;
    if (un <= 0.5) { toast('本部门净产值已全部分配完', 'warn'); return; }
    const zgs = db.people.filter(p => p.dept === deptId && p.role === '主管');
    const fgs = db.people.filter(p => p.dept === deptId && p.role === '副主管');
    const toOpts = zgs.map(p => ({ v: p.id, l: p.name + '（主管）' })).concat(fgs.map(p => ({ v: p.id, l: p.name + '（副主管）' })));
    openModal({
      title: '部门产值二次分配 · ' + u.name,
      okText: '确认分配',
      body: `<div class="banner info">${esc(u.name)} · 净产值 <b>${money(u.calc.net)}</b> · 已分配 ${money(u.allocated)} · 未分配 <b>${money(un)}</b></div>
        <div class="form-grid">
          ${fld('归属对象 *', selectHtml('oaTo', toOpts, toOpts[0] && toOpts[0].v))}
          ${fld('分配日期', `<input id="oaDate" type="date" value="${today()}">`)}
          ${fld('分配金额（元）*', `<input id="oaAmt" type="number" min="0" step="100" value="${Math.round(un)}">`, '不得超过未分配净产值')}
          ${fld('分配说明', `<input id="oaNote" placeholder="如：2026 年度二次分配">`)}
        </div><div class="modal-note">二次分配从本部门净产值（回款扣除税费后）中支出，可多次、可分给主管 / 副主管两人，累计不得超过净产值。</div>`,
      onSubmit(root) {
        const to = $('#oaTo', root).value, amt = Number($('#oaAmt', root).value), d = $('#oaDate', root).value || today();
        const cur = outputUnits().filter(x => x.type === 'plan' && x.deptId === deptId)[0].unalloc;
        if (!to || !(amt > 0)) { toast('请选择归属对象并填写分配金额', 'warn'); return false; }
        if (amt > cur + 0.5) { toast('分配金额不能超过未分配净产值 ' + money(cur), 'warn'); return false; }
        const no = nextNo('FP', db.allocations.map(a => a.id));
        db.allocations.push({ id: no, dept: deptId, to: to, amount: amt, date: d, by: user.personId, note: ($('#oaNote', root).value || '').trim() });
        logAct(`二次分配产值：${u.name} → ${person(to).name} ${money(amt)}`, '');
        saveDB(); render(); toast('产值二次分配已保存');
      }
    });
  }

  function openOutputCfgModal() {
    if (!canEditOutputCfg()) { toast('仅院长 / 项目经理可调整产值参数', 'warn'); return; }
    const cfg = outCfg(), f = cfg.fees, sp = cfg.split, sal = cfg.salary, bo = cfg.bonus;
    openModal({
      title: '产值核算参数设置',
      okText: '保存参数',
      wide: true,
      body: `<div class="form-grid">
        ${fld('人均回款目标（元 / 人）*', `<input id="ocPer" type="number" min="0" step="10000" value="${esc(cfg.perCapitaTarget)}">`, '人数变动时目标自动按人数重算')}
        ${fld('方案组回款占比（%）*', `<input id="ocSplit" type="number" min="0" max="100" step="1" value="${esc(sp.plan)}">`, '施工图组 = 100 − 方案组')}
        ${fld('增值税率（%）', `<input id="ocVat" type="number" min="0" max="100" step="0.5" value="${esc(cfg.vatRate)}">`)}
        ${fld('附加税（占增值税 %）', `<input id="ocSur" type="number" min="0" step="1" value="${esc(cfg.surchargeRate)}">`)}
        ${fld('资质费用（%）', `<input id="ocQual" type="number" min="0" max="100" step="0.5" value="${esc(f.qualify)}">`)}
        ${fld('院级综合管理费（%）', `<input id="ocAdmin" type="number" min="0" max="100" step="0.5" value="${esc(f.admin)}">`)}
        ${fld('部门经费（%）', `<input id="ocDept" type="number" min="0" max="100" step="0.5" value="${esc(f.dept)}">`)}
        ${fld('残保金 + 工会（%）', `<input id="ocUnion" type="number" min="0" max="100" step="0.5" value="${esc(f.union)}">`)}
        ${fld('坏账 / 质保准备（%）', `<input id="ocBad" type="number" min="0" max="100" step="0.5" value="${esc(f.bad)}">`)}
      </div>
      <div class="card-title" style="margin:14px 0 8px;font-size:14.5px">月薪基数（用于年终奖测算：1 个月工资）</div>
      <div class="form-grid">
        ${fld('设计一部 人均月薪（元）', `<input id="ocSalD1" type="number" min="0" step="500" value="${esc(sal.d1)}">`)}
        ${fld('设计二部 人均月薪（元）', `<input id="ocSalD2" type="number" min="0" step="500" value="${esc(sal.d2)}">`)}
        ${fld('设计三部 人均月薪（元）', `<input id="ocSalD3" type="number" min="0" step="500" value="${esc(sal.d3)}">`)}
        ${fld('施工图部 人均月薪（元）', `<input id="ocSalD4" type="number" min="0" step="500" value="${esc(sal.d4)}">`)}
      </div>
      <div class="modal-note">年终奖按达成率<strong>整档</strong>计算（不累进）：达成率 ≥${bo.t1}% 发 1 个月工资 ×${bo.c1}；≥${bo.t2}% ×${bo.c2}；≥${bo.t3}% ×${bo.c3}；低于 ${bo.t1}% 不发；低于 ${bo.optimizeBelow}% 列入人员优化观察名单。不扣企业所得税；修改后各部门目标、净产值与年终奖测算实时重算。</div>`,
      onSubmit(root) {
        const per = Number($('#ocPer', root).value), spPlan = Number($('#ocSplit', root).value);
        const vat = Number($('#ocVat', root).value), sur = Number($('#ocSur', root).value);
        const fees = { qualify: Number($('#ocQual', root).value), admin: Number($('#ocAdmin', root).value), dept: Number($('#ocDept', root).value), union: Number($('#ocUnion', root).value), bad: Number($('#ocBad', root).value) };
        if (!(per > 0)) { toast('人均回款目标必须大于 0', 'warn'); return false; }
        if (!(spPlan >= 0 && spPlan <= 100)) { toast('方案组占比应在 0–100% 之间', 'warn'); return false; }
        if (!(vat >= 0 && vat < 100) || !(sur >= 0)) { toast('税率参数不合法', 'warn'); return false; }
        for (const k in fees) { if (!(fees[k] >= 0 && fees[k] <= 100)) { toast('各项费率应在 0–100% 之间', 'warn'); return false; } }
        if (fees.qualify + fees.admin + fees.dept + fees.union + fees.bad > 100) { toast('各项费率合计已超过 100%，请检查', 'warn'); return false; }
        cfg.perCapitaTarget = per;
        cfg.split = { plan: spPlan, drawing: 100 - spPlan };
        cfg.vatRate = vat; cfg.surchargeRate = sur; cfg.fees = fees;
        cfg.salary = { d1: Number($('#ocSalD1', root).value) || 0, d2: Number($('#ocSalD2', root).value) || 0, d3: Number($('#ocSalD3', root).value) || 0, d4: Number($('#ocSalD4', root).value) || 0 };
        logAct(`调整产值参数：人均目标 ${money(per)}，拆分 ${cfg.split.plan}:${cfg.split.drawing}`, '');
        saveDB(); render(); toast('产值参数已保存，已按新口径重算');
      }
    });
  }

  /* ============================ 弹窗：排期 ============================ */
  function findSchNode(id) { return db.scheduleNodes.filter(n => n.id === id)[0] || null; }

  function openScheduleModal(p, node) {
    const isNew = !node;
    if (!node) node = { name: '', type: '方案', planDate: '', actualDate: '' };
    const typeOpts = ['方案', '评审', '交付', '施工图'];
    openModal({
      title: isNew ? '新增排期节点' : '编辑排期节点',
      body: `<div class="form-grid">
        ${fld('节点名称 *', `<input id="scName" value="${esc(node.name)}" placeholder="如：方案评审 / 施工图出图">`)}
        ${fld('节点类型', isNew ? selectHtml('scType', typeOpts, node.type) : `<input value="${esc(node.type)}" disabled>`)}
        ${fld('计划完成日期 *', `<input id="scPlan" type="date" value="${esc(node.planDate || '')}">`)}
        ${fld('实际完成日期', `<input id="scActual" type="date" value="${esc(node.actualDate || '')}">`)}
      </div><div class="modal-note">排期节点由项目经理 / 商务部主管统一维护。</div>`,
      onSubmit(root) {
        const name = $('#scName', root).value.trim(), plan = $('#scPlan', root).value, act = $('#scActual', root).value;
        if (!name || !plan) { toast('请填写节点名称与计划完成日期', 'warn'); return false; }
        if (act && act < plan) { toast('实际完成日期不能早于计划完成日期', 'warn'); return false; }
        if (isNew) {
          const type = $('#scType', root).value;
          db.scheduleNodes.push({ id: p.id + '_s' + Date.now(), pid: p.id, name: name, type: type, owner: type === '施工图' ? '施工图部' : '方案组', planDate: plan, actualDate: act });
          logAct(`新增排期节点「${name}」`, p.id);
          toast('排期节点已新增');
        } else {
          node.name = name; node.planDate = plan; node.actualDate = act;
          logAct(`更新排期节点「${name}」`, p.id);
          toast('排期节点已更新');
        }
        saveDB(); render();
      }
    });
  }
  function doneSchedule(n) {
    n.actualDate = today();
    logAct(`完成排期节点「${n.name}」`, n.pid);
    saveDB(); render(); toast('已标记完成');
  }

  /* ============================ 弹窗：评审评分 ============================ */
  function openReviewScoreModal(p, stage) {
    const d = rvDef(stage);
    if (!d) return;
    const rec = reviewOf(p.id, stage);
    const info0 = rvStageInfo(rec, stage);
    const status0 = info0.status;
    const existing = rec && rec.scores ? rec.scores : {};
    const editableParts = rvPartsOf(stage).filter(pt => canScoreReview(p, stage, pt));
    const canScoreRole = editableParts.length > 0;
    const canRect = canRectifyReview(p, rec);
    const locked = status0 === '待整改';            /* 待整改期间评分方暂不改分，待提交整改后复审 */
    const canScoreEdit = canScoreRole && !locked;
    const canRectEdit = canRect;                     /* 待整改 / 待复审 可填、可改整改回复 */
    let mode = 'view', okText = '关闭';
    if (canScoreEdit) { mode = 'score'; okText = status0 === '待复审' ? '复审并保存' : '保存评分'; }
    else if (canRectEdit) { mode = 'rectify'; okText = status0 === '待整改' ? '提交整改回复' : '保存整改回复'; }
    const items = rvItems(stage);
    const defDate = rec && rec.date ? rec.date : today();
    const defResult = rec && rec.result ? rec.result : '通过';
    const defNote = rec ? (rec.note || '') : '';
    const gmax = {};
    d.groups.forEach(g => { gmax[g.g] = g.items.reduce((s, it) => s + it.max, 0); });
    const rect = rec && rec.rectify ? rec.rectify : null;
    const recheck = rec && rec.recheck ? rec.recheck : null;

    let body = `<div class="rv-modal-top">
        <div><b>${esc(stage)}</b><span class="rv-w">权重 ${d.weight}%</span><span class="rv-w">${esc(d.scope)}</span></div>
        <div class="rv-w">满分 100 分${rec ? ' · 编号 ' + esc(rec.no) : ''} · <span class="badge b-${rvStatusCls(status0)}">${esc(status0)}</span></div>
      </div>`;
    if (status0 === '待整改') {
      body += `<div class="banner danger" style="margin-bottom:12px">评审结论：<b>${esc(rec.result)}</b> —— 待整改。由项目主管 / 副主管填写整改回复并提交复审；复审通过前本环节不计完成，项目不进入院内排名。</div>`;
    } else if (status0 === '待复审') {
      body += `<div class="banner warn" style="margin-bottom:12px">整改回复已提交（${esc(person(rect.by).name)} · ${esc(rect.date || '')}），待原评分方复审：复审可修改得分，并将评审结论改为「通过」后本环节方计完成。</div>`;
    } else if (status0 === '已完成' && recheck) {
      body += `<div class="banner info" style="margin-bottom:12px">本环节曾结论「需修改」，整改复审已通过（${esc(person(recheck.by).name)} · ${esc(recheck.date || '')}）。如再次修改评分，将结论改为需修改 / 未通过会进入新一轮整改。</div>`;
    }
    if (!canScoreRole && !canRectEdit) {
      body += `<div class="banner info" style="margin-bottom:12px">当前账号只读查看：本环节由 ${esc(d.scorer)} 评分${(status0 === '待整改' || status0 === '待复审') ? '，整改回复由项目主管 / 副主管填写' : ''}。</div>`;
    }
    if (stage === '深化交接评审') {
      const myTxt = canScoreEdit ? (editableParts.map(pt => rvPartShort(pt)).join('、') || '无') : (canRectEdit ? '整改回复' : '无');
      body += `<div class="banner info" style="margin-bottom:12px">深化交接评审由三方分别打分：<b>方案组</b>（成本估价表 / 设计条件 / 设计策略）、<b>施工图部</b>（园建）、<b>专业组</b>（绿化 / 电气 / 排水，由施工图部代录）。当前账号可编辑：${esc(myTxt)}。</div>`;
    }

    if (status0 === '待整改' || status0 === '待复审' || rect) {
      body += `<div class="rv-rect-box">
        <div class="rv-rect-title"><b>整改回复</b><span class="rv-rect-role">由项目主管 / 副主管填写，提交后待原评分方复审</span>${rect ? `<span class="rv-rect-meta">${esc(person(rect.by).name)} · ${esc(rect.date || '')} 提交</span>` : ''}</div>
        <div class="form-grid">
          ${fld('整改完成日期 *', `<input id="rvRectDate" type="date" value="${esc(rect && rect.date ? rect.date : today())}"${canRectEdit ? '' : ' disabled'}>`)}
          <label class="fld span2"><span class="fld-label">整改说明 *（≤ 300 字）</span><textarea id="rvRectNote" maxlength="300" placeholder="说明整改措施与结果，提交后由原评分方复审"${canRectEdit ? '' : ' disabled'}>${esc(rect ? (rect.note || '') : '')}</textarea></label>
        </div>
        ${recheck ? `<div class="rv-rect-done">复审通过：${esc(person(recheck.by).name)} · ${esc(recheck.date || '')}${recheck.note ? ' · ' + esc(recheck.note) : ''}</div>` : ''}
      </div>`;
    }

    const baseDisabled = canScoreEdit ? '' : ' disabled';
    body += `<div class="form-grid" style="margin-bottom:14px">
        ${fld('评审日期 *', `<input id="rvDate" type="date" value="${esc(defDate)}"${baseDisabled || (status0 === '待复审' ? ' disabled' : '')}>`)}
        ${fld('评审结论', `<select id="rvResult"${baseDisabled}>${opts([{ v: '通过', l: '通过' }, { v: '需修改', l: '需修改' }, { v: '未通过', l: '未通过' }], defResult)}</select>`)}
        <label class="fld span2"><span class="fld-label">评语 / 评审意见（选填，≤ 200 字）</span><textarea id="rvNote" maxlength="200" placeholder="填写主要扣分点或整改要求"${baseDisabled}>${esc(defNote)}</textarea></label>
      </div>`;

    d.groups.forEach(g => {
      let irows = '';
      g.items.forEach((it, ii) => {
        const part = it.part || d.part || 'all';
        const can = canScoreEdit && canScoreReview(p, stage, part);
        const cur = rvVal(rec, it.k);
        const ctrl = can
          ? `<input class="rv-inp" type="number" min="0" max="${it.max}" step="0.5" data-k="${it.k}" data-max="${it.max}" data-g="${g.g}" value="${cur == null ? '' : rvFmt(cur)}" placeholder="0-${rvFmt(it.max)}">`
          : (cur == null ? `<span class="rv-pending">${stage === '深化交接评审' ? '待' + esc(rvPartShort(part)) + '评分' : '—'}</span>` : `<b>${rvFmt(cur)}</b>`);
        irows += `<tr>
          <td class="rv-idx">${ii + 1}</td>
          <td><b class="rv-iname">${esc(it.name)}</b>${stage === '深化交接评审' ? ` <span class="rv-tag">${esc(rvPartShort(part))}</span>` : ''}<div class="rv-desc">${esc(it.desc || '')}</div></td>
          <td class="num rv-max">${rvFmt(it.max)}</td>
          <td class="num">${ctrl}</td>
        </tr>`;
      });
      body += `<div class="rv-mgroup">
        <div class="rv-mgroup-head"><span>${esc(g.name)}</span><span class="rv-gsum" data-gsum="${g.g}"></span></div>
        <table class="tbl rv-rubric">
          <thead><tr><th class="rv-idx">#</th><th>评审标准 / 评分依据</th><th class="num rv-max">分值</th><th class="num" style="width:104px">得分</th></tr></thead>
          <tbody>${irows}</tbody>
        </table>
      </div>`;
    });

    body += `<div class="rv-msum">
        <span>已评 <b id="rvTotalCnt">0 / 0</b> 项 · 本环节合计</span>
        <span><b id="rvTotalNum">0</b><span class="rv-of">/ 100 分</span>${canScoreEdit ? ' · 留空表示不计分' : ''}</span>
      </div>
      <div class="modal-note">分值须为 0–分值上限，最小步长 0.5。${stage === '深化交接评审' ? '各评分方只保存自己负责的部分，不会覆盖其他方已录入的分数。' : ''}${locked ? '本环节处于待整改：评分暂锁定，待主管 / 副主管提交整改回复后由原评分方复审改分。' : ''}${status0 === '待复审' && canScoreEdit ? '复审：可修改得分并将结论改为「通过」，保存后本环节完成。' : ''}</div>`;

    openModal({
      title: (status0 === '待整改' ? '整改回复 · ' : (status0 === '待复审' ? '复审 · ' : (canScoreEdit ? '评审评分 · ' : '评审明细 · '))) + stage + ' · ' + p.name,
      okText: okText,
      xwide: true,
      body: body,
      onMount(root) {
        function recalc() {
          const gsum = {}, gfill = {};
          let sum = 0, filled = 0;
          items.forEach(it => {
            let v = null;
            const inp = root.querySelector('.rv-inp[data-k="' + it.k + '"]');
            if (inp) {
              const raw = inp.value.trim();
              if (raw !== '' && isFinite(Number(raw))) v = Number(raw);
              const bad = raw !== '' && (!isFinite(Number(raw)) || Number(raw) < 0 || Number(raw) > it.max + 1e-9 || Math.abs(Number(raw) * 2 - Math.round(Number(raw) * 2)) > 1e-9);
              inp.classList.toggle('bad', bad);
            } else {
              v = rvVal(rec, it.k);
            }
            if (v != null) { sum += v; filled++; gsum[it.g] = (gsum[it.g] || 0) + v; gfill[it.g] = (gfill[it.g] || 0) + 1; }
          });
          $$('[data-gsum]', root).forEach(el => {
            const g = el.dataset.gsum;
            el.textContent = (gfill[g] ? rvFmt(rvRound(gsum[g])) : '—') + ' / ' + rvFmt(gmax[g] || 0);
          });
          const n = root.querySelector('#rvTotalNum'), c = root.querySelector('#rvTotalCnt');
          if (n) n.textContent = rvFmt(rvRound(sum));
          if (c) c.textContent = filled + ' / ' + items.length;
        }
        root.addEventListener('input', recalc);
        recalc();
      },
      onSubmit(root) {
        if (mode === 'view') return true;
        if (mode === 'rectify') {
          const rDate = $('#rvRectDate', root).value, rNote = ($('#rvRectNote', root).value || '').trim();
          if (!rNote) { toast('请填写整改说明', 'warn'); return false; }
          if (!rDate) { toast('请选择整改完成日期', 'warn'); return false; }
          if (!rec) { toast('评审记录不存在，无法提交整改回复', 'warn'); return false; }
          rec.rectify = { note: rNote, date: rDate, by: user.personId, at: today() };
          rec.updatedBy = user.personId; rec.updatedAt = today();
          logAct(`提交评审整改回复：${p.name} · ${stage}（${status0 === '待整改' ? '待复审' : '更新整改回复'}）`, p.id);
          saveDB(); render();
          toast(status0 === '待整改' ? '整改回复已提交，待原评分方复审' : '整改回复已更新', 'ok');
          return true;
        }
        /* mode === 'score'：首次评分 / 修改评分 / 复审 */
        const date = $('#rvDate', root).value, note = ($('#rvNote', root).value || '').trim(), result = $('#rvResult', root).value;
        if (!date) { toast('请选择评审日期', 'warn'); return false; }
        const next = Object.assign({}, existing);
        let err = '', ownFilled = 0;
        for (const it of items) {
          const inp = root.querySelector('.rv-inp[data-k="' + it.k + '"]');
          if (!inp) continue;
          const raw = inp.value.trim();
          if (raw === '') { if (next[it.k] != null) delete next[it.k]; continue; }
          const v = Number(raw);
          if (!isFinite(v) || v < 0 || v > it.max + 1e-9) { err = `「${it.name}」得分需在 0–${rvFmt(it.max)} 之间`; break; }
          if (Math.abs(v * 2 - Math.round(v * 2)) > 1e-9) { err = `「${it.name}」得分最小步长为 0.5`; break; }
          next[it.k] = Math.round(v * 10) / 10; ownFilled++;
        }
        if (err) { toast(err, 'warn'); return false; }
        if (!ownFilled) { toast('请至少填写一项本环节得分', 'warn'); return false; }
        /* 复审时若当前账号同时可改整改回复，一并保存整改回复 */
        let rectNoteVal = '', rectDateVal = '';
        if (canRectEdit) {
          const rnEl = root.querySelector('#rvRectNote'), rdEl = root.querySelector('#rvRectDate');
          if (rnEl && rdEl) {
            rectNoteVal = (rnEl.value || '').trim(); rectDateVal = rdEl.value;
            if (status0 === '待复审') {
              if (!rectNoteVal) { toast('请填写整改说明', 'warn'); return false; }
              if (!rectDateVal) { toast('请选择整改完成日期', 'warn'); return false; }
            }
          }
        }
        let r = rec;
        const isNew = !r;
        if (!r) {
          r = { id: 'rv_' + p.id + '_' + Date.now(), no: nextNo('PS', (db.reviews || []).map(x => x.no)), pid: p.id, stage: stage, scores: {}, parts: {}, by: user.personId };
          db.reviews.push(r);
        }
        const wasStatus = status0;
        r.scores = next;
        r.result = result; r.note = note;
        r.updatedBy = user.personId; r.updatedAt = today();
        if (wasStatus === '待复审') {
          /* 复审：保留原评审日期与各评分方记录；结论改为通过即完成 */
          if (result === '通过') r.recheck = { by: user.personId, date: today(), note: '复审通过' };
          if (rectNoteVal && rectDateVal) r.rectify = { note: rectNoteVal, date: rectDateVal, by: (r.rectify && r.rectify.by) || user.personId, at: today() };
        } else {
          if (wasStatus === '已完成' && result !== '通过') { delete r.rectify; delete r.recheck; }
          r.date = date;
          r.parts = r.parts || {};
          editableParts.forEach(pt => {
            const has = items.some(it => it.part === pt && next[it.k] != null);
            if (has) r.parts[pt] = { by: user.personId, date: date };
          });
        }
        const inf = rvStageInfo(r, stage);
        const sumTxt = rvFmt(inf.pr.sum);
        logAct(`${isNew ? '录入' : (wasStatus === '待复审' ? '复审' : '保存')}评审评分：${p.name} · ${stage}（${sumTxt} 分，${inf.status}）`, p.id);
        saveDB(); render();
        if (inf.status === '已完成') toast(wasStatus === '待复审' ? `${stage}复审通过，得分 ${sumTxt} 分` : `${stage}已完成，得分 ${sumTxt} 分`, 'ok');
        else if (inf.status === '待整改') toast(`已保存：结论「${result}」，进入待整改（需填写整改回复后复审）`, 'warn');
        else if (inf.status === '待复审') toast(`已保存：维持结论「${result}」，仍待复审`, 'warn');
        else toast(`评分已保存（已评 ${inf.pr.filled} / ${inf.pr.count} 项，当前 ${sumTxt} 分）`);
        return true;
      }
    });
  }

  function openBenchModal() {
    if (!(user.role === '院长' || user.role === '项目经理')) { toast('仅院长 / 项目经理可维护对标数据', 'warn'); return; }
    ensureReviews();
    const rows = db.reviewBenchmarks;
    const body = `<div class="form-grid">
        ${rows.map((b, i) => fld(esc(b.name) + ' 院内评分（0–100）', `<input class="rv-bench-inp" data-i="${i}" type="number" min="0" max="100" step="0.1" value="${esc(b.score)}">`, esc(b.note || '2026 年度院内评分均值'))).join('')}
      </div>
      <div class="modal-note">本院院内评分自动按设计一部 / 二部 / 三部院内评分的均值计算，无需填写；修改外院分数后，横向对比与排名实时刷新。</div>`;
    openModal({
      title: '维护对标院数据', okText: '保存', wide: true, body,
      onSubmit(root) {
        const vals = rows.map((b, i) => Number(root.querySelector('.rv-bench-inp[data-i="' + i + '"]').value));
        for (let i = 0; i < vals.length; i++) {
          if (!(vals[i] >= 0 && vals[i] <= 100)) { toast('对标分数应在 0–100 之间', 'warn'); return false; }
        }
        rows.forEach((b, i) => { b.score = Math.round(vals[i] * 10) / 10; });
        logAct('更新外院对标分数：' + rows.map(b => b.name + ' ' + b.score).join('、'), '');
        saveDB(); render(); toast('对标数据已更新');
      }
    });
  }

  function openResetModal() {
    openModal({
      title: '重置演示数据',
      okText: '确认重置',
      body: `<div style="font-size:14.5px; line-height:1.8; color:var(--ink-2); padding-bottom:8px">将把系统内所有数据恢复为初始演示数据（项目、合同、补充协议、请款、回款、产值、排期、评审），<b>当前录入的修改会全部丢失</b>，并退出登录。</div>`,
      onSubmit() {
        db = window.seedDB(); ensurePayExtras(); ensureStaff(); saveDB();
        ui.staffPage = 1; ui.filters = {};
        user = null; me = null;
        try { sessionStorage.removeItem(SS_USER); } catch (e) {}
        closeModal();
        location.hash = '#/login';
        render();
        toast('演示数据已重置');
      }
    });
  }

  /* ============================ 事件 ============================ */
  function applyFilters() {
    $$('[data-filter]').forEach(el => { ui.filters[el.dataset.filter] = el.value; });
    ui.schPage = 1; ui.staffPage = 1;
    render();
  }

  function handleAction(act, el) {
    const pid = el.dataset.pid, id = el.dataset.id;
    switch (act) {
      case 'do-login': doLogin(); break;
      case 'fill-demo': {
        const a = $('#loginAcc'), p = $('#loginPwd');
        if (a) { a.value = el.dataset.acc; a.focus(); }
        if (p) { p.value = '123456'; }
        const err = $('#loginErr'); if (err) err.textContent = '';
        break;
      }
      case 'forgot': toast('请联系系统管理员重置密码'); break;
      case 'logout': doLogout(); break;
      case 'toggle-side': ui.narrow = !ui.narrow; render(); break;
      case 'apply-filter': applyFilters(); break;
      case 'ck-pie': {
        const c = $('.content'), st = c ? c.scrollTop : 0;
        ui.ckPieMode = el.dataset.mode === 'contract' ? 'contract' : 'received';
        render();
        const c2 = $('.content'); if (c2) c2.scrollTop = st;
        break;
      }
      case 'reset-filter': ui.filters = {}; ui.schPage = 1; ui.staffPage = 1; render(); break;
      case 'sch-page': {
        const n = Number(el.dataset.page);
        if (!(n >= 1) || n === ui.schPage) break;
        ui.schPage = n; render();
        const c = $('.content'); if (c) c.scrollTop = 0;
        break;
      }
      case 'sch-gantt-today': { if (schGantt) schGantt.scroll_current(); break; }
      case 'toggle-sch-fold': { ui.schFold = !ui.schFold; render(); const c = $('.content'); if (c) c.scrollTop = Math.max(0, c.scrollTop - 80); break; }
      case 'staff-page': {
        const n = Number(el.dataset.page);
        if (!(n >= 1) || n === ui.staffPage) break;
        ui.staffPage = n; render();
        const c = $('.content'); if (c) c.scrollTop = 0;
        break;
      }
      case 'staff-new': openStaffModal(null); break;
      case 'staff-edit': { const s = staffById(el.dataset.id); if (s) openStaffModal(s); break; }
      case 'staff-transfer': { const s = staffById(el.dataset.id); if (s) openTransferModal(s); break; }
      case 'staff-leave': { const s = staffById(el.dataset.id); if (s) openLeaveModal(s); break; }
      case 'staff-acct-open': { const s = staffById(el.dataset.id); if (s) openAccountModal(s); break; }
      case 'staff-acct-disable': { const s = staffById(el.dataset.id); if (s) openDisableAccountModal(s); break; }
      case 'staff-acct-enable': { const s = staffById(el.dataset.id); if (s) enableStaffAccount(s); break; }
      case 'close-modal': closeModal(); break;
      case 'edit-contract': { const p = project(pid); if (p) openContractModal(p); break; }
      case 'add-amendment': { const p = project(pid); if (p) openAmendmentModal(p); break; }
      case 'add-paynode': { const p = project(pid); if (p) openPayNodeModal(p, null); break; }
      case 'pay-start': startPayFlow(); break;
      case 'edit-project': { const p = project(el.dataset.id || pid); if (p) openProjectEditModal(p); break; }
      case 'pay-withdraw': { const rq = findPayRequest(id); if (rq) withdrawPayRequest(rq); break; }
      case 'pay-void': { const rq = findPayRequest(id); if (rq) openVoidPayModal(rq); break; }
      case 'pay-resubmit': { const rq = findPayRequest(id); if (rq) openResubmitPayModal(rq); break; }
      case 'pay-op-reset': render(); toast('已重置填写内容'); break;
      case 'pay-flow-next': {
        const req = findPayRequest(id);
        if (req) {
          const idx = req.steps.findIndex(s => s.status === 'active');
          if (idx === 4) openPayInvoiceModal(req);
          else if (idx > 0) openPayApproveModal(req);
        }
        break;
      }
      case 'edit-paynode': { const n = findPayNode(id); if (n) { const p = project(n.pid); if (p) openPayNodeModal(p, n); } break; }
      case 'pay-paynode': { const n = findPayNode(id); if (n) openPayRecordModal(n); break; }
      case 'invoice-paynode': { const n = findPayNode(id); if (n) openInvoiceModal(n); break; }
      case 'rc-register': { const req = findPayRequest(id); if (req) openRegisterReceiptModal(req); break; }
      case 'alloc-output': openOutputAllocModal(el.dataset.dept); break;
      case 'open-output-cfg': openOutputCfgModal(); break;
      case 'add-schedule': { const p = project(pid); if (p) openScheduleModal(p, null); break; }
      case 'edit-schedule': { const n = findSchNode(id); if (n) { const p = project(n.pid); if (p) openScheduleModal(p, n); } break; }
      case 'done-schedule': { const n = findSchNode(id); if (n) doneSchedule(n); break; }
      case 'score-review': { const p = project(pid); if (p) openReviewScoreModal(p, el.dataset.stage); break; }
      case 'edit-bench': openBenchModal(); break;
      case 'reset-db': openResetModal(); break;
      case 'save-settings': {
        const pay = Number($('#setPayRemind').value), al = Number($('#setAllocRemind').value);
        if (!(pay > 0) || !(al > 0)) { toast('请填写有效的提醒天数', 'warn'); break; }
        db.settings.payRemindDays = pay; db.settings.allocRemindDays = al;
        saveDB(); render(); toast('提醒参数已保存'); break;
      }
      default: break;
    }
  }

  document.addEventListener('click', e => {
    const el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    handleAction(el.dataset.act, el);
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t && t.matches && t.matches('select[data-filter]')) applyFilters();
  });

  window.addEventListener('hashchange', render);

  /* ============================ 启动 ============================ */
  function init() {
    db = loadDB();
    ensurePayExtras();
    ensureStaff();
    try {
      const s = sessionStorage.getItem(SS_USER);
      if (s) {
        const o = JSON.parse(s);
        const u = db.users.filter(x => x.account === o.account)[0];
        if (u) { user = { account: u.account, role: u.role, personId: u.personId }; me = person(u.personId); }
      }
    } catch (e) {}
    if (!location.hash) location.hash = '#/login';
    render();
  }
  init();
})();
