from app.services.question_generator import client


def evaluate_interview_answer(
    question: str,
    candidate_answer: str,
    job_role: str = "General"
):
    prompt = f"""
    You are an experienced technical interviewer.

    Evaluate the candidate's interview answer.

    Job Role: {job_role}

    Interview Question:
    {question}

    Candidate Answer:
    {candidate_answer}

    Evaluate the answer based on:

    1. Relevance - Does the answer address the question?
    2. Technical Correctness - Is the information accurate?
    3. Clarity - Is the explanation understandable?
    4. Completeness - Does it cover the important points?

    Return the evaluation in this format:

    Relevance: [Feedback]
    Technical Correctness: [Feedback]
    Clarity: [Feedback]
    Completeness: [Feedback]
    Strengths: [Feedback]
    Areas for Improvement: [Feedback]
    Overall Feedback: [Feedback]
    """

    try:
        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt
        )

        return response.text.strip()

    except Exception as error:
        raise RuntimeError(
            f"Answer evaluation failed: {error}"
        ) from error