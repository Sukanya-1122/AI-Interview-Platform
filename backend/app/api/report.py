from fastapi import APIRouter, Depends, HTTPException

from app.models.user import User
from app.core.dependencies import get_current_user

from app.schemas.report import (
    ReportRequest,
    ReportResponse
)

from app.services.report_generator import (
    generate_interview_report
)


router = APIRouter(
    prefix="/ai",
    tags=["AI Final Interview Report"]
)


@router.post(
    "/generate-report",
    response_model=ReportResponse
)
def generate_report(
    request: ReportRequest,
    current_user: User = Depends(get_current_user)
):

    try:
        final_report = generate_interview_report(
            job_role=request.job_role,
            performance_score=request.performance_score,
            answer_evaluations=request.answer_evaluations
        )

        if not final_report:
            raise HTTPException(
                status_code=500,
                detail="AI could not generate the final report"
            )

        return ReportResponse(
            job_role=request.job_role,
            final_report=final_report
        )

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail="Final interview report generation failed"
        ) from error