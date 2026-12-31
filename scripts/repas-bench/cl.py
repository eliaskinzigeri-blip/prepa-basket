import sys,glob,re,json,time,random,os
sys.path.insert(0,'modele'); import model,torch
from PIL import Image,ImageOps
import pandas as pd
torch.set_num_threads(4)
m=pd.read_csv('nv/nutritionverse_dish_metadata3.csv').set_index('dish_id')
par={}
for p in sorted(glob.glob('nv/nutritionverse-manual/nutritionverse-manual/images/*.jpg')): par.setdefault(int(re.search(r'dish_(\d+)',os.path.basename(p))[1]),[]).append(p)
random.seed(7); choix={d:random.choice(v) for d,v in sorted(par.items()) if d in m.index}
json.dump(choix,open('choix.json','w'))
P=model.load('modele',device='cpu'); out=open('cl.jsonl','w'); os.makedirs('img',exist_ok=True)
for d,p in choix.items():
    im=ImageOps.exif_transpose(Image.open(p)).convert('RGB'); im.thumbnail((1280,1280)); im.save(f'img/{d}.jpg',quality=88)
    t=time.time(); r=P.predict(im,top_k=20); dt=time.time()-t; r2=P.predict(im,total_grams=float(m.total_food_weight[d]),top_k=20)
    out.write(json.dumps(dict(dish=d,s=dt,pred=r,vrai=r2))+'\n'); out.flush()
