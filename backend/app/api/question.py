
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.interview import Interview
from app.models.interview_question import Question
from app.models.user import User
from app.schemas.interview_question import QuestionCreate, QuestionResponse
from app.core.dependencies import get_current_user


router = APIRouter(
    prefix="/questions",
    tags=["Questions"]
)


@router.post("/", response_model=QuestionResponse, status_code=status.HTTP_201_CREATED)
def create_question(
    question_data: QuestionCreate,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    interview = db.query(Interview).filter(
        Interview.id == question_data.interview_id,
        Interview.user_id == current_user.id
    ).with_for_update().first()

    if not interview:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview not found"
        )

    existing_question = db.query(Question).filter(
        Question.interview_id == question_data.interview_id,
        Question.sequence_number == question_data.sequence_number
    ).first()

    if existing_question:
        existing_question.question_text = question_data.question_text
        existing_question.question_type = question_data.question_type
        db.commit()
        db.refresh(existing_question)
        response.status_code = status.HTTP_200_OK
        return existing_question

    new_question = Question(
        interview_id=question_data.interview_id,
        question_text=question_data.question_text,
        question_type=question_data.question_type,
        sequence_number=question_data.sequence_number
    )

    db.add(new_question)
    db.commit()
    db.refresh(new_question)

    return new_question


@router.get("/{interview_id}", response_model=list[QuestionResponse])
def get_interview_questions(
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

    return db.query(Question).filter(
        Question.interview_id == interview_id
    ).order_by(Question.sequence_number).all()
