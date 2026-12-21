/* OSRS quest planner (greedy simulation, see CLAUDE.md "Algorithm idea").
 * UMD: browser global `Planner`, Node `require('./planner.js')`.
 *   Planner.plan(DATA, {xp:{Skill:xp}, doneQuests:[names], doneDiaries:['Region|Tier'],
 *                       diaryTargets:{Region:'None'|'Easy'|'Medium'|'Hard'|'Elite'}, boosts:{Skill:n}, lampPriority:[Skill,...],
 *                       lampExclude:[Skill,...], shortFirst:bool, deprioritize:bool,
 *                       lookahead:n (training picks simulated to the end, default 3; 0 = plain greedy)})
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.Planner = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TIERS = ['Easy', 'Medium', 'Hard', 'Elite'];
  var MAX_LEVEL = 99;
  var LOOKAHEAD = 3; // wider (6, 12) was much slower and no better
  var ONE_OFF = 10;  // rank of one-off quests with the deprioritize checkbox

  // ---- XP table --------------------------------------------------------------------------------------------------
  var XP_AT = [0, 0];
  (function () {
    var pts = 0;
    for (var l = 1; l < MAX_LEVEL; l++) {
      pts += Math.floor(l + 300 * Math.pow(2, l / 7));
      XP_AT[l + 1] = Math.floor(pts / 4);
    }
  })();
  function xpFor(level) { return level <= 1 ? 0 : XP_AT[Math.min(level, MAX_LEVEL)]; }
  function levelOf(xp) { // binary search: highest level whose xp threshold is <= xp
    var lo = 1, hi = MAX_LEVEL;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (xp >= XP_AT[mid]) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  // Combat level in whole 1/40ths (no rounding errors): Defence, Hitpoints and half of Prayer count 0.25 each, and the
  // best attack style 0.325 per level (Ranged and Magic one and a half times).
  var STYLES = [['Attack', 'Strength'], ['Ranged'], ['Magic']];
  function combatPoints(s, level) {
    if (s === 'Prayer') return 10 * Math.floor(level / 2);
    if (s === 'Defence' || s === 'Hitpoints') return 10 * level;
    return 13 * (s === 'Ranged' || s === 'Magic' ? Math.floor(level * 1.5) : level);
  }
  function stylePoints(style, lv) {
    return style.concat(['Defence', 'Hitpoints', 'Prayer']).reduce(function (n, s) { return n + combatPoints(s, lv[s]); }, 0);
  }
  function combatLevel(lv) {
    return Math.floor(Math.max.apply(null, STYLES.map(function (st) { return stylePoints(st, lv); })) / 40);
  }

  // Cheapest levels that lift the combat level of `lv` to `want`: {skill: newLevel} for the raised skills ({} when it cannot
  // be reached). cost(s, level) is the price of having s at that level. Exact: per attack style a table of the cheapest
  // way to get each number of missing points, one skill at a time.
  function raiseCombat(lv, want, cost) {
    var best = {}, bestCost = Infinity;
    if (combatLevel(lv) >= want) return best;
    STYLES.forEach(function (style) {
      var miss = want * 40 - stylePoints(style, lv), table = [0], chosen = [];
      for (var i = 1; i <= miss; i++) table.push(Infinity);
      var sk = style.concat(['Defence', 'Hitpoints', 'Prayer']);
      sk.forEach(function (s) {
        var next = table.slice(), from = {}; // from[points] = [level of s, points before s]
        for (var l = lv[s] + 1, pts = 0; l <= MAX_LEVEL && pts < miss; l++) {
          pts = combatPoints(s, l) - combatPoints(s, lv[s]);
          var c = cost(s, l) - cost(s, lv[s]);
          if (c >= bestCost) break;
          for (var k = 0; k < miss; k++) {
            var to = Math.min(miss, k + pts);
            if (table[k] + c < next[to]) { next[to] = table[k] + c; from[to] = [l, k]; }
          }
        }
        table = next; chosen.push(from);
      });
      if (table[miss] >= bestCost) return;
      bestCost = table[miss]; best = {};
      for (var n = sk.length - 1, p = miss; n >= 0; n--) if (chosen[n][p]) { best[sk[n]] = chosen[n][p][0]; p = chosen[n][p][1]; }
    });
    return best;
  }

  // ---- task construction -----------------------------------------------------------------------------------------
  // Combat-skill-only lamps stay unassigned ("your choice"); mixed lamps are planned on their non-combat skills only.
  var COMBAT = ['Attack', 'Strength', 'Defence', 'Hitpoints', 'Ranged', 'Magic', 'Prayer'];
  // Skills in `exclude` (user's choice) are never planned for lamps either.
  function planLamps(lamps, exclude) {
    var usable = function (s) { return COMBAT.indexOf(s) < 0 && (exclude || []).indexOf(s) < 0; };
    return (lamps || []).map(function (l) {
      var c = Object.assign({}, l);
      c.skills = (l.skills || []).filter(usable);
      if (l.pairs) c.pairs = l.pairs.filter(function (pr) { return usable(pr[0]) && usable(pr[1]); });
      return c;
    });
  }

  var LENGTHS = ['Very Short', 'Short', 'Medium', 'Long', 'Very Long'];
  // Rank for "short quests first": unknown length and diaries sort as Medium.
  function lengthRank(t) { var i = LENGTHS.indexOf(t.length); return i < 0 ? 2 : i; }

  function buildTasks(D, input, doneQ, doneD) {
    var tasks = {};
    var order = [];
    var warnings = [];

    function addQuest(name) {
      var id = 'q:' + name;
      if (tasks[id] || doneQ[name]) return;
      var q = D.quests[name];
      if (!q) { warnings.push('unknown quest ' + name); return; }
      var t = {
        id: id, kind: 'quest', name: name, mini: q.type === 'MINIQUEST', pre: [], skills: q.skills || [],
        qp: q.qp || 0, combat: q.combat || 0, length: q.length || '', xp: q.xp || [], lamps: planLamps(q.lamps, input.lampExclude), qpReward: q.qpReward || 0
      };
      tasks[id] = t; order.push(id);
      (q.pre || []).forEach(function (p) {
        t.pre.push('q:' + p);
        if (!doneQ[p]) addQuest(p);
      });
    }

    // quests: everything except miniquests; required miniquests come in through the prerequisite closure
    Object.keys(D.quests).forEach(function (n) { if (D.quests[n].type !== 'MINIQUEST') addQuest(n); });

    // diaries up to each region's target tier
    var byKey = {};
    D.diaries.forEach(function (d) { byKey[d.region + '|' + d.tier] = d; });
    var diaryTasks = [];
    var capeQuests = Object.keys(D.quests).filter(function (n) { return D.quests[n].type !== 'MINIQUEST'; });
    D.diaries.forEach(function (d) {
      var target = (input.diaryTargets || {})[d.region] || 'None';
      var ti = TIERS.indexOf(d.tier), tg = TIERS.indexOf(target);
      if (tg < 0 || ti > tg || doneD[d.region + '|' + d.tier]) return;
      diaryTasks.push(d);
    });
    diaryTasks.forEach(function (d) {
      var id = 'd:' + d.region + '|' + d.tier;
      var t = {
        id: id, kind: 'diary', name: d.region + ' ' + d.tier, region: d.region, tier: d.tier, mini: false, pre: [],
        cape: capeQuests.every(function (n) { return (d.quests || []).indexOf(n) >= 0; }), // needs all quests (quest cape emote)
        skills: d.skills,
        qp: d.qp || 0, combat: d.combat || 0, xp: [], lamps: planLamps(d.lamp ? [d.lamp] : [], input.lampExclude), qpReward: 0
      };
      tasks[id] = t; order.push(id);
      (d.quests || []).forEach(function (p) { t.pre.push('q:' + p); if (!doneQ[p]) addQuest(p); });
      var ti = TIERS.indexOf(d.tier);
      if (ti > 0 && !doneD[d.region + '|' + TIERS[ti - 1]]) t.pre.push('d:' + d.region + '|' + TIERS[ti - 1]);
    });
    return { tasks: tasks, order: order, warnings: warnings };
  }

  // ---- planner ---------------------------------------------------------------------------------------------------
  function plan(D, input) {
    var skills = D.skills;
    var boosts = input.boosts || D.boosts || {};
    var doneQ = {}, doneD = {};
    (input.doneQuests || []).forEach(function (n) { doneQ[n] = true; });
    (input.doneDiaries || []).forEach(function (n) { doneD[n] = true; });

    var xp = {};
    skills.forEach(function (s) { xp[s] = Math.max(0, (input.xp && input.xp[s]) || 0); });
    // Hitpoints starts at level 10 (1154 xp) on every account.
    if (xp.Hitpoints < xpFor(10)) xp.Hitpoints = xpFor(10);
    var startXp = Object.assign({}, xp);

    var qp = 0;
    Object.keys(doneQ).forEach(function (n) { if (D.quests[n]) qp += D.quests[n].qpReward || 0; });

    var built = buildTasks(D, input, doneQ, doneD);
    var tasks = built.tasks;
    var remaining = built.order.slice(); // ids, original order
    var doneIds = {};
    Object.keys(doneQ).forEach(function (n) { doneIds['q:' + n] = true; });
    Object.keys(doneD).forEach(function (n) { doneIds['d:' + n] = true; });

    function levels() {
      var l = {};
      skills.forEach(function (s) { l[s] = levelOf(xp[s]); });
      return l;
    }
    function boostOf(s) { return boosts[s] || 0; }
    var lampPrio = (input.lampPriority || []).filter(function (s, i, a) { return skills.indexOf(s) >= 0 && a.indexOf(s) === i; });

    // Skill for a single-skill lamp: first priority skill still short of its target (and allowed, level >= minLvl when lv given),
    // otherwise the allowed skill with the largest deficit. Returns null if none qualifies.
    function pickLampSkill(l, deficit, lv) {
      var ok = function (s) { return l.skills.indexOf(s) >= 0 && deficit[s] > 0 && (!lv || lv[s] >= l.minLvl); };
      for (var i = 0; i < lampPrio.length; i++) if (ok(lampPrio[i])) return lampPrio[i];
      var best = null;
      l.skills.forEach(function (s) { if (ok(s) && (best === null || deficit[s] > deficit[best])) best = s; });
      return best;
    }

    // Pair lamps (Monkey Madness I): the same amount goes to both skills of one pair. Best pair by covered deficit, or null.
    function bestPair(l, deficit, lv) {
      var best = null, bestVal = 0;
      l.pairs.forEach(function (pr) {
        if (lv && (lv[pr[0]] < l.minLvl || lv[pr[1]] < l.minLvl)) return;
        var val = Math.min(l.amount, deficit[pr[0]]) + Math.min(l.amount, deficit[pr[1]]);
        if (val > bestVal) { bestVal = val; best = pr; }
      });
      return best;
    }

    // Next tier per region: the lowest tier above the selected one that is not done (regions set to None are left out).
    // Lamps the selected goals do not need go towards these levels instead; the tiers themselves are not planned.
    var nextT = {}, nextFor = {};
    skills.forEach(function (s) { nextT[s] = 1; });
    Object.keys(input.diaryTargets || {}).forEach(function (region) {
      var ti = TIERS.indexOf(input.diaryTargets[region]);
      if (ti < 0) return;
      var up = TIERS.slice(ti + 1).filter(function (t) { return !doneD[region + '|' + t]; })[0];
      D.diaries.forEach(function (d) {
        if (d.region !== region || d.tier !== up) return;
        d.skills.forEach(function (r) {
          var need = r.boost ? Math.max(1, r.lvl - boostOf(r.s)) : r.lvl;
          if (need > nextT[r.s]) { nextT[r.s] = need; nextFor[r.s] = region + ' ' + up; }
        });
      });
    });

    // Fixed XP per skill that only arrives once t is done: t itself and every remaining task that (transitively) needs t.
    // That XP can never help reach t's own requirements, so the pick below must not count it as future help.
    var descMemo = {};
    function descendants(id) {
      if (descMemo[id]) return descMemo[id];
      var out = {}; out[id] = true;
      var grew = true;
      while (grew) {
        grew = false;
        Object.keys(tasks).forEach(function (j) {
          if (out[j]) return;
          if (tasks[j].pre.some(function (p) { return out[p]; })) { out[j] = true; grew = true; }
        });
      }
      return (descMemo[id] = Object.keys(out));
    }
    // Only asked for remaining tasks, whose descendants are all remaining too, so the answer never changes.
    var afterMemo = {};
    function xpAfter(t) {
      if (afterMemo[t.id]) return afterMemo[t.id];
      var res = {};
      descendants(t.id).forEach(function (j) {
        tasks[j].xp.forEach(function (p) { res[p[0]] = (res[p[0]] || 0) + p[1]; });
      });
      return (afterMemo[t.id] = res);
    }
    // t's requirements in skills where some XP only arrives with or after t: [{s, need (xp), late (xp)}]
    var lateMemo = {};
    function lateReqs(t) {
      if (lateMemo[t.id]) return lateMemo[t.id];
      var late = t.skills.length ? xpAfter(t) : {};
      return (lateMemo[t.id] = t.skills.filter(function (r) { return late[r.s]; }).map(function (r) {
        return { s: r.s, need: xpFor(r.boost ? Math.max(1, r.lvl - boostOf(r.s)) : r.lvl), late: late[r.s] };
      }));
    }

    // XP per skill the remaining tasks still need from lamps or training, given the xp in `now`: the largest shortfall over
    // the requirements, where fixed XP that only arrives with or after a task does not count towards that task.
    function shortfall(T, fixed, now) {
      var d = {};
      skills.forEach(function (s) { d[s] = Math.max(0, xpFor(T[s]) - now[s] - fixed[s]); });
      remaining.forEach(function (id) {
        lateReqs(tasks[id]).forEach(function (r) { // the other requirements are covered by T above
          d[r.s] = Math.max(d[r.s], r.need - now[r.s] - (fixed[r.s] - r.late));
        });
      });
      return d;
    }

    // Requirement scan for the remaining tasks: per-skill target level T_s, fixed xp, lamp list, max combat.
    function analyse() {
      var T = {}, fixed = {}, lamps = [], maxCombat = 0;
      skills.forEach(function (s) { T[s] = 1; fixed[s] = 0; });
      remaining.forEach(function (id) {
        var t = tasks[id];
        t.skills.forEach(function (r) {
          var need = r.boost ? Math.max(1, r.lvl - boostOf(r.s)) : r.lvl;
          if (need > T[r.s]) T[r.s] = need;
        });
        t.xp.forEach(function (p) { fixed[p[0]] += p[1]; });
        t.lamps.forEach(function (l) { lamps.push(l); });
        if (t.combat > maxCombat) maxCombat = t.combat;
      });
      // Combat level requirements: raise the cheapest skills until the projected final levels reach the maximum.
      if (maxCombat > 0) {
        var proj = {}, sure = {};
        skills.forEach(function (s) { sure[s] = Math.max(xpFor(T[s]), xp[s] + fixed[s]); proj[s] = levelOf(sure[s]); });
        var add = cheapestCombat(proj, maxCombat, sure, sure);
        Object.keys(add).forEach(function (s) { if (add[s] > T[s]) T[s] = add[s]; });
      }
      // Pooled lamp estimate (ignores minLvl/timing): biggest lamps first, to the skill with the largest deficit.
      var deficit = shortfall(T, fixed, xp);
      var lampAlloc = {};
      skills.forEach(function (s) { lampAlloc[s] = 0; });
      lamps.slice().sort(function (a, b) { return b.amount - a.amount; }).forEach(function (l) {
        if (l.pairs) {
          var bp = bestPair(l, deficit, null);
          if (bp) bp.forEach(function (s) { lampAlloc[s] += l.amount; deficit[s] = Math.max(0, deficit[s] - l.amount); });
          return;
        }
        var best = pickLampSkill(l, deficit, null);
        if (best === null) return;
        lampAlloc[best] += l.amount;
        deficit[best] = Math.max(0, deficit[best] - l.amount);
      });
      return { T: T, fixed: fixed, lampAlloc: lampAlloc, minManual: deficit };
    }

    // raiseCombat with, per combat skill, the XP that comes for free (free) and the XP level that is needed later anyway (goal):
    // training towards goal costs nothing extra. Memoised: analyse() asks the same question many times.
    var combatMemo = {};
    function cheapestCombat(lv, want, free, goal) {
      var key = want + ':' + COMBAT.map(function (s) { return lv[s] + ',' + free[s] + ',' + goal[s]; }).join(';');
      if (!combatMemo[key]) {
        combatMemo[key] = raiseCombat(lv, want, function (s, l) { // the small second term: least training now on a tie
          return Math.max(0, xpFor(l) - Math.max(free[s], goal[s])) + 0.001 * Math.max(0, xpFor(l) - free[s]);
        });
      }
      return Object.assign({}, combatMemo[key]);
    }

    function meets(t, lv, cmb) {
      if (qp < t.qp || cmb < t.combat) return false;
      for (var i = 0; i < t.skills.length; i++) {
        var r = t.skills[i];
        if (lv[r.s] >= r.lvl) continue;
        if (r.boost && lv[r.s] + boostOf(r.s) >= r.lvl) continue;
        return false;
      }
      return true;
    }
    function prereqsDone(t) {
      for (var i = 0; i < t.pre.length; i++) if (!doneIds[t.pre[i]]) return false;
      return true;
    }
    function boostsUsed(t, lv) {
      var res = [];
      t.skills.forEach(function (r) {
        if (lv[r.s] < r.lvl && r.boost) res.push({ skill: r.s, level: lv[r.s], boost: r.lvl - lv[r.s] });
      });
      return res;
    }

    // Training targets for a task from the current state: {skill: level}
    function trainTargets(t, lv, a) {
      var tg = {};
      t.skills.forEach(function (r) {
        if (lv[r.s] >= r.lvl) return;
        var need = r.boost ? r.lvl - boostOf(r.s) : r.lvl;
        if (need > lv[r.s] && (!tg[r.s] || need > tg[r.s])) tg[r.s] = need;
      });
      var after = Object.assign({}, lv);
      Object.keys(tg).forEach(function (s) { after[s] = tg[s]; });
      if (combatLevel(after) < t.combat) {
        var late = xpAfter(t), have = {}, goal = {};
        COMBAT.forEach(function (s) {
          have[s] = Math.max(xp[s], xpFor(after[s]));
          goal[s] = xpFor(a.T[s]) - Math.max(0, a.fixed[s] - (late[s] || 0)); // by hand at some point anyway
        });
        var add = cheapestCombat(after, t.combat, have, goal);
        Object.keys(add).forEach(function (s) { tg[s] = add[s]; });
      }
      return tg;
    }

    var steps = [];
    var manual = {};
    skills.forEach(function (s) { manual[s] = 0; });
    var pending = [];     // lamps waiting for a skill that reaches minLvl
    var unassigned = [];
    var unresolved = [];

    var initial = analyse();

    function logStep(step) {
      step.n = steps.length + 1;
      step.levelsAfter = levels();
      steps.push(step);
    }

    // Try to place pending lamps; returns applied [{skill, amount, from, minLvl, pair|next}] and drops lamps nobody can use.
    // goal ({skill: level}, optional): levels being trained right now, which later quest XP comes too late for.
    function settleLamps(a, goal) {
      var applied = [];
      var lv = levels();
      var deficit = shortfall(a.T, a.fixed, xp);
      Object.keys(goal || {}).forEach(function (s) { deficit[s] = Math.max(deficit[s], xpFor(goal[s]) - xp[s]); });
      var nextDeficit = function () {
        var nd = {};
        skills.forEach(function (s) { nd[s] = Math.max(0, xpFor(nextT[s]) - xp[s] - a.fixed[s]); });
        return nd;
      };
      pending.sort(function (x, y) { return y.amount - x.amount; });
      var keep = [];
      pending.forEach(function (l) {
        if (l.pairs) {
          var pr = bestPair(l, deficit, lv);
          if (pr) {
            pr.forEach(function (s) {
              applied.push({ skill: s, amount: l.amount, from: l.from, minLvl: l.minLvl, pair: pr });
              xp[s] += l.amount;
              deficit[s] = Math.max(0, deficit[s] - l.amount);
            });
            pr.forEach(function (s) { lv[s] = levelOf(xp[s]); });
          } else if (bestPair(l, deficit, null)) keep.push(l);
          else unassigned.push({ from: l.from, amount: l.amount, skills: l.skills, minLvl: l.minLvl, pairs: l.pairs });
          return;
        }
        var anyDeficit = l.skills.some(function (s) { return deficit[s] > 0; });
        var best = pickLampSkill(l, deficit, lv), next = null;
        if (!anyDeficit) { // the selected goals do not need this lamp
          var nd = nextDeficit();
          best = pickLampSkill(l, nd, lv);
          if (best !== null) next = nextFor[best];
          else anyDeficit = pickLampSkill(l, nd, null) !== null; // keep it until a skill reaches minLvl
        }
        if (best !== null) {
          applied.push({ skill: best, amount: l.amount, from: l.from, minLvl: l.minLvl, next: next });
          xp[best] += l.amount;
          deficit[best] = Math.max(0, deficit[best] - l.amount);
          lv[best] = levelOf(xp[best]);
        } else if (anyDeficit) keep.push(l);
        else unassigned.push({ from: l.from, amount: l.amount, skills: l.skills, minLvl: l.minLvl });
      });
      pending = keep;
      return applied;
    }

    function complete(t, lv) {
      var gains = [];
      var used = boostsUsed(t, lv);
      t.xp.forEach(function (p) { xp[p[0]] += p[1]; gains.push({ skill: p[0], xp: p[1] }); });
      qp += t.qpReward;
      doneIds[t.id] = true;
      remaining.splice(remaining.indexOf(t.id), 1);
      t.lamps.forEach(function (l) { pending.push({ amount: l.amount, skills: l.skills, minLvl: l.minLvl, pairs: l.pairs, from: t.name }); });
      var applied = settleLamps(analyse());
      logStep({
        type: t.kind, name: t.name, mini: t.mini, region: t.region, tier: t.tier,
        gains: gains, lamps: applied, boosts: used, qpReward: t.qpReward, length: t.length
      });
    }

    // Trains to the levels in tg. A waiting lamp that becomes usable in the skill on the way (minLvl) is placed there, so
    // only what it does not cover is trained by hand; the training then shows as two steps with the lamp in between.
    function train(tg) {
      Object.keys(tg).sort(function (a, b) { return skills.indexOf(a) - skills.indexOf(b); }).forEach(function (s) {
        var goal = xpFor(tg[s]), step = null;
        while (xp[s] < goal) {
          var lv = levelOf(xp[s]), stop = tg[s];
          pending.forEach(function (l) {
            var usable = l.pairs ? l.pairs.some(function (pr) { return pr.indexOf(s) >= 0; }) : l.skills.indexOf(s) >= 0;
            if (usable && l.minLvl > lv && l.minLvl < stop) stop = l.minLvl;
          });
          var need = xpFor(stop) - xp[s];
          xp[s] += need; manual[s] += need;
          var applied = settleLamps(analyse(), tg);
          if (step) { step.toLevel = stop; step.xpNeeded += need; step.gains[0].xp += need; step.lamps = applied; }
          else step = { type: 'train', skill: s, fromLevel: lv, toLevel: stop, xpNeeded: need, gains: [{ skill: s, xp: need }], lamps: applied };
          if (applied.length || xp[s] >= goal) { logStep(step); step = null; } // a stop that placed no lamp is not shown
        }
      });
    }

    // Main loop
    var width = input.lookahead === undefined ? LOOKAHEAD : input.lookahead;
    var limit = Infinity; // a simulation stops once its manual XP reaches this (it can no longer win)
    var givesMemo = {};   // see givesAny
    var rolling = false;  // inside a lookahead simulation: plain greedy picks
    var expected = null;  // total manual XP of the plan if every pick from here on is the greedy one
    var diaryOnly = {};   // set at the start of each round, see below
    function run() {
      var guard = 0;
      while (remaining.length && guard++ < 5000) {
        if (rolling && manualTotal() >= limit) return;
        var lv = levels(), cmb = combatLevel(lv);
        var a = analyse();
        var ready = remaining.map(function (id) { return tasks[id]; }).filter(prereqsDone);

        // Dependents of each remaining task (the all-quests cape tiers left out: they need everything).
        // needed/lastOpen feed the checkbox rules: one-offs (nothing left needs them; 'Very Long' finales stay) and
        // just-in-time miniquests (a needed miniquest that is not the last open prerequisite of anything waits).
        var needed = {}, lastOpen = {}, deps = {};
        remaining.forEach(function (id) {
          var u = tasks[id];
          if (u.cape) return;
          var open = u.pre.filter(function (p) { return !doneIds[p]; });
          u.pre.forEach(function (p) { needed[p] = true; (deps[p] = deps[p] || []).push(u); });
          if (open.length === 1) lastOpen[open[0]] = true;
        });
        // One-offs are transitive: a quest whose remaining dependents are all one-off quests is a one-off too.
        // Diary-only quests: every remaining dependent is a diary (not a cape tier), another diary-only quest or
        // (checkbox on) a one-off. They always wait (rank 15), like the diaries themselves (rank 20).
        // Miniquests are included so chains see through them (Haunted Mine -> Lair of Tarn Razorlor, a miniquest);
        // diaryWait itself stays quests-only, miniquests have their own just-in-time rule (early).
        diaryOnly = {};
        var oneOffSet = {};
        var eligible = function (t) { return t.kind === 'quest' && t.length !== 'Very Long'; };
        remaining.forEach(function (id) { if (eligible(tasks[id])) oneOffSet[id] = true; });
        var shrunk = true;
        while (shrunk) {
          shrunk = false;
          Object.keys(oneOffSet).forEach(function (id) {
            if ((deps[id] || []).some(function (u) { return !oneOffSet[u.id]; })) { delete oneOffSet[id]; shrunk = true; }
          });
        }
        remaining.forEach(function (id) {
          if (eligible(tasks[id]) && deps[id] && !oneOffSet[id]) diaryOnly[id] = true;
        });
        shrunk = true;
        while (shrunk) {
          shrunk = false;
          Object.keys(diaryOnly).forEach(function (id) {
            if (deps[id].some(function (u) { return u.kind !== 'diary' && !diaryOnly[u.id] && !(input.deprioritize && oneOffSet[u.id]); })) { delete diaryOnly[id]; shrunk = true; }
          });
        }
        var early = function (t) { return !!input.deprioritize && t.mini && needed[t.id] && !lastOpen[t.id]; };
        var diaryWait = function (t) { return !t.mini && !!diaryOnly[t.id]; };
        var oneOff = function (t) { return !!input.deprioritize && t.kind === 'quest' && t.length !== 'Very Long' && (!needed[t.id] || !!oneOffSet[t.id]); };
        var baseRank = function (t) { return t.kind === 'diary' ? 20 : diaryWait(t) ? 15 : oneOff(t) ? ONE_OFF : early(t) ? 5 : 0; };

        // 1. anything doable right now: best usefulness first
        var doable = ready.filter(function (t) { return meets(t, lv, cmb); });
        if (doable.length) {
          var deficit = shortfall(a.T, a.fixed, xp);
          var bestT = null, bestScore = -1, bestRank = 0;
          doable.forEach(function (t) {
            var score = 0;
            t.xp.forEach(function (p) { score += Math.min(p[1], Math.max(0, xpFor(a.T[p[0]]) - xp[p[0]])); });
            t.lamps.forEach(function (l) {
              if (l.pairs) {
                var bp = bestPair(l, deficit, null);
                if (bp) score += Math.min(l.amount, deficit[bp[0]]) + Math.min(l.amount, deficit[bp[1]]);
                return;
              }
              var m = 0; l.skills.forEach(function (s) { if (deficit[s] > m) m = deficit[s]; });
              score += Math.min(l.amount, m);
            });
            score = score * 1000 + t.qpReward;
            // short-first: only reorders what is doable right now; never pulls in a quest whose requirements are missing
            var rank = baseRank(t) + (input.shortFirst ? lengthRank(t) : 0);
            if (bestT === null || rank < bestRank || (rank === bestRank && score > bestScore)) { bestScore = score; bestRank = rank; bestT = t; }
          });
          // Diaries and diary-only quests also wait past training for a higher-priority task. Diary-only quests only
          // come first as a chain that ends in their diary (all doable now, and its XP/lamps lower the manual XP of the
          // training). Otherwise: train for the next diary or task, and the diary-only quest waits.
          if (bestT.kind === 'diary' || diaryWait(bestT)) {
            var br = baseRank(bestT);
            var others = ready.filter(function (t) { return doable.indexOf(t) < 0 && (baseRank(t) < br || (diaryWait(bestT) && t.kind === 'diary')); });
            var alt = bestTraining(others, lv, a);
            // training for another waiting task can still be cheaper (its XP is then not wasted later)
            var altAll = alt && alt.extra > 0.5 ? preferNonDiary(ready.filter(function (t) { return doable.indexOf(t) < 0; }), lv, a) : null;
            if (altAll && altAll.extra < alt.extra - 0.5) alt = altAll;
            if (alt) { doPick(lookahead(alt, ready, baseRank, lv, a, true), lv, a, true); continue; }
            // nothing to train for: a diary-only quest must not go alone while a doable diary is still open
            if (diaryWait(bestT)) {
              var open = doable.filter(function (t) { return !diaryWait(t); });
              if (open.length) bestT = open.reduce(function (x, y) { return baseRank(y) < baseRank(x) ? y : x; });
            }
          }
          complete(bestT, lv);
          continue;
        }

        // 2. nothing doable: pick the task whose missing requirements cost the least extra manual XP.
        // Diaries win only when strictly cheaper, diary-only quests only when nothing else is left (preferNonDiary).
        var pick = preferNonDiary(ready, lv, a);
        if (!pick) {
          remaining.forEach(function (id) { unresolved.push(tasks[id].name); });
          break;
        }
        doPick(lookahead(pick, ready, baseRank, lv, a, false), lv, a, false);
      }
    }
    run();

    // Train for the pick and do it; with saver, a diary unit that lowers that training goes first instead (then pick again;
    // a one-off from savingOneOffs still follows, a new pick would skip it).
    function doPick(c, lv, a, saver) {
      var unit = saver ? bestSaver(c, lv, a) : null;
      if (unit) unit.forEach(function (t) { complete(t, levels()); });
      if (unit && !c.before) return;
      (c.before || []).forEach(function (t) { if (!doneIds[t.id]) complete(t, levels()); });
      train(c.before ? trainTargets(c.t, levels(), analyse()) : c.tg);
      complete(c.t, levels());
    }

    // Simulates the rest of the plan (greedy) for the greedy pick and the next cheapest ones, and returns the pick with the
    // least total manual XP; the greedy one on a tie, so a plan never costs more than the plain greedy one. Alternatives
    // never rank below the greedy pick (the waiting rules for diaries, diary-only quests and one-offs still hold), except
    // one one-off that gives XP in a skill the pick trains (savingOneOffs).
    function lookahead(pick, ready, rankOf, lv, a, saver) {
      if (rolling || width < 2) return pick;
      var others = [];
      ready.forEach(function (t) {
        if (t === pick.t || rankOf(t) > rankOf(pick.t) || (diaryOnly[t.id] && !t.mini && !diaryOnly[pick.t.id])) return;
        var c = bestTraining([t], lv, a);
        if (c && Object.keys(c.tg).length) others.push(c);
      });
      var cheapest = function (x, y) { return x.extra - y.extra || y.reward - x.reward || x.raw - y.raw; };
      others = others.sort(cheapest).slice(0, width - 1).concat(rankOf(pick.t) < ONE_OFF ? savingOneOffs(pick, rankOf, lv, a).sort(cheapest).slice(0, 1) : []);
      if (!others.length) return pick;
      if (expected === null) expected = simulate(pick, lv, a, saver);
      var best = pick;
      others.forEach(function (c) {
        limit = expected - 0.5;
        var m = simulate(c, lv, a, saver);
        if (m < limit) { expected = m; best = c; }
      });
      limit = Infinity;
      return best;
    }

    // One-offs that wait only because of the checkbox but give XP in a skill the pick is about to train, each with its open
    // prerequisites (before) when those are doable now: such a prerequisite may itself wait as a diary-only quest.
    function savingOneOffs(pick, rankOf, lv, a) {
      var res = [], cmb = combatLevel(lv);
      remaining.forEach(function (id) {
        var t = tasks[id], before = [], seen = {};
        if (rankOf(t) !== ONE_OFF || !givesAny(t, pick.tg)) return;
        function visit(p) {
          if (doneIds[p] || seen[p]) return true;
          seen[p] = true;
          if (!tasks[p] || !meets(tasks[p], lv, cmb) || !tasks[p].pre.every(visit)) return false;
          before.push(tasks[p]);
          return true;
        }
        var c = t.pre.every(visit) ? bestTraining([t], lv, a) : null;
        if (c) { c.before = before; res.push(c); }
      });
      return res;
    }

    function manualTotal() { return skills.reduce(function (n, s) { return n + manual[s]; }, 0); }

    // Total manual XP when c is picked now and the rest follows greedily (at least `limit` when it was stopped there);
    // the planner state is put back afterwards.
    function simulate(c, lv, a, saver) {
      var z = { xp: Object.assign({}, xp), manual: Object.assign({}, manual), doneIds: Object.assign({}, doneIds), qp: qp, diaryOnly: diaryOnly,
        remaining: remaining.slice(), pending: pending.slice(), unassigned: unassigned.slice(), unresolved: unresolved.slice(), steps: steps.length };
      rolling = true;
      doPick(c, lv, a, saver);
      run();
      rolling = false;
      var total = unresolved.length ? Infinity : manualTotal();
      xp = z.xp; manual = z.manual; doneIds = z.doneIds; qp = z.qp; diaryOnly = z.diaryOnly;
      remaining = z.remaining; pending = z.pending; unassigned = z.unassigned; unresolved = z.unresolved; steps.length = z.steps;
      return total;
    }

    function bestTraining(cands, lv, a) {
      var fut = {};
      skills.forEach(function (s) { fut[s] = a.fixed[s] + a.lampAlloc[s]; });
      var pick = null;
      cands.forEach(function (t) {
        if (qp < t.qp) return; // QP cannot be trained
        var tg = trainTargets(t, lv, a);
        var after = Object.assign({}, lv);
        Object.keys(tg).forEach(function (s) { after[s] = tg[s]; });
        if (!meets(t, after, combatLevel(after))) return;
        var late = xpAfter(t), c = trainCost(tg, xp, fut, late, a);
        var reward = 0;
        t.xp.forEach(function (p) { reward += p[1]; });
        t.lamps.forEach(function (l) { reward += l.amount * (l.pairs ? 2 : 1); });
        var cand = { t: t, tg: tg, extra: c.extra, raw: c.raw, reward: reward, fut: fut, late: late };
        if (!pick || cand.extra < pick.extra ||
            (cand.extra === pick.extra && (cand.reward > pick.reward ||
              (cand.reward === pick.reward && cand.raw < pick.raw)))) pick = cand;
      });
      return pick;
    }

    // bestTraining, but a diary only wins when strictly cheaper than every quest, and a diary-only quest (which would then
    // go without its diary) only when there is nothing else to train for.
    function preferNonDiary(cands, lv, a) {
      var rest = cands.filter(function (t) { return !diaryOnly[t.id] || t.mini; });
      var nd = bestTraining(rest.filter(function (t) { return t.kind !== 'diary'; }), lv, a);
      var all = bestTraining(rest, lv, a);
      if (!all) return bestTraining(cands, lv, a);
      return !nd || all.extra < nd.extra - 0.5 ? all : nd;
    }

    // Manual XP of training to tg from xpNow: raw = the training itself, extra = what it adds to the unavoidable
    // manual XP (training that future XP fut, minus what only arrives after the task (late), would have covered).
    function trainCost(tg, xpNow, fut, late, a) {
      var raw = 0, extra = 0;
      Object.keys(tg).forEach(function (s) {
        var cur = xpNow[s], need = xpFor(tg[s]), Tx = Math.max(xpFor(a.T[s]), need);
        var direct = Math.max(0, need - cur), f = Math.max(0, fut[s] - (late[s] || 0));
        raw += direct;
        extra += direct + Math.max(0, Tx - Math.max(need, cur) - f) - Math.max(0, Tx - cur - f);
      });
      return { raw: raw, extra: extra };
    }

    // XP per skill that completing `list` now would give: fixed XP plus lamps placed as settleLamps would place them.
    function gainsOf(list, lv, a) {
      var g = {}, now = Object.assign({}, xp), l2 = Object.assign({}, lv), fixed = Object.assign({}, a.fixed);
      var add = function (s, n) { g[s] = (g[s] || 0) + n; now[s] += n; l2[s] = levelOf(now[s]); };
      list.forEach(function (t) {
        t.xp.forEach(function (p) { add(p[0], p[1]); fixed[p[0]] -= p[1]; }); // no longer future XP
        t.lamps.slice().sort(function (x, y) { return y.amount - x.amount; }).forEach(function (l) {
          var d = shortfall(a.T, fixed, now);
          if (l.pairs) { var pr = bestPair(l, d, l2); if (pr) pr.forEach(function (s) { add(s, l.amount); }); return; }
          var s = pickLampSkill(l, d, l2);
          if (s !== null) add(s, l.amount);
        });
      });
      return g;
    }

    // A diary with everything still open before it (lower tiers, diary-only quests, miniquests), in order, when all of it
    // is doable at the current levels; otherwise null. Diary-only quests thus never come early without their diary.
    function diaryUnit(d, lv, cmb) {
      var unit = [], seen = {};
      function visit(id) {
        if (doneIds[id] || seen[id]) return true;
        seen[id] = true;
        var t = tasks[id];
        if (!t || !(t.kind === 'diary' || t.mini || diaryOnly[id]) || !meets(t, lv, cmb) || !t.pre.every(visit)) return false;
        unit.push(t);
        return true;
      }
      return visit(d.id) ? unit : null;
    }

    // Can t give XP (fixed or lamp) in any of the skills in tg?
    function givesAny(t, tg) {
      var g = givesMemo[t.id];
      if (!g) {
        g = givesMemo[t.id] = {};
        t.xp.forEach(function (p) { g[p[0]] = true; });
        t.lamps.forEach(function (l) {
          l.skills.forEach(function (s) { g[s] = true; });
          (l.pairs || []).forEach(function (pr) { g[pr[0]] = g[pr[1]] = true; });
        });
      }
      return Object.keys(tg).some(function (s) { return g[s]; });
    }

    // The diary (as its unit, see diaryUnit) that saves the most manual XP on the training alt is about to do; the
    // shortest unit on a tie, null when none saves anything.
    function bestSaver(alt, lv, a) {
      if (alt.extra <= 0.5) return null; // a unit can save at most alt.extra
      var best = null, bestSave = 0, cmb = combatLevel(lv);
      remaining.forEach(function (id) {
        var unit = tasks[id].kind === 'diary' ? diaryUnit(tasks[id], lv, cmb) : null;
        if (!unit || !unit.some(function (t) { return givesAny(t, alt.tg); })) return;
        var g = gainsOf(unit, lv, a), now = Object.assign({}, xp), fut = Object.assign({}, alt.fut);
        Object.keys(g).forEach(function (s) { now[s] += g[s]; fut[s] = Math.max(0, fut[s] - g[s]); });
        var save = alt.extra - trainCost(alt.tg, now, fut, alt.late, a).extra;
        if (save > bestSave + 0.5 || (best && save > bestSave - 0.5 && unit.length < best.length)) { bestSave = save; best = unit; }
      });
      return best;
    }

    var totalManual = 0, minManual = 0;
    skills.forEach(function (s) { totalManual += manual[s]; minManual += initial.minManual[s]; });
    pending.forEach(function (l) { unassigned.push({ from: l.from, amount: l.amount, skills: l.skills, minLvl: l.minLvl, pairs: l.pairs }); });

    // XP-giving miniquests that were not needed: optional suggestions
    var optional = [];
    Object.keys(D.quests).forEach(function (n) {
      var q = D.quests[n];
      if (q.type !== 'MINIQUEST' || doneQ[n] || tasks['q:' + n]) return;
      var total = 0;
      (q.xp || []).forEach(function (p) { total += p[1]; });
      (q.lamps || []).forEach(function (l) { total += l.amount; });
      if (total > 0) optional.push({ name: n, xp: q.xp || [], lamps: q.lamps || [] });
    });

    return {
      steps: steps,
      targets: initial.T,
      minManualXp: initial.minManual,
      manualXp: manual,
      totalManualXp: totalManual,
      totalMinManualXp: minManual,
      unassignedLamps: unassigned,
      unresolved: unresolved,
      optionalMiniquests: optional,
      startXp: startXp,
      finalXp: xp,
      boostTable: boosts,
      warnings: built.warnings
    };
  }

  return { plan: plan, xpFor: xpFor, levelOf: levelOf, combatLevel: combatLevel, raiseCombat: raiseCombat };
});
