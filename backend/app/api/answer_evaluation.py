from fastapi import APIRouter, Depends, HTTPException

from app.models.user import User
from app.core.dependencies import get_current_user

from app.schemas.answer_evaluation import (
    AnswerEvaluationRequest,
    AnswerEvaluationResponse
)

from app.services.answer_evaluator import (
    evaluate_interview_answer
)


router = APIRouter(
    prefix="/ai",
    tags=["AI Answer Evaluation"]
)


@router.post(
    "/evaluate-answer",
    response_model=AnswerEvaluationResponse
)
def evaluate_answer(
    request: AnswerEvaluationRequest,
    current_user: User = Depends(get_current_user)
):

    try:
        evaluation = evaluate_interview_answer(
            question=request.question,
            candidate_answer=request.candidate_answer,
            job_role=request.job_role
        )

        if not evaluation:
            raise HTTPException(
                status_code=500,
                detail="AI could not evaluate the answer"
            )

        return AnswerEvaluationResponse(
            question=request.question,
            evaluation=evaluation
        )

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail="Answer evaluation failed"
        ) from error