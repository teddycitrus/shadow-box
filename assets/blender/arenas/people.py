"""Spectator builder on MPFB2: body, clothes, hair and a pose given as bone directions."""
import importlib
import math
import os

import bpy
from mathutils import Matrix, Quaternion, Vector

PKG = 'bl_ext.user_default.mpfb.services.'


def svc(mod, name):
    return getattr(importlib.import_module(PKG + mod), name)


def reset():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures, bpy.data.lights,
                 bpy.data.cameras, bpy.data.node_groups, bpy.data.curves):
        for d in list(coll):
            coll.remove(d)


class Person:
    """One dressed human on the default MPFB rig. Faces -Y in Blender, z up, metres."""

    def __init__(self, mh, spec):
        human = svc('humanservice', 'HumanService')
        self.mh = mh
        self.spec = spec
        race = {'asian': 0.0, 'caucasian': 0.0, 'african': 0.0}
        race[spec['race']] = 1.0
        macro = {'gender': spec['gender'], 'age': spec['age'], 'muscle': spec.get('muscle', 0.5),
                 'weight': spec.get('weight', 0.5), 'proportions': 0.5, 'height': spec.get('height', 0.5),
                 'cupsize': 0.5, 'firmness': 0.5, 'race': race}
        # 0.1 decimetres to metres.
        self.body = human.create_human(macro_detail_dict=macro, scale=0.1)
        self.rig = human.add_builtin_rig(self.body, 'default_no_toes')
        self.parts = [self.body]
        sub = 0
        human.set_character_skin(os.path.join(mh, 'skins', spec['skin'], spec['skin'] + '.mhmat'), self.body, skin_type='GAMEENGINE')
        assets = [('eyes/low-poly/low-poly.mhclo', 'Eyes'), ('eyebrows/eyebrow001/eyebrow001.mhclo', 'Eyebrows')]
        if spec.get('hair'):
            assets.append((f"hair/{spec['hair']}/{spec['hair']}.mhclo", 'Hair'))
        for c in spec['clothes']:
            d = os.path.join(mh, 'clothes', c)
            f = [x for x in os.listdir(d) if x.endswith('.mhclo')][0]
            assets.append((f'clothes/{c}/{f}', 'Clothes'))
        self.kind = {self.body.name: 'skin'}
        for path, kind in assets:
            ob = human.add_mhclo_asset(os.path.join(mh, path), self.body, asset_type=kind, subdiv_levels=sub, material_type='GAMEENGINE')
            self.parts.append(ob)
            self.kind[ob.name] = kind.lower()
        bpy.context.view_layer.update()

    def bone(self, name):
        return self.rig.pose.bones[name]

    def clear(self):
        for b in self.rig.pose.bones:
            b.matrix_basis = Matrix()
        bpy.context.view_layer.update()

    def aim(self, name, direction, roll=0.0):
        """Rotates a bone so it points along direction (armature space), keeping its twist, plus roll in degrees."""
        b = self.bone(name)
        bpy.context.view_layer.update()
        m = b.matrix.copy()
        cur = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
        q = cur.rotation_difference(Vector(direction).normalized())
        r = Quaternion(Vector(direction).normalized(), math.radians(roll))
        rot = (r @ q).to_matrix().to_4x4()
        head = m.translation.copy()
        b.matrix = Matrix.Translation(head) @ rot @ Matrix.Translation(-head) @ m
        bpy.context.view_layer.update()

    def turn(self, name, axis, deg):
        """Rotates a bone about an armature space axis through its head."""
        b = self.bone(name)
        bpy.context.view_layer.update()
        m = b.matrix.copy()
        head = m.translation.copy()
        rot = Matrix.Rotation(math.radians(deg), 4, Vector(axis))
        b.matrix = Matrix.Translation(head) @ rot @ Matrix.Translation(-head) @ m
        bpy.context.view_layer.update()

    def meshes(self):
        """Evaluated copies of all parts with the pose applied, as plain mesh objects."""
        dg = bpy.context.evaluated_depsgraph_get()
        out = []
        for ob in self.parts:
            ev = ob.evaluated_get(dg)
            me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
            n = bpy.data.objects.new('r_' + ob.name, me)
            n.matrix_world = ob.matrix_world.copy()
            n['kind'] = self.kind[ob.name]
            bpy.context.scene.collection.objects.link(n)
            out.append(n)
        return out
