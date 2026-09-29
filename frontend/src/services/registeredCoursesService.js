import api from './api.js'

export function getMyRegisteredCourses() {
  return api.get('/me/registered-courses').then((response) => response.data)
}
