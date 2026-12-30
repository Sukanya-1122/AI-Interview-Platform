from datetime import datetime
from typing import Optional

from pydantic import BaseModel


class InterviewCreate(BaseModel):
    job_role: str
    experience_level: str
    interview_type: str


class InterviewResponse(BaseModel):
    id: int
    user_id: int
    job_role: str
    experience_level: str
    interview_type: str
    status: str
    created_at: datetime

    class Config:
        from_attributes = True


class InterviewHistoryResponse(InterviewResponse):
    overall_score: Optional[float] = None
    report_available: bool = False
    completed_at: Optional[datetime] = None