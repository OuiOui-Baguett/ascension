# VRM 0.x (VRoid) -> modèle de héros du jeu : un seul maillage skinné (5 primitives),
# atlas de textures unique, animations KayKit retargetées sur le squelette VRoid.
# usage: python3 tools/vrm2hero.py AvatarSample_F.vrm public/kit/heroes/anims.json public/kit/heroes Anime_F
import sys, io, json, base64, struct
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gl import load, acc
import numpy as np
from PIL import Image

VRM, SRC, OUTDIR, NAME = sys.argv[1:5]
ATL = 2048
EXPR = {}

# ---------------- quaternions (x, y, z, w) ----------------
def qmul(a, b):
    a = np.asarray(a, float); b = np.asarray(b, float)
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx,
                     aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz], -1)
def qinv(q): return np.asarray(q, float) * np.array([-1, -1, -1, 1.])
def qrot(q, v):
    v = np.asarray(v, float); qv = np.concatenate([v, np.zeros(v.shape[:-1] + (1,))], -1)
    return qmul(qmul(q, qv), qinv(q))[..., :3]
def qbetween(u, v):
    u = np.asarray(u, float) / np.linalg.norm(u); v = np.asarray(v, float) / np.linalg.norm(v)
    q = np.array([*np.cross(u, v), 1 + np.dot(u, v)]); return q / np.linalg.norm(q)
def qaxis(ax, ang):
    ax = np.asarray(ax, float); ax = ax / np.linalg.norm(ax); return np.array([*(ax * np.sin(ang / 2)), np.cos(ang / 2)])
def qnorm(q): return q / np.linalg.norm(q, axis=-1, keepdims=True)
def qcont(q):  # continuité de signe image par image
    q = q.copy()
    for i in range(1, len(q)):
        if np.dot(q[i], q[i - 1]) < 0: q[i] = -q[i]
    return q

R = np.array([0, 1., 0, 0])  # VRM 0.x regarde -Z, KayKit +Z : demi-tour

# ---------------- source (KayKit) ----------------
sj, sb = load(SRC)
SN = sj['nodes']; sidx = {n['name']: i for i, n in enumerate(SN)}; spar = {}
for i, n in enumerate(SN):
    for c in n.get('children', []): spar[c] = i
def srest(i): n = SN[i]; return np.array(n.get('rotation', [0, 0, 0, 1.])), np.array(n.get('translation', [0, 0, 0.]))
def sfk(i, loc, memo):
    """rotation et position monde (T,4),(T,3) ; loc(i) -> (rot, pos) locales"""
    if i in memo: return memo[i]
    r, t = loc(i)
    if SN[i]['name'] == 'root': t = np.zeros_like(t)  # le jeu retire le déplacement de la racine
    if i in spar:
        pr, pp = sfk(spar[i], loc, memo); out = (qmul(pr, r), pp + qrot(pr, t))
    else: out = (r, t)
    memo[i] = out; return out
rest_memo = {}
def rest_loc(i): r, t = srest(i); return r[None], t[None]
def SW(name): return sfk(sidx[name], rest_loc, rest_memo)

# ---------------- cible (VRM) ----------------
vj, vb = load(VRM)
VN = vj['nodes']; vidx = {n['name']: i for i, n in enumerate(VN)}; vpar = {}
for i, n in enumerate(VN):
    for c in n.get('children', []): vpar[c] = i
def vrest(i): n = VN[i]; return np.array(n.get('rotation', [0, 0, 0, 1.]), float), np.array(n.get('translation', [0, 0, 0.]), float)
# repère commun = repère KayKit : la racine VRM tourne de 180°
VN[vidx['Root']]['rotation'] = R.tolist()
def vfk_rest(i):
    r, t = vrest(i)
    if i in vpar: pr, pp = vfk_rest(vpar[i]); return qmul(pr, r), pp + qrot(pr, t)
    return r, t

MAP = {'hips': 'J_Bip_C_Hips', 'spine': 'J_Bip_C_Spine', 'chest': 'J_Bip_C_UpperChest', 'head': 'J_Bip_C_Head'}
for s, S in (('l', 'L'), ('r', 'R')):
    MAP.update({f'upperarm.{s}': f'J_Bip_{S}_UpperArm', f'lowerarm.{s}': f'J_Bip_{S}_LowerArm', f'hand.{s}': f'J_Bip_{S}_Hand',
                f'upperleg.{s}': f'J_Bip_{S}_UpperLeg', f'lowerleg.{s}': f'J_Bip_{S}_LowerLeg', f'foot.{s}': f'J_Bip_{S}_Foot', f'toes.{s}': f'J_Bip_{S}_ToeBase'})
CHILD = {}  # alignement des directions d'os (poses de repos un peu différentes)
for s, S in (('l', 'L'), ('r', 'R')):
    CHILD[f'upperarm.{s}'] = (f'lowerarm.{s}', f'J_Bip_{S}_LowerArm'); CHILD[f'lowerarm.{s}'] = (f'hand.{s}', f'J_Bip_{S}_Hand')
    CHILD[f'upperleg.{s}'] = (f'lowerleg.{s}', f'J_Bip_{S}_LowerLeg'); CHILD[f'lowerleg.{s}'] = (f'foot.{s}', f'J_Bip_{S}_Foot')
    CHILD[f'foot.{s}'] = (f'toes.{s}', f'J_Bip_{S}_ToeBase')
TGT_REST = {}
ARM_DOWN = {'upperarm': 16, 'lowerarm': 10, 'hand': 8}
for s, T in MAP.items():
    tr, tp = vfk_rest(vidx[T]); A = np.array([0, 0, 0, 1.])
    if s in CHILD:
        sc, tc = CHILD[s]
        ds = SW(sc)[1][0] - SW(s)[1][0]; dt = vfk_rest(vidx[tc])[1] - tp
        A = qbetween(dt, ds)
    TGT_REST[s] = qmul(A, tr)  # orientation cible quand la source est au repos
    # KayKit = persos trapus, bras écartés du corps : on rabat les bras d'un perso fin
    if s.split('.')[0] in ('upperarm', 'lowerarm', 'hand'):
        side = 1 if s.endswith('.l') else -1  # gauche = +X dans le repère commun
        TGT_REST[s] = qmul(qaxis([0, 0, 1], -side * np.radians(ARM_DOWN.get(s.split('.')[0], 0))), TGT_REST[s])
k_h = vfk_rest(vidx['J_Bip_C_Hips'])[1][1] / SW('hips')[1][0][1]
print('rapport de taille', round(k_h, 3))

# doigts légèrement repliés (repos VRoid = main plate)
for S, sg in (('L', 1), ('R', -1)):
    for f in ('Index', 'Middle', 'Ring', 'Little'):
        for seg, ang in ((1, 18), (2, 34), (3, 26)):
            VN[vidx[f'J_Bip_{S}_{f}{seg}']]['rotation'] = qaxis([0, 0, 1], sg * np.radians(ang + (6 if f == 'Little' else 0))).tolist()
    VN[vidx[f'J_Bip_{S}_Thumb2']]['rotation'] = qaxis([0, 1, 0], -sg * np.radians(14)).tolist()

# ---------------- écriture glTF ----------------
buf = bytearray(); views = []; accs = []
def add_view(data: bytes, target=None):
    while len(buf) % 4: buf.append(0)
    v = {'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(data)}
    if target: v['target'] = target
    buf.extend(data); views.append(v); return len(views) - 1
def add_acc(arr, typ, ctype=5126, target=None, minmax=False, normalized=False):
    arr = np.ascontiguousarray(arr)
    a = {'bufferView': add_view(arr.tobytes(), target), 'componentType': ctype, 'count': int(arr.shape[0]), 'type': typ}
    if normalized: a['normalized'] = True
    if minmax:
        f = arr.reshape(arr.shape[0], -1); a['min'] = f.min(0).tolist(); a['max'] = f.max(0).tolist()
    accs.append(a); return len(accs) - 1

# ---- atlas
def vimg(i):
    bv = vj['bufferViews'][vj['images'][i]['bufferView']]; o = bv.get('byteOffset', 0)
    return Image.open(io.BytesIO(vb[o:o + bv['byteLength']])).convert('RGBA')
REG = {  # matériau VRM -> (x, y, w, h) dans l'atlas
    9: (0, 0, 1024, 1024), 10: (1024, 0, 1024, 1024), 7: (0, 1024, 512, 512), 12: (512, 1024, 512, 512),
    13: (1024, 1024, 256, 512), 14: (1280, 1024, 256, 512), 15: (1536, 1024, 256, 512), 11: (1792, 1024, 256, 256),
    0: (1792, 1280, 256, 256), 1: (0, 1536, 512, 256), 5: (512, 1536, 512, 256), 6: (0, 1792, 512, 256),
    2: (512, 1792, 512, 128), 3: (512, 1920, 512, 128), 4: (1024, 1536, 512, 128)}  # 8 = yeux « > < » (expression cachée) : retirée
atlas = Image.new('RGBA', (ATL, ATL), (0, 0, 0, 0))
for mi, (x, y, w, h) in REG.items():
    m = vj['materials'][mi]; pbr = m['pbrMetallicRoughness']
    im = vimg(vj['textures'][pbr['baseColorTexture']['index']]['source'])
    a = np.asarray(im, np.float32) / 255; f = np.array(pbr.get('baseColorFactor', [1, 1, 1, 1]), np.float32)
    lin = np.where(a[..., :3] <= .04045, a[..., :3] / 12.92, ((a[..., :3] + .055) / 1.055) ** 2.4) * f[:3]  # facteur en linéaire
    a[..., :3] = np.where(lin <= .0031308, lin * 12.92, 1.055 * np.power(np.maximum(lin, 0), 1 / 2.4) - .055)
    if m.get('alphaMode', 'OPAQUE') == 'OPAQUE': a[..., 3] = 1
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
    p = 6  # marge : bord étiré pour éviter les fuites entre zones (mipmaps)
    atlas.paste(im.resize((w + 2 * p, h + 2 * p), Image.LANCZOS), (x - p, y - p))
    atlas.paste(im.resize((w, h), Image.LANCZOS), (x, y))
atlas.save(f'{OUTDIR}/{NAME}_atlas.png', optimize=True)

# ---- maillage fusionné
ROLE = {'face': [7, 0, 1, 5], 'face_blend': [2, 3, 4, 6], 'body': [9, 10, 11], 'hair': [12, 13, 14, 15]}
OUTLINE = [7, 9, 10, 11, 12]  # pas les mèches (cartes fines : le contour y fait des traits noirs)
joints = []; jpos = {}
P, Nn, UV, J, W = [], [], [], [], []
groups = {}  # matériau VRM -> indices dans le tampon fusionné
nv = 0
for node in VN:
    if 'mesh' not in node: continue
    skin = vj['skins'][node['skin']]; ibm = acc(vj, vb, skin['inverseBindMatrices'])
    remap = []
    for k, jn in enumerate(skin['joints']):
        if jn not in jpos: jpos[jn] = len(joints); joints.append((jn, ibm[k]))
        remap.append(jpos[jn])
    remap = np.array(remap)
    bymat = {}
    for p in vj['meshes'][node['mesh']]['primitives']:
        bymat.setdefault(p['material'], []).append(p)
    for mi, prims in bymat.items():
        if mi not in REG: continue
        at = prims[0]['attributes']
        idx = np.concatenate([acc(vj, vb, p['indices']).ravel() for p in prims]).astype(np.int64)
        used, inv = np.unique(idx, return_inverse=True)
        pos = acc(vj, vb, at['POSITION'])[used].astype(np.float32).copy()
        for name, wgt in EXPR.items():  # expression figée dans la pose de repos (léger sourire)
            g = next((g for g in vj['extensions']['VRM']['blendShapeMaster']['blendShapeGroups'] if g['name'] == name), None)
            for bd in (g or {}).get('binds', []):
                if bd['mesh'] == node['mesh'] and prims[0].get('targets'):
                    pos += acc(vj, vb, prims[0]['targets'][bd['index']]['POSITION'])[used] * wgt * bd['weight'] / 100
        nor = acc(vj, vb, at['NORMAL'])[used]; uv = acc(vj, vb, at['TEXCOORD_0'])[used].astype(np.float32).copy()
        jo = remap[acc(vj, vb, at['JOINTS_0'])[used].astype(np.int64)]; we = acc(vj, vb, at['WEIGHTS_0'])[used].astype(np.float32)
        x, y, w, h = REG[mi]; uv[:, 0] = (x + uv[:, 0] * w) / ATL; uv[:, 1] = (y + uv[:, 1] * h) / ATL
        P.append(pos); Nn.append(nor); UV.append(uv); J.append(jo); W.append(we)
        groups[mi] = inv + nv; nv += len(used)
P = np.concatenate(P).astype(np.float32); Nn = np.concatenate(Nn).astype(np.float32); UV = np.concatenate(UV).astype(np.float32)
J = np.concatenate(J); W = np.concatenate(W); W /= np.maximum(W.sum(1, keepdims=True), 1e-6)
print('sommets', nv, 'articulations', len(joints))
assert nv < 65536
aP = add_acc(P, 'VEC3', target=34962, minmax=True); aN = add_acc(Nn, 'VEC3', target=34962)
aU = add_acc(UV, 'VEC2', target=34962); aJ = add_acc(J.astype(np.uint8 if len(joints) < 256 else np.uint16), 'VEC4', 5121 if len(joints) < 256 else 5123, target=34962)
aW = add_acc(np.round(W * 255).astype(np.uint8), 'VEC4', 5121, target=34962, normalized=True)
attrs = {'POSITION': aP, 'NORMAL': aN, 'TEXCOORD_0': aU, 'JOINTS_0': aJ, 'WEIGHTS_0': aW}
prims = []; mats = []
for k, (role, ms) in enumerate(list(ROLE.items()) + [('outline', OUTLINE)]):
    idx = np.concatenate([groups[m] for m in ms]).astype(np.uint16)
    prims.append({'attributes': attrs, 'indices': add_acc(idx, 'SCALAR', 5123, target=34963), 'material': k})
    mat = {'name': role, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': 1}}
    if role != 'outline': mat['pbrMetallicRoughness']['baseColorTexture'] = {'index': 0}
    if role in ('face', 'face_blend'): mat['extensions'] = {'KHR_materials_unlit': {}}
    if role == 'face_blend': mat['alphaMode'] = 'BLEND'
    elif role != 'outline': mat['alphaMode'] = 'MASK'; mat['alphaCutoff'] = .5
    if role in ('body', 'hair', 'face_blend'): mat['doubleSided'] = True
    mats.append(mat)
    print(role, len(idx) // 3, 'triangles')

# ---- noeuds
nodes = []
for i, n in enumerate(VN):
    o = {'name': n['name']}
    for key in ('children', 'translation', 'rotation', 'scale'):
        if key in n: o[key] = n[key]
    nodes.append(o)
av = vidx['Face']; nodes[av]['name'] = 'Avatar'; nodes[av]['mesh'] = 0; nodes[av]['skin'] = 0
hs = len(nodes); hand = vidx['J_Bip_R_Hand']
nodes.append({'name': 'handslot.r', 'translation': [.075, -.02, -.01]})
nodes[hand].setdefault('children', []).append(hs)
ibm = np.stack([m for _, m in joints]).astype(np.float32)
skin = {'joints': [jn for jn, _ in joints], 'inverseBindMatrices': add_acc(ibm, 'MAT4')}

# ---------------- animations ----------------
anims = []
order = [i for i in range(len(VN))]
def depth(i): d = 0
for a in sj['animations']:
    ch = {}
    for c in a['channels']:
        s = a['samplers'][c['sampler']]; ch[(c['target']['node'], c['target']['path'])] = (acc(sj, sb, s['input']).ravel(), acc(sj, sb, s['output']))
    times = np.unique(np.round(np.concatenate([v[0] for v in ch.values()]), 4))
    def samp(key, rest):
        if key not in ch: return np.repeat(rest[None], len(times), 0)
        ti, vo = ch[key]
        if key[1] == 'rotation':
            vo = qcont(vo.astype(float)); out = np.stack([np.interp(times, ti, vo[:, c]) for c in range(4)], -1); return qnorm(out)
        return np.stack([np.interp(times, ti, vo[:, c]) for c in range(3)], -1)
    def loc(i):
        r, t = srest(i); return samp((i, 'rotation'), r), samp((i, 'translation'), t)
    memo = {}
    # cible : rotations monde dans le repère commun, de la racine vers les feuilles
    TW = {}
    def tw(i):
        if i in TW: return TW[i]
        r, t = vrest(i); r = np.array(VN[i].get('rotation', r), float)
        pr = tw(vpar[i]) if i in vpar else np.array([0, 0, 0, 1.])[None]
        TW[i] = qmul(pr, r); return TW[i]
    tgt = {T: s for s, T in MAP.items()}
    def tw_mapped(i):
        if i in TW: return TW[i]
        name = VN[i]['name']
        if name in tgt:
            s = tgt[name]; ws = sfk(sidx[s], loc, memo)[0]; wr = SW(s)[0]
            TW[i] = qmul(qmul(ws, qinv(wr)), TGT_REST[s])
            return TW[i]
        r = np.array(VN[i].get('rotation', [0, 0, 0, 1.]), float)
        pr = tw_mapped(vpar[i]) if i in vpar else np.array([0, 0, 0, 1.])[None]
        TW[i] = qmul(pr, r); return TW[i]
    samplers, channels = [], []
    tacc = add_acc(times.astype(np.float32)[:, None], 'SCALAR', minmax=True)
    for T in MAP.values():
        i = vidx[T]; w = tw_mapped(i); pw = tw_mapped(vpar[i])
        l = qcont(qnorm(np.broadcast_to(qmul(qinv(pw), w), (len(times), 4))))
        samplers.append({'input': tacc, 'output': add_acc(l.astype(np.float32), 'VEC4'), 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': i, 'path': 'rotation'}})
    # bassin : déplacement relatif au repos, à l'échelle du perso
    ps = sfk(sidx['hips'], loc, memo)[1]; ps0 = SW('hips')[1][0]
    hi = vidx['J_Bip_C_Hips']; pr, pp = vfk_rest(vpar[hi]); _, hp0 = vfk_rest(hi)
    pw = hp0 + (ps - ps0) * k_h
    lt = qrot(qinv(pr), pw - pp)
    samplers.append({'input': tacc, 'output': add_acc(lt.astype(np.float32), 'VEC3'), 'interpolation': 'LINEAR'})
    channels.append({'sampler': len(samplers) - 1, 'target': {'node': hi, 'path': 'translation'}})
    anims.append({'name': a['name'], 'samplers': samplers, 'channels': channels})

gl = {'asset': {'version': '2.0', 'generator': 'naufrages vrm2hero',
                'copyright': 'VRoid AvatarSample F (CC0, VRoid Project / pixiv)'},
      'extensionsUsed': ['KHR_materials_unlit'],
      'scene': 0, 'scenes': [{'nodes': [vidx['Root'], av]}],
      'nodes': nodes, 'meshes': [{'name': 'Avatar', 'primitives': prims}], 'skins': [skin],
      'materials': mats, 'textures': [{'source': 0, 'sampler': 0}],
      'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
      'images': [{'uri': f'{NAME}_atlas.png'}], 'animations': anims,
      'accessors': accs, 'bufferViews': views,
      'buffers': [{'byteLength': len(buf), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(bytes(buf)).decode()}]}
json.dump(gl, open(f'{OUTDIR}/{NAME}.json', 'w'), separators=(',', ':'))
print('ok', len(buf), 'octets binaires')
