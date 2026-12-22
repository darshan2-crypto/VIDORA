"""Remote Access Gatekeeper & Host-Owner Control API."""

from typing import Literal, Optional

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, Field

from app.services.access_control import (
    decide_device,
    get_access_status,
    request_device_access,
    request_tunnel_restart,
    unlock_with_passcode,
    update_owner_config,
)

router = APIRouter(prefix="/api/access", tags=["Remote Access Control"])


class AccessRequestPayload(BaseModel):
    label: str = Field(default="", max_length=64)


class AccessUnlockPayload(BaseModel):
    passcode: str = Field(min_length=1, max_length=128)
    label: str = Field(default="", max_length=64)


class AccessConfigUpdatePayload(BaseModel):
    remote_access_enabled: Optional[bool] = None
    require_explicit_approval: Optional[bool] = None
    require_passcode: Optional[bool] = None
    new_passcode: Optional[str] = Field(default=None, max_length=128)


class DeviceDecisionPayload(BaseModel):
    action: Literal["approve", "revoke", "remove"]


@router.get("/status")
def access_status(
    request: Request,
    x_vidora_device_id: Optional[str] = Header(default=None),
):
    return get_access_status(request, raw_device_id=x_vidora_device_id)


@router.post("/request")
def request_access(
    payload: AccessRequestPayload,
    request: Request,
    x_vidora_device_id: Optional[str] = Header(default=None),
):
    return request_device_access(request, raw_device_id=x_vidora_device_id, label=payload.label)


@router.post("/unlock")
def unlock_access(
    payload: AccessUnlockPayload,
    request: Request,
    x_vidora_device_id: Optional[str] = Header(default=None),
):
    return unlock_with_passcode(
        request,
        raw_device_id=x_vidora_device_id,
        passcode=payload.passcode,
        label=payload.label,
    )


@router.put("/config")
def update_access_config(payload: AccessConfigUpdatePayload, request: Request):
    return update_owner_config(
        request,
        remote_access_enabled=payload.remote_access_enabled,
        require_explicit_approval=payload.require_explicit_approval,
        require_passcode=payload.require_passcode,
        new_passcode=payload.new_passcode,
    )


@router.post("/devices/{device_id}/decision")
def decide_remote_device(device_id: str, payload: DeviceDecisionPayload, request: Request):
    return decide_device(request, device_id=device_id, action=payload.action)


@router.post("/tunnel/restart")
def restart_public_tunnel(request: Request):
    return request_tunnel_restart(request)
