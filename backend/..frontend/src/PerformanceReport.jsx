import './PerformanceReport.css'

const scoreBreakdown = [
  {
    key: 'technical_knowledge_score',
    label: 'Technical Knowledge',
    description: 'Role-specific knowledge and technical understanding'
  },
  {
    key: 'problem_solving_score',
    label: 'Problem Solving',
    description: 'Reasoning, approach, and solution quality'
  },
  {
    key: 'communication_clarity_score',
    label: 'Communication Clarity',
    description: 'Structure, clarity, and confidence'
  },
  {
    key: 'completeness_score',
    label: 'Answer Completeness',
    description: 'Coverage and supporting detail'
  }
]

const getScore = value => {
  if (value === null || value === undefined || value === '') return null

  const score = Number(value)
  return Number.isFinite(score) ? score : null
}

const displayScore = value => {
  const score = getScore(value)
  return score === null ? '—' : `${score.toFixed(1)}`
}

const displayValue = value => {
  if (value === null || value === undefined || value === '') {
    return 'Not provided in this report.'
  }

  if (Array.isArray(value)) {
    return value
      .map(item => typeof item === 'string'
        ? item
        : JSON.stringify(item, null, 2))
      .join('\n')
  }

  if (typeof value === 'object') {
    return JSON.stringify(value, null, 2)
  }

  return String(value)
}

const formatInterviewDate = value => {
  if (!value) return 'Not available'

  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Not available'
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
      })
}

function ReportSection({ eyebrow, title, value }) {
  return (
    <section className="evaluation-section">
      <div className="evaluation-section-heading">
        <span>{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      <p className="evaluation-prose">{displayValue(value)}</p>
    </section>
  )
}

function QuestionCard({ item, index }) {
  const score = getScore(item?.score)
  const progress = score === null
    ? null
    : Math.min(100, Math.max(0, score))

  return (
    <article className="question-evaluation-card">
      <div className="question-card-header">
        <div>
          <span className="question-number">QUESTION {String(index + 1).padStart(2, '0')}</span>
          <h3>{displayValue(item?.question)}</h3>
        </div>
        <div className="question-score" aria-label={`Score ${displayScore(item?.score)} out of 100`}>
          <strong>{displayScore(item?.score)}</strong>
          <span>/ 100</span>
        </div>
      </div>

      <div className="candidate-answer">
        <span>Candidate answer</span>
        <p>{displayValue(item?.candidate_answer)}</p>
      </div>

      <div className="question-feedback-grid">
        <div>
          <h4>What went well</h4>
          <p>{displayValue(item?.strengths)}</p>
        </div>
        <div>
          <h4>Opportunity to improve</h4>
          <p>{displayValue(item?.improvements)}</p>
        </div>
        <div className="question-feedback-detail">
          <h4>Evaluator feedback</h4>
          <p>{displayValue(item?.feedback)}</p>
        </div>
      </div>

      <div
        className="question-progress"
        role="progressbar"
        aria-label={`Question ${index + 1} score`}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={progress ?? 0}
      >
        <span style={{ width: `${progress ?? 0}%` }} />
      </div>
    </article>
  )
}

function PerformanceReport({
  candidateName,
  report,
  interview,
  metadataError,
  onBack
}) {
  const overallScore = getScore(report.overall_score)
  const overallProgress = overallScore === null
    ? 0
    : Math.min(100, Math.max(0, overallScore))
  const questionFeedback = Array.isArray(report.question_wise_feedback)
    ? report.question_wise_feedback
    : []
  const name = candidateName || 'Candidate'

  return (
    <div className="performance-report-page">
      <div className="report-toolbar">
        <button
          type="button"
          className="report-back-button"
          onClick={onBack}
        >
          <span aria-hidden="true">←</span> Back to Dashboard
        </button>
        <button
          type="button"
          className="report-print-button"
          onClick={() => window.print()}
        >
          Print / Save PDF
        </button>
      </div>

      <main className="performance-report-content">
        <header className="performance-report-title">
          <div>
            <span className="report-eyebrow">CANDIDATE ASSESSMENT</span>
            <h1>Interview Performance Report</h1>
            <p>A structured evaluation of interview responses and development opportunities.</p>
          </div>
          <span className="report-id">
            INTERVIEW ID <strong>{report.interview_id ?? '—'}</strong>
          </span>
        </header>

        <section className="candidate-summary-card" aria-label="Candidate and interview details">
          <div className="candidate-avatar" aria-hidden="true">
            {name.trim().charAt(0).toUpperCase() || 'C'}
          </div>
          <div className="candidate-summary-main">
            <span className="report-eyebrow">CANDIDATE</span>
            <h2>{name}</h2>
            <div className="candidate-details-grid">
              <div>
                <span>Job role</span>
                <strong>{interview?.job_role || 'Not available'}</strong>
              </div>
              <div>
                <span>Experience level</span>
                <strong>{interview?.experience_level || 'Not available'}</strong>
              </div>
              <div>
                <span>Interview type</span>
                <strong>{interview?.interview_type || 'Not available'}</strong>
              </div>
              <div>
                <span>Interview date</span>
                <strong>{formatInterviewDate(interview?.created_at)}</strong>
              </div>
            </div>
            {metadataError && (
              <p className="report-metadata-note">{metadataError}</p>
            )}
          </div>
          <span className="assessment-status">Completed evaluation</span>
        </section>

        <section className="report-score-overview" aria-label="Interview scores">
          <div className="overall-score-card">
            <span className="report-eyebrow">OVERALL SCORE</span>
            <div
              className={`overall-score-ring ${overallScore === null ? 'score-unavailable' : ''}`}
              style={{ '--score-fill': `${overallProgress}%` }}
              aria-label={overallScore === null
                ? 'Overall score unavailable'
                : `Overall score ${displayScore(overallScore)} out of 100`}
            >
              <div>
                <strong>{displayScore(overallScore)}</strong>
                <span>out of 100</span>
              </div>
            </div>
            <p>Interview performance</p>
          </div>

          <div className="category-scores">
            {scoreBreakdown.map(category => {
              const score = getScore(report[category.key])
              const progress = score === null
                ? 0
                : Math.min(100, Math.max(0, score))

              return (
                <article className="category-score-card" key={category.key}>
                  <div className="category-score-heading">
                    <div>
                      <h3>{category.label}</h3>
                      <p>{category.description}</p>
                    </div>
                    <strong>{displayScore(score)}<span>{score === null ? '' : '/100'}</span></strong>
                  </div>
                  <div
                    className={`category-progress ${score === null ? 'progress-unavailable' : ''}`}
                    role="progressbar"
                    aria-label={category.label}
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-valuenow={progress}
                  >
                    <span style={{ width: `${progress}%` }} />
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        <div className="report-section-grid">
          <ReportSection
            eyebrow="KEY OBSERVATIONS"
            title="Strengths"
            value={report.strengths}
          />
          <ReportSection
            eyebrow="GROWTH OPPORTUNITIES"
            title="Areas for Improvement"
            value={report.areas_for_improvement}
          />
        </div>

        <section className="evaluation-section question-evaluation-section">
          <div className="evaluation-section-heading">
            <span>RESPONSE-BY-RESPONSE REVIEW</span>
            <h2>Question-wise Evaluation</h2>
            <p>Feedback is based on the questions and answers captured in this interview.</p>
          </div>
          {questionFeedback.length > 0 ? (
            <div className="question-evaluation-list">
              {questionFeedback.map((item, index) => (
                <QuestionCard
                  key={`${report.interview_id ?? 'report'}-${index}`}
                  item={item}
                  index={index}
                />
              ))}
            </div>
          ) : (
            <p className="report-empty-copy">
              No question-level evaluation was included in this report.
            </p>
          )}
        </section>

        <ReportSection
          eyebrow="NEXT STEPS"
          title="Personalized Learning Plan"
          value={report.learning_plan}
        />
        <ReportSection
          eyebrow="SUMMARY"
          title="Final AI Assessment"
          value={report.final_report}
        />

        <footer className="performance-report-footer">
          Generated from the interview report associated with this interview.
        </footer>
      </main>
    </div>
  )
}

export default PerformanceReport
