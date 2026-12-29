"""The three sidecar programs in a row over a small synthetic archive.

Extract, outlines and 3D build run as the host starts them: as processes, over
one P4K file with a DataCore, an English table and two meshes. Only the mesh
converter is a stand-in, a script that writes a box; reading the archive, every
file handed from one step to the next, the optimizer and the results are real.

Needs the full requirements and `npm ci` in data-uploader: without them the
tests are skipped, except in the CI job for them (SC_E2E=1), where they fail.
"""
from __future__ import annotations

import json
import os
import shutil
import struct
import subprocess
import sys
from pathlib import Path

import pytest

from dcb_builder import build_v8
from ivo_builder import live_ship_mesh

REQUIRED = os.environ.get("SC_E2E") == "1"
if REQUIRED:
    import scdatatools.p4k  # noqa: F401
    import zstandard as zstd
else:
    zstd = pytest.importorskip("zstandard")
    pytest.importorskip("scdatatools.p4k")
NODE = shutil.which("node")
ROOT = Path(__file__).resolve().parents[1]
GLTF_CLI = ROOT.parent / "node_modules" / "@gltf-transform" / "cli" / "bin" / "cli.js"
pytestmark = pytest.mark.skipif(
    not REQUIRED and (not NODE or not GLTF_CLI.exists() or sys.platform == "win32"),
    reason="needs node, data-uploader/node_modules and a script as the converter")

SHIP = "AEGS_Falcon"
ITEM = "BEHR_LaserCannon_S3"
SHIP_DIR = "Objects/Spaceships/Ships/AEGS/Falcon"
ITEM_MESH = "Objects/Spaceships/Weapons/BEHR/BEHR_LaserCannon_S3.cgf"
BUILD = {"channel": "LIVE", "patchVersion": "4.9.0", "buildNumber": "123"}


def _geometry(path):
    return {"_Type_": "SGeometryResourceParams", "Geometry": {
        "_Type_": "SGeometryNodeParams", "Geometry": {
            "_Type_": "SGeometryDataParams", "Geometry": {"_Type_": "GlobalResourceGeometry",
                                                          "path": path}}}}


def _attach(kind, size, name):
    return {"_Type_": "SAttachableComponentParams", "AttachDef": {
        "_Type_": "SItemDefinition", "Type": kind, "SubType": "Gun", "Size": size, "Grade": 1,
        "Localization": {"_Type_": "SCItemLocalization", "Name": name, "Description": ""}}}


def _entity(class_name, folder, *components):
    return (f"EntityClassDefinition.{class_name}",
            f"libs/foundry/records/entities/{folder}/{class_name.lower()}.xml",
            {"_Type_": "EntityClassDefinition", "Components": list(components)})


def _ammo(folder, speed):
    return ("AmmoParams.LaserBolt", f"libs/foundry/records/ammoparams/{folder}/laserbolt.xml",
            {"_Type_": "AmmoParams", "size": 3, "speed": speed, "lifetime": 2.0})


RECORDS = [
    ("SCItemManufacturer.AEGS", "libs/foundry/records/scitemmanufacturer/aegs.xml",
     {"_Type_": "SCItemManufacturer", "Code": "AEGS", "Localization": {
         "_Type_": "SCItemLocalization", "Name": "@manufacturer_AEGS", "Description": ""}}),
    _ammo("vehicle", 1400.0),
    _ammo("fps", 600.0),  # same class name in another folder: one row, counted once
    _entity(SHIP, "spaceships",
            {"_Type_": "VehicleComponentParams", "vehicleName": "@vehicle_NameAEGS_Falcon"},
            _geometry(f"{SHIP_DIR}/AEGS_Falcon.cga")),
    _entity(ITEM, "scitem/ships/weapons",
            _attach("WeaponGun", 3, "@item_NameBEHR_LaserCannon_S3"), _geometry(ITEM_MESH)),
]
MATERIAL = b'<Material Name="Falcon"><SubMaterials><Material Name="Hull" Shader="HardSurface" ' \
           b'Diffuse="1,1,1" Opacity="1"/></SubMaterials></Material>'
TEXTS = "vehicle_NameAEGS_Falcon=Aegis Falcon\nitem_NameBEHR_LaserCannon_S3=M5A Cannon\n" \
        "manufacturer_AEGS=Aegis Dynamics\n"


def _write_p4k(path, entries):
    """Entries the way the game writes them: zstd, ZIP64 sizes in the extra blob."""
    out, directory = bytearray(), bytearray()
    for name, payload in entries:
        raw, data, at = name.encode(), zstd.ZstdCompressor().compress(payload), len(out)
        out += struct.pack("<4sHHHHHLLLHH", b"PK\x03\x04", 45, 0x800, 100, 0, 0, 0,
                           len(data), len(payload), len(raw), 0) + raw + data
        extra = bytearray(206)
        extra[:36] = struct.pack("<HHQQQQ", 1, 32, len(payload), len(data), at, 0)
        directory += struct.pack("<4s4B4HL2L5H2L", b"PK\x01\x02", 45, 0, 45, 0, 0x800, 100, 0, 0,
                                 0, 0xFFFFFFFF, 0xFFFFFFFF, len(raw), len(extra), 0, 0, 0, 0,
                                 0xFFFFFFFF) + raw + extra
    at = len(out)
    out += directory + struct.pack("<4sHHHHLLH", b"PK\x05\x06", 0, 0, len(entries), len(entries),
                                   len(directory), at, 0)
    path.write_bytes(bytes(out))


CONVERTER = '''#!{python}
import struct, sys
from pathlib import Path
sys.path.insert(0, {root!r})
from sc_extract.glb_materials import write_glb
if {crash}:
    print("  OverflowException: Arithmetic operation resulted in an overflow.")
    sys.exit(1)
n = 24  # one box, each side a grid: big enough to count as a model
size = (6.0, 2.0, 12.0) if "falcon" in sys.argv[1].lower() else (0.3, 0.3, 1.5)
points, index = [], []
for axis in range(3):
    for sign in (-0.5, 0.5):
        first = len(points)
        for i in range(n + 1):
            for j in range(n + 1):
                p = [0.0, 0.0, 0.0]
                p[axis] = sign * size[axis]
                p[(axis + 1) % 3] = (i / n - 0.5) * size[(axis + 1) % 3]
                p[(axis + 2) % 3] = (j / n - 0.5) * size[(axis + 2) % 3]
                points.append(p)
        for i in range(n):
            for j in range(n):
                a = first + i * (n + 1) + j
                quad = [a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2]
                index += quad if sign > 0 else quad[::-1]
pos = b"".join(struct.pack("<3f", *p) for p in points)
idx = struct.pack("<%dI" % len(index), *index)
write_glb(Path(sys.argv[1]).with_suffix(".glb"), {{
    "asset": {{"version": "2.0"}}, "scene": 0, "scenes": [{{"nodes": [0]}}],
    "nodes": [{{"name": "Body", "mesh": 0}}],
    "meshes": [{{"primitives": [{{"attributes": {{"POSITION": 0}}, "indices": 1, "material": 0}}]}}],
    "materials": [{{"name": "Hull"}}], "buffers": [{{"byteLength": len(pos) + len(idx)}}],
    "bufferViews": [{{"buffer": 0, "byteOffset": 0, "byteLength": len(pos), "target": 34962}},
                    {{"buffer": 0, "byteOffset": len(pos), "byteLength": len(idx), "target": 34963}}],
    "accessors": [
        {{"bufferView": 0, "componentType": 5126, "count": len(points), "type": "VEC3",
          "min": [-s / 2 for s in size], "max": [s / 2 for s in size]}},
        {{"bufferView": 1, "componentType": 5125, "count": len(index), "type": "SCALAR"}}],
}}, pos + idx)
'''


class Host:
    """Starts the sidecar programs like the app does, over one archive."""

    def __init__(self, tmp: Path) -> None:
        self.p4k, self.out, self.skins = tmp / "Data.p4k", tmp / "out", tmp / "skins"
        self.converter = tmp / "converter"
        _write_p4k(self.p4k, [
            ("Data/Game2.dcb", build_v8(RECORDS)),
            ("Data/Localization/english/global.ini", TEXTS.encode("utf-8-sig")),
            (f"Data/{SHIP_DIR}/AEGS_Falcon.cga",
             live_ship_mesh({"hardpoint_gun": (0.0, 4.0, 0.0)}, ((-3, -6, -1), (3, 6, 1)))),
            (f"Data/{SHIP_DIR}/AEGS_Falcon.mtl", MATERIAL),
            (f"Data/{ITEM_MESH}",
             live_ship_mesh({"muzzle": (0.0, 0.7, 0.0)}, ((-.15, -.75, -.15), (.15, .75, .15)))),
        ])
        self.install_converter()

    def install_converter(self, crash=False):
        self.converter.write_text(CONVERTER.format(
            python=sys.executable, root=str(ROOT), crash=crash), encoding="utf-8")
        self.converter.chmod(0o755)

    def _run(self, module, *args):
        env = {**os.environ, "SC_GLTF_TRANSFORM_ARGV": json.dumps([NODE, str(GLTF_CLI)])}
        r = subprocess.run([sys.executable, "-m", f"sc_extract.{module}", *map(str, args)],
                           cwd=ROOT, env=env, capture_output=True, encoding="utf-8", timeout=300)
        events = [json.loads(ln) for ln in r.stdout.splitlines() if ln.startswith("{")]
        done = [e["result"] for e in events if e.get("type") == "done"]
        assert r.returncode == 0 and len(done) == 1, r.stdout[-4000:] + r.stderr[-2000:]
        return done[0]

    def extract(self):
        return self._run("extract", "--p4k", self.p4k, "--out", self.out, "--channel", "LIVE",
                         "--patch", "4.9.0", "--build", "123")

    def outlines(self):
        return self._run("silhouette_build_app", "--p4k", self.p4k, "--out", self.out,
                         "--converter", self.converter, "--tool-version", "0.0.0",
                         "--build-json", json.dumps(BUILD))

    def models(self):
        self.models_result = self._run(
            "skin_export_app", "--p4k", self.p4k, "--out", self.skins, "--converter",
            self.converter, "--skip-existing", "--game-build", "123", "--manifest",
            self.out / "skins" / "_build_manifest.json", "--package", "--interior", "--fps",
            "--items", "--armor", "--workers", 1, "--max-workers", 1)
        return self.models_result

    def json(self, base, name):
        return json.loads((base / name).read_text(encoding="utf-8"))

    def hull(self):
        skin = self.json(self.skins, f"{SHIP}/skins.json")["skins"][0]
        return self.skins / SHIP / skin["model"]

    def item_model(self):
        root = self.models_result["itemPackages"][0]["rootSha256"]
        return self.skins / "_parts" / f"{root}.glb"


@pytest.fixture
def host(tmp_path):
    return Host(tmp_path)


def test_a_whole_run_from_the_archive_to_every_upload_file(host):
    counts = host.extract()["entity_counts"]
    manifest = host.json(host.out, "manifest.json")
    assert manifest["stub"] is False and manifest["skipped_records"] == 0
    for kind in ("ships", "weapons", "manufacturers", "ammunition"):
        assert counts[kind] == len(list((host.out / kind).glob("*.json"))), kind
    assert (counts["ships"], counts["weapons"], counts["ammunition"]) == (1, 1, 1)
    ship = host.json(host.out, f"ships/{SHIP}.json")
    assert ship["name"]["en"] == "Aegis Falcon"

    outlines = host.outlines()
    rows = {p.name for p in (host.out / "silhouettes" / "rows").glob("*.json")}
    assert f"ship__{SHIP}.json" in rows
    assert outlines["written"] == len(rows)
    assert host.json(host.out, f"silhouettes/rows/ship__{SHIP}.json")["build"] == BUILD

    models = host.models()
    assert [s["ship_id"] for s in models["ships"]] == [SHIP]
    assert models["failed_ships"] == [] and models["failed_packages"] == []
    assert host.hull().stat().st_size > 0
    assert (host.skins / SHIP / "package.json").exists()
    assert [p["className"] for p in models["itemPackages"]] == [ITEM]
    assert host.item_model().exists()

    # The same again: nothing changed, so nothing is built twice.
    assert host.outlines()["cached"] == len(rows)
    assert [s.get("cached") for s in host.models()["ships"]] == [True]


def test_a_converter_the_system_blocks_leaves_a_run_the_next_one_completes(host):
    host.extract()
    host.converter.chmod(0o644)  # like a virus scanner holding it for a moment
    first = host.models()
    assert [f["ship_id"] for f in first["failed_ships"]] == [SHIP]
    assert [f["className"] for f in first["failed_packages"]] == [ITEM]
    assert {p.parent.name for p in host.skins.rglob("package.retry")} == {SHIP, ITEM}
    assert not list(host.skins.rglob("*.glb"))

    host.converter.chmod(0o755)
    second = host.models()
    assert second["failed_ships"] == [] and second["failed_packages"] == []
    assert not list(host.skins.rglob("package.retry"))
    assert host.hull().stat().st_size > 0
    assert host.item_model().exists()


def test_a_mesh_the_converter_cannot_read_is_named_every_time_until_a_new_one_can(host):
    host.extract()
    host.install_converter(crash=True)
    for _run in range(2):  # the second one answers from what the first remembered
        lost = host.models()
        assert lost["failed_ships"] == [] and lost["failed_packages"] == []
        assert [f["ship_id"] for f in lost["withheld_ships"]] == [SHIP]
        assert [f["className"] for f in lost["withheld_packages"]] == [ITEM]
        assert "OverflowException" in lost["withheld_packages"][0]["reason"]
        assert (host.skins / "_items" / ITEM / "package.retry").exists()

    host.install_converter()
    fixed = host.models()
    assert not any(fixed[k] for k in ("failed_ships", "failed_packages", "withheld_ships", "withheld_packages"))
    assert host.hull().exists() and host.item_model().exists()

    # What the host does with a part of the wrong size: take it away and mark the package.
    host.item_model().unlink()
    host.hull().unlink()
    (host.skins / "_items" / ITEM / "package.retry").touch()
    host.models()
    assert host.hull().exists() and host.item_model().exists()
    assert not list(host.skins.rglob("package.retry"))
