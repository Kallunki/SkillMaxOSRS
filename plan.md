# OSRS Quest Optimizer – open items

## Manual XP per test profile (v1.11, lower is better)

| Plan | Manual XP | Above lower bound |
|---|---|---|
| mid | 11,012,591 | 208,000 |
| mid + deprioritize | 11,027,110 | 222,519 |
| mid + excluded lamp skills | 11,090,091 | 284,828 |
| fresh | 13,284,479 | 195,000 |
| fresh + hard | 19,493,608 | 365,461 |
| fresh + hard + deprioritize | 19,510,608 | 382,461 |
| fresh + elite | 78,615,262 | 183,300 |
| diaries only | 11,113,705 | 15,000 |
| near quest cape | 0 | 0 |

Measured with `node scripts/test_planner.js`; `GAP=1` adds the gap per skill. Old planner for `plan_profile.js --vs`:
`git show <commit>:web/planner.js`, saved outside the repo.

## Ideas

1. Remaining gap to the lower bound. Part of it can't be reached: the bound assumes every lamp fits somewhere, and Holy Grail, King's Ransom
   and Knight Waves (needed only by diaries, so they wait) give combat XP after the training for combat 100. A wider lookahead (6 or 12
   options) was 3-6x slower and no better. Next idea: also vary the order of doable quests, or lamp placement.
2. Training-method lookup per skill from the wiki: fastest (often expensive) vs free.
3. Lamp placement (not decided): weight skills by XP/hour so lamps go to slow skills (least time instead of least XP).

## Known data gaps (not modelled)

1. Eight requirements are boostable in the wiki table but not on the quest page, and are set to not boostable: Writing's on the Wall
   Agility 22, Cold War Construction 34 + Hunter 10, A New Leaf Farming 45, A Taste of Hope Herblore 40, At First Light Herblore 30,
   Darkness of Hallowvale Strength 40, Mourning's End I Thieving 50. Check in game if a boost matters.
2. Slayer helmet unlock (Desert Hard Crafting 55 is modelled, the unlock itself is not).
3. Kourend Hard combat 85 (implied by Dream Mentor).
4. Knight Waves Training Grounds: modelled as King's Ransom plus 20k Att/Str/Def/HP, but not the fight (8 knights, level 110+, no Prayer/Ranged/Magic).
5. Boost table: Mining 3 and Woodcutting 3 assume the dragon pick/axe special attack. Set to 0 if that counts as gating.
