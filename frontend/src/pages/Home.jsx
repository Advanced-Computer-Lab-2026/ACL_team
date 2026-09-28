import { useEffect, useState } from 'react'
import api from '../services/api.js'

function Home() {
  const [status, setStatus] = useState('checking...')

  useEffect(() => {
    api
      .get('/health')
      .then((res) => setStatus(res.data.status))
      .catch(() => setStatus('backend not reachable'))
  }, [])

  return (
    <div>
      <h1>University Schedule Management System</h1>
      <p>Backend status: {status}</p>
    </div>
  )
}

export default Home
