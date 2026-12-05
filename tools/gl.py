import json,struct,base64,numpy as np
def load(path):
    if path.endswith('.json') or path.endswith('.gltf'):
        j=json.load(open(path)); b=j['buffers'][0]['uri']; bin=base64.b64decode(b[b.index(',')+1:])
    else:
        d=open(path,'rb').read(); jl=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+jl]); bin=d[28+jl:]
    return j,bin
CT={5126:np.float32,5123:np.uint16,5125:np.uint32,5121:np.uint8,5122:np.int16,5120:np.int8}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def acc(j,bin,i):
    a=j['accessors'][i]; bv=j['bufferViews'][a['bufferView']]; dt=CT[a['componentType']]; n=NC[a['type']]
    off=bv.get('byteOffset',0)+a.get('byteOffset',0); stride=bv.get('byteStride',0)
    item=np.dtype(dt).itemsize*n
    if stride and stride!=item:
        raw=np.frombuffer(bin,np.uint8,a['count']*stride,off).reshape(a['count'],stride)[:,:item].copy()
        arr=raw.view(dt).reshape(a['count'],n)
    else:
        arr=np.frombuffer(bin,dt,a['count']*n,off).reshape(a['count'],n)
    if a.get('normalized'):
        arr=arr.astype(np.float32)/np.iinfo(dt).max
    return arr
