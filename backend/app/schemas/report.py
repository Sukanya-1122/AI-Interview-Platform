from pydantic import BaseModel, Field


class ReportRequest(BaseModel):
    job_role: str = Field(..., min_length=2)
    performance_score: str = Field(..., min_length=5)
    answer_evaluations: str = Field(..., min_length=5)


class ReportResponse(BaseModel):
    job_role: str
    final_report: str