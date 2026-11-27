import adsk.core, adsk.fusion
app=adsk.core.Application.get(); des=adsk.fusion.Design.cast(app.activeProduct); r=des.rootComponent
P=lambda x,y,z: adsk.core.Point3D.create(x/10,y/10,z/10)
V=adsk.core.ValueInput.createByReal
NEW=adsk.fusion.FeatureOperations.NewBodyFeatureOperation
# cross-section (y fore-aft, z up), mm; y=0 front edge on trunk lid
BASE=[(0,0),(40,1),(75,8),(100,22),(115,40)]
# stations: x, y shift (plan sweep), z shift (lid crown), height scale
SECS=[(-600,-60,-15,0.6),(-300,-15,-4,0.9),(0,0,0,1.0),(300,-15,-4,0.9),(600,-60,-15,0.6)]

def comp(name):
    for o in r.occurrences:
        if o.component.name==name: return o.component
    o=r.occurrences.addNewComponent(adsk.core.Matrix3D.create()); o.component.name=name; return o.component

def xplane(c,x):
    if abs(x)<1e-9: return c.yZConstructionPlane
    pi=c.constructionPlanes.createInput(); pi.setByOffset(c.yZConstructionPlane,V(x/10))
    p=c.constructionPlanes.add(pi); p.isLightBulbOn=False; return p

def section_surface(c, base, secs, name, offz=0.0):
    lo=c.features.loftFeatures.createInput(NEW); lo.isSolid=False
    for x,dy,dz,s in secs:
        sk=c.sketches.add(xplane(c,x)); sk.isLightBulbOn=False
        pts=adsk.core.ObjectCollection.create()
        for (y,z) in base: pts.add(sk.modelToSketchSpace(P(x,y+dy,z*s+dz+offz)))
        spl=sk.sketchCurves.sketchFittedSplines.add(pts)
        lo.loftSections.add(c.createOpenProfile(spl,False))
    f=c.features.loftFeatures.add(lo); b=f.bodies.item(0); b.name=name; return b

def bbmm(b):
    bb=b.boundingBox; return [round(v*10,1) for v in bb.minPoint.asArray()],[round(v*10,1) for v in bb.maxPoint.asArray()]
