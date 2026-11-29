import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { api, setToken } from '../api.js'
import { returnPath } from '../utils/nav.js'

function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  // The page that sent you here to log in (e.g. /group/new), if any.
  const from = returnPath(location.state, null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault() // stop the browser reloading the page
    setError('')
    setLoading(true)

    const form = new FormData(event.target)

    try {
      // Send email + password to the backend and save the login token
      const data = await api('/auth/login', {
        method: 'POST',
        body: {
          email: form.get('email'),
          password: form.get('password'),
        },
      })
      setToken(data.access_token)
      // Back to the page you were trying to open, or the dashboard
      navigate(from ?? '/dashboard', { replace: Boolean(from) })
    } catch (err) {
      setError(err.message) // e.g. "Invalid email or password"
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <form className="card auth-card" onSubmit={handleSubmit}>
        <h1>Log in</h1>
        {from === '/group/new' ? (
          <p className="muted auth-note">Log in, or create an account, to start your group.</p>
        ) : from ? (
          <p className="muted auth-note">Log in to continue.</p>
        ) : null}

        <label className="field">
          Email
          <input type="email" name="email" required />
        </label>

        <label className="field">
          Password
          <input type="password" name="password" required />
        </label>

        {error && <p className="form-error">{error}</p>}

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? 'Logging in…' : 'Log in'}
        </button>

        <p className="auth-switch">
          {/* Passes along where to go afterwards */}
          New here? <Link to="/signup" state={location.state}>Create an account</Link>
        </p>
      </form>
    </main>
  )
}

export default Login
