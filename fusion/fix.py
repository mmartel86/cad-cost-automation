import adsk.core, adsk.fusion, math
app=adsk.core.Application.get()
des=adsk.fusion.Design.cast(app.activeDocument.products.itemByProductType('DesignProductType')); r=des.rootComponent
V=adsk.core.ValueInput.createByReal
NEW=adsk.fusion.FeatureOperations.NewBodyFeatureOperation
CUT=adsk.fusion.FeatureOperations.CutFeatureOperation
def bbmm(b):
    bb=b.boundingBox; return [round(v*10,1) for v in bb.minPoint.asArray()],[round(v*10,1) for v in bb.maxPoint.asArray()]
def move(bodies,m):
    oc=adsk.core.ObjectCollection.create()
    for b in bodies: oc.add(b)
    mi=r.features.moveFeatures.createInput2(oc); mi.defineAsFreeMove(m); return r.features.moveFeatures.add(mi)
def box(x0,x1,y0,y1,z0,z1,name):
    """mm, Y-up doc: sketch on XZ plane, extrude along Y"""
    tm=adsk.fusion.TemporaryBRepManager.get()
    obb=adsk.core.OrientedBoundingBox3D.create(adsk.core.Point3D.create((x0+x1)/20,(y0+y1)/20,(z0+z1)/20),
        adsk.core.Vector3D.create(1,0,0),adsk.core.Vector3D.create(0,1,0),(x1-x0)/10,(y1-y0)/10,(z1-z0)/10)
    tb=tm.createBox(obb)
    bf=r.features.baseFeatures.add(); bf.startEdit(); r.bRepBodies.add(tb,bf); bf.finishEdit()
    b=bf.bodies.item(0); b.name=name; return b
