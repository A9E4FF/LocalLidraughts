import subprocess,random,re,statistics as st,sys
# What one man more is worth: python3 tools/man.py SIZE PROGRAM NET STARTS [COUNT]
# Even positions, some with men taken from both sides, are searched with and without one of the opponent's.
size,prog,net,starts=int(sys.argv[1]),*sys.argv[2:5]; count=int(sys.argv[5]) if len(sys.argv)>5 else 400
squares=size*size//2; men=size//2*(size//2-1)
MAN=float(re.findall(r'"frisian%d";\n.*\n.*MAN: f64 = ([\d.]+)'%size,open(__file__.replace('tools/man.py','src/board.rs')).read())[0]) # as in the program
p=subprocess.Popen([prog],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def say(t): p.stdin.write(t+"\n"); p.stdin.flush()
def go(pos,depth=8):
    say('pos pos='+pos); say(f'level depth={depth}'); say('go think'); s=None
    for l in p.stdout:
        m=re.search(r'score=(\S+)',l)
        if m: s=float(m[1])
        if l.startswith(('done','error')): break
    return s
say('hub'); say('set-param name=net value='+net); say('init'); random.seed(3); rows={}
for q in [l.split()[0] for l in open(starts)][:count]:
    t=list(q)
    share=random.choice([0,.2,.4,.6,.75]); k=round(share*men)
    for c in 'wb':
        l=[i for i in range(1,squares+1) if t[i]==c]
        for i in random.sample(l,min(k,max(0,len(l)-2))): t[i]='e'
    a=go(''.join(t))
    if a is None or abs(a)>2: continue
    c='b' if t[0]=='W' else 'w'; l=[i for i in range(1,squares+1) if t[i]==c]
    if len(l)<2: continue
    t[random.choice(l)]='e'; b=go(''.join(t))
    if b is not None: rows.setdefault(share,[]).append(max(-8,min(8,b-a))*MAN)
for k in sorted(rows): print(size,'share taken away',k,'n',len(rows[k]),'median',round(st.median(rows[k])),'quartiles',[round(x) for x in st.quantiles(rows[k],n=4)])
d=sum(rows.values(),[]); print('all: median',round(st.median(d),1),'mean',round(st.mean(d),1))
