
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session
from datetime import datetime, timezone

from app.database import get_db
from app.models.interview import Interview
from app.models.interview_session import InterviewSession
from app.models.user import User
from app.schemas.interview_session import SessionCreate, SessionResponse
from app.core.dependencies import get_current_user


router = APIRouter(
    prefix="/sessions",
    tags=["Interview Sessions"]
)


# 1. Start Interview Session
@router.post("/", response_model=SessionResponse, status_code=status.HTTP_201_CREATED)
def start_session(
    session_data: SessionCreate,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    interview = db.query(Interview).filter(
        Interview.id == session_data.interview_id,
        Interview.user_id == current_user.id
    ).with_for_update().first()

    if not interview:
        raise HTTPException(
            status_code=404,
            detail="Interview not found"
        )

    if interview.status == "completed":
        raise HTTPException(
            status_code=400,
            detail="Interview is already completed"
        )

    active_session = db.query(InterviewSession).filter(
        InterviewSession.interview_id == interview.id,
        InterviewSession.session_status == "active"
    ).first()

    if active_session:
        response.status_code = status.HTTP_200_OK
        return active_session

    new_session = InterviewSession(
        interview_id=interview.id,
        session_status="active"
    )

    interview.status = "in_progress"

    db.add(new_session)
    db.commit()
    db.refresh(new_session)

    return new_session


# 2. Get Interview Session
@router.get("/{session_id}", response_model=SessionResponse)
def get_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = db.query(InterviewSession).join(
        Interview,
        InterviewSession.interview_id == Interview.id
    ).filter(
        InterviewSession.id == session_id,
        Interview.user_id == current_user.id
    ).first()

    if not session:
        raise HTTPException(
            status_code=404,
            detail="Session not found"
        )

    return session


# 3. End Interview Session
@router.patch("/{session_id}/end", response_model=SessionResponse)
def end_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session = db.query(InterviewSession).join(
        Interview,
        InterviewSession.interview_id == Interview.id
    ).filter(
        InterviewSession.id == session_id,
        Interview.user_id == current_user.id
    ).first()

    if not session:
        raise HTTPException(
            status_code=404,
            detail="Session not found"
        )

    if session.session_status == "completed":
        raise HTTPException(
            status_code=400,
            detail="Session is already completed"
        )

    session.session_status = "completed"
    session.ended_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(session)

    return session
