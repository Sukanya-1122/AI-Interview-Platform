
import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.core.dependencies import get_current_user

from app.models.user import User
from app.models.interview import Interview
from app.models.report import InterviewReport

from app.services.interview_report_service import (
    generate_final_interview_report
)

from pydantic import BaseModel, Field


router = APIRouter(
    prefix="/interviews",
    tags=["Interview Reports"]
)

logger = logging.getLogger(__name__)


def _report_payload(report: InterviewReport):
    return {
        "interview_id": report.interview_id,
        "overall_score": report.overall_score,
        "technical_knowledge_score": report.technical_knowledge_score,
        "problem_solving_score": report.answer_relevance_score,
        "communication_clarity_score": report.communication_clarity_score,
        "completeness_score": report.completeness_score,
        "strengths": report.strengths,
        "areas_for_improvement": report.areas_for_improvement,
        "question_wise_feedback": report.question_wise_feedback,
        "learning_plan": report.learning_plan,
        "final_report": report.final_report
    }


class InterviewReportRequest(BaseModel):
    transcript: str = Field(..., min_length=1)


@router.get("/reports/latest")
def get_latest_interview_report(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    saved_report = db.query(InterviewReport).join(
        Interview,
        InterviewReport.interview_id == Interview.id
    ).filter(
        Interview.user_id == current_user.id
    ).order_by(
        InterviewReport.created_at.desc(),
        InterviewReport.id.desc()
    ).first()

    return {
        "report": _report_payload(saved_report) if saved_report else None
    }


@router.get("/{interview_id}/report")
def get_interview_report(
    interview_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    interview = db.query(Interview.id).filter(
        Interview.id == interview_id,
        Interview.user_id == current_user.id
    ).first()

    if not interview:
        raise HTTPException(
            status_code=404,
            detail="Interview not found."
        )

    saved_report = db.query(InterviewReport).filter(
        InterviewReport.interview_id == interview_id
    ).first()

    if not saved_report:
        raise HTTPException(
            status_code=404,
            detail="No report is available for this interview."
        )

    return {"report": _report_payload(saved_report)}


@router.post("/{interview_id}/generate-report")
def generate_interview_report_api(
    interview_id: int,
    request: InterviewReportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # 1. Verify interview ownership
    interview = db.query(Interview).filter(
        Interview.id == interview_id,
        Interview.user_id == current_user.id
    ).with_for_update().first()

    if not interview:
        raise HTTPException(
            status_code=404,
            detail="Interview not found."
        )

    # Reuse an existing report so retries do not run Gemini or create duplicates.
    saved_report = db.query(InterviewReport).filter(
        InterviewReport.interview_id == interview_id
    ).first()

    if saved_report:
        return {
            "message": "Interview report already exists.",
            "interview_id": interview_id,
            "report": _report_payload(saved_report)
        }

    # 2. Generate report using Gemini
    try:
        logger.info(
            "Generating interview report for interview_id=%s transcript_chars=%s",
            interview_id,
            len(request.transcript)
        )
        report_data = generate_final_interview_report(
            job_role=interview.job_role,
            experience_level=interview.experience_level,
            interview_type=interview.interview_type,
            transcript=request.transcript
        )

        # Retain the existing database column while exposing its updated
        # problem-solving meaning through the report API.
        saved_report = InterviewReport(
            interview_id=interview_id,
            overall_score=report_data["overall_score"],
            technical_knowledge_score=report_data["technical_knowledge_score"],
            answer_relevance_score=report_data["problem_solving_score"],
            communication_clarity_score=report_data[
                "communication_clarity_score"
            ],
            completeness_score=report_data["completeness_score"],
            strengths=report_data["strengths"],
            areas_for_improvement=report_data["areas_for_improvement"],
            question_wise_feedback=report_data["question_wise_feedback"],
            learning_plan=report_data["learning_plan"],
            final_report=report_data["final_report"],
            transcript=request.transcript
        )
        db.add(saved_report)

        # 4. Commit to PostgreSQL
        db.commit()
        db.refresh(saved_report)
        logger.info(
            "Saved interview report for interview_id=%s",
            interview_id
        )

        # 5. Return saved report
        return {
            "message": "Interview report generated and saved successfully.",
            "interview_id": interview_id,
            "report": _report_payload(saved_report)
        }

    except HTTPException:
        db.rollback()
        raise

    except Exception as error:
        db.rollback()
        logger.exception(
            "Interview report generation failed for interview_id=%s",
            interview_id
        )
        raise HTTPException(
            status_code=500,
            detail="Interview report generation failed. Please retry."
        ) from error
