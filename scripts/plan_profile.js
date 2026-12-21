// Plans a real account from RuneProfile and prints diagnostics, optionally against another planner file.
//   node scripts/plan_profile.js <rsn> [--targets None|Easy|Medium|Hard|Elite] [--dep] [--short]
//                                [--find "Spirits of the Elid,Desert Easy"] [--vs path/to/other_planner.js]
// Builds the input like the UI does from RuneProfile alone (manual ticks, boost edits and lamp lists are not included).
// Old planner for --vs: git show <commit>:web/planner.js > <scratch>/old.js
const path = require('path');
const D = require(path.join(__dirname, '..', 'web', 'data.js'));
const P = require(path.join(__dirname, '..', 'web', 'planner.js'));

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const rsn = args[0];
if (!rsn || rsn.startsWith('--')) { console.log('usage: node scripts/plan_profile.js <rsn> [--targets Hard] [--dep] [--short] [--find a,b] [--vs file]'); process.exit(1); }

const normName = s => s.toLowerCase().replace(/&/g, 'and').replace(/^the /, '').replace(/[^a-z0-9]/g, '');
const QNORM = {}; Object.keys(D.quests).forEach(n => { QNORM[normName(n)] = n; });

function buildInput(j) {
  const xp = {};
  D.skills.forEach(s => { xp[s] = s === 'Hitpoints' ? 1154 : 0; });
  (j.skills || []).forEach(r => { const n = r.name === 'Runecrafting' ? 'Runecraft' : r.name; if (D.skills.includes(n)) xp[n] = Math.max(r.xp, xp[n]); });
  const done = new Set();
  const tick = n => { if (done.has(n) || !D.quests[n]) return; done.add(n); (D.quests[n].pre || []).forEach(tick); };
  (j.quests || []).forEach(q => {
    if (q.state !== 'finished') return;
    if (q.name === 'Recipe for Disaster') Object.keys(D.quests).filter(n => /^Recipe for Disaster - /.test(n)).forEach(tick);
    else tick(QNORM[normName(q.name)]);
  });
  const regions = [...new Set(D.diaries.map(d => d.region))];
  const doneDiaries = [];
  (j.achievementDiaries || []).forEach(a => (a.tiers || []).forEach(t => { if (regions.includes(a.area) && t.total > 0 && t.completed >= t.total) doneDiaries.push(a.area + '|' + t.tier); }));
  const tgt = opt('--targets', 'None');
  return {
    xp, doneQuests: [...done], doneDiaries, diaryTargets: Object.fromEntries(regions.map(r => [r, tgt])), boosts: D.boosts,
    deprioritize: args.includes('--dep'), shortFirst: args.includes('--short')
  };
}

function report(label, Pl, input) {
  const r = Pl.plan(D, input);
  const lamps = {}, train = {};
  r.steps.forEach(s => {
    (s.lamps || []).forEach(l => { lamps[l.skill] = (lamps[l.skill] || 0) + l.amount; });
    if (s.type === 'train') train[s.skill] = (train[s.skill] || 0) + s.xpNeeded;
  });
  // XP gained beyond what the targets need (XP the account already had above a target is not counted)
  const over = D.skills.reduce((t, s) => t + Math.max(0, r.finalXp[s] - Math.max(P.xpFor(r.targets[s]), r.startXp[s])), 0);
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  console.log(label + ': manual ' + Math.round(r.totalManualXp) + '  lower bound ' + Math.round(r.totalMinManualXp) +
    '  XP gained above targets ' + Math.round(over) + '  lamp XP placed ' + Math.round(sum(lamps)) + '  unresolved ' + r.unresolved.length);
  console.log('  first steps: ' + r.steps.filter(s => s.type !== 'train').slice(0, 5).map(s => s.name).join(' > '));
  (opt('--find', '') || '').split(',').filter(Boolean).forEach(n => console.log('  ' + n + ': step ' + (r.steps.findIndex(s => s.name === n.trim()) + 1)));
  return { r, lamps, train };
}

(async () => {
  const res = await fetch('https://api.runeprofile.com/v1/accounts/' + encodeURIComponent(rsn) + '/full');
  if (!res.ok) { console.log('RuneProfile: HTTP ' + res.status); process.exit(1); }
  const j = await res.json();
  const input = buildInput(j);
  console.log('RuneProfile synced ' + j.updatedAt + ' UTC: ' + input.doneQuests.length + ' quests, ' + input.doneDiaries.length + ' diary tiers done');
  const a = report('this planner', P, input);
  const vs = opt('--vs');
  if (!vs) return;
  const b = report('--vs planner', require(path.resolve(vs)), input);
  console.log('  per-skill shifts (this minus --vs), over 1000 XP:');
  D.skills.forEach(s => {
    const dt = (a.train[s] || 0) - (b.train[s] || 0), dl = (a.lamps[s] || 0) - (b.lamps[s] || 0);
    if (Math.abs(dt) > 1000 || Math.abs(dl) > 1000) console.log('    ' + s.padEnd(12) + ' train ' + Math.round(dt) + '  lamp ' + Math.round(dl));
  });
})();
