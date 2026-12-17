"""Regenerate data/wiki_quest_skill_reqs.txt (format `Skill|Level|Quest|B`, B = Y boostable, N not, - unmarked).

Merges two wiki sources (the overview table alone is incomplete, e.g. In Aid of the Myreque Agility 25 is missing):
  1. the table page "Quests/Requirements by skill" (old name: Quests/Skill requirements)
  2. each quest's own infobox `requirements` (SCP + {{Boostable|..}} flags)
Boost flag: if the sources disagree Y vs N -> N (safe); if one is unmarked, the other wins.
Run: python scripts/fetch_wiki_reqs.py   (needs network; then rerun build_web_data.py)
"""
import json, os, re, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
API = 'https://oldschool.runescape.wiki/api.php?'
UA = {'User-Agent': 'osrs-quest-optimizer-local/1.0'}
SKIP_SKILLS = ('Combat', 'Quest', 'Quest points')
# Wiki rows that are an OR-alternative / optional, not a plain skill requirement.
EXCLUDE = {('Attack', 'While Guthix Sleeps'), ('Strength', 'While Guthix Sleeps'),
           ('Slayer', 'Desert Treasure I'),         # "or the gas mask from Plague City": modelled as a Plague City prereq
           ('Defence', 'Rag and Bone Man II')}      # "though not necessary" (mirror shield only)
# Quest name here -> wiki page title, when it is not the same.
TITLE = {'Vale Totems': 'Vale Totems (miniquest)', 'The Fractured Archive': 'The Fractured Archive (miniquest)'}
# Quest Helper splits that are not separate wiki pages.
NO_PAGE = ('Balloon Transport - ', 'Shield of Arrav - ')


def api(**params):
    params.update(format='json', formatversion='2', redirects='1')
    req = urllib.request.Request(API + urllib.parse.urlencode(params), headers=UA)
    return json.load(urllib.request.urlopen(req))


def table_rows():
    text = api(action='parse', page='Quests/Requirements by skill', prop='wikitext')['parse']['wikitext']
    body = text[text.find('==={{plinkp|Agility'):text.find('==Trivia==')]
    secs = re.split(r'^==={{plinkp\|([^|}]+)\|[^}]*}}[^=]*===\s*$', body, flags=re.M)
    flag = {'Yes': 'Y', 'No': 'N', '': '-'}
    out = {}
    for i in range(1, len(secs), 2):
        for m in re.finditer(r'^\|\[\[([^\]]+)\]\]\s*\|\|\s*(.*)$', secs[i + 1], re.M):
            name = m.group(1).split('|')[-1]
            rest = m.group(2)
            tail = re.sub(r'\{\{SCP[^}]*\}\}', '', rest).strip(' |')
            for s, lvl in re.findall(r'\{\{SCP\|([^|}]+)\|(\d+)', rest):
                if s not in SKIP_SKILLS:
                    out[(s, name)] = (int(lvl), flag.get(tail, '-'))
    return out


def quest_pages(names):
    titles = {n: TITLE.get(n, re.sub(r' - ', '/', n, count=1) if n.startswith('Recipe for Disaster - ') else n)
              for n in names if not n.startswith(NO_PAGE)}
    items, pages = list(titles.items()), {}
    for i in range(0, len(items), 40):
        chunk = items[i:i + 40]
        d = api(action='query', prop='revisions', rvprop='content', rvslots='main',
                titles='|'.join(t for _, t in chunk))['query']
        move = {r['from']: r['to'] for r in d.get('normalized', [])}
        move.update({r['from']: r['to'] for r in d.get('redirects', [])})
        got = {p['title']: p for p in d['pages']}
        for n, t in chunk:
            p = got.get(move.get(move.get(t, t), move.get(t, t)))
            if p and 'revisions' in p:
                pages[n] = p['revisions'][0]['slots']['main']['content']
            else:
                print('no page for', n)
        time.sleep(1)
    return pages


def infobox_rows(pages):
    out = {}
    for n, c in pages.items():
        m = re.search(r'\|\s*requirements\s*=(.*?)(?=\n\|\s*(items|kills|recommended|ironman|equipment|leagueRegion)\s*=|\n\}\})', c, re.S)
        for line in (m.group(1).split('\n') if m else []):
            s = re.search(r'\{\{SCP\|([A-Za-z ]+)\|(\d+)(?=[|}])', line)  # (?=..) skips "1,000" XP amounts
            if not s or s.group(1) in SKIP_SKILLS:
                continue
            f = re.search(r'\{\{Boostable\|\s*(yes|no)', line, re.I)
            out[(s.group(1), n)] = (int(s.group(2)), {'yes': 'Y', 'no': 'N'}[f.group(1).lower()] if f else '-')
    return out


def main():
    names = sorted(json.load(open(os.path.join(DATA, 'quests_parsed.json'), encoding='utf-8')))
    tab, info = table_rows(), infobox_rows(quest_pages(names))
    final = {}
    for k in set(tab) | set(info):
        if k in EXCLUDE:
            continue
        t, i = tab.get(k), info.get(k)
        if t and i:
            if t[0] != i[0]:
                print('LEVEL DIFF', k, 'table', t[0], 'infobox', i[0])
            f = t[1] if t[1] == i[1] else i[1] if t[1] == '-' else t[1] if i[1] == '-' else 'N'
            if {t[1], i[1]} == {'Y', 'N'}:
                print('boost flag conflict -> N:', k)
            final[k] = (t[0], f)
        else:
            final[k] = t or i
            print('only in', 'table' if t else 'infobox', k, final[k])
    path = os.path.join(DATA, 'wiki_quest_skill_reqs.txt')
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        for (s, q), (lvl, f) in sorted(final.items(), key=lambda x: (x[0][0], x[1][0], x[0][1])):
            fh.write('%s|%d|%s|%s\n' % (s, lvl, q, f))
    print('wrote', len(final), 'rows to', path)


if __name__ == '__main__':
    main()
