
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.user import router as user_router
from app.api.auth import router as auth_router
from app.api.interview import router as interview_router
from app.api.question import router as question_router
from app.api.answer import router as answer_router
from app.api.session import router as session_router
from app.api.question_generation import router as question_generation_router
from app.api.followup import router as followup_router
from app.api.answer_evaluation import router as answer_evaluation_router
from app.api.performance import router as performance_router
from app.api.report import router as report_router
from app.api.live_interview import router as live_interview_router
from app.api.dashboard import router as dashboard_router

# New Interview Report API
from app.api.interview_report import router as interview_report_router


app = FastAPI(
    title="AI Interviewer Pro",
    description="Real-Time Conversational AI Interview Platform",
    version="1.0.0"
)


# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After", "X-Retryable"],
)


# Register API routers
app.include_router(user_router)
app.include_router(auth_router)
app.include_router(interview_router)
app.include_router(question_router)
app.include_router(answer_router)
app.include_router(session_router)
app.include_router(question_generation_router)
app.include_router(followup_router)
app.include_router(answer_evaluation_router)
app.include_router(performance_router)
app.include_router(report_router)
app.include_router(live_interview_router)
app.include_router(dashboard_router)

# Register new Interview Report API
app.include_router(interview_report_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to AI Interviewer Pro!",
        "status": "Backend is running successfully"
    }


@app.get("/health")
def health_check():
    return {"status": "healthy"}
