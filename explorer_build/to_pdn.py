#!/usr/bin/env python3
"""ndjson (lidraughts export) -> numeric-square PDN. usage: to_pdn.py games.ndjson out.pdn"""
import sys, json, datetime
STD = 'W:W21,22,23,24,25,26,27,28,29,30,31,32:B1,2,3,4,5,6,7,8,9,10,11,12'
n = c = 0
def join(mv):
    """The export lists every jump of a multiple capture as a move of its own (10x19 19x28). A piece that has just
    captured stands on that square, so a capture starting there is always the same move going on: 10x19x28."""
    out = []
    for m in mv:
        if out and 'x' in m and 'x' in out[-1] and out[-1].rsplit('x', 1)[1] == m.split('x', 1)[0]: out[-1] += 'x' + m.split('x', 1)[1]
        else: out.append(m)
    return out
with open(sys.argv[1]) as f, open(sys.argv[2], 'w') as o:
    for l in f:
        try: g = json.loads(l)
        except Exception: continue
        mv = join(g.get('moves', '').split())
        if not mv: continue
        P = g['players']; nm = lambda s: P[s].get('user', {}).get('name', '?')
        res = {'white': '2-0', 'black': '0-2'}.get(g.get('winner'), '1-1' if g.get('status') in ('draw', 'stalemate') else '*')
        d = datetime.datetime.utcfromtimestamp(g['createdAt'] / 1000)
        fen = g.get('initialFen')
        tags = [('Event', 'lidraughts Brazilian'), ('Site', 'https://lidraughts.org/' + g['id']), ('Date', d.strftime('%Y.%m.%d')),
                ('White', nm('white')), ('Black', nm('black')), ('Result', res), ('GameType', '26'),
                ('WhiteElo', P['white'].get('rating', '')), ('BlackElo', P['black'].get('rating', ''))]
        if fen and fen != STD:
            tags.append(('FEN', fen)); tags.append(('SetUp', '1')); c += 1
        o.write(''.join('[%s "%s"]\n' % t for t in tags) + '\n')
        black_first = bool(fen) and fen.startswith('B')
        out = []; i = 0
        for k, m in enumerate(mv):
            if (k % 2 == 0) != black_first: out.append('%d.' % (i + 1)); i += 1
            elif k == 0: out.append('%d...' % 1); i += 1
            out.append(m)
        o.write(' '.join(out) + ' ' + res + '\n\n'); n += 1
print(n, 'games,', c, 'with custom start FEN')
