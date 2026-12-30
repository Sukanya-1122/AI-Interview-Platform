from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database import get_db
from app.models.interview import Interview
from app.models.user import User


router = APIRouter(
    prefix="/dashboard",
    tags=["Dashboard"]
)


@router.get("/stats")
def get_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    status_counts = db.query(
        Interview.status,
        func.count(Interview.id)
    ).filter(
        Interview.user_id == current_user.id
    ).group_by(
        Interview.status
    ).all()

    counts = {status: count for status, count in status_counts}

    return {
        "total_interviews": sum(counts.values()),
        "completed_interviews": counts.get("completed", 0),
        "in_progress_interviews": counts.get("in_progress", 0),
        "pending_interviews": counts.get("pending", 0)
    }
