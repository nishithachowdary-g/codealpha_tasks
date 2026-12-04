import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, type FieldErrors } from '../lib/api'
import { useAuthStore } from '../store/authStore'

const Register = () => {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password1, setPassword1] = useState('')
  const [password2, setPassword2] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)

  const register = useAuthStore((state) => state.register)
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})

    if (password1 !== password2) {
      setErrorMessage('Passwords do not match')
      setFieldErrors({ password2: ['Passwords do not match'] })
      return
    }

    setSubmitting(true)
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        password1,
        password2,
      })
      navigate('/')
    } catch (err) {
      if (err instanceof ApiError) {
        const hasFieldErrors = Object.keys(err.fieldErrors).length > 0
        setErrorMessage(hasFieldErrors ? 'Please fix the highlighted fields.' : err.message)
        setFieldErrors(err.fieldErrors)
      } else {
        setErrorMessage('Registration failed. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const passwordErrors = [
    ...(fieldErrors.password1 ?? []),
    ...(fieldErrors.password ?? []),
  ]

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 p-8 flex items-center justify-center">
      <div className="bg-gray-800/50 border border-gray-700 rounded-lg p-8 max-w-md w-full">
        <h2 className="text-2xl font-bold text-white mb-6">Sign up</h2>

        {errorMessage && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-500/50 bg-red-950/50 px-3 py-2 text-sm text-red-200"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="register-username" className="block text-gray-300 mb-2">
              Username
            </label>
            <input
              id="register-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:border-lime-400"
            />
            {fieldErrors.username?.map((msg, idx) => (
              <p key={idx} className="mt-1 text-xs text-red-400">
                {msg}
              </p>
            ))}
          </div>

          <div>
            <label htmlFor="register-email" className="block text-gray-300 mb-2">
              Email
            </label>
            <input
              id="register-email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              autoComplete="email"
              required
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:border-lime-400"
            />
            {fieldErrors.email?.map((msg, idx) => (
              <p key={idx} className="mt-1 text-xs text-red-400">
                {msg}
              </p>
            ))}
          </div>

          <div>
            <label htmlFor="register-password1" className="block text-gray-300 mb-2">
              Password
            </label>
            <input
              id="register-password1"
              value={password1}
              onChange={(e) => setPassword1(e.target.value)}
              type="password"
              autoComplete="new-password"
              required
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:border-lime-400"
            />
            {passwordErrors.map((msg, idx) => (
              <p key={idx} className="mt-1 text-xs text-red-400">
                {msg}
              </p>
            ))}
          </div>

          <div>
            <label htmlFor="register-password2" className="block text-gray-300 mb-2">
              Confirm Password
            </label>
            <input
              id="register-password2"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              type="password"
              autoComplete="new-password"
              required
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:border-lime-400"
            />
            {fieldErrors.password2?.map((msg, idx) => (
              <p key={idx} className="mt-1 text-xs text-red-400">
                {msg}
              </p>
            ))}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2 bg-lime-600 text-gray-950 font-medium rounded-md hover:bg-lime-500 transition disabled:opacity-50"
          >
            {submitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-4 text-sm text-gray-400">
          Already have an account?{' '}
          <Link to="/login" className="underline text-lime-400 hover:text-lime-300">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}

export default Register
