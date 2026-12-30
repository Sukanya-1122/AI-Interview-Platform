from fastapi import APIRouter, Depends, HTTPException
from app.models.user import User
from app.core.dependencies import get_current_user

from app.schemas.followup import (
    FollowupRequest,
    FollowupResponse
)

from app.services.followup_generator import (
    generate_followup_question
)


router = APIRouter(
    prefix="/ai",
    tags=["AI Follow-up Generation"]
)


@router.post(
    "/generate-followup",
    response_model=FollowupResponse
)
def generate_followup(
    request: FollowupRequest,
    current_user: User = Depends(get_current_user)
):

    try:
        followup_question = generate_followup_question(
            original_question=request.original_question,
            candidate_answer=request.candidate_answer,
            job_role=request.job_role
        )

        if not followup_question:
            raise HTTPException(
                status_code=500,
                detail="AI could not generate a follow-up question"
            )

        return FollowupResponse(
            original_question=request.original_question,
            followup_question=followup_question
        )

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail="Follow-up question generation failed"
        ) from error