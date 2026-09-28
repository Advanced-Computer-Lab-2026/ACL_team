import { Routes, Route } from 'react-router-dom'
import Home from './pages/Home.jsx'

function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      {/* Add feature pages here, e.g.:
          <Route path="/courses" element={<Courses />} /> */}
    </Routes>
  )
}

export default App
