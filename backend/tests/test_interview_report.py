import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.api import interview_report
from app.models.interview import Interview
from app.models.report import InterviewReport
from app.services import interview_report_service


REPORT_DATA = {
    "overall_score": 82.0,
    "technical_knowledge_score": 84.0,
    "problem_solving_score": 80.0,
    "communication_clarity_score": 86.0,
    "completeness_score": 78.0,
    "strengths": "Clear explanations",
    "areas_for_improvement": "Add more implementation detail",
    "question_wise_feedback": [],
    "learning_plan": "Practice system design",
    "final_report": "Strong interview performance"
}


class FakeQuery:
    def __init__(self, result):
        self.result = result

    def filter(self, *_args):
        return self

    def join(self, *_args):
        return self

    def order_by(self, *_args):
        return self

    def with_for_update(self):
        return self

    def first(self):
        return self.result


class FakeDB:
    def __init__(self):
        self.interview = Interview(
            id=24,
            user_id=7,
            job_role="Software Engineer",
            experience_level="Mid-level",
            interview_type="Technical",
            status="completed"
        )
        self.saved_report = None
        self.rollback_called = False

    def query(self, model):
        if model is Interview:
            return FakeQuery(self.interview)
        if model is InterviewReport:
            return FakeQuery(self.saved_report)
        raise AssertionError(f"Unexpected query model: {model}")

    def add(self, report):
        self.saved_report = report

    def commit(self):
        pass

    def refresh(self, _report):
        pass

    def rollback(self):
        self.rollback_called = True


class InterviewReportWorkflowTests(unittest.TestCase):
    def test_generator_parses_required_fields_and_calculates_average_score(self):
        response_data = dict(REPORT_DATA, overall_score=12)
        response = SimpleNamespace(
            text=json.dumps(response_data)
        )

        with patch.object(
            interview_report_service.client.models,
            "generate_content",
            return_value=response
        ) as generate_content:
            report = interview_report_service.generate_final_interview_report(
                job_role="Software Engineer",
                experience_level="Mid-level",
                interview_type="Technical",
                transcript="You: I designed and delivered a service."
            )

        self.assertEqual(report["overall_score"], 82.0)
        self.assertIn("problem_solving_score", report)
        self.assertEqual(
            generate_content.call_args.kwargs["model"],
            interview_report_service.MODEL_NAME
        )

    def test_generation_is_saved_once_and_latest_report_is_readable(self):
        db = FakeDB()
        user = SimpleNamespace(id=7)
        request = interview_report.InterviewReportRequest(
            transcript="Alexandra: Tell me about a project.\n"
            "You: I designed and delivered a service."
        )

        with patch.object(
            interview_report,
            "generate_final_interview_report",
            return_value=REPORT_DATA
        ) as generate_report:
            first_response = interview_report.generate_interview_report_api(
                24, request, db, user
            )
            duplicate_response = interview_report.generate_interview_report_api(
                24, request, db, user
            )

        self.assertEqual(generate_report.call_count, 1)
        self.assertEqual(
            db.saved_report.answer_relevance_score,
            REPORT_DATA["problem_solving_score"]
        )
        self.assertEqual(
            db.saved_report.transcript,
            request.transcript
        )
        self.assertEqual(
            first_response["report"]["problem_solving_score"],
            REPORT_DATA["problem_solving_score"]
        )
        self.assertEqual(
            duplicate_response["report"]["interview_id"],
            24
        )

        latest_response = interview_report.get_latest_interview_report(
            db, user
        )
        self.assertEqual(
            latest_response["report"]["final_report"],
            REPORT_DATA["final_report"]
        )


if __name__ == "__main__":
    unittest.main()
