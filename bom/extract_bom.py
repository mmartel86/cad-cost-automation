"""Extrae la explosión de insumos de un diseño de Fusion 360 a CSV.

Recorre todos los cuerpos visibles del ensamble (con sus ocurrencias), y por cada uno
registra componente, cuerpo, material, volumen, masa y caja envolvente (mm). Los cuerpos
con el mismo nombre y dimensiones se agrupan como una sola partida con cantidad.

Uso: Utilidades > Scripts y complementos > ejecutar; o vía el MCP de Fusion (execute_python).
Salida: ~/Desktop/<documento>_BOM.csv
"""
import adsk.core, adsk.fusion, csv, os
from collections import OrderedDict

def run(context=None):
    app = adsk.core.Application.get()
    des = adsk.fusion.Design.cast(app.activeProduct)
    rows = OrderedDict()

    def add(comp_name, body):
        if not body.isSolid or not body.isVisible:
            return
        bb = body.boundingBox
        dims = sorted(round((bb.maxPoint.asArray()[i] - bb.minPoint.asArray()[i]) * 10, 1) for i in range(3))
        pp = body.physicalProperties
        key = (comp_name, body.name, tuple(dims))
        r = rows.setdefault(key, {
            "Componente": comp_name, "Cuerpo": body.name,
            "Material": body.material.name if body.material else "",
            "Medidas mm (min x med x max)": " x ".join(f"{d:g}" for d in dims),
            "Volumen cm3": round(pp.volume, 1), "Masa kg": round(pp.mass, 3), "Cantidad": 0})
        r["Cantidad"] += 1

    for b in des.rootComponent.bRepBodies:
        add(des.rootComponent.name, b)
    for occ in des.rootComponent.allOccurrences:
        if not occ.isVisible:
            continue
        for b in occ.bRepBodies:  # proxies: one per occurrence
            add(occ.component.name, b)

    out = os.path.expanduser(f"~/Desktop/{app.activeDocument.name}_BOM.csv")
    with open(out, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=list(next(iter(rows.values())).keys()) + ["Masa total kg"])
        w.writeheader()
        for r in rows.values():
            w.writerow({**r, "Masa total kg": round(r["Masa kg"] * r["Cantidad"], 3)})
    print(f"{len(rows)} partidas -> {out}")

if __name__ == "__main__":
    run()
