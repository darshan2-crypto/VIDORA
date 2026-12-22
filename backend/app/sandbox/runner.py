"""Isolated HDL compilation and simulation runner using Icarus Verilog & VVP."""

from __future__ import annotations

import io
import os
import platform
import re
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional

from app.config import get_settings


SAFE_REL_PATH_RE = re.compile(r"^[a-zA-Z0-9_][a-zA-Z0-9_ ./-]*$")
FORBIDDEN_VERILOG_PATH_RE = re.compile(
    r'(\$(?:fopen|readmem[bh]|writemem[bh]|dumpfile)\s*\(\s*"(?:[^"]*(?:\.\.|/etc/|/proc/|/dev/|/mnt/|/root/|/home/|/app/|/var/|/tmp/|\\\\|[A-Za-z]:[/\\])[^"]*)"'
    r'|`\s*include\s+"(?:/|\.\.|[^"]*(?:\.\.|\\|[A-Za-z]:))[^"]*"'
    r'|\$system\s*\()',
    re.IGNORECASE,
)

_ACTIVE_PROCS_LOCK = threading.Lock()
_ACTIVE_PROCS: Dict[str, subprocess.Popen] = {}
_ACTIVE_CONTAINERS: Dict[str, str] = {}
_ACTIVE_WSL_JOBS: Dict[str, tuple[str, str]] = {}
_CANCELLED_SIMS: set[str] = set()
_CAP_CACHE_LOCK = threading.Lock()
_CAP_CACHE: dict = {"key": None, "expires": 0.0, "value": None}


@dataclass
class SimulationRunOutput:
    status: str  # completed | compile_error | runtime_error | timeout | cancelled | tool_unavailable
    success: bool
    exit_code: int
    compile_stdout: str
    compile_stderr: str
    sim_stdout: str
    sim_stderr: str
    vcd_content: Optional[str]
    duration_ms: int
    backend_mode: str


def validate_source_files(files: List[Dict[str, str]]) -> None:
    settings = get_settings()
    if not files:
        raise ValueError("At least one Verilog/SystemVerilog source file is required.")
    if len(files) > settings.sim_max_files:
        raise ValueError(f"Too many source files (max {settings.sim_max_files}).")

    total_bytes = 0
    seen_paths = set()
    for f in files:
        path = (f.get("path") or "").replace("\\", "/").lstrip("/")
        content = f.get("content") or ""
        if not path or ".." in path.split("/") or not SAFE_REL_PATH_RE.match(path):
            raise ValueError(f"Invalid or unsafe file path: '{path}'.")
        if path in seen_paths:
            raise ValueError(f"Duplicate file path: '{path}'.")
        seen_paths.add(path)

        encoded_len = len(content.encode("utf-8", errors="replace"))
        total_bytes += encoded_len
        if total_bytes > settings.sim_max_source_bytes:
            raise ValueError(f"Total source size exceeds limit ({settings.sim_max_source_bytes} bytes).")

        if FORBIDDEN_VERILOG_PATH_RE.search(content):
            raise ValueError(
                f"Security policy violation in '{path}': restricted filesystem path or forbidden system call."
            )


def _truncate_text(text: str, max_bytes: int) -> str:
    raw = text.encode("utf-8", errors="replace")
    if len(raw) <= max_bytes:
        return text
    clipped = raw[:max_bytes].decode("utf-8", errors="ignore")
    return clipped + f"\n... [output truncated at {max_bytes} bytes]"


def _register_proc(sim_id: str, proc: subprocess.Popen) -> None:
    with _ACTIVE_PROCS_LOCK:
        _ACTIVE_PROCS[sim_id] = proc


def _unregister_proc(sim_id: str) -> None:
    with _ACTIVE_PROCS_LOCK:
        _ACTIVE_PROCS.pop(sim_id, None)


def is_simulation_cancelled(sim_id: Optional[str]) -> bool:
    if not sim_id:
        return False
    with _ACTIVE_PROCS_LOCK:
        return sim_id in _CANCELLED_SIMS


def clear_simulation_cancelled(sim_id: Optional[str]) -> None:
    if not sim_id:
        return
    with _ACTIVE_PROCS_LOCK:
        _CANCELLED_SIMS.discard(sim_id)


def cancel_active_simulation(sim_id: str) -> bool:
    with _ACTIVE_PROCS_LOCK:
        _CANCELLED_SIMS.add(sim_id)
        proc = _ACTIVE_PROCS.get(sim_id)
        container = _ACTIVE_CONTAINERS.get(sim_id)
        wsl_info = _ACTIVE_WSL_JOBS.get(sim_id)

    killed = False
    if proc and proc.poll() is None:
        try:
            proc.terminate()
            try:
                proc.wait(timeout=1.5)
            except subprocess.TimeoutExpired:
                proc.kill()
            killed = True
        except Exception:
            pass
    if container:
        try:
            subprocess.run(["docker", "rm", "-f", container], capture_output=True, timeout=3, check=False)
            killed = True
        except Exception:
            pass
    if wsl_info:
        distro, job_dir = wsl_info
        try:
            subprocess.run(["wsl", "-d", distro, "--", "pkill", "-f", job_dir], capture_output=True, timeout=3, check=False)
            killed = True
        except Exception:
            pass
    return killed


def _read_stream_capped(stream, limit_bytes: int, sink: List[bytes]) -> None:
    """Read stream to EOF while keeping at most `limit_bytes` in RAM."""
    if stream is None:
        return
    total = 0
    try:
        while True:
            chunk = stream.read(16384)
            if not chunk:
                break
            if total < limit_bytes:
                take = chunk[: limit_bytes - total]
                sink.append(take)
                total += len(take)
    except Exception:
        pass


def _run_subprocess_with_limits(
    args: List[str],
    cwd: Optional[str],
    timeout_s: int,
    max_output_bytes: int,
    sim_id: Optional[str] = None,
    stdin_bytes: Optional[bytes] = None,
) -> tuple[int, str, str, bool]:
    proc = subprocess.Popen(
        args,
        cwd=cwd,
        stdin=subprocess.PIPE if stdin_bytes is not None else subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        shell=False,
    )
    if sim_id:
        _register_proc(sim_id, proc)

    out_chunks: List[bytes] = []
    err_chunks: List[bytes] = []
    cap = max(4096, max_output_bytes + 512)
    t_out = threading.Thread(target=_read_stream_capped, args=(proc.stdout, cap, out_chunks), daemon=True)
    t_err = threading.Thread(target=_read_stream_capped, args=(proc.stderr, cap, err_chunks), daemon=True)
    t_out.start()
    t_err.start()

    timed_out = False
    try:
        if stdin_bytes is not None and proc.stdin is not None:
            try:
                proc.stdin.write(stdin_bytes)
                proc.stdin.close()
            except Exception:
                pass
        proc.wait(timeout=timeout_s)
    except subprocess.TimeoutExpired:
        timed_out = True
        proc.kill()
        proc.wait(timeout=3)
    finally:
        t_out.join(timeout=2)
        t_err.join(timeout=2)
        if sim_id:
            _unregister_proc(sim_id)

    stdout = _truncate_text(b"".join(out_chunks).decode("utf-8", errors="replace"), max_output_bytes)
    stderr = _truncate_text(b"".join(err_chunks).decode("utf-8", errors="replace"), max_output_bytes)
    return proc.returncode or 0, stdout, stderr, timed_out


SAFE_EXEC_PATH_RE = re.compile(r"^[a-zA-Z0-9_./:\\ -]{1,180}$")
SAFE_DISTRO_RE = re.compile(r"^[a-zA-Z0-9_.-]{1,64}$")
SAFE_IMAGE_RE = re.compile(r"^[a-zA-Z0-9_./:-]{1,128}$")


def _list_wsl_distros() -> List[str]:
    if os.name != "nt" or not shutil.which("wsl"):
        return []
    try:
        rc, out, _, _ = _run_subprocess_with_limits(["wsl", "-l", "-q"], None, 4, 4096)
        if rc != 0:
            return []
        cleaned = out.replace("\x00", "")
        return [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    except Exception:
        return []


def update_runtime_simulator_config(
    simulator_mode: Optional[str] = None,
    wsl_distro: Optional[str] = None,
    iverilog_path: Optional[str] = None,
    vvp_path: Optional[str] = None,
    docker_sim_image: Optional[str] = None,
) -> dict:
    """Validate and update the runtime HDL simulator OS/execution mode cleanly."""
    settings = get_settings()
    if simulator_mode is not None:
        m = simulator_mode.strip().lower()
        if m not in ("auto", "wsl", "native", "docker"):
            raise ValueError(f"Unsupported simulator mode '{simulator_mode}'. Must be auto, wsl, native, or docker.")
        settings.simulator_mode = m

    if wsl_distro is not None and wsl_distro.strip():
        d = wsl_distro.strip()
        if not SAFE_DISTRO_RE.match(d):
            raise ValueError(f"Invalid WSL distribution name '{d}'.")
        settings.wsl_distro = d

    if iverilog_path is not None and iverilog_path.strip():
        p = iverilog_path.strip()
        if not SAFE_EXEC_PATH_RE.match(p) or Path(p).name.lower() not in ("iverilog", "iverilog.exe"):
            raise ValueError("Invalid iverilog executable path (must resolve to iverilog or iverilog.exe).")
        settings.iverilog_path = p

    if vvp_path is not None and vvp_path.strip():
        p = vvp_path.strip()
        if not SAFE_EXEC_PATH_RE.match(p) or Path(p).name.lower() not in ("vvp", "vvp.exe"):
            raise ValueError("Invalid vvp executable path (must resolve to vvp or vvp.exe).")
        settings.vvp_path = p

    if docker_sim_image is not None and docker_sim_image.strip():
        img = docker_sim_image.strip()
        if not SAFE_IMAGE_RE.match(img):
            raise ValueError("Invalid Docker simulator image reference.")
        settings.docker_sim_image = img

    with _CAP_CACHE_LOCK:
        _CAP_CACHE["expires"] = 0.0
        _CAP_CACHE["value"] = None
    return detect_simulator_capabilities(include_all=True)


def detect_simulator_capabilities(include_all: bool = False) -> dict:
    """Inspect available HDL execution backends without hardcoding OS assumptions."""
    settings = get_settings()
    mode = settings.simulator_mode.lower()
    cache_key = (mode, settings.iverilog_path, settings.vvp_path, settings.wsl_distro, settings.docker_sim_image, include_all)
    now = time.monotonic()
    with _CAP_CACHE_LOCK:
        if _CAP_CACHE["key"] == cache_key and _CAP_CACHE["expires"] > now and _CAP_CACHE["value"] is not None:
            return dict(_CAP_CACHE["value"])

    info = {
        "hostOs": f"{platform.system()} ({platform.machine()})",
        "configuredMode": mode,
        "selectedMode": None,
        "available": False,
        "version": "",
        "iverilogPath": settings.iverilog_path,
        "vvpPath": settings.vvp_path,
        "wslDistro": settings.wsl_distro,
        "wslDistros": _list_wsl_distros() if include_all else [],
        "dockerImage": settings.docker_sim_image,
        "availableModes": {},
        "supportedStandards": ["Verilog-2005 (-g2005)", "Verilog-2001 (-g2001)", "SystemVerilog subset (-g2012)"],
        "limitations": [
            "Icarus Verilog supports IEEE 1364-2005 and a synthesizable/testbench subset of IEEE 1800-2012 (-g2012).",
            "Advanced UVM, constrained randomization, and SV assertions (SVA) have limited support in Icarus Verilog.",
            "Execution is capped by timeout, memory, PID, and output size limits.",
        ],
    }

    def check_native() -> Optional[str]:
        if shutil.which(settings.iverilog_path) and shutil.which(settings.vvp_path):
            try:
                rc, out, err, _ = _run_subprocess_with_limits([settings.iverilog_path, "-V"], None, 4, 4096)
                if rc == 0:
                    first = (out or err).splitlines()[0] if (out or err) else "Icarus Verilog"
                    return first
            except Exception:
                return None
        return None

    def check_docker() -> Optional[str]:
        if not shutil.which("docker"):
            return None
        try:
            # Fast daemon + image check without spawning a container
            rc_info, _, _, _ = _run_subprocess_with_limits(
                ["docker", "info", "--format", "{{.ServerVersion}}"],
                None,
                2,
                1024,
            )
            if rc_info != 0:
                return None
            rc_img, _, _, _ = _run_subprocess_with_limits(
                ["docker", "image", "inspect", settings.docker_sim_image],
                None,
                2,
                2048,
            )
            if rc_img == 0:
                return f"Icarus Verilog (Docker: {settings.docker_sim_image})"
        except Exception:
            return None
        return None

    def check_wsl() -> Optional[str]:
        if os.name != "nt" or not shutil.which("wsl"):
            return None
        try:
            rc, out, err, _ = _run_subprocess_with_limits(
                ["wsl", "-d", settings.wsl_distro, "--", "iverilog", "-V"],
                None,
                12,
                4096,
            )
            if rc == 0:
                first = (out or err).splitlines()[0] if (out or err) else "Icarus Verilog (WSL2)"
                return first
        except Exception:
            return None
        return None

    checks = {
        "docker": check_docker,
        "native": check_native,
        "wsl": check_wsl,
    }
    mode_results = {}
    if include_all:
        for name, fn in checks.items():
            ver = fn()
            mode_results[name] = {"available": bool(ver), "version": ver or ""}
        info["availableModes"] = mode_results

    order = ["docker", "native", "wsl"] if mode == "auto" else [mode]
    for candidate in order:
        ver = mode_results[candidate]["version"] if include_all else (checks[candidate]() if candidate in checks else None)
        if ver:
            info["selectedMode"] = candidate
            info["available"] = True
            info["version"] = ver
            with _CAP_CACHE_LOCK:
                _CAP_CACHE["key"] = cache_key
                _CAP_CACHE["expires"] = time.monotonic() + 300.0
                _CAP_CACHE["value"] = dict(info)
            return info

    with _CAP_CACHE_LOCK:
        _CAP_CACHE["key"] = cache_key
        _CAP_CACHE["expires"] = time.monotonic() + 5.0
        _CAP_CACHE["value"] = dict(info)
    return info


def _build_tar_archive(files: List[Dict[str, str]]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for f in files:
            rel_path = f["path"].replace("\\", "/").lstrip("/")
            data = (f.get("content") or "").encode("utf-8")
            ti = tarfile.TarInfo(name=rel_path)
            ti.size = len(data)
            ti.mode = 0o644
            tf.addfile(ti, io.BytesIO(data))
    return buf.getvalue()


def _select_compile_files(files: List[Dict[str, str]]) -> List[str]:
    hdl_files = [
        f["path"].replace("\\", "/").lstrip("/")
        for f in files
        if f["path"].lower().endswith((".v", ".sv"))
    ]
    if not hdl_files:
        raise ValueError("No .v or .sv HDL files found in project.")
    return hdl_files


def _std_flag(standard: str, files: Optional[List[Dict[str, str]]] = None) -> str:
    s = (standard or "").strip().lower()
    if s in ("2012", "sv", "systemverilog"):
        return "-g2012"
    if s == "2001":
        return "-g2001"
    # Auto-enable SystemVerilog subset when user pastes .sv or unambiguous SV syntax into default Verilog-2005 project
    if files and (
        any((f.get("path") or "").lower().endswith(".sv") for f in files)
        or any(
            re.search(
                r"\b(?:always_ff|always_comb|always_latch|typedef\s+(?:enum|struct))\b"
                r"|\bfor\s*\(\s*int\s+"
                r"|\b(?:input|output|inout)\s+logic\b"
                r"|^\s*logic\s+(?:\[[^\]]+\]\s*)?[a-zA-Z_]",
                _strip_verilog_comments(f.get("content") or ""),
                re.MULTILINE,
            )
            for f in files
        )
    ):
        return "-g2012"
    return "-g2005"


def _strip_verilog_comments(src: str) -> str:
    """Strip // and /* ... */ comments while leaving quoted string literals intact."""
    pattern = re.compile(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)')
    return pattern.sub(lambda m: m.group(0) if m.group(0).startswith('"') else " ", src)


_VENDOR_WAVE_TASK_RE = re.compile(
    r"\$(?:shm_open|shm_probe|shm_close|recordfile|recordvars|recordon|recordoff|"
    r"vcdpluson|vcdplusoff|vcdplusfile|vcdplusmemon|fsdbDumpfile|fsdbDumpvars|"
    r"fsdbDumpMDA|fsdbDumpon|fsdbDumpoff)\b(?:\s*\([^;]*\))?\s*;",
    re.IGNORECASE,
)


def _normalize_vendor_wave_tasks(files: List[Dict[str, str]]) -> List[Dict[str, str]]:
    """Replace Cadence/VCS/Verdi proprietary dump tasks in ephemeral compile copies while preserving line numbers."""
    normalized: List[Dict[str, str]] = []
    for f in files:
        path = f.get("path") or ""
        content = f.get("content") or ""
        if path.lower().endswith((".v", ".sv")) and _VENDOR_WAVE_TASK_RE.search(content):
            def _mask(m: re.Match) -> str:
                nl = "\n" * m.group(0).count("\n")
                return f"/* vendor dump task bridged to VCD */ ;{nl}"

            new_content = _VENDOR_WAVE_TASK_RE.sub(_mask, content)
            normalized.append({**f, "content": new_content})
        else:
            normalized.append(f)
    return normalized


def _prepare_auto_vcd_files(
    files: List[Dict[str, str]],
    hdl_files: List[str],
    top_module: str,
    compile_only: bool,
) -> tuple[List[Dict[str, str]], List[str], List[str]]:
    """Bridge Cadence/vendor dump calls and inject a non-invasive VCD helper when $dumpfile/$dumpvars is omitted."""
    staged_files = _normalize_vendor_wave_tasks(files)
    base_tops = [top_module] if (top_module and re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", top_module)) else []
    if compile_only:
        return staged_files, hdl_files, base_tops
    stripped_texts = [_strip_verilog_comments(f.get("content") or "") for f in staged_files]
    if any("__vt_auto_vcd" in s or ("$dumpfile" in s and "$dumpvars" in s) for s in stripped_texts):
        return staged_files, hdl_files, base_tops

    mod_candidates: List[tuple[str, bool, bool]] = []
    has_timescale = False
    for f, clean in zip(staged_files, stripped_texts):
        path = (f.get("path") or "").lower()
        if not path.endswith((".v", ".sv")):
            continue
        if "`timescale" in (f.get("content") or ""):
            has_timescale = True
        is_tb_name = "tb_" in path or "_tb" in path or "test" in path
        for block_m in re.finditer(r"\bmodule\s+([a-zA-Z_][a-zA-Z0-9_]*)\b([\s\S]*?)\bendmodule\b", clean):
            mod_name, mod_body = block_m.group(1), block_m.group(2)
            has_initial = bool(re.search(r"\binitial\b", mod_body))
            mod_candidates.append((mod_name, has_initial, is_tb_name))

    if not mod_candidates:
        return staged_files, hdl_files, base_tops

    target_tb: Optional[str] = None
    if base_tops and any(name == base_tops[0] for name, _, _ in mod_candidates):
        target_tb = base_tops[0]
    else:
        tb_hits = [name for name, has_init, _ in mod_candidates if has_init]
        if not tb_hits:
            tb_hits = [name for name, _, is_tb in mod_candidates if is_tb]
        if tb_hits:
            target_tb = tb_hits[0]

    if not target_tb:
        return staged_files, hdl_files, base_tops

    ts_line = "`timescale 1ns/1ps\n" if has_timescale else ""
    helper_content = (
        f"{ts_line}module __vt_auto_vcd;\n"
        f"    initial begin\n"
        f'        $dumpfile("vt_auto_dump.vcd");\n'
        f"        $dumpvars(0, {target_tb});\n"
        f"    end\n"
        f"endmodule\n"
    )
    ext = ".sv" if all(p.lower().endswith(".sv") for p in hdl_files) else ".v"
    helper_path = f"__vt_auto_vcd{ext}"
    aug_files = list(staged_files) + [{"path": helper_path, "content": helper_content}]
    aug_hdl = list(hdl_files) + [helper_path]
    return aug_files, aug_hdl, [target_tb, "__vt_auto_vcd"]


def run_hdl_simulation(
    files: List[Dict[str, str]],
    top_module: str = "",
    standard: str = "2005",
    compile_only: bool = False,
    simulation_id: Optional[str] = None,
) -> SimulationRunOutput:
    """Compile and optionally run HDL sources in an isolated temporary workspace."""
    settings = get_settings()
    validate_source_files(files)
    hdl_files = _select_compile_files(files)
    run_files, run_hdl_files, top_targets = _prepare_auto_vcd_files(
        files=files,
        hdl_files=hdl_files,
        top_module=top_module,
        compile_only=compile_only,
    )
    resolved_top = top_targets[0] if len(top_targets) == 1 else top_module
    extra_tops = top_targets if len(top_targets) > 1 else None
    std_flag = _std_flag(standard, run_files)
    sim_id = simulation_id or str(uuid.uuid4())
    started = time.perf_counter()

    caps = detect_simulator_capabilities()
    selected_mode = caps["selectedMode"]
    if not selected_mode:
        return SimulationRunOutput(
            status="tool_unavailable",
            success=False,
            exit_code=-1,
            compile_stdout="",
            compile_stderr=(
                "Icarus Verilog (iverilog/vvp) was not found in the configured execution mode "
                f"('{settings.simulator_mode}'). Install Icarus Verilog or enable Docker/WSL2 worker."
            ),
            sim_stdout="",
            sim_stderr="",
            vcd_content=None,
            duration_ms=int((time.perf_counter() - started) * 1000),
            backend_mode="none",
        )

    if selected_mode == "wsl":
        return _run_in_wsl(
            files=run_files,
            hdl_files=run_hdl_files,
            top_module=resolved_top,
            extra_tops=extra_tops,
            std_flag=std_flag,
            compile_only=compile_only,
            sim_id=sim_id,
            started=started,
        )

    return _run_in_local_or_docker(
        mode=selected_mode,
        files=run_files,
        hdl_files=run_hdl_files,
        top_module=resolved_top,
        extra_tops=extra_tops,
        std_flag=std_flag,
        compile_only=compile_only,
        sim_id=sim_id,
        started=started,
    )


def _run_in_local_or_docker(
    mode: str,
    files: List[Dict[str, str]],
    hdl_files: List[str],
    top_module: str,
    std_flag: str,
    compile_only: bool,
    sim_id: str,
    started: float,
    extra_tops: Optional[List[str]] = None,
) -> SimulationRunOutput:
    settings = get_settings()
    with tempfile.TemporaryDirectory(prefix=f"vt_sim_{sim_id[:8]}_") as tmp_dir:
        workdir = Path(tmp_dir)
        if mode == "docker" and os.name != "nt":
            os.chmod(workdir, 0o777)
        for f in files:
            rel_path = f["path"].replace("\\", "/").lstrip("/")
            dest = (workdir / rel_path).resolve()
            if not dest.is_relative_to(workdir.resolve()):
                raise ValueError("Path traversal detected.")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(f.get("content") or "", encoding="utf-8")
            if mode == "docker" and os.name != "nt":
                os.chmod(dest, 0o644)

        compile_args_base = [
            settings.iverilog_path if mode == "native" else "iverilog",
            "-Wall",
            "-I",
            "/work" if mode == "docker" else ".",
            std_flag,
            "-o",
            "sim_out.vvp",
        ]
        if extra_tops:
            for t in extra_tops:
                if re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", t):
                    compile_args_base.extend(["-s", t])
        elif top_module and re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", top_module):
            compile_args_base.extend(["-s", top_module])
        compile_args_base.extend(hdl_files)

        cname = f"vt_sim_{sim_id.replace('-', '')[:16]}"
        if mode == "docker":
            docker_prefix = [
                "docker",
                "run",
                "--rm",
                "--name",
                cname,
                "--network",
                "none",
                "--read-only",
                "--tmpfs",
                "/tmp:rw,noexec,nosuid,size=64m",
                "--cap-drop",
                "ALL",
                "--security-opt",
                "no-new-privileges",
                "--pids-limit",
                str(settings.sim_max_pids),
                "--memory",
                f"{settings.sim_max_memory_mb}m",
                "--cpus",
                str(settings.sim_max_cpus),
                "--user",
                "65534:65534",
                "-v",
                f"{str(workdir)}:/work:rw",
                "-w",
                "/work",
                settings.docker_sim_image,
            ]
            with _ACTIVE_PROCS_LOCK:
                _ACTIVE_CONTAINERS[sim_id] = cname
            compile_cmd = docker_prefix + compile_args_base
            cwd = None
        else:
            compile_cmd = compile_args_base
            cwd = str(workdir)

        try:
            c_rc, c_out, c_err, c_to = _run_subprocess_with_limits(
                compile_cmd,
                cwd=cwd,
                timeout_s=settings.sim_timeout_seconds,
                max_output_bytes=settings.sim_max_output_bytes,
                sim_id=sim_id,
            )
            if is_simulation_cancelled(sim_id):
                return SimulationRunOutput(
                    status="cancelled",
                    success=False,
                    exit_code=-1,
                    compile_stdout=c_out,
                    compile_stderr=c_err + "\nCompilation cancelled by user.",
                    sim_stdout="",
                    sim_stderr="",
                    vcd_content=None,
                    duration_ms=int((time.perf_counter() - started) * 1000),
                    backend_mode=mode,
                )
            if c_to:
                return SimulationRunOutput(
                    status="timeout",
                    success=False,
                    exit_code=-1,
                    compile_stdout=c_out,
                    compile_stderr=c_err + "\nCompilation timed out.",
                    sim_stdout="",
                    sim_stderr="",
                    vcd_content=None,
                    duration_ms=int((time.perf_counter() - started) * 1000),
                    backend_mode=mode,
                )
            if c_rc != 0:
                return SimulationRunOutput(
                    status="compile_error",
                    success=False,
                    exit_code=c_rc,
                    compile_stdout=c_out,
                    compile_stderr=c_err,
                    sim_stdout="",
                    sim_stderr="",
                    vcd_content=None,
                    duration_ms=int((time.perf_counter() - started) * 1000),
                    backend_mode=mode,
                )
            if compile_only:
                return SimulationRunOutput(
                    status="completed",
                    success=True,
                    exit_code=0,
                    compile_stdout=c_out,
                    compile_stderr=c_err,
                    sim_stdout="Compilation succeeded.",
                    sim_stderr="",
                    vcd_content=None,
                    duration_ms=int((time.perf_counter() - started) * 1000),
                    backend_mode=mode,
                )

            vvp_base = [settings.vvp_path if mode == "native" else "vvp", "-n", "sim_out.vvp"]
            sim_cmd = (docker_prefix + vvp_base) if mode == "docker" else vvp_base
            s_rc, s_out, s_err, s_to = _run_subprocess_with_limits(
                sim_cmd,
                cwd=cwd,
                timeout_s=settings.sim_timeout_seconds,
                max_output_bytes=settings.sim_max_output_bytes,
                sim_id=sim_id,
            )
            if is_simulation_cancelled(sim_id):
                return SimulationRunOutput(
                    status="cancelled",
                    success=False,
                    exit_code=-1,
                    compile_stdout=c_out,
                    compile_stderr=c_err,
                    sim_stdout=s_out,
                    sim_stderr=s_err + "\nSimulation cancelled by user.",
                    vcd_content=None,
                    duration_ms=int((time.perf_counter() - started) * 1000),
                    backend_mode=mode,
                )
            if s_to:
                return SimulationRunOutput(
                    status="timeout",
                    success=False,
                    exit_code=-1,
                    compile_stdout=c_out,
                    compile_stderr=c_err,
                    sim_stdout=s_out,
                    sim_stderr=s_err + f"\nSimulation timed out after {settings.sim_timeout_seconds}s.",
                    vcd_content=None,
                    duration_ms=int((time.perf_counter() - started) * 1000),
                    backend_mode=mode,
                )

            vcd_content = _find_vcd_in_dir(workdir, settings.sim_max_vcd_bytes)
            ok = s_rc == 0
            return SimulationRunOutput(
                status="completed" if ok else "runtime_error",
                success=ok,
                exit_code=s_rc,
                compile_stdout=c_out,
                compile_stderr=c_err,
                sim_stdout=s_out,
                sim_stderr=s_err,
                vcd_content=vcd_content,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode=mode,
            )
        finally:
            if mode == "docker":
                with _ACTIVE_PROCS_LOCK:
                    _ACTIVE_CONTAINERS.pop(sim_id, None)


def _find_vcd_in_dir(workdir: Path, max_bytes: int) -> Optional[str]:
    vcds = sorted(workdir.rglob("*.vcd"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not vcds:
        return None
    raw = vcds[0].read_bytes()[:max_bytes]
    return raw.decode("utf-8", errors="replace")


def _run_in_wsl(
    files: List[Dict[str, str]],
    hdl_files: List[str],
    top_module: str,
    std_flag: str,
    compile_only: bool,
    sim_id: str,
    started: float,
    extra_tops: Optional[List[str]] = None,
) -> SimulationRunOutput:
    """Execute inside an isolated ephemeral /tmp workspace in WSL2 Ubuntu."""
    settings = get_settings()
    job_dir = f"/tmp/vt_job_{sim_id.replace('-', '')[:16]}"
    tar_bytes = _build_tar_archive(files)

    with _ACTIVE_PROCS_LOCK:
        _ACTIVE_WSL_JOBS[sim_id] = (settings.wsl_distro, job_dir)
    try:
        # 1. Create isolated workspace and extract tar stream via stdin (no host path exposure!)
        rc, _, err, _ = _run_subprocess_with_limits(
            ["wsl", "-d", settings.wsl_distro, "--", "bash", "-c", f"mkdir -p {job_dir} && chmod 700 {job_dir} && tar -xf - -C {job_dir}"],
            cwd=None,
            timeout_s=5,
            max_output_bytes=8192,
            stdin_bytes=tar_bytes,
        )
        if rc != 0:
            return SimulationRunOutput(
                status="runtime_error",
                success=False,
                exit_code=rc,
                compile_stdout="",
                compile_stderr=f"Failed to stage isolated WSL2 workspace: {err}",
                sim_stdout="",
                sim_stderr="",
                vcd_content=None,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode="wsl",
            )

        # 2. Compile using argument array inside isolated job_dir
        if extra_tops:
            top_arg = []
            for t in extra_tops:
                if re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", t):
                    top_arg.extend(["-s", t])
        else:
            top_arg = ["-s", top_module] if (top_module and re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", top_module)) else []
        c_cmd = [
            "wsl",
            "-d",
            settings.wsl_distro,
            "--",
            "timeout",
            f"{settings.sim_timeout_seconds}s",
            "iverilog",
            "-Wall",
            "-I",
            job_dir,
            std_flag,
            "-o",
            f"{job_dir}/sim_out.vvp",
            *top_arg,
            *[f"{job_dir}/{hf}" for hf in hdl_files],
        ]
        c_rc, c_out, c_err, c_to = _run_subprocess_with_limits(
            c_cmd,
            cwd=None,
            timeout_s=settings.sim_timeout_seconds + 2,
            max_output_bytes=settings.sim_max_output_bytes,
            sim_id=sim_id,
        )
        if is_simulation_cancelled(sim_id):
            return SimulationRunOutput(
                status="cancelled",
                success=False,
                exit_code=-1,
                compile_stdout=c_out,
                compile_stderr=c_err + "\nCompilation cancelled by user.",
                sim_stdout="",
                sim_stderr="",
                vcd_content=None,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode="wsl",
            )
        if c_to or c_rc in (124, 137, 152):
            return SimulationRunOutput(
                status="timeout",
                success=False,
                exit_code=-1,
                compile_stdout=c_out,
                compile_stderr=c_err + "\nCompilation timed out.",
                sim_stdout="",
                sim_stderr="",
                vcd_content=None,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode="wsl",
            )
        if c_rc != 0:
            return SimulationRunOutput(
                status="compile_error",
                success=False,
                exit_code=c_rc,
                compile_stdout=c_out,
                compile_stderr=c_err,
                sim_stdout="",
                sim_stderr="",
                vcd_content=None,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode="wsl",
            )
        if compile_only:
            return SimulationRunOutput(
                status="completed",
                success=True,
                exit_code=0,
                compile_stdout=c_out,
                compile_stderr=c_err,
                sim_stdout="Compilation succeeded.",
                sim_stderr="",
                vcd_content=None,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode="wsl",
            )

        # 3. Execute VVP inside job_dir with memory & CPU limits (ulimit) and timeout
        mem_kb = settings.sim_max_memory_mb * 1024
        cpu_s = max(2, int(settings.sim_timeout_seconds) + 2)
        s_cmd = [
            "wsl",
            "-d",
            settings.wsl_distro,
            "--",
            "bash",
            "-c",
            f"cd {job_dir} && ulimit -t {cpu_s} -v {mem_kb} && timeout {settings.sim_timeout_seconds}s vvp -n sim_out.vvp",
        ]
        s_rc, s_out, s_err, s_to = _run_subprocess_with_limits(
            s_cmd,
            cwd=None,
            timeout_s=settings.sim_timeout_seconds + 3,
            max_output_bytes=settings.sim_max_output_bytes,
            sim_id=sim_id,
        )
        if is_simulation_cancelled(sim_id):
            return SimulationRunOutput(
                status="cancelled",
                success=False,
                exit_code=-1,
                compile_stdout=c_out,
                compile_stderr=c_err,
                sim_stdout=s_out,
                sim_stderr=s_err + "\nSimulation cancelled by user.",
                vcd_content=None,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode="wsl",
            )
        if s_to or s_rc in (124, 137, 152):
            return SimulationRunOutput(
                status="timeout",
                success=False,
                exit_code=-1,
                compile_stdout=c_out,
                compile_stderr=c_err,
                sim_stdout=s_out,
                sim_stderr=s_err + f"\nSimulation timed out after {settings.sim_timeout_seconds}s.",
                vcd_content=None,
                duration_ms=int((time.perf_counter() - started) * 1000),
                backend_mode="wsl",
            )

        # 4. Extract newest generated VCD file cleanly via bash -s stdin (immune to wsl.exe quote mangling)
        vcd_script = (
            f"cd {job_dir} || exit 1\n"
            "vcd=$(find . -maxdepth 3 -name '*.vcd' -type f -printf '%T@\\t%p\\n' 2>/dev/null | sort -nr | head -n 1 | cut -f2-)\n"
            'if [ -n "$vcd" ]; then\n'
            f'  head -c {settings.sim_max_vcd_bytes} "$vcd"\n'
            "fi\n"
        ).encode("utf-8")
        vcd_rc, vcd_out, _, _ = _run_subprocess_with_limits(
            ["wsl", "-d", settings.wsl_distro, "--", "bash", "-s"],
            cwd=None,
            timeout_s=5,
            max_output_bytes=settings.sim_max_vcd_bytes,
            stdin_bytes=vcd_script,
        )
        vcd_content = vcd_out if (vcd_rc == 0 and vcd_out.strip()) else None

        ok = s_rc == 0
        return SimulationRunOutput(
            status="completed" if ok else "runtime_error",
            success=ok,
            exit_code=s_rc,
            compile_stdout=c_out,
            compile_stderr=c_err,
            sim_stdout=s_out,
            sim_stderr=s_err,
            vcd_content=vcd_content,
            duration_ms=int((time.perf_counter() - started) * 1000),
            backend_mode="wsl",
        )
    finally:
        with _ACTIVE_PROCS_LOCK:
            _ACTIVE_WSL_JOBS.pop(sim_id, None)
        # 5. Always clean up ephemeral workspace
        try:
            _run_subprocess_with_limits(
                ["wsl", "-d", settings.wsl_distro, "--", "rm", "-rf", job_dir],
                cwd=None,
                timeout_s=4,
                max_output_bytes=1024,
            )
        except Exception:
            pass
