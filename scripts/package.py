#!/usr/bin/env python3
"""Empaquette le plugin et met à jour manifest.json.

    python3 -I scripts/package.py <version X.Y.Z> <dossier publish> <url de téléchargement du zip> [changelog]

Produit artifacts/mediastack-requests_<version>.zip (DLL + meta.json) et ajoute la version en tête de
manifest.json (dépôt de plugins Jellyfin : checksum MD5 du zip, targetAbi minimal).
"""
import hashlib
import json
import pathlib
import re
import sys
import zipfile
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent


def read_build_yaml() -> dict:
    data, key, block = {}, None, []
    for line in (ROOT / "build.yaml").read_text(encoding="utf-8").splitlines():
        if line.startswith("#") or not line.strip():
            continue
        if key == "description" and line.startswith("  ") and not line.lstrip().startswith("- "):
            block.append(line.strip())
            continue
        if key == "description":
            data["description"] = " ".join(block)
            key = None
        m = re.match(r'^(\w+):\s*(.*)$', line)
        if m:
            key, value = m.group(1), m.group(2).strip()
            if value == ">":
                block = []
                continue
            data[key] = value.strip('"')
            key = None if key != "description" else key
    if key == "description":
        data["description"] = " ".join(block)
    return data


def main() -> None:
    version, publish_dir, source_url = sys.argv[1], pathlib.Path(sys.argv[2]), sys.argv[3]
    changelog = sys.argv[4] if len(sys.argv) > 4 else f"Version {version}"
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        sys.exit(f"version invalide : {version}")

    meta = read_build_yaml()
    full_version = version + ".0"
    timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    dll = publish_dir / "Mediastack.Requests.dll"
    if not dll.is_file():
        sys.exit(f"{dll} introuvable")

    out_dir = ROOT / "artifacts"
    out_dir.mkdir(exist_ok=True)
    zip_path = out_dir / f"mediastack-requests_{version}.zip"
    plugin_meta = {
        "category": meta["category"], "changelog": changelog, "description": meta["description"],
        "guid": meta["guid"], "name": meta["name"], "overview": meta["overview"], "owner": meta["owner"],
        "targetAbi": meta["targetAbi"], "timestamp": timestamp, "version": full_version,
        "status": "Active", "autoUpdate": True, "imagePath": "", "assemblies": [dll.name],
    }
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(dll, dll.name)
        z.writestr("meta.json", json.dumps(plugin_meta, ensure_ascii=False, indent=2))
    checksum = hashlib.md5(zip_path.read_bytes()).hexdigest()

    manifest_path = ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8") or "[]")
    entry = next((p for p in manifest if p.get("guid") == meta["guid"]), None)
    if entry is None:
        entry = {"guid": meta["guid"], "versions": []}
        manifest.append(entry)
    entry.update({"name": meta["name"], "overview": meta["overview"], "description": meta["description"],
                  "owner": meta["owner"], "category": meta["category"], "imageUrl": ""})
    entry["versions"] = [v for v in entry.get("versions", []) if v.get("version") != full_version]
    entry["versions"].insert(0, {"version": full_version, "changelog": changelog, "targetAbi": meta["targetAbi"],
                                 "sourceUrl": source_url, "checksum": checksum, "timestamp": timestamp})
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{zip_path.name} md5={checksum}")


if __name__ == "__main__":
    main()
