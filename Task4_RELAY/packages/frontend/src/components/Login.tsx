import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, type FieldErrors } from '../lib/api'
import { useAuthStore } from '../store/authStore'

const Login = () => {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)

  const login = useAuthStore((state) => state.login)
  const sessionMessage = useAuthStore((state) => state.sessionMessage)
  const clearSessionMessage = useAuthStore((state) => state.clearSessionMessage)
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})
    clearSessionMessage()
    setSubmitting(true)

    try {
      await login({ username: username.trim(), password })
      navigate('/')
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message)
        setFieldErrors(err.fieldErrors)
      } else {
        setErrorMessage('Login failed. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const activeBanner = errorMessage || sessionMessage

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 p-8 flex items-center justify-center">
      <div className="bg-gray-800/50 border border-gray-700 rounded-lg p-8 max-w-md w-full">
        <h2 className="text-2xl font-bold text-white mb-6">Sign in</h2>

        {activeBanner && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-500/50 bg-red-950/50 px-3 py-2 text-sm text-red-200"
          >
            {activeBanner}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-username" className="block text-gray-300 mb-2">
              Username
            </label>
            <input
              id="login-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              type="text"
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
            <label htmlFor="login-password" className="block text-gray-300 mb-2">
              Password
            </label>
            <input
              id="login-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              autoComplete="current-password"
              required
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:border-lime-400"
            />
            {fieldErrors.password?.map((msg, idx) => (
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
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-4 text-sm text-gray-400">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="underline text-lime-400 hover:text-lime-300">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  )
}

export default Login
