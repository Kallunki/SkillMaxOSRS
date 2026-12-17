"""Regenerate data/wiki_quest_lengths.txt (format `Quest|Length`, Length = Very Short/Short/Medium/Long/Very Long).
Source: each quest page's infobox `length` field. Run: python scripts/fetch_wiki_lengths.py (needs network; then rerun build_web_data.py)
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_wiki_reqs as w

# Quest Helper variants without their own wiki page -> page that holds the length.
ALIAS = {'Shield of Arrav - Phoenix Gang': 'Shield of Arrav', 'Shield of Arrav - Black Arm Gang': 'Shield of Arrav'}

# Quests the build adds outside quests_parsed.json (EXTRA_QUESTS / EXTRA_MINIQUESTS / QUEST_MERGE targets in build_web_data.py).
EXTRA = ['Shield of Arrav', "Mudfoot's Big Adventure", 'Learning the Ropes']


def main():
    names = sorted(json.load(open(os.path.join(w.DATA, 'quests_parsed.json'), encoding='utf-8')))
    pages = w.quest_pages([n for n in names if n not in ALIAS] + sorted(set(ALIAS.values()) | set(EXTRA)))
    rows = {}
    for n in names + EXTRA:
        c = pages.get(ALIAS.get(n, n))
        m = re.search(r'\|\s*length\s*=\s*([^\n|]*)', c or '')
        if m and m.group(1).strip():
            rows[n] = m.group(1).strip()
        else:
            print('no length for', n)
    with open(os.path.join(w.DATA, 'wiki_quest_lengths.txt'), 'w', encoding='utf-8', newline='\n') as fh:
        for n, l in sorted(rows.items()):
            fh.write('%s|%s\n' % (n, l))
    print('wrote', len(rows), 'rows')


if __name__ == '__main__':
    main()
