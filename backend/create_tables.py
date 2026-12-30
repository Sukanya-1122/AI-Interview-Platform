
from app.database import Base, engine

from app.models.user import User
from app.models.interview import Interview
from app.models.interview_question import Question
from app.models.answer import Answer
from app.models.interview_session import InterviewSession
from app.models.report import InterviewReport

# Create all registered database tables
Base.metadata.create_all(bind=engine)

print("All database tables created successfully!")
