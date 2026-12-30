
import json

from app.services.question_generator import client

MODEL_NAME = "gemini-3.5-flash"


def generate_final_interview_report(
    job_role: str,
    experience_level: str,
    interview_type: str,
    transcript: str
):
    if not transcript or not transcript.strip():
        raise ValueError("Interview transcript is empty.")

    prompt = f"""
You are a professional interview evaluator.

Analyze this interview transcript fairly.

Job Role: {job_role}
Experience Level: {experience_level}
Interview Type: {interview_type}

Transcript:
{transcript}

Return ONLY valid JSON in this structure:

{{
    "overall_score": 0,
    "technical_knowledge_score": 0,
    "problem_solving_score": 0,
    "communication_clarity_score": 0,
    "completeness_score": 0,
    "strengths": "Candidate strengths",
    "areas_for_improvement": "Improvement areas",
    "question_wise_feedback": [
        {{
            "question": "Actual question",
            "candidate_answer": "Actual candidate answer",
            "score": 0,
            "strengths": "Strengths",
            "improvements": "Improvements",
            "feedback": "Detailed feedback"
        }}
    ],
    "learning_plan": "Personalized learning plan",
    "final_report": "Complete professional interview report"
}}

Rules:
- Scores must be between 0 and 100.
- Overall score must be the average of technical knowledge, problem-solving,
  communication clarity, and completeness scores.
- Evaluate only actual candidate answers.
- Never invent missing questions or answers.
- Do not assume skills that are not demonstrated.
- If evidence is insufficient, explain that clearly.
- Give constructive recommendations.
- Return JSON only, without Markdown fences.
"""

    try:
        response = client.models.generate_content(
            model=MODEL_NAME,
            contents=prompt,
            config={
                "response_mime_type": "application/json",
                "temperature": 0.2
            }
        )

        if not response.text:
            raise ValueError("Gemini returned an empty response.")

        report = json.loads(response.text)

        score_fields = [
            "overall_score",
            "technical_knowledge_score",
            "problem_solving_score",
            "communication_clarity_score",
            "completeness_score"
        ]

        required_fields = score_fields + [
            "strengths",
            "areas_for_improvement",
            "question_wise_feedback",
            "learning_plan",
            "final_report"
        ]

        for field in required_fields:
            if field not in report:
                raise ValueError(f"Missing report field: {field}")

        for field in score_fields:
            score = float(report[field])

            if not 0 <= score <= 100:
                raise ValueError(f"Invalid score: {field}")

            report[field] = score

        category_score_fields = [
            "technical_knowledge_score",
            "problem_solving_score",
            "communication_clarity_score",
            "completeness_score"
        ]
        report["overall_score"] = round(
            sum(report[field] for field in category_score_fields)
            / len(category_score_fields),
            1
        )

        if not isinstance(report["question_wise_feedback"], list):
            raise ValueError("Invalid question-wise feedback.")

        return report

    except Exception as error:
        raise RuntimeError(
            f"Final interview report generation failed: {error}"
        ) from error
