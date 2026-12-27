import sys
# saved games -> PDN for the app
def pdn(line,i,site):
    a,b,r,h,mv=line.rstrip('\n').split('|'); nm={'A':'Fryske','B':'Scan 3.1'}
    sq=lambda c:','.join(('K' if x.isupper() else '')+str(j+1) for j,x in enumerate(h[1:]) if x.lower()==c)
    res={'2':'1-0','1':'1/2-1/2','0':'0-1'}[r]; ms=[]
    for m in mv.split():
        p=m.split('x'); ms.append(p[0]+'x'+p[1] if len(p)>1 else m)
    out=[];n=1;w=h[0]=='W'
    for m in ms:
        out.append((f'{n}. ' if w else (f'{n}... ' if not out else ''))+m)
        if not w: n+=1
        w=not w
    return f'[Event "{site}"]\n[Round "{i}"]\n[White "{nm[a]}"]\n[Black "{nm[b]}"]\n[Result "{res}"]\n[GameType "40"]\n[Variant "Frisian"]\n[SetUp "1"]\n[FEN "{h[0]}:W{sq("w")}:B{sq("b")}"]\n\n'+' '.join(out)+f' {res}\n'
if __name__=='__main__':
    print('\n'.join(pdn(l,i+1,sys.argv[2]) for i,l in enumerate(open(sys.argv[1]))))
