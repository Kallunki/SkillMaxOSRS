const { JSDOM } = require('jsdom');
const path = require('path');
// quest count shown in the UI: all non-miniquests in the data bundle
const NQ = Object.values(require(path.join(__dirname, '..', 'web', 'data.js')).quests).filter(q => q.type !== 'MINIQUEST').length - 9; // Recipe for Disaster counts as one
// Needs jsdom: npm install --no-save jsdom (or NODE_PATH pointing at an install). Run: node scripts/test_ui.js
const FILE = path.join(__dirname, '..', 'web', 'index.html');
let fails = 0;
function check(c, m) { if (!c) { fails++; console.log('  FAIL: ' + m); } else console.log('  ok: ' + m); }

function open(store, fetchImpl) {
  return JSDOM.fromFile(FILE, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      Object.defineProperty(w, 'localStorage', { value: {
        getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } } });
      w.fetch = fetchImpl || (() => Promise.reject(new Error('no network')));
      w.confirm = () => true;
    }
  }).then(dom => new Promise(res => { dom.window.addEventListener('load', () => setTimeout(() => res(dom), 50)); }));
}
const $ = (d, id) => d.window.document.getElementById(id);
const click = (d, el) => el.click();
const change = (d, el) => el.dispatchEvent(new d.window.Event('change', { bubbles: true }));
const state = store => JSON.parse(store['osrs-quest-optimizer-v1']);
const labelFor = (d, text) => [...d.window.document.querySelectorAll('#qlist label')].find(l => l.textContent.trim() === text);
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const store = {};
  const skillNames = ['Attack','Defence','Strength','Hitpoints','Ranged','Prayer','Magic','Cooking','Woodcutting','Fletching','Fishing','Firemaking','Crafting','Smithing','Mining','Herblore','Agility','Thieving','Slayer','Farming','Runecraft','Hunter','Construction'];
  const rp = {
    skills: skillNames.map((n, i) => ({ name: n, xp: 101000 + i * 1000, level: 70 })),
    quests: [{ name: "Cook's Assistant", state: 'finished' }, { name: 'Recipe for Disaster', state: 'finished' }, { name: 'Dragon Slayer II', state: 'in_progress' }, { name: 'Imp Catcher', state: 'not_started' }, { name: 'Unknown Quest', state: 'finished' }],
    achievementDiaries: [{ area: 'Varrock', tiers: [{ tier: 'Easy', completed: 14, total: 14 }, { tier: 'Medium', completed: 3, total: 18 }] }],
    updatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString().replace('T', ' ').replace('Z', ''),
  };
  const fetchOk = (url, opt) => { fetchOk.last = url; fetchOk.method = (opt && opt.method) || 'GET'; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(rp) }); };

  console.log('1. initial render + plan');
  let d = await open(store, fetchOk);
  check(!$(d, 'plan').textContent.includes('Planner error'), 'no planner error');
  check($(d, 'plan').children.length > 100, 'plan has steps: ' + $(d, 'plan').children.length);
  check($(d, 'tq').textContent === 'Quests 0/' + NQ, 'quest counter ' + $(d, 'tq').textContent);

  console.log('2. RuneProfile load');
  $(d, 'rsn').value = 'Test Name'; click(d, $(d, 'load')); await sleep(100);
  check(/api\.runeprofile\.com\/v1\/accounts\/Test%20Name\/full$/.test(fetchOk.last), 'URL ' + fetchOk.last);
  check(fetchOk.method === 'GET', 'read-only GET');
  const rows = [...$(d, 'skills').children];
  const xpOf = s => +rows.find(r => r.children[0].textContent === s).querySelector('input.xp').value.replace(/,/g, '');
  check(xpOf('Attack') === 101000, 'Attack xp ' + xpOf('Attack'));
  check(xpOf('Runecraft') === 101000 + 20 * 1000, 'Runecraft loaded ' + xpOf('Runecraft'));
  check(xpOf('Sailing') === 0 && /Sailing/.test($(d, 'err').textContent), 'missing Sailing -> 0 with notice: ' + $(d, 'err').textContent);
  let st0 = state(store);
  check(st0.xp.Attack === 101000, 'saved to localStorage');
  check(st0.doneQuests["Cook's Assistant"] && st0.doneQuests['Recipe for Disaster - Defeating the Culinaromancer'] && st0.doneQuests['Recipe for Disaster - Freeing Evil Dave'], 'finished quests ticked, RFD -> all parts');
  check(!st0.doneQuests['Dragon Slayer II'], 'in-progress quest not ticked');
  check(st0.doneDiaries['Varrock|Easy'] && !st0.doneDiaries['Varrock|Medium'], 'complete diary tier ticked, partial not');
  check(/RuneProfile: \d+ quests, 1 diary tiers done/.test($(d, 'err').textContent), 'load notice: ' + $(d, 'err').textContent);
  check(/2 h ago/.test($(d, 'age').textContent), 'sync age: ' + $(d, 'age').textContent);
  // Manual changes newer than RuneProfile's last sync are kept, marked, and overruled by the next newer sync.
  const tickBox = n => [...d.window.document.querySelectorAll('#qlist label')].find(l => l.textContent.trim().startsWith(n)).querySelector('input');
  check(![...d.window.document.querySelectorAll('#qlist label')].some(l => /Balloon|Knight Waves/.test(l.textContent)) && $(d, 'untracked').children.length === 5, 'untracked items are in their own box, not the quest list');
  const lbl = n => [...d.window.document.querySelectorAll('#qlist label')].find(l => l.textContent.trim().startsWith(n)).textContent;
  click(d, tickBox('Imp Catcher')); // known to RuneProfile, not finished there (misclick)
  click(d, tickBox("Cook's Assistant")); // finished there; user unticks
  click(d, [...d.window.document.querySelectorAll('#untracked label')].find(l => /Varrock/.test(l.textContent)).querySelector('input')); // RuneProfile does not list it at all
  click(d, $(d, 'load')); await sleep(100);
  st0 = state(store);
  check(st0.doneQuests['Imp Catcher'] && !st0.doneQuests["Cook's Assistant"] && st0.doneQuests['Balloon Transport - Varrock'], 'newer manual changes kept after Load');
  check(/\d+ newer manual changes kept/.test($(d, 'err').textContent), 'kept notice: ' + $(d, 'err').textContent);
  check(/\(manual\)/.test(lbl('Imp Catcher')) && !/\(manual\)/.test($(d, 'untracked').textContent), 'pending change marked (manual), unlisted quest not');
  rp.updatedAt = new Date(Date.now() + 60000).toISOString().replace('T', ' ').replace('Z', ''); // plugin syncs again
  click(d, $(d, 'load')); await sleep(100);
  st0 = state(store);
  check(!st0.doneQuests['Imp Catcher'] && st0.doneQuests["Cook's Assistant"], 'newer sync overrules manual tick and untick');
  check(st0.doneQuests['Balloon Transport - Varrock'], 'quest RuneProfile does not list stays manual');
  check(!/\(manual\)/.test(lbl('Imp Catcher')), 'marker gone after sync');
  st0.doneQuests = {}; st0.doneDiaries = {}; st0.manual = {}; st0.rp = null; // reset so later sections start clean
  d.window.close(); store['osrs-quest-optimizer-v1'] = JSON.stringify(st0); d = await open(store, fetchOk);

  console.log('3. RuneProfile 404 and network error');
  d.window.fetch = () => Promise.resolve({ ok: false, status: 404, json: () => ({}) });
  click(d, $(d, 'load')); await sleep(50);
  check(/No RuneProfile/.test($(d, 'err').textContent), '404 message: ' + $(d, 'err').textContent);
  d.window.fetch = () => Promise.reject(new Error('Failed to fetch'));
  click(d, $(d, 'load')); await sleep(50);
  check(/Failed to fetch/.test($(d, 'err').textContent), 'network error shown');

  console.log('5. quest tick cascade');
  click(d, labelFor(d, 'Dragon Slayer II').querySelector('input'));
  let st = state(store);
  const ds2 = Object.keys(st.doneQuests);
  check(st.doneQuests['Dragon Slayer II'] && ds2.length > 10, 'ticking DS2 ticks prereqs (' + ds2.length + ')');
  check(st.doneQuests["Legends' Quest"] && st.doneQuests['Dragon Slayer I'], 'includes Legends Quest + Dragon Slayer I');
  click(d, labelFor(d, 'Dragon Slayer I').querySelector('input')); // untick
  st = state(store);
  check(!st.doneQuests['Dragon Slayer I'] && !st.doneQuests['Dragon Slayer II'] && !st.doneQuests["Legends' Quest"], 'unticking DS1 unticks dependents (DS2, Legends)');
  check($(d, 'tq').textContent.startsWith('Quests ') , 'counter updated: ' + $(d, 'tq').textContent);
  check(!$(d, 'plan').textContent.includes('Planner error'), 'plan ok after ticks');

  console.log('6. quest filter');
  $(d, 'qsearch').value = 'dragon'; $(d, 'qsearch').dispatchEvent(new d.window.Event('input'));
  check([...$(d, 'qlist').children].length >= 2 && [...$(d, 'qlist').children].every(l => /dragon/i.test(l.textContent)), 'search filters list');
  $(d, 'qsearch').value = ''; $(d, 'qsearch').dispatchEvent(new d.window.Event('input'));
  $(d, 'qtype').value = 'Mini'; change(d, $(d, 'qtype'));
  check([...$(d, 'qlist').children].every(l => /\(mini\)/.test(l.textContent)), 'Mini filter');
  $(d, 'qtype').value = 'All'; change(d, $(d, 'qtype'));

  console.log('7. diary ticks');
  click(d, $(d, 'td'));
  check(!$(d, 'dpane').hidden, 'diaries tab shown');
  const boxes = [...$(d, 'dlist').querySelectorAll('input')]; // region-major: Easy, Medium, Hard
  boxes[2].checked = true; change(d, boxes[2]);
  st = state(store);
  check(Object.keys(st.doneDiaries).sort().join() === 'Lumbridge & Draynor|Easy,Lumbridge & Draynor|Hard,Lumbridge & Draynor|Medium', 'Hard ticks Medium + Easy: ' + Object.keys(st.doneDiaries));
  const b2 = [...$(d, 'dlist').querySelectorAll('input')];
  b2[0].checked = false; change(d, b2[0]);
  check(Object.keys(state(store).doneDiaries).length === 0, 'unticking Easy clears all tiers');
  const b3 = [...$(d, 'dlist').querySelectorAll('input')];
  b3[1].checked = true; change(d, b3[1]);
  check(Object.keys(state(store).doneDiaries).length === 2, 'Medium ticks Easy+Medium only');

  console.log('8. goals');
  $(d, 'setall').value = 'Hard'; change(d, $(d, 'setall'));
  st = state(store);
  check(Object.values(st.diaryTargets).length === 12 && Object.values(st.diaryTargets).every(t => t === 'Hard'), 'set all -> Hard x12');
  const nHard = $(d, 'plan').children.length;
  $(d, 'setall').value = 'None'; change(d, $(d, 'setall'));
  check($(d, 'plan').children.length < nHard, 'plan shrinks without diaries: ' + $(d, 'plan').children.length + ' < ' + nHard);
  $(d, 'setall').value = 'Medium'; change(d, $(d, 'setall'));

  console.log('9. lookahead replaces the greedy plan');
  $(d, 'setall').value = 'Hard'; change(d, $(d, 'setall')); // a goal where the lookahead beats plain greedy
  const shownXp = () => +[...$(d, 'sum').children].find(x => /manual XP/.test(x.textContent)).textContent.replace(/\D/g, '');
  const greedyXp = shownXp();
  check(!!$(d, 'better'), 'hint shown while a cheaper order is looked for');
  for (let i = 0; i < 150 && $(d, 'better'); i++) await sleep(100);
  check(!$(d, 'better') && shownXp() < greedyXp, 'cheaper plan shown afterwards: ' + shownXp() + ' < ' + greedyXp);

  $(d, 'setall').value = 'Medium'; change(d, $(d, 'setall'));

  console.log('9b. lamps are used at once');
  // level 50 everywhere: v1.10 kept the 30,000 lamps of The Blood Moon Rises (skill >= 70) for a later step
  const lampStore = { 'osrs-quest-optimizer-v1': JSON.stringify(Object.assign(state(store), { doneQuests: {}, doneDiaries: {}, manual: {}, rp: null,
    xp: Object.fromEntries(Object.keys(state(store).xp).map(s => [s, 101333])) })) };
  const dl = await open(lampStore, fetchOk);
  const lines = x => [...x.querySelectorAll('.lampline')].map(e => e.textContent);
  const steps = () => [...$(dl, 'plan').children], moon = () => steps().find(x => x.querySelector('.t').textContent === 'The Blood Moon Rises');
  const count = x => lines(x).filter(t => /lamp 30,000/.test(t)).reduce((n, t) => n + (+(/^(\d+) × /.exec(t) || [0, 1])[1]), 0);
  ['Hard', 'None'].forEach(goal => {
    $(dl, 'setall').value = goal; change(dl, $(dl, 'setall'));
    check(count(moon()) === 6, goal + ': all six lamps are shown at their own quest: ' + lines(moon()).join(' | '));
    check(!/saved from|keep /.test(steps().map(x => lines(x).join()).join()), goal + ': nothing is saved for later');
    check(steps().every(x => new Set(lines(x)).size === lines(x).length), goal + ': equal lamps are shown on one line');
  });
  check(lines(moon()).some(t => /your choice \(skill ≥ 70\)/.test(t)), 'lamps without a planned use say "your choice" at the quest');
  dl.window.close();

  console.log('10. boost edit');
  const agi = [...$(d, 'skills').children].find(r => r.children[0].textContent === 'Agility').querySelector('input.bo');
  agi.value = '7'; change(d, agi);
  check(state(store).boosts.Agility === 7, 'boost saved');
  const xi = [...$(d, 'skills').children].find(r => r.children[0].textContent === 'Mining').querySelector('input.xp');
  xi.value = '13034431'; change(d, xi);
  check($(d, 'skills').children[16].children[2].textContent === '99' || [...$(d, 'skills').children].find(r => r.children[0].textContent === 'Mining').children[2].textContent === '99', 'xp edit updates level 99');
  check(xi.value === '13,034,431', 'xp shown with commas: ' + xi.value);

  console.log('10b. lamp exclusion');
  const lampsTo = s => [...d.window.document.querySelectorAll('#plan .lampline')].filter(l => l.textContent.includes('→ ' + s + ' ')).length;
  const top = ['Firemaking', 'Cooking', 'Smithing', 'Woodcutting', 'Farming', 'Thieving', 'Fletching', 'Herblore', 'Slayer'].find(s => lampsTo(s) > 0);
  check(!!top, 'a skill gets lamps by default: ' + top);
  click(d, $(d, 'prio').lastElementChild); // add a priority row, point it at the same skill
  const ps = $(d, 'prio').querySelector('select'); ps.value = top; change(d, ps);
  const ex = $(d, 'exclude').querySelector('select'); ex.value = top; change(d, ex);
  check(state(store).lampExclude.join() === top && state(store).lampPriority.length === 0, 'exclusion saved and removed from priority');
  check(lampsTo(top) === 0, 'no lamps on ' + top);
  click(d, $(d, 'exclude').querySelector('button'));
  check(state(store).lampExclude.length === 0 && lampsTo(top) > 0, 'removing the exclusion brings lamps back');
  const ex2 = $(d, 'exclude').querySelector('select'); ex2.value = top; change(d, ex2); // stays on for the reload check

  console.log('11. reload persistence');
  const before = JSON.stringify(state(store));
  const planBefore = $(d, 'plan').textContent;
  d.window.close();
  d = await open(store, fetchOk);
  check(JSON.stringify(state(store)) === before, 'state unchanged after reload');
  check($(d, 'plan').textContent === planBefore, 'same plan after reload');
  check($(d, 'rsn').value === 'Test Name', 'RSN restored');
  check($(d, 'tq').textContent === 'Quests ' + (Object.keys(state(store).doneQuests).filter(q => true).length - 0 ) || new RegExp('^Quests \\d+/' + NQ + '$').test($(d, 'tq').textContent), 'quest counter after reload: ' + $(d, 'tq').textContent);

  console.log('12. export / import');
  if (!state(store).doneQuests["Cook's Assistant"]) click(d, labelFor(d, "Cook's Assistant").querySelector('input'));
  click(d, $(d, 'export'));
  const exported = $(d, 'paste').value;
  check(JSON.parse(exported).doneQuests["Cook's Assistant"], 'export contains state');
  click(d, $(d, 'reset'));
  // reset reloads the page in a browser; here confirm() true -> location.reload (jsdom: not implemented) -> check storage cleared
  check(store['osrs-quest-optimizer-v1'] === undefined, 'reset clears the saved key');
  d.window.close();
  d = await open(store, fetchOk);
  check($(d, 'tq').textContent === 'Quests 0/' + NQ, 'fresh state after reset');
  $(d, 'paste').value = exported; click(d, $(d, 'import'));
  check(state(store).doneQuests["Cook's Assistant"] && state(store).xp.Attack === JSON.parse(exported).xp.Attack, 'import restores quests and xp');
  check(/^Quests [1-9]/.test($(d, 'tq').textContent), 'UI re-rendered after import: ' + $(d, 'tq').textContent);
  $(d, 'paste').value = '{"foo":1}'; click(d, $(d, 'import'));
  check(/Import:/.test($(d, 'err').textContent), 'bad import error');

  console.log('13. stale tick migration (old Shield of Arrav variants + removed quests)');
  const s2 = JSON.parse(exported); s2.doneQuests['Shield of Arrav - Phoenix Gang'] = true; s2.doneQuests['Removed Quest'] = true; delete s2.boostsVersion;
  d.window.close();
  const store2 = { 'osrs-quest-optimizer-v1': JSON.stringify(s2) };
  d = await open(store2, fetchOk);
  const st2 = state(store2);
  check(st2.doneQuests['Shield of Arrav'] && !st2.doneQuests['Shield of Arrav - Phoenix Gang'] && !st2.doneQuests['Removed Quest'], 'stale ticks migrated/dropped');
  check(st2.boosts.Agility === 5, 'old state without boostsVersion gets new default boosts: Agility=' + st2.boosts.Agility);

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall UI checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
