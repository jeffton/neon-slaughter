import numpy as np


def append(model, index, extra):
    source = model.doc['accessors'][index]
    data = np.concatenate((model.attribute(index), extra.astype(model.attribute(index).dtype)))
    raw = data.tobytes()
    padding = b'\0' * (-len(model.data) % 4)
    view = len(model.doc['bufferViews'])
    model.doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(model.data) + len(padding), 'byteLength': len(raw)})
    model.data = model.data + padding + raw
    accessor = {**source, 'bufferView': view, 'byteOffset': 0, 'count': len(data)}
    if 'min' in source:
        accessor['min'] = data.min(axis=0).tolist()
        accessor['max'] = data.max(axis=0).tolist()
    model.doc['accessors'].append(accessor)
    return len(model.doc['accessors']) - 1


def boot_shell(side, center, full_width):
    profile = [(0.006, 0.027, 0.025, 0.060), (0.024, full_width, 0.004, 0.066),
               (0.061, full_width, 0.002, 0.061), (0.104, full_width * 0.92, 0.004, 0.057),
               (0.129, full_width * 0.75, 0.008, 0.055), (0.145, full_width * 0.56, 0.014, 0.047),
               (0.150, full_width * 0.38, 0.020, 0.041)]
    segments = 12
    points, faces = [], []
    for i, (z, width, low, high) in enumerate(profile):
        for j in range(segments):
            angle = j * 2 * np.pi / segments
            c, s = np.cos(angle), np.sin(angle)
            points.append([side * (center - 0.018 * z / 0.15) + width * np.sign(c) * abs(c) ** 0.68,
                           (low + high) * 0.5 + (high - low) * 0.5 * np.sign(s) * abs(s) ** 0.60, z])
            if i:
                a, b = (i - 1) * segments + j, (i - 1) * segments + (j + 1) % segments
                faces.extend([[a, b, a + segments], [b, b + segments, a + segments]])
    for front in [False, True]:
        z, _, low, high = profile[-1 if front else 0]
        cap = len(points)
        points.append([side * (center - 0.018 * z / 0.15), (low + high) * 0.5, z + (0.001 if front else -0.001)])
        start = segments * (len(profile) - 1) if front else 0
        for j in range(segments):
            pair = [start + j, start + (j + 1) % segments]
            faces.append([cap, *pair] if front else [cap, *reversed(pair)])
    return np.asarray(points), np.asarray(faces)


def surface_normals(points, faces):
    p, q, r = points[faces].transpose(1, 0, 2)
    normals = np.zeros_like(points)
    axis = np.cross(q - p, r - p)
    for i in range(3):
        np.add.at(normals, faces[:, i], axis)
    return normals / np.linalg.norm(normals, axis=1, keepdims=True)


def cover_toes(model, style):
    primitive = model.doc['meshes'][2]['primitives'][0]
    attrs = primitive['attributes']
    body = model.attribute(attrs['POSITION'])
    body_uv = model.attribute(attrs['TEXCOORD_0'])
    center = 0.128 if style == 'tech' else 0.135
    width = 0.056 if style == 'tech' else 0.057
    x, y, z = body.copy().T
    shell_weight = (z > 0.046) * np.clip((0.087 - y) / 0.032, 0, 1)
    taper = np.clip((z - 0.046) / 0.050, 0, 1) * shell_weight
    sole = np.clip((z - 0.041) / 0.055, 0, 1) * shell_weight
    mid = np.sign(x) * (center - 0.018 * np.clip(z / 0.15, 0, 1))
    body[:, 0] = x + (mid - x) * taper * 0.60
    body[:, 1] = y + (0.027 - y) * sole * 0.91
    body[:, 2] = z - np.maximum(0, z - 0.100) * taper * 0.52
    joints = [model.doc['nodes'][i]['name'] for i in model.doc['skins'][0]['joints']]
    indexes = []
    stream = {name: [] for name in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0')}
    offset = len(body)
    for side, suffix in [(-1, 'r'), (1, 'l')]:
        points, faces = boot_shell(side, center, width)
        count = len(points)
        indexes.append(faces.reshape(-1, 1) + offset)
        offset += len(points)
        target_x = side * center
        foot = np.argmin((x - target_x) ** 2 + (y - 0.052) ** 2 + (z - 0.040) ** 2)
        outsole = np.argmin((x - target_x) ** 2 + (y - 0.002) ** 2 + (z - 0.044) ** 2)
        fore = np.clip((points[:, 2] - 0.056) / 0.049, 0, 1)
        weights = np.zeros((count, 4))
        weights[:, 0], weights[:, 1] = 1 - fore, fore
        bone_indices = [joints.index('foot_' + suffix), joints.index('ball_' + suffix), 0, 0]
        stream['POSITION'].append(points)
        stream['NORMAL'].append(surface_normals(points, faces))
        stream['TEXCOORD_0'].append(np.where(points[:, 1, None] > 0.022, body_uv[foot], body_uv[outsole]))
        stream['JOINTS_0'].append(np.tile(bone_indices, (count, 1)))
        stream['WEIGHTS_0'].append(weights)
    for name, items in stream.items():
        attrs[name] = append(model, attrs[name], np.concatenate(items))
    primitive['indices'] = append(model, primitive['indices'], np.concatenate(indexes))
