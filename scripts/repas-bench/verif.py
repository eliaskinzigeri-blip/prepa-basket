import sys,glob,json,os,numpy as np,cv2; sys.path.insert(0,'modele'); import model; from PIL import Image
from geom import plaque
P=model.load('modele',device='cpu'); lab={}
for l in open('cafe1.csv'):
    x=l.split(','); 
    try: lab[x[0]]=(float(x[1]),float(x[2]))
    except: pass
E=[];T=[]
for p in glob.glob('n5/*.png'):
    d=os.path.basename(p)[:-4]
    if d not in lab: continue
    r=P.predict(Image.open(p).convert('RGB')); E.append(r['totals']['kcal']-lab[d][0]); T.append(lab[d][0])
print('Nutrition5k test',len(T),'erreur %.0f%% biais %.0f%%'%(100*np.abs(E).sum()/sum(T),100*sum(E)/sum(T)), 'moyenne kcal',np.mean(T))
# recadrage : l'assiette occupe la même part de l'image que dans Nutrition5k
import pandas as pd; m=pd.read_csv('nv/nutritionverse_dish_metadata3.csv').set_index('dish_id'); L=json.load(open('lot.json')); out={}
for d in L['test']:
    im=cv2.imread(f'img/{d}.jpg'); (x,y),(a,b),_=plaque(im)[1]; g=max(a,b); res={}
    for f in (0.75,0.95):   # part de la largeur
        W=g/f; H=W*.75; M=cv2.warpAffine(im,np.float32([[1,0,W/2-x],[0,1,H/2-y]]),(int(W),int(H)),borderValue=(40,35,30)); r=P.predict(Image.fromarray(M[:,:,::-1])); res[f]=r
    out[d]=res
json.dump(out,open('recadre.json','w'))
for f in (0.75,0.95):
    for c in('totals','direct_estimate'):
        e=np.array([out[d][f][c]['kcal']-m.total_calories[d] for d in out]); t=np.array([m.total_calories[d] for d in out]); print('recadré',f,c,'erreur %.0f%% biais %.0f%%'%(100*np.abs(e).sum()/t.sum(),100*e.sum()/t.sum()))
d=max(L['test'],key=lambda d:m.total_calories[d]); print(d,m.loc[d].dropna().filter(like='food').to_dict(),[(i['name'],i['grams']) for i in out[d][.75]['ingredients'][:6]])
