"""Visual Circuit validation, simulation, and Verilog export endpoints."""

from fastapi import APIRouter, Depends

from app.models.entities import User
from app.schemas.api_schemas import CircuitRequest
from app.services.auth_service import get_current_user
from app.services.circuit_service import (
    export_circuit_to_verilog,
    simulate_visual_circuit,
    validate_circuit,
)

router = APIRouter(tags=["Visual Circuit Simulator"])


@router.post("/api/circuits/validate")
def validate_visual_circuit(payload: CircuitRequest, current_user: User = Depends(get_current_user)):
    return validate_circuit(payload.nodes, payload.edges)


@router.post("/api/circuits/simulate")
def simulate_circuit(payload: CircuitRequest, current_user: User = Depends(get_current_user)):
    return simulate_visual_circuit(payload.nodes, payload.edges, ticks=payload.ticks)


@router.post("/api/circuits/export-verilog")
def export_verilog(payload: CircuitRequest, current_user: User = Depends(get_current_user)):
    return export_circuit_to_verilog(payload.nodes, payload.edges, module_name=payload.module_name)
