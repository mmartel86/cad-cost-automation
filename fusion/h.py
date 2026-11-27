import adsk.core, adsk.fusion
app=adsk.core.Application.get()
des=adsk.fusion.Design.cast(app.activeProduct)
r=des.rootComponent
AX={'x':0,'y':1,'z':2}
def occ(name):
    for o in r.allOccurrences:
        if o.name==name: return o
    raise Exception("no occ "+name)
def bbox(o):
    bb=o.boundingBox
    return [round(bb.minPoint.x*10,1),round(bb.minPoint.y*10,1),round(bb.minPoint.z*10,1)],[round(bb.maxPoint.x*10,1),round(bb.maxPoint.y*10,1),round(bb.maxPoint.z*10,1)]
def size(o):
    a,b=bbox(o); return [round(b[i]-a[i]) for i in range(3)]
def endfaces(o, axis, sign=1):
    i=AX[axis]; out=[]
    for b0 in o.component.bRepBodies:
        b=b0.createForAssemblyContext(o)
        bb=b.boundingBox; v=[bb.maxPoint.x,bb.maxPoint.y,bb.maxPoint.z] if sign>0 else [bb.minPoint.x,bb.minPoint.y,bb.minPoint.z]
        for f in b.faces:
            if f.geometry.surfaceType!=0: continue
            ok,n=f.evaluator.getNormalAtPoint(f.pointOnFace); nv=[n.x,n.y,n.z]
            p=f.pointOnFace; pv=[p.x,p.y,p.z]
            if nv[i]*sign>0.999 and abs(pv[i]-v[i])<1e-4: out.append(f)
    return out
def extend(name, axis, delta_mm, sign=1):
    o=occ(name); fs=endfaces(o,axis,sign)
    if not fs: return f"{name}: no faces"
    c=o.component
    inp=c.features.offsetFacesFeatures.createInput([f.nativeObject for f in fs], adsk.core.ValueInput.createByReal(delta_mm/10))
    ft=c.features.offsetFacesFeatures.add(inp)
    return f"{name}: {len(fs)} faces health={ft.healthState} -> {size(o)}"
def move(name, dx=0, dy=0, dz=0):
    o=occ(name)
    m=o.transform2
    t=m.translation; t.x+=dx/10; t.y+=dy/10; t.z+=dz/10
    m.translation=t
    o.transform2=m
    return f"{name} -> {bbox(o)}"
