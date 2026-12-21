// No-dependency tests for web/planner.js:  node scripts/test_planner.js
// Every job (a profile or a rule) runs in its own process, a few at a time; --job "<name>" runs just one.
const os = require('os');
const { execFile } = require('child_process');
const path = require('path');
const D = require(path.join(__dirname, '..', 'web', 'data.js'));
const P = require(path.join(__dirname, '..', 'web', 'planner.js'));

const TIERS = ['Easy', 'Medium', 'Hard', 'Elite'];
let failures = 0;
const jobs = [];
const job = (name, fn) => jobs.push([name, fn]);
function check(cond, msg) { if (!cond) { failures++; if (failures <= 40) console.log('  FAIL: ' + msg); } }

function closure(names) { // all quests + their prerequisites
  const out = new Set();
  const visit = n => { if (out.has(n) || !D.quests[n]) return; out.add(n); D.quests[n].pre.forEach(visit); };
  names.forEach(visit);
  return [...out];
}
function dependents(name) { // quest + everything that (transitively) requires it
  const out = new Set([name]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [n, q] of Object.entries(D.quests))
      if (!out.has(n) && q.pre.some(p => out.has(p))) { out.add(n); grew = true; }
  }
  return out;
}
function xpAtLevels(map, dflt) {
  const xp = {};
  D.skills.forEach(s => { xp[s] = P.xpFor(map[s] || dflt || 1); });
  return xp;
}

const regions = [...new Set(D.diaries.map(d => d.region))];
const setAll = tier => Object.fromEntries(regions.map(r => [r, tier]));

const allQuests = Object.keys(D.quests).filter(n => D.quests[n].type !== 'MINIQUEST');
const lateGame = dependents('Dragon Slayer II');
const profiles = {
  fresh: { xp: xpAtLevels({}, 1), doneQuests: [], doneDiaries: [], diaryTargets: setAll('None') },
  'fresh + hard diaries': { xp: xpAtLevels({}, 1), doneQuests: [], doneDiaries: [], diaryTargets: setAll('Hard') },
  'fresh + elite diaries': { xp: xpAtLevels({}, 1), doneQuests: [], doneDiaries: [], diaryTargets: setAll('Elite') },
  mid: {
    xp: xpAtLevels({ Attack: 60, Strength: 60, Defence: 55, Hitpoints: 60, Ranged: 60, Magic: 60, Prayer: 50, Mining: 50, Smithing: 50, Fishing: 50, Cooking: 50, Woodcutting: 50, Firemaking: 50, Crafting: 40, Agility: 40, Thieving: 40, Herblore: 40, Runecraft: 30, Slayer: 40, Farming: 30, Fletching: 40, Hunter: 30, Construction: 30 }, 1),
    doneQuests: closure(['Dragon Slayer I', 'Lost City', 'Priest in Peril', 'Waterfall Quest', 'Fremennik Trials', 'Legends\' Quest', 'Monkey Madness I']),
    doneDiaries: [], diaryTargets: setAll('Medium')
  },
  'near quest cape': {
    xp: xpAtLevels({}, 90),
    doneQuests: allQuests.filter(n => !lateGame.has(n)),
    doneDiaries: [], diaryTargets: setAll('Hard')
  },
  'all quests done, diaries only': {
    xp: xpAtLevels({}, 60), doneQuests: allQuests, doneDiaries: [], diaryTargets: setAll('Hard')
  }
};

profiles['mid + deprioritize one-offs'] = Object.assign({}, profiles.mid, { deprioritize: true });
profiles['fresh + hard + deprioritize'] = Object.assign({}, profiles['fresh + hard diaries'], { deprioritize: true });
profiles['mid + excluded lamp skills'] = Object.assign({}, profiles.mid, { lampPriority: ['Sailing', 'Firemaking'], lampExclude: ['Firemaking', 'Thieving'] });

function run(name, input) {
  console.log('Profile: ' + name);
  const t0 = Date.now();
  const res = P.plan(D, input);
  const ms = Date.now() - t0;
  const trains = res.steps.filter(s => s.type === 'train').length;
  console.log('  steps=' + res.steps.length + ' (train ' + trains + ')  manualXP=' + Math.round(res.totalManualXp) +
    '  lowerBound=' + Math.round(res.totalMinManualXp) + '  unassignedLamps=' + res.unassignedLamps.length +
    '  unresolved=' + res.unresolved.length + '  ' + ms + 'ms');

  if (process.env.GAP) D.skills.forEach(s => { const g = Math.round(res.manualXp[s] - res.minManualXp[s]); if (g > 0) console.log('    gap ' + s + ': manual ' + Math.round(res.manualXp[s]) + ' min ' + Math.round(res.minManualXp[s]) + ' (+' + g + ')  target ' + res.targets[s] + ' overshoot ' + Math.round(res.finalXp[s] - P.xpFor(res.targets[s]))); });
  check(res.unresolved.length === 0, 'unresolved tasks: ' + res.unresolved.slice(0, 5).join(', '));
  check(res.warnings.length === 0, 'warnings: ' + res.warnings.slice(0, 3).join('; '));

  // ---- independent replay ----
  const doneQ = new Set(input.doneQuests), doneD = new Set(input.doneDiaries);
  const xp = Object.assign({}, input.xp);
  if (xp.Hitpoints < P.xpFor(10)) xp.Hitpoints = P.xpFor(10);
  const lvl = () => Object.fromEntries(D.skills.map(s => [s, P.levelOf(xp[s])]));
  let qp = 0;
  input.doneQuests.forEach(n => { qp += D.quests[n].qpReward || 0; });
  const seen = new Set();
  const lampUsed = {}; // quest -> list of used lamp indexes

  // expected in-scope tasks
  const expected = new Set(allQuests.filter(n => !doneQ.has(n)).map(n => 'q:' + n));
  D.diaries.forEach(d => {
    const tg = TIERS.indexOf(input.diaryTargets[d.region] || 'None');
    if (TIERS.indexOf(d.tier) <= tg && !doneD.has(d.region + '|' + d.tier)) expected.add('d:' + d.region + '|' + d.tier);
  });
  const stepIds = new Set(res.steps.filter(s => s.type !== 'train').map(s => (s.type === 'diary' ? 'd:' + s.region + '|' + s.tier : 'q:' + s.name)));
  expected.forEach(id => check(stepIds.has(id), 'missing task ' + id));
  const needed = new Set(); // quests required by something in the plan
  res.steps.forEach(s => {
    if (s.type === 'quest') (D.quests[s.name].pre || []).forEach(p => needed.add(p));
    if (s.type === 'diary') D.diaries.find(d => d.region === s.region && d.tier === s.tier).quests.forEach(p => needed.add(p));
  });

  let combatWarn = 0;
  res.steps.forEach(st => {
    const L = lvl();
    const where = '#' + st.n + ' ' + (st.name || st.skill);
    if (st.type === 'train') {
      check(st.toLevel > L[st.skill], where + ' trains nothing');
      st.gains.forEach(g => { xp[g.skill] += g.xp; });
      check(P.levelOf(xp[st.skill]) === st.toLevel, where + ' level after train ' + P.levelOf(xp[st.skill]) + ' != ' + st.toLevel);
    } else {
      const id = st.type === 'diary' ? 'd:' + st.region + '|' + st.tier : 'q:' + st.name;
      check(!seen.has(id), where + ' done twice');
      seen.add(id);
      let task;
      if (st.type === 'diary') {
        task = D.diaries.find(d => d.region === st.region && d.tier === st.tier);
        const ti = TIERS.indexOf(st.tier);
        if (ti > 0) check(doneD.has(st.region + '|' + TIERS[ti - 1]) || seen.has('d:' + st.region + '|' + TIERS[ti - 1]), where + ' lower tier missing');
        task.quests.forEach(p => check(doneQ.has(p) || seen.has('q:' + p), where + ' prereq quest ' + p + ' not done'));
      } else {
        task = D.quests[st.name];
        task.pre.forEach(p => check(doneQ.has(p) || seen.has('q:' + p), where + ' prereq ' + p + ' not done'));
        if (st.mini) check(needed.has(st.name), where + ' miniquest not required by anything');
      }
      task.skills.forEach(r => {
        const b = r.boost ? res.boostTable[r.s] : 0;
        check(L[r.s] + b >= r.lvl, where + ' needs ' + r.s + ' ' + r.lvl + (r.boost ? ' (boostable)' : '') + ' has ' + L[r.s]);
      });
      check(qp >= (task.qp || 0), where + ' needs ' + task.qp + ' QP has ' + qp);
      check(P.combatLevel(L) >= (task.combat || 0), where + ' needs combat ' + task.combat + ' has ' + P.combatLevel(L));
      st.gains.forEach(g => { xp[g.skill] += g.xp; });
      qp += st.qpReward || 0;
      doneQ.add(st.type === 'quest' ? st.name : '\0');
    }
    // lamps applied in this step (after the step's own xp)
    st.lamps.forEach(l => {
      if (l.pair && l.skill === l.pair[1]) { xp[l.skill] += l.amount; return; } // second half of a pair lamp (checked with the first)
      const src = D.quests[l.from] ? D.quests[l.from].lamps : D.diaries.filter(d => d.region + ' ' + d.tier === l.from).map(d => d.lamp);
      const used = (lampUsed[l.from] = lampUsed[l.from] || []);
      const idx = src.findIndex((lp, i) => !used.includes(i) && lp.amount === l.amount && lp.skills.includes(l.skill) &&
        (!l.pair || (lp.pairs && lp.pairs.some(pr => pr[0] === l.pair[0] && pr[1] === l.pair[1]))) && !!lp.pairs === !!l.pair);
      check(idx >= 0, where + ' lamp from ' + l.from + ' (' + l.amount + ' -> ' + l.skill + ') not allowed/duplicate');
      if (idx >= 0) { used.push(idx); check(P.levelOf(xp[l.skill]) >= src[idx].minLvl, where + ' lamp minLvl ' + src[idx].minLvl + ' not met in ' + l.skill); }
      xp[l.skill] += l.amount;
    });
    D.skills.forEach(s => check(st.levelsAfter[s] === P.levelOf(xp[s]), where + ' levelsAfter mismatch ' + s + ' ' + st.levelsAfter[s] + ' vs ' + P.levelOf(xp[s])));
  });

  // "ahead" lamps: only for the tier above the goal, and never while the goals still need manual XP in that lamp's skills
  res.steps.forEach((st, i) => st.lamps.filter(l => l.next).forEach(l => {
    const d = D.diaries.find(x => x.region + ' ' + x.tier === l.next);
    check(d && TIERS.indexOf(d.tier) > TIERS.indexOf(input.diaryTargets[d.region]) && input.diaryTargets[d.region] !== 'None', 'ahead lamp for wrong tier ' + l.next);
    const src = D.quests[l.from] ? D.quests[l.from].lamps : D.diaries.filter(x => x.region + ' ' + x.tier === l.from).map(x => x.lamp);
    const allowed = src.filter(x => x.amount === l.amount && x.skills.includes(l.skill))[0].skills.filter(s => !D.combatSkills.includes(s) && !(input.lampExclude || []).includes(s));
    res.steps.slice(i + 1).filter(s => s.type === 'train' && allowed.includes(s.skill)).forEach(s => check(false, 'ahead lamp at #' + st.n + ' but ' + s.skill + ' is trained later'));
  }));

  // ... and not in the step that trains, by hand, XP in one of its skills above its minimum level
  const cur = Object.assign({}, res.startXp);
  res.steps.forEach(st => {
    const before = cur[st.skill];
    st.gains.forEach(g => { cur[g.skill] += g.xp; });
    if (st.type === 'train') st.lamps.filter(l => l.next && !l.pair).forEach(l => {
      const src = (D.quests[l.from] ? D.quests[l.from].lamps : D.diaries.filter(x => x.region + ' ' + x.tier === l.from).map(x => x.lamp))
        .find(x => x.amount === l.amount && x.minLvl === l.minLvl && x.skills.includes(l.skill));
      const could = src.skills.includes(st.skill) && !D.combatSkills.includes(st.skill) && !(input.lampExclude || []).includes(st.skill);
      const wasted = cur[st.skill] - Math.max(before, P.xpFor(src.minLvl));
      check(!could || wasted <= 0, 'ahead lamp from ' + l.from + ' at #' + st.n + ' could have covered ' + wasted + ' XP of training ' + st.skill);
    });
    st.lamps.forEach(l => { cur[l.skill] += l.amount; });
  });

  // every lamp is either applied or listed as unassigned, exactly once
  let lampTotal = 0, lampSeen = 0;
  res.steps.forEach(st => { if (st.type !== 'train') {
    const src = st.type === 'diary' ? D.diaries.filter(d => d.region === st.region && d.tier === st.tier).map(d => d.lamp) : D.quests[st.name].lamps;
    lampTotal += src.length;
  } });
  res.steps.forEach(st => { lampSeen += st.lamps.filter(l => !(l.pair && l.skill === l.pair[1])).length; });
  lampSeen += res.unassignedLamps.length;
  check(lampSeen === lampTotal, 'lamps: ' + lampTotal + ' expected, ' + lampSeen + ' accounted for');

  // manual XP accounting
  let manual = 0;
  res.steps.filter(s => s.type === 'train').forEach(s => { manual += s.xpNeeded; });
  check(Math.abs(manual - res.totalManualXp) < 1, 'manual xp mismatch');
  check(res.totalManualXp + 0.5 >= res.totalMinManualXp, 'manual XP ' + res.totalManualXp + ' < lower bound ' + res.totalMinManualXp);
  return res;
}

for (const [name, input] of Object.entries(profiles)) job(name, () => {
  input.boosts = D.boosts;
  const res = run(name, input);
  // the lookahead never costs more than the plain greedy plan
  const greedy = P.plan(D, Object.assign({}, input, { lookahead: 0 }));
  console.log('  plain greedy=' + Math.round(greedy.totalManualXp) + '  saved by lookahead=' + Math.round(greedy.totalManualXp - res.totalManualXp));
  check(res.totalManualXp <= greedy.totalManualXp + 0.5, 'lookahead costs more than plain greedy: ' + res.totalManualXp + ' > ' + greedy.totalManualXp);
  if (name === 'mid') check(res.totalManualXp < 11100000, 'lookahead should bring mid below 11.1M manual XP');
  if (name === 'mid + deprioritize one-offs') check(res.totalManualXp < 11100000, 'one-offs that save training should bring mid + deprioritize below 11.1M manual XP');
  if (name === 'fresh + elite diaries') check(res.totalManualXp < 79000000, 'combat requirements should be met the cheapest way: fresh + elite below 79M manual XP');
  const ahead = res.steps.reduce((a, s) => a.concat(s.lamps.filter(l => l.next)), []);
  console.log('  ahead lamps=' + ahead.length);
  (input.lampExclude || []).forEach(x => check(!res.steps.some(s => s.lamps.some(l => l.skill === x)), 'lamp on excluded skill ' + x));
  if (name === 'near quest cape') check(ahead.length > 0, 'spare lamps should go towards Elite');
  if (name === 'fresh' || name === 'fresh + elite diaries') check(ahead.length === 0, 'no next tier, so no ahead lamps');
});
// deprioritize: one-off quests (nothing needs them) move later, Very Long ones are exempt
job('one-offs move later', () => {
  const base = Object.assign({}, profiles.fresh, { boosts: D.boosts }), dep = Object.assign({}, base, { deprioritize: true });
  const pos = (r, n) => r.steps.filter(s => s.type !== 'train').findIndex(s => s.name === n);
  const a = P.plan(D, base), b = P.plan(D, dep);
  ['Sheep Shearer', 'Witch\'s Potion', 'Imp Catcher'].forEach(n => check(pos(b, n) > pos(a, n), n + ' should move later when deprioritized: ' + pos(a, n) + ' -> ' + pos(b, n)));
  ['Dragon Slayer II', 'Song of the Elves'].forEach(n => check(pos(b, n) <= pos(a, n) + 5, n + ' is Very Long and must not be pushed back'));
  check(b.steps.length > 0 && b.unresolved.length === 0, 'deprioritized plan complete');
  // just-in-time miniquests: His Faithful Servants only matters for Desert Treasure II, so it must not come early
  check(pos(b, 'His Faithful Servants') > pos(a, 'His Faithful Servants'), 'His Faithful Servants should move later: ' + pos(a, 'His Faithful Servants') + ' -> ' + pos(b, 'His Faithful Servants'));
});
// a one-off that needs training itself comes before a quest whose training its XP covers, and brings its doable
// prerequisite along (Olaf's Quest, which would wait as diary-only: The Graveyard gives 15,000 Runecraft)
job('one-off that saves training is not delayed', () => {
  const left = new Set(['Olaf\'s Quest', 'The Graveyard', 'Desert Treasure II - The Fallen Empire']);
  const lv = { Runecraft: 58, Sailing: 64, Hunter: 20 }; // Hunter: Fremennik Medium is not doable yet, so Olaf's Quest waits
  const inp = { xp: xpAtLevels(lv, 80), doneQuests: allQuests.concat(closure(allQuests)).filter(n => !left.has(n)), doneDiaries: [],
    diaryTargets: Object.fromEntries(regions.map(r => [r, r === 'Fremennik' ? 'Medium' : 'None'])), boosts: D.boosts };
  const off = P.plan(D, inp), on = P.plan(D, Object.assign({}, inp, { deprioritize: true }));
  const at = n => on.steps.findIndex(s => s.name === n);
  console.log('  manual XP: checkbox off ' + off.totalManualXp + ', on ' + on.totalManualXp + '; ' + on.steps.map(s => s.name || 'train ' + s.skill).join(' > '));
  check(on.unresolved.length === 0, 'plan complete');
  check(at('The Graveyard') < at('Desert Treasure II - The Fallen Empire'), 'The Graveyard should come before Desert Treasure II');
  check(on.totalManualXp <= off.totalManualXp + 0.5, 'the checkbox should cost nothing here: ' + on.totalManualXp + ' > ' + off.totalManualXp);
});
// diaries and quests needed only by diaries wait by default (quest cape first)
job('diaries wait', () => {
  const base = Object.assign({}, profiles.fresh, { boosts: D.boosts }), dia = Object.assign({}, profiles['fresh + hard diaries'], { boosts: D.boosts });
  const qpos = (r, n) => r.steps.filter(s => s.type === 'quest').findIndex(s => s.name === n);
  const a = P.plan(D, base), b = P.plan(D, dia);
  ['Dwarf Cannon', 'Haunted Mine', 'Between a Rock...'].forEach(n => check(qpos(b, n) > qpos(a, n), n + ' (diary-only) should come later with diaries selected: ' + qpos(a, n) + ' -> ' + qpos(b, n)));
  // a diary before the last quest must have its lamp land in a skill that is still trained later (it saved training)
  const lastQ = b.steps.map(s => s.type).lastIndexOf('quest');
  let early = 0;
  b.steps.slice(0, lastQ).forEach((st, i) => {
    if (st.type !== 'diary') return;
    early++;
    const later = new Set(b.steps.slice(i + 1).filter(s => s.type === 'train').map(s => s.skill));
    check(st.lamps.some(l => later.has(l.skill)), 'diary ' + st.name + ' at #' + st.n + ' comes before the last quest but its lamp saves no training');
  });
  console.log('diaries before the last quest (fresh + hard): ' + early);
});
// a doable diary-only quest whose XP no upcoming training needs waits past that training (default, and with the checkbox)
job('diary-only quest waits past unrelated training', () => {
  const left = new Set(['Spirits of the Elid', 'Enakhra\'s Lament', 'Desert Treasure I', 'Legends\' Quest', 'Dragon Slayer II', 'Song of the Elves', 'Monkey Madness II']);
  const lv = {}; Object.keys(D.boosts).forEach(s => { lv[s] = ['Magic', 'Thieving', 'Prayer', 'Mining', 'Ranged'].includes(s) ? 75 : 45; });
  const base = { xp: xpAtLevels(lv, 45), doneQuests: allQuests.filter(n => !left.has(n)), doneDiaries: [],
    diaryTargets: Object.fromEntries(regions.map(r => [r, r === 'Desert' ? 'Medium' : 'None'])), boosts: D.boosts };
  [base, Object.assign({}, base, { deprioritize: true })].forEach(inp => {
    const b = P.plan(D, inp);
    const firstTrain = b.steps.findIndex(s => s.type === 'train'), at = b.steps.findIndex(s => s.name === 'Spirits of the Elid');
    check(at > firstTrain, 'Spirits of the Elid should wait past unrelated training: step ' + at + ', first train ' + firstTrain);
    check(b.unresolved.length === 0, 'diary-only wait plan complete');
  });
});
// with few quests left an ordinary diary (Fremennik Medium: 5 quests) is not an all-quests cape tier: its quests still wait
job('diary-only quest waits with few quests left', () => {
  const left = new Set(['Olaf\'s Quest', 'Desert Treasure II - The Fallen Empire']);
  const r = P.plan(D, { xp: xpAtLevels({ Runecraft: 58, Hunter: 20 }, 80), doneQuests: closure(allQuests).filter(n => !left.has(n)), doneDiaries: [],
    diaryTargets: Object.fromEntries(regions.map(x => [x, x === 'Fremennik' ? 'Medium' : 'None'])), boosts: D.boosts });
  const at = n => r.steps.findIndex(s => s.name === n);
  check(r.unresolved.length === 0, 'plan complete');
  check(at('Olaf\'s Quest') > at('Desert Treasure II - The Fallen Empire'), 'Olaf\'s Quest (diary-only) should wait for Desert Treasure II: ' + r.steps.map(s => s.name || 'train ' + s.skill).join(' > '));
});
// a diary-only quest never goes early alone: while other quests are left, only diary-only quests and miniquests may stand
// between it and the next diary (a chain that ends in its diary)
function earlyAlone(r) {
  const done = r.steps.filter(s => s.type !== 'train');
  const id = s => (s.type === 'diary' ? 'd:' + s.region + '|' + s.tier : 'q:' + s.name);
  const pre = {};
  done.forEach(s => {
    if (s.type === 'quest') { pre[id(s)] = D.quests[s.name].pre.map(p => 'q:' + p); return; }
    const d = D.diaries.find(x => x.region === s.region && x.tier === s.tier), ti = TIERS.indexOf(s.tier);
    pre[id(s)] = d.quests.length > 100 ? [] : d.quests.map(p => 'q:' + p); // the all-quests cape tiers need everything
    if (ti > 0) pre[id(s)].push('d:' + s.region + '|' + TIERS[ti - 1]);
  });
  const bad = [];
  r.steps.forEach((st, k) => {
    if (st.type !== 'quest' || st.mini) return;
    const rem = r.steps.slice(k).filter(s => s.type !== 'train').map(id), deps = {};
    rem.forEach(u => pre[u].forEach(p => (deps[p] = deps[p] || []).push(u)));
    const only = new Set(rem.filter(u => u[0] === 'q' && deps[u] && D.quests[u.slice(2)].length !== 'Very Long'));
    let shrunk = true;
    while (shrunk) { shrunk = false; only.forEach(u => { if (deps[u].some(x => x[0] === 'q' && !only.has(x))) { only.delete(u); shrunk = true; } }); }
    const chain = s => s.type === 'quest' && (s.mini || only.has(id(s)));
    if (!chain(st) || !r.steps.slice(k + 1).some(s => s.type === 'quest' && !chain(s))) return;
    if (r.steps.slice(k + 1).find(s => !chain(s)).type !== 'diary') bad.push(st.name + ' #' + st.n);
  });
  return bad;
}
['mid', 'fresh + hard diaries', 'fresh + elite diaries'].forEach(n => job('no diary-only quest alone: ' + n, () => {
  const bad = earlyAlone(P.plan(D, profiles[n]));
  check(bad.length === 0, n + ': diary-only quest goes early without its diary: ' + bad.join(', '));
}));
// a chain (Fairytale I + II) comes early with its diaries when their lamps save training for Desert Treasure II
job('chain comes early with its diaries', () => {
  const names = P.plan(D, profiles.mid).steps.map(s => s.name);
  check(names.indexOf('Lumbridge & Draynor Medium') < names.indexOf('Desert Treasure II - The Fallen Empire'), 'Fairytale II chain + Lumbridge Medium should come before Desert Treasure II');
});
// a combat requirement is met with the cheapest combination of levels: compared with trying every combination
job('cheapest combat levels', () => {
  const S = ['Attack', 'Strength', 'Defence', 'Hitpoints', 'Prayer'], up = 6;
  const cost = (s, l) => P.xpFor(l);
  [[60, 60, 60, 60, 45], [70, 50, 62, 66, 52], [40, 62, 45, 50, 43], [55, 58, 70, 57, 31]].forEach(v => {
    const lv = { Ranged: 1, Magic: 1 }; S.forEach((s, i) => { lv[s] = v[i]; });
    const want = P.combatLevel(lv) + 2;
    let best = Infinity;
    const visit = (i, l, sum) => {
      if (sum >= best) return;
      if (i === S.length) { if (P.combatLevel(l) >= want) best = sum; return; }
      for (let n = 0; n <= up; n++) visit(i + 1, Object.assign({}, l, { [S[i]]: lv[S[i]] + n }), sum + cost(S[i], lv[S[i]] + n) - cost(S[i], lv[S[i]]));
    };
    visit(0, lv, 0);
    const got = P.raiseCombat(lv, want, cost), sum = Object.keys(got).reduce((n, s) => n + cost(s, got[s]) - cost(s, lv[s]), 0);
    check(P.combatLevel(Object.assign({}, lv, got)) >= want, 'combat ' + want + ' not reached from ' + v);
    check(sum <= best, 'combat ' + want + ' from ' + v + ' costs ' + sum + ', cheapest is ' + best);
  });
  check(P.raiseCombat({ Attack: 1, Strength: 1, Defence: 1, Hitpoints: 10, Prayer: 1, Ranged: 1, Magic: 99 }, 100, cost).Magic === undefined, 'a maxed style is not raised');
  check(Object.keys(P.raiseCombat({ Attack: 50, Strength: 50, Defence: 50, Hitpoints: 50, Prayer: 50, Ranged: 1, Magic: 1 }, 10, cost)).length === 0, 'nothing to raise');
});
job('diary boost flags', () => {
// diary boost flags: the wiki/QH exceptions are never boosted, the rest are
const flag = (r, t, s) => D.diaries.find(d => d.region === r && d.tier === t).skills.find(x => x.s === s).boost;
[['Ardougne', 'Elite', 'Fishing'], ['Desert', 'Elite', 'Thieving'], ['Western Provinces', 'Elite', 'Slayer'], ['Varrock', 'Hard', 'Construction'],
  ['Wilderness', 'Elite', 'Strength']].forEach(a => check(flag(...a) === false, a.join(' ') + ' must not be boostable'));
[['Ardougne', 'Elite', 'Smithing'], ['Ardougne', 'Elite', 'Agility']].forEach(a => check(flag(...a) === true, a.join(' ') + ' must be boostable'));
});

const only = process.argv.indexOf('--job');
if (only >= 0) {
  const j = jobs.find(x => x[0] === process.argv[only + 1]);
  if (!j) { console.log('no such job; jobs: ' + jobs.map(x => x[0]).join(' | ')); process.exit(1); }
  j[1]();
  process.exit(failures ? 1 : 0);
}
const out = [], queue = jobs.map((j, i) => i);
let failed = 0, running = 0;
function next() {
  if (!queue.length) {
    if (running) return;
    console.log(out.join('') + (failed ? '\n' + failed + ' of ' + jobs.length + ' jobs FAILED' : '\nall checks passed (' + jobs.length + ' jobs)'));
    process.exit(failed ? 1 : 0);
  }
  const i = queue.shift();
  running++;
  execFile(process.execPath, [__filename, '--job', jobs[i][0]], (err, stdout, stderr) => {
    running--;
    if (err) failed++;
    out[i] = (err ? 'FAILED ' : 'ok     ') + jobs[i][0] + '\n' + stdout + stderr;
    next();
  });
}
for (let n = Math.max(1, Math.min(6, os.cpus().length >> 1)); n > 0 && queue.length; n--) next();
