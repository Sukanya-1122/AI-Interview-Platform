
import { useRef, useState } from 'react'
import './App.css'

import Login from './Login'
import Register from './Register'
import InterviewSetup from './InterviewSetup'
import InterviewRoom from './InterviewRoom'
import PerformanceReport from './PerformanceReport'
import Dashboard from './Dashboard'

const API_URL = 'http://127.0.0.1:8000'

const formatScore = (value) => {
  if (value === null || value === undefined || value === '') return '—'

  const score = Number(value)

  return Number.isFinite(score) ? `${score.toFixed(1)}/100` : '—'
}

function App() {
  const [page, setPage] = useState('login')
  const [accessToken, setAccessToken] = useState('')
  const [user, setUser] = useState(null)
  const [interviewDetails, setInterviewDetails] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [pendingInterviewStart, setPendingInterviewStart] = useState(null)
  const interviewStartInFlight = useRef(false)
  const [questionGenerationError, setQuestionGenerationError] = useState(null)
  const [dashboardStats, setDashboardStats] = useState(null)
  const [interviews, setInterviews] = useState([])
  const [dashboardLoading, setDashboardLoading] = useState(false)
  const [dashboardError, setDashboardError] = useState('')
  const [viewReportLoadingId, setViewReportLoadingId] = useState(null)

  // Interview report states
  const [interviewReport, setInterviewReport] = useState(null)
  const [reportInterview, setReportInterview] = useState(null)
  const [reportMetadataError, setReportMetadataError] = useState('')
  const [pendingReport, setPendingReport] = useState(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState('')

  const authHeaders = (token) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  })

  const loadLatestReport = async (token = accessToken, interviewList = interviews) => {
    try {
      setReportLoading(true)
      setReportError('')

      const response = await fetch(
        `${API_URL}/interviews/reports/latest`,
        { headers: authHeaders(token) }
      )
      const responseData = await response.json()

      if (!response.ok) {
        throw new Error(
          responseData.detail || 'Unable to load your saved interview report.'
        )
      }

      const report = responseData.report || null
      setInterviewReport(report)
      setPendingReport(null)

      if (!report) {
        setReportInterview(null)
        setReportMetadataError('')
        return
      }

      const reportInterviewData = interviewList.find(
        interview => interview.id === report.interview_id
      )
      setReportInterview(reportInterviewData || null)
      setReportMetadataError(
        reportInterviewData
          ? ''
          : 'Interview details are unavailable for this report.'
      )
    } catch (err) {
      console.error('Saved report loading error:', err)
      setReportError(
        err.message || 'Unable to load your saved interview report.'
      )
    } finally {
      setReportLoading(false)
    }
  }

  const loadDashboardData = async (token = accessToken, includeLatestReport = true) => {
    try {
      setDashboardLoading(true)
      setDashboardError('')

      const [statsResponse, interviewsResponse] = await Promise.all([
        fetch(`${API_URL}/dashboard/stats`, {
          headers: authHeaders(token)
        }),
        fetch(`${API_URL}/interviews/`, {
          headers: authHeaders(token)
        })
      ])

      const [statsData, interviewsData] = await Promise.all([
        statsResponse.json(),
        interviewsResponse.json()
      ])

      if (!statsResponse.ok) {
        throw new Error(statsData.detail || 'Unable to load dashboard statistics.')
      }
      if (!interviewsResponse.ok) {
        throw new Error(interviewsData.detail || 'Unable to load interview history.')
      }

      setDashboardStats(statsData)
      setInterviews(interviewsData)

      if (includeLatestReport) {
        await loadLatestReport(token, interviewsData)
      }
    } catch (err) {
      console.error('Dashboard data loading error:', err)
      setDashboardError(err.message || 'Unable to load dashboard data.')
    } finally {
      setDashboardLoading(false)
    }
  }

  // Login and load user profile
  const handleLogin = async (token) => {
    try {
      setLoading(true)
      setError('')

      const response = await fetch(`${API_URL}/auth/me`, {
        headers: authHeaders(token)
      })

      if (!response.ok) {
        throw new Error('Unable to load your profile. Please log in again.')
      }

      const userData = await response.json()

      setAccessToken(token)
      setUser(userData)
      setPage('dashboard')
      await loadDashboardData(token)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // Start a new interview
  const handleStartInterview = async details => {
    if (interviewStartInFlight.current) return
    interviewStartInFlight.current = true

    let pendingStart = pendingInterviewStart

    try {
      setLoading(true)
      setError('')
      setQuestionGenerationError(null)

      if (!pendingStart) {
        pendingStart = {
          details,
          questionData: null,
          interviewData: null
        }
        setPendingInterviewStart(pendingStart)
      }

      let questionData = pendingStart.questionData
      if (!questionData) {
        let questionResponse
        try {
          questionResponse = await fetch(
            `${API_URL}/ai/generate-questions`,
            {
              method: 'POST',
              headers: authHeaders(accessToken),
              body: JSON.stringify({
                job_role: pendingStart.details.job_role,
                experience_level: pendingStart.details.experience_level,
                interview_type: pendingStart.details.interview_type,
                number_of_questions: pendingStart.details.number_of_questions,
                domain: pendingStart.details.domain || null,
                technical_skills: pendingStart.details.technical_skills || [],
                difficulty: pendingStart.details.difficulty || 'Adaptive'
              })
            }
          )
        } catch (networkError) {
          networkError.retryable = true
          networkError.phase = 'question-generation'
          throw networkError
        }

        const responseData = await questionResponse.json().catch(() => ({}))
        if (!questionResponse.ok) {
          const generationError = new Error(
            responseData.detail || 'Question generation failed.'
          )
          const retryableHeader = questionResponse.headers.get('X-Retryable')
          generationError.retryable = retryableHeader === 'true'
            || (
              retryableHeader !== 'false'
              && [429, 500, 502, 503].includes(questionResponse.status)
            )
          generationError.retryAfter = questionResponse.headers.get('Retry-After')
          generationError.phase = 'question-generation'
          throw generationError
        }

        if (
          !Array.isArray(responseData.questions)
          || responseData.questions.length !== pendingStart.details.number_of_questions
        ) {
          const generationError = new Error(
            'The question service returned an incomplete question set.'
          )
          generationError.retryable = true
          generationError.phase = 'question-generation'
          throw generationError
        }

        questionData = responseData
        pendingStart = { ...pendingStart, questionData }
        setPendingInterviewStart(pendingStart)
      }

      let interviewData = pendingStart.interviewData
      if (!interviewData) {
        let interviewResponse
        try {
          interviewResponse = await fetch(`${API_URL}/interviews/`, {
            method: 'POST',
            headers: authHeaders(accessToken),
            body: JSON.stringify({
              job_role: pendingStart.details.job_role,
              experience_level: pendingStart.details.experience_level,
              interview_type: pendingStart.details.interview_type
            })
          })
        } catch (networkError) {
          networkError.retryable = false
          throw networkError
        }
        const interviewResponseData = await interviewResponse.json().catch(() => ({}))

        if (!interviewResponse.ok) {
          const createError = new Error(
            interviewResponseData.detail || 'Could not create interview.'
          )
          createError.retryable = false
          throw createError
        }

        interviewData = interviewResponseData
        pendingStart = { ...pendingStart, interviewData }
        setPendingInterviewStart(pendingStart)
        await loadDashboardData(accessToken, false)
      }

      // Idempotent per interview and sequence, so retries replace partial saves.
      for (let index = 0; index < questionData.questions.length; index++) {
        const saveResponse = await fetch(`${API_URL}/questions/`, {
          method: 'POST',
          headers: authHeaders(accessToken),
          body: JSON.stringify({
            interview_id: interviewData.id,
            question_text: questionData.questions[index],
            question_type: details.interview_type,
            sequence_number: index + 1
          })
        })

        if (!saveResponse.ok) {
          const saveError = await saveResponse.json().catch(() => ({}))
          const error = new Error(
            saveError.detail || 'Could not save interview questions.'
          )
          error.retryable = [429, 500, 502, 503].includes(saveResponse.status)
          throw error
        }
      }

      // Session creation is also idempotent if the response is lost.
      let sessionResponse
      try {
        sessionResponse = await fetch(`${API_URL}/sessions/`, {
          method: 'POST',
          headers: authHeaders(accessToken),
          body: JSON.stringify({
            interview_id: interviewData.id
          })
        })
      } catch (networkError) {
        networkError.retryable = true
        throw networkError
      }

      const sessionData = await sessionResponse.json().catch(() => ({}))

      if (!sessionResponse.ok) {
        const sessionError = new Error(
          sessionData.detail || 'Could not start interview session.'
        )
        sessionError.retryable = [429, 500, 502, 503].includes(sessionResponse.status)
        throw sessionError
      }

      setPendingInterviewStart(null)
      setQuestionGenerationError(null)

      setInterviewDetails({
        ...pendingStart.details,
        interview_id: interviewData.id,
        created_at: interviewData.created_at,
        session_id: sessionData.id,
        questions: questionData.questions
      })

      setPage('interview')
    } catch (err) {
      if (pendingStart) {
        setError('')
        setQuestionGenerationError({
          message: err.message || 'Unable to prepare the interview.',
          retryable: typeof err.retryable === 'boolean'
            ? err.retryable
            : err instanceof TypeError,
          retryAfter: err.retryAfter || null
        })
      } else {
        setError(err.message || 'Something went wrong')
      }
    } finally {
      setLoading(false)
      interviewStartInFlight.current = false
    }
  }

  const handleRetryInterviewStart = async () => {
    if (!pendingInterviewStart || loading) return
    await handleStartInterview(pendingInterviewStart.details)
  }

  // Generate and save the final interview report
  const generateInterviewReport = async (interviewId, transcript) => {
    if (reportLoading) return

    try {
      setReportLoading(true)
      setReportError('')

      const response = await fetch(
        `${API_URL}/interviews/${interviewId}/generate-report`,
        {
          method: 'POST',
          headers: authHeaders(accessToken),
          body: JSON.stringify({
            transcript: transcript
          })
        }
      )

      const responseData = await response.json()

      if (!response.ok) {
        throw new Error(
          responseData.detail || 'Interview report generation failed.'
        )
      }

      if (!responseData.report) {
        throw new Error('The server did not return an interview report.')
      }

      // Store generated report for dashboard display
      setInterviewReport(responseData.report)
      setReportInterview(current => current
        ? {
            ...current,
            report_available: true,
            overall_score: responseData.report.overall_score
          }
        : current)
      await loadDashboardData(accessToken, false)
      setPage('performanceReport')

      // Clear pending report after successful generation
      setPendingReport(null)
      setReportError('')
    } catch (err) {
      console.error('Report generation error:', err)

      setReportError(
        err.message || 'Unable to generate your interview report.'
      )
    } finally {
      setReportLoading(false)
    }
  }

  // Called when the user ends the live interview
  const handleEndInterview = async (transcript) => {
    const completedInterview = interviewDetails

    // Return to dashboard
    setPage('dashboard')
    setReportInterview(completedInterview)
    setReportMetadataError('')
    setInterviewDetails(null)
    setPendingInterviewStart(null)
    setQuestionGenerationError(null)
    setError('')
    setInterviewReport(null)
    setReportError('')

    if (!completedInterview?.interview_id) {
      setReportError('Interview ID is missing. Report cannot be generated.')
      return
    }

    const transcriptText =
      typeof transcript === 'string' ? transcript.trim() : ''

    if (!transcriptText) {
      setReportError(
        'Interview transcript is empty. Please check whether the conversation was recorded.'
      )
      return
    }

    // Preserve transcript so report generation can be retried
    setPendingReport({
      interviewId: completedInterview.interview_id,
      transcript: transcriptText
    })

    await loadDashboardData(accessToken, false)

    // Generate the report
    await generateInterviewReport(
      completedInterview.interview_id,
      transcriptText
    )
  }

  // Retry report generation if the API fails
  const handleRetryReport = async () => {
    if (!pendingReport) {
      return
    }

    await generateInterviewReport(
      pendingReport.interviewId,
      pendingReport.transcript
    )
  }

  const handleViewReport = async interview => {
    setViewReportLoadingId(interview.id)
    setDashboardError('')

    try {
      const response = await fetch(
        `${API_URL}/interviews/${interview.id}/report`,
        { headers: authHeaders(accessToken) }
      )
      const responseData = await response.json()

      if (!response.ok) {
        throw new Error(
          responseData.detail || 'Unable to load this interview report.'
        )
      }

      if (responseData.report?.interview_id !== interview.id) {
        throw new Error('The server returned a report for a different interview.')
      }

      setInterviewReport(responseData.report)
      setReportInterview(interview)
      setReportMetadataError('')
      setReportError('')
      setPage('performanceReport')
    } catch (err) {
      console.error('Interview report loading error:', err)
      setDashboardError(err.message || 'Unable to load this interview report.')
    } finally {
      setViewReportLoadingId(null)
    }
  }

  const handleLogout = () => {
    setAccessToken('')
    setUser(null)
    setInterviewDetails(null)
    setInterviewReport(null)
    setReportInterview(null)
    setReportMetadataError('')
    setDashboardStats(null)
    setInterviews([])
    setDashboardError('')
    setPendingReport(null)
    setReportError('')
    setError('')
    setPendingInterviewStart(null)
    setQuestionGenerationError(null)
    setPage('login')
  }

  const goToDashboard = () => {
    setInterviewDetails(null)
    setError('')
    setPage('dashboard')
  }

  // Login page
  if (page === 'login') {
    return (
      <>
        <Login
          onLogin={handleLogin}
          onShowRegister={() => {
            setError('')
            setPage('register')
          }}
        />
        {error && <p className="app-error">{error}</p>}
        {loading && <p className="app-loading">Loading...</p>}
      </>
    )
  }

  // Registration page
  if (page === 'register') {
    return (
      <Register
        onRegister={() => setPage('login')}
        onShowLogin={() => {
          setError('')
          setPage('login')
        }}
      />
    )
  }

  // Interview setup page
  if (page === 'setup') {
    return (
      <>
        {error && !questionGenerationError && <p className="app-error">{error}</p>}
        <InterviewSetup
          onBack={() => {
            setError('')
            setQuestionGenerationError(null)
            setPendingInterviewStart(null)
            setPage('dashboard')
          }}
          onStart={handleStartInterview}
          onRetryGeneration={handleRetryInterviewStart}
          isLoading={loading}
          hasPendingInterview={Boolean(pendingInterviewStart)}
          generationError={questionGenerationError}
        />
      </>
    )
  }

  // Live interview room
  if (page === 'interview' && interviewDetails) {
    return (
      <InterviewRoom
        interviewDetails={interviewDetails}
        accessToken={accessToken}
        sessionId={interviewDetails.session_id}
        questions={interviewDetails.questions}
        onEndInterview={handleEndInterview}
      />
    )
  }

  if (page === 'performanceReport' && interviewReport) {
    return (
      <PerformanceReport
        candidateName={user?.full_name}
        report={interviewReport}
        interview={reportInterview}
        metadataError={reportMetadataError}
        onBack={goToDashboard}
      />
    )
  }

  // Dashboard
  return (
    <Dashboard
      candidate={user}
      stats={dashboardStats}
      interviews={interviews}
      loading={dashboardLoading}
      error={dashboardError}
      report={interviewReport}
      reportInterview={reportInterview}
      reportLoading={reportLoading}
      reportError={reportError}
      pendingReport={pendingReport}
      viewReportLoadingId={viewReportLoadingId}
      onRefresh={() => loadDashboardData()}
      onNewInterview={() => {
        setError('')
        setPage('setup')
      }}
      onLogout={handleLogout}
      onViewReport={handleViewReport}
      onRetryReport={pendingReport
        ? handleRetryReport
        : () => loadLatestReport()}
    />
  )
}

export default App
