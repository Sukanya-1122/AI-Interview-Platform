
import { useState } from 'react'
import './InterviewSetup.css'

function InterviewSetup({
  onBack,
  onStart,
  onRetryGeneration,
  isLoading = false,
  hasPendingInterview = false,
  generationError = null
}) {
  const [jobRole, setJobRole] = useState('Python Developer')
  const [experience, setExperience] = useState('Fresher')
  const [interviewType, setInterviewType] = useState('Technical')
  const [questionCount, setQuestionCount] = useState('5')
  const [domain, setDomain] = useState('')
  const [technicalSkills, setTechnicalSkills] = useState('')
  const [difficulty, setDifficulty] = useState('Adaptive')

  const handleSubmit = (event) => {
    event.preventDefault()

    const interviewDetails = {
      job_role: jobRole,
      experience_level: experience,
      interview_type: interviewType,
      number_of_questions: Number(questionCount),
      domain: domain.trim(),
      technical_skills: technicalSkills
        .split(',')
        .map(skill => skill.trim())
        .filter(Boolean),
      difficulty
    }

    onStart(interviewDetails)
  }

  const formDisabled = isLoading || hasPendingInterview

  return (
    <div className="setup-page">
      <header className="setup-header">
        <button
          className="back-btn"
          onClick={onBack}
          disabled={isLoading}
        >
          ← Back to Dashboard
        </button>
        <div className="setup-brand">
          <span>AI</span>
          InterviewerPro
        </div>
      </header>

      <main className="setup-container">
        <div className="setup-heading">
          <span className="setup-tag">PERSONALIZED AI INTERVIEW</span>
          <h1>Configure Your Interview</h1>
          <p>Customize your interview preferences to begin your practice session.</p>
        </div>

        <form className="setup-form" onSubmit={handleSubmit}>
          {isLoading && (
            <div className="setup-generation-status" role="status">
              <span className="setup-spinner" aria-hidden="true" />
              <span>
                Generating your questions and preparing the interview.
                Temporary Gemini errors are retried automatically.
              </span>
            </div>
          )}

          {generationError && (
            <div className="setup-generation-error" role="alert">
              <div>
                <strong>Interview setup could not be completed</strong>
                <p>{generationError.message}</p>
                {generationError.retryAfter && (
                  <small>
                    Gemini requested a wait of approximately {generationError.retryAfter} seconds before retrying.
                  </small>
                )}
              </div>
              {generationError.retryable && (
                <button
                  type="button"
                  className="setup-retry-btn"
                  onClick={onRetryGeneration}
                  disabled={isLoading}
                >
                  Retry
                </button>
              )}
            </div>
          )}

          <div className="form-section">
            <label htmlFor="jobRole">01. Select Job Role</label>
            <p>Which position are you preparing for?</p>
            <select
              id="jobRole"
              value={jobRole}
              onChange={(event) => setJobRole(event.target.value)}
              disabled={formDisabled}
            >
              <option>Python Developer</option>
              <option>AI Engineer</option>
              <option>Data Scientist</option>
              <option>Machine Learning Engineer</option>
              <option>Web Developer</option>
              <option>Data Analyst</option>
              <option>Software Engineer</option>
            </select>
          </div>

          <div className="form-section">
            <label htmlFor="experience">02. Experience Level</label>
            <p>Choose the level that best describes your experience.</p>
            <select
              id="experience"
              value={experience}
              onChange={(event) => setExperience(event.target.value)}
              disabled={formDisabled}
            >
              <option>Fresher</option>
              <option>Intermediate</option>
              <option>Experienced</option>
            </select>
          </div>

          <div className="form-section">
            <label>03. Interview Type</label>
            <p>Select the type of interview you want to practice.</p>
            <div className="type-options">
              {['Technical', 'HR', 'Mixed'].map((type) => (
                <button
                  key={type}
                  type="button"
                  className={`type-option ${interviewType === type ? 'selected' : ''}`}
                  onClick={() => setInterviewType(type)}
                  disabled={formDisabled}
                >
                  <span>{type === 'Technical' ? '⌘' : type === 'HR' ? '◉' : '✦'}</span>
                  <strong>{type}</strong>
                  <small>
                    {type === 'Technical'
                      ? 'Technical knowledge'
                      : type === 'HR'
                      ? 'Behavioral questions'
                      : 'Technical + HR'}
                  </small>
                </button>
              ))}
            </div>
          </div>

          <div className="form-section">
            <label htmlFor="questionCount">04. Number of Questions</label>
            <p>Choose how many questions you want in this session.</p>
            <select
              id="questionCount"
              value={questionCount}
              onChange={(event) => setQuestionCount(event.target.value)}
              disabled={formDisabled}
            >
              <option value="5">5 Questions</option>
              <option value="10">10 Questions</option>
              <option value="15">15 Questions</option>
              <option value="20">20 Questions</option>
            </select>
          </div>

          <div className="form-section">
            <label htmlFor="interviewDomain">05. Domain / Specialization</label>
            <p>Optionally focus questions on a domain relevant to your role.</p>
            <input
              id="interviewDomain"
              type="text"
              value={domain}
              onChange={event => setDomain(event.target.value)}
              placeholder="e.g. Machine Learning, Backend Systems"
              maxLength={120}
              disabled={formDisabled}
            />
          </div>

          <div className="form-section">
            <label htmlFor="technicalSkills">06. Technical Skills</label>
            <p>Enter optional focus areas separated by commas.</p>
            <input
              id="technicalSkills"
              type="text"
              value={technicalSkills}
              onChange={event => setTechnicalSkills(event.target.value)}
              placeholder="e.g. Python, SQL, model evaluation"
              disabled={formDisabled}
            />
          </div>

          <div className="form-section">
            <label htmlFor="interviewDifficulty">07. Interview Difficulty</label>
            <p>Questions adapt to your experience level when Adaptive is selected.</p>
            <select
              id="interviewDifficulty"
              value={difficulty}
              onChange={event => setDifficulty(event.target.value)}
              disabled={formDisabled}
            >
              <option>Adaptive</option>
              <option>Beginner</option>
              <option>Intermediate</option>
              <option>Advanced</option>
            </select>
          </div>

          <div className="setup-summary">
            <strong>Interview Summary</strong>
            <p>
              {jobRole} · {experience} · {interviewType} · {difficulty} · {questionCount} Questions
            </p>
          </div>

          <button
            type="submit"
            className="start-interview-btn"
            disabled={isLoading || (
              hasPendingInterview
              && generationError
              && !generationError.retryable
            )}
          >
            {isLoading
              ? 'Preparing Interview…'
              : hasPendingInterview
                ? 'Resume Interview Setup →'
                : 'Generate Questions & Start →'}
          </button>
        </form>

        <p className="setup-note">
          ✦ Your AI interviewer will personalize questions based on your selections.
        </p>
      </main>
    </div>
  )
}

export default InterviewSetup
