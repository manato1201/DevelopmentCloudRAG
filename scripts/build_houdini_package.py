"""テスター配布用の zip（RAGReelTutorial-<版>.zip）を作る。

使い方:
    uv run python scripts/build_houdini_package.py                  # 版は、日付 + git の短い名前
    uv run python scripts/build_houdini_package.py --version 1.1.0 --out dist

zip の中身（展開して install.cmd をダブルクリックすれば導入できる）:
    install.cmd / install.ps1          導入（Houdini のパッケージ登録 + 設定 + 動画エンジンの検出 + 導入後の自己診断）。-Uninstall で削除
    uninstall.cmd                      削除（install.cmd -Uninstall と同じ）
    houdini/python3.XXlibs/*.pyc       パネルの Python（既定。Houdini の Python の版ごとに、説明文を除いてコンパイルしたもの）。
                                       Houdini は、パッケージの path にある python3.XXlibs を、自分の版のものだけ sys.path に入れる
    python/*.py                        --source のときだけ（ソースのまま配る。以前の形）
    houdini/python_panels/RAGReelTutorial.pypanel   パネル定義（薄い読み込み用。中身は python/ にある）
    LICENSE / THIRD_PARTY_NOTICES.md   使ってよい範囲（非商用）と、第三者の表記
    VERSION                            版

install.ps1 は、Windows PowerShell 5.1 が日本語を正しく読めるよう、UTF-8（BOM つき）で入れる。

秘匿性（2026-12-01）: 既定では .py を配らず、.pyc（最適化 2: docstring と assert を除く。コメントはもともと入らない）だけを配る。
  気軽に読まれるのを防ぐためのもので、.pyc の中の文字列（プロンプトなど）は読み出せる。守りたい文字列は、サーバー側に置く。
  .pyc は Python のマイナー版ごとに別物なので、Houdini 21（3.11）と Houdini 22（3.13）の分を作る（PYC_VERSIONS）。
"""

from __future__ import annotations

import argparse
import datetime
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PANELS = ROOT / "houdini" / "python_panels"
PACKAGE = ROOT / "houdini" / "package"
BOM = b"\xef\xbb\xbf"
PYC_VERSIONS = ("3.11", "3.13")  # Houdini 21 = 3.11、Houdini 22 = 3.13
HOUDINI_ROOT = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Side Effects Software"


def default_version() -> str:
    day = datetime.date.today().strftime("%Y%m%d")
    try:
        rev = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, timeout=10, check=True
        ).stdout.strip()
    except Exception:  # noqa: BLE001 -- git が無くても作れる
        rev = ""
    return f"{day}-{rev}" if rev else day


def panel_modules() -> list[Path]:
    return sorted(PANELS.glob("*.py"))


def collect_files(source: bool = True) -> list[tuple[Path, str]]:
    """(元のファイル, zip の中のパス) の一覧。source=False のときは、パネルの .py を入れない（.pyc は build が足す）。"""
    files: list[tuple[Path, str]] = []
    if source:
        for path in panel_modules():
            files.append((path, f"python/{path.name}"))
    files.append((PACKAGE / "houdini" / "python_panels" / "RAGReelTutorial.pypanel", "houdini/python_panels/RAGReelTutorial.pypanel"))
    files.append((PACKAGE / "houdini" / "toolbar" / "ragreel_tutorial.shelf", "houdini/toolbar/ragreel_tutorial.shelf"))  # 浮かぶパネルを出し入れするシェルフツール
    files.append((PACKAGE / "install.ps1", "install.ps1"))
    files.append((PACKAGE / "install.cmd", "install.cmd"))
    files.append((PACKAGE / "uninstall.cmd", "uninstall.cmd"))  # 削除（2026-11-26。導入後は、設定 → アプリ からも消せる）
    readme = PACKAGE / "README.txt"
    if readme.exists():
        files.append((readme, "README.txt"))
    for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):  # 配る物に、使ってよい範囲と、第三者の表記を付ける（2026-11-21）
        files.append((ROOT / name, name))
    return files


def read_for_zip(path: Path, arcname: str) -> bytes:
    data = path.read_bytes()
    if arcname == "install.ps1" and not data.startswith(BOM):
        data = BOM + data
    # 改行は CRLF にそろえる（メモ帳・cmd でも崩れない）。Python は、どちらでも読める。
    if arcname.endswith((".ps1", ".cmd", ".txt")):
        text = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
        data = text
    return data


def find_python(version: str) -> list[str]:
    """その版の Python を起動するコマンド。Houdini に同梱のもの（版がぴったり合う）を先に、無ければ uv で用意する。"""
    tag = version.replace(".", "")
    for houdini in sorted(HOUDINI_ROOT.glob("Houdini *"), reverse=True):
        exe = houdini / f"python{tag}" / "python.exe"
        if exe.exists():
            return [str(exe)]
    uv = shutil.which("uv")
    if uv:
        return [uv, "run", "--no-project", "--python", version, "python"]
    raise RuntimeError(f"Python {version} が見つかりません（Houdini の同梱か、uv が必要です）")


_COMPILE = """
import py_compile, sys
from pathlib import Path
out = Path(sys.argv[1])
for src in sys.argv[2:]:
    py_compile.compile(src, cfile=str(out / (Path(src).stem + ".pyc")), dfile=Path(src).name, doraise=True, optimize=2,
                       invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)
print(sys.version_info[0], sys.version_info[1])
"""


def compile_modules(version: str, out: Path) -> list[Path]:
    """パネルのモジュールを、その版の .pyc にする（optimize=2: docstring と assert を除く。ソースの場所は名前だけ残す）。"""
    out.mkdir(parents=True, exist_ok=True)
    sources = [str(p) for p in panel_modules()]
    done = subprocess.run([*find_python(version), "-I", "-c", _COMPILE, str(out), *sources],
                          capture_output=True, text=True, timeout=600)
    if done.returncode != 0:
        raise RuntimeError(f"Python {version} でのコンパイルに失敗しました: {done.stderr.strip()[-800:]}")
    got = ".".join(done.stdout.split()[-2:])
    if got != version:
        raise RuntimeError(f"Python {version} のはずが {got} でコンパイルしました")
    return sorted(out.glob("*.pyc"))


def build(version: str, out_dir: Path, source: bool = False) -> Path:
    missing = [str(p) for p, _ in collect_files(source) if not p.exists()]
    if missing:
        raise FileNotFoundError("必要なファイルがありません: " + ", ".join(missing))
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"RAGReelTutorial-{version}.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for path, arcname in collect_files(source):
            z.writestr(arcname, read_for_zip(path, arcname))
        if not source:
            with tempfile.TemporaryDirectory() as tmp:
                for py in PYC_VERSIONS:
                    for pyc in compile_modules(py, Path(tmp) / py):
                        z.writestr(f"houdini/python{py}libs/{pyc.name}", pyc.read_bytes())
        z.writestr("VERSION", f"{version}\r\n")
    return target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--version", default="", help="版（省略すると、日付 + git の短い名前）")
    parser.add_argument("--out", default="dist", help="出力フォルダ")
    parser.add_argument("--source", action="store_true", help=".pyc にせず、.py のまま配る（以前の形。中身を確かめたいとき）")
    args = parser.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    target = build(args.version or default_version(), Path(args.out), source=args.source)
    size_kb = target.stat().st_size / 1024
    print(f"作成しました: {target}（{size_kb:.0f} KB）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
