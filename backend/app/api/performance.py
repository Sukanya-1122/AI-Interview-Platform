from fastapi import APIRouter, Depends, HTTPException

from app.models.user import User
from app.core.dependencies import get_current_user

from app.schemas.performance import (
    PerformanceRequest,
    PerformanceResponse
)

from app.services.performance_scorer import (
    calculate_performance_score
)


router = APIRouter(
    prefix="/ai",
    tags=["AI Performance Scoring"]
)


@router.post(
    "/performance-score",
    response_model=PerformanceResponse
)
def generate_performance_score(
    request: PerformanceRequest,
    current_user: User = Depends(get_current_user)
):

    try:
        score = calculate_performance_score(
            evaluation=request.evaluation,
            job_role=request.job_role
        )

        if not score:
            raise HTTPException(
                status_code=500,
                detail="AI could not generate performance score"
            )

        return PerformanceResponse(
            evaluation=request.evaluation,
            performance_score=score
        )

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail="Performance scoring failed"
        ) from error