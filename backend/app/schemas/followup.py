from pydantic import BaseModel, Field


class FollowupRequest(BaseModel):
    original_question: str = Field(..., min_length=3)
    candidate_answer: str = Field(..., min_length=2)
    job_role: str = "General"


class FollowupResponse(BaseModel):
    original_question: str
    followup_question: str