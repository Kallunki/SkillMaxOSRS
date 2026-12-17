"""Look for personal data in everything that would be published: all files git tracks or has staged.

Run before every push:  python scripts/check_private.py   (exit code 1 if something is found)
Checked: git user name/email, the OS user name, email addresses, local paths, and any extra terms (one per line) in
scratch/private_terms.txt (git-ignored; put e.g. your RuneScape name there). Author details in the git history are
reported as a warning, since they become public with the repo.
"""
import getpass
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TERMS_FILE = os.path.join(ROOT, 'scratch', 'private_terms.txt')
PATTERNS = {
    'email address': r'[\w.+-]+@[\w-]+\.[a-z]{2,}',
    'local path': r'\b[a-z]:(?:\\+|/(?!/))[\w. -]+[\\/]|file:/{3}|/(?:home|Users)/\w+',
}


def git(*args, check=True):
    return subprocess.run(['git', *args], cwd=ROOT, capture_output=True, encoding='utf-8', check=check).stdout.strip()


def extra_terms():
    if not os.path.exists(TERMS_FILE):
        return []
    with open(TERMS_FILE, encoding='utf-8') as f:
        return [line.strip() for line in f if line.strip()]


def private_terms():
    name, email = git('config', 'user.name', check=False), git('config', 'user.email', check=False)
    terms = {name, email, getpass.getuser(), *name.split(), *re.split(r'[._+-]', email.split('@')[0]), *extra_terms()}
    return sorted(t for t in terms if len(t) >= 3)


def find_leaks(text, terms):
    found = ['private term %r' % t for t in terms if t.lower() in text.lower()]
    for what, pattern in PATTERNS.items():
        found += ['%s %r' % (what, m.group(0)) for m in re.finditer(pattern, text, re.I)]
    return found


def main():
    terms, leaks = private_terms(), 0
    files = [f for f in git('ls-files', '-z').split('\0') if f]
    for name in files:
        path = os.path.join(ROOT, name)
        if not os.path.exists(path):  # deleted but not staged yet
            continue
        with open(path, encoding='utf-8', errors='replace') as f:
            for leak in find_leaks(name + '\n' + f.read(), terms):
                print('FOUND %s: %s' % (name, leak))
                leaks += 1
    print('%d files checked, %d problem(s)' % (len(files), leaks))
    authors = sorted(set(git('log', 'HEAD', '--format=%an <%ae>%n%cn <%ce>').splitlines()))
    print('WARNING: the git history publishes these authors: %s' % ', '.join(authors))
    if not extra_terms():
        print('WARNING: scratch/private_terms.txt is missing or empty, so your RuneScape name was NOT checked for.')
    return 1 if leaks else 0


if __name__ == '__main__':
    sys.exit(main())
