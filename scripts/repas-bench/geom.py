import cv2,numpy as np,json,math,sys
def plaque(img):
    h,w=img.shape[:2]; lab=cv2.cvtColor(img,cv2.COLOR_BGR2LAB); L=cv2.GaussianBlur(lab[:,:,0],(0,0),3)
    t,_=cv2.threshold(L,0,255,cv2.THRESH_BINARY+cv2.THRESH_OTSU); m=(L>t).astype('uint8')*255
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(25,25)))
    cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); best=None
    for c in cs:
        if cv2.contourArea(c)<0.04*h*w: continue
        hull=cv2.convexHull(c); 
        if len(hull)<20: continue
        e=cv2.fitEllipse(hull); (x,y),(a,b),ang=e
        if min(a,b)<=0: continue
        mm=np.zeros((h,w),'uint8'); cv2.ellipse(mm,e,255,-1); hh=np.zeros((h,w),'uint8'); cv2.drawContours(hh,[hull],-1,255,-1)
        iou=(cv2.bitwise_and(mm,hh)>0).sum()/max(1,(cv2.bitwise_or(mm,hh)>0).sum())
        if not(0.2*w<x<0.8*w): iou*=.8
        if best is None or iou>best[0]: best=(iou,e)
    return best
def aliments(img,e):
    """Pixels de l'assiette qui ne ressemblent pas à sa couleur (médiane du bord)."""
    h,w=img.shape[:2]; lab=cv2.cvtColor(cv2.GaussianBlur(img,(5,5),0),cv2.COLOR_BGR2LAB).astype('float32')
    (x,y),(a,b),ang=e; inn=np.zeros((h,w),'uint8'); cv2.ellipse(inn,((x,y),(a*.97,b*.97),ang),255,-1); mid=np.zeros((h,w),'uint8'); cv2.ellipse(mid,((x,y),(a*.86,b*.86),ang),255,-1)
    ring=(inn>0)&(mid==0); med=np.median(lab[ring],axis=0)
    dc=np.hypot(lab[:,:,1]-med[1],lab[:,:,2]-med[2]); dL=med[0]-lab[:,:,0]
    f=((dc>11)|(dL>75))&(inn>0); f=f.astype('uint8')*255
    k=cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7)); f=cv2.morphologyEx(f,cv2.MORPH_OPEN,k); return cv2.morphologyEx(f,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(15,15)))
if __name__=='__main__':
    import glob,os
    out={}; vis=[]
    for p in sorted(glob.glob('img/*.jpg'),key=lambda p:int(p.split('/')[1][:-4])):
        d=int(os.path.basename(p)[:-4]); img=cv2.imread(p); r=plaque(img)
        if not r: out[d]=None; continue
        iou,e=r; f=aliments(img,e); (x,y),(a,b),ang=e
        out[d]=dict(iou=float(iou),grand=max(a,b),petit=min(a,b),frac=float((f>0).sum()/(math.pi*a*b/4)),e=[x,y,a,b,ang],h=img.shape[0],w=img.shape[1])
        if len(vis)<24 and d%4==1:
            v=img.copy(); v[f>0]=(v[f>0]*.4+np.array([0,255,0])*.6).astype('uint8'); cv2.ellipse(v,e,(0,0,255),6); s=300/max(v.shape); v=cv2.resize(v,None,fx=s,fy=s); c=np.zeros((300,300,3),'uint8'); c[:v.shape[0],:v.shape[1]]=v; vis.append(c)
    json.dump(out,open('geom.json','w')); 
    while len(vis)%8: vis.append(np.zeros((300,300,3),'uint8'))
    cv2.imwrite('geom.jpg',np.vstack([np.hstack(vis[i:i+8]) for i in range(0,len(vis),8)]))
    ok=[d for d,v in out.items() if v]; print(len(ok),len(out),'iou>.95',sum(out[d]['iou']>.95 for d in ok))
