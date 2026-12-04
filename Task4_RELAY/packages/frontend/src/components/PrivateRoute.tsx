import React, { useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import { isTokenExpired } from '../lib/jwt'
import { useAuthStore } from '../store/authStore'

interface PrivateRouteProps {
  children: React.ReactNode
}

const PrivateRoute = ({ children }: PrivateRouteProps) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const accessToken = useAuthStore((state) => state.accessToken)
  const refreshToken = useAuthStore((state) => state.refreshToken)
  const ensureValidAccessToken = useAuthStore((state) => state.ensureValidAccessToken)

  useEffect(() => {
    if (
      isAuthenticated &&
      accessToken &&
      isTokenExpired(accessToken) &&
      refreshToken
    ) {
      void ensureValidAccessToken()
    }
  }, [isAuthenticated, accessToken, refreshToken, ensureValidAccessToken])

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  return <>{children}</>
}

export default PrivateRoute
