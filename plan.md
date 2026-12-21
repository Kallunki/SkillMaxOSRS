# OSRS Quest Optimizer – open items

This file only holds what is still open. File map and decisions are in CLAUDE.md.

## Current step (start here)

**State.** Branch `strict-diary-rule` (local, not pushed). `origin/main` is v1.5, which interleaves diaries early: do not build on it.
The branch reverts v1.5 to v1.4 (no interleaved plan, no "phase" saving, no summary box) and adds the strict diary rule
(CLAUDE.md, "Diaries and quests needed only by diaries"; `bestSaver` and the diary branch of the main loop in `web/planner.js`).

**Problem.** `node scripts/test_planner.js` fails 15 checks, all `ahead lamp at #N but Sailing is trained later`.
Planner manual XP vs v1.4: mid +145k, fresh+hard +330k, fresh+hard+deprioritize +694k; owner's account (both checkboxes, Hard) +8.5k.

**Diagnosis (verified by tracing).** Two separate causes:
1. *Lamp bug, all 15 failures.* `settleLamps` takes the deficit as `T − xp − fixed`, and `fixed` includes XP a task only gives after its own
   requirement. The Graveyard needs Sailing 65 and gives 35k Sailing XP, so Sailing looks covered (−6,576), The Blood Moon Rises' lamps go ahead,
   and 28,424 Sailing XP is then trained for The Graveyard. The ahead-lamp check is right: do not relax it.
2. *Lamps too late, most of the extra manual XP: a real cost of the strict rule, not lamp drift.* Firemaking 75 for Desert Treasure II is
   trained before the last diaries are done, so their lamps miss it: mid 55k lamp XP (= the +55k training), fresh+hard+deprioritize 412k
   (v1.4: 0). In mid all 7 late diaries have their skill levels and only wait for 2–4 open diary-only quests each (Fairytale I + II etc.);
   `bestSaver` only tries one diary-only quest + its diary.

**Steps.**
1. Fix the deficit in `settleLamps`: per skill the largest shortfall over the remaining requirements, where a task's requirement does not count
   XP that arrives only with or after it (`xpAfter(t)`). An in-memory prototype removed all ahead-lamp violations: mid+deprioritize
   11,621,949 → 11,594,449, fresh+hard+deprioritize 20,247,675 → 20,225,175, the 5 other profiles compared unchanged.
   Consider the same deficit in the doable score, `gainsOf` and `analyse` (there it also raises the lower bound, mid 10.46M → 10.85M).
   Done when `test_planner.js` passes unchanged.
2. Allow chains (decided by the user): several doable diary-only quests may come early together with their doable diary (Fairytale I + II +
   Lumbridge & Draynor Medium) when that lowers the next training; still never without the diary. Extend the unit in `bestSaver`, which only
   tries one quest + its diary. Not prototyped, saving unknown. Update the diary rule in CLAUDE.md with the code.
3. Re-measure strict vs v1.4 on the test profiles and the owner's account (Hard and Medium, both checkboxes). Whatever cost remains is accepted:
   the strict rule is a user decision, not an optimization.
4. Release: bump to v1.6, update CLAUDE.md if decisions changed, merge to main, ask before pushing.

**How to measure.**
- `node scripts/test_planner.js` (invariants + manual XP per profile; `GAP=1` adds the gap to the lower bound per skill).
- `node scripts/plan_profile.js <rsn> --targets Hard --dep --short --find "Spirits of the Elid,Desert Easy" --vs <old planner>`
  plans a real account from RuneProfile and prints manual XP, lower bound, XP gained above targets, lamp XP, and per-skill shifts.
- Old planners: `git show 0f6cd0b:web/planner.js` (v1.4), `git show e325936:web/planner.js` (v1.5), saved outside the repo.
- Reference, owner's account (both checkboxes): v1.4 Hard 555,886 / Medium 554,533; branch Hard 564,386 (Desert Easy 54, Spirits of the Elid 60),
  Medium 554,533 (42, 43); lower bound Hard 263,386. When lamp XP per skill shifts, check whether
  the lamps arrive after the training they could have covered (real cost of the order) or were just placed elsewhere (drift).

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
