#!/usr/bin/env python3
"""
About script cho Sonsery Flow.

In ra cac thong tin co ban cua tool de nguoi dung nam nhanh:
- Ten, version, mo ta
- Duong dan project root
- Duong dan extension (de copy vao chrome://extensions/ -> Load unpacked)
- Cac port HTTP bridge dang dung
- Danh sach lenh co san (setup / run / sync / dev)
- Goi y cau hinh alias (user tu them)

Chay:
    python3 scripts/about.py
Hoac qua wrapper:
    ./run --about
"""

from __future__ import annotations

import json
import os
import platform
import sys
from pathlib import Path


class About:
    def __init__(self):
        self.project_root = Path(__file__).resolve().parent.parent
        self.extension_dir = self.project_root / "runctx-extension"
        self.manifest_path = self.extension_dir / "manifest.json"
        self.package_path = self.project_root / "package.json"

    def _load_json(self, path: Path) -> dict:
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def collect(self) -> dict:
        package = self._load_json(self.package_path)
        manifest = self._load_json(self.manifest_path)

        ports = self._extract_ports(manifest)

        return {
            "name": package.get("name", "sonsery-flow"),
            "version": package.get("version", manifest.get("version", "unknown")),
            "description": package.get("description", ""),
            "project_root": str(self.project_root),
            "extension_dir": str(self.extension_dir),
            "extension_exists": self.extension_dir.is_dir(),
            "manifest_version": manifest.get("manifest_version"),
            "ports": ports,
            "python": sys.version.split()[0],
            "platform": f"{platform.system()} {platform.release()}",
        }

    @staticmethod
    def _to_windows_path(path: Path) -> str | None:
        """Convert Linux path sang WSL UNC path de paste vao Explorer.

        Tra ve None neu khong chay trong WSL.
        Vi du: /home/sonnguyen/projects -> \\\\wsl.localhost\\Ubuntu\\home\\sonnguyen\\projects
        """
        distro = os.environ.get("WSL_DISTRO_NAME")
        if not distro:
            return None
        linux_path = str(path).replace("/", "\\")
        if not linux_path.startswith("\\"):
            linux_path = "\\" + linux_path
        return f"\\\\wsl.localhost\\{distro}{linux_path}"

    @staticmethod
    def _extract_ports(manifest: dict) -> list:
        ports = set()
        for perm in manifest.get("host_permissions", []):
            if "127.0.0.1:" in perm:
                try:
                    ports.add(int(perm.rstrip("/*").rsplit(":", 1)[1]))
                except (ValueError, IndexError):
                    continue
        return sorted(ports)

    def _alias_hint(self) -> list:
        """Goi y cau hinh alias (user tu them vao rc file)."""
        root = self.project_root
        is_windows = platform.system() == "Windows"
        if is_windows:
            return [
                "  # PowerShell ($PROFILE):",
                f'  function watchctx      {{ & "{root}\\run.bat" @args }}',
                f'  function watchctx-sync {{ & "{root}\\sync.bat" @args }}',
                f'  function watchmobile   {{ & "{root}\\run-mobile.bat" @args }}',
                "",
                "  # Hoac chay truc tiep trong project:",
                "  .\\run.bat / .\\sync.bat / .\\run-mobile.bat",
            ]
        return [
            "  # bash/zsh (~/.bashrc hoac ~/.zshrc):",
            f"  alias watchctx='{root}/run'",
            f"  alias watchctx-sync='{root}/sync'",
            f"  alias watchmobile='{root}/run-mobile'",
            "",
            "  # Hoac function (linh hoat hon):",
            f"  watchctx()      {{ python3 '{root}/watchctx.py' \"$@\"; }}",
            f"  watchctx-sync() {{ python3 '{root}/sync-prompts.py' \"$@\"; }}",
            "",
            "  # Hoac chay truc tiep trong project:",
            "  ./run / ./sync / ./run-mobile",
        ]

    def render(self, info: dict) -> str:
        line = "=" * 60
        ports = info["ports"]
        ports_str = f"{ports[0]}-{ports[-1]} ({len(ports)} ports)" if ports else "khong ro"
        root = info["project_root"]

        out = []
        out.append(line)
        out.append(f"  {info['name']}  v{info['version']}")
        out.append(line)
        out.append(f"  Mo ta        : {info['description']}")
        out.append(f"  Project root : {info['project_root']}")
        out.append(f"  Platform     : {info['platform']}")
        out.append(f"  Python       : {info['python']}")
        out.append("")
        out.append(line)
        out.append("  CHROME EXTENSION")
        out.append(line)
        if info["extension_exists"]:
            windows_path = self._to_windows_path(Path(info["extension_dir"]))
            if windows_path:
                out.append("  Duong dan (copy vao Explorer / Load unpacked):")
                out.append(f"    {windows_path}")
                out.append("")
                out.append("  Duong dan Linux (tham khao):")
                out.append(f"    {info['extension_dir']}")
            else:
                out.append("  Duong dan (copy vao Load unpacked):")
                out.append(f"    {info['extension_dir']}")
            out.append("")
            out.append("  Cach cai:")
            out.append("    1. Mo chrome://extensions/")
            out.append("    2. Bat 'Developer mode'")
            out.append("    3. Bam 'Load unpacked' -> paste duong dan tren vao Explorer")
        else:
            out.append("  [CANH BAO] Khong tim thay thu muc runctx-extension/")
            out.append(f"  Mong doi tai: {info['extension_dir']}")
        out.append("")
        out.append(line)
        out.append("  HTTP BRIDGE")
        out.append(line)
        out.append(f"  Ports        : {ports_str}")
        out.append("")
        out.append(line)
        out.append("  LENH CO SAN")
        out.append(line)
        out.append("  pnpm setup                 # Setup cho end-user (venv + wrapper)")
        out.append("  pnpm setup:dev             # Setup cho dev (test/lint tooling)")
        out.append("  ./run                       # Chay watchctx (clipboard + HTTP bridge)")
        out.append("  ./sync                      # Dong bo prompts vao extension")
        out.append("  ./run-mobile                # Mobile remote server")
        out.append("  pnpm check                  # Chay full lint + format + typecheck + test")
        out.append("")
        out.append("  Cach khac (khong can alias):")
        out.append(f"    python3 '{root}/watchctx.py'       # Chay watchctx truc tiep")
        out.append(f"    python3 '{root}/sync-prompts.py'   # Dong bo prompts")
        out.append("")
        out.append(line)
        out.append("  ALIAS (TU CAU HINH)")
        out.append(line)
        out.append("  Setup KHONG tu ghi alias. Muon go 'watchctx' tu bat ky thu muc nao,")
        out.append("  them cac dong sau vao shell config:")
        out.append("")
        out.extend(self._alias_hint())
        out.append("")
        out.append(">> Xem them: examples/ (zshrc, bashrc, profile.ps1, config.fish, cmdrc)")
        out.append(line)
        return "\n".join(out)

    def run(self):
        info = self.collect()
        print(self.render(info))


if __name__ == "__main__":
    About().run()
