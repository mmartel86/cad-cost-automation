import adsk.core, adsk.fusion
app=adsk.core.Application.get(); des=adsk.fusion.Design.cast(app.activeProduct); r=des.rootComponent
P=adsk.core.Point3D.create; V=adsk.core.ValueInput.createByReal
NEW=adsk.fusion.FeatureOperations.NewBodyFeatureOperation
def newcomp(name, parent=None):
    parent=parent or r
    o=parent.occurrences.addNewComponent(adsk.core.Matrix3D.create()); o.component.name=name; return o.component
def _plane(c, axis, off):
    base={'x':c.yZConstructionPlane,'y':c.xZConstructionPlane,'z':c.xYConstructionPlane}[axis]
    if abs(off)<1e-9: return base
    pi=c.constructionPlanes.createInput(); pi.setByOffset(base,V(off)); p=c.constructionPlanes.add(pi); p.isLightBulbOn=False; return p
def _pt(axis,a,u,v):
    if axis=='x': return P(a,u,v)
    if axis=='y': return P(u,a,v)
    return P(u,v,a)
def prism(c, axis, a0, a1, u0, u1, v0, v1, wall=0, name=None):
    a0,a1,u0,u1,v0,v1,wall=[x/10 for x in (a0,a1,u0,u1,v0,v1,wall)]
    pl=_plane(c,axis,0)
    sk=c.sketches.add(pl); sk.isLightBulbOn=False
    ln=sk.sketchCurves.sketchLines
    def rect(uu0,uu1,vv0,vv1):
        ln.addTwoPointRectangle(sk.modelToSketchSpace(_pt(axis,0,uu0,vv0)),sk.modelToSketchSpace(_pt(axis,0,uu1,vv1)))
    rect(u0,u1,v0,v1)
    if wall>0: rect(u0+wall,u1-wall,v0+wall,v1-wall)
    prof=None
    for i in range(sk.profiles.count):
        p=sk.profiles.item(i)
        if (wall>0 and p.profileLoops.count==2) or (wall==0): prof=p; break
    ei=c.features.extrudeFeatures.createInput(prof,NEW)
    ei.startExtent=adsk.fusion.OffsetStartDefinition.create(V(a0))
    ei.setDistanceExtent(False,V(a1-a0))
    f=c.features.extrudeFeatures.add(ei); b=f.bodies.item(0)
    bb=b.boundingBox; idx={'x':0,'y':1,'z':2}[axis]
    lo=bb.minPoint.asArray()[idx]
    if abs(lo-min(a0,a1))>1e-3:
        f.deleteMe()
        ei=c.features.extrudeFeatures.createInput(prof,NEW)
        ei.startExtent=adsk.fusion.OffsetStartDefinition.create(V(-a0))
        ei.setDistanceExtent(False,V(-(a1-a0)))
        f=c.features.extrudeFeatures.add(ei); b=f.bodies.item(0)
    if name: b.name=name
    return b
def bbs(b):
    bb=b.boundingBox; return [round(v*10,1) for v in bb.minPoint.asArray()],[round(v*10,1) for v in bb.maxPoint.asArray()]
