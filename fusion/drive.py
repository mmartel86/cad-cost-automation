exec(open(S+"detail.py").read())
import math

def appear(n):
    a=des.appearances.itemByName(n)
    if a: return a
    for L in adsk.core.Application.get().materialLibraries:
        try:
            x=L.appearances.itemByName(n)
            if x: return des.appearances.addByCopy(x,n)
        except: pass

def rng(b,ax):
    i=IDX[ax]; bb_=b.boundingBox; return bb_.minPoint.asArray()[i]*10, bb_.maxPoint.asArray()[i]*10
def ctr(b,ax):
    bb_=b.boundingBox; o=[i for i in range(3) if i!='xyz'.index(ax)]
    return [(bb_.minPoint.asArray()[i]+bb_.maxPoint.asArray()[i])*5 for i in o]

# ---------- belt path (pitch line) ----------
def loop_samples(u,v1,r1,v2,r2,step_target=5.0):
    d=v2-v1; th=math.asin((r1-r2)/d)
    segs=[]
    # right line: from pulley1 right tangent up to pulley2 right tangent
    A=(u+r1*math.cos(th),v1+r1*math.sin(th)); B=(u+r2*math.cos(th),v2+r2*math.sin(th))
    segs.append(('L',A,B))
    segs.append(('A',(u,v2),r2,th,math.pi-th))           # top arc ccw
    C=(u-r2*math.cos(th),v2+r2*math.sin(th)); D=(u-r1*math.cos(th),v1+r1*math.sin(th))
    segs.append(('L',C,D))
    segs.append(('A',(u,v1),r1,math.pi-th,2*math.pi+th))  # bottom arc ccw
    lens=[]
    for s in segs:
        if s[0]=='L': lens.append(math.dist(s[1],s[2]))
        else: lens.append(s[2]*(s[4]-s[3]))
    L=sum(lens); n=round(L/step_target); step=L/n
    def at(sv):
        for s,l in zip(segs,lens):
            if sv<=l+1e-9:
                if s[0]=='L':
                    t=sv/l; p=(s[1][0]+(s[2][0]-s[1][0])*t, s[1][1]+(s[2][1]-s[1][1])*t)
                    # inward normal: towards u axis
                    tx,ty=(s[2][0]-s[1][0])/l,(s[2][1]-s[1][1])/l
                    nx,ny=-ty,tx   # left normal for ccw loop = inward
                    return p,(nx,ny),None
                else:
                    a=s[3]+sv/s[2]; c=s[1]
                    p=(c[0]+s[2]*math.cos(a),c[1]+s[2]*math.sin(a))
                    return p,(-math.cos(a),-math.sin(a)),(c,a)
            sv-=l
        return at(0)
    return at,L,n,step

def belt(c,axis,a0,a1,u,v1,N1,v2,N2,name="Banda HTD 5M-15"):
    rp1=N1*5/(2*math.pi); rp2=N2*5/(2*math.pi)
    at,L,n,step=loop_samples(u,v1,rp1,v2,rp2)
    land=0.57; tooth=2.06; back=3.8-tooth   # offsets inward (+) from pitch line
    outer=[]; inner=[]; phases={}
    M=8
    for k in range(n):
        for j in range(M):
            s=k*step+step*j/M
            p,nv,arc=at(s)
            outer.append((p[0]-nv[0]*(back-land),p[1]-nv[1]*(back-land)))
        # inner: tooth centred at k*step
        prof=[(-0.5,0),(-0.36,0.6),(-0.22,1.0),(-0.12,1.0),(0.12,1.0),(0.22,1.0),(0.36,0.6),(0.5,0)]
        # widths as fraction of step: tooth base ~3.4mm on 5mm pitch
        for fr,dep in [(-0.34,0),(-0.29,0.55),(-0.2,0.9),(-0.08,1.0),(0.08,1.0),(0.2,0.9),(0.29,0.55),(0.34,0),(0.5,0)]:
            s=k*step+fr*step
            p,nv,arc=at(s%L)
            off=land+tooth*dep
            inner.append((p[0]+nv[0]*off,p[1]+nv[1]*off))
            if fr==-0.08 and arc is not None:
                key=round(arc[0][1],2); phases.setdefault(key,arc[1]+0.08*step/ (rp1 if abs(arc[0][1]-v1)<1e-6 else rp2))
    sk=sketch(c,axis); poly(sk,axis,outer); poly(sk,axis,inner); sk.isComputeDeferred=False
    pr=[sk.profiles.item(i) for i in range(sk.profiles.count) if sk.profiles.item(i).profileLoops.count==2]
    b=ext(c,axis,a0,a1,pr,name=name)
    return b,phases,(rp1,rp2)

def pulley(c,axis,a0,a1,u,v,N,phase,bore,name,flange_d=None,s=1):
    rp=N*5/(2*math.pi); od=rp-0.57
    pts=[]
    gw=1.55  # half width at OD
    for k in range(N):
        g=phase+2*math.pi*k/N
        # land between previous groove end and this groove start
        for fr,dep in [(-1,0),(-0.85,0.6),(-0.6,1.35),(-0.3,1.85),(0,2.06),(0.3,1.85),(0.6,1.35),(0.85,0.6),(1,0)]:
            a=g+fr*gw/od; r_=od-dep
            pts.append((u+r_*math.cos(a),v+r_*math.sin(a)))
        a=g+math.pi/N
        pts.append((u+od*math.cos(a),v+od*math.sin(a)))
    sk=sketch(c,axis); poly(sk,axis,pts); circ(sk,axis,u,v,bore); sk.isComputeDeferred=False
    p=max([sk.profiles.item(i) for i in range(sk.profiles.count)],key=lambda p:p.areaProperties().area)
    b=ext(c,axis,a0,a1,[p],name=name)
    return b

def ring(c,axis,a0,a1,u,v,do,di,name):
    sk=sketch(c,axis); circ(sk,axis,u,v,do); circ(sk,axis,u,v,di); sk.isComputeDeferred=False
    p=[sk.profiles.item(i) for i in range(sk.profiles.count) if sk.profiles.item(i).profileLoops.count==2][0]
    return ext(c,axis,a0,a1,[p],name=name)

def chamfer_sq(sk,axis,u,v,w,ch):
    h=w/2
    poly(sk,axis,[(u-h+ch,v-h),(u+h-ch,v-h),(u+h,v-h+ch),(u+h,v+h-ch),(u+h-ch,v+h),(u-h+ch,v+h),(u-h,v+h-ch),(u-h,v-h+ch)])

def nema24(c,axis,f,sm,u,v,L=88):
    """f: mounting face; sm: direction toward the motor body (away from the bracket)."""
    alu=appear("Aluminum - Satin") or appear("Steel - Satin"); blk=appear("Paint - Enamel Glossy (Black)") or appear("Plastic - Matte (Black)")
    out=[]
    # front flange 6mm with 4 holes (47.14 sq) - alu
    sk=sketch(c,axis); chamfer_sq(sk,axis,u,v,60,6)
    for du in (-23.57,23.57):
        for dv in (-23.57,23.57): circ(sk,axis,u+du,v+dv,5.1)
    sk.isComputeDeferred=False; p=biggest(sk)
    b=ext(c,axis,f,f+sm*6,[p],name="NEMA24 brida frontal"); b.appearance=alu; out.append(b)
    # stator stack with fins look: 3 segments
    sk=sketch(c,axis); chamfer_sq(sk,axis,u,v,60,8); sk.isComputeDeferred=False; pst=sk.profiles.item(0)
    sk2=sketch(c,axis); chamfer_sq(sk2,axis,u,v,58,8); sk2.isComputeDeferred=False; pgr=sk2.profiles.item(0)
    z=f+sm*6; segs=[(L-6-10)*x for x in (0.3,0.02,0.36,0.02,0.3)]
    for i,ln in enumerate(segs):
        b=ext(c,axis,z,z+sm*ln,[pgr if i%2 else pst],name="NEMA24 estator"); b.appearance=blk; out.append(b); z+=sm*ln
    sk=sketch(c,axis); chamfer_sq(sk,axis,u,v,60,6); sk.isComputeDeferred=False
    b=ext(c,axis,z,f+sm*L,[sk.profiles.item(0)],name="NEMA24 tapa trasera"); b.appearance=alu; out.append(b)
    # pilot boss 38.1 x 1.6 into bracket
    b=cyl(c,axis,f,f-sm*1.6,u,v,38.1,"NEMA24 centrador"); b.appearance=alu; out.append(b)
    # connector on +v side near rear
    zc0=f+sm*(L-22); zc1=f+sm*(L-4)
    b=prism(c,axis,min(zc0,zc1),max(zc0,zc1),u-8,u+8,v+30,v+38,0,"NEMA24 conector"); b.appearance=blk; out.append(b)
    return out
