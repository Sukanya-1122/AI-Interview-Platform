
import logging
import math

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.interview import Interview
from app.models.interview_question import Question
from app.models.user import User
from app.core.dependencies import get_current_user

from app.schemas.question_generation import (
    QuestionGenerationRequest,
    QuestionGenerationResponse
)

from app.services.question_generator import generate_interview_questions
from app.services.question_generator import QuestionGenerationServiceError


router = APIRouter(
    prefix="/ai",
    tags=["AI Question Generation"]
)

logger = logging.getLogger(__name__)


@router.post(
    "/generate-questions",
    response_model=QuestionGenerationResponse
)
def generate_questions(
    request: QuestionGenerationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        if request.interview_id is not None:
            interview = db.query(Interview.id).filter(
                Interview.id == request.interview_id,
                Interview.user_id == current_user.id
            ).first()

            if not interview:
                raise HTTPException(
                    status_code=404,
                    detail="Interview not found."
                )

        history_query = db.query(
            Question.question_text
        ).join(
            Interview,
            Question.interview_id == Interview.id
        ).filter(
            Interview.user_id == current_user.id
        )

        if request.interview_id is not None:
            history_query = history_query.filter(
                Interview.id != request.interview_id
            )

        previous_questions = [
            row[0]
            for row in history_query.order_by(
                Question.created_at.desc()
            ).all()
            if row[0]
        ]

        generated_text = generate_interview_questions(
            job_role=request.job_role,
            experience_level=request.experience_level,
            interview_type=request.interview_type,
            number_of_questions=request.number_of_questions,
            domain=request.domain,
            technical_skills=request.technical_skills,
            difficulty=request.difficulty,
            previous_questions=previous_questions
        )

        if len(generated_text) != request.number_of_questions:
            raise QuestionGenerationServiceError(
                "Gemini returned an incomplete question set. Please retry.",
                status_code=502,
                retryable=True
            )

        return QuestionGenerationResponse(
            job_role=request.job_role,
            experience_level=request.experience_level,
            interview_type=request.interview_type,
            number_of_questions=len(generated_text),
            questions=generated_text
        )

    except HTTPException:
        raise

    except QuestionGenerationServiceError as error:
        response_headers = {
            "X-Retryable": "true" if error.retryable else "false"
        }
        if error.retry_after is not None and error.retry_after > 0:
            response_headers["Retry-After"] = str(
                max(1, math.ceil(error.retry_after))
            )

        raise HTTPException(
            status_code=(
                error.status_code
                if error.status_code in range(400, 600)
                else 502
            ),
            detail=str(error),
            headers=response_headers
        ) from error

    except Exception as error:
        logger.exception(
            "Question generation handler failed interview_id=%s "
            "requested_count=%s",
            request.interview_id, request.number_of_questions
        )
        raise HTTPException(
            status_code=500,
            detail="Question generation failed due to an internal error.",
            headers={"X-Retryable": "false"}
        ) from error
