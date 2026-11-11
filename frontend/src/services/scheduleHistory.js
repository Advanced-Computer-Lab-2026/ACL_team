import api from './api.js'

// Removes empty filter values so they are not sent as ?action=&q=
function cleanParams(filters) {
  const params = {}
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      params[key] = String(value).trim()
    }
  })
  return params
}

// Req 123, 124, 125
export async function fetchScheduleHistory(filters) {
  const { data } = await api.get('/schedule-history', {
    params: cleanParams(filters),
  })
  return data.entries
}

// Req 126: exports exactly what the same filters display
export async function exportScheduleHistory(filters) {
  const response = await api.get('/schedule-history/export', {
    params: cleanParams(filters),
    responseType: 'blob',
  })

  const url = URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = url
  link.download = 'schedule-activity-history.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}