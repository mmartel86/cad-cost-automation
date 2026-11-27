import os; S=os.path.dirname(os.path.abspath(__file__))+"/"
exec(open(S+"detail.py").read())
import math
GR=des.appearances.itemByName("Gris claro estructura")
ST=des.appearances.itemByName("Steel - Satin"); BK=des.appearances.itemByName("Plastic - Matte (Black)")

def angle(c,axis,a0,a1,cu,cv,su,sv,a=50.8,t=4.76,name="Angulo"):
    """L section; corner at (cu,cv) in plane normal to axis; flanges go +su along u, +sv along v"""
    pts=[(cu,cv),(cu+su*a,cv),(cu+su*a,cv+sv*t),(cu+su*t,cv+sv*t),(cu+su*t,cv+sv*a),(cu,cv+sv*a)]
    sk=sketch(c,axis); poly(sk,axis,pts); sk.isComputeDeferred=False
    b=ext(c,axis,a0,a1,[sk.profiles.item(0)],name=name); b.appearance=GR; return b

def flatdiag(c,plane_axis,a0,a1,p0,p1,W=50.8,name="Diagonal solera 2x1/4"):
    (u0,v0),(u1,v1)=p0,p1
    th=math.atan2(abs(v1-v0),abs(u1-u0)); dw=W/math.sin(th); sg=1 if u1>u0 else -1
    sk=sketch(c,plane_axis); poly(sk,plane_axis,[(u0,v0),(u0+sg*dw,v0),(u1,v1),(u1-sg*dw,v1)]); sk.isComputeDeferred=False
    b=ext(c,plane_axis,a0,a1,[sk.profiles.item(0)],name=name); b.appearance=GR; return b
