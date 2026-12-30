from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.interview import Interview
from app.models.interview_session import InterviewSession
from app.models.report import InterviewReport
from app.schemas.interview import (
    InterviewCreate,
    InterviewHistoryResponse,
    InterviewResponse
)
from app.models.user import User
from app.core.dependencies import get_current_user


router = APIRouter(
    prefix="/interviews",
    tags=["Interviews"]
)


@router.post("/", response_model=InterviewResponse, status_code=status.HTTP_201_CREATED)
def create_interview(
    interview_data: InterviewCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    new_interview = Interview(
        user_id=current_user.id,
        job_role=interview_data.job_role,
        experience_level=interview_data.experience_level,
        interview_type=interview_data.interview_type
    )

    db.add(new_interview)
    db.commit()
    db.refresh(new_interview)

    return new_interview
@router.get("/", response_model=list[InterviewHistoryResponse])
def get_my_interviews(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    session_completion = db.query(
        InterviewSession.interview_id.label("interview_id"),
        func.max(InterviewSession.ended_at).label("completed_at")
    ).group_by(
        InterviewSession.interview_id
    ).subquery()

    interviews = db.query(
        Interview,
        InterviewReport.overall_score,
        InterviewReport.id,
        session_completion.c.completed_at
    ).outerjoin(
        InterviewReport,
        InterviewReport.interview_id == Interview.id
    ).outerjoin(
        session_completion,
        session_completion.c.interview_id == Interview.id
    ).filter(
        Interview.user_id == current_user.id
    ).order_by(
        Interview.created_at.desc()
    ).all()

    return [
        InterviewHistoryResponse(
            id=interview.id,
            user_id=interview.user_id,
            job_role=interview.job_role,
            experience_level=interview.experience_level,
            interview_type=interview.interview_type,
            status=interview.status,
            created_at=interview.created_at,
            overall_score=overall_score,
            report_available=report_id is not None,
            completed_at=completed_at
        )
        for interview, overall_score, report_id, completed_at in interviews
    ]
@router.patch("/{interview_id}/complete", response_model=InterviewResponse)
def complete_interview(
    interview_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    interview = db.query(Interview).filter(
        Interview.id == interview_id,
        Interview.user_id == current_user.id
    ).first()

    if not interview:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview not found"
        )

    if interview.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Interview already completed"
        )

    interview.status = "completed"

    db.commit()
    db.refresh(interview)

    return interview