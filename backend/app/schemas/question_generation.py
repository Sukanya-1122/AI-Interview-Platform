
from pydantic import BaseModel, Field
from typing import Optional


class QuestionGenerationRequest(BaseModel):
    job_role: str = Field(..., min_length=2)
    experience_level: str
    interview_type: str
    number_of_questions: int = Field(default=5, ge=1, le=20)
    domain: Optional[str] = Field(default=None, max_length=120)
    technical_skills: list[str] = Field(default_factory=list, max_items=20)
    difficulty: str = Field(default="Adaptive", min_length=2, max_length=30)
    interview_id: Optional[int] = Field(default=None, gt=0)


class QuestionGenerationResponse(BaseModel):
    job_role: str
    experience_level: str
    interview_type: str
    number_of_questions: int
    questions: list[str]
