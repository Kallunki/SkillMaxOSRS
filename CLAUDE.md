# OSRS Quest Optimizer

## Goal
A local tool (dashboard/web page) that takes my OSRS stats and the quests/diaries I have left, and produces an
ordered plan: "do quest X → train Y to level Z → do quest W …". The goal is for quest XP (including lamps) to carry me
as far as possible, so that manual skilling becomes minimal.

- Step 1: Quest cape (all quests, not miniquests).
- Step 2: Achievement diaries. Selectable in the UI: up to Elite.

## Decisions (from the user)
- Main account, no restrictions (not ironman). Ironman branches in the data are ignored.
- Boosts: quest levels only count as boostable when the wiki explicitly marks them ("Y"). Diary levels are boostable unless the wiki
  or Quest Helper marks them as not boostable (the wiki's own rule: "unless stated otherwise"); those are trained for real.
- Scope: diaries Easy–Elite. Elite requirements wiki-verified 2026-12-15 (DIARY_EXTRA/DIARY_DROP in build_web_data.py); Falador+Lumbridge Elite require all quests (cape emote).
- Optimization metric: minimum amount of manual XP. Quest XP should carry as far as possible.
- Format: start with a local dashboard/web page.

## Data sources and constraints
- Do NOT use the WikiSync API (sync.runescape.wiki). The wiki explicitly asks third parties not to use it.
- Skills/XP + quests/diaries done: RuneProfile public API (`GET api.runeprofile.com/v1/accounts/{name}/full`, CORS `*`, 30 req/min
  anonymous), data uploaded by its RuneLite plugin. Fallback for stats: edit XP by hand in the skill table.
- Quests/diaries completed: manual ticks/unticks (`S.manual`, on top of `S.rp`) last only until a newer RuneProfile sync that lists the item; then RuneProfile wins. Items RuneProfile doesn't list (Balloon Transport, Knight Waves; `untracked` in data) sit in their own highlighted box above the quest list, not in it; Knight Waves auto-ticks when a diary requiring it is done, balloons stay manual. Checking off a quest
  automatically checks all of its prerequisites. Save in localStorage.
- Quest data: Quest Helper source code (github.com/Zoinkwiz/quest-helper, BSD-2) for prerequisites, fixed XP, QP and diary requirements.
- Skill requirements + boostability for quests: OSRS Wiki "Quests/Skill_requirements" → `data/wiki_quest_skill_reqs.txt`
  (format `Skill|Level|Quest|B`, B = Y boostable, N explicitly not, - unmarked = treat as not boostable).
  The wiki is the source of truth; Quest Helper sometimes lists recommended levels as requirements.
- Quest lengths (Very Short…Very Long): `data/wiki_quest_lengths.txt` from `scripts/fetch_wiki_lengths.py` (quest infoboxes).
- Choosable lamps/tomes: `data/wiki_choice_rewards.txt`.
- Diaries: `data/diaries.json` (from Quest Helper). Not-boostable levels: `data/wiki_diary_unboostable.txt` (`Skill|Level|Region|Tier`) + Quest Helper's flags; either one saying no wins.

## Files
- `data/quests_parsed.json` – per quest: prerequisites (`pre`, FINISHED/IN_PROGRESS), fixed XP (`xp`), lamp texts, QP reward,
  QP requirement, combat requirement. `skills_qh` = Quest Helper's requirements (use the wiki file instead).
- `data/diaries.json` – per region and tier: skill requirements (lvl + boost), quests (done/started), combat, QP.
- Both files above are a one-time Quest Helper extract and can't be regenerated from this repo; new quests and fixes go in `build_web_data.py`.

- `scripts/build_web_data.py` – bundles `data/` into `web/data.js` (`window.DATA`; rerun after data changes). Also holds the default boost table.
- `scripts/fetch_wiki_reqs.py` – regenerates `data/wiki_quest_skill_reqs.txt` (wiki table + quest infoboxes, because the table is incomplete). Boost flag conflicts are set to N.
- `scripts/fetch_wiki_diary_boosts.py` – regenerates `data/wiki_diary_unboostable.txt` (wiki diary pages).
- `scripts/test_ui.js` – jsdom UI test (needs `npm install --no-save jsdom`).
- `web/planner.js` – greedy planner (UMD, `Planner.plan(DATA, input)`); `scripts/test_planner.js` checks invariants (`node scripts/test_planner.js`; jobs run in parallel, `--job "mid"` runs one).
- `scripts/plan_profile.js` – plans a real account from RuneProfile with diagnostics; `--vs <file>` compares with another planner file.
- `scripts/check_private.py` – looks for personal data in all tracked files; run before every push (extra terms in git-ignored `scratch/private_terms.txt`).
- `web/index.html`, `app.js`, `style.css` – UI (opens from disk, no server). State in localStorage key `osrs-quest-optimizer-v1`. Version shown in the footer (`.version` in `index.html`); bump it on each release.
- `plan.md` – step plan for new implementations, open questions, discrepancies and next steps.

## Verify
- After code changes: `node scripts/test_planner.js` and `node scripts/test_ui.js`.
- After planner changes, also compare with the previous planner: `node scripts/plan_profile.js <rsn> --vs <old planner.js>`.

## Algorithm idea (greedy simulation)
1. Target per skill T_s = max(highest non-boostable requirement, highest boostable requirement − boost_s), over quests + diaries.
   Boost_s per skill from the wiki's "Temporary skill boost" page, editable in the UI.
2. Unavoidable manual XP M_s = the largest shortfall over the remaining requirements in s: required XP − current XP − remaining quest XP
   in s, not counting XP that only arrives with or after the task that needs it (`shortfall` in `planner.js`); then minus planned lamps.
3. Loop: do all quests that are doable now, except diary-only quests, which wait (see "Diaries and quests needed only by diaries").
   When none are left: pick the available quest whose missing requirements cost the least *extra*
   manual XP beyond M_s (tie-break: most XP reward). Add "train" steps, then do the quest.
   Lookahead: the 3 cheapest picks are each simulated to the end of the plan and the one with the least total manual XP wins
   (`lookahead` in `planner.js`; `input.lookahead` 0 = plain greedy, which the UI shows first).
4. Lamps: use at once, on the allowed skill with the largest remaining deficit whose level already meets the lamp's minimum.
5. Track the QP total for QP requirements.

## Decisions (planner/UI)
- Diaries and quests needed only by diaries always wait, even past training (quest cape first; rank: quests 0, one-offs 10, diary-only quests 15, diaries 20).
  - A diary-only quest never goes alone. It comes early only in a chain of doable quests that ends in its doable diary, when that lowers the
    next training (`bestSaver`/`diaryUnit` in `planner.js`).
  - Otherwise a doable diary goes first, and the diary-only quest waits until nothing else is left to do or train.
- "Short quests first" checkbox (`input.shortFirst`) only reorders quests that are doable now.
- "Deprioritize one-off quests" checkbox (`input.deprioritize`):
  - Puts one-offs last among the doable quests. One-off = nothing else needs it (no quest prereq, no selected diary). Transitive: needed only by
    one-offs counts too. The all-quests cape tiers are ignored; Very Long quests are exempt.
  - Exception: a one-off that gives XP in a skill about to be trained comes first, with its doable prerequisites (even diary-only ones), when
    that lowers the plan's total manual XP (`savingOneOffs` in `planner.js`).
  - Delays required miniquests until they are the last open prereq of some task (doing this for all quests made prereq gaps worse).
- Lamps and other rewards are never saved for later, even when that costs some manual XP (`useLamps` in `planner.js`).
- Lamp priority (UI list, `lampPriority`): single-skill lamps fill the listed skills in order until their target level is met, then the biggest deficit. Pair lamps ignore it.
- Combat skills (Att/Str/Def/HP/Ranged/Magic/Prayer) are never planned for lamps: combat-only lamps go straight to "your choice"; mixed lamps are planned on their non-combat skills only (`planLamps` in `planner.js`).
- Lamp exclusion (UI list, `lampExclude`): these skills never get lamps, including "ahead" lamps; it overrides `lampPriority`.
- Lamps the selected goals don't need (or can't take yet: minimum level) go towards the next undone diary tier per region (`next` on the lamp; regions set to None excluded; the tier itself isn't planned). The rest stays unassigned ("your choice"). Diary lamps count. Diary target tier is set per region.
- Miniquests are planned only when required; XP-giving ones are shown as optional. "Started" prereqs count as finished.

## Pitfalls
- `web/data.js` is generated: never edit by hand.
- Diary done-keys are `Region|Tier`; unticking a quest unticks its dependents.
- RuneProfile data is only as fresh as the plugin's last sync (`updatedAt`, UTC without zone). It returns Recipe for Disaster as one quest (ticks all parts) and diaries as task counts (tier done when completed = total). Hitpoints is floored at level 10.
- Opening via file:// means no `fetch` of local files; data must go through `data.js`.
- Quest Helper splits some quests into variants done only once in game (Shield of Arrav gangs): merge them via `QUEST_MERGE` in `build_web_data.py`.
- Diary requirements Quest Helper lacks live in `DIARY_EXTRA` in `build_web_data.py`.
- Quests without wiki rows fall back to Quest Helper, which may list recommended levels: add those to `QH_FALLBACK_NONE`.
- Before trusting a difference between two plans, check lamp XP per skill (`scripts/plan_profile.js --vs`): lamps placed in another skill are
  drift, lamps arriving after the training they could cover are a real cost.

