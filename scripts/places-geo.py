import csv,re,json,io,zipfile,collections,sys
from concurrent.futures import ProcessPoolExecutor
Z='biz.zip'
SIDO={'서울':'서울특별시','부산':'부산광역시','대구':'대구광역시','인천':'인천광역시','대전':'대전광역시','울산':'울산광역시','세종':'세종특별자치시','경기':'경기도','충북':'충청북도','충남':'충청남도','경북':'경상북도','경남':'경상남도','제주':'제주특별자치도','제주도':'제주특별자치도','광주':'전남광주','전남':'전남광주','전북':'전북','강원':'강원','광주광역시':'전남광주','전라남도':'전남광주','전남광주통합특별시':'전남광주','전라북도':'전북','전북특별자치도':'전북','강원도':'강원','강원특별자치도':'강원'}
def key(a):
    a=re.sub(r'\(.*?\)|,.*','',a).strip(); m=re.match(r'^(\S+)\s+(.*?)(\S+(?:로|길|대로))\s*(지하)?\s*(\d+)(?:-(\d+))?',a)
    if not m: return None
    s=SIDO.get(m[1],m[1]); g=m[2].split(); g=' '.join(x for x in g if re.search(r'(시|군|구)$',x))
    return f"{s}|{g}|{m[3]}|{m[5]}-{m[6] or 0}"
def load():
    r=list(csv.reader(open('g_15172358.csv',encoding='utf-8-sig'))); return [dict(zip(r[0],x)) for x in r[1:]]
def work(name):
    keys={key(x['주소']) for x in load()}; out={}; roads={}
    want={k.rsplit('|',1)[0] for k in keys if k}
    with zipfile.ZipFile(Z) as z, z.open(name) as f:
        rd=csv.reader(io.TextIOWrapper(f,encoding='utf-8-sig')); h=next(rd); i=h.index('도로명주소'); lo=h.index('경도'); la=h.index('위도'); nm=h.index('상호명')
        for x in rd:
            k=key(x[i])
            if not k: continue
            if k in keys: out.setdefault(k,[]).append((x[nm],x[la],x[lo]))
            rr,no=k.rsplit('|',1)
            if rr in want: roads.setdefault(rr,{})[int(no.split('-')[0])]=(x[la],x[lo])
    return out,roads
if __name__=='__main__':
    z=zipfile.ZipFile(Z); names=[n for n in z.namelist() if n.lower().endswith('.csv')]; print([ (n.encode('cp437','ignore').decode('cp949','ignore')[-40:],z.getinfo(n).file_size>>20) for n in names])
    m={};roads=collections.defaultdict(dict)
    with ProcessPoolExecutor(5) as ex:
        for o,r in ex.map(work,names):
            m.update(o)
            for k,v in r.items(): roads[k].update(v)
    D=load(); ex_=near=0; res=[]
    for x in D:
        k=key(x['주소']); g=None
        if k in m:
            c=m[k]; s=re.sub(r'\s','',x['업소명']); hit=next((q for q in c if re.sub(r'\s','',q[0])==s),c[0]); g=(hit[1],hit[2],'exact',re.sub(r'\s','',hit[0])==s or s in re.sub(r'\s','',hit[0])); ex_+=1
        elif k:
            rr,no=k.rsplit('|',1); no=int(no.split('-')[0]); c=roads.get(rr)
            if c:
                b=min(c,key=lambda q:abs(q-no))
                if abs(b-no)<=20: g=(*c[b],'near'); near+=1
        res.append(g)
    print(len(D),'exact',ex_,'near',near,'none',len(D)-ex_-near); print([x['주소'] for x,g in zip(D,res) if not g][:15])
    json.dump(res,open('geo.json','w'))
