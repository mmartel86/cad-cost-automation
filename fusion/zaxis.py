exec(open(S+"drive.py").read())

def yplane(c,y):
    pi=c.constructionPlanes.createInput(); pi.setByOffset(c.xZConstructionPlane,V(y/10)); p=c.constructionPlanes.add(pi)
    if abs(p.geometry.origin.y*10-y)>0.01:
        p.deleteMe(); pi=c.constructionPlanes.createInput(); pi.setByOffset(c.xZConstructionPlane,V(-y/10)); p=c.constructionPlanes.add(pi)
    p.isLightBulbOn=False; return p

def revolve(c,xc,yc,rz,name,op=None,target=None):
    """rz: list of (r,z) forming closed outline (r>=0) ; revolve around vertical axis at (xc,yc)."""
    sk=c.sketches.add(yplane(c,yc)); sk.isLightBulbOn=False; sk.isComputeDeferred=True
    M=lambda x,z: sk.modelToSketchSpace(P(x/10,yc/10,z/10))
    pts=[M(xc+r,z) for r,z in rz]; ln=sk.sketchCurves.sketchLines; first=prev=None
    for i in range(len(pts)):
        a=prev.endSketchPoint if prev else pts[0]
        b=first.startSketchPoint if i==len(pts)-1 else pts[i+1]
        l=ln.addByTwoPoints(a,b); prev=l; first=first or l
    zs=[z for r,z in rz]
    ax=ln.addByTwoPoints(M(xc,min(zs)-5),M(xc,max(zs)+5)); ax.isConstruction=True
    sk.isComputeDeferred=False
    prof=max([sk.profiles.item(i) for i in range(sk.profiles.count)],key=lambda p:p.areaProperties().area)
    ri=c.features.revolveFeatures.createInput(prof,ax,op or NEW)
    if target is not None: ri.participantBodies=[target]
    ri.setAngleExtent(False,V(2*math.pi))
    f=c.features.revolveFeatures.add(ri)
    if (op or NEW)==NEW:
        b=f.bodies.item(0); b.name=name; return b
    return f

def mgn15_rail(c,x0,x1,ybase,ytop,z0,z1,name):
    """rail vertical along z; base on ybase (plate), top toward ytop"""
    s=1 if ytop>ybase else -1; xc=(x0+x1)/2; h=lambda d: ybase+s*d
    pts=[(xc-7.5,h(0)),(xc+7.5,h(0)),(xc+7.5,h(5.5)),(xc+6.6,h(6.3)),(xc+6.6,h(7.5)),(xc+7.5,h(8.3)),(xc+7.5,h(10)),(xc-7.5,h(10)),(xc-7.5,h(8.3)),(xc-6.6,h(7.5)),(xc-6.6,h(6.3)),(xc-7.5,h(5.5))]
    sk=sketch(c,'z'); poly(sk,'z',pts); sk.isComputeDeferred=False
    b=ext(c,'z',z0,z1,[sk.profiles.item(0)],name=name)
    s1=sketch(c,'y'); s2=sketch(c,'y')
    z=z0+20
    while z<z1-10:
        circ(s1,'y',xc,z,8); circ(s2,'y',xc,z,4.5); z+=40
    s1.isComputeDeferred=False; s2.isComputeDeferred=False
    ext(c,'y',h(10)-s*0,h(10)-s*4.5,[s1.profiles.item(i) for i in range(s1.profiles.count)],op=CUTOP,target=b)
    ext(c,'y',h(-1),h(11),[s2.profiles.item(i) for i in range(s2.profiles.count)],op=CUTOP,target=b)
    return b

def mgn15c(c,xc,zc,ytop,ybase):
    """block around rail; ytop = mounting face of block (toward carriage plate), ybase = rail base"""
    s=1 if ybase>ytop else -1; h=lambda d: ytop+s*d   # d measured from block top toward rail base
    pts=[(xc-16,h(0)),(xc+16,h(0)),(xc+16,h(12)),(xc+7.9,h(12)),(xc+7.9,h(6.2)),(xc-7.9,h(6.2)),(xc-7.9,h(12)),(xc-16,h(12))]
    sk=sketch(c,'z'); poly(sk,'z',pts); sk.isComputeDeferred=False; pr=sk.profiles.item(0)
    body=ext(c,'z',zc-14,zc+14,[pr],name="Carro MGN15C cuerpo")
    caps=[ext(c,'z',zc+14,zc+19.5,[pr],name="MGN15 tapa"),ext(c,'z',zc-19.5,zc-14,[pr],name="MGN15 tapa (2)")]
    seals=[ext(c,'z',zc+19.5,zc+21,[pr],name="MGN15 sello"),ext(c,'z',zc-21,zc-19.5,[pr],name="MGN15 sello (2)")]
    s1=sketch(c,'y')
    for dx in (-12.5,12.5):
        for dz in (-10,10): circ(s1,'y',xc+dx,zc+dz,3.4)
    s1.isComputeDeferred=False
    ext(c,'y',h(-1),h(5),[s1.profiles.item(i) for i in range(s1.profiles.count)],op=CUTOP,target=body)
    return body,caps,seals

def nema23(c,f,u,v,L=56,up=1):
    """vertical motor (axis z); f mounting face; body toward up"""
    alu=appear("Aluminum - Satin"); blk=appear("Paint - Enamel Glossy (Black)") or appear("Plastic - Matte (Black)")
    out=[]
    sk=sketch(c,'z'); chamfer_sq(sk,'z',u,v,57,5)
    for du in (-23.57,23.57):
        for dv in (-23.57,23.57): circ(sk,'z',u+du,v+dv,5.1)
    sk.isComputeDeferred=False
    b=ext(c,'z',f,f+up*5,[biggest(sk)],name="NEMA23 brida"); b.appearance=alu; out.append(b)
    sk=sketch(c,'z'); chamfer_sq(sk,'z',u,v,56,7); sk.isComputeDeferred=False; pst=sk.profiles.item(0)
    sk2=sketch(c,'z'); chamfer_sq(sk2,'z',u,v,54,7); sk2.isComputeDeferred=False; pgr=sk2.profiles.item(0)
    z=f+up*5
    for i,ln in enumerate([(L-14)*x for x in (0.48,0.04,0.48)]):
        b=ext(c,'z',z,z+up*ln,[pgr if i%2 else pst],name="NEMA23 estator"); b.appearance=blk; out.append(b); z+=up*ln
    sk=sketch(c,'z'); chamfer_sq(sk,'z',u,v,57,5); sk.isComputeDeferred=False
    b=ext(c,'z',z,f+up*L,[sk.profiles.item(0)],name="NEMA23 tapa trasera"); b.appearance=alu; out.append(b)
    b=cyl(c,'z',f,f-up*1.6,u,v,38.1,"NEMA23 centrador"); b.appearance=alu; out.append(b)
    b=prism(c,'z',min(f+up*(L-18),f+up*(L-3)),max(f+up*(L-18),f+up*(L-3)),u+28.5,u+36,v-8,v+8,0,"NEMA23 conector"); b.appearance=blk; out.append(b)
    b=cyl(c,'z',f-up*1.6,f-up*21,u,v,6.35,"NEMA23 eje 1/4"); b.appearance=appear("Steel - Satin"); out.append(b)
    return out
