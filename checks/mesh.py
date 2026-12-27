"""Headless Blender smoke test. Input is only the reconstructed occupancy grid."""
import bpy
import bmesh
import json
from pathlib import Path
import sys

directory = Path(sys.argv[sys.argv.index("--") + 1])
occupied = {tuple(p) for p in json.loads((directory / "occupancy.json").read_text())}
verts, faces, ids = [], [], {}

def index(v):
    if v not in ids:
        ids[v] = len(verts)
        verts.append(((v[0] - 16) / 16, (v[1] - 16) / 16, (v[2] - 4) / 16))
    return ids[v]

for p in sorted(occupied):
    for axis in range(3):
        for sign in (-1, 1):
            neighbor = list(p)
            neighbor[axis] += sign
            if tuple(neighbor) in occupied:
                continue
            quad = []
            for a,b in [(0,0), (1,0), (1,1), (0,1)]:
                corner = list(p)
                corner[axis] += int(sign > 0)
                corner[(axis+1)%3] += a
                corner[(axis+2)%3] += b
                quad.append(index(tuple(corner)))
            faces.append(quad if sign > 0 else quad[::-1])

bpy.ops.wm.read_factory_settings(use_empty=True)
mesh = bpy.data.meshes.new("Reconstructed")
mesh.from_pydata(verts, [], faces)
mesh.update()
if mesh.validate():
    raise ValueError("invalid mesh")
obj = bpy.data.objects.new("Silhouette_Hull", mesh)
bpy.context.scene.collection.objects.link(obj)
target = str(directory / "hull.glb")
if "FINISHED" not in bpy.ops.export_scene.gltf(filepath=target, export_format="GLB"):
    raise RuntimeError("GLB export failed")
bpy.ops.wm.read_factory_settings(use_empty=True)
if "FINISHED" not in bpy.ops.import_scene.gltf(filepath=target):
    raise RuntimeError("GLB import failed")
loaded, = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bm = bmesh.new()
bm.from_mesh(loaded.data)
# glTF can split vertices along normal seams. Weld only in the validator.
bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.000001)
info = dict(blender=bpy.app.version_string, triangles=len(bm.faces),
            nonManifoldEdgesAfterWeld=sum(not edge.is_manifold for edge in bm.edges),
            cubicMeters=bm.calc_volume(signed=True))
bm.free()
if (info["nonManifoldEdgesAfterWeld"] or info["triangles"] != 2 * len(faces)
        or abs(info["cubicMeters"] - len(occupied) / 4096) > 1e-6):
    raise RuntimeError(str(info))
(directory / "blender.json").write_text(json.dumps(info))
