import math
CUT=adsk.fusion.FeatureOperations.CutFeatureOperation
def ring_belt(c, axis, a0, a1, u, v1, R1, v2, R2, t=3, name="Banda HTD5M 15mm"):
    """belt loop around two pulleys whose centres are (u,v1) and (u,v2) in the plane normal to axis; v2>v1"""
    pl=_plane(c,axis,0); sk=c.sketches.add(pl); sk.isLightBulbOn=False
    d=v2-v1
    def loop(r1,r2):
        th=math.asin((r1-r2)/d)
        pts=[]
        L1=(u-r1*math.cos(th), v1+r1*math.sin(th)); R1p=(u+r1*math.cos(th), v1+r1*math.sin(th))
        L2=(u-r2*math.cos(th), v2+r2*math.sin(th)); R2p=(u+r2*math.cos(th), v2+r2*math.sin(th))
        S=lambda p: sk.modelToSketchSpace(_ptm(axis,0,p[0],p[1]))
        ln=sk.sketchCurves.sketchLines; ar=sk.sketchCurves.sketchArcs
        ln.addByTwoPoints(S(L1),S(L2)); ln.addByTwoPoints(S(R1p),S(R2p))
        ar.addByThreePoints(S(L1),S((u,v1-r1)),S(R1p))
        ar.addByThreePoints(S(L2),S((u,v2+r2)),S(R2p))
    loop(R1+t/2,R2+t/2); loop(R1-t/2,R2-t/2)
    prof=[sk.profiles.item(i) for i in range(sk.profiles.count) if sk.profiles.item(i).profileLoops.count==2][0]
    lo,hi=min(a0,a1),max(a0,a1)
    for sg in (1,-1):
        ei=c.features.extrudeFeatures.createInput(prof,NEW)
        ei.startExtent=adsk.fusion.OffsetStartDefinition.create(V(sg*lo/10)); ei.setDistanceExtent(False,V(sg*(hi-lo)/10))
        f=c.features.extrudeFeatures.add(ei); b=f.bodies.item(0)
        idx={'x':0,'y':1,'z':2}[axis]
        if abs(b.boundingBox.minPoint.asArray()[idx]*10-lo)<0.1: b.name=name; return b
        f.deleteMe()

def nema24(c, axis, flange, s, u, v, name="Motor NEMA24 88mm (simplificado)"):
    """flange face at 'flange'; body extends opposite to s; shaft toward s"""
    sq(c,axis,flange-s*88,flange,u,v,60,name)
    cyl(c,axis,flange,flange+s*21,u,v,8,"Eje motor 8mm")

def belt_drive(name, axis, s, plate_out, pin_end, u, vo, vm):
    """axis: shaft direction; s: outward sign (away from machine side); plate_out: outer face of side plate;
    pin_end: inner end of output shaft (pinion side); (u,vo)=output shaft centre, (u,vm)=motor centre"""
    c=newcomp(name)
    P0=plate_out
    br0=P0+s*45.5; br1=br0+s*10          # bracket
    # bracket plate
    lo_u,hi_u=u-65,u+65
    brk=prism(c,axis,min(br0,br1),max(br0,br1),lo_u,hi_u,vo-37.5,vm+37.5,0,"Soporte transmision 10mm")
    cyl(c,axis,br0-s,br1+s,u,vo,14.5,op=CUT,target=brk)
    cyl(c,axis,br0-s,br1+s,u,vm,38.5,op=CUT,target=brk)
    for du in (-23.57,23.57):
        for dv in (-23.57,23.57): cyl(c,axis,br0-s,br1+s,u+du,vm+dv,5.5,op=CUT,target=brk)
    for du in (-24,24): cyl(c,axis,br0-s,br1+s,u+du,vo,7,op=CUT,target=brk)
    # standoffs
    for du in (-50,50):
        for vv in (vo-22.5,vo+112.5): cyl(c,axis,P0,br0,u+du,vv,12,"Separador M6")
    # bearings (flanged, 2 bolt)
    cyl(c,axis,P0,P0+s*12,u,vo,40,"Chumacera brida 14mm (placa)")
    cyl(c,axis,br1,br1+s*12,u,vo,40,"Chumacera brida 14mm (soporte)")
    # shaft
    cyl(c,axis,pin_end,br1+s*15,u,vo,14,"Eje salida 14mm")
    # pulleys between plate+bearing and bracket
    p0=br0-s*1; p1=p0-s*15
    cyl(c,axis,p0,p1,u,vo,70,"Polea HTD5M 45T")
    cyl(c,axis,p0,p1,u,vm,22.7,"Polea HTD5M 15T")
    ring_belt(c,axis,p0,p1,u,vo,35.8,vm,12)
    nema24(c,axis,br1,-s,u,vm) if False else None
    # motor: flange on outer face of bracket, body outward, shaft inward
    sq(c,axis,br1,br1+s*88,u,vm,60,"Motor NEMA24 88mm (simplificado)")
    cyl(c,axis,br1,br1-s*21,u,vm,8,"Eje motor 8mm")
    return c
