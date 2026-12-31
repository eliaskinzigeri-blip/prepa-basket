import json,numpy as np,pandas as pd,math
m=pd.read_csv('nv/nutritionverse_dish_metadata3.csv').set_index('dish_id'); L=json.load(open('lot.json')); G={int(k):v for k,v in json.load(open('geom.json')).items()}; D=27.5
cl={}
for l in open('cl.jsonl'): x=json.loads(l); cl[x['dish']]=x
K=lambda d:m.total_calories[d]; M=lambda d:m.total_food_weight[d]
def dens(p): return p['totals']['kcal']/max(1,p['totals']['mass_g'])
def surf(d):
    g=G[d]; A=math.pi*(D/2)**2*g['frac']; return A,g['petit']/g['grand']
reg=[d for d in L['reglage'] if d in cl and G.get(d)]; test=[d for d in L['test'] if d in cl and G.get(d)]
# poids = k * surface^p * (inclinaison)^q, réglé uniquement sur les repas de réglage
X=np.array([[1,math.log(surf(d)[0]),math.log(surf(d)[1])] for d in reg]); y=np.log([M(d) for d in reg]); w=np.linalg.lstsq(X,y,rcond=None)[0]; print('réglage',len(reg),'coef',w.round(2))
masse=lambda d:float(np.exp(w@[1,math.log(surf(d)[0]),math.log(surf(d)[1])]))
# mélange avec l'estimation du modèle
X2=np.array([[1,math.log(surf(d)[0]),math.log(surf(d)[1]),math.log(max(5,cl[d]['pred']['direct_estimate']['mass_g']))] for d in reg]); w2=np.linalg.lstsq(X2,y,rcond=None)[0]; print('mixte',w2.round(2))
m2=lambda d:float(np.exp(w2@[1,math.log(surf(d)[0]),math.log(surf(d)[1]),math.log(max(5,cl[d]['pred']['direct_estimate']['mass_g']))]))
V={'CL seul (totals)':(lambda d:cl[d]['pred']['totals']['kcal'],lambda d:cl[d]['pred']['totals']['mass_g']),
'CL seul (direct)':(lambda d:cl[d]['pred']['direct_estimate']['kcal'],lambda d:cl[d]['pred']['direct_estimate']['mass_g']),
'CL + vaisselle':(lambda d:dens(cl[d]['vrai'])*masse(d),masse),'CL + vaisselle + modèle':(lambda d:dens(cl[d]['vrai'])*m2(d),m2),
'CL + VRAI poids':(lambda d:cl[d]['vrai']['totals']['kcal'],M),'densité moyenne + vaisselle':(lambda d:np.mean([K(x)/M(x) for x in reg])*masse(d),masse)}
qw={}
try:
    for l in open('qwen-test.jsonl'): x=json.loads(l); qw[(x['dish'],x['mode'])]=x
except FileNotFoundError: pass
gr=lambda x:sum(f.get('quantity') or 0 for f in x['foods'])
def res(nom,k,g,S):
    e=np.array([abs(k(d)-K(d)) for d in S]); t=np.array([K(d) for d in S]); em=np.array([abs(g(d)-M(d)) for d in S]); mt=np.array([M(d) for d in S]); b=sum(k(d) for d in S)/t.sum()-1
    print(f"{nom:32s} n{len(S):3d}  {e.mean():5.0f} kcal  global {100*e.sum()/t.sum():4.0f}%  médiane/repas {100*np.median(e/t):4.0f}%  biais {100*b:+4.0f}%  poids {100*em.sum()/mt.sum():4.0f}%")
for titre,S in (('RÉGLAGE',reg),('TEST',test)):
    print('==',titre)
    for n,(k,g) in V.items(): res(n,k,g,S)
rc={int(k):v for k,v in json.load(open('recadre.json')).items()}
S=[d for d in test if (d,'seul') in qw and (d,'vaisselle') in qw]
def qd(d,md): x=qw[(d,md)]; return x['total']['calories']/max(1,gr(x))
geo=lambda a:float(np.sqrt(a[0]*a[1]))
R={}
def add(n,k,g): res(n,k,g,S); R[n]=[(k(d)-K(d),K(d)) for d in S]
print('== TEST complet')
for md in ('seul','vaisselle'): add('Qwen '+md,lambda d:qw[(d,md)]['total']['calories'],lambda d:gr(qw[(d,md)]))
for md in ('seul','vaisselle'):
    add('Qwen '+md+' × poids surface',lambda d:qd(d,md)*masse(d),masse)
    add('Qwen '+md+' ~ moyenne géom.',lambda d:qd(d,md)*geo((masse(d),gr(qw[(d,md)]))),lambda d:geo((masse(d),gr(qw[(d,md)]))))
    add('Qwen '+md+' × VRAI poids',lambda d:qd(d,md)*M(d),M)
add('CL seul (photo entière)',*V['CL seul (totals)']); add('CL seul recadré',lambda d:rc[d]['0.95']['totals']['kcal'],lambda d:rc[d]['0.95']['totals']['mass_g'])
add('CL recadré + vaisselle',lambda d:dens(rc[d]['0.95'])*masse(d),masse); add('CL + VRAI poids',lambda d:cl[d]['vrai']['totals']['kcal'],M)
rng=np.random.default_rng(0)
def ic(n):
    a=np.array(R[n]); q=[np.abs(a[j,0]).sum()/a[j,1].sum() for j in (rng.integers(0,len(a),len(a)) for _ in range(4000))]; return np.percentile(q,[2.5,97.5])*100
print('marges 95 %'); [print('  %-32s %3.0f à %3.0f %%'%(n,*ic(n))) for n in R]
print('temps Qwen',np.median([x['ms'] for x in qw.values()])/1000,'s')
