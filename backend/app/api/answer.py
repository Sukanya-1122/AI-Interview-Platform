
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.answer import Answer
from app.models.interview_question import Question
from app.models.interview import Interview
from app.models.user import User
from app.schemas.answer import AnswerCreate, AnswerResponse
from app.core.dependencies import get_current_user


router = APIRouter(
    prefix="/answers",
    tags=["Answers"]
)


@router.post("/", response_model=AnswerResponse, status_code=status.HTTP_201_CREATED)
def create_answer(
    answer_data: AnswerCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    question = db.query(Question).join(
        Interview,
        Question.interview_id == Interview.id
    ).filter(
        Question.id == answer_data.question_id,
        Interview.user_id == current_user.id
    ).first()

    if not question:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Question not found"
        )

    new_answer = Answer(
        question_id=answer_data.question_id,
        answer_text=answer_data.answer_text
    )

    db.add(new_answer)
    db.commit()
    db.refresh(new_answer)

    return new_answer


@router.get("/{question_id}", response_model=list[AnswerResponse])
def get_question_answers(
    question_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    question = db.query(Question).join(
        Interview,
        Question.interview_id == Interview.id
    ).filter(
        Question.id == question_id,
        Interview.user_id == current_user.id
    ).first()

    if not question:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Question not found"
        )

    return db.query(Answer).filter(
        Answer.question_id == question_id
    ).order_by(Answer.created_at).all()
