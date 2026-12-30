from pydantic import BaseModel, Field


class PerformanceRequest(BaseModel):
    evaluation: str = Field(..., min_length=5)
    job_role: str = "General"


class PerformanceResponse(BaseModel):
    evaluation: str
    performance_score: str