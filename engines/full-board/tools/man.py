import subprocess,random,re,statistics as st,sys
# What one man (Dameo, Turkish), shatra (Altai) or piece taken (Artamonov) more is worth: python3 tools/man.py altai PROGRAM NET STARTS
# Even positions, some with pieces taken from both sides, are searched with and without one of the opponent's.
g,prog,net,starts=sys.argv[1:5]; lo,hi={'altai':(1,63),'artamonov':(1,33)}.get(g,(1,65)); shared=g=='artamonov'
p=subprocess.Popen([prog],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
o=lambda t:(p.stdin.write(t+"\n"),p.stdin.flush())
MAN={'dameo':120,'altai':30,'turkish':130,'artamonov':220}[g] # as in the source
def go(pos,d):
    o(f'pos pos={pos}');o(f"level depth={d}");o("go think");s=None;b=None
    for l in p.stdout:
        m=re.search(r"score=(\S+)",l)
        if m:s=float(m[1])
        if l.startswith("done"):b=re.search(r"move=(\S+)",l);break
        if l.startswith("error"):break
    return s,(b and b[1])
o("hub");o("set-param name=net value="+net);o("init");random.seed(3)
# start pieces: remove k extra pieces from both sides at random to reach every phase
rows={}
for q in [l.strip() for l in open(starts)][:400]:
    k=random.choice([0,3,6,9,12,15]); t=list(q)
    if shared: # pieces belong to both sides: as many are taken by each
        s,x=''.join(t).split(':'); t=list(s); n=[int(v) for v in x.split(',')]; k-=k%2; gone=random.sample([i for i in range(lo,hi) if t[i]!='e' and i!=n[2]],min(k,s[1:].count('w')-6)//2*2)
        for i in gone: t[i]='e'
        n[0]+=len(gone)//2; n[1]+=len(gone)//2; tail=lambda d:':%d,%d,%d,0'%(n[0]+(d if t[0]=='W' else 0),n[1]+(d if t[0]=='B' else 0),n[2])
    for c in '' if shared else 'wb':
        for i in random.sample([i for i in range(lo,hi) if t[i]==c],min(k,20) if t.count(c)>k else 0): t[i]='e'
    a,_=go(''.join(t)+(tail(0) if shared else ''),6)
    if a is None or abs(a)*MAN>240: continue
    if shared:
        b,_=go(''.join(t)+tail(1),6)
        if b is not None: rows.setdefault(k,[]).append((a,b))
        continue
    c='b' if t[0]=='W' else 'w'; idx=[i for i in range(lo,hi) if t[i]==c]
    if len(idx)<2: continue
    t[random.choice(idx)]='e'
    b,_=go(''.join(t),6)
    if b is None: continue
    rows.setdefault(k,[]).append((a,b))
allw=[]
for k in sorted(rows):
    d=[max(-480/MAN,min(480/MAN,b-a)) for a,b in rows[k]]; allw+=d
    print(g,"taken away",k,"n",len(d),"median",round(st.median(d)*MAN,1),"points; quartiles",[round(x*MAN) for x in st.quantiles(d,n=4)])
print("all: median",round(st.median(allw)*MAN,1),"mean",round(st.mean(allw)*MAN,1))
