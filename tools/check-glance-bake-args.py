#!/usr/bin/env python3
"""Check how tools/glance_bake.py handles its arguments, in a temp copy only (never writes into this checkout).

    python3 tools/check-glance-bake-args.py

Fails (exit 1) if:
  * write mode with no page named writes any file, or exits 0 (it must refuse and exit 2)
  * an unknown flag (--lakes, --lakes=hoover) exits 0, or writes any file
  * --all no longer rebakes every lake home, or a single named page no longer rebakes just that page
  * --check with no page no longer checks every lake home, or writes any file
  * this checkout changed while the test ran
Background: on Dec 7, 2026 a bare `python3 tools/glance_bake.py` rebaked all 61 non-Hoover lake homes' dated sunset.
"""
import hashlib, os, pathlib, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP = {".git", "node_modules", "whisperwood", "__pycache__"}


def snapshot(root):
    out = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP]
        for name in filenames:
            p = pathlib.Path(dirpath) / name
            out[str(p.relative_to(root))] = hashlib.sha256(p.read_bytes()).hexdigest()
    return out


def changed(before, after):
    return sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k))


def run(copy, *args):
    proc = subprocess.run([sys.executable, str(copy / "tools" / "glance_bake.py"), *args],
                          cwd=str(copy), capture_output=True, text=True, timeout=300)
    return proc.returncode, (proc.stdout + proc.stderr).strip()


def repo_state():
    """Content snapshot of this checkout plus its git status, to prove the test never writes here."""
    status = subprocess.run(["git", "status", "--porcelain", "--untracked-files=all"], cwd=str(ROOT),
                            capture_output=True, text=True).stdout
    return snapshot(ROOT), status


def main():
    real_before = repo_state()
    fails = []
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="nb-glance-bake-args-"))
    copy = tmp / "site"
    try:
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns(*SKIP), symlinks=True)
        sys.path.insert(0, str(copy / "tools"))
        import registry
        R = registry.load(copy)
        homes = [registry.home(l) + "index.html" for l in R["order"]]
        homes = [h for h in homes if (copy / h).is_file()]

        pristine = {h: (copy / h).read_bytes() for h in homes}

        def reset():
            for h, b in pristine.items():
                if (copy / h).read_bytes() != b:
                    (copy / h).write_bytes(b)

        def case(label, args, ok_exit, ok_files, ok_out=lambda out: True):
            reset()
            before = snapshot(copy)
            code, out = run(copy, *args)
            diff = changed(before, snapshot(copy))
            good = ok_exit(code) and ok_files(diff) and ok_out(out)
            print(("pass" if good else "FAIL") + f" {label}: exit {code}, {len(diff)} file(s) changed"
                  + ("" if ok_files(diff) else " (" + ", ".join(diff[:5]) + (" ..." if len(diff) > 5 else "") + ")"))
            if not good and out:
                print("    " + out.replace("\n", "\n    ")[:600])
            if not good:
                fails.append(label)
            return code, out, diff

        zero, nonzero, none = (lambda c: c == 0), (lambda c: c != 0), (lambda d: d == [])
        case("no page, write mode refuses", [], lambda c: c == 2, none, lambda o: "refusing" in o)
        case("unknown flag --lakes hoover", ["--lakes", "hoover"], nonzero, none, lambda o: "unknown flag" in o)
        case("unknown flag --lakes=hoover", ["--lakes=hoover"], nonzero, none, lambda o: "unknown flag" in o)
        case("unknown flag with --check", ["--check", "--all-lakes"], nonzero, none, lambda o: "unknown flag" in o)
        case("--check with no page checks every lake home", ["--check"], lambda c: c in (0, 1), none,
             lambda o: f"{len(homes)} pages in step" in o or "out of step" in o)

        # single named page, write mode: exit 0 and nothing outside that page changes
        case("single page hoover/index.html", ["hoover/index.html"], zero, lambda d: set(d) <= {"hoover/index.html"})

        # --all from the pristine state must write exactly what rebaking every home one by one writes
        _, _, diff_all = case("--all write mode", ["--all"], zero, lambda d: set(d) <= set(homes),
                              lambda o: "refusing" not in o and "unknown flag" not in o)
        _, _, diff_each = case("each home rebaked by name", homes, zero, lambda d: set(d) <= set(homes))
        same = sorted(diff_all) == sorted(diff_each)
        print(("pass" if same else "FAIL") + f" --all rebakes every lake home: --all wrote {len(diff_all)}, one-by-one wrote {len(diff_each)}")
        if not same:
            fails.append("--all covers every lake home")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    real_after = repo_state()
    real_diff = changed(real_before[0], real_after[0])
    if real_before[1] != real_after[1]:
        real_diff = real_diff or ["git status changed"]
    if real_diff:
        fails.append("this checkout changed")
        print("FAIL this checkout changed during the test: " + ", ".join(real_diff[:5]))
    print("check-glance-bake-args: " + ("FAIL " + "; ".join(fails) if fails else "all argument checks pass"))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
