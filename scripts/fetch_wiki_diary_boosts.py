"""Regenerate data/wiki_diary_unboostable.txt (format `Skill|Level|Region|Tier`): diary levels the wiki marks as NOT boostable.

The wiki diary pages say "Unless stated otherwise, temporary skill boosts can be used", so only the exceptions are listed.
Two sources per page, united: the overview ({{DiarySkillStats}} `<Skill>Notes = {{boostable|n}}`) and the task tables
({{SCP|Skill|lvl}}{{Boostable|n}}). The overview also holds levels inherited from quests; those simply match no diary level.
Run: python scripts/fetch_wiki_diary_boosts.py   (needs network; then rerun build_web_data.py)
"""
import json, os, re, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
API = 'https://oldschool.runescape.wiki/api.php?'
UA = {'User-Agent': 'osrs-quest-optimizer-local/1.0'}
TIERS = ('Easy', 'Medium', 'Hard', 'Elite')
NO = r'\{\{[Bb]oostable\|\s*n'


def page(region):
    q = dict(action='parse', page=region + ' Diary', prop='wikitext', format='json', formatversion='2', redirects='1')
    d = json.load(urllib.request.urlopen(urllib.request.Request(API + urllib.parse.urlencode(q), headers=UA)))
    if 'parse' not in d:
        raise SystemExit('no wiki page for %s Diary' % region)
    return d['parse']['wikitext']


def rows(region, text):
    split = text.index('==Easy==')
    if not re.search(r'Unless stated otherwise, \[\[temporary skill boost\]\]s can be used', text[:split]):
        raise SystemExit('%s: the "boostable unless stated otherwise" rule is gone, check the page' % region)
    out = set()
    for tier in TIERS:
        tab = re.search(r'\n%s\s*=(.*?)(?=\n\|-\|)' % tier, text[:split], re.S)
        body = re.search(r'^==%s==\s*$(.*?)(?=^==[^=]|\Z)' % tier, text[split:], re.S | re.M)
        if not tab or not body:
            raise SystemExit('%s %s: section not found' % (region, tier))
        lvl = dict(re.findall(r'\|\s*([A-Z][a-z]+)\s*=\s*(\d+)', tab.group(1)))
        for s in re.findall(r'\|\s*([A-Z][a-z]+)Notes\s*=\s*' + NO, tab.group(1)):
            out.add((s, int(lvl[s]), region, tier))
        for s, l in re.findall(r'\{\{SCP\|([A-Z][a-z]+)\|(\d+)[^}]*\}\}\s*' + NO, body.group(1)):
            out.add((s, int(l), region, tier))
    return out


def main():
    regions = sorted({d['region'] for d in json.load(open(os.path.join(DATA, 'diaries.json'), encoding='utf-8'))})
    out = set()
    for r in regions:
        out |= rows(r, page(r))
        time.sleep(1)
    path = os.path.join(DATA, 'wiki_diary_unboostable.txt')
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        for s, l, r, t in sorted(out, key=lambda x: (x[2], TIERS.index(x[3]), x[0], x[1])):
            fh.write('%s|%d|%s|%s\n' % (s, l, r, t))
    print('wrote', len(out), 'rows to', path)


if __name__ == '__main__':
    main()
