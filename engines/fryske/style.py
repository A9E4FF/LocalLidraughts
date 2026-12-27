import sys,subprocess,math,collections
F='/home/user/w/f3'; G=sys.argv[1]
def rc(i): r=i//5; return r,2*(i%5)+(1 if r%2==0 else 0)
def view(h):  # mover's view: own men, own kings, enemy men, enemy kings as sets of 1..50, moving towards square 1
    t,b=h[0],h[1:]
    if t=='B': b=b[::-1].translate(str.maketrans('wbWB','bwBW'))
    s=lambda c:{i+1 for i,x in enumerate(b) if x==c}
    return s('w'),s('W'),s('b'),s('B')
CENTRE={22,23,24,27,28,29}
EDGE={i+1 for i in range(50) if rc(i)[1] in(0,9)}
def feats(m):
    n=len(m)or 1
    row=[9-rc(i-1)[0] for i in m]
    return {'centre men':len(m&CENTRE),'edge men':len(m&EDGE),'men on back row':len(m&set(range(46,51))),
      'mean row':sum(row)/n+1,'left-right imbalance':abs(sum(1 if rc(i-1)[1]<5 else -1 for i in m)),
      'men past the middle':sum(1 for i in m if i<=25)}
games=collections.defaultdict(list)
for l in subprocess.run([F,'trace',G],capture_output=True,text=True).stdout.splitlines():
    g,p,w,h,m,r=l.split('|'); games[int(g)].append((int(p),w,h,m,int(r)))
def ms(d):
    n=len(d); m=sum(d)/n; s=(sum((x-m)**2 for x in d)/max(1,n-1))**.5; return m,1.96*s/n**.5
val=lambda v:(len(v[0])+2*len(v[1]))-(len(v[2])+2*len(v[3]))
res=[g[0][4] for g in games.values()]
print('games',len(res),'A wins/draws/losses',res.count(2),res.count(1),res.count(0),'mean plies %.0f'%(sum(len(g) for g in games.values())/len(res)))
print('\n== equal men, no kings: A less B, average per game (margin), by pieces on the board')
for lo,hi in((31,40),(21,30),(11,20)):
    acc=collections.defaultdict(list); base=collections.defaultdict(list)
    for g in games.values():
        s={'A':collections.defaultdict(list),'B':collections.defaultdict(list)}
        for p,w,h,m,r in g:
            v=view(h); n=sum(map(len,v))
            if lo<=n<=hi and p>=10 and val(v)==0 and not v[1] and not v[3]:
                own=feats(v[0]); en=feats({51-i for i in v[2]})
                for k in own:
                    s[w][k].append(own[k]); s['B' if w=='A' else 'A'][k].append(en[k])
        for k in s['A']:
            a=sum(s['A'][k])/len(s['A'][k]); b=sum(s['B'][k])/len(s['B'][k]); acc[k].append(a-b); base[k].append((a,b))
    print(f'{lo}-{hi} pieces, {len(acc["mean row"])} games')
    for k,d in acc.items():
        m,e=ms(d); A=sum(x for x,_ in base[k])/len(d);B=sum(x for _,x in base[k])/len(d)
        print(f'  {k:22} A {A:5.2f}  B {B:5.2f}  diff {m:+.3f} +-{e:.3f}',"*" if abs(m)>e else '')
print('\n== material, kings, captures')
behind={'A':[], 'B':[]}; firstk=collections.Counter(); kres=[]; ups=collections.defaultdict(list); lastlead=[]
first_lead={'A':[], 'B':[]}
for g in games.values():
    r=g[0][4]; run={'A':0,'B':0}; got={'A':False,'B':False}; fk=None
    for p,w,h,m,_ in g:
        v=view(h); quiet='x' not in m; bal=val(v)*(1 if w=='A' else -1); 
        o='B' if w=='A' else 'A'
        if fk is None and (v[1] or v[3]): fk= w if v[1] else o
        if quiet and not v[1] and not v[3]:
            for s,b in(('A',bal),('B',-bal)):
                run[s]=run[s]+1 if b<=-1 else 0
                if run[s]>=6 and not got[s]: got[s]=True
    if fk: firstk[fk]+=1; ups[fk].append(r)
    for s in 'AB':
        if got[s]: behind[s].append(r if s=='A' else 2-r)
print('first king: ',dict(firstk),{k:'%.0f%% for A'%(50*sum(v)/len(v)) for k,v in ups.items()})
for s in 'AB': d=behind[s]; print(s,'a man or more behind for 6 quiet positions without kings in',len(d),'games; scored %.0f%%'%(50*sum(d)/max(1,len(d))), 'won',d.count(2),'drew',d.count(1),'lost',d.count(0))
dec=[len(g) for g in games.values() if g[0][4]!=1]
for r,n in((2,'A wins'),(1,'draws'),(0,'A losses')):
    d=[len(g) for g in games.values() if g[0][4]==r]; print(n,'mean length %.0f plies'%(sum(d)/max(1,len(d))))
pc=[sum(map(len,view(g[-1][2]))) for g in games.values() if g[0][4]==1]; print('pieces left at the end of a draw: %.1f'%(sum(pc)/max(1,len(pc))))
for n in(40,60,80):
    d=[sum(map(len,view(g[n][2]))) for g in games.values() if len(g)>n]; print('pieces after',n,'plies %.1f'%(sum(d)/len(d)))
