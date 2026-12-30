from pydantic import BaseModel
from datetime import datetime
from typing import Optional


class AnswerCreate(BaseModel):
    question_id: int
    answer_text: Optional[str] = None


class AnswerResponse(BaseModel):
    id: int
    question_id: int
    answer_text: Optional[str] = None
    evaluation_status: str
    feedback: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True