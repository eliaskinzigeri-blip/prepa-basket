import json,re,math,cv2,numpy as np,pandas as pd,os,glob
from geom import plaque
c=json.load(open(glob.glob('nv/**/_annotations.coco.json',recursive=True)[0])); cat={x['id']:x['name'] for x in c['categories']}; print(sorted(set(cat.values())))
im={x['id']:x for x in c['images']}; m=pd.read_csv('nv/nutritionverse_dish_metadata3.csv').set_index('dish_id'); base='nv/nutritionverse-manual/nutritionverse-manual/images/'
R={}
for a in c['annotations']:
    n=cat[a['category_id']]
    if n not in('red-apple','red-yellow-apple','asian-pear','plain-toast','nature-valley-granola-bar'): continue
    f=im[a['image_id']]['file_name']; d=int(re.search(r'dish_(\d+)',f)[1])
    if d not in m.index: continue
    its=[(m.loc[d].get(f'food_item_type_{i}'),m.loc[d].get(f'food_weight_g_{i}')) for i in range(1,8)]
    w=[x[1] for x in its if x[0]==n]
    if len(w)!=1: continue
    R.setdefault(n,[]).append((f,a['bbox'],w[0],d,im[a['image_id']]['width']))
for n,l in R.items():
    q=[]
    for f,b,w,d,W in l[:40]:
        img=cv2.imread(base+f)
        if img is None: continue
        s=1000/max(img.shape); img=cv2.resize(img,None,fx=s,fy=s); r=plaque(img)
        if not r or r[0]<.96: continue
        q.append((max(r[1][1])/ (min(b[2],b[3])*s),w,d))
    if q: 
        q=np.array(q); 
        if 'apple' in n or 'pear' in n: dia=(6*q[:,1]/(math.pi*.83))**(1/3); print(n,len(q),'D estimé',np.median(q[:,0]*dia).round(1),np.percentile(q[:,0]*dia,[25,75]).round(1))
        else: print(n,len(q),'rapport',np.median(q[:,0]).round(2))
