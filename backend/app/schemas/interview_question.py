from pydantic import BaseModel
from datetime import datetime


class QuestionCreate(BaseModel):
    interview_id: int
    question_text: str
    question_type: str
    sequence_number: int


class QuestionResponse(BaseModel):
    id: int
    interview_id: int
    question_text: str
    question_type: str
    sequence_number: int
    created_at: datetime

    class Config:
        from_attributes = True