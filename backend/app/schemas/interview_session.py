
from pydantic import BaseModel
from datetime import datetime
from typing import Optional


class SessionCreate(BaseModel):
    interview_id: int


class SessionResponse(BaseModel):
    id: int
    interview_id: int
    session_status: str
    started_at: datetime
    ended_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True
