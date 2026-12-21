# OSRS Quest Optimizer – open items

This file only holds what is still open. File map and decisions are in CLAUDE.md.

## Open questions and next steps

**Planner quality and features**
1. Gap to the lower bound (`GAP=1 node scripts/test_planner.js` prints it per skill; the bound is loose because a task's own rewards
   arrive after its requirement). Remaining waste is mostly lamps that arrive too late: Desert Treasure II (3 x 100k combat) and
   Dragon Slayer II (4 x 25k) are done last in mid, after all combat training. Crediting the candidate's lamps in the pick score made plans worse.
   Next: a lookahead (simulate the rest of the plan for the few cheapest picks) or a local search over the order.
2. Training-method lookup per skill from the wiki: fastest (often expensive) vs free.
   Lamp placement alternative (not decided): weight skills by XP/hour so lamps go to slow skills (saves real time, but changes the goal from least XP to least time). Current default and lamp priority do not do this; Sailing rarely gets lamps by default.

**Known data gaps (not modelled)**
6. Eight requirements are boostable in the wiki table but not on the quest page, and are set to not boostable: Writing's on the Wall
   Agility 22, Cold War Construction 34 + Hunter 10, A New Leaf Farming 45, A Taste of Hope Herblore 40, At First Light Herblore 30,
   Darkness of Hallowvale Strength 40, Mourning's End I Thieving 50. Check in game if a boost matters.
7. Slayer helmet unlock (Desert Hard Crafting 55 is modelled, the unlock itself is not).
8. Kourend Hard combat 85 (implied by Dream Mentor).
9. Knight Waves Training Grounds: modelled as King's Ransom plus 20k Att/Str/Def/HP, but not the fight (8 knights, level 110+, no Prayer/Ranged/Magic).
10. Karamja Hard Woodcutting: Quest Helper 15, wiki 10 (no effect, Karamja Medium already needs 50).
11. Boost table: Mining 3 and Woodcutting 3 assume the dragon pick/axe special attack. Set to 0 if that counts as gating.
12. Diary waiting (v1.4) costs some manual XP vs v1.3 in test profiles: mid +85k, mid+checkbox +212k, fresh+hard(+checkbox) +18k/+221k.
    Greedy order drift, not diaries themselves. The saving check only looks at the next training; a lookahead could recover it.
