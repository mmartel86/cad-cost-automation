def _ptm(axis,a,u,v):
    if axis=='x': return P(a/10,u/10,v/10)
    if axis=='y': return P(u/10,a/10,v/10)
    return P(u/10,v/10,a/10)
def cyl(c, axis, a0, a1, u, v, d, name=None, op=None, target=None):
    lo,hi=min(a0,a1),max(a0,a1)
    pl=_plane(c,axis,0)
    sk=c.sketches.add(pl); sk.isLightBulbOn=False
    sk.sketchCurves.sketchCircles.addByCenterRadius(sk.modelToSketchSpace(_ptm(axis,0,u,v)),d/20)
    prof=sk.profiles.item(0)
    op=op or NEW
    for sgn in (1,-1):
        ei=c.features.extrudeFeatures.createInput(prof,op)
        if target is not None: ei.participantBodies=[target]
        ei.startExtent=adsk.fusion.OffsetStartDefinition.create(V(sgn*lo/10))
        ei.setDistanceExtent(False,V(sgn*(hi-lo)/10))
        f=c.features.extrudeFeatures.add(ei)
        if op!=NEW: return f
        b=f.bodies.item(0); idx={'x':0,'y':1,'z':2}[axis]
        if abs(b.boundingBox.minPoint.asArray()[idx]*10-lo)<0.1:
            if name: b.name=name
            return b
        f.deleteMe()
def sq(c, axis, a0, a1, u, v, w, name):
    return prism(c, axis, min(a0,a1), max(a0,a1), u-w/2, u+w/2, v-w/2, v+w/2, 0, name)
