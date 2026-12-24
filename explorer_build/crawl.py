#!/usr/bin/env python3
"""Resumable crawler: Brazilian draughts games from lidraughts -> ndjson (deduped by id).
usage: crawl.py OUTDIR [MAX_USERS] [TIME_BUDGET_SECONDS]"""
import sys, os, re, json, time, urllib.request, urllib.error
out = sys.argv[1]; max_users = int(sys.argv[2]) if len(sys.argv) > 2 else 400
budget = int(sys.argv[3]) if len(sys.argv) > 3 else 500
os.makedirs(out, exist_ok=True)
GAMES = os.path.join(out, 'games.ndjson'); STATE = os.path.join(out, 'state.json')
UA = {'User-Agent': 'draughts-desktop-personal-crawler'}
def get(url, accept=None):
    h = dict(UA); 
    if accept: h['Accept'] = accept
    for attempt in range(5):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=6)
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(65); continue
            if e.code == 404: return None
            time.sleep(5)
        except Exception: time.sleep(5)
    return None
st = {'done': [], 'queue': []}
if os.path.exists(STATE): st = json.load(open(STATE))
seen = set()
if os.path.exists(GAMES):
    for l in open(GAMES):
        try: seen.add(json.loads(l)['id'])
        except Exception: pass
if not st['queue'] and not st['done']:
    r = get('https://lidraughts.org/player/top/200/brazilian')
    html = r.read().decode()
    users = []
    for u in re.findall(r'href="/@/([^"/?]+)"', html):
        if u.lower() not in users: users.append(u.lower())
    st['queue'] = users
done = set(st['done']); queued = set(st['queue']) | done
t0 = time.time(); f = open(GAMES, 'a')
def save(): json.dump({'done': sorted(done), 'queue': st['queue']}, open(STATE, 'w'))
while st['queue'] and len(done) < max_users and time.time() - t0 < budget:
    u = st['queue'].pop(0)
    r = get(f'https://lidraughts.org/api/games/user/{u}?perfType=brazilian&moves=true&tags=true&finished=true', 'application/x-ndjson')
    n = 0
    if r:
        it = iter(r)
        while True:
            try: line = next(it)
            except Exception: break   # StopIteration or idle >6s: server keeps stream open at the end
            try: g = json.loads(line)
            except Exception: continue
            if g.get('variant') != 'brazilian': continue
            for c in ('white', 'black'):
                nm = g.get('players', {}).get(c, {}).get('user', {}).get('id')
                if nm and nm not in queued: queued.add(nm); st['queue'].append(nm)
            if g['id'] in seen: continue
            seen.add(g['id']); f.write(json.dumps(g, separators=(',', ':')) + '\n'); n += 1
        f.flush()
    done.add(u); save()
    print(f'{u}: +{n} (total {len(seen)}, users {len(done)}, queue {len(st["queue"])})', flush=True)
    time.sleep(1)
print('games', len(seen), 'users done', len(done), 'queue left', len(st['queue']))
