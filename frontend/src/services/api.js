import axios from 'axios'

// Shared axios instance: every request goes to /api/..., which Vite proxies to the backend
const api = axios.create({
  baseURL: '/api',
})

export default api
