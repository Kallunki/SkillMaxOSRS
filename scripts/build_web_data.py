"""Bundle data/*.json|txt into web/data.js (window.DATA / module.exports) for the planner and UI.

Run from anywhere:  python scripts/build_web_data.py
Rules (see CLAUDE.md): wiki is the source of truth for skill requirements and boostability, Quest Helper (QH) supplies
prerequisites, fixed XP, QP and combat. Diary levels are boostable unless the wiki or QH says not.
"""
import collections
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
OUT = os.path.join(ROOT, 'web', 'data.js')

SKILLS = ['Attack', 'Strength', 'Defence', 'Ranged', 'Prayer', 'Magic', 'Runecraft', 'Construction', 'Hitpoints',
          'Agility', 'Herblore', 'Thieving', 'Crafting', 'Fletching', 'Slayer', 'Hunter', 'Mining', 'Smithing',
          'Fishing', 'Cooking', 'Firemaking', 'Woodcutting', 'Farming', 'Sailing']
COMBAT = ['Attack', 'Strength', 'Defence', 'Magic', 'Ranged', 'Hitpoints', 'Prayer']
ABBR = {'att': 'Attack', 'str': 'Strength', 'def': 'Defence', 'mag': 'Magic', 'ran': 'Ranged', 'hp': 'Hitpoints',
        'pray': 'Prayer'}
SKILL_BY_LOWER = {s.lower(): s for s in SKILLS}

# Quest Helper varbit prerequisites mapped by hand (QH key -> quest name). Anything else is looked up by QH key.
VARB_QUEST = {
    'RECIPE_FOR_DISASTER': "Recipe for Disaster - Another Cook's Quest",
    'RECIPE_FOR_DISASTER_PIRATE_PETE': 'Recipe for Disaster - Freeing Pirate Pete',
    'RECIPE_FOR_DISASTER_MONKEY_AMBASSADOR': 'Recipe for Disaster - Freeing King Awowogei',
}
# Quests the wiki skill-requirement table lacks but which have requirements in QH: fall back to QH, except these.
QH_FALLBACK_NONE = {'Throne of Miscellania', 'The Fremennik Trials'}  # QH lists recommended levels only
# Prereqs QH lacks that resolve a wiki "OR" / partial-completion requirement.
EXTRA_PRE = {
    'Desert Treasure I': ['Plague City'],              # Slayer 10 OR the gas mask from Plague City: take the quest (it is on the cape anyway)
    'Rag and Bone Man II': ['Creature of Fenkenstrain'],  # wiki: partial completion required
}
# QH vs wiki differences / OR requirements settled by hand: no warning for these quests.
RESOLVED = {'Desert Treasure I', 'The Fremennik Isles', 'Rag and Bone Man II', 'Recipe for Disaster - Freeing Pirate Pete',
            'Recipe for Disaster - Freeing Evil Dave', 'Tai Bwo Wannai Trio', 'Watchtower', 'In Aid of the Myreque',
            'While Guthix Sleeps'}
# Diary requirements the QH extract lacks, found by comparing diaries.json with the wiki diary pages (2026-12-15).
# (region, tier) -> skills [(skill, lvl)], quests (QH 'started' counts as finished here). Boostable unless the wiki says not.
DIARY_EXTRA = {
    ('Falador', 'Hard'): {'skills': [('Construction', 16)]},                      # change family crest (Sir Renitee)
    ('Desert', 'Hard'): {'skills': [('Crafting', 55)]},                            # slayer helmet for the Dust Devil task
    ('Kourend & Kebos', 'Medium'): {'skills': [('Construction', 30)]},             # repair a Piscarilius crane
    ('Wilderness', 'Hard'): {'skills': [('Herblore', 25)]},                        # oily fishing rod (raw lava eel)
    ('Fremennik', 'Medium'): {'skills': [('Defence', 30)], 'quests': ['Fairytale II - Cure a Queen']},  # gold helmet; fairy ring
    ('Lumbridge & Draynor', 'Medium'): {'quests': ['Fairytale II - Cure a Queen', 'Lost City']},         # fairy ring; Chaeldar
    ('Ardougne', 'Medium'): {'quests': ['Fairytale II - Cure a Queen']},
    ('Kandarin', 'Medium'): {'quests': ['Fairytale II - Cure a Queen']},
    ('Desert', 'Easy'): {'quests': ["Icthlarin's Little Helper"]},                 # Pyramid Plunder / Sophanem
    # Elite, wiki-verified 2026-12-15 (QH matched the wiki on all other skill levels and quests).
    ('Fremennik', 'Elite'): {'quests': ['Lunar Diplomacy', 'The Fremennik Isles', 'Troll Stronghold']},  # astral runes; Neitiznot furnace; GWD access (or Easy CAs)
    ('Wilderness', 'Elite'): {'skills': [('Strength', 60)]},  # wilderness GWD: Agility 60 OR Strength 60; Strength is the one other diaries already need
    ('Lumbridge & Draynor', 'Elite'): {'quests': ['Death to the Dorgeshuun'], 'all_quests': True},  # Dorgesh-Kaan tasks; quest cape emote
    ('Falador', 'Elite'): {'all_quests': True},   # cape emote: all quests OR 99 in any skill; the quest cape is the goal anyway
    ('Western Provinces', 'Elite'): {'quests': ['Underground Pass']},
    ('Varrock', 'Elite'): {'quests': ['Druidic Ritual']},
}
# Requirements QH lists that the wiki does not (recommended levels): (region, tier) -> skills to drop.
DIARY_DROP = {('Fremennik', 'Elite'): ['Prayer']}  # QH Prayer 43; the wiki lists no Prayer requirement
# Not boostable, beyond wiki_diary_unboostable.txt and QH's own flags: (region, tier, skill).
DIARY_NO_BOOST = {('Wilderness', 'Elite', 'Strength')}  # GWD entrance; QH marks the same 60 as not boostable on Medium
# Diary quest keys QH uses that were never extracted as quests.
EXTRA_MINIQUESTS = {
    # Wiki-verified 2026-12-15: needs King's Ransom (QH extract said Merlin's Crystal); no skill requirement, reward 20k Att/Str/Def/HP.
    # (In practice you must beat 8 knights level 110+ without Prayer/Ranged/Magic: not modelled.)
    'KNIGHT_WAVES_TRAINING_GROUNDS': {'name': 'Knight Waves Training Grounds', 'pre': ["King's Ransom"],
                                      'xp': [['Attack', 20000], ['Strength', 20000], ['Defence', 20000], ['Hitpoints', 20000]]},
}
# QH splits some quests into variants that are done only once in game: QH name -> merged name (prereqs are united).
QUEST_MERGE = {'Shield of Arrav - Phoenix Gang': 'Shield of Arrav', 'Shield of Arrav - Black Arm Gang': 'Shield of Arrav'}
# Fixed XP that QH lacks (wiki-verified). Monkey Madness I: Daero gives 35k to one pair (Att+Def or Str+HP) and 20k to the
# other; 20k each is fixed here, the 2 x 15k choice is a lamp in wiki_choice_rewards.txt.
EXTRA_XP = {'Monkey Madness I': [['Attack', 20000], ['Strength', 20000], ['Defence', 20000], ['Hitpoints', 20000]]}
# Fixed XP where QH is wrong (wiki-verified 2026-12-15). In-quest XP counts, like Temple of the Eye's 9,210 in QH.
XP_OVERRIDE = {
    'Family Crest': [],                      # no XP reward; QH lists 2k Mining/Smithing/Crafting
    'Cold War': [['Crafting', 2000], ['Agility', 5000], ['Construction', 1500]],  # QH adds Attack 40
    'Pandemonium': [['Sailing', 400]],      # 300 reward + 100 during the quest
    "Daddy's Home": [['Construction', 944]],  # 400 reward + 544 during the quest
}
# Quests released after the QH extract (wiki-verified 2026-12-15). Lamps come from wiki_choice_rewards.txt.
EXTRA_QUESTS = {
    "Mudfoot's Big Adventure": {'type': 'F2P', 'pre': [], 'qp': 0, 'combat': 0, 'skills': [], 'xp': [], 'qpReward': 1},
    # Tutorial Island, converted to a quest 2025-10-22 (wiki Quests/Release_dates). No requirements, XP or QP.
    'Learning the Ropes': {'type': 'F2P', 'pre': [], 'qp': 0, 'combat': 0, 'skills': [], 'xp': [], 'qpReward': 0},
}
# Pair lamps: the wiki gives the same amount to BOTH skills of one pair (Daero: Att+Def or Str+HP). Collapsed into one lamp.
PAIR_LAMPS = {'Monkey Madness I': [['Attack', 'Defence'], ['Strength', 'Hitpoints']]}
# Diary lamps: tier -> (xp, min level in the chosen skill). Wiki-verified 2026-12-15; Karamja gives smaller lamps.
DIARY_LAMP = {'Easy': (2500, 30), 'Medium': (7500, 40), 'Hard': (15000, 50), 'Elite': (50000, 70)}
DIARY_LAMP_REGION = {'Karamja': {'Easy': (1000, 1), 'Medium': (5000, 30), 'Hard': (10000, 40), 'Elite': (50000, 70)}}
# Default max boost per skill (editable in the UI). Checked 2026-12-15 against the wiki's per-skill "Temporary skill boost/<Skill>"
# pages. Rule: the best NON-random, visible boost that needs no boss drop, no special attack and no high skill level, at the
# level where the skill has boostable quest requirements. Spicy stew (random +-5) and invisible boosts are ignored.
# Melee/Ranged potions scale with level: Strength 12 = super strength at 50, Defence 9 = super defence at 30, Ranged 6 = ranging potion at 25-37.
# Construction 2 = porcelain tea (POH); Mining/Smithing/Woodcutting 2 = mature dwarven stout / axeman's folly; Herblore 1 = greenman's ale;
# Farming 3 = garden pie; Slayer 2 = slayer's respite; Cooking 1 = fillets etc. (Chef's delight needs Cooking 44).
BOOSTS = {
    'Attack': 0, 'Strength': 0, 'Defence': 0, 'Ranged': 4, 'Prayer': 0, 'Magic': 4, 'Runecraft': 1,
    'Construction': 3, 'Hitpoints': 0, 'Agility': 5, 'Herblore': 4, 'Thieving': 1, 'Crafting': 4, 'Fletching': 4,
    'Slayer': 5, 'Hunter': 6, 'Mining': 3, 'Smithing': 4, 'Fishing': 6, 'Cooking': 1, 'Firemaking': 1,
    'Woodcutting': 3, 'Farming': 3, 'Sailing': 0,
}

BOOSTS_VERSION = '2026-12-16'  # bump when BOOSTS changes: the UI then replaces boost values saved in localStorage

warnings = []


def warn(msg):
    warnings.append(msg)


def parse_skill_set(text):
    """'combat utan Prayer/Attack (...)', 'Att/Str/Def/HP', 'any', 'Agility/Fletching' -> list of skills."""
    t = text.strip().lower()
    if t.startswith('any'):
        return list(SKILLS)
    if 'combat' in t:
        res = list(COMBAT)
        if 'utan' in t:
            rest = t.split('utan', 1)[1].split('(')[0]
            for tok in rest.split('/'):
                s = ABBR.get(tok.strip(), SKILL_BY_LOWER.get(tok.strip()))
                if s in res:
                    res.remove(s)
        return res
    res = []
    for tok in t.split('/'):
        tok = tok.strip()
        s = ABBR.get(tok, SKILL_BY_LOWER.get(tok))
        if not s:
            raise ValueError('unknown skill token %r in %r' % (tok, text))
        res.append(s)
    return res


def load_lamps():
    lamps = collections.defaultdict(list)
    for line in open(os.path.join(DATA, 'wiki_choice_rewards.txt'), encoding='utf-8'):
        line = line.rstrip('\n')
        if not line.strip() or line.startswith('#'):
            continue
        name, amount, skills, minlvl = line.split('|')[:4]
        sk = parse_skill_set(skills)
        ml = 1 if minlvl.strip() in ('-', '') else int(minlvl)
        if '+' in amount:
            counts = [(int(a), 1) for a in amount.split('+')]
        else:
            m = re.match(r'(\d+)\s*x(\d+)', amount.strip())
            counts = [(int(m.group(1)), int(m.group(2)))]
        for amt, cnt in counts:
            for _ in range(cnt):
                lamps[name].append({'amount': amt, 'skills': sk, 'minLvl': ml})
    return lamps


def pair_lamps(name, ls):
    if name not in PAIR_LAMPS:
        return ls
    return [dict(ls[0], pairs=PAIR_LAMPS[name])]  # the file lists 2 x 15k; one pair lamp gives 15k to each skill of a pair


def load_wiki():
    wiki = collections.defaultdict(list)
    for line in open(os.path.join(DATA, 'wiki_quest_skill_reqs.txt'), encoding='utf-8'):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        s, lv, q, b = line.split('|')
        wiki[q].append({'s': s, 'lvl': int(lv), 'boost': b == 'Y'})
    return wiki


def load_diary_unboostable():
    out = set()
    for line in open(os.path.join(DATA, 'wiki_diary_unboostable.txt'), encoding='utf-8'):
        if line.strip() and not line.startswith('#'):
            s, lv, region, tier = line.strip().split('|')
            out.add((region, tier, s, int(lv)))
    return out


def diary_skills(d, extra, unboostable):
    """Skill rows of one diary tier. Boostable only if neither the wiki nor QH marks the level as not boostable."""
    rt = (d['region'], d['tier'])
    lvl = {s: x['lvl'] for s, x in d['skills'].items() if s not in DIARY_DROP.get(rt, [])}
    lvl.update(dict(extra.get('skills', [])))
    return [{'s': s, 'lvl': l, 'boost': rt + (s, l) not in unboostable and rt + (s,) not in DIARY_NO_BOOST
             and bool(d['skills'].get(s, {}).get('boost', True))} for s, l in sorted(lvl.items())]


UNTRACKED = ('Balloon Transport - ', 'Knight Waves Training Grounds')  # RuneProfile does not report these: UI shows them in their own box
LENGTH_DEFAULT = {'Balloon Transport - ': 'Very Short', 'Knight Waves Training Grounds': 'Short'}  # no wiki length (balloons: no page; Knight Waves: an activity page)


def load_lengths():
    out = {}
    for line in open(os.path.join(DATA, 'wiki_quest_lengths.txt'), encoding='utf-8'):
        if line.strip() and not line.startswith('#'):
            q, l = line.strip().split('|')
            out[q] = l
    return out


def main():
    qh = json.load(open(os.path.join(DATA, 'quests_parsed.json'), encoding='utf-8'))
    diaries = json.load(open(os.path.join(DATA, 'diaries.json'), encoding='utf-8'))
    wiki = load_wiki()
    lamps = load_lamps()
    key2name = {v['key']: QUEST_MERGE.get(n, n) for n, v in qh.items()}
    key2name.update({k: v['name'] for k, v in EXTRA_MINIQUESTS.items()})

    quests = {}
    for qh_name, v in qh.items():
        name = QUEST_MERGE.get(qh_name, qh_name)
        pre = [QUEST_MERGE.get(p, p) for p, _state in v['pre']]
        pre += EXTRA_PRE.get(name, [])  # IN_PROGRESS counts as FINISHED (all gets done)
        for var in v['varb']:
            key = var[0] if not var[0].isdigit() else var[1]
            target = VARB_QUEST.get(key) or key2name.get(key)
            if target and target != name:
                pre.append(target)
            else:
                warn('unmapped varbit prereq %s on %s' % (key, name))
        if wiki.get(name):
            skills = wiki[name]
        elif name in QH_FALLBACK_NONE:
            skills = []
        else:
            skills = [{'s': s, 'lvl': l, 'boost': bool(b)} for s, l, b in v['skills_qh']]
            if skills and not name.startswith('Balloon Transport - '):  # no wiki page; QH Firemaking 30/40/50/60 is right
                warn('no wiki skill reqs for %s, using Quest Helper: %s' % (name, [(x['s'], x['lvl']) for x in skills]))
        # QH vs wiki diff, informational
        if wiki.get(name):
            a = {(s, l) for s, l, _ in v['skills_qh']}
            w = {(x['s'], x['lvl']) for x in wiki[name]}
            if a != w and v['type'] != 'MINIQUEST' and name not in RESOLVED:
                warn('QH vs wiki differ for %s: QH-only %s, wiki-only %s' % (name, sorted(a - w), sorted(w - a)))
        if v['or'] and name not in RESOLVED:
            warn('OR requirement dropped on %s (check manually)' % name)
        if name in quests:  # merged variant: only the prereqs can differ
            quests[name]['pre'] = sorted(set(quests[name]['pre']) | set(pre))
            continue
        quests[name] = {
            'type': v['type'], 'pre': sorted(set(pre)), 'qp': v['qp'], 'combat': v['combat'], 'skills': skills,
            'xp': XP_OVERRIDE.get(name, [[s, x] for s, x in v['xp']]) + EXTRA_XP.get(name, []), 'lamps': pair_lamps(name, lamps.get(name, [])),
            'qpReward': v['qpReward'],
        }
    for key, e in EXTRA_MINIQUESTS.items():
        quests[e['name']] = {'type': 'MINIQUEST', 'pre': e['pre'], 'qp': 0, 'combat': 0, 'skills': [],
                             'xp': e.get('xp', []), 'lamps': [], 'qpReward': 0}

    for name, e in EXTRA_QUESTS.items():
        if name in quests:
            warn('EXTRA_QUESTS entry already in QH data: %s' % name)
            continue
        quests[name] = dict(e, lamps=lamps.get(name, []))

    lengths = load_lengths()
    for n, q in quests.items():
        l = lengths.get(n) or next((v for k, v in LENGTH_DEFAULT.items() if n.startswith(k)), None)
        if l:
            q['length'] = l
        else:
            warn('no quest length for %s' % n)
        if n.startswith(UNTRACKED):
            q['untracked'] = True

    for n in lamps:
        if n not in quests:
            warn('lamp entry without quest: %s' % n)
    for n, q in quests.items():
        for p in q['pre']:
            if p not in quests:
                warn('unknown prereq %s on %s' % (p, n))
        for s, _ in q['xp']:
            if s not in SKILLS:
                warn('unknown skill %s in xp of %s' % (s, n))

    # cycle check
    state = {}

    def visit(n, path):
        if state.get(n) == 2:
            return
        if state.get(n) == 1:
            warn('prereq cycle: %s' % ' > '.join(path + [n]))
            return
        state[n] = 1
        for p in quests[n]['pre']:
            if p in quests:
                visit(p, path + [n])
        state[n] = 2

    for n in quests:
        visit(n, [])

    out_diaries = []
    unboostable = load_diary_unboostable()
    for d in diaries:
        xp, minlvl = DIARY_LAMP_REGION.get(d['region'], DIARY_LAMP)[d['tier']]
        extra = DIARY_EXTRA.get((d['region'], d['tier']), {})
        qs = {key2name.get(k, k) for k in d['quests']} | set(extra.get('quests', []))
        if extra.get('all_quests'):
            qs |= {n for n, q in quests.items() if q['type'] != 'MINIQUEST'}
        qs = sorted(qs)
        for q in qs:
            if q not in quests:
                warn('unknown diary quest %s in %s %s' % (q, d['region'], d['tier']))
        out_diaries.append({
            'region': d['region'], 'tier': d['tier'], 'combat': d['combat'], 'qp': d['qp'], 'quests': qs,
            'skills': diary_skills(d, extra, unboostable),
            'lamp': {'amount': xp, 'skills': list(SKILLS), 'minLvl': minlvl},
        })

    boosts = {s: BOOSTS.get(s, 0) for s in SKILLS}
    bundle = {'skills': SKILLS, 'combatSkills': COMBAT, 'quests': quests, 'diaries': out_diaries, 'boosts': boosts, 'boostsVersion': BOOSTS_VERSION,
              'warnings': warnings}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    js = ('// Generated by scripts/build_web_data.py - do not edit by hand.\n'
          'var DATA = %s;\n'
          "if (typeof module !== 'undefined') module.exports = DATA; else window.DATA = DATA;\n"
          % json.dumps(bundle, ensure_ascii=False, separators=(',', ':')))
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write(js)

    nl = sum(len(q['lamps']) for q in quests.values())
    types = collections.Counter(q['type'] for q in quests.values())
    print('quests: %d %s | quest lamps: %d | diaries: %d (%d regions) | out: %d bytes' % (
        len(quests), dict(types), nl, len(out_diaries), len({d['region'] for d in out_diaries}), len(js)))
    print('boosts set for %d/%d skills' % (sum(1 for v in boosts.values() if v), len(SKILLS)))
    print('%d warnings:' % len(warnings))
    for w in warnings:
        print('  -', w)
    return 0


if __name__ == '__main__':
    sys.exit(main())
