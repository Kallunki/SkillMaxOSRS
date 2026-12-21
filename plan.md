# OSRS Quest Optimizer – open items

This file only holds what is still open. File map and decisions are in CLAUDE.md.

## Current state

v1.9: all-quests cape tiers are recognised by what they require, not by how many quests are left (`cape` in `planner.js`). Only changes
plans with a few quests left: diary-only quests now wait there too. The profiles in the table are unchanged; random accounts with 3 quests
left (Hard) mostly stay the same, the rest shift by up to about 2% manual XP, mostly upwards (the price of the waiting rule).
v1.8: with "Deprioritize one-off quests" on, a one-off that saves training is no longer delayed (`savingOneOffs`).
v1.7: on top of v1.6 (strict diary rule, lamp deficit fix `shortfall`, diary chains `diaryUnit`) it adds
the lookahead at training picks (`lookahead` in `planner.js`; the UI shows the greedy plan first and swaps in the better one).

**Result, manual XP** (measured 2026-12-21):

| Plan | v1.4 | v1.6 | v1.7 | v1.7 vs v1.6 |
|---|---|---|---|---|
| mid | 11,148,968 | 11,161,968 | 11,081,968 | −80,000 |
| mid + deprioritize | 11,276,225 | 11,273,162 | 11,135,735 | −137,427 |
| mid + excluded lamp skills | 11,154,968 | 11,161,968 | 11,154,468 | −7,500 |
| fresh | 13,297,155 | 13,297,155 | 13,293,521 | −3,634 |
| fresh + hard | 19,350,417 | 19,565,926 | 19,379,087 | −186,839 |
| fresh + hard + deprioritize | 19,553,417 | 19,811,022 | 19,797,222 | −13,800 |
| fresh + elite | 79,581,087 | 79,689,367 | 79,502,107 | −187,260 |
| Owner's account, Hard, both checkboxes | 555,886 | 533,386 | 518,386 | −15,000 |
| Owner's account, Hard, no checkboxes | 540,886 | 533,386 | 518,386 | −15,000 |
| Owner's account, Medium, both checkboxes | 554,533 | 547,033 | 547,033 | 0 |
| Owner's account, Medium, no checkboxes | 554,533 | 547,033 | 532,033 | −15,000 |

near quest cape and diaries only: unchanged.

v1.8 changes only plans with the deprioritize checkbox on: mid 11,089,064 (−46,671 vs v1.7), fresh + hard 19,448,532 (−348,690),
owner's account Medium 532,033 (−15,000, so the checkboxes now cost nothing there). Owner's None, Hard and Elite: unchanged.

**Next step:** not chosen; candidates are under "Later" (item 1 first).

**How to measure.**
- `node scripts/test_planner.js` (invariants + manual XP per profile; `GAP=1` adds the gap to the lower bound per skill).
- `node scripts/plan_profile.js <rsn> --targets Hard --dep --short --find "Spirits of the Elid,Desert Easy" --vs <old planner>`
  plans a real account from RuneProfile and prints manual XP, lower bound, XP gained above targets, lamp XP, and per-skill shifts.
- Old planners: `git show 0f6cd0b:web/planner.js` (v1.4), `git show e325936:web/planner.js` (v1.5), `git show b415cf3:web/planner.js` (v1.6),
  `git show 01cc41d:web/planner.js` (v1.7), saved outside the repo.
- When lamp XP per skill shifts, check whether the lamps arrive after the training they could have covered (real cost of the order) or were
  just placed elsewhere (drift). Owner's account lower bounds: Hard 338,386, Medium 352,033 (higher than before the deficit fix: tighter bound).

## Later

**Planner quality and features**
1. Remaining gap to the lower bound (mid 231k, fresh + hard 190k; the bound itself may not be reachable). The lookahead only varies
   training picks, 3 options each: 6 or 12 options were 3-6x slower and no better overall. Letting it break the waiting ranks gave
   fresh + hard + deprioritize another 69k, not done because of the rules. Next idea: also vary the order of doable quests, or lamp placement.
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
