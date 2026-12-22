"""Pydantic request and response schemas for VerilogTutor API."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import AliasChoices, BaseModel, Field


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    username: str = Field(..., min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(..., min_length=6, max_length=128)
    display_name: Optional[str] = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=255, description="Username or email")
    password: str = Field(..., min_length=1, max_length=128)


class RecoverRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)


class RecoverResetRequest(BaseModel):
    token: str = Field(..., min_length=8, max_length=256)
    new_password: str = Field(..., min_length=6, max_length=128)


class ProfileUpdate(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    bio: Optional[str] = Field(default=None, max_length=4000)
    institution: Optional[str] = Field(default=None, max_length=160)
    skill_level: Optional[str] = Field(default=None, pattern=r"^(beginner|intermediate|advanced)$")
    avatar_url: Optional[str] = Field(default=None, max_length=512)


class SettingsUpdate(BaseModel):
    theme: Optional[str] = Field(default=None, min_length=1, max_length=32)
    editor_font_size: Optional[int] = Field(default=None, ge=10, le=28)
    autosave_enabled: Optional[bool] = None
    autosave_interval_ms: Optional[int] = Field(default=None, ge=500, le=60000)
    tab_size: Optional[int] = Field(default=None, ge=2, le=8)
    verilog_standard: Optional[str] = Field(default=None, pattern=r"^(2001|2005|2012)$")
    show_minimap: Optional[bool] = None
    panel_layout_json: Optional[str] = Field(default=None, max_length=32000)


class ProjectFilePayload(BaseModel):
    path: str = Field(..., min_length=1, max_length=255)
    content: str = Field(default="", max_length=500000)
    language: str = Field(default="verilog", max_length=32)
    is_entrypoint: bool = False


class ProjectFileUpdate(BaseModel):
    path: Optional[str] = Field(default=None, min_length=1, max_length=255)
    content: Optional[str] = Field(default=None, max_length=500000)
    language: Optional[str] = Field(default=None, max_length=32)
    is_entrypoint: Optional[bool] = None


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=140)
    description: str = Field(default="", max_length=4000)
    project_type: str = Field(default="rtl", pattern=r"^(rtl|circuit|learning)$")
    top_module: Optional[str] = Field(default=None, max_length=120)
    language_standard: str = Field(default="2005", pattern=r"^(2001|2005|2012)$")
    template: Optional[str] = Field(default=None, max_length=64)
    files: Optional[List[ProjectFilePayload]] = None


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=140)
    description: Optional[str] = Field(default=None, max_length=4000)
    top_module: Optional[str] = Field(default=None, max_length=120)
    language_standard: Optional[str] = Field(default=None, pattern=r"^(2001|2005|2012)$")
    metadata_json: Optional[str] = Field(default=None, max_length=500000)
    is_archived: Optional[bool] = None


class SimulationFileInput(BaseModel):
    path: str = Field(..., min_length=1, max_length=255)
    content: str = Field(..., max_length=500000)


class SimulationRequest(BaseModel):
    project_id: Optional[str] = Field(default=None, max_length=64)
    client_sim_id: Optional[str] = Field(default=None, max_length=64, validation_alias=AliasChoices("client_sim_id", "clientSimId"))
    top_module: str = Field(default="", max_length=120)
    standard: str = Field(default="2005", pattern=r"^(2001|2005|2012|sv|systemverilog)$")
    files: List[SimulationFileInput]


class DebugAnalyzeRequest(BaseModel):
    files: List[SimulationFileInput]
    compile_stderr: str = Field(default="", max_length=100000)
    sim_stderr: str = Field(default="", max_length=100000)


class LessonAssistMessage(BaseModel):
    role: str = Field(..., pattern=r"^(user|assistant)$")
    content: str = Field(..., max_length=8000)


class DebugAssistRequest(BaseModel):
    target_file_path: str = Field(..., min_length=1, max_length=255)
    target_file_content: str = Field(..., max_length=200000)
    context_files: List[SimulationFileInput] = Field(default_factory=list)
    compile_stderr: str = Field(default="", max_length=100000)
    sim_stderr: str = Field(default="", max_length=100000)
    sim_stdout: str = Field(default="", max_length=100000)
    user_question: str = Field(default="", max_length=4000)
    assist_mode: str = Field(default="debug", pattern=r"^(debug|explain|testbench|waveform|socratic|optimize|general)$")
    history: List["LessonAssistMessage"] = Field(default_factory=list)
    waveform_summary: Optional[Dict[str, Any]] = None
    challenge_context: Optional[Dict[str, Any]] = None
    # Optional per-session AI configuration (never logged or stored)
    provider: Optional[str] = Field(default=None, max_length=32)
    model: Optional[str] = Field(default=None, max_length=120)
    base_url: Optional[str] = Field(default=None, max_length=512)
    api_key: Optional[str] = Field(default=None, max_length=512)


class AiConnectionTestRequest(BaseModel):
    provider: str = Field(..., min_length=1, max_length=32)
    model: Optional[str] = Field(default=None, max_length=120)
    base_url: Optional[str] = Field(default=None, max_length=512)
    api_key: Optional[str] = Field(default=None, max_length=512)


class AiTrainingEntryCreate(BaseModel):
    topic: str = Field(..., min_length=2, max_length=160)
    answer: str = Field(..., min_length=2, max_length=8000)
    code_snippet: str = Field(
        default="",
        max_length=20000,
        validation_alias=AliasChoices("code_snippet", "codeSnippet"),
    )


class SimulatorConfigUpdate(BaseModel):
    simulator_mode: str = Field(..., pattern=r"^(auto|wsl|native|docker)$")
    wsl_distro: Optional[str] = Field(default=None, max_length=64)
    iverilog_path: Optional[str] = Field(default=None, max_length=180)
    vvp_path: Optional[str] = Field(default=None, max_length=180)
    docker_sim_image: Optional[str] = Field(default=None, max_length=128)


class CircuitRequest(BaseModel):
    nodes: List[Dict[str, Any]]
    edges: List[Dict[str, Any]]
    ticks: int = Field(default=16, ge=2, le=128)
    module_name: str = Field(default="visual_circuit", max_length=120)


class LessonProgressUpdate(BaseModel):
    status: str = Field(..., pattern=r"^(not_started|in_progress|completed)$")
    quiz_score: Optional[int] = Field(default=None, ge=0, le=100)
    notes: Optional[str] = None


class LessonAssistRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    history: List[LessonAssistMessage] = Field(default_factory=list)
    lab_code: str = Field(default="", max_length=200000, validation_alias=AliasChoices("lab_code", "labCode"))
    lab_challenge_title: str = Field(default="", validation_alias=AliasChoices("lab_challenge_title", "labChallengeTitle"))
    lab_compile_error: str = Field(default="", validation_alias=AliasChoices("lab_compile_error", "labCompileError"))
    lab_sim_output: str = Field(default="", validation_alias=AliasChoices("lab_sim_output", "labSimOutput"))
    lab_failed_cases: List[str] = Field(default_factory=list, validation_alias=AliasChoices("lab_failed_cases", "labFailedCases"))
    provider: Optional[str] = None
    model: Optional[str] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = None


class ChallengeSubmitRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=200000)
    standard: str = "2005"


class ChallengeRunRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=200000)
    standard: str = "2005"
    custom_testbench: Optional[str] = Field(default=None, max_length=200000)
    structured_cases: Optional[List[Dict[str, Any]]] = None


class ChallengeNoteUpdate(BaseModel):
    note: str = Field(default="", max_length=120000)


class NotesPdfExportRequest(BaseModel):
    title: str = Field(default="Study Notes", max_length=200)
    notes: List[Dict[str, Any]] = Field(default_factory=list)
    scratchpad: str = Field(default="", max_length=50000)
