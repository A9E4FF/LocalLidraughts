import sys
def rc(i): r=i//5; return r,2*(i%5)+(1 if r%2==0 else 0)
CENTRE={22,23,24,27,28,29}
import subprocess
rows=[l.rstrip().split('|') for l in open(sys.argv[1]) if l.count('|')==4]
KEYS=['to the centre','to the edge','from the back row','leaves the centre','to the left half','king move','past the middle','offers or threatens a capture by the opponent']
S=set(range(1,51)); pos={rc(i):i+1 for i in range(50)}
def after_capture(h,f,t): # can the opponent capture after this quiet move
    b=[None]+list(h[1:]); me='w' if h[0]=='W' else 'b'; b[t]=b[f]; b[f]='e'
    for s in S:
        c=b[s]
        if c=='e' or c.lower()==me: continue
        r,k=rc(s-1)
        for dr,dk in((1,1),(1,-1),(-1,1),(-1,-1),(0,2),(0,-2),(2,0),(-2,0)):
            i=1; king=c.isupper(); 
            while king and b[pos.get((r+dr*i,k+dk*i),0)]=='e' and (r+dr*i,k+dk*i) in pos: i+=1
            a,l=pos.get((r+dr*i,k+dk*i)),pos.get((r+dr*(i+1),k+dk*(i+1)))
            if a and l and b[a]!='e' and b[a].lower()==me and b[l]=='e': return True
    return False
def f(h,m):
    a,b=map(int,m.split('-')); k=h[a].isupper(); off=after_capture(h,a,b)
    if h[0]=='B': a,b=51-a,51-b
    return [b in CENTRE and not k, rc(b-1)[1] in(0,9) and not k, a>45 and not k, a in CENTRE and not k, rc(b-1)[1]<5,k,not k and b<=25,off]
n=len(rows); A=[0]*8;B=[0]*8;L=[0.]*8;d=[[0,0] for _ in KEYS]; same=0
for ply,h,x,y,al in rows:
    fx,fy=f(h,x),f(h,y); al=al.split(); fa=[f(h,m) for m in al]; same+=x==y
    for i in range(8):
        A[i]+=fx[i];B[i]+=fy[i];L[i]+=sum(q[i] for q in fa)/len(al)
        if fx[i]!=fy[i]: d[i][fy[i]]+=1
print(n,'positions, same move in %.1f%%'%(100*same/n))
for i,k in enumerate(KEYS):
    a,b=d[i]; z=(a-b)/max(1,(a+b))**.5
    print(f'{k:46} A {100*A[i]/n:5.1f}%  B {100*B[i]/n:5.1f}%  all moves {100*L[i]/n:5.1f}%  z {z:+.1f}')
