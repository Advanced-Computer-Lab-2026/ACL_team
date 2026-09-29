import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getMyRegisteredCourses } from '../services/registeredCoursesService.js'

function RegisteredCourses() {
  const [status, setStatus] = useState('loading')
  const [courses, setCourses] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    getMyRegisteredCourses()
      .then((data) => {
        if (!cancelled) {
          setCourses(data)
          setStatus('ready')
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(
            requestError.response?.data?.message ||
              'Registered courses could not be loaded.'
          )
          setStatus('error')
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const termLabel = courses
    ? `${courses.term.season} ${courses.term.academicYear}`
    : 'Current term'

  return (
    <div>
      <div className="page-heading courses-heading">
        <div>
          <p className="eyebrow">{termLabel}</p>
          <h1>Registered Courses</h1>
          <p className="page-description">
            Credit hours for each course you are registered for this term.
          </p>
        </div>

        {status === 'ready' && (
          <div className="courses-total">
            <span>Total registered credit hours</span>
            <strong>{courses.totalCreditHours}</strong>
          </div>
        )}
      </div>

      <section className="courses-panel">
        {status === 'loading' && (
          <p className="courses-message" role="status">
            Loading your registered courses...
          </p>
        )}

        {status === 'error' && (
          <p className="courses-message courses-error" role="alert">
            {error}
          </p>
        )}

        {status === 'ready' && courses.courses.length === 0 && (
          <p className="courses-message">
            You have no registered courses for this term.
          </p>
        )}

        {status === 'ready' && courses.courses.length > 0 && (
          <div className="courses-table-wrap">
            <table className="courses-table">
              <thead>
                <tr>
                  <th scope="col">Course code</th>
                  <th scope="col">Course name</th>
                  <th scope="col">Credit hours</th>
                </tr>
              </thead>
              <tbody>
                {courses.courses.map((course) => (
                  <tr key={course.id}>
                    <td>
                      <Link to={`/courses/${course.id}`}>{course.code}</Link>
                    </td>
                    <td>
                      <Link to={`/courses/${course.id}`}>{course.name}</Link>
                    </td>
                    <td>{course.creditHours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

export default RegisteredCourses
