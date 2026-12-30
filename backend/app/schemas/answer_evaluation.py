from pydantic import BaseModel, Field


class AnswerEvaluationRequest(BaseModel):
    question: str = Field(..., min_length=3)
    candidate_answer: str = Field(..., min_length=2)
    job_role: str = "General"


class AnswerEvaluationResponse(BaseModel):
    question: str
    evaluation: str