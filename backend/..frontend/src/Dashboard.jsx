import { useMemo, useState } from 'react'
import './Dashboard.css'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'completed', label: 'Completed' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'pending', label: 'Pending' }
]

const PAGE_SIZE = 8
const COMPLETED_PAGE_SIZE = 5

const formatDate = value => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      })
}

const formatScore = value => {
  if (value === null || value === undefined || value === '') return '—'
  const score = Number(value)
  return Number.isFinite(score) ? `${score.toFixed(1)}/100` : '—'
}

const statusLabel = status => ({
  completed: 'Completed',
  in_progress: 'In Progress',
  pending: 'Pending'
}[status] || 'Unknown')

function StatusBadge({ status }) {
  return (
    <span className={`dashboard-status dashboard-status-${status || 'unknown'}`}>
      <span aria-hidden="true" />
      {statusLabel(status)}
    </span>
  )
}

function EmptyState({ title, description }) {
  return (
    <div className="dashboard-empty-state">
      <span className="dashboard-empty-icon" aria-hidden="true">✦</span>
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  )
}

function Pagination({ page, pageCount, onPageChange, label }) {
  if (pageCount <= 1) return null

  return (
    <nav className="dashboard-pagination" aria-label={label}>
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
      >
        Previous
      </button>
      <span>Page {page} of {pageCount}</span>
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= pageCount}
      >
        Next
      </button>
    </nav>
  )
}

function InterviewRow({ interview, onViewReport, loadingReportId }) {
  return (
    <tr>
      <td>
        <strong className="history-role">{interview.job_role}</strong>
        <span className="history-subtitle">
          {interview.experience_level} · {interview.interview_type}
        </span>
      </td>
      <td>{formatDate(interview.created_at)}</td>
      <td><StatusBadge status={interview.status} /></td>
      <td>{formatScore(interview.overall_score)}</td>
      <td>
        {interview.report_available ? (
          <button
            type="button"
            className="history-action"
            onClick={() => onViewReport(interview)}
            disabled={loadingReportId === interview.id}
          >
            {loadingReportId === interview.id ? 'Loading…' : 'View report'}
          </button>
        ) : (
          <span className="history-unavailable">—</span>
        )}
      </td>
    </tr>
  )
}

function CompletedRow({ interview, onViewReport, loadingReportId }) {
  return (
    <tr>
      <td>
        <strong className="history-role">{interview.job_role}</strong>
        <span className="history-subtitle">{interview.experience_level}</span>
      </td>
      <td>{formatDate(interview.created_at)}</td>
      <td>{formatDate(interview.completed_at)}</td>
      <td>{formatScore(interview.overall_score)}</td>
      <td>
        {interview.report_available ? (
          <button
            type="button"
            className="history-action"
            onClick={() => onViewReport(interview)}
            disabled={loadingReportId === interview.id}
          >
            {loadingReportId === interview.id ? 'Loading…' : 'View full report'}
          </button>
        ) : (
          <span className="report-unavailable">Not available</span>
        )}
      </td>
    </tr>
  )
}

function Dashboard({
  candidate,
  stats,
  interviews,
  loading,
  error,
  report,
  reportInterview,
  reportLoading,
  reportError,
  pendingReport,
  viewReportLoadingId,
  onRefresh,
  onNewInterview,
  onLogout,
  onViewReport,
  onRetryReport
}) {
  const [statusFilter, setStatusFilter] = useState('all')
  const [historyPage, setHistoryPage] = useState(1)
  const [completedPage, setCompletedPage] = useState(1)
  const history = Array.isArray(interviews) ? interviews : []
  const completedInterviews = useMemo(
    () => history.filter(interview => interview.status === 'completed'),
    [history]
  )
  const filteredHistory = useMemo(
    () => statusFilter === 'all'
      ? history
      : history.filter(interview => interview.status === statusFilter),
    [history, statusFilter]
  )
  const historyPageCount = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE))
  const completedPageCount = Math.max(
    1,
    Math.ceil(completedInterviews.length / COMPLETED_PAGE_SIZE)
  )
  const currentHistoryPage = Math.min(historyPage, historyPageCount)
  const currentCompletedPage = Math.min(completedPage, completedPageCount)
  const visibleHistory = filteredHistory.slice(
    (currentHistoryPage - 1) * PAGE_SIZE,
    currentHistoryPage * PAGE_SIZE
  )
  const visibleCompleted = completedInterviews.slice(
    (currentCompletedPage - 1) * COMPLETED_PAGE_SIZE,
    currentCompletedPage * COMPLETED_PAGE_SIZE
  )

  const handleFilterChange = filter => {
    setStatusFilter(filter)
    setHistoryPage(1)
  }

  const firstName = candidate?.full_name?.trim().split(/\s+/)[0] || 'there'
  const latestScore = report?.overall_score

  return (
    <div className="dashboard-app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">AI</div>
          <div>
            <strong>InterviewPro</strong>
            <small>SMART INTERVIEW PLATFORM</small>
          </div>
        </div>

        <p className="menu-label">WORKSPACE</p>
        <button type="button" className="nav-item active">
          ◈ &nbsp; Dashboard
        </button>
        <button
          type="button"
          className="nav-item"
          onClick={onNewInterview}
        >
          ✦ &nbsp; New Interview
        </button>

        <div className="sidebar-bottom">
          <div className="help-card">
            <strong>Practice with purpose</strong>
            <p>Review your interview feedback and keep building your skills.</p>
          </div>
          <button type="button" className="logout-btn" onClick={onLogout}>
            ↪ &nbsp; Sign out
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <div>
            <p className="dashboard-breadcrumb">Workspace / Dashboard</p>
            <h1>Dashboard</h1>
          </div>
          <div className="dashboard-user">
            <div>
              <strong>{candidate?.full_name || 'Candidate'}</strong>
              <span>{candidate?.email || ''}</span>
            </div>
            <span className="dashboard-user-avatar">
              {(candidate?.full_name || 'U').trim().charAt(0).toUpperCase()}
            </span>
          </div>
        </header>

        <section className="dashboard-welcome">
          <div>
            <span className="dashboard-eyebrow">YOUR INTERVIEW WORKSPACE</span>
            <h2>Welcome back, {firstName}.</h2>
            <p>Build confidence through focused practice and clear, actionable feedback.</p>
            <button type="button" onClick={onNewInterview}>
              Start a new interview <span aria-hidden="true">→</span>
            </button>
          </div>
          <div className="welcome-mark" aria-hidden="true">
            <span>AI</span>
          </div>
        </section>

        {error && (
          <div className="dashboard-error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={onRefresh} disabled={loading}>
              {loading ? 'Refreshing…' : 'Retry'}
            </button>
          </div>
        )}

        <section className="dashboard-stat-grid" aria-label="Interview statistics">
          {[
            {
              label: 'Total Interviews',
              value: stats?.total_interviews,
              note: 'All practice sessions',
              accent: 'violet'
            },
            {
              label: 'Completed',
              value: stats?.completed_interviews,
              note: 'Finished interviews',
              accent: 'green'
            },
            {
              label: 'In Progress',
              value: stats?.in_progress_interviews,
              note: 'Active sessions',
              accent: 'blue'
            },
            {
              label: 'Pending',
              value: stats?.pending_interviews,
              note: 'Not yet started',
              accent: 'amber'
            }
          ].map(stat => (
            <article className={`dashboard-stat-card ${stat.accent}`} key={stat.label}>
              <span>{stat.label}</span>
              <strong>{loading && stats === null ? '—' : stat.value ?? 0}</strong>
              <small>{stat.note}</small>
            </article>
          ))}
        </section>

        <section className="dashboard-primary-grid">
          <article className="dashboard-panel recent-panel">
            <div className="dashboard-panel-heading">
              <div>
                <span className="dashboard-eyebrow">LATEST SESSIONS</span>
                <h2>Recent Interview Activity</h2>
              </div>
              <button
                type="button"
                className="dashboard-refresh-button"
                onClick={onRefresh}
                disabled={loading}
              >
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>

            {loading && history.length === 0 ? (
              <p className="dashboard-inline-state">Loading your interviews…</p>
            ) : history.length === 0 ? (
              <EmptyState
                title="No interview activity yet"
                description="Start a practice interview and it will appear here."
              />
            ) : (
              <div className="recent-activity-list">
                {history.slice(0, 5).map(interview => (
                  <div className="recent-activity-item" key={interview.id}>
                    <span className="recent-activity-icon" aria-hidden="true">✦</span>
                    <div className="recent-activity-copy">
                      <strong>{interview.job_role}</strong>
                      <span>
                        {interview.experience_level} · {formatDate(interview.created_at)}
                      </span>
                    </div>
                    <StatusBadge status={interview.status} />
                  </div>
                ))}
              </div>
            )}
          </article>

          <article className="dashboard-panel performance-summary">
            <div className="dashboard-panel-heading">
              <div>
                <span className="dashboard-eyebrow">REPORT OVERVIEW</span>
                <h2>Performance Summary</h2>
              </div>
              {report && reportInterview?.report_available && (
                <button
                  type="button"
                  className="dashboard-text-link"
                  onClick={() => onViewReport(reportInterview)}
                  disabled={viewReportLoadingId === reportInterview.id}
                >
                  {viewReportLoadingId === reportInterview.id ? 'Loading…' : 'Full report'}
                </button>
              )}
            </div>

            {reportLoading ? (
              <p className="dashboard-inline-state">Loading saved report…</p>
            ) : reportError ? (
              <div className="dashboard-report-error" role="alert">
                <p>{pendingReport ? 'Report generation needs attention.' : reportError}</p>
                <button type="button" onClick={onRetryReport} disabled={reportLoading}>
                  {pendingReport ? 'Retry generation' : 'Retry loading'}
                </button>
              </div>
            ) : report ? (
              <>
                <div className="performance-summary-score">
                  <strong>{formatScore(latestScore)}</strong>
                  <span>Latest overall score</span>
                </div>
                <p className="performance-summary-role">
                  {reportInterview?.job_role || 'Latest interview'}
                  {reportInterview
                    ? ` · ${formatDate(reportInterview.created_at)}`
                    : ''}
                </p>
                <div className="performance-summary-strength">
                  <span>Strengths</span>
                  <p>{typeof report.strengths === 'string'
                    ? report.strengths
                    : 'View your full report for personalized feedback.'}</p>
                </div>
              </>
            ) : (
              <EmptyState
                title="Your report will appear here"
                description="Complete an interview to see your latest evaluation."
              />
            )}
          </article>
        </section>

        <section className="dashboard-panel history-panel">
          <div className="dashboard-panel-heading history-heading">
            <div>
              <span className="dashboard-eyebrow">YOUR PRACTICE RECORD</span>
              <h2>Interview History</h2>
              <p>Review sessions and open the report for a specific interview.</p>
            </div>
            <div className="history-filter-list" aria-label="Filter interviews">
              {FILTERS.map(filter => (
                <button
                  type="button"
                  key={filter.value}
                  className={statusFilter === filter.value ? 'selected' : ''}
                  aria-pressed={statusFilter === filter.value}
                  onClick={() => handleFilterChange(filter.value)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>

          {loading && history.length === 0 ? (
            <p className="dashboard-inline-state">Loading interview history…</p>
          ) : error && history.length === 0 ? (
            <EmptyState
              title="Interview history is unavailable"
              description="Refresh the dashboard to try loading your sessions again."
            />
          ) : filteredHistory.length === 0 ? (
            <EmptyState
              title={history.length === 0 ? 'No interviews yet' : 'No matching interviews'}
              description={history.length === 0
                ? 'Your interviews will be listed here once you start practicing.'
                : 'Try another status filter to see more sessions.'}
            />
          ) : (
            <>
              <div className="dashboard-table-wrap">
                <table className="dashboard-table">
                  <thead>
                    <tr>
                      <th>Interview</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Overall score</th>
                      <th>Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleHistory.map(interview => (
                      <InterviewRow
                        key={interview.id}
                        interview={interview}
                        onViewReport={onViewReport}
                        loadingReportId={viewReportLoadingId}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={currentHistoryPage}
                pageCount={historyPageCount}
                onPageChange={setHistoryPage}
                label="Interview history pages"
              />
            </>
          )}
        </section>

        <section className="dashboard-panel completed-panel">
          <div className="dashboard-panel-heading">
            <div>
              <span className="dashboard-eyebrow">FINISHED SESSIONS</span>
              <h2>Completed Sessions</h2>
              <p>Completion times and report availability for finished interviews.</p>
            </div>
          </div>

          {completedInterviews.length === 0 ? (
            <EmptyState
              title="No completed sessions"
              description="Completed interviews and their reports will appear here."
            />
          ) : (
            <>
              <div className="dashboard-table-wrap">
                <table className="dashboard-table completed-table">
                  <thead>
                    <tr>
                      <th>Job role</th>
                      <th>Interview date</th>
                      <th>Completion date</th>
                      <th>Performance</th>
                      <th>Report availability</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleCompleted.map(interview => (
                      <CompletedRow
                        key={interview.id}
                        interview={interview}
                        onViewReport={onViewReport}
                        loadingReportId={viewReportLoadingId}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={currentCompletedPage}
                pageCount={completedPageCount}
                onPageChange={setCompletedPage}
                label="Completed sessions pages"
              />
            </>
          )}
        </section>

        <footer className="dashboard-footer">
          AI Interviewer Pro <span>·</span> Practice. Improve. Succeed.
        </footer>
      </main>
    </div>
  )
}

export default Dashboard
