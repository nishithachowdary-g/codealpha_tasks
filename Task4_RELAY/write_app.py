import os

filepath = r'C:\Users\guntu\.cline\data\workspaces\chat\relay-monorepo\packages\frontend\src\App.tsx'

content = r'''import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import AppShellNav from './components/AppShellNav'
import Login from './components/Login'
import Register from './components/Register'
import PrivateRoute from './components/PrivateRoute'

// Simple auth hook that reads JWT from localStorage and provides a function to set it
function useAuth() {
  const [token, setToken] = React.useState<string | null>(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('relay_jwt')
    return null
  })
  return { token, setToken }
}

function AppShellNav() {
  const { token, setToken } = useAuth()

  const handleLogin = (jwt: string) => {
    setToken(jwt)
  }

  const handleLogout = () => {
    localStorage.removeItem('relay_jwt')
    setToken(null)
    // Call Django logout endpoint (optional)
    fetch('/api/auth/logout/', { method: 'POST' }).then(() => {})
  }

  return (
    <>
      <nav className='flex items-center justify-between py-4 border-b border-gray-600 bg-gray-900/80 backdrop-blur-sm'>
        <div className='text-2xl font-bold text-lime-500'>RELAY</div>
        <ul className='flex gap-6'>
          {!token && <li><a href='/login' className='text-white hover:text-lime-400 transition'>Login</a></li>}
          {!token && <li><a href='/register' className='text-white hover:text-lime-400 transition'>Register</a></li>}
          {token && <li><a href='#' onClick={handleLogout} className='text-white hover:text-lime-400 transition'>Logout</a></li>}
        </ul>
      </nav>

      {token ? (
        <div className='min-h-screen bg-gray-950 text-gray-100'>
          <h1 className='text-3xl font-bold mb-4'>Welcome to RELAY</h1>
          <p className='text-lavender-300'>Your premium collaboration platform.</p>
          <button className='mt-6 px-6 py-3 bg-lime-600 text-gray-950 rounded-md hover:bg-lime-500 transition'>
            Start a Meeting
          </button>
        </div>
      ) : (
        <div className='min-h-screen bg-gray-950 text-gray-100 flex items-center justify-center'>
          <h2 className='text-4xl font-bold text-white'>Conversations, without limits.</h2>
          <p className='text-lavender-300 text-lg'>A premium real‑time video conferencing and collaboration platform.</p>
          <div className='mt-8 flex gap-4'>
            <a href='/login' className='btn btn-primary'>Sign in</a>
            <a href='/register' className='btn btn-secondary'>Sign up</a>
          </div>
        </div>
      )}
    </>
  )
}

function App() {
  return (
    <React.StrictMode>
      <Router>
        <Routes>
          <Route path='/login' element={<Login onSuccess={handleLogin} />} />
          <Route path='/register' element={<Register onSuccess={handleLogin} />} />
          <Route
            path='/'
            element={
              <PrivateRoute>
                <div>{/* Home/dashboard will be rendered here */}</div>
              </PrivateRoute>
            }
          />
        </Routes>
      </Router>
    </React.StrictMode>
  )
}

const handleLogin = (jwt: string) => {
  localStorage.setItem('relay_jwt', jwt)
}

createRoot(document.getElementById('root')!).render(
  <App />
)
'''

# Ensure directory exists
os.makedirs(os.path.dirname(filepath), exist_ok=True)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content.lstrip('|'))

print('App.tsx written successfully')
'''

os.makedirs(os.path.dirname(filepath), exist_ok=True)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content.lstrip('|'))

print('App.tsx written successfully')
