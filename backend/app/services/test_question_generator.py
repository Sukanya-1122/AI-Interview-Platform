
from app.services.question_generator import generate_interview_questions


questions = generate_interview_questions(
    job_role="Python Developer",
    experience_level="Fresher",
    interview_type="Technical",
    number_of_questions=5
)

print("\nGenerated Interview Questions:\n")
print(questions)
