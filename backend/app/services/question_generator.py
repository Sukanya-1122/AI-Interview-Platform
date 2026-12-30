import json
import logging
import os
import random
import re
import time
import unicodedata
import uuid
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from difflib import SequenceMatcher
from typing import Optional, Sequence
from pathlib import Path

from dotenv import load_dotenv
from google import genai


logger = logging.getLogger(__name__)

BASE_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BASE_DIR / ".env")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

if not GEMINI_API_KEY:
    raise ValueError("GEMINI_API_KEY is missing in backend/.env")


client = genai.Client(api_key=GEMINI_API_KEY)
QUESTION_MODEL_NAME = "gemini-3.5-flash"
QUESTION_FALLBACK_MODEL_NAME = os.getenv("GEMINI_QUESTION_FALLBACK_MODEL")
MAX_GEMINI_RETRY_ATTEMPTS = 3
GEMINI_RETRY_BASE_SECONDS = 1.0
GEMINI_RETRY_MAX_SECONDS = 8.0
MAX_GENERATION_ATTEMPTS = 3
MAX_PROMPT_HISTORY = 40
_RETRYABLE_STATUS_CODES = {429, 500, 502, 503}

_STOP_WORDS = {
    "a", "an", "and", "are", "as", "at", "be", "been", "being", "by",
    "can", "could", "did", "do", "does", "for", "from", "how", "in",
    "into", "is", "it", "its", "of", "on", "or", "should", "that",
    "the", "their", "then", "this", "to", "use", "what", "when",
    "where", "which", "while", "why", "will", "with", "would", "you",
    "your"
}

_ML_TOPICS = [
    "Machine Learning Fundamentals",
    "Supervised and Unsupervised Learning",
    "Classification and Regression",
    "ML Algorithms",
    "Feature Engineering",
    "Model Evaluation",
    "Overfitting and Underfitting",
    "Regularization",
    "Data Preprocessing",
    "Real-world ML Applications",
    "Model Deployment and Monitoring",
    "Practical Problem Solving"
]

_PYTHON_TOPICS = [
    "Python Fundamentals",
    "Data Structures",
    "Functions",
    "Object-Oriented Programming",
    "Exception Handling",
    "Iterators and Generators",
    "Decorators",
    "File Handling",
    "Practical Coding Concepts"
]

_DATA_ANALYST_TOPICS = [
    "SQL",
    "Python",
    "Pandas",
    "Data Cleaning",
    "Statistics",
    "Data Visualization",
    "Excel",
    "Analytical Thinking",
    "Business Scenarios"
]

_QUESTION_CATEGORIES = [
    "conceptual",
    "technical",
    "practical scenario",
    "problem solving",
    "application based"
]


class QuestionGenerationServiceError(RuntimeError):
    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int],
        retryable: bool,
        retry_after: Optional[float] = None
    ):
        super().__init__(message)
        self.status_code = status_code
        self.retryable = retryable
        self.retry_after = retry_after


def _error_status_code(error: Exception) -> Optional[int]:
    for value in (
        getattr(error, "code", None),
        getattr(error, "status_code", None),
        getattr(getattr(error, "response", None), "status_code", None)
    ):
        try:
            if value is not None:
                return int(value)
        except (TypeError, ValueError):
            continue
    return None


def _retry_after_seconds(error: Exception) -> Optional[float]:
    response = getattr(error, "response", None)
    headers = getattr(response, "headers", None)
    if headers is None:
        return None

    retry_after = headers.get("Retry-After")
    if not retry_after:
        return None

    try:
        return max(0.0, float(retry_after))
    except (TypeError, ValueError):
        try:
            retry_time = parsedate_to_datetime(retry_after)
            if retry_time.tzinfo is None:
                retry_time = retry_time.replace(tzinfo=timezone.utc)
            return max(
                0.0,
                (retry_time - datetime.now(timezone.utc)).total_seconds()
            )
        except (TypeError, ValueError, OverflowError):
            return None


def _friendly_gemini_error(status_code: Optional[int]) -> str:
    if status_code == 429:
        return (
            "Question generation is temporarily rate limited. "
            "Please wait a moment and retry."
        )
    if status_code == 503:
        return (
            "Gemini is temporarily experiencing high demand. "
            "Please retry shortly."
        )
    if status_code in {500, 502}:
        return (
            "Gemini temporarily failed to generate interview questions. "
            "Please retry shortly."
        )
    if status_code in {401, 403}:
        return (
            "Gemini authentication failed. Check the configured API key "
            "and project access."
        )
    if status_code == 400:
        return (
            "Gemini rejected the question-generation request. "
            "Check the model and request configuration."
        )
    return "Gemini could not generate questions for this request."


def _generate_content_with_retries(
    model_name: str,
    prompt: str,
    max_attempts: int = MAX_GEMINI_RETRY_ATTEMPTS
):
    last_error = None
    last_status = None
    last_retry_after = None

    for attempt in range(1, max_attempts + 1):
        try:
            return client.models.generate_content(
                model=model_name,
                contents=prompt,
                config={
                    "response_mime_type": "application/json",
                    "temperature": 0.85
                }
            )
        except Exception as error:
            status_code = _error_status_code(error)
            if status_code not in _RETRYABLE_STATUS_CODES:
                logger.error(
                    "Gemini question request failed model=%s status=%s "
                    "error_type=%s",
                    model_name,
                    status_code,
                    type(error).__name__
                )
                raise QuestionGenerationServiceError(
                    _friendly_gemini_error(status_code),
                    status_code=status_code,
                    retryable=False
                ) from error

            last_error = error
            last_status = status_code
            last_retry_after = _retry_after_seconds(error)

            if attempt == max_attempts:
                break

            exponential_delay = min(
                GEMINI_RETRY_MAX_SECONDS,
                GEMINI_RETRY_BASE_SECONDS * (2 ** (attempt - 1))
            )
            delay = exponential_delay + random.uniform(
                0,
                exponential_delay * 0.25
            )
            if last_retry_after is not None:
                delay = max(delay, last_retry_after)

            logger.warning(
                "Transient Gemini question error model=%s status=%s "
                "attempt=%s/%s retry_delay_seconds=%.2f",
                model_name,
                status_code,
                attempt,
                max_attempts,
                delay
            )
            time.sleep(delay)

    logger.error(
        "Gemini question retries exhausted model=%s status=%s attempts=%s",
        model_name,
        last_status,
        max_attempts
    )
    raise QuestionGenerationServiceError(
        _friendly_gemini_error(last_status),
        status_code=last_status,
        retryable=True,
        retry_after=last_retry_after
    ) from last_error


def _supported_fallback_model() -> Optional[str]:
    configured_model = QUESTION_FALLBACK_MODEL_NAME
    if not configured_model or configured_model == QUESTION_MODEL_NAME:
        return None

    configured_name = configured_model.removeprefix("models/").casefold()

    try:
        for model in client.models.list():
            model_name = getattr(model, "name", "") or ""
            supported_actions = getattr(model, "supported_actions", None) or []
            if (
                model_name.removeprefix("models/").casefold() == configured_name
                and any(
                    "generatecontent" in str(action).casefold()
                    for action in supported_actions
                )
            ):
                return configured_name
    except Exception as error:
        logger.warning(
            "Could not validate configured Gemini fallback model "
            "error_type=%s",
            type(error).__name__
        )
        return None

    logger.warning(
        "Configured Gemini fallback model is not listed as supporting "
        "generateContent"
    )
    return None


def _generate_question_response(prompt: str):
    fallback_model = _supported_fallback_model()
    primary_attempts = (
        MAX_GEMINI_RETRY_ATTEMPTS - 1
        if fallback_model
        else MAX_GEMINI_RETRY_ATTEMPTS
    )

    try:
        return _generate_content_with_retries(
            QUESTION_MODEL_NAME,
            prompt,
            max_attempts=primary_attempts
        )
    except QuestionGenerationServiceError as primary_error:
        if not primary_error.retryable or not fallback_model:
            raise

        logger.info(
            "Using configured Gemini question fallback model=%s",
            fallback_model
        )
        return _generate_content_with_retries(
            fallback_model,
            prompt,
            max_attempts=1
        )


def normalize_question(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    normalized = "".join(
        character for character in normalized
        if not unicodedata.combining(character)
    )
    normalized = normalized.casefold()
    normalized = re.sub(r"^\s*(?:question\s*)?\d+[\s.)-]+", "", normalized)
    normalized = re.sub(r"[^a-z0-9+#.]+", " ", normalized)
    return " ".join(normalized.split())


def _meaningful_tokens(value: str) -> set[str]:
    return {
        token for token in re.findall(r"[a-z0-9+#]+", normalize_question(value))
        if len(token) > 1 and token not in _STOP_WORDS
    }


def _similarity(left: str, right: str) -> float:
    left_normalized = normalize_question(left)
    right_normalized = normalize_question(right)

    if not left_normalized or not right_normalized:
        return 0.0

    if left_normalized == right_normalized:
        return 1.0

    character_similarity = SequenceMatcher(
        None, left_normalized, right_normalized
    ).ratio()
    left_tokens = _meaningful_tokens(left_normalized)
    right_tokens = _meaningful_tokens(right_normalized)
    token_union = left_tokens | right_tokens
    token_similarity = (
        len(left_tokens & right_tokens) / len(token_union)
        if token_union else 0.0
    )

    return max(character_similarity, token_similarity)


def _same_question(candidate: str, previous: str) -> bool:
    return _similarity(candidate, previous) >= 0.82


def _concept_already_covered(
    concept: str,
    previous_questions: Sequence[str]
) -> bool:
    concept_tokens = _meaningful_tokens(concept)
    normalized_concept = normalize_question(concept)

    if not normalized_concept:
        return False

    for previous in previous_questions:
        normalized_previous = normalize_question(previous)
        if normalized_concept in normalized_previous:
            return True

        previous_tokens = _meaningful_tokens(previous)
        if len(concept_tokens) >= 2 and concept_tokens.issubset(previous_tokens):
            return True

    return False


def _topic_examples(job_role: str, domain: Optional[str]) -> list[str]:
    subject = f"{job_role} {domain or ''}".casefold()

    if "machine learning" in subject or re.search(r"\bml\b", subject):
        return list(_ML_TOPICS)
    if "python" in subject:
        return list(_PYTHON_TOPICS)
    if "data analyst" in subject or "analytics" in subject:
        return list(_DATA_ANALYST_TOPICS)
    return []


def _build_prompt(
    *,
    job_role: str,
    experience_level: str,
    interview_type: str,
    number_of_questions: int,
    domain: Optional[str],
    technical_skills: Sequence[str],
    difficulty: str,
    previous_questions: Sequence[str],
    accepted_questions: Sequence[dict],
    rejected_questions: Sequence[dict],
    variation_key: str
) -> str:
    topics = _topic_examples(job_role, domain)
    random.Random(variation_key).shuffle(topics)
    categories = list(_QUESTION_CATEGORIES)
    random.Random(variation_key + "-categories").shuffle(categories)

    return f"""
You are an experienced interviewer designing a fresh, role-relevant interview.

Generate exactly {number_of_questions} new questions as valid JSON matching:
{{
  "questions": [
    {{
      "question": "One complete interview question",
      "concept": "The specific competency or topic being tested",
      "category": "conceptual, technical, practical scenario, problem solving, or application based",
      "difficulty": "beginner, intermediate, or advanced"
    }}
  ]
}}

Interview context:
- Job role: {job_role}
- Experience level: {experience_level}
- Interview type: {interview_type}
- Selected domain: {domain or "Infer relevant domain from the role"}
- Technical skills: {", ".join(technical_skills) if technical_skills else "Infer appropriate skills from the role"}
- Requested difficulty: {difficulty}
- Variation key for this interview: {variation_key}

Topic examples to broaden coverage, not a restriction:
{json.dumps(topics, ensure_ascii=True)}
Find other relevant topics for the role when appropriate. Avoid testing the same
concept twice in this batch. Cover distinct competencies and vary question order.

For five questions, distribute categories across these styles, one per style
where practical: {", ".join(categories)}. For other counts, balance these styles.
Match difficulty to the candidate's experience and the requested difficulty.
Questions must be realistic, specific, answerable, and not generic trivia.

Previously covered questions from this candidate (do not repeat, paraphrase,
or test the same concept in nearly the same scenario):
{json.dumps(list(previous_questions), ensure_ascii=True)}

Already accepted in this generation (also exclude their concepts):
{json.dumps(list(accepted_questions), ensure_ascii=True)}

Rejected candidates and rejection reason; replace with a different concept:
{json.dumps(list(rejected_questions), ensure_ascii=True)}

Return JSON only, with exactly the requested number of objects. Do not include
Markdown fences, commentary, or text outside the JSON object.
"""


def _parse_generated_questions(response_text: Optional[str]) -> list[dict]:
    if not response_text or not response_text.strip():
        raise ValueError("Gemini returned an empty question response.")

    try:
        response_data = json.loads(response_text)
    except json.JSONDecodeError as error:
        raise ValueError(
            f"Gemini returned invalid JSON: {error.msg}"
        ) from error

    generated = response_data.get("questions") if isinstance(
        response_data, dict
    ) else None
    if not isinstance(generated, list):
        raise ValueError("Gemini response must contain a questions array.")

    parsed = []
    for index, item in enumerate(generated):
        if not isinstance(item, dict):
            raise ValueError(
                f"Gemini question {index + 1} must be a JSON object."
            )

        question = item.get("question")
        concept = item.get("concept")
        if not isinstance(question, str) or len(question.strip()) < 12:
            raise ValueError(
                f"Gemini question {index + 1} is empty or too short."
            )
        if len(question) > 1000:
            raise ValueError(
                f"Gemini question {index + 1} exceeds 1000 characters."
            )
        if not isinstance(concept, str) or not concept.strip():
            raise ValueError(
                f"Gemini question {index + 1} is missing its concept."
            )

        category = str(item.get("category", "")).strip().casefold()
        if category not in _QUESTION_CATEGORIES:
            raise ValueError(
                f"Gemini question {index + 1} has an invalid category."
            )

        difficulty = str(item.get("difficulty", "")).strip().casefold()
        if difficulty not in {"beginner", "intermediate", "advanced"}:
            raise ValueError(
                f"Gemini question {index + 1} has an invalid difficulty."
            )

        parsed.append({
            "question": question.strip(),
            "concept": concept.strip(),
            "category": category,
            "difficulty": difficulty
        })

    return parsed


def generate_interview_questions(
    job_role: str,
    experience_level: str,
    interview_type: str,
    number_of_questions: int = 5,
    domain: Optional[str] = None,
    technical_skills: Optional[Sequence[str]] = None,
    difficulty: str = "Adaptive",
    previous_questions: Optional[Sequence[str]] = None
) -> list[str]:
    if not 1 <= number_of_questions <= 20:
        raise ValueError("Question count must be between 1 and 20.")

    history = list(previous_questions or [])
    seen_questions = list(history)
    accepted = []
    rejected = []
    category_counts = {category: 0 for category in _QUESTION_CATEGORIES}
    max_questions_per_category = (
        number_of_questions + len(_QUESTION_CATEGORIES) - 1
    ) // len(_QUESTION_CATEGORIES)
    skills = list(technical_skills or [])
    variation_key = uuid.uuid4().hex[:12]
    last_validation_error = None

    for attempt in range(MAX_GENERATION_ATTEMPTS):
        remaining = number_of_questions - len(accepted)
        if remaining <= 0:
            break

        prompt = _build_prompt(
            job_role=job_role,
            experience_level=experience_level,
            interview_type=interview_type,
            number_of_questions=remaining,
            domain=domain,
            technical_skills=skills,
            difficulty=difficulty,
            previous_questions=history[:MAX_PROMPT_HISTORY],
            accepted_questions=accepted,
            rejected_questions=rejected[-20:],
            variation_key=f"{variation_key}-{attempt}"
        )

        response = _generate_question_response(prompt)

        try:
            candidates = _parse_generated_questions(response.text)
        except ValueError as error:
            last_validation_error = error
            rejected.append({
                "question": "The previous response",
                "concept": "invalid response format",
                "reason": str(error)
            })
            logger.warning(
                "Gemini returned an invalid question batch on attempt %s: %s",
                attempt + 1,
                error
            )
            continue

        if not candidates:
            last_validation_error = ValueError(
                "Gemini returned no question candidates."
            )
            continue

        for candidate in candidates:
            if len(accepted) == number_of_questions:
                break

            question = candidate["question"]
            concept = candidate["concept"]

            duplicate_question = next(
                (
                    previous for previous in seen_questions
                    if _same_question(question, previous)
                ),
                None
            )
            if duplicate_question is not None:
                rejected.append({
                    "question": question,
                    "concept": concept,
                    "reason": "duplicate or near-duplicate wording"
                })
                continue

            if _concept_already_covered(concept, history):
                rejected.append({
                    "question": question,
                    "concept": concept,
                    "reason": "concept was covered in a previous interview"
                })
                continue

            duplicate_concept = next(
                (
                    prior for prior in accepted
                    if normalize_question(prior["concept"])
                    == normalize_question(concept)
                    or _similarity(prior["concept"], concept) >= 0.8
                ),
                None
            )
            if duplicate_concept is not None:
                rejected.append({
                    "question": question,
                    "concept": concept,
                    "reason": "concept duplicates another question in this batch"
                })
                continue

            if category_counts[candidate["category"]] >= max_questions_per_category:
                rejected.append({
                    "question": question,
                    "concept": concept,
                    "reason": "question category is already balanced"
                })
                continue

            accepted.append(candidate)
            seen_questions.append(question)
            category_counts[candidate["category"]] += 1

    if len(accepted) != number_of_questions:
        detail = (
            f" after invalid Gemini output: {last_validation_error}"
            if last_validation_error else ""
        )
        raise RuntimeError(
            "Could not generate the requested number of distinct questions "
            f"after {MAX_GENERATION_ATTEMPTS} attempts "
            f"({len(accepted)} of {number_of_questions} generated){detail}"
        )

    return [item["question"] for item in accepted]
