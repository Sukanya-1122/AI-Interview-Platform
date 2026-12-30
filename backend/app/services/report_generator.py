from app.services.question_generator import client


def generate_interview_report(
    job_role: str,
    performance_score: str,
    answer_evaluations: str
):
    prompt = f"""
    You are a professional interview report generator.

    Generate a comprehensive final interview report
    based on the following candidate information.

    Job Role: {job_role}

    Performance Scores:
    {performance_score}

    Answer Evaluations:
    {answer_evaluations}

    Include the following sections:

    1. Interview Summary
    2. Overall Performance
    3. Technical Strengths
    4. Areas for Improvement
    5. Communication Feedback
    6. Problem-Solving Assessment
    7. Final Assessment
    8. Recommended Next Steps

    Instructions:
    - Use professional and constructive language.
    - Base the report only on the provided information.
    - Do not invent candidate achievements or skills.
    - Highlight both strengths and improvement areas.
    - Give actionable recommendations.
    - Return a clearly formatted report.
    """

    try:
        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt
        )

        return response.text.strip()

    except Exception as error:
        raise RuntimeError(
            f"Interview report generation failed: {error}"
        ) from error