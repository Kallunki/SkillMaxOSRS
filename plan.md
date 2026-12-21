# OSRS Quest Optimizer – open items

This file only holds what is still open. File map and decisions are in CLAUDE.md.

## Current step (start here)

**State.** Branch `strict-diary-rule` (local, not pushed). `origin/main` is v1.5, which interleaves diaries early: do not build on it.
The branch reverts v1.5 to v1.4 (no interleaved plan, no "phase" saving, no summary box) and adds the strict diary rule
(CLAUDE.md, "Diaries and quests needed only by diaries"; `bestSaver` and the diary branch of the main loop in `web/planner.js`).

**Problem.** `node scripts/test_planner.js` fails 15 checks, all `ahead lamp at #N but Sailing is trained later`.
Planner manual XP vs v1.4: mid +145k, fresh+hard +330k, fresh+hard+deprioritize +694k; owner's account (both checkboxes, Hard) +8.5k.

**Diagnosis.** This is not a real cost of the rule. Lamp XP totals are identical; only where lamps land changes:
mid: Firemaking −55k lamp XP and +55k training; fresh+hard+deprioritize: Firemaking −405k lamp / +405k training,
XP gained above targets 0.99M → 1.81M. Same mechanism as Spirits of the Elid at step 1 vs 20 (Runecraft 23k vs 62k lamp XP, Smithing 153k vs 99k, same 511k total).
The ahead-lamp check catches exactly this bug: do not relax it.

**Steps.**
1. Find why `settleLamps` sends a lamp ahead (no deficit for the goals: `T − xp − fixed`) while its skill is still trained later.
   Hypothesis, not verified: `fixed` counts remaining quest XP that only arrives after the requirement it is meant to cover.
2. Make lamp placement independent of quest order (e.g. no ahead lamp while any remaining requirement in that skill comes before the XP
   that covers it; or settle lamps against the final deficit). Done when `test_planner.js` passes unchanged and lamp XP per skill
   barely moves between two orders of the same tasks (check with `--vs`).
3. Re-measure strict vs v1.4 on the test profiles and the owner's account (Hard and Medium, both checkboxes). Whatever cost remains is accepted:
   the strict rule is a user decision, not an optimization.
4. Release: bump to v1.6, update CLAUDE.md if decisions changed, merge to main, ask before pushing.

**How to measure.**
- `node scripts/test_planner.js` (invariants + manual XP per profile; `GAP=1` adds the gap to the lower bound per skill).
- `node scripts/plan_profile.js <rsn> --targets Hard --dep --short --find "Spirits of the Elid,Desert Easy" --vs <old planner>`
  plans a real account from RuneProfile and prints manual XP, lower bound, XP gained above targets, lamp XP, and per-skill shifts.
- Old planners: `git show 0f6cd0b:web/planner.js` (v1.4), `git show e325936:web/planner.js` (v1.5), saved outside the repo.
- Reference, owner's account (both checkboxes): v1.4 Hard 555,886 / Medium 554,533; branch Hard 564,386 (Desert Easy 54, Spirits of the Elid 60),
  Medium 554,533 (42, 43); lower bound Hard 263,386. A totals difference only counts once lamp XP per skill is stable.

## Later

**Planner quality and features**
1. Gap to the lower bound (about half of the manual XP on the owner's account). Remaining waste is mostly lamps that arrive too late:
   Desert Treasure II (3 x 100k combat) and Dragon Slayer II (4 x 25k) are done last in mid, after all combat training.
   Crediting the candidate's lamps in the pick score made plans worse. After the current step: a lookahead (simulate the rest of the plan
   for the few cheapest picks) or a local search over the order.
2. Training-method lookup per skill from the wiki: fastest (often expensive) vs free.
   Lamp placement alternative (not decided): weight skills by XP/hour so lamps go to slow skills (least time instead of least XP).

**Known data gaps (not modelled)**
3. Eight requirements are boostable in the wiki table but not on the quest page, and are set to not boostable: Writing's on the Wall
   Agility 22, Cold War Construction 34 + Hunter 10, A New Leaf Farming 45, A Taste of Hope Herblore 40, At First Light Herblore 30,
   Darkness of Hallowvale Strength 40, Mourning's End I Thieving 50. Check in game if a boost matters.
4. Slayer helmet unlock (Desert Hard Crafting 55 is modelled, the unlock itself is not).
5. Kourend Hard combat 85 (implied by Dream Mentor).
6. Knight Waves Training Grounds: modelled as King's Ransom plus 20k Att/Str/Def/HP, but not the fight (8 knights, level 110+, no Prayer/Ranged/Magic).
7. Boost table: Mining 3 and Woodcutting 3 assume the dragon pick/axe special attack. Set to 0 if that counts as gating.
