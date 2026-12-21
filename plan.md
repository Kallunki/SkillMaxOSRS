# OSRS Quest Optimizer – open items

This file only holds what is still open. File map and decisions are in CLAUDE.md.

## Current state

v1.9 is released (main, pushed). Recent changes, newest first; the rules themselves are in CLAUDE.md:
- v1.9: all-quests cape tiers are recognised by what they require (`cape` in `planner.js`), so diary-only quests also wait when few quests
  are left. Random accounts with 3 quests left (Hard) mostly keep their plan; the rest shift by up to about 2%, mostly upwards.
- v1.8: with the deprioritize checkbox on, a one-off that saves training is no longer delayed (`savingOneOffs`).
- v1.7: lookahead at training picks (`lookahead`). v1.6: strict diary rule, `shortfall`, diary chains (`diaryUnit`).

**Manual XP** (measured 2026-12-21; lower is better):

| Plan | v1.4 | v1.6 | v1.7 | v1.9 | v1.9 above lower bound |
|---|---|---|---|---|---|
| mid | 11,148,968 | 11,161,968 | 11,081,968 | 11,081,968 | 231,141 |
| mid + deprioritize | 11,276,225 | 11,273,162 | 11,135,735 | 11,089,064 | 238,237 |
| mid + excluded lamp skills | 11,154,968 | 11,161,968 | 11,154,468 | 11,154,468 | 302,969 |
| fresh | 13,297,155 | 13,297,155 | 13,293,521 | 13,293,521 | 191,366 |
| fresh + hard | 19,350,417 | 19,565,926 | 19,379,087 | 19,379,087 | 189,831 |
| fresh + hard + deprioritize | 19,553,417 | 19,811,022 | 19,797,222 | 19,448,532 | 259,276 |
| fresh + elite | 79,581,087 | 79,689,367 | 79,502,107 | 79,502,107 | 1,070,145 |
| Owner's account, Hard, both checkboxes | 555,886 | 533,386 | 518,386 | not measured (v1.8: 518,386) | |
| Owner's account, Hard, no checkboxes | 540,886 | 533,386 | 518,386 | not measured (v1.8: 518,386) | |
| Owner's account, Medium, both checkboxes | 554,533 | 547,033 | 547,033 | not measured (v1.8: 532,033) | |
| Owner's account, Medium, no checkboxes | 554,533 | 547,033 | 532,033 | not measured (v1.8: 532,033) | |

near quest cape (0) and diaries only (11,141,173): unchanged by v1.7-v1.9.

## Next steps

**1. Use waiting lamps in the middle of a training step (cause found, not fixed).** `train()` in `planner.js` jumps straight to the target
level and only then places waiting lamps. The Blood Moon Rises gives six 30,000 lamps with minimum level 70: in mid they wait from step 265
to step 279, where Firemaking is trained 68 -> 75 by hand (594,167 XP). After that no goal needs them and they go "ahead" to a next diary tier.
- Idea: when a training step passes the minimum level of a waiting lamp usable in that skill, train to that level, place lamps
  (`settleLamps`), then train only what is still missing. `trainCost` may need to know about it too, or picks are still costed the old way.
- Expected: up to 180,000 less in mid and 30,000 in mid + deprioritize. The other profiles have no such case;
  mid + excluded lamp skills looks alike but is not: two lamps wait for Sailing, which is only trained 63 -> 65, below their minimum level 70.
- Test: a lamp must not go "ahead" (`next` on the lamp) in the same step that trains, by hand, XP it could have covered. It should fail on v1.9
  for mid (not written yet).
- Watch: a skill can then show two train steps in a row in the UI, and `lampPriority`/`lampExclude` must still hold.

**2. Real-account check of v1.9** (left out so far, needs the owner's RSN): the `plan_profile.js` command below with `--vs` v1.8.

**3. Then** the rest of the gap, item 1 under "Later".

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
1. Remaining gap to the lower bound (last column of the table; the bound itself may not be reachable). The lookahead only varies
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
