exec(open(S+"detail.py").read())
import math

def chain_path(uA,v0,d,uB,uM,R):
    """lower run at v0 from uA to uB (direction d), 180deg bend, upper run at v0+2R from uB back to uM"""
    L1=abs(uB-uA); L2=math.pi*R; L3=abs(uB-uM)
    def at(s):
        if s<=L1: return (uA+d*s,v0),(d,0)
        s-=L1
        if s<=L2:
            a=s/R  # 0..pi
            # centre (uB, v0+R); start angle -90deg
            ang=-math.pi/2+a
            u=uB+d*R*math.cos(ang); v=v0+R+R*math.sin(ang)
            return (u,v),(d*(-math.sin(ang)),math.cos(ang))
        s-=L2
        return (uB-d*s,v0+2*R),(-d,0)
    return at,L1+L2+L3

def chain(c,plane_axis,a_c,uA,v0,d,uB,uM,R=75,H=35,Wout=50,tp=6,p=46,name="Cadena"):
    at,L=chain_path(uA,v0,d,uB,uM,R)
    n=int(L//p)
    sk=sketch(c,plane_axis); sb=sketch(c,plane_axis)
    def pt(s,off):
        (u,v),(tu,tv)=at(min(max(s,0),L)); nu,nv=-tv,tu
        return (u+nu*off,v+nv*off)
    for i in range(n):
        s0=i*p+0.8; s1=(i+1)*p-0.8
        sm=(s0+s1)/2
        poly(sk,plane_axis,[pt(s0,-H/2),pt(s1,-H/2),pt(s1,H/2),pt(s0,H/2)] if True else [])
        for off in (H/2-2,-(H/2-2)):
            q=[pt(sm-5,off-1.5),pt(sm+5,off-1.5),pt(sm+5,off+1.5),pt(sm-5,off+1.5)]
            poly(sb,plane_axis,q)
    sk.isComputeDeferred=False; sb.isComputeDeferred=False
    plates=[sk.profiles.item(i) for i in range(sk.profiles.count)]
    bars=[sb.profiles.item(i) for i in range(sb.profiles.count)]
    blk=des.appearances.itemByName("Plastic - Matte (Black)")
    b1=ext(c,plane_axis,a_c-Wout/2,a_c-Wout/2+tp,plates,name=name+" eslabones A")
    b2=ext(c,plane_axis,a_c+Wout/2-tp,a_c+Wout/2,plates,name=name+" eslabones B")
    b3=ext(c,plane_axis,a_c-Wout/2+tp,a_c+Wout/2-tp,bars,name=name+" travesanos")
    for b in (b1,b2,b3):
        if b: b.appearance=blk
    return at,L,n
