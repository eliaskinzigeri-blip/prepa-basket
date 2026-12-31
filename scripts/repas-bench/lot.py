# 30 repas de test tirés au sort par tranches de calories, tous différents ; assiette entière visible.
import json,random,cv2,pandas as pd,glob,os
from geom import plaque
m=pd.read_csv('nv/nutritionverse_dish_metadata3.csv').set_index('dish_id'); ch={int(k):v for k,v in json.load(open('choix.json')).items()}
from PIL import Image,ImageOps
ok=[]
for d,p in ch.items():
    f=f'img/{d}.jpg'
    if not os.path.exists(f):
        im=ImageOps.exif_transpose(Image.open(p)).convert('RGB'); im.thumbnail((1280,1280)); im.save(f,quality=88)
    i=cv2.imread(f); r=plaque(i)
    if not r or r[0]<.96: continue
    (x,y),(a,b),_=r[1]; g=max(a,b)/2; 
    if x-g*.93<0 or x+g*.93>i.shape[1]: continue
    ok.append(d)
sig=lambda d:tuple(sorted(str(m.loc[d][f'food_item_type_{k}']) for k in range(1,8) if isinstance(m.loc[d].get(f'food_item_type_{k}'),str)))
ok.sort(key=lambda d:m.total_calories[d]); random.seed(2026); test=[]; vus=set(); n=len(ok)
for k in range(30):
    t=ok[k*n//30:(k+1)*n//30]; random.shuffle(t); d=next((d for d in t if sig(d) not in vus),t[0]); vus.add(sig(d)); test.append(d)
json.dump(dict(test=test,reglage=[d for d in ok if d not in test and sig(d) not in vus]),open('lot.json','w'))
print(len(ok),'utilisables ; test',len(test),'réglage',len([d for d in ok if d not in test and sig(d) not in vus])); print(m.loc[test].total_calories.describe().round(0).to_dict())
