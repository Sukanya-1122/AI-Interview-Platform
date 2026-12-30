
from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Text, JSON
from sqlalchemy.sql import func

from app.database import Base


class InterviewReport(Base):
    __tablename__ = "interview_reports"

    id = Column(Integer, primary_key=True, index=True)

    interview_id = Column(
        Integer,
        ForeignKey("interviews.id"),
        nullable=False,
        unique=True
    )

    overall_score = Column(Float, nullable=True)
    technical_knowledge_score = Column(Float, nullable=True)
    answer_relevance_score = Column(Float, nullable=True)
    communication_clarity_score = Column(Float, nullable=True)
    completeness_score = Column(Float, nullable=True)

    strengths = Column(Text, nullable=True)
    areas_for_improvement = Column(Text, nullable=True)

    question_wise_feedback = Column(JSON, nullable=True)
    learning_plan = Column(Text, nullable=True)
    final_report = Column(Text, nullable=True)
    transcript = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )
