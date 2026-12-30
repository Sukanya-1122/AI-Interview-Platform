from app.services.question_generator import client


def calculate_performance_score(
    evaluation: str,
    job_role: str = "General"
):
    prompt = f"""
    You are an experienced professional interview evaluator.

    Job Role: {job_role}

    Candidate Answer Evaluation:
    {evaluation}

    Evaluate the candidate's performance based on:

    1. Technical Knowledge
    2. Answer Relevance
    3. Communication Clarity
    4. Completeness

    Give each category a score from 0 to 100.

    Calculate the overall score as the average of
    the four category scores.

    Return the result in this exact format:

    Technical Knowledge: [score]
    Answer Relevance: [score]
    Communication Clarity: [score]
    Completeness: [score]
    Overall Score: [score]
    Performance Level: [Beginner / Intermediate / Strong]
    Improvement Suggestions: [Suggestions]

    Use fair and consistent scoring.
    Do not invent information that is not present
    in the evaluation.
    """

    try:
        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt
        )

        return response.text.strip()

    except Exception as error:
        raise RuntimeError(
            f"Performance scoring failed: {error}"
        ) from error