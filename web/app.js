(function () {
  'use strict';
  var D = window.DATA, P = window.Planner, KEY = 'osrs-quest-optimizer-v1';
  var TIERS = ['Easy', 'Medium', 'Hard', 'Elite'];
  var REGIONS = D.diaries.map(function (d) { return d.region; }).filter(function (r, i, a) { return a.indexOf(r) === i; });
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, props, html) { var e = document.createElement(tag); Object.assign(e, props || {}); if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }

  var S = { rsn: '', xp: {}, boosts: Object.assign({}, D.boosts), doneQuests: {}, doneDiaries: {}, diaryTargets: {}, lampPriority: [], lampExclude: [], shortFirst: false, deprioritize: false, lastFetch: 0, statsAt: 0, rp: null, manual: null, boostsVersion: D.boostsVersion };
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); if (saved) Object.keys(S).forEach(function (k) { if (saved[k] != null) S[k] = saved[k]; }); } catch (e) {}
  if (saved && saved.boostsVersion !== D.boostsVersion) S.boosts = Object.assign({}, D.boosts); // new default boost table replaces older saved values
  S.boostsVersion = D.boostsVersion;
  function defaultXp(s) { return s === 'Hitpoints' ? 1154 : 0; }
  D.skills.forEach(function (s) { if (S.xp[s] == null) S.xp[s] = defaultXp(s); if (S.boosts[s] == null) S.boosts[s] = 0; });
  // Drop ticks for quest names that no longer exist in the data (e.g. the two Shield of Arrav variants were merged).
  function cleanDone() {
    Object.keys(S.doneQuests).forEach(function (n) {
      if (D.quests[n]) return;
      delete S.doneQuests[n];
      if (/^Shield of Arrav - /.test(n)) S.doneQuests['Shield of Arrav'] = true;
    });
  }
  cleanDone();
  // Manual changes {"q:<quest>"|"d:<Region|Tier>": {on, at}} sit on top of the last RuneProfile data (S.rp). A change lasts until a
  // RuneProfile sync newer than it that lists that item; then RuneProfile wins. Old saves: existing ticks become manual at 0.
  function migrate() {
    if (S.manual) return;
    S.manual = {};
    Object.keys(S.doneQuests).forEach(function (n) { S.manual['q:' + n] = { on: true, at: 0 }; });
    Object.keys(S.doneDiaries).forEach(function (k) { S.manual['d:' + k] = { on: true, at: 0 }; });
  }
  migrate();
  // Runs a user action on doneQuests/doneDiaries (incl. cascades) and records every item it changed as a manual change.
  function userChange(fn) {
    var bq = Object.assign({}, S.doneQuests), bd = Object.assign({}, S.doneDiaries), now = Date.now();
    fn();
    Object.keys(Object.assign({}, bq, S.doneQuests)).forEach(function (n) { if (!!bq[n] !== !!S.doneQuests[n]) S.manual['q:' + n] = { on: !!S.doneQuests[n], at: now }; });
    Object.keys(Object.assign({}, bd, S.doneDiaries)).forEach(function (k) { if (!!bd[k] !== !!S.doneDiaries[k]) S.manual['d:' + k] = { on: !!S.doneDiaries[k], at: now }; });
  }
  function isPending(key) { var id = key.slice(2); return !!(S.manual[key] && S.rp && (key[0] === 'q' ? S.rp.known : S.rp.knownD)[id]); }
  function recompute() {
    S.doneQuests = {}; S.doneDiaries = {};
    if (S.rp) { S.rp.quests.forEach(function (n) { tickQuest(n, true); }); S.rp.diaries.forEach(function (k) { S.doneDiaries[k] = true; }); }
    Object.keys(S.manual).forEach(function (key) {
      var id = key.slice(2), t = key[0] === 'q' ? S.doneQuests : S.doneDiaries;
      if (key[0] === 'q' && !D.quests[id]) return;
      if (S.manual[key].on) t[id] = true; else delete t[id];
    });
  }

  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); $('saved').textContent = 'Saved locally'; } catch (e) { $('saved').textContent = 'Not saved: ' + e.message; } }
  function setErr(m) { $('err').textContent = m || ''; }

  // ---- stats ------------------------------------------------------------------------------------------------
  // Unranked skills come back as -1: set them to the account minimum rather than keeping old values.
  function applyStats(map) {
    var n = 0, unranked = [];
    D.skills.forEach(function (s) {
      if (map[s] != null && map[s] >= 0) { S.xp[s] = Math.max(map[s], defaultXp(s)); n++; }
      else { S.xp[s] = defaultXp(s); unranked.push(s); }
    });
    if (!n) throw new Error('No skills found in the data');
    renderSkills(); update();
    return unranked.length ? 'Unranked or missing, set to minimum (edit in the table): ' + unranked.join(', ') : '';
  }
  // Skill lists from RuneProfile ({name, xp}) and the hiscores JSON ({name, xp}, "Runecrafting") share a shape.
  function fromSkillList(arr) {
    var m = {};
    if (!Array.isArray(arr)) throw new Error('Unrecognised skills format');
    arr.forEach(function (r) { var n = r.name === 'Runecrafting' ? 'Runecraft' : r.name; if (D.skills.indexOf(n) >= 0) m[n] = r.xp; });
    return m;
  }
  // Stores what RuneProfile reports, drops manual changes older than its last sync (for items it lists) and rebuilds the ticks.
  // Recipe for Disaster comes as one quest: finished ticks all its parts.
  function applyProgress(j) {
    var rp = { quests: [], known: {}, diaries: [], knownD: {}, at: Date.parse(String(j.updatedAt).replace(' ', 'T') + 'Z') || 0 }, kept = 0; // updatedAt is UTC without zone
    (j.quests || []).forEach(function (q) {
      var names = q.name === 'Recipe for Disaster' ? QNAMES.filter(function (n) { return /^Recipe for Disaster - /.test(n); }) : [QNORM[normName(q.name)]];
      names.forEach(function (n) { if (!n) return; rp.known[n] = 1; if (q.state === 'finished') rp.quests.push(n); });
    });
    (j.achievementDiaries || []).forEach(function (a) {
      if (REGIONS.indexOf(a.area) < 0) return;
      (a.tiers || []).forEach(function (t) { var k = a.area + '|' + t.tier; rp.knownD[k] = 1; if (t.total > 0 && t.completed >= t.total) rp.diaries.push(k); });
    });
    S.rp = rp;
    Object.keys(S.manual).forEach(function (key) { if (!isPending(key)) return; if (S.manual[key].at < rp.at) delete S.manual[key]; else kept++; });
    recompute(); renderQuests(); renderDiaries();
    return 'RuneProfile: ' + rp.quests.length + ' quests, ' + rp.diaries.length + ' diary tiers done' + (kept ? '; ' + kept + ' newer manual changes kept until the next sync' : '') + '. ';
  }
  // Loads stats, quests and diaries from RuneProfile (data the RuneLite plugin uploaded at its last sync).
  // auto = silent refresh on page load: failures keep the saved state.
  function loadProfile(name, auto) {
    S.rsn = name; setErr(auto ? '' : 'Loading…');
    return fetch('https://api.runeprofile.com/v1/accounts/' + encodeURIComponent(name) + '/full').then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? 'No RuneProfile for this name (sync with the RuneLite plugin first)' : 'HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var p = applyProgress(j), m = applyStats(fromSkillList(j.skills));
      S.lastFetch = Date.now(); S.statsAt = S.rp.at;
      save(); renderAge(); setErr(p + m);
    }).catch(function (e) { setErr(auto ? 'Auto-refresh failed, using saved data: ' + e.message : e.message); });
  }
  function renderAge() {
    var min = Math.max(0, Math.floor((Date.now() - S.statsAt) / 60000));
    var ago = min < 1 ? 'just now' : min < 60 ? min + ' min ago' : min < 48 * 60 ? Math.floor(min / 60) + ' h ago' : Math.floor(min / 1440) + ' days ago';
    $('age').textContent = S.statsAt ? 'RuneProfile last synced ' + ago : '';
  }
  renderAge();
  $('load').onclick = function () { var name = $('rsn').value.trim(); if (name) loadProfile(name, false); };

  function renderSkills() {
    var tb = $('skills'); tb.innerHTML = '';
    D.skills.forEach(function (s) {
      var tr = el('tr'), xi = el('input', { className: 'xp', value: fmt(S.xp[s]), type: 'text', inputMode: 'numeric' }), bi = el('input', { className: 'bo', value: S.boosts[s], type: 'number', min: 0 });
      var lv = el('td', { className: 'n' }, P.levelOf(S.xp[s]));
      xi.onchange = function () { S.xp[s] = +xi.value.replace(/\D/g, '') || 0; xi.value = fmt(S.xp[s]); lv.textContent = P.levelOf(S.xp[s]); update(); };
      bi.onchange = function () { S.boosts[s] = Math.max(0, +bi.value || 0); update(); };
      tr.appendChild(el('td', {}, s));
      [xi, null, bi].forEach(function (c, i) { var td = i === 1 ? lv : el('td', { className: 'n' }); if (c) td.appendChild(c); tr.appendChild(td); });
      tb.appendChild(tr);
    });
  }

  // ---- lamp priority ----------------------------------------------------------------------------------------
  function lampable(s) { return D.skills.indexOf(s) >= 0 && (S.lampExclude || []).indexOf(s) < 0; }
  // Dropdowns match "Never use lamps on": combat skills are not offered (the planner never lamps them) and
  // skills already in the list are hidden, so each list is short. A row keeps its own current skill.
  function renderPrio() {
    var box = $('prio'); box.innerHTML = '';
    S.lampPriority = (S.lampPriority || []).filter(lampable);
    function opts(cur) {
      return D.skills.filter(function (k) {
        return lampable(k) && (k === cur || (D.combatSkills.indexOf(k) < 0 && S.lampPriority.indexOf(k) < 0));
      });
    }
    S.lampPriority.forEach(function (s, i) {
      var sel = el('select', {}, opts(s).map(function (k) { return '<option>' + k + '</option>'; }).join(''));
      sel.value = s;
      sel.onchange = function () { S.lampPriority[i] = sel.value; renderPrio(); update(); };
      var rm = el('button', { title: 'Remove', type: 'button' }, '✕');
      rm.onclick = function () { S.lampPriority.splice(i, 1); renderPrio(); update(); };
      box.appendChild(el('span', { className: 'dim' }, (i + 1) + '.')); box.appendChild(sel); box.appendChild(rm);
    });
    var free = opts('');
    if (!free.length) return;
    var add = el('select', {}, '<option value="">+ Add skill…</option>' + free.map(function (k) { return '<option>' + k + '</option>'; }).join(''));
    add.setAttribute('aria-label', 'Add a skill to lamp priority');
    add.onchange = function () { if (!add.value) return; S.lampPriority.push(add.value); renderPrio(); update(); };
    box.appendChild(add);
  }

  // ---- skills excluded from lamps ---------------------------------------------------------------------------
  // Combat skills are not offered: the planner never puts lamps there anyway.
  function renderExclude() {
    var box = $('exclude'); box.innerHTML = '';
    S.lampExclude = (S.lampExclude || []).filter(function (s) { return D.skills.indexOf(s) >= 0; });
    S.lampExclude.forEach(function (s) {
      var rm = el('button', { title: 'Allow lamps on ' + s + ' again', type: 'button' }, s + ' ✕');
      rm.onclick = function () { S.lampExclude = S.lampExclude.filter(function (k) { return k !== s; }); renderExclude(); renderPrio(); update(); };
      box.appendChild(rm);
    });
    var free = D.skills.filter(function (s) { return lampable(s) && D.combatSkills.indexOf(s) < 0; });
    if (!free.length) return;
    var sel = el('select', {}, '<option value="">+ Exclude skill…</option>' + free.map(function (k) { return '<option>' + k + '</option>'; }).join(''));
    sel.setAttribute('aria-label', 'Exclude a skill from lamps');
    sel.onchange = function () { if (!sel.value) return; S.lampExclude.push(sel.value); renderExclude(); renderPrio(); update(); };
    box.appendChild(sel);
  }

  // ---- diary goals ------------------------------------------------------------------------------------------
  function renderGoals() {
    var g = $('goals'); g.innerHTML = '<span class="h">Region</span><span class="h" style="grid-column:2/-1">Target tier</span>';
    REGIONS.forEach(function (r) {
      var sel = el('select', {}, ['None'].concat(TIERS).map(function (t) { return '<option>' + t + '</option>'; }).join(''));
      sel.value = S.diaryTargets[r] || 'None'; sel.style.gridColumn = '2/-1';
      sel.onchange = function () { S.diaryTargets[r] = sel.value; update(); };
      g.appendChild(el('span', {}, esc(r))); g.appendChild(sel);
    });
  }
  $('setall').onchange = function () { REGIONS.forEach(function (r) { S.diaryTargets[r] = $('setall').value; }); renderGoals(); update(); };

  // ---- checklists ------------------------------------------------------------------------------------------
  var QNAMES = Object.keys(D.quests).sort();
  var dependents = {};
  QNAMES.forEach(function (n) { (D.quests[n].pre || []).forEach(function (p) { (dependents[p] = dependents[p] || []).push(n); }); });
  function tickQuest(n, on) {
    if (on) { if (S.doneQuests[n]) return; S.doneQuests[n] = true; (D.quests[n].pre || []).forEach(function (p) { if (D.quests[p]) tickQuest(p, true); }); }
    else { if (!S.doneQuests[n]) return; delete S.doneQuests[n]; (dependents[n] || []).forEach(function (d) { tickQuest(d, false); }); }
  }
  // Match RuneProfile quest names to ours (case/punctuation-insensitive).
  function normName(s) { return s.toLowerCase().replace(/&/g, 'and').replace(/^the /, '').replace(/[^a-z0-9]/g, ''); }
  var QNORM = {}; QNAMES.forEach(function (n) { QNORM[normName(n)] = n; });
  // Items RuneProfile does not report. Ones a done diary requires are ticked automatically; the rest are ticked by hand.
  var UNTRACKED = QNAMES.filter(function (n) { return D.quests[n].untracked; });
  function impliedBy(n) { return D.diaries.filter(function (d) { return d.quests.indexOf(n) >= 0 && S.doneDiaries[d.region + '|' + d.tier]; }).map(function (d) { return d.region + ' ' + d.tier; }); }
  function renderUntracked() {
    var box = $('untracked'), done = 0; box.innerHTML = '';
    UNTRACKED.forEach(function (n) {
      var by = impliedBy(n); if (by.length && !S.doneQuests[n]) tickQuest(n, true);
      if (S.doneQuests[n]) done++;
      var cb = el('input', { type: 'checkbox', checked: !!S.doneQuests[n], disabled: by.length > 0 });
      cb.onchange = function () { userChange(function () { tickQuest(n, cb.checked); }); renderQuests(); update(); };
      var lab = el('label', { className: S.doneQuests[n] ? '' : 'todo' }); lab.appendChild(cb);
      lab.appendChild(document.createTextNode(' ' + n.replace('Balloon Transport - ', 'Balloon: ') + (by.length ? ' (auto: ' + by[0] + ' diary done)' : '')));
      box.appendChild(lab);
    });
    $('uhead').textContent = 'Tick by hand (RuneProfile does not report these) ' + done + '/' + UNTRACKED.length;
  }
  function questMatches(n) {
    var q = D.quests[n], t = $('qtype').value, s = $('qsearch').value.toLowerCase();
    if (t === 'Mini' ? q.type !== 'MINIQUEST' : (t !== 'All' && q.type !== t)) return false;
    return !s || n.toLowerCase().indexOf(s) >= 0;
  }
  function renderQuests() {
    renderUntracked();
    var l = $('qlist'); l.innerHTML = '';
    var done = 0, total = 0;
    // The game counts Recipe for Disaster as one quest: count only its final part (which requires all the others).
    QNAMES.forEach(function (n) {
      if (D.quests[n].type === 'MINIQUEST') return;
      if (/^Recipe for Disaster - /.test(n) && n !== 'Recipe for Disaster - Defeating the Culinaromancer') return;
      total++; if (S.doneQuests[n]) done++;
    });
    $('tq').textContent = 'Quests ' + done + '/' + total;
    QNAMES.filter(function (n) { return !D.quests[n].untracked && questMatches(n); }).forEach(function (n) {
      var q = D.quests[n], cb = el('input', { type: 'checkbox', checked: !!S.doneQuests[n] });
      cb.onchange = function () { userChange(function () { tickQuest(n, cb.checked); }); renderQuests(); update(); };
      var lab = el('label'); lab.appendChild(cb); lab.appendChild(document.createTextNode(' ' + n + (q.type === 'MINIQUEST' ? ' (mini)' : '') + (isPending('q:' + n) ? ' (manual)' : '')));
      l.appendChild(lab);
    });
  }
  function renderDiaries() {
    var g = $('dlist'); g.innerHTML = '<span class="h">Region</span>' + TIERS.map(function (t) { return '<span class="h" style="text-align:center">' + t.slice(0, 3) + '</span>'; }).join('');
    g.style.gridTemplateColumns = '1fr repeat(4, 34px)';
    REGIONS.forEach(function (r) {
      g.appendChild(el('span', {}, esc(r)));
      TIERS.forEach(function (t, i) {
        var k = r + '|' + t, cb = el('input', { type: 'checkbox', checked: !!S.doneDiaries[k] }), lab = el('label'); lab.appendChild(cb);
        cb.onchange = function () {
          userChange(function () { TIERS.forEach(function (t2, j) { var k2 = r + '|' + t2; if (cb.checked && j <= i) S.doneDiaries[k2] = true; if (!cb.checked && j >= i) delete S.doneDiaries[k2]; }); });
          renderDiaries(); renderQuests(); update();
        };
        if (isPending('d:' + k)) lab.title = 'Manual change, RuneProfile overrules it at its next sync';
        g.appendChild(lab);
      });
    });
  }
  function setTab(q) { $('qpane').hidden = !q; $('dpane').hidden = q; $('tq').className = q ? 'on' : ''; $('td').className = q ? '' : 'on'; }
  $('tq').onclick = function () { setTab(true); }; $('td').onclick = function () { setTab(false); };
  $('qsearch').oninput = renderQuests; $('qtype').onchange = renderQuests;

  // ---- plan view -------------------------------------------------------------------------------------------
  // [{lamp, n}]: equal lamps (same source, amount, skill and purpose) together, in their first order
  function groupLamps(lamps) {
    var by = {}, out = [];
    lamps.forEach(function (l) {
      var k = [l.from, l.amount, l.skill, l.minLvl, l.next || ''].join('|');
      if (by[k]) by[k].n++; else out.push(by[k] = { lamp: l, n: 1 });
    });
    return out;
  }
  function times(n, amount) { return (n > 1 ? n + ' × ' : '') + 'lamp ' + fmt(amount); }
  // Lamps used at this step. Those from an earlier quest or diary (kept until a skill reached their minimum level) say so.
  function lampLines(s) {
    return groupLamps(s.lamps || []).map(function (g) {
      var l = g.lamp;
      return '<div class="lampline">' + (l.from === s.name ? '' : 'saved from ' + esc(l.from) + ': ') + times(g.n, l.amount) + ' → ' + l.skill +
        (l.minLvl > 1 ? ' (requires ' + l.skill + ' ≥ ' + l.minLvl + ')' : ' ') + (l.next ? ' – ahead for ' + esc(l.next) : '') + '</div>';
    }).join('');
  }
  // Lamps this step gives that a later step uses: tell the user to keep them.
  function keepLines(s, steps) {
    if (s.type === 'train') return '';
    return steps.slice(s.n).map(function (u) {
      return groupLamps((u.lamps || []).filter(function (l) { return l.from === s.name && !(l.pair && l.skill === l.pair[1]); })).map(function (g) {
        return '<div class="lampline keep">keep ' + times(g.n, g.lamp.amount) + ' for step ' + u.n + '</div>';
      }).join('');
    }).join('');
  }
  function gainText(gs) { return gs.map(function (g) { return '+' + fmt(g.xp) + ' ' + g.skill; }).join(', '); }
  // The plain greedy plan shows at once; the planner's lookahead takes a second or more, so it runs after a short pause
  // and replaces the plan only when it needs less manual XP.
  var betterTimer = null;
  function update() {
    save();
    clearTimeout(betterTimer);
    var r = makePlan(0);
    if (!r) return;
    showPlan(r);
    if (!r.totalManualXp) return;
    var hint = el('div', { id: 'better' }, 'Looking for a cheaper order…');
    $('sum').appendChild(hint);
    betterTimer = setTimeout(function () {
      var b = makePlan();
      // shown in a later task: a click made during the calculation then still hits the plan the user saw
      betterTimer = setTimeout(function () {
        hint.remove();
        if (b && b.totalManualXp < r.totalManualXp - 0.5) showPlan(b);
      }, 0);
    }, 400);
  }
  function makePlan(lookahead) {
    try {
      return P.plan(D, { lookahead: lookahead, xp: S.xp, doneQuests: Object.keys(S.doneQuests), doneDiaries: Object.keys(S.doneDiaries), diaryTargets: S.diaryTargets, boosts: S.boosts, lampPriority: S.lampPriority, lampExclude: S.lampExclude, shortFirst: S.shortFirst, deprioritize: S.deprioritize });
    } catch (e) { $('plan').innerHTML = '<li class="step"><span></span><span class="err">Planner error: ' + esc(e.message) + '</span></li>'; return null; }
  }
  function showPlan(r) {
    var qxp = 0;
    r.steps.forEach(function (s) { if (s.type !== 'train') s.gains.forEach(function (g) { qxp += g.xp; }); });
    var ntask = r.steps.filter(function (s) { return s.type !== 'train'; }).length;
    $('sum').innerHTML = '<div><b>' + ntask + '</b>quests/diaries to do</div><div><b>' + fmt(r.totalManualXp) + '</b>manual XP in plan</div><div><b>' + fmt(qxp) + '</b>XP from quests/diaries</div>';

    var ol = $('plan'); ol.innerHTML = '';
    r.steps.forEach(function (s) {
      var li = el('li', { className: 'step' + (s.type === 'train' ? ' train' : '') }), body, chip;
      if (s.type === 'train') {
        body = '<div class="t">Train ' + s.skill + ' ' + s.fromLevel + ' → ' + s.toLevel + '</div><div class="s">' + fmt(s.xpNeeded) + ' XP</div>'; chip = 't';
      } else {
        var ex = [];
        if (s.gains.length) ex.push(gainText(s.gains));
        if (s.qpReward) ex.push(s.qpReward + ' QP');
        body = '<div class="t">' + esc(s.name) + (s.mini ? ' <span class="chip m">mini</span>' : '') + '</div><div class="s">' + esc(ex.join(' · ')) + '</div>';
        if (s.boosts && s.boosts.length) body += '<div class="s">boosts: ' + esc(s.boosts.map(function (b) { return b.skill + ' ' + b.level + ' (+' + b.boost + ')'; }).join(', ')) + '</div>';
        chip = s.type === 'diary' ? 'd' : 'q';
      }
      body += lampLines(s) + keepLines(s, r.steps);
      li.innerHTML = '<div>' + body + '</div><span class="chip ' + chip + '">' + (chip === 't' ? 'train' : s.type) + '</span>';
      if (s.type !== 'train') {
        var dn = el('input', { type: 'checkbox', title: 'Mark as done' }); dn.className = 'dn';
        dn.onchange = function () { completeStep(s); };
        var rt = el('span', { className: 'rt' });
        if (s.length) { var len = el('span', { className: 'len' }); len.textContent = s.length.toLowerCase(); rt.appendChild(len); }
        rt.appendChild(dn);
        li.lastElementChild.before(rt); // the type chip; miniquests have another .chip in the title
      }
      li.dataset.t = li.textContent.toLowerCase();
      ol.appendChild(li);
    });
    filterPlan();

    var fixedXp = {}; r.steps.forEach(function (s) { if (s.type !== 'train') s.gains.forEach(function (g) { fixedXp[g.skill] = (fixedXp[g.skill] || 0) + g.xp; }); });
    var rows = '<tr><th>Skill</th><th>Lvl now → target</th><th class="n">Manual XP</th><th style="width:20%"></th></tr>', any = false;
    D.skills.filter(function (s) { return r.manualXp[s] > 0; }).sort(function (a, b) { return r.manualXp[b] - r.manualXp[a]; }).forEach(function (s) {
      var tx = P.xpFor(r.targets[s]), cov = tx > 0 ? Math.min(1, (r.startXp[s] + (fixedXp[s] || 0)) / tx) : 1; any = true;
      rows += '<tr><td>' + s + '</td><td>' + P.levelOf(r.startXp[s]) + ' → ' + r.targets[s] + '</td><td class="n">' + fmt(r.manualXp[s]) + '</td><td><div class="bar"><i style="width:' + Math.round(cov * 100) + '%"></i></div></td></tr>';
    });
    if (!any) rows = '<tr><td class="dim">No manual training needed.</td></tr>';
    $('manual').innerHTML = rows;
    $('unlamps').innerHTML = r.unassignedLamps.length ? r.unassignedLamps.map(function (l) { return fmt(l.amount) + (l.pairs ? ' XP in each of Att+Def or Str+HP' : ' XP') + ' from ' + esc(l.from) + (l.minLvl > 1 ? ' (skill ≥ ' + l.minLvl + ')' : '') + ' – your choice'; }).join('<br>') : 'None';
    $('optmini').innerHTML = r.optionalMiniquests.length ? r.optionalMiniquests.map(function (m) { var t = 0; m.xp.forEach(function (p) { t += p[1]; }); m.lamps.forEach(function (l) { t += l.amount; }); return esc(m.name) + ' (' + fmt(t) + ' XP)'; }).join('<br>') : 'None';
    var w = (r.unresolved.length ? ['Could not schedule: ' + r.unresolved.join(', ')] : []).concat(r.warnings || [], D.warnings || []);
    $('warns').innerHTML = w.map(esc).join('<br>') || '<span class="dim">None</span>';
  }
  function completeStep(s) {
    if (s.type === 'diary') {
      var i = TIERS.indexOf(s.tier);
      userChange(function () { TIERS.forEach(function (t, j) { if (j <= i) S.doneDiaries[s.region + '|' + t] = true; }); });
      renderDiaries(); renderQuests();
    } else { userChange(function () { tickQuest(s.name, true); }); renderQuests(); }
    update();
  }
  function filterPlan() {
    var s = $('psearch').value.toLowerCase();
    Array.prototype.forEach.call($('plan').children, function (li) { li.classList.toggle('hide', !!s && (li.dataset.t || '').indexOf(s) < 0); });
  }
  $('psearch').oninput = filterPlan;
  $('shortfirst').onchange = function () { S.shortFirst = this.checked; update(); };
  $('deprio').onchange = function () { S.deprioritize = this.checked; update(); };

  // ---- data -------------------------------------------------------------------------------------------------
  $('export').onclick = function () { $('paste').value = JSON.stringify(S); setErr('State exported into the paste box; copy it, then use Import to restore.'); };
  $('import').onclick = function () {
    try { var j = JSON.parse($('paste').value); if (!j.xp || !j.doneQuests) throw new Error('not an exported state'); S.rp = null; S.manual = null; Object.keys(S).forEach(function (k) { if (j[k] != null) S[k] = j[k]; }); if (j.boostsVersion !== D.boostsVersion) S.boosts = Object.assign({}, D.boosts); S.boostsVersion = D.boostsVersion; cleanDone(); migrate(); init(); setErr(''); } catch (e) { setErr('Import: ' + e.message); }
  };
  $('reset').onclick = function () { if (confirm('Clear all saved data?')) { localStorage.removeItem(KEY); location.reload(); } };

  function init() {
    $('rsn').value = S.rsn || '';
    $('shortfirst').checked = !!S.shortFirst;
    $('deprio').checked = !!S.deprioritize;
    renderSkills(); renderPrio(); renderExclude(); renderGoals(); renderQuests(); renderDiaries(); setTab(true); update();
  }
  init();
  // Refresh stats on page load, at most once per 10 minutes (reloads in between reuse the saved stats).
  if (S.rsn && Date.now() - (S.lastFetch || 0) > 10 * 60 * 1000) loadProfile(S.rsn, true);
})();
