import math
exec(open(S+"geo.py").read()); exec(open(S+"geo2.py").read())
CUTOP=adsk.fusion.FeatureOperations.CutFeatureOperation
JOIN=adsk.fusion.FeatureOperations.JoinFeatureOperation
IDX={'x':0,'y':1,'z':2}

def sketch(c,axis):
    sk=c.sketches.add(_plane(c,axis,0)); sk.isLightBulbOn=False; sk.isComputeDeferred=True; return sk

def poly(sk,axis,pts,closed=True):
    S_=lambda p: sk.modelToSketchSpace(_ptm(axis,0,p[0],p[1]))
    sp=[S_(p) for p in pts]; ln=sk.sketchCurves.sketchLines; first=None; prev=None
    for i in range(len(sp)-(0 if closed else 1)):
        a=prev.endSketchPoint if prev else sp[i]
        b=sp[(i+1)%len(sp)]
        if closed and i==len(sp)-1: b=first.startSketchPoint
        l=ln.addByTwoPoints(a,b); prev=l
        if first is None: first=l

def circ(sk,axis,u,v,d):
    sk.sketchCurves.sketchCircles.addByCenterRadius(sk.modelToSketchSpace(_ptm(axis,0,u,v)),d/20)

def ext(c,axis,a0,a1,profs,op=None,target=None,name=None):
    lo,hi=min(a0,a1),max(a0,a1); op=op or NEW
    oc=adsk.core.ObjectCollection.create()
    for p in profs: oc.add(p)
    for sg in (1,-1):
        ei=c.features.extrudeFeatures.createInput(oc,op)
        if target is not None: ei.participantBodies=[target]
        ei.startExtent=adsk.fusion.OffsetStartDefinition.create(V(sg*lo/10)); ei.setDistanceExtent(False,V(sg*(hi-lo)/10))
        f=c.features.extrudeFeatures.add(ei)
        if op!=NEW:
            # check direction via a body touched
            bb_=f.faces.item(0).boundingBox if f.faces.count else None
            if bb_ is None: return f
            a=(bb_.minPoint.asArray()[IDX[axis]]+bb_.maxPoint.asArray()[IDX[axis]])*5
            if lo-0.5<=a<=hi+0.5: return f
            f.deleteMe(); continue
        b=f.bodies.item(0)
        if abs(b.boundingBox.minPoint.asArray()[IDX[axis]]*10-lo)<0.1:
            if name: b.name=name
            return b
        f.deleteMe()

def profs_with_loops(sk,n):
    sk.isComputeDeferred=False
    return [sk.profiles.item(i) for i in range(sk.profiles.count) if sk.profiles.item(i).profileLoops.count==n]

def biggest(sk):
    sk.isComputeDeferred=False
    ps=[sk.profiles.item(i) for i in range(sk.profiles.count)]
    return max(ps,key=lambda p:p.areaProperties().area)

# ---------- gear ----------
def gear_pts(uc,vc,z=20,m=1.5,phase=0.0,pa=20):
    r=z*m/2; rb=r*math.cos(math.radians(pa)); ra=r+m; rf=r-1.25*m
    inv=lambda a: math.tan(a)-a
    half=math.pi/(2*z)+inv(math.radians(pa))
    def psi(rho): return half-inv(math.acos(min(1,rb/rho)))
    flank=[rb+(ra-rb)*k/7 for k in range(8)]
    pts=[]
    for t in range(z):
        th=phase+2*math.pi*t/z
        P_=lambda rho,ang:(uc+rho*math.cos(ang),vc+rho*math.sin(ang))
        # root -> right flank (th-psi) -> tip -> left flank down -> root
        pts.append(P_(rf,th-half-0.02)) if rf<rb else None
        for rho in flank: pts.append(P_(rho,th-psi(rho)))
        pts.append(P_(ra,th))
        for rho in reversed(flank): pts.append(P_(rho,th+psi(rho)))
        pts.append(P_(rf,th+half+0.02)) if rf<rb else None
        mid=th+math.pi/z
        pts.append(P_(rf,mid))
    return pts

def pinion(c,axis,a0,a1,uc,vc,phase,name="Pinon 20T M1.5 (dentado)",bore=14):
    sk=sketch(c,axis); poly(sk,axis,gear_pts(uc,vc,phase=phase))
    circ(sk,axis,uc,vc,bore)
    # keyway 5mm
    poly(sk,axis,[(uc-2.5,vc+bore/2-0.6),(uc+2.5,vc+bore/2-0.6),(uc+2.5,vc+bore/2+2.3),(uc-2.5,vc+bore/2+2.3)])
    sk.isComputeDeferred=False
    ps=[sk.profiles.item(i) for i in range(sk.profiles.count)]
    p=max(ps,key=lambda p:p.areaProperties().area)
    b=ext(c,axis,a0,a1,[p],name=name)
    # hub
    return b

# ---------- rack ----------
def rack_teeth(c,body,axis_len,lo,hi,thick_axis,t0,t1,top,sgn,x0,m=1.5):
    """cut tooth gaps into rack body. axis_len: length axis, thick_axis: face width axis (extrusion),
    top: tip face coord along height axis, sgn: +1 teeth point +height. x0: a tooth-centre position."""
    p=math.pi*m; ha=m; hf=1.25*m; tn=math.tan(math.radians(20))
    pitch=top-sgn*ha; root=pitch-sgn*hf
    hal=p/4  # half tooth thickness at pitch
    # gap centred between teeth: x0+p/2+k*p
    k0=math.ceil((lo-x0)/p)-1; k1=math.floor((hi-x0)/p)+1
    # sketch on plane normal to thick axis; coordinates (u,v) ordering
    sk=sketch(c,thick_axis)
    order=[a for a in 'xyz' if a!=thick_axis]
    def UV(s,h):
        d={axis_len:s}; hgt=[a for a in order if a!=axis_len][0]; d[hgt]=h
        return (d[order[0]],d[order[1]])
    for k in range(k0,k1+1):
        g=x0+p/2+k*p
        wt=hal+ha*tn  # half gap width at tip... gap half width at pitch = p/4
        gw_p=p/4
        pts=[(g-gw_p-ha*tn,top+sgn*0.5),(g-gw_p-ha*tn,top),(g-gw_p+hf*tn,root),(g+gw_p-hf*tn,root),(g+gw_p+ha*tn,top),(g+gw_p+ha*tn,top+sgn*0.5)]
        pts=[(min(max(s,lo-3),hi+3),h) for s,h in pts]
        poly(sk,thick_axis,[UV(s,h) for s,h in pts])
    sk.isComputeDeferred=False
    ps=[sk.profiles.item(i) for i in range(sk.profiles.count)]
    return ext(c,thick_axis,t0-1,t1+1,ps,op=CUTOP,target=body)

# ---------- rail HGR20 profile (local: x width, y height base=-15, z length) ----------
def hgr20(c,z0,z1):
    yb=-15; H=17.5; W=20
    pts=[(-10,yb),(10,yb),(10,yb+9.5),(8.6,yb+11),(8.6,yb+12.4),(10,yb+13.8),(10,yb+H-1),(9,yb+H),(-9,yb+H),(-10,yb+H-1),(-10,yb+13.8),(-8.6,yb+12.4),(-8.6,yb+11),(-10,yb+9.5)]
    sk=sketch(c,'z'); poly(sk,'z',pts); sk.isComputeDeferred=False
    b=ext(c,'z',z0,z1,[sk.profiles.item(0)],name="Riel HGR20")
    # counterbored holes from top, pitch 60, first at 20
    n=int((z1-z0-40)//60)+1
    s1=c.sketches.add(_plane(c,'y',0)); s1.isLightBulbOn=False; s1.isComputeDeferred=True
    s2=c.sketches.add(_plane(c,'y',0)); s2.isLightBulbOn=False; s2.isComputeDeferred=True
    for i in range(n):
        z=z0+20+i*60
        s1.sketchCurves.sketchCircles.addByCenterRadius(s1.modelToSketchSpace(P(0,0,z/10)),0.475)
        s2.sketchCurves.sketchCircles.addByCenterRadius(s2.modelToSketchSpace(P(0,0,z/10)),0.3)
    s1.isComputeDeferred=False; s2.isComputeDeferred=False
    ext(c,'y',yb+H-8.5,yb+H+1,[s1.profiles.item(i) for i in range(s1.profiles.count)],op=CUTOP,target=b)
    ext(c,'y',yb-1,yb+H,[s2.profiles.item(i) for i in range(s2.profiles.count)],op=CUTOP,target=b)
    return b

# ---------- carriage HGH20CA (local: x width, y height, z length; rail base y=-15) ----------
def hgh20(c):
    yb=-15; H=30; H1=4.6; W=44
    ytop=yb+H; ybot=yb+H1
    # steel body profile (C shape around rail)
    pts=[(-22,ybot),(-11,ybot),(-11,yb+9.5),(-9.6,yb+11),(-9.6,yb+12.4),(-11,yb+13.8),(-11,yb+18.5),(11,yb+18.5),(11,yb+13.8),(9.6,yb+12.4),(9.6,yb+11),(11,yb+9.5),(11,ybot),(22,ybot),(22,ytop-1),(21,ytop),(-21,ytop),(-22,ytop-1)]
    sk=sketch(c,'z'); poly(sk,'z',pts); sk.isComputeDeferred=False
    body=ext(c,'z',-25.25,25.25,[sk.profiles.item(0)],name="Carro HGH20CA cuerpo acero")
    # end caps (plastic) and seals, slightly smaller
    pc=[(-21.5,ybot+0.5),(-11,ybot+0.5),(-11,yb+18.5),(11,yb+18.5),(11,ybot+0.5),(21.5,ybot+0.5),(21.5,ytop-2),(-21.5,ytop-2)]
    sk2=sketch(c,'z'); poly(sk2,'z',pc); sk2.isComputeDeferred=False; pr=sk2.profiles.item(0)
    caps=[ext(c,'z',25.25,34.75,[pr],name="Tapa extremo"),ext(c,'z',-34.75,-25.25,[pr],name="Tapa extremo (2)")]
    seals=[ext(c,'z',34.75,38.75,[pr],name="Sello"),ext(c,'z',-38.75,-34.75,[pr],name="Sello (2)")]
    # 4 tapped M5 holes on top 32 x 36
    s=c.sketches.add(_plane(c,'y',0)); s.isLightBulbOn=False
    for x in (-16,16):
        for z in (-18,18): s.sketchCurves.sketchCircles.addByCenterRadius(s.modelToSketchSpace(P(x/10,0,z/10)),0.21)
    ext(c,'y',ytop-8,ytop+1,[s.profiles.item(i) for i in range(s.profiles.count)],op=CUTOP,target=body)
    # grease nipple
    nip=cyl(c,'z',38.75,46,0,yb+17,6,"Grasera")
    return body,caps,seals,nip

# ---------- 2-bolt flange bearing (rhombic, like KFL) ----------
def flange_bearing(c,axis,f0,s,u,v,orient_u=True,name="Chumacera brida"):
    """f0: mounting face coord; s: direction away from mounting face. Bolts along u at +-24."""
    sk=sketch(c,axis)
    # rhombic flange: two circles R8 at bolts + tangent hull approximated by polygon
    pts=[]
    R=20; Rb=8.5; Lb=24
    for ang in range(-90,91,15):
        a=math.radians(ang); pts.append((u+Lb+Rb*math.cos(a), v+Rb*math.sin(a)))
    for ang in range(90,271,15):
        a=math.radians(ang); pts.append((u-Lb+Rb*math.cos(a), v+Rb*math.sin(a)))
    # widen middle to hub radius
    pts2=[]
    for p in pts: pts2.append(p)
    hull=[(u+Lb,v-Rb),(u+Lb+Rb*0.7,v-Rb*0.7),(u+Lb+Rb,v),(u+Lb+Rb*0.7,v+Rb*0.7),(u+Lb,v+Rb),(u+8,v+R),(u-8,v+R),(u-Lb,v+Rb),(u-Lb-Rb*0.7,v+Rb*0.7),(u-Lb-Rb,v),(u-Lb-Rb*0.7,v-Rb*0.7),(u-Lb,v-Rb),(u-8,v-R),(u+8,v-R)]
    if not orient_u: hull=[(u+(q[1]-v),v+(q[0]-u)) for q in hull]
    poly(sk,axis,hull)
    for d in (-Lb,Lb):
        if orient_u: circ(sk,axis,u+d,v,7)
        else: circ(sk,axis,u,v+d,7)
    sk.isComputeDeferred=False
    p=biggest(sk)
    fl=ext(c,axis,f0,f0+s*5,[p],name=name+" brida")
    hub=cyl(c,axis,f0+s*5,f0+s*11,u,v,30,name+" cubo")
    ins=cyl(c,axis,f0-s*1,f0+s*14,u,v,22,name+" rodamiento")
    col=cyl(c,axis,f0+s*14,f0+s*20,u,v,24,name+" collarin")
    return [fl,hub,ins,col]
