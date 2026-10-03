import axios from 'axios'

import { clearSession, getToken } from '../utils/session.js'

// Shared axios instance: every request goes to /api/..., which Vite proxies to the backend
const api = axios.create({
  baseURL: '/api',
})

// Send the login token with every request
api.interceptors.request.use((config) => {
  const token = getToken()

  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }

  return config
})

// A 401 means the session is missing, expired or the account was deactivated:
// log out and go back to the login page. Failed logins are left to the login form.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isLoginRequest = error.config?.url === '/auth/login'

    if (error.response?.status === 401 && !isLoginRequest) {
      clearSession()

      if (window.location.pathname !== '/login') {
        window.location.assign('/login')
      }
    }

    return Promise.reject(error)
  }
)

export default api
