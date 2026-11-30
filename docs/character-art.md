# Character art

| Game asset | Source | License |
| --- | --- | --- |
| Riveter, Marshal and Tech | [Quaternius, Universal Base Characters (Standard)](https://quaternius.com/packs/universalbasecharacters.html), `Superhero_Male_FullBody`, `Superhero_Female_FullBody`, `Hair_SimpleParted`, `Hair_Buzzed` and `Hair_Buns` | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Yard loader | [Quaternius, Sci-Fi Essentials Kit (Standard)](https://quaternius.com/packs/scifiessentialskit.html), `Enemy_Trilobite` | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

Both author ZIPs include `License_Standard.txt`. Archive SHA-256:

```text
fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40  Universal Base Characters[Standard].zip
a08346d538aa39fbea9fa492e03620d1860fc6214eedd62a4f5db373ac6fca01  Sci-Fi Essentials Kit[Standard].zip
```

Riveter wears a short-sleeved mechanic's vest and work trousers. Marshal has a buzz cut, reshaped jaw and an olive field jacket with full-length sleeves. Tech wears a plum flight suit with a diagonal yoke and has a double-bun hairstyle. The exporter paints the uniforms onto the source UV atlases and fits the existing weighted meshes to each garment. The yard loader uses the source idle, run, and power-down clips with a repaint and reduced width. Banded lighting, ink outlines and all fighter appearances are cosmetic; the server hit volume is unchanged.

Distant body, eyes, brows and hair use roughly 1,900–2,350 triangles per human. Meshoptimizer weighs normals, UVs and grouped skin influences during simplification. Near and far use the same vertex streams, textures, and animated skeleton; the alternate indices are bundled in the same GLBs. The distant mesh starts at 7.5 m and returns to full detail inside 6.8 m.

With both free standard archives unpacked, use Python with NumPy, Pillow and SciPy:

```sh
python scripts/bake-characters.py \
  'Universal Base Characters[Standard]' 'Sci-Fi Essentials Kit' client/character-art
npm ci --prefix scripts/character-tools
node scripts/character-tools/bake-riveter-lod.mjs
```

The first input points to the directory containing `Base Characters`; the second points to the directory containing `glTF`. Pass `-` as the second input to bake only the humans.
