import argparse
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

from fighter_boots import cover_toes
from fighter_styles import FIGHTERS, dye_hair, fit_clothes, uniform


class Model:
    def __init__(self, path):
        self.path = path
        self.doc = json.loads(path.read_text())
        self.data = bytearray((path.parent / self.doc['buffers'][0]['uri']).read_bytes())

    def attribute(self, index):
        accessor = self.doc['accessors'][index]
        view = self.doc['bufferViews'][accessor['bufferView']]
        components = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[accessor['type']]
        dtype = np.dtype({5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[accessor['componentType']])
        return np.ndarray((accessor['count'], components), dtype, self.data,
                          view.get('byteOffset', 0) + accessor.get('byteOffset', 0),
                          (view.get('byteStride', components * dtype.itemsize), dtype.itemsize))

    def paint(self, material_index, transform, size):
        material = self.doc['materials'][material_index]
        binding = material['pbrMetallicRoughness']['baseColorTexture']['index']
        image_index = self.doc['textures'][binding]['source']
        color = Image.open(self.path.parent / self.doc['images'][image_index]['uri']).convert('RGB')
        painted = transform(np.asarray(color.resize((size, size), Image.Resampling.LANCZOS)).astype(float))
        return image_index, Image.fromarray(painted.clip(0, 255).astype(np.uint8))

    def compact_geometry(self):
        doc = self.doc
        attributes = {'POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'}
        accessors, views, data = [], [], bytearray()
        used_accessors, used_views = {}, {}

        def retain(index):
            if index in used_accessors:
                return used_accessors[index]
            accessor = {**doc['accessors'][index]}
            old = accessor['bufferView']
            if old not in used_views:
                view = {**doc['bufferViews'][old]}
                source = view.get('byteOffset', 0)
                data.extend(b'\0' * (-len(data) % 4))
                view['byteOffset'] = len(data)
                data.extend(self.data[source:source + view['byteLength']])
                used_views[old] = len(views)
                views.append(view)
            accessor['bufferView'] = used_views[old]
            used_accessors[index] = len(accessors)
            accessors.append(accessor)
            return used_accessors[index]

        for mesh in doc['meshes']:
            for primitive in mesh['primitives']:
                primitive['attributes'] = {key: retain(i) for key, i in primitive['attributes'].items()
                                           if key in attributes}
                primitive['indices'] = retain(primitive['indices'])
        for skin in doc.get('skins', []):
            skin['inverseBindMatrices'] = retain(skin['inverseBindMatrices'])
        for animation in doc.get('animations', []):
            for sampler in animation['samplers']:
                for key in ('input', 'output'):
                    sampler[key] = retain(sampler[key])
        doc['accessors'], doc['bufferViews'] = accessors, views
        return data

    def pack(self, target, painted):
        doc = self.doc
        data = self.compact_geometry()
        colors = {m['pbrMetallicRoughness']['baseColorTexture']['index'] for m in doc['materials']}
        textures, images = [], []
        remap = {}
        for index in sorted(colors):
            texture = doc['textures'][index]
            image_index = texture['source']
            image = painted.get(image_index)
            if image is None:
                image = Image.open(self.path.parent / doc['images'][image_index]['uri']).convert('RGB')
                image.thumbnail((512, 512), Image.Resampling.LANCZOS)
            with io.BytesIO() as stream:
                image.save(stream, 'JPEG', quality=90, optimize=True)
                photo = stream.getvalue()
            data.extend(b'\0' * (-len(data) % 4))
            images.append({'bufferView': len(doc['bufferViews']), 'mimeType': 'image/jpeg'})
            doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(data), 'byteLength': len(photo)})
            data.extend(photo)
            remap[index] = len(textures)
            textures.append({**texture, 'source': len(images) - 1})
        for m in doc['materials']:
            i = m['pbrMetallicRoughness']['baseColorTexture']['index']
            for field in ['normalTexture', 'occlusionTexture', 'emissiveTexture']:
                m.pop(field, None)
            m['pbrMetallicRoughness'] = {'baseColorTexture': {'index': remap[i]}, 'metallicFactor': 0}
        doc['textures'], doc['images'] = textures, images
        data.extend(b'\0' * (-len(data) % 4))
        doc['buffers'] = [{'byteLength': len(data)}]
        metadata = json.dumps(doc, separators=(',', ':')).encode()
        metadata += b' ' * (-len(metadata) % 4)
        target.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(metadata) + len(data))
                           + struct.pack('<I4s', len(metadata), b'JSON') + metadata
                           + struct.pack('<I4s', len(data), b'BIN\0') + data)


def mask_positions(model, size):
    mesh = model.doc['meshes'][2]['primitives'][0]
    indices = model.attribute(mesh['indices']).reshape(-1, 3)
    pos = model.attribute(mesh['attributes']['POSITION'])
    uv = model.attribute(mesh['attributes']['TEXCOORD_0']) * size - 0.5
    coords = np.zeros((size, size, 3))
    coverage = np.zeros((size, size), dtype=bool)
    for corners in indices:
        abc = uv[corners]
        (a, b, c) = abc
        x, y = np.floor(abc.min(axis=0)).astype(int).clip(0, size - 1)
        u, v = np.ceil(abc.max(axis=0)).astype(int).clip(0, size - 1)
        xx, yy = np.meshgrid(np.arange(x, u + 1), np.arange(y, v + 1))
        ab, ac = b - a, c - a
        area = ab[0] * ac[1] - ab[1] * ac[0]
        if abs(area) < 1e-6:
            continue
        wb = ((xx - a[0]) * ac[1] - (yy - a[1]) * ac[0]) / area
        wc = ((yy - a[1]) * ab[0] - (xx - a[0]) * ab[1]) / area
        inside = (wb >= 0) & (wc >= 0) & (wb + wc <= 1)
        pa, pb, pc = pos[corners]
        coords[yy[inside], xx[inside]] = pa + wb[inside, None] * (pb - pa) + wc[inside, None] * (pc - pa)
        coverage[yy[inside], xx[inside]] = True
    nearest = distance_transform_edt(~coverage, return_distances=False, return_indices=True)
    return coords[tuple(nearest)]


def ramp(values, lo, hi):
    return np.clip((values - lo) / (hi - lo), 0, 1)


def workwear(rgb, coords):
    x, y, z = coords.transpose(2, 0, 1)
    ax = abs(x)
    front = z > 0
    seam = [23, 30, 36]
    denim = [67, 70, 82]
    jacket = [28, 96, 109]
    chalk = [176, 155, 124]
    ochre = [191, 103, 49]
    skin = rgb * [1.09, 1.02, 0.97] + [8, 6, 4]
    cloth = skin.copy()
    neutral = rgb.mean(axis=2)

    def paint(mask, color, wear=0.0):
        cloth[mask] = np.asarray(color) + (neutral[mask] - 126)[:, None] * wear

    pants = y < 1.039
    shin = ax > 0.045
    paint(pants, denim, 0.12)
    outside = ax > 0.136
    paint(pants & outside & (abs(z + 0.048) < 0.010), seam)
    paint(pants & outside & (abs(z + 0.033) < 0.003), [114, 92, 84], 0.20)
    knee = pants & front & (y > 0.39) & (y < 0.66) & (abs(ax - 0.12) < 0.067)
    paint(knee, [48, 52, 65], 0.27)
    paint(knee & ((y < 0.408) | (y > 0.646)), [102, 106, 115], 0.24)
    paint(pants & (y > 0.22) & (y < 0.253), seam)
    paint(y < 0.22, [55, 41, 44], 0.15)
    paint(y < 0.045, seam)
    paint((y < 0.115) & (z > 0.071), [73, 53, 50], 0.15)
    for h in [0.124, 0.149, 0.174]:
        paint(shin & (abs(y - h) < 0.004) & front & (abs(ax - 0.114) < 0.027), chalk)

    neckline = np.where(front, 1.465 + 1.50 * ax, 1.542 + 0.62 * ax)
    sleeve_end = np.where(x > 0, 0.395, 0.365)
    shirt = (y >= 1.035) & (y < np.minimum(1.59, neckline)) & (ax < sleeve_end)
    paint(shirt, [42, 52, 62], 0.22)
    vest = shirt & (ax < 0.167 + 0.14 * (1.48 - y))
    paint(vest, jacket, 0.19)
    paint(vest & (abs(ax - 0.159 - 0.14 * (1.48 - y)) < 0.004), [89, 155, 157])
    paint(shirt & (y > neckline - 0.030) & (ax < 0.101), ochre, 0.24)
    paint(shirt & (ax > sleeve_end - 0.041), [89, 102, 107], 0.27)
    paint(shirt & (ax > sleeve_end - 0.014), seam, 0.24)
    paint(shirt & (x > 0.282) & (x < 0.305), ochre, 0.18)
    yoke = 1.405 + ax * 0.21
    paint(shirt & ~front & (y > yoke), [49, 119, 129], 0.20)
    paint(shirt & ~front & (abs(y - yoke) < 0.006), seam)
    paint(shirt & ~front & (abs(y - yoke - 0.009) < 0.002), [114, 165, 156])
    paint(shirt & ~front & (ax > 0.135) & (ax < 0.145) & (y < yoke), [21, 75, 88], 0.12)
    stamp = shirt & ~front & (ax < 0.078) & (y > 1.31) & (y < 1.37)
    paint(stamp, seam)
    paint(stamp & (ax < 0.070) & (abs(y - 1.34) < 0.022), ochre)
    paint(stamp & (ax < 0.056) & (abs(y - 1.34 + 0.4 * x) < 0.005), chalk)
    paint(vest & front & (ax < 0.011), seam)
    paint(vest & front & (abs(ax - 0.014) < 0.002), chalk)
    strap_center = 0.097 + (y - 1.1) * 0.10
    strap = shirt & front & (x < 0) & (abs(ax - strap_center) < 0.019)
    paint(strap, [80, 48, 42], 0.13)
    paint(strap & (abs(ax - strap_center) > 0.015), [161, 115, 71], 0.15)
    clip = (y > 1.17) & (y < 1.24) & (x < 0) & (abs(ax - strap_center) < 0.024)
    paint(vest & front & clip & (~strap | (y < 1.18) | (y > 1.23)), chalk)
    pouch = front & (x < -0.085) & (x > -0.164) & (y > 0.94) & (y < 1.07)
    paint(pouch, [102, 73, 53], 0.21)
    paint(pouch & (y > 1.028) & (y < 1.042), [170, 121, 74], 0.24)
    pocket = shirt & front & (x > 0.047) & (x < 0.147) & (y > 1.247 - 0.25 * (x - 0.093)) & (y < 1.37)
    paint(pocket, [35, 109, 119], 0.22)
    paint(pocket & (y > 1.357), chalk, 0.24)
    paint(pocket & (x > 0.137), seam)
    paint(vest & front & (x > 0.05) & (x < 0.095) & (abs(y - 1.405) < 0.009), ochre)
    belt = (y > 1.022) & (y < 1.066) & (ax < 0.212)
    paint(belt, [63, 39, 32], 0.14)
    paint(belt & front & (ax < 0.031), ochre)
    paint(belt & front & (ax < 0.023) & (abs(y - 1.044) < 0.013), seam)
    paint((ax > 0.657) & (y > 1.25) & (y < 1.57), seam)
    paint((ax > 0.656) & (ax < 0.688) & (y > 1.25) & (y < 1.57), chalk, 0.17)
    return cloth


def reshape(worker):
    mesh = worker.doc['meshes'][2]['primitives'][0]
    index = mesh['attributes']['POSITION']
    vertices = worker.attribute(index)
    x, y, z = vertices.T
    sign = np.sign(x)
    pants = (1 - ramp(y, 0.92, 1.04)) * ramp(abs(x), 0.006, 0.043) * ramp(y, 0.19, 0.27)
    x += (x - sign * 0.11) * pants * (0.34 + 0.34 * (1 - ramp(y, 0.25, 0.62)))
    z += (z + 0.036) * pants * 0.19
    y[:] = np.maximum(-0.003, y)
    chest = ramp(y, 1.05, 1.15) * (1 - ramp(y, 1.37, 1.52)) * (1 - ramp(abs(x), 0.15, 0.27))
    z -= np.sign(z) * chest * 0.008
    sleeve_x = ramp(abs(x), 0.18, 0.24) * (1 - ramp(abs(x), 0.42, 0.48))
    y -= (y - 1.450) * sleeve_x * 0.07
    z -= (z + 0.028) * sleeve_x * 0.12
    update_bounds(worker, index)
    brows = worker.doc['meshes'][0]['primitives'][0]['attributes']['POSITION']
    bx, by, _bz = worker.attribute(brows).T
    by -= 0.005 * (1 - ramp(abs(bx), 0.022, 0.060))
    update_bounds(worker, brows)


def update_bounds(model, index):
    vertices = model.attribute(index)
    accessor = model.doc['accessors'][index]
    accessor['min'] = vertices.min(axis=0).tolist()
    accessor['max'] = vertices.max(axis=0).tolist()


def loader_paint(rgb):
    mean = rgb.mean(axis=2)
    yellow = (rgb[:, :, 0] - rgb[:, :, 2] > 90) & (rgb[:, :, 1] - rgb[:, :, 2] > 38)
    result = np.stack([mean * 1.26 + 23, mean * 0.90 + 14, mean * 0.72 + 19], axis=2)
    bright = mean > 100
    result[bright] += [20, 7, -2]
    result[yellow] = [255, 220, 108]
    return result


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('base_characters', type=Path)
    cli.add_argument('scifi_essentials', type=Path)
    cli.add_argument('output', type=Path)
    args = cli.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for style in FIGHTERS:
        bake_human(args.base_characters, args.output, style)
    if args.scifi_essentials != Path('-'):
        bot = Model(args.scifi_essentials / 'glTF/Enemy_Trilobite.gltf')
        bot.doc['animations'] = [a for a in bot.doc['animations'] if a['name'] in ('Idle', 'Run', 'TurnOff')]
        bot.pack(args.output / 'yard-loader.glb', dict([bot.paint(0, loader_paint, 1024)]))


def bake_human(base, output, style):
    sex, haircut, _ = FIGHTERS[style]
    worker = Model(base / f'Base Characters/Godot - UE/Superhero_{sex}_FullBody.gltf')
    hair = Model(base / f'Hairstyles/Origin at 0/glTF (Godot)/Hair_{haircut}.gltf')
    pattern = mask_positions(worker, 1024)
    paint = workwear if style == 'riveter' else lambda rgb, coords: uniform(rgb, coords, style)
    fabric = worker.paint(2, lambda colors: paint(colors, pattern), 1024)
    if style == 'riveter':
        reshape(worker)
    else:
        for i, part in enumerate(worker.doc['meshes']):
            attributes = part['primitives'][0]['attributes']
            index = attributes['POSITION']
            fit_clothes(worker.attribute(index), worker.attribute(attributes['NORMAL']), style, i == 2)
            update_bounds(worker, index)
    cover_toes(worker, style)
    hair_index = hair.doc['meshes'][0]['primitives'][0]['attributes']['POSITION']
    vertices = hair.attribute(hair_index)
    if style == 'marshal':
        vertices[:] += (vertices - [0.0, 1.698, -0.017]) * 0.035
    node = hair.doc['nodes'][0]
    if 'scale' in node:
        vertices[:] *= node.pop('scale')
    update_bounds(hair, hair_index)
    dye = lambda rgb: dye_hair(rgb, style)
    worker.pack(output / f'{style}.glb', dict([fabric, worker.paint(0, dye, 512)]))
    hair.pack(output / f'{style}-hair.glb', dict([hair.paint(0, dye, 512)]))


if __name__ == '__main__':
    main()
