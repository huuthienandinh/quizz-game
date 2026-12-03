import React from 'react'
import { decode } from 'html-entities'
import { nanoid } from 'nanoid'
import './App.css'

/* ==========================================================================
   1. HẰNG SỐ CẤU HÌNH
   ========================================================================== */

const QUIZ_AMOUNT = 10
const API_URL = `https://opentdb.com/api.php?amount=${QUIZ_AMOUNT}`
const OPTION_LETTERS = ['A', 'B', 'C', 'D']

// Dòng mô tả ngắn dưới tiêu đề tương ứng với từng giai đoạn của bài quiz
const HEADER_SUBTITLE_BY_PHASE = {
  idle: `${QUIZ_AMOUNT} mixed questions from Open Trivia DB.`,
  loading: 'Fetching a fresh set of questions…',
  playing: 'Mark one answer per question, then grade your sheet.',
  graded: 'Sheet graded. Review your marks below or start a new set.',
  error: 'Questions could not be loaded.',
}

/* ==========================================================================
   2. HÀM XỬ LÝ DỮ LIỆU THUẦN (PURE HELPERS)
   ========================================================================== */

/**
 * Xáo trộn mảng đều theo thuật toán Fisher-Yates (tránh lệch phân bố như sort ngẫu nhiên).
 */
function shuffleFisherYates(items) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/** Viết hoa chữ cái đầu của độ khó (easy -> Easy). */
function formatDifficulty(level) {
  if (!level) return ''
  return level.charAt(0).toUpperCase() + level.slice(1)
}

/**
 * Chuẩn hoá dữ liệu trả về từ OpenTDB:
 * - Giải mã HTML entities một lần duy nhất thay vì mỗi lần render.
 * - Gán id duy nhất bằng nanoid() để React key và so sánh đáp án luôn an toàn.
 * - Câu Đúng/Sai luôn xếp True trước False; câu nhiều lựa chọn được xáo bằng Fisher-Yates.
 */
function prepareQuestions(rawResults) {
  return rawResults.map((item) => {
    const correctText = decode(item.correct_answer)
    const incorrectTexts = item.incorrect_answers.map((ans) => decode(ans))

    const rawOptions = [
      { id: nanoid(), text: correctText, isCorrect: true },
      ...incorrectTexts.map((text) => ({
        id: nanoid(),
        text,
        isCorrect: false,
      })),
    ]

    const options =
      item.type === 'boolean'
        ? rawOptions.sort((a, b) => (a.text === 'True' ? -1 : b.text === 'True' ? 1 : 0))
        : shuffleFisherYates(rawOptions)

    return {
      id: nanoid(),
      category: decode(item.category),
      difficulty: item.difficulty,
      prompt: decode(item.question),
      options,
      selectedOptionId: null,
    }
  })
}

/**
 * Chuyển lỗi mạng hoặc mã response_code của OpenTDB thành thông báo rõ nguyên nhân
 * và hướng xử lý cho người chơi.
 */
function describeFetchError(error, responseCode) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'You appear to be offline. Reconnect to the internet and try again.'
  }
  // OpenTDB giới hạn 1 request mỗi 5 giây / IP (HTTP 429 hoặc response_code = 5)
  if (responseCode === 5 || error?.status === 429) {
    return 'Open Trivia DB limits new quizzes to one request every 5 seconds. Wait a moment and try again.'
  }
  if (responseCode === 1) {
    return 'Open Trivia DB did not return enough questions for this round. Try again.'
  }
  if (responseCode && responseCode !== 0) {
    return `Open Trivia DB returned an unexpected response (code ${responseCode}). Try again.`
  }
  return 'Could not load questions from Open Trivia DB. Check your connection and try again.'
}

/**
 * Xác định class CSS và nhãn chữ hiển thị cho từng phương án trả lời.
 * Mọi trạng thái đúng/sai đều kèm nhãn chữ để không phụ thuộc duy nhất vào màu sắc.
 */
function getOptionPresentation(option, isSelected, isGraded) {
  if (!isGraded) {
    return {
      stateClass: isSelected ? 'option-selected' : '',
      statusLabel: '',
    }
  }

  if (option.isCorrect && isSelected) {
    return { stateClass: 'option-correct', statusLabel: 'Correct' }
  }
  if (option.isCorrect && !isSelected) {
    return { stateClass: 'option-correct-missed', statusLabel: 'Correct answer' }
  }
  if (!option.isCorrect && isSelected) {
    return { stateClass: 'option-wrong', statusLabel: 'Your answer' }
  }
  return { stateClass: 'option-dimmed', statusLabel: '' }
}

/* ==========================================================================
   3. BIỂU TƯỢNG SVG NỘI TUYẾN
   ========================================================================== */

function CheckIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3.25 8.5L6.5 11.75L12.75 4.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CrossIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M4 4L12 12M12 4L4 12"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

/* ==========================================================================
   4. COMPONENT CHÍNH
   ========================================================================== */

function App() {
  // --- 4.1. State quản lý vòng đời bài quiz ---
  // phase nhận 1 trong 5 giá trị: 'idle' | 'loading' | 'playing' | 'graded' | 'error'
  const [phase, setPhase] = React.useState('idle')
  const [questions, setQuestions] = React.useState([])
  const [errorMessage, setErrorMessage] = React.useState('')
  const [confirmReset, setConfirmReset] = React.useState(false)
  const [isOffline, setIsOffline] = React.useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  )

  // --- 4.2. Refs quản lý request, focus và trạng thái phục hồi ---
  const abortRef = React.useRef(null) // Huỷ request cũ nếu người dùng gọi tải đề mới liên tiếp
  const previousPhaseRef = React.useRef('idle') // Lưu phase trước khi lỗi để quay lại đúng bài cũ
  const scoreBannerRef = React.useRef(null) // Chuyển focus lên bảng điểm sau khi nộp bài
  const newQuizBtnRef = React.useRef(null) // Trả focus về nút "New quiz" khi bấm Cancel
  const cancelResetBtnRef = React.useRef(null) // Đưa focus sang nút "Cancel" khi mở xác nhận

  // --- 4.3. Giá trị suy dẫn (Derived state — tính trực tiếp, không cần useEffect) ---
  const totalQuestions = questions.length
  const answeredCount = questions.reduce(
    (count, q) => (q.selectedOptionId !== null ? count + 1 : count),
    0
  )
  const correctCount = questions.reduce((count, q) => {
    const chosen = q.options.find((opt) => opt.id === q.selectedOptionId)
    return chosen?.isCorrect ? count + 1 : count
  }, 0)

  const isGraded = phase === 'graded'
  const allAnswered = totalQuestions > 0 && answeredCount === totalQuestions
  const remainingCount = totalQuestions - answeredCount
  const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0
  const scorePercent = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0

  // --- 4.4. Theo dõi kết nối mạng & dọn dẹp request khi unmount ---
  React.useEffect(() => {
    const handleOnline = () => setIsOffline(false)
    const handleOffline = () => setIsOffline(true)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      abortRef.current?.abort()
    }
  }, [])

  // --- 4.5. Gọi API tải bộ câu hỏi mới ---
  const loadNewQuiz = React.useCallback(async () => {
    // Huỷ yêu cầu cũ đang chạy dở (tránh race condition ghi đè state)
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setConfirmReset(false)
    setErrorMessage('')

    // Chỉ lưu lại phase khi đang có bài hợp lệ, tránh bị ghi đè thành 'error' khi bấm Try again nhiều lần
    if (phase === 'playing' || phase === 'graded') {
      previousPhaseRef.current = phase
    }
    setPhase('loading')

    try {
      const response = await fetch(API_URL, { signal: controller.signal })
      if (!response.ok) {
        const httpError = new Error(`HTTP ${response.status}`)
        httpError.status = response.status
        throw httpError
      }

      const data = await response.json()
      if (data.response_code !== 0 || !Array.isArray(data.results) || data.results.length === 0) {
        setErrorMessage(describeFetchError(null, data.response_code))
        setPhase('error')
        return
      }

      setQuestions(prepareQuestions(data.results))
      setPhase('playing')
    } catch (err) {
      if (err.name === 'AbortError') return
      setErrorMessage(describeFetchError(err))
      setPhase('error')
    }
  }, [phase])

  // --- 4.6. Các hàm xử lý tương tác của người chơi ---

  /** Chọn một đáp án cho câu hỏi (bị khoá sau khi đã chấm bài). */
  function handleSelectOption(questionId, optionId) {
    if (isGraded) return
    setConfirmReset(false)
    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, selectedOptionId: optionId } : q))
    )
  }

  /** Chấm bài, khoá đáp án và di chuyển focus + cuộn lên bảng tổng kết điểm. */
  function handleGradeSubmit(event) {
    event.preventDefault()
    if (!allAnswered || isGraded) return

    setConfirmReset(false)
    setPhase('graded')

    requestAnimationFrame(() => {
      // preventScroll tránh nhảy giật trước khi scrollIntoView chạy mượt
      scoreBannerRef.current?.focus({ preventScroll: true })
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      scoreBannerRef.current?.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      })
    })
  }

  /** Yêu cầu tạo đề mới — nếu người chơi đã đánh dấu đáp án thì hiện xác nhận inline trước. */
  function handleNewQuizClick() {
    if (phase === 'playing' && answeredCount > 0 && !confirmReset) {
      setConfirmReset(true)
      requestAnimationFrame(() => {
        cancelResetBtnRef.current?.focus()
      })
      return
    }
    loadNewQuiz()
  }

  /** Huỷ xác nhận tạo đề mới và trả focus về nút "New quiz" để không rơi focus ra body. */
  function handleCancelReset() {
    setConfirmReset(false)
    requestAnimationFrame(() => {
      newQuizBtnRef.current?.focus()
    })
  }

  /** Quay lại bộ câu hỏi đang có sẵn trong bộ nhớ nếu lần tải đề mới bị lỗi/offline. */
  function handleReturnToQuiz() {
    if (questions.length === 0) return
    setErrorMessage('')
    setPhase(previousPhaseRef.current === 'graded' ? 'graded' : 'playing')
  }

  // --- 4.7. Render giao diện ---
  return (
    <div className="page-backdrop">
      <main className="sheet">
        {/* Phần đầu tờ đề: tiêu đề, mô tả trạng thái và nút tạo đề mới khi đang làm bài */}
        <header className="sheet-header">
          <div className="sheet-title-group">
            <h1 className="sheet-title">Trivia Sheet</h1>
            <p className="sheet-subtitle">{HEADER_SUBTITLE_BY_PHASE[phase]}</p>
          </div>

          {phase === 'playing' && (
            <div className="sheet-actions">
              {confirmReset ? (
                <div
                  className="confirm-inline"
                  role="group"
                  aria-label="Confirm starting a new quiz"
                >
                  <span className="confirm-text">Discard {answeredCount} marked?</span>
                  <button type="button" className="btn btn-danger" onClick={loadNewQuiz}>
                    Yes, new quiz
                  </button>
                  <button
                    ref={cancelResetBtnRef}
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleCancelReset}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  ref={newQuizBtnRef}
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleNewQuizClick}
                >
                  New quiz
                </button>
              )}
            </div>
          )}
        </header>

        {/* Cảnh báo khi mất kết nối mạng */}
        {isOffline && (
          <div className="status-banner status-banner-warn" role="status">
            You are currently offline. Already-loaded questions can still be answered, but loading a
            new quiz requires a connection.
          </div>
        )}

        {/* Thanh tiến độ làm bài (chỉ hiện lúc đang trả lời, ẩn khi đã chấm điểm) */}
        {phase === 'playing' && (
          <div className="progress-strip">
            <div className="progress-meta">
              <span className="progress-count">
                Answered <strong>{answeredCount}</strong> of <strong>{totalQuestions}</strong>
              </span>
              <span className="progress-percent">{progressPercent}%</span>
            </div>
            <div
              className="progress-track"
              role="progressbar"
              aria-label="Quiz completion"
              aria-valuemin={0}
              aria-valuemax={totalQuestions}
              aria-valuenow={answeredCount}
            >
              <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
        )}

        {/* Màn hình chờ bắt đầu (Idle) */}
        {phase === 'idle' && (
          <section className="state-panel" aria-label="Start trivia quiz">
            <p className="state-lead">
              Answer {QUIZ_AMOUNT} trivia questions across random topics and difficulties. Every
              question is graded inline so you can inspect right and missed answers immediately.
            </p>
            <button type="button" className="btn btn-primary btn-large" onClick={loadNewQuiz}>
              Start {QUIZ_AMOUNT}-question quiz
            </button>
          </section>
        )}

        {/* Màn hình đang tải câu hỏi (Loading) */}
        {phase === 'loading' && (
          <section className="state-panel" aria-live="polite" aria-busy="true">
            <div className="skeleton-list" aria-hidden="true">
              <div className="skeleton-line skeleton-line-wide" />
              <div className="skeleton-grid">
                <div className="skeleton-chip" />
                <div className="skeleton-chip" />
                <div className="skeleton-chip" />
                <div className="skeleton-chip" />
              </div>
              <div className="skeleton-line skeleton-line-medium" />
              <div className="skeleton-grid">
                <div className="skeleton-chip" />
                <div className="skeleton-chip" />
              </div>
            </div>
            <p className="state-caption">Loading {QUIZ_AMOUNT} questions from Open Trivia DB…</p>
          </section>
        )}

        {/* Màn hình báo lỗi & nút thử lại / quay về bài cũ (Error) */}
        {phase === 'error' && (
          <section className="state-panel state-panel-error" role="alert">
            <h2 className="state-heading">Unable to load questions</h2>
            <p className="state-lead">{errorMessage}</p>
            <div className="state-actions">
              <button type="button" className="btn btn-primary" onClick={loadNewQuiz}>
                Try again
              </button>
              {questions.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleReturnToQuiz}
                >
                  Return to current quiz
                </button>
              )}
            </div>
          </section>
        )}

        {/* Khung dấu điểm tổng kết sau khi chấm bài (Graded) */}
        {isGraded && (
          <section
            ref={scoreBannerRef}
            tabIndex={-1}
            className="score-banner"
            aria-labelledby="score-heading"
          >
            <div className="score-stamp">
              <span className="score-fraction">
                {correctCount} / {totalQuestions}
              </span>
              <span className="score-percent-label">{scorePercent}%</span>
            </div>
            <div className="score-details">
              <h2 id="score-heading" className="score-heading">
                Sheet graded
              </h2>
              <p className="score-summary">
                {correctCount} correct, {totalQuestions - correctCount} missed. Scroll down to
                review each question.
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={loadNewQuiz}>
              Play a new quiz
            </button>
          </section>
        )}

        {/* Form danh sách câu hỏi và nút nộp bài */}
        {(phase === 'playing' || phase === 'graded') && (
          <form className="question-form" onSubmit={handleGradeSubmit} noValidate>
            <ol className="question-list">
              {questions.map((question, qIndex) => {
                const chosenOption = question.options.find(
                  (opt) => opt.id === question.selectedOptionId
                )
                const isQuestionCorrect = Boolean(chosenOption?.isCorrect)

                return (
                  <li key={question.id} className="question-row">
                    <fieldset className="question-fieldset">
                      {/* Dùng span bọc flex bên trong legend để tránh lỗi dàn trang trên Safari */}
                      <legend className="question-legend">
                        <span className="question-legend-inner">
                          <span className="question-number">
                            {String(qIndex + 1).padStart(2, '0')}
                          </span>
                          <span className="question-text">{question.prompt}</span>
                        </span>
                      </legend>

                      {/* Chủ đề, độ khó và nhãn kết quả của từng câu */}
                      <div className="question-meta">
                        <span>{question.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDifficulty(question.difficulty)}</span>
                        {isGraded && (
                          <span
                            className={`grade-tag ${
                              isQuestionCorrect ? 'grade-tag-correct' : 'grade-tag-wrong'
                            }`}
                          >
                            {isQuestionCorrect ? <CheckIcon /> : <CrossIcon />}
                            {isQuestionCorrect ? 'Correct' : 'Missed'}
                          </span>
                        )}
                      </div>

                      {/* Nhóm đáp án dạng radio chuẩn accessibility */}
                      <div className="options-grid">
                        {question.options.map((option, optIndex) => {
                          const isSelected = question.selectedOptionId === option.id
                          const { stateClass, statusLabel } = getOptionPresentation(
                            option,
                            isSelected,
                            isGraded
                          )

                          return (
                            <label key={option.id} className={`option-choice ${stateClass}`}>
                              <input
                                type="radio"
                                className="sr-only"
                                name={question.id}
                                value={option.id}
                                checked={isSelected}
                                disabled={isGraded}
                                onChange={() => handleSelectOption(question.id, option.id)}
                              />

                              {/* Vòng chữ cái A/B/C/D (đổi thành dấu ✓ / ✕ sau khi chấm) */}
                              <span className="option-bubble" aria-hidden="true">
                                {isGraded && option.isCorrect ? (
                                  <CheckIcon />
                                ) : isGraded && isSelected && !option.isCorrect ? (
                                  <CrossIcon />
                                ) : (
                                  OPTION_LETTERS[optIndex] || optIndex + 1
                                )}
                              </span>

                              {/* Nội dung đáp án + nhãn trạng thái tách riêng cho screen reader */}
                              <span className="option-body">
                                <span className="option-label-text">{option.text}</span>
                                {statusLabel && (
                                  <span className="option-status">
                                    <span className="sr-only"> — </span>
                                    {statusLabel}
                                  </span>
                                )}
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </fieldset>
                  </li>
                )
              })}
            </ol>

            {/* Thanh chân trang hướng dẫn số câu còn thiếu & nút nộp bài */}
            {!isGraded && (
              <footer className="sheet-footer">
                <p className="footer-hint" aria-live="polite">
                  {allAnswered
                    ? 'All questions marked. Ready to grade.'
                    : `Mark ${remainingCount} more ${remainingCount === 1 ? 'question' : 'questions'} to grade your sheet.`}
                </p>
                <button
                  type="submit"
                  className="btn btn-primary btn-large"
                  disabled={!allAnswered}
                >
                  Grade my answers
                </button>
              </footer>
            )}
          </form>
        )}
      </main>
    </div>
  )
}

export default App

