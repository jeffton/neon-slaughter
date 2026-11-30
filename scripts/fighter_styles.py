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

    seam = [40, 44, 39] if marshal else [55, 34, 51]
    cloth = [135, 129, 76] if marshal else [215, 192, 159]
    pants = [68, 79, 64] if marshal else [108, 42, 69]
    trim = [215, 217, 169] if marshal else [242, 213, 165]
    inset = [100, 108, 72] if marshal else [151, 65, 87]
    arm_center = 1.447 if marshal else 1.385
    shirt_top = (1.554 if marshal else 1.465) + 0.60 * ax
    hem = 0.955 + 0.36 * np.maximum(0, 0.10 - ax) if marshal else 1.096 - 0.18 * x
    jacket = (y > hem) & (y < np.minimum(arm_center + 0.15, shirt_top)) & (ax < 0.74 if marshal else ax < 0.65)
    arm = jacket & (ax > (0.22 if marshal else 0.192))
    paint(y < hem, pants)
    paint((y < hem) & (ax > (0.144 if marshal else 0.137)), inset)
    paint((y < hem) & (ax > 0.14) & (abs(z + 0.04) < 0.005), inset)
    paint(jacket & (y < hem + 0.039), seam)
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
    if marshal:
        tab = (ax > 0.099) & (ax < 0.207) & (y > 0.960) & (y < 1.102)
        paint(tab, inset)
        paint(tab & (y > 1.076), seam)
        paint(tab & (abs(y - 1.080) < 0.004), trim)
        tape = jacket & ~front & (y > 1.292) & (y < 1.327) & (ax < 0.189)
        paint(tape, trim)
    else:
        panel = jacket & ~front & (ax < 0.141) & (abs(y - 1.263 + 0.25 * x) < 0.065)
        paint(panel, inset)
        paint(panel & (abs(y - 1.256 + 0.25 * x) < 0.009) & (ax < 0.079), trim)
        paint((y > hem - 0.033) & (y < hem) & (opening < 0.026) & front, trim)
    paint((y > 0.42) & (y < 0.62) & front & (abs(ax - 0.106) < 0.072), inset)
    boot = 0.22 if marshal else 0.31
    paint(y < boot, seam)
    paint((y < boot + 0.011) & (y > boot - 0.033), inset if marshal else cloth)
    paint((y < 0.11) & (z > 0.035), [46, 51, 47] if marshal else [60, 43, 61])
    paint(y < 0.012, [36, 41, 37] if marshal else [43, 32, 45])
    paint((y > 0.012) & (y < 0.021), [81, 81, 68] if marshal else [104, 80, 96])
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
        coat = np.exp(-((y - 1.12) / 0.15) ** 4) * np.exp(-(ax / 0.21) ** 6)
        q[:, 2] += np.tanh(z * 25) * 0.015 * coat
        hip = np.exp(-((y - 1.018) / 0.074) ** 4 - ((ax - 0.173) / 0.085) ** 4)
        q[:, 0] += np.sign(x) * 0.035 * hip
        q[:, 2] += np.tanh(z * 25) * 0.020 * hip
        trouser = np.exp(-((y - 0.69) / 0.36) ** 4) * np.clip((ax - 0.008) / 0.035, 0, 1)
        q[:, 0] += (x - np.sign(x) * 0.10) * trouser * 0.42
        q[:, 2] += (z + 0.025) * trouser * 0.20
    else:
        sleeve = np.exp(-((ax - 0.39) / 0.16) ** 4)
        q[:, 1] += (y - 1.362) * sleeve * 0.46
        q[:, 2] += (z + 0.019) * sleeve * 0.35
        blouson = np.exp(-((y - 1.19) / 0.105) ** 4 - (ax / 0.166) ** 8)
        q[:, 0] += x * 0.145 * blouson
        q[:, 2] += np.tanh(z * 27) * 0.023 * blouson
        jogger = np.exp(-((y - 0.63) / 0.27) ** 4) * np.clip((ax - 0.013) / 0.035, 0, 1)
        q[:, 0] += (x - np.sign(x) * 0.101) * jogger * 0.22
        q[:, 2] += (z + 0.012) * jogger * 0.14
        cuff = np.exp(-((y - 0.278) / 0.082) ** 4)
        q[:, 0] += (x - np.sign(x) * 0.106) * cuff * 0.25
        q[:, 2] += (z + 0.014) * cuff * 0.22
    shape_boot(points, q, 0.128 if marshal else 0.119)
    q[:, 1] = np.maximum(-0.003, q[:, 1])
    return q


def shape_boot(points, output, center):
    x, y, z = points.T
    inside = abs(x) - center
    toe = np.clip((0.078 - y) / 0.04, 0, 1) * np.clip((z - 0.05) / 0.04, 0, 1)
    round_edge = 0.153 - 5.5 * inside ** 2
    output[:, 0] += np.sign(x) * inside * 0.25 * toe
    output[:, 2] += (round_edge - z) * 0.88 * toe
    output[:, 1] += 0.028 * toe * np.clip(y / 0.014, 0, 1)


def fit_clothes(points, normals, style, body):
    # Transport normals with the differential of the fit, keeping the source's smooth seams.
    step = 0.0001
    jacobian = np.stack([(deform(points + d, style, body) - deform(points - d, style, body)) / (2 * step)
                         for d in step * np.eye(3)], axis=1)
    jacobian[:, 1, 1] = np.maximum(0.01, jacobian[:, 1, 1])
    normal = np.linalg.solve(jacobian, normals[..., None])[..., 0]
    normals[:] = normal / np.linalg.norm(normal, axis=1, keepdims=True)
    points[:] = deform(points, style, body)
