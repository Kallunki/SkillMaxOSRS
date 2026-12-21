# OSRS Quest Optimizer – open items

This file only holds what is still open. File map and decisions are in CLAUDE.md.

## Current state

v1.10 is on main, not pushed yet. Recent changes, newest first; the rules themselves are in CLAUDE.md:
- v1.10: combat level requirements are met with the cheapest combination of levels (`raiseCombat`, exact, also in the lower bound);
  waiting lamps are used in the middle of a training step (`train`); the UI says where saved lamps come from and which step to keep them for.
- v1.9: all-quests cape tiers are recognised by what they require (`cape`). v1.8: one-offs that save training are not delayed (`savingOneOffs`).
- v1.7: lookahead at training picks (`lookahead`). v1.6: strict diary rule, `shortfall`, diary chains (`diaryUnit`).

**Manual XP** (measured 2026-12-21; lower is better):

| Plan | v1.7 | v1.9 | v1.10 | v1.10 above lower bound |
|---|---|---|---|---|
| mid | 11,081,968 | 11,081,968 | 10,832,591 | 28,000 |
| mid + deprioritize | 11,135,735 | 11,089,064 | 10,970,613 | 166,022 |
| mid + excluded lamp skills | 11,154,468 | 11,154,468 | 11,090,091 | 284,828 |
| fresh | 13,293,521 | 13,293,521 | 13,104,479 | 15,000 |
| fresh + hard | 19,379,087 | 19,379,087 | 19,343,608 | 215,461 |
| fresh + hard + deprioritize | 19,797,222 | 19,448,532 | 19,360,608 | 232,461 |
| fresh + elite | 79,502,107 | 79,502,107 | 78,615,262 | 183,300 |
| diaries only | 11,141,173 | 11,141,173 | 11,113,705 | 15,000 |
| Owner's account, Hard | 518,386 | not measured (v1.8: 518,386) | not measured | |
| Owner's account, Medium, both checkboxes | 547,033 | not measured (v1.8: 532,033) | not measured | |
| Owner's account, Medium, no checkboxes | 532,033 | not measured (v1.8: 532,033) | not measured | |

near quest cape: 0 in every version. 140 random accounts, v1.10 against v1.9: 87 cheaper, 49 the same, 4 dearer (at most 39,521).

## Next steps

**1. Real-account check of v1.9 and v1.10** (needs the owner's RSN): the `plan_profile.js` command below with `--vs` v1.8 and v1.9.

**2. Decide: saved lamps are forgotten once their quest is ticked off.** The plan only knows lamps of quests still to do. If The Blood Moon
Rises is ticked while its lamps are kept for later (as the plan says), the new plan no longer counts on them. Possible fix: a list of
"lamps in the bank" in the UI, filled when a quest with kept lamps is ticked.

**How to measure.**
- `node scripts/test_planner.js` (invariants + manual XP per profile; `GAP=1` adds the gap to the lower bound per skill).
- `node scripts/plan_profile.js <rsn> --targets Hard --dep --short --find "Spirits of the Elid,Desert Easy" --vs <old planner>`
  plans a real account from RuneProfile and prints manual XP, lower bound, XP gained above targets, lamp XP, and per-skill shifts.
- Old planners: `git show 0f6cd0b:web/planner.js` (v1.4), `git show e325936:web/planner.js` (v1.5), `git show b415cf3:web/planner.js` (v1.6),
  `git show 01cc41d:web/planner.js` (v1.7), `git show c1a1380:web/planner.js` (v1.8), `git show 90b7dc9:web/planner.js` (v1.9), saved outside the repo.
- When lamp XP per skill shifts, check whether the lamps arrive after the training they could have covered (real cost of the order) or were
  just placed elsewhere (drift). Owner's account lower bounds: Hard 338,386, Medium 352,033 (higher than before the deficit fix: tighter bound).

## Later

**Planner quality and features**
1. Remaining gap to the lower bound (last column of the table). With no checkboxes it is mostly the waiting rule: Holy Grail, King's Ransom
   and Knight Waves (needed only by diaries) give Attack/Strength/Defence/Hitpoints XP after the training for combat 100 (133,300 of the
   183,300 in fresh + elite, with Grim Tales). The lookahead only varies training picks, 3 options each: 6 or 12 options were 3-6x slower
   and no better overall. Next idea: also vary the order of doable quests, or lamp placement.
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
