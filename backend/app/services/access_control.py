"""Host-Owner Remote Access Control & Multi-Network Gatekeeper for VIDORA.

Classifies requests into:
- Main Host Owner (strictly loopback HTTP/WS client with no external X-Forwarded-For / Cf-Connecting-Ip / remote Host)
- Remote Clients (LAN Wi-Fi, Tailscale, or Cloudflare Quick Tunnel laptops)

Stores dynamic owner policy in repo-root `.vidora.access.json` (gitignored) so the Main Host
Owner can pause remote access globally, enforce a passcode, require per-laptop approval,
and approve or revoke individual remote laptops live from the Dashboard.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from starlette.requests import HTTPConnection

from app.config import get_settings
from app.services.auth_service import hash_password, verify_password

_LOCK = threading.RLock()
_DEVICE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
_SAFE_HTTPS_URL_RE = re.compile(r"^https://[a-zA-Z0-9.-]{4,180}(?::\d{1,5})?$")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _access_file_path() -> Path:
    return get_settings().repo_root / ".vidora.access.json"


def _public_url_file_path() -> Path:
    return get_settings().repo_root / ".vidora.public_url"


def _tunnel_restart_file_path() -> Path:
    return get_settings().repo_root / ".vidora.tunnel_restart"


def _tunnel_log_file_path() -> Path:
    return get_settings().repo_root / "logs" / "cloudflared-tunnel.log"


def _tunnel_pid_file_path() -> Path:
    return get_settings().repo_root / ".vidora.tunnel.pid"


def _is_pid_running(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _ensure_local_tunnel_daemon_started() -> None:
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    if not get_settings().remote_access_gate_enabled:
        return
    pid_file = _tunnel_pid_file_path()
    try:
        if pid_file.exists():
            pid = int((pid_file.read_text(encoding="utf-8") or "0").strip())
            if _is_pid_running(pid):
                return
    except Exception:
        pass

    script = get_settings().repo_root / "scripts" / "start_cloudflare_tunnel.ps1"
    if not script.is_file():
        return
    if os.name == "nt":
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
        subprocess.Popen(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script), "-TunnelOnly"],
            cwd=str(get_settings().repo_root),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creationflags,
        )


def _default_state() -> Dict[str, Any]:
    return {
        "remoteAccessEnabled": True,
        "requirePasscode": False,
        "passcodeHash": "",
        "requireExplicitApproval": True,
        "devices": {},
    }


def _load_state() -> Dict[str, Any]:
    path = _access_file_path()
    with _LOCK:
        if not path.exists():
            return _default_state()
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            state = _default_state()
            if isinstance(raw, dict):
                state["remoteAccessEnabled"] = bool(raw.get("remoteAccessEnabled", True))
                state["requirePasscode"] = bool(raw.get("requirePasscode", False))
                state["passcodeHash"] = str(raw.get("passcodeHash") or "")
                state["requireExplicitApproval"] = bool(raw.get("requireExplicitApproval", True))
                devices = raw.get("devices")
                if isinstance(devices, dict):
                    state["devices"] = devices
            return state
        except Exception:
            return _default_state()


def _save_state(state: Dict[str, Any]) -> None:
    path = _access_file_path()
    with _LOCK:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
        tmp.replace(path)


def get_public_tunnel_url() -> str:
    if _tunnel_restart_file_path().exists():
        return ""
    p = _public_url_file_path()
    try:
        if p.exists():
            val = p.read_text(encoding="utf-8").strip().rstrip("/")
            if _SAFE_HTTPS_URL_RE.match(val):
                log_p = _tunnel_log_file_path()
                if log_p.exists():
                    tail = log_p.read_text(encoding="utf-8", errors="ignore")[-4000:]
                    if val in log_p.read_text(encoding="utf-8", errors="ignore")[:4000] and "Unauthorized: Tunnel not found" in tail:
                        return ""
                return val
    except Exception:
        pass
    return ""


def get_lan_share_urls(frontend_port: int = 5174) -> List[str]:
    urls: List[str] = []
    seen: set[str] = set()
    try:
        for res in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = res[4][0]
            if not ip or ip.startswith("127.") or ip.startswith("169.254.") or ip.endswith(".1"):
                continue
            if ip not in seen:
                seen.add(ip)
                urls.append(f"http://{ip}:{frontend_port}")
    except Exception:
        pass
    if not urls:
        try:
            for res in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
                ip = res[4][0]
                if ip and not ip.startswith("127.") and not ip.startswith("169.254.") and ip not in seen:
                    seen.add(ip)
                    urls.append(f"http://{ip}:{frontend_port}")
        except Exception:
            pass
    return urls[:4]


def request_tunnel_restart(conn: HTTPConnection) -> Dict[str, Any]:
    require_owner_host(conn)
    with _LOCK:
        pub = _public_url_file_path()
        if pub.exists():
            pub.unlink(missing_ok=True)
        flag = _tunnel_restart_file_path()
        flag.write_text(_now_iso(), encoding="utf-8")
    _ensure_local_tunnel_daemon_started()
    return get_access_status(conn)


def _normalize_ip_or_host(raw: str) -> str:
    s = (raw or "").strip().lower()
    if not s:
        return ""
    if s.startswith("[") and "]" in s:
        return s[1 : s.index("]")]
    # Strip trailing :port only when single colon is present (IPv4 or hostname)
    if s.count(":") == 1:
        return s.split(":", 1)[0]
    return s


def _is_loopback_addr(val: str) -> bool:
    norm = _normalize_ip_or_host(val)
    if norm in ("127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost", "testclient"):
        return True
    try:
        return ipaddress.ip_address(norm).is_loopback
    except ValueError:
        return False


def _is_private_or_lan_ip(val: str) -> bool:
    norm = _normalize_ip_or_host(val)
    try:
        addr = ipaddress.ip_address(norm)
        return addr.is_private and not addr.is_loopback
    except ValueError:
        return False


def summarize_user_agent(ua: str) -> str:
    u = (ua or "").lower()
    os_name = "Device"
    if "windows" in u:
        os_name = "Windows"
    elif "mac os" in u or "macintosh" in u:
        os_name = "macOS"
    elif "android" in u:
        os_name = "Android"
    elif "iphone" in u or "ipad" in u:
        os_name = "iOS"
    elif "linux" in u:
        os_name = "Linux"

    browser = "Browser"
    if "edg/" in u:
        browser = "Edge"
    elif "opr/" in u or "opera" in u:
        browser = "Opera"
    elif "chrome/" in u and "edg/" not in u:
        browser = "Chrome"
    elif "firefox/" in u:
        browser = "Firefox"
    elif "safari/" in u and "chrome/" not in u:
        browser = "Safari"
    return f"{os_name} ({browser})"


def classify_connection(conn: HTTPConnection) -> Dict[str, Any]:
    """Classify HTTP or WebSocket connection strictly into Host Owner vs Remote Network client."""
    headers = conn.headers
    raw_client = (conn.client.host if conn.client else "") or ""

    cf_ip = (headers.get("cf-connecting-ip") or headers.get("true-client-ip") or "").strip()
    cf_ray = (headers.get("cf-ray") or "").strip()
    xff_raw = (headers.get("x-forwarded-for") or "").strip()
    xff_hops = [_normalize_ip_or_host(h) for h in xff_raw.split(",") if h.strip()]
    external_hops = [h for h in xff_hops if h and not _is_loopback_addr(h)]

    fwd_host = (headers.get("x-forwarded-host") or headers.get("host") or "").strip()
    host_only = _normalize_ip_or_host(fwd_host)
    is_local_host = host_only in ("localhost", "127.0.0.1", "::1", "testserver", "")

    if cf_ip or cf_ray:
        return {
            "isOwnerHost": False,
            "clientIp": _normalize_ip_or_host(cf_ip) or (external_hops[0] if external_hops else "cloudflare-tunnel"),
            "networkKind": "Public HTTPS Tunnel",
            "hostHeader": host_only,
        }

    if external_hops:
        ip = external_hops[0]
        kind = "Local Wi-Fi / LAN" if _is_private_or_lan_ip(ip) else "Remote Network"
        return {
            "isOwnerHost": False,
            "clientIp": ip,
            "networkKind": kind,
            "hostHeader": host_only,
        }

    if raw_client and not _is_loopback_addr(raw_client):
        ip = _normalize_ip_or_host(raw_client)
        kind = "Local Wi-Fi / LAN" if _is_private_or_lan_ip(ip) else "Remote Network"
        return {
            "isOwnerHost": False,
            "clientIp": ip,
            "networkKind": kind,
            "hostHeader": host_only,
        }

    if not is_local_host:
        if host_only.endswith(
            (
                ".trycloudflare.com",
                ".cfargotunnel.com",
                ".hf.space",
                ".lhr.life",
                ".localhost.run",
                ".pinggy.link",
                ".pinggy-free.link",
                ".pinggy.net",
                ".pinggy.io",
            )
        ):
            kind = "Public HTTPS Tunnel"
        elif host_only.endswith(".ts.net"):
            kind = "Tailscale VPN"
        else:
            kind = "LAN / Custom Host"
        return {
            "isOwnerHost": False,
            "clientIp": _normalize_ip_or_host(raw_client) or host_only,
            "networkKind": kind,
            "hostHeader": host_only,
        }

    return {
        "isOwnerHost": True,
        "clientIp": "127.0.0.1",
        "networkKind": "Main Host (Owner)",
        "hostHeader": host_only or "localhost",
    }


def _sign_device_token(device_id: str) -> str:
    secret = get_settings().secret_key.encode("utf-8")
    sig = hmac.new(secret, f"vidora-device:{device_id}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{device_id}.{sig}"


def _verify_device_token(device_id: str, token: str) -> bool:
    if not device_id or not token or "." not in token:
        return False
    expected = _sign_device_token(device_id)
    return hmac.compare_digest(expected, token.strip())


def normalize_device_id(raw_id: Optional[str]) -> str:
    cand = (raw_id or "").strip()
    if _DEVICE_ID_RE.match(cand):
        return cand
    return f"dev-{secrets.token_hex(8)}"


def _serialize_device(dev: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "deviceId": str(dev.get("deviceId") or ""),
        "label": str(dev.get("label") or "Remote Laptop"),
        "ip": str(dev.get("ip") or "unknown"),
        "networkKind": str(dev.get("networkKind") or "Remote Network"),
        "userAgentSummary": str(dev.get("userAgentSummary") or ""),
        "status": str(dev.get("status") or "pending"),
        "passcodeVerified": bool(dev.get("passcodeVerified", False)),
        "requestedAt": str(dev.get("requestedAt") or ""),
        "lastSeenAt": str(dev.get("lastSeenAt") or ""),
    }


def _touch_or_create_device(
    state: Dict[str, Any],
    device_id: str,
    info: Dict[str, Any],
    ua: str,
    label: Optional[str] = None,
) -> Dict[str, Any]:
    devices = state.setdefault("devices", {})
    existing = devices.get(device_id)
    now = _now_iso()
    ua_summary = summarize_user_agent(ua)
    if existing is None:
        existing = {
            "deviceId": device_id,
            "label": (label or "").strip()[:48] or f"Remote Laptop ({ua_summary})",
            "ip": info["clientIp"],
            "networkKind": info["networkKind"],
            "userAgentSummary": ua_summary,
            "status": "approved" if (not state["requireExplicitApproval"] and not state["requirePasscode"]) else "pending",
            "passcodeVerified": False,
            "requestedAt": now,
            "lastSeenAt": now,
        }
        devices[device_id] = existing
    else:
        existing["ip"] = info["clientIp"] or existing.get("ip", "")
        existing["networkKind"] = info["networkKind"]
        if ua_summary:
            existing["userAgentSummary"] = ua_summary
        if label and label.strip():
            existing["label"] = label.strip()[:48]
        existing["lastSeenAt"] = now
    return existing


def _evaluate_remote_policy(state: Dict[str, Any], dev: Dict[str, Any]) -> Tuple[bool, str, str]:
    if not state.get("remoteAccessEnabled", True):
        return (
            False,
            "REMOTE_PAUSED",
            "Remote access has been paused by the VIDORA Host Owner on the main laptop.",
        )

    if dev.get("status") == "revoked":
        return (
            False,
            "DEVICE_REVOKED",
            "This remote laptop's access was revoked by the VIDORA Host Owner.",
        )

    require_pass = bool(state.get("requirePasscode") and state.get("passcodeHash"))
    require_approval = bool(state.get("requireExplicitApproval", True))

    if require_pass and not dev.get("passcodeVerified"):
        return (
            False,
            "PASSCODE_REQUIRED",
            "Enter the remote access passcode set by the VIDORA Host Owner.",
        )

    if require_approval and dev.get("status") != "approved":
        return (
            False,
            "APPROVAL_REQUIRED",
            "Waiting for Host Owner approval on the main VIDORA laptop.",
        )

    return True, "ALLOWED", "Remote access granted by VIDORA Host Owner."


def get_access_status(conn: HTTPConnection, raw_device_id: Optional[str] = None, label: Optional[str] = None) -> Dict[str, Any]:
    info = classify_connection(conn)
    settings = get_settings()
    if not settings.remote_access_gate_enabled:
        return {
            "isOwnerHost": False,
            "allowed": True,
            "accessCode": "PUBLIC_HOSTING",
            "message": "Public cloud hosting mode active.",
            "networkKind": info["networkKind"],
            "clientIp": info["clientIp"],
            "remoteAccessEnabled": True,
            "requireExplicitApproval": False,
            "requirePasscode": False,
            "publicUrl": "",
            "lanUrls": [],
            "tunnelRestarting": False,
            "deviceId": normalize_device_id(raw_device_id) if raw_device_id else None,
            "deviceToken": None,
            "deviceStatus": "approved",
            "devices": [],
        }

    with _LOCK:
        state = _load_state()
        public_url = get_public_tunnel_url()
        has_passcode = bool(state.get("requirePasscode") and state.get("passcodeHash"))

        if info["isOwnerHost"]:
            devices_list = sorted(
                [_serialize_device(d) for d in state.get("devices", {}).values()],
                key=lambda d: d["lastSeenAt"],
                reverse=True,
            )
            return {
                "isOwnerHost": True,
                "allowed": True,
                "accessCode": "OWNER_HOST",
                "message": "Main Host Owner console (full local & remote control).",
                "networkKind": info["networkKind"],
                "clientIp": info["clientIp"],
                "remoteAccessEnabled": bool(state["remoteAccessEnabled"]),
                "requireExplicitApproval": bool(state["requireExplicitApproval"]),
                "requirePasscode": has_passcode,
                "publicUrl": public_url,
                "lanUrls": get_lan_share_urls(),
                "tunnelRestarting": _tunnel_restart_file_path().exists(),
                "deviceId": None,
                "deviceToken": None,
                "deviceStatus": "owner",
                "devices": devices_list,
            }

        device_id = normalize_device_id(raw_device_id)
        ua = conn.headers.get("user-agent", "")
        before_count = len(state.get("devices", {}))
        prev_status = state.get("devices", {}).get(device_id, {}).get("status")
        dev = _touch_or_create_device(state, device_id, info, ua, label=label)

        # Auto-approve when Owner disabled per-device approval & passcode (unless explicitly revoked)
        if dev.get("status") == "pending" and not state["requireExplicitApproval"] and not has_passcode:
            dev["status"] = "approved"

        if before_count != len(state["devices"]) or prev_status != dev.get("status") or raw_device_id:
            _save_state(state)

        allowed, code, msg = _evaluate_remote_policy(state, dev)
        issued_token = _sign_device_token(device_id) if allowed else None

        return {
            "isOwnerHost": False,
            "allowed": allowed,
            "accessCode": code,
            "message": msg,
            "networkKind": info["networkKind"],
            "clientIp": info["clientIp"],
            "remoteAccessEnabled": bool(state["remoteAccessEnabled"]),
            "requireExplicitApproval": bool(state["requireExplicitApproval"]),
            "requirePasscode": has_passcode,
            "publicUrl": "",
            "lanUrls": [],
            "tunnelRestarting": False,
            "deviceId": device_id,
            "deviceToken": issued_token,
            "deviceStatus": dev["status"],
            "devices": [],
        }


def request_device_access(conn: HTTPConnection, raw_device_id: Optional[str], label: str = "") -> Dict[str, Any]:
    info = classify_connection(conn)
    if info["isOwnerHost"]:
        return get_access_status(conn)

    device_id = normalize_device_id(raw_device_id)
    ua = conn.headers.get("user-agent", "")
    with _LOCK:
        state = _load_state()
        dev = _touch_or_create_device(state, device_id, info, ua, label=label)
        if dev.get("status") != "revoked" and dev.get("status") != "approved":
            dev["status"] = "pending"
        _save_state(state)
    return get_access_status(conn, raw_device_id=device_id, label=label)


def unlock_with_passcode(conn: HTTPConnection, raw_device_id: Optional[str], passcode: str, label: str = "") -> Dict[str, Any]:
    info = classify_connection(conn)
    if info["isOwnerHost"]:
        return get_access_status(conn)

    with _LOCK:
        state = _load_state()
        if not state.get("remoteAccessEnabled", True):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Remote access is currently paused by the Host Owner.",
            )
        stored_hash = str(state.get("passcodeHash") or "")
        if not stored_hash or not verify_password(passcode, stored_hash):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Incorrect remote access passcode.",
            )

        device_id = normalize_device_id(raw_device_id)
        ua = conn.headers.get("user-agent", "")
        dev = _touch_or_create_device(state, device_id, info, ua, label=label)
        if dev.get("status") == "revoked":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This device has been revoked by the Host Owner.",
            )
        dev["passcodeVerified"] = True
        if not state.get("requireExplicitApproval", True):
            dev["status"] = "approved"
        _save_state(state)

    return get_access_status(conn, raw_device_id=device_id, label=label)


def require_owner_host(conn: HTTPConnection) -> None:
    if not get_settings().remote_access_gate_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Host-owner local controls are disabled in public hosting mode.",
        )
    info = classify_connection(conn)
    if not info["isOwnerHost"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the Main Host Owner on localhost can change remote access controls.",
        )


def update_owner_config(
    conn: HTTPConnection,
    remote_access_enabled: Optional[bool] = None,
    require_explicit_approval: Optional[bool] = None,
    require_passcode: Optional[bool] = None,
    new_passcode: Optional[str] = None,
) -> Dict[str, Any]:
    require_owner_host(conn)
    with _LOCK:
        state = _load_state()
        if remote_access_enabled is not None:
            state["remoteAccessEnabled"] = bool(remote_access_enabled)
        if require_explicit_approval is not None:
            state["requireExplicitApproval"] = bool(require_explicit_approval)
        if new_passcode is not None:
            cleaned = new_passcode.strip()
            if cleaned:
                if len(cleaned) < 4:
                    raise HTTPException(status_code=400, detail="Remote passcode must be at least 4 characters.")
                state["passcodeHash"] = hash_password(cleaned)
                state["requirePasscode"] = True
                # Reset passcode verification on existing devices so the new passcode takes effect
                for d in state.get("devices", {}).values():
                    d["passcodeVerified"] = False
            else:
                state["passcodeHash"] = ""
                state["requirePasscode"] = False
        if require_passcode is not None:
            if require_passcode and not state.get("passcodeHash"):
                raise HTTPException(status_code=400, detail="Enter a passcode before enabling passcode protection.")
            state["requirePasscode"] = bool(require_passcode)
            if not state["requirePasscode"]:
                state["passcodeHash"] = ""
        _save_state(state)
    return get_access_status(conn)


def decide_device(conn: HTTPConnection, device_id: str, action: str) -> Dict[str, Any]:
    require_owner_host(conn)
    act = (action or "").lower().strip()
    if act not in ("approve", "revoke", "remove"):
        raise HTTPException(status_code=400, detail="Action must be 'approve', 'revoke', or 'remove'.")
    with _LOCK:
        state = _load_state()
        devices = state.setdefault("devices", {})
        if device_id not in devices:
            raise HTTPException(status_code=404, detail="Device not found.")
        if act == "remove":
            del devices[device_id]
        elif act == "approve":
            devices[device_id]["status"] = "approved"
            devices[device_id]["passcodeVerified"] = True
        elif act == "revoke":
            devices[device_id]["status"] = "revoked"
            devices[device_id]["passcodeVerified"] = False
        _save_state(state)
    return get_access_status(conn)


def check_connection_gate(conn: HTTPConnection) -> Tuple[bool, int, str, str]:
    """Return (allowed, http_status, access_code, detail_message) for middleware & WS gate."""
    if not get_settings().remote_access_gate_enabled:
        return True, 200, "PUBLIC_HOSTING", ""
    info = classify_connection(conn)
    if info["isOwnerHost"]:
        return True, 200, "OWNER_HOST", ""

    with _LOCK:
        state = _load_state()
        if not state.get("remoteAccessEnabled", True):
            return (
                False,
                403,
                "REMOTE_PAUSED",
                "Remote access has been paused by the VIDORA Host Owner.",
            )

        raw_dev_id = conn.headers.get("x-vidora-device-id") or conn.query_params.get("device_id") or ""
        raw_dev_tok = conn.headers.get("x-vidora-device-token") or conn.query_params.get("device_token") or ""
        devices = state.get("devices", {})
        has_passcode = bool(state.get("requirePasscode") and state.get("passcodeHash"))
        require_approval = bool(state.get("requireExplicitApproval", True))

        if not raw_dev_id or raw_dev_id not in devices:
            if not has_passcode and not require_approval:
                return True, 200, "ALLOWED", ""
            code = "PASSCODE_REQUIRED" if has_passcode else "APPROVAL_REQUIRED"
            return (
                False,
                403,
                code,
                "Remote device authorization required. Complete the VIDORA Access Gate prompt.",
            )

        dev = devices[raw_dev_id]
        allowed, code, msg = _evaluate_remote_policy(state, dev)
        if not allowed:
            return False, 403, code, msg

        if (has_passcode or require_approval) and not _verify_device_token(raw_dev_id, raw_dev_tok):
            return (
                False,
                403,
                "TOKEN_REQUIRED",
                "Missing or invalid device access token. Refresh VIDORA Access Gate.",
            )

        return True, 200, "ALLOWED", ""
