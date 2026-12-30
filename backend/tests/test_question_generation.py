import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from google.genai.errors import ServerError

from app.services import question_generator


def candidate(question, concept, category, difficulty="intermediate"):
    return {
        "question": question,
        "concept": concept,
        "category": category,
        "difficulty": difficulty
    }


def response(*questions):
    return SimpleNamespace(
        text=json.dumps({"questions": list(questions)})
    )


class QuestionGenerationTests(unittest.TestCase):
    def test_normalization_and_semantic_similarity_detect_rewording(self):
        self.assertEqual(
            question_generator.normalize_question(
                "1. How do you evaluate model performance?"
            ),
            question_generator.normalize_question(
                "How do you evaluate model performance?"
            )
        )
        self.assertTrue(question_generator._same_question(
            "How do you evaluate model performance?",
            "How do you evaluate model performance"
        ))

    def test_transient_503_retries_and_respects_retry_after(self):
        busy = ServerError(
            503,
            {"error": {"message": "temporarily unavailable"}},
            response=SimpleNamespace(headers={"Retry-After": "5"})
        )
        success = SimpleNamespace(text='{"questions":[]}')

        with patch.object(
            question_generator.client.models,
            "generate_content",
            side_effect=[busy, success]
        ) as generate_content, patch.object(
            question_generator.time,
            "sleep"
        ) as sleep, patch.object(
            question_generator.random,
            "uniform",
            return_value=0
        ):
            response = question_generator._generate_content_with_retries(
                "gemini-3.5-flash",
                "Generate a question."
            )

        self.assertIs(response, success)
        self.assertEqual(generate_content.call_count, 2)
        sleep.assert_called_once_with(5.0)

    def test_transient_429_stops_after_three_attempts(self):
        rate_limited = ServerError(
            429,
            {"error": {"message": "rate limited"}}
        )

        with patch.object(
            question_generator.client.models,
            "generate_content",
            side_effect=rate_limited
        ) as generate_content, patch.object(
            question_generator.time,
            "sleep"
        ) as sleep, patch.object(
            question_generator.random,
            "uniform",
            return_value=0
        ):
            with self.assertRaises(
                question_generator.QuestionGenerationServiceError
            ) as caught:
                question_generator._generate_content_with_retries(
                    "gemini-3.5-flash",
                    "Generate a question."
                )

        self.assertEqual(caught.exception.status_code, 429)
        self.assertTrue(caught.exception.retryable)
        self.assertEqual(
            generate_content.call_count,
            question_generator.MAX_GEMINI_RETRY_ATTEMPTS
        )
        self.assertEqual(sleep.call_count, 2)

    def test_permanent_authentication_error_is_not_retried(self):
        unauthorized = ServerError(
            401,
            {"error": {"message": "unauthorized"}}
        )

        with patch.object(
            question_generator.client.models,
            "generate_content",
            side_effect=unauthorized
        ) as generate_content, patch.object(
            question_generator.time,
            "sleep"
        ) as sleep:
            with self.assertRaises(
                question_generator.QuestionGenerationServiceError
            ) as caught:
                question_generator._generate_content_with_retries(
                    "gemini-3.5-flash",
                    "Generate a question."
                )

        self.assertEqual(caught.exception.status_code, 401)
        self.assertFalse(caught.exception.retryable)
        generate_content.assert_called_once()
        sleep.assert_not_called()

    def test_configured_fallback_shares_three_attempt_budget(self):
        unavailable = ServerError(
            503,
            {"error": {"message": "temporarily unavailable"}}
        )
        success = SimpleNamespace(text='{"questions":[]}')

        with patch.object(
            question_generator,
            "QUESTION_FALLBACK_MODEL_NAME",
            "gemini-supported-fallback"
        ), patch.object(
            question_generator,
            "_supported_fallback_model",
            return_value="gemini-supported-fallback"
        ), patch.object(
            question_generator.client.models,
            "generate_content",
            side_effect=[unavailable, unavailable, success]
        ) as generate_content, patch.object(
            question_generator.time,
            "sleep"
        ), patch.object(
            question_generator.random,
            "uniform",
            return_value=0
        ):
            result = question_generator._generate_question_response(
                "Generate a question."
            )

        self.assertIs(result, success)
        self.assertEqual(generate_content.call_count, 3)
        self.assertEqual(
            [
                call.kwargs["model"]
                for call in generate_content.call_args_list
            ],
            [
                question_generator.QUESTION_MODEL_NAME,
                question_generator.QUESTION_MODEL_NAME,
                "gemini-supported-fallback"
            ]
        )

    def test_successful_structured_response_keeps_question_list_shape(self):
        generated = response(
            candidate(
                "How would you validate a model before deployment?",
                "Model validation",
                "technical"
            )
        )

        with patch.object(
            question_generator.client.models,
            "generate_content",
            return_value=generated
        ) as generate_content:
            questions = question_generator.generate_interview_questions(
                job_role="Machine Learning Engineer",
                experience_level="Intermediate",
                interview_type="Technical",
                number_of_questions=1
            )

        self.assertEqual(
            questions,
            ["How would you validate a model before deployment?"]
        )
        self.assertEqual(
            generate_content.call_args.kwargs["config"]["response_mime_type"],
            "application/json"
        )

    def test_retries_duplicate_and_returns_diverse_questions(self):
        first_response = response(
            candidate(
                "How would you use feature engineering to improve a model?",
                "Feature Engineering",
                "conceptual"
            ),
            candidate(
                "Describe how you would investigate model drift in a deployed classifier.",
                "Monitoring deployed models",
                "technical"
            )
        )
        replacement_response = response(
            candidate(
                "Design an experiment to measure a recommendation system's impact on customer retention.",
                "Recommendation system evaluation",
                "practical scenario"
            )
        )

        with patch.object(
            question_generator.client.models,
            "generate_content",
            side_effect=[first_response, replacement_response]
        ) as generate_content:
            questions = question_generator.generate_interview_questions(
                job_role="Machine Learning Engineer",
                experience_level="Intermediate",
                interview_type="Technical",
                number_of_questions=2,
                domain="Applied ML",
                technical_skills=["Python", "model evaluation"],
                previous_questions=[
                    "Explain feature engineering for model pipelines."
                ]
            )

        self.assertEqual(len(questions), 2)
        self.assertNotIn("feature engineering", questions[0].casefold())
        self.assertEqual(generate_content.call_count, 2)
        self.assertIn(
            "Explain feature engineering for model pipelines.",
            generate_content.call_args_list[0].kwargs["contents"]
        )

    def test_generation_stops_after_configured_retry_limit(self):
        duplicate_response = response(
            candidate(
                "Explain feature engineering for model pipelines.",
                "Feature Engineering",
                "conceptual"
            )
        )

        with patch.object(
            question_generator.client.models,
            "generate_content",
            return_value=duplicate_response
        ) as generate_content:
            with self.assertRaisesRegex(
                RuntimeError,
                "after 3 attempts"
            ):
                question_generator.generate_interview_questions(
                    job_role="Machine Learning Engineer",
                    experience_level="Intermediate",
                    interview_type="Technical",
                    number_of_questions=1,
                    previous_questions=[
                        "Explain feature engineering for model pipelines."
                    ]
                )

        self.assertEqual(
            generate_content.call_count,
            question_generator.MAX_GENERATION_ATTEMPTS
        )


if __name__ == "__main__":
    unittest.main()
