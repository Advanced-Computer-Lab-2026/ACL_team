import api from './api.js'

export function getMyWallet() {
  return api.get('/me/wallet').then((response) => response.data)
}
