import numpy as np

FIGHTERS = {
    'riveter': ('Male', 'SimpleParted', ([5, 4, 10], [0.45, 0.35, 0.33])),
    'marshal': ('Male', 'Buzzed', ([25, 25, 27], [0.29, 0.31, 0.32])),
    'tech': ('Female', 'Buns', ([30, 13, 12], [0.61, 0.31, 0.24])),
}


def dye_hair(rgb, style):
    base, gain = FIGHTERS[style][2]
    return rgb.mean(axis=2, keepdims=True) * gain + base


def uniform(rgb, coords, style):
    x, y, z = coords.transpose(2, 0, 1)
    ax = abs(x)
    front = z > 0
    marshal = style == 'marshal'
    skin = rgb * ([0.80, 0.66, 0.58] if marshal else [1.12, 1.06, 1.01])
    neutral = rgb.mean(axis=2)

    def paint(mask, color, wear=0.18):
        skin[mask] = np.asarray(color) + (neutral[mask] - 125)[:, None] * wear

    seam = [40, 44, 39] if marshal else [51, 27, 51]
    cloth = [137, 132, 70] if marshal else [162, 62, 98]
    pants = [71, 80, 66] if marshal else [112, 47, 83]
    trim = [205, 210, 158] if marshal else [245, 185, 154]
    inset = [108, 112, 72] if marshal else [118, 47, 85]
    arm_center = 1.447 if marshal else 1.385
    shirt_top = (1.554 if marshal else 1.465) + 0.60 * ax
    jacket = (y > 1.008) & (y < np.minimum(arm_center + 0.15, shirt_top)) & (ax < 0.74 if marshal else ax < 0.65)
    arm = jacket & (ax > (0.22 if marshal else 0.192))
    paint(y < 1.008, pants)
    paint((y < 1.008) & (ax > (0.144 if marshal else 0.137)), inset)
    paint((y < 1.008) & (ax > 0.14) & (abs(z + 0.04) < 0.005), trim)
    paint(jacket, cloth)
    yoke = (1.375 if marshal else 1.280) + x * (0.24 if marshal else -0.43)
    paint(jacket & (y > yoke) & ~arm, inset)
    paint(jacket & (abs(y - yoke) < (0.011 if marshal else 0.020)) & ~arm, trim)
    paint(arm & (ax > (0.66 if marshal else 0.57)), inset)
    paint(arm & (ax > (0.70 if marshal else 0.61)), seam)
    paint(arm & (abs(ax - (0.674 if marshal else 0.599)) < 0.008), trim)
    paint(arm & (abs(ax - (0.32 if marshal else 0.28)) < 0.020), inset)
    paint(jacket & (y > shirt_top - 0.045), seam)
    opening = abs(x - (0 if marshal else 0.017 + 0.19 * (y - 1.07)))
    paint(jacket & front & (opening < 0.014), seam)
    paint(jacket & front & (opening < 0.004), trim)
    pocket = front & jacket & (x > (0.050 if marshal else -0.135)) & (x < (0.142 if marshal else -0.045))
    paint(pocket & (y > 1.17) & (y < 1.28), inset)
    paint(pocket & (abs(y - 1.28 - (ax - 0.09) * 0.4) < 0.014), trim)
    paint(jacket & ~front & (ax < 0.05) & (abs(y - 1.25) < 0.020), seam)
    paint(jacket & ~front & (ax < 0.038) & (abs(y - 1.25 - x * 0.36) < 0.009), trim)
    paint((y > 0.98) & (y < 1.045) & (ax < 0.205), seam)
    paint((y > 0.99) & (y < 1.033) & (opening < 0.026) & front, trim)
    paint((y > 0.42) & (y < 0.62) & front & (abs(ax - 0.106) < 0.072), inset)
    paint((y > 0.22) & (y < 0.245), inset)
    paint(y < (0.24 if marshal else 0.15), seam)
    paint((y < 0.11) & (z > 0.044), [59, 64, 54] if marshal else [74, 55, 77])
    paint(y < 0.009, [29, 34, 31] if marshal else [36, 29, 40])
    paint((abs(y - 0.028) < 0.007) & (z > 0.016), [99, 104, 77] if marshal else [128, 97, 117])
    paint((ax > (0.775 if marshal else 0.694)) & (y > 1.20), seam)
    return skin


def deform(points, style, body):
    x, y, z = points.T
    ax = abs(x)
    marshal = style == 'marshal'
    head = np.clip((y - 1.56) / 0.06, 0, 1)
    chin = np.exp(-((y - 1.604) / 0.051) ** 2) * np.clip(z / 0.092, 0, 1)
    q = points.copy()
    if marshal:
        q[:, 0] += x * (0.023 * head + 0.18 * chin)
        q[:, 2] += 0.015 * chin
        q[:, 2] -= 0.011 * np.exp(-((y - 1.677) / 0.032) ** 2) * np.exp(-(x / 0.022) ** 2) * np.clip(z / 0.1, 0, 1)
    if not body:
        return q
    if marshal:
        upper = np.exp(-((ax - 0.307) / 0.131) ** 2)
        sleeve = upper + 0.29 * np.exp(-((ax - 0.675) / 0.098) ** 2)
        q[:, 1] += (y - 1.449) * sleeve * 0.08
        q[:, 2] += (z + 0.012) * sleeve * 0.12
        coat = np.exp(-((y - 1.21) / 0.18) ** 4) * np.exp(-(ax / 0.23) ** 6)
        q[:, 2] += np.tanh(z * 25) * 0.010 * coat
        trouser = np.exp(-((y - 0.69) / 0.36) ** 4) * np.clip((ax - 0.008) / 0.035, 0, 1)
        q[:, 0] += (x - np.sign(x) * 0.10) * trouser * 0.42
        q[:, 2] += (z + 0.025) * trouser * 0.20
    else:
        sleeve = np.exp(-((ax - 0.33) / 0.123) ** 4)
        q[:, 1] += (y - 1.362) * sleeve * 0.41
        q[:, 2] += (z + 0.019) * sleeve * 0.32
        jogger = np.exp(-((y - 0.67) / 0.29) ** 4) * np.clip((ax - 0.013) / 0.035, 0, 1)
        q[:, 0] += (x - np.sign(x) * 0.101) * jogger * 0.35
        q[:, 2] += (z + 0.012) * jogger * 0.19
    shape_boot(points, q, 0.128 if marshal else 0.119)
    q[:, 1] = np.maximum(-0.003, q[:, 1])
    return q


def shape_boot(points, output, center):
    x, y, z = points.T
    inside = abs(x) - center
    toe = np.clip((0.08 - y) / 0.05, 0, 1) * np.clip((z - 0.064) / 0.047, 0, 1)
    round_edge = 0.147 - 3.5 * inside ** 2
    output[:, 0] += np.sign(x) * inside * 0.16 * toe
    output[:, 2] += (round_edge - z) * 0.65 * toe
    output[:, 1] += 0.025 * toe * np.clip(y / 0.02, 0, 1)


def fit_clothes(points, normals, style, body):
    # Transport normals with the differential of the fit, keeping the source's smooth seams.
    step = 0.0001
    jacobian = np.stack([(deform(points + d, style, body) - deform(points - d, style, body)) / (2 * step)
                         for d in step * np.eye(3)], axis=1)
    jacobian[:, 1, 1] = np.maximum(0.01, jacobian[:, 1, 1])
    normal = np.linalg.solve(jacobian, normals[..., None])[..., 0]
    normals[:] = normal / np.linalg.norm(normal, axis=1, keepdims=True)
    points[:] = deform(points, style, body)
