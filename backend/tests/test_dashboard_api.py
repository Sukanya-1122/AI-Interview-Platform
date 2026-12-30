import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from fastapi import HTTPException, Response
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.dashboard import get_dashboard_stats
from app.api.interview import get_my_interviews
from app.api.interview_report import get_interview_report
from app.api.question import create_question
from app.api.question_generation import generate_questions
from app.api.session import start_session
from app.database import Base
from app.models.interview import Interview
from app.models.interview_question import Question
from app.models.interview_session import InterviewSession
from app.models.report import InterviewReport
from app.models.user import User
from app.schemas.interview_question import QuestionCreate
from app.schemas.interview_session import SessionCreate
from app.schemas.question_generation import QuestionGenerationRequest
from app.services.question_generator import QuestionGenerationServiceError


class DashboardAndQuestionHistoryTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db = self.session_factory()

        self.user = User(
            id=11,
            full_name="Candidate One",
            email="candidate-one@example.invalid",
            hashed_password="not-used"
        )
        other_user = User(
            id=22,
            full_name="Candidate Two",
            email="candidate-two@example.invalid",
            hashed_password="not-used"
        )
        self.db.add_all([self.user, other_user])
        self.db.flush()

        self.completed = self._interview(self.user.id, "completed")
        self.in_progress = self._interview(self.user.id, "in_progress")
        self.pending = self._interview(self.user.id, "pending")
        self.other_interview = self._interview(other_user.id, "completed")
        self.db.flush()

        self.db.add(InterviewSession(
            interview_id=self.completed.id,
            session_status="completed",
            ended_at=datetime(2026, 12, 1, tzinfo=timezone.utc)
        ))
        self.db.add(InterviewReport(
            interview_id=self.completed.id,
            overall_score=81,
            technical_knowledge_score=82,
            answer_relevance_score=80,
            communication_clarity_score=84,
            completeness_score=78,
            strengths="Clear reasoning",
            areas_for_improvement="Add examples",
            question_wise_feedback=[],
            learning_plan="Practice examples",
            final_report="Strong performance",
            transcript="Candidate answered the questions."
        ))
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _interview(self, user_id, status):
        interview = Interview(
            user_id=user_id,
            job_role="Data Analyst",
            experience_level="Intermediate",
            interview_type="Technical",
            status=status
        )
        self.db.add(interview)
        return interview

    def test_statistics_and_interview_history_are_user_scoped(self):
        stats = get_dashboard_stats(self.db, self.user)
        self.assertEqual(stats, {
            "total_interviews": 3,
            "completed_interviews": 1,
            "in_progress_interviews": 1,
            "pending_interviews": 1
        })

        history = get_my_interviews(self.db, self.user)
        self.assertEqual(len(history), 3)
        completed = next(
            item for item in history if item.id == self.completed.id
        )
        self.assertTrue(completed.report_available)
        self.assertEqual(completed.overall_score, 81)
        self.assertIsNotNone(completed.completed_at)
        self.assertFalse(any(
            item.id == self.other_interview.id for item in history
        ))

    def test_report_lookup_rejects_another_users_interview(self):
        with self.assertRaises(HTTPException) as caught:
            get_interview_report(
                self.other_interview.id,
                self.db,
                self.user
            )

        self.assertEqual(caught.exception.status_code, 404)

    def test_question_generation_receives_only_owned_prior_questions(self):
        old_interview = self._interview(self.user.id, "completed")
        current_interview = self._interview(self.user.id, "pending")
        other_user_interview = self.other_interview
        self.db.flush()
        self.db.add_all([
            Question(
                interview_id=old_interview.id,
                question_text="Prior question about feature pipelines",
                question_type="Technical",
                sequence_number=1
            ),
            Question(
                interview_id=current_interview.id,
                question_text="Question from this interview",
                question_type="Technical",
                sequence_number=1
            ),
            Question(
                interview_id=other_user_interview.id,
                question_text="Private question from another candidate",
                question_type="Technical",
                sequence_number=1
            )
        ])
        self.db.commit()

        request = QuestionGenerationRequest(
            job_role="Data Analyst",
            experience_level="Intermediate",
            interview_type="Technical",
            number_of_questions=2,
            interview_id=current_interview.id,
            domain="Business Analytics",
            technical_skills=["SQL", "Pandas"],
            difficulty="Adaptive"
        )

        with patch(
            "app.api.question_generation.generate_interview_questions",
            return_value=["A valid question one?", "A valid question two?"]
        ) as generate:
            response = generate_questions(request, self.db, self.user)

        self.assertEqual(response.number_of_questions, 2)
        self.assertEqual(
            generate.call_args.kwargs["previous_questions"],
            ["Prior question about feature pipelines"]
        )
        self.assertEqual(
            generate.call_args.kwargs["technical_skills"],
            ["SQL", "Pandas"]
        )

    def test_question_generation_rejects_unowned_interview_id(self):
        request = QuestionGenerationRequest(
            job_role="Data Analyst",
            experience_level="Intermediate",
            interview_type="Technical",
            interview_id=self.other_interview.id
        )

        with patch(
            "app.api.question_generation.generate_interview_questions"
        ) as generate:
            with self.assertRaises(HTTPException) as caught:
                generate_questions(request, self.db, self.user)

        self.assertEqual(caught.exception.status_code, 404)
        generate.assert_not_called()

    def test_transient_generation_error_exposes_retry_metadata(self):
        request = QuestionGenerationRequest(
            job_role="Data Analyst",
            experience_level="Intermediate",
            interview_type="Technical"
        )

        with patch(
            "app.api.question_generation.generate_interview_questions",
            side_effect=QuestionGenerationServiceError(
                "Gemini is temporarily experiencing high demand.",
                status_code=503,
                retryable=True,
                retry_after=4.2
            )
        ):
            with self.assertRaises(HTTPException) as caught:
                generate_questions(request, self.db, self.user)

        self.assertEqual(caught.exception.status_code, 503)
        self.assertEqual(caught.exception.headers["X-Retryable"], "true")
        self.assertEqual(caught.exception.headers["Retry-After"], "5")

    def test_question_retries_update_existing_sequence_instead_of_duplicating(self):
        request = QuestionCreate(
            interview_id=self.pending.id,
            question_text="Initial generated question?",
            question_type="Technical",
            sequence_number=1
        )
        first_response = Response()
        first = create_question(request, first_response, self.db, self.user)

        retry = QuestionCreate(
            interview_id=self.pending.id,
            question_text="Replacement question after retry?",
            question_type="Technical",
            sequence_number=1
        )
        retry_response = Response()
        updated = create_question(retry, retry_response, self.db, self.user)

        self.assertEqual(first.id, updated.id)
        self.assertEqual(retry_response.status_code, 200)
        self.assertEqual(
            self.db.query(Question).filter(
                Question.interview_id == self.pending.id
            ).count(),
            1
        )
        self.assertEqual(updated.question_text, retry.question_text)

    def test_retried_session_start_returns_existing_active_session(self):
        request = SessionCreate(interview_id=self.pending.id)
        first = start_session(request, Response(), self.db, self.user)
        retry_response = Response()
        retried = start_session(request, retry_response, self.db, self.user)

        self.assertEqual(first.id, retried.id)
        self.assertEqual(retry_response.status_code, 200)
        self.assertEqual(
            self.db.query(InterviewSession).filter(
                InterviewSession.interview_id == self.pending.id,
                InterviewSession.session_status == "active"
            ).count(),
            1
        )


if __name__ == "__main__":
    unittest.main()
