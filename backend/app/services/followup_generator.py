from app.services.question_generator import client


def generate_followup_question(
    original_question: str,
    candidate_answer: str,
    job_role: str = "General"
):
    prompt = f"""
    You are an experienced technical interviewer.

    Job Role: {job_role}

    Original Interview Question:
    {original_question}

    Candidate's Answer:
    {candidate_answer}

    Instructions:
    1. Understand the candidate's answer.
    2. Generate exactly ONE relevant follow-up question.
    3. The question must be connected to the original question.
    4. Consider the candidate's answer before generating.
    5. Do not repeat the original question.
    6. Return only the follow-up question.
    """

    try:
        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt
        )

        return response.text.strip()

    except Exception as error:
        raise RuntimeError(
            f"Follow-up question generation failed: {error}"
        ) from error