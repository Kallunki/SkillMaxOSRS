# OSRS Quest Optimizer – open items

This file only holds what is still open. File map and decisions are in CLAUDE.md.

## Current step (start here)

**State.** Branch `strict-diary-rule` (local, not pushed). `origin/main` is v1.5, which interleaves diaries early: do not build on it.
The branch reverts v1.5 to v1.4 (no interleaved plan, no "phase" saving, no summary box) and adds the strict diary rule
(CLAUDE.md, "Diaries and quests needed only by diaries"; `bestSaver` and the diary branch of the main loop in `web/planner.js`).

The lamp deficit fix (`shortfall`) and diary chains (`diaryUnit`) are done; all planner and UI checks pass.

**Result, manual XP vs v1.4** (measured 2026-12-21; what remains is the accepted cost of the strict rule):

| Plan | v1.4 | Now | Difference |
|---|---|---|---|
| Owner's account, Hard, both checkboxes | 555,886 | 533,386 | −22,500 |
| Owner's account, Medium, both checkboxes | 554,533 | 547,033 | −7,500 |
| mid | 11,148,968 | 11,161,968 | +13,000 |
| mid + deprioritize | 11,276,225 | 11,273,162 | −3,063 |
| mid + excluded lamp skills | 11,154,968 | 11,161,968 | +7,000 |
| fresh + hard | 19,350,417 | 19,565,926 | +215,509 (1.1%) |
| fresh + hard + deprioritize | 19,553,417 | 19,811,022 | +257,605 (1.3%) |
| fresh + elite | 79,581,087 | 79,689,367 | +108,280 (0.1%) |

fresh, near quest cape and diaries only: unchanged.

**Next step.** Release: bump to v1.6, merge to main, ask before pushing.

**How to measure.**
- `node scripts/test_planner.js` (invariants + manual XP per profile; `GAP=1` adds the gap to the lower bound per skill).
- `node scripts/plan_profile.js <rsn> --targets Hard --dep --short --find "Spirits of the Elid,Desert Easy" --vs <old planner>`
  plans a real account from RuneProfile and prints manual XP, lower bound, XP gained above targets, lamp XP, and per-skill shifts.
- Old planners: `git show 0f6cd0b:web/planner.js` (v1.4), `git show e325936:web/planner.js` (v1.5), saved outside the repo.
- When lamp XP per skill shifts, check whether the lamps arrive after the training they could have covered (real cost of the order) or were
  just placed elsewhere (drift). Owner's account lower bounds: Hard 338,386, Medium 352,033 (higher than before the deficit fix: tighter bound).

## Later

**Planner quality and features**
1. Gap to the lower bound (195k, over a third of the manual XP on the owner's account). Remaining waste is mostly lamps that arrive too late:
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
